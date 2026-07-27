import { Matrix4, PrimitiveCollection, BoundingSphere, Cartesian3 } from 'cesium';

import { COPCLoader } from './core/COPCLoader';
import { PointDataExtractor } from './core/PointDataExtractor';
import { PointCloudRenderer } from './render/PointCloudRenderer';
import { CoordinateTransform } from './transform/CoordinateTransform';
import { NodeTraversal } from './culling/NodeTraversal';
import { LODSelector } from './culling/LODSelector';
import { WorkerPool } from './workers/WorkerPool';
import { NodeCache } from './cache/NodeCache';
import type { COPCProviderOptions, COPCNode, PointAttributes } from './types';

interface RenderedNode {
  renderer: PointCloudRenderer;
  node: COPCNode;
  attributes: PointAttributes;
  colors: Uint8Array;
}

/**
 * COPC Point Cloud Provider for CesiumJS
 *
 * Streams COPC files directly into CesiumJS without pre-tiling.
 * Supports camera-based LOD, frustum culling, and HTTP range requests.
 *
 * @example
 * ```typescript
 * const copcLayer = new COPCPointCloudProvider({
 *   url: 'https://example.com/data.copc.laz',
 *   colorMode: 'rgb'
 * });
 * viewer.scene.primitives.add(copcLayer.getPrimitive());
 * ```
 */
export class COPCPointCloudProvider {
  public loader: COPCLoader;  // Made public for access to metadata
  // workerUrl/workerPoolSize are read directly off options in the
  // constructor (see workerPool below) - they have no sensible default, so
  // they're excluded from this Required<> defaults object.
  private options: Required<Omit<COPCProviderOptions, 'workerUrl' | 'workerPoolSize'>>;
  private initialized = false;
  private ready = false;

  // One Cesium Primitive per rendered octree node, all in a single
  // collection so they can be added to the scene once and then managed
  // (added/removed) individually as the camera moves.
  private collection: PrimitiveCollection = new PrimitiveCollection({ destroyPrimitives: false });
  private renderedNodes: Map<string, RenderedNode> = new Map();
  private loadingNodes: Set<string> = new Set();
  private loadingHierarchy: Set<string> = new Set();
  private totalPointsLoaded = 0;

  // Shared coordinate frame for every node (computed once from the root).
  private transform: CoordinateTransform | null = null;
  private modelMatrix: Matrix4 = Matrix4.IDENTITY.clone();
  private originX = 0;
  private originY = 0;
  private originZ = 0;

  private nodeTraversal: NodeTraversal | null = null;
  private lodSelector: LODSelector | null = null;

  // Off the main thread LAZ decoding (Web Worker). Left null (main-thread
  // decoding) unless the consumer opts in via options.workerUrl.
  private workerPool: WorkerPool | null = null;

  // Decoded data for nodes that were rendered but have since scrolled out of
  // view, retained (LRU, budget-bounded) so they can reappear instantly
  // without a re-fetch/re-decode. Nodes currently on screen are never in
  // here - they live in renderedNodes instead.
  private nodeCache: NodeCache;

  constructor(options: COPCProviderOptions) {
    // Set default options
    this.options = {
      url: options.url,
      colorMode: options.colorMode || 'rgb',
      pointSize: options.pointSize || 2,
      maximumMemoryUsage: options.maximumMemoryUsage || 512,
      maximumScreenSpaceError: options.maximumScreenSpaceError || 16,
      skipLevels: options.skipLevels || 0
    };

    this.loader = new COPCLoader(this.options.url);
    this.nodeCache = new NodeCache(this.options.maximumMemoryUsage);

    if (options.workerUrl) {
      this.workerPool = new WorkerPool(options.workerUrl, options.workerPoolSize || 4);
    }
  }

  /**
   * Initialize the COPC provider
   * Must be called before adding to scene
   */
  async initialize(): Promise<void> {
    if (this.initialized) {
      return;
    }

    await this.loader.initialize();
    this.initialized = true;

    console.log('COPC Provider initialized');
    console.log('Metadata:', this.loader.getMetadata());
  }

  /**
   * Load and render the root node, and set up octree traversal state so
   * update() can stream additional nodes in as the camera moves.
   */
  async loadRootNode(): Promise<void> {
    if (!this.initialized) {
      await this.initialize();
    }

    const rootNode = this.loader.getRootNode();
    console.log('Loading root node:', rootNode);

    // Reproject the source CRS (e.g. a local/state projected system) to
    // WGS84 for a shared ENU origin, used by every node's ModelMatrix.
    const bounds = this.loader.getBounds();
    this.originX = (bounds.minX + bounds.maxX) / 2;
    this.originY = (bounds.minY + bounds.maxY) / 2;
    this.originZ = (bounds.minZ + bounds.maxZ) / 2;

    const { wkt } = this.loader.getMetadata();
    this.transform = new CoordinateTransform(wkt);
    this.modelMatrix = this.transform.computeModelMatrix(this.originX, this.originY, this.originZ);

    // Octree traversal operates in the same origin-relative, meters space
    // as the rendered point positions (see toRelativeCoordinates below).
    const localRootBounds = this.transform.toRelativeBounds(bounds, this.originX, this.originY, this.originZ);
    const spacing = this.loader.getSpacing() * this.transform.getLinearUnitScale();
    this.lodSelector = new LODSelector(this.options.maximumScreenSpaceError, spacing);
    this.nodeTraversal = new NodeTraversal(this.lodSelector, localRootBounds);
    this.nodeTraversal.registerNode(rootNode);

    await this.loadAndRenderNode(rootNode);

    this.ready = true;
    console.log(`Renderer ready with ${rootNode.pointCount} points`);
  }

  /**
   * Decode a node's point data (or reuse a cached decode) and add it to the scene.
   */
  private async loadAndRenderNode(node: COPCNode): Promise<void> {
    const cached = this.nodeCache.get(node.key);
    if (cached) {
      this.nodeCache.remove(node.key);
      this.renderNode(node, cached.attributes, cached.renderColors);
      return;
    }

    // Deeper nodes are the more detailed, currently-relevant LOD level, so
    // prioritize them over shallower nodes still in flight.
    const attributes = this.workerPool
      ? await this.decodeInWorker(node)
      : PointDataExtractor.extractPoints(await this.loader.decodePointData(node, node.depth), node.pointCount);

    const colors = PointDataExtractor.applyColorMode(attributes, this.options.colorMode);
    attributes.positions = this.transform!.toRelativeCoordinates(
      attributes.positions,
      this.originX,
      this.originY,
      this.originZ
    );

    this.renderNode(node, attributes, colors);
  }

  /**
   * Build a GPU primitive from already-decoded attributes and add it to the
   * scene. Shared by the fresh-decode path and the cache-hit path above.
   */
  private renderNode(node: COPCNode, attributes: PointAttributes, colors: Uint8Array): void {
    const renderer = new PointCloudRenderer(this.options.pointSize);
    renderer.setModelMatrix(this.modelMatrix);
    renderer.createPrimitive(attributes, colors);

    const primitive = renderer.getPrimitive();
    if (primitive) {
      this.collection.add(primitive);
    }

    this.renderedNodes.set(node.key, { renderer, node, attributes, colors });
    this.totalPointsLoaded += node.pointCount;
  }

  /**
   * Fetch a node's raw compressed bytes on the main thread (cancellable via
   * RangeRequestManager) and hand them to a worker for decompression.
   */
  private async decodeInWorker(node: COPCNode): Promise<PointAttributes> {
    const buffer = await this.loader.loadNodeData(node, node.depth);
    const result = await this.workerPool!.decode(
      node.key,
      buffer,
      node.pointCount,
      node.offset,
      node.byteSize,
      this.loader.getCopcHeader()
    );
    return result.attributes;
  }

  /**
   * Remove a previously rendered node's primitive from the scene, retaining
   * its decoded data in the (budget-bounded) cache so it can reappear
   * instantly without a re-fetch/re-decode.
   */
  private unloadNode(key: string): void {
    const entry = this.renderedNodes.get(key);
    if (!entry) {
      return;
    }

    const primitive = entry.renderer.getPrimitive();
    if (primitive && this.collection.contains(primitive)) {
      this.collection.remove(primitive);
    }
    entry.renderer.destroy();

    this.renderedNodes.delete(key);
    this.totalPointsLoaded -= entry.node.pointCount;

    this.nodeCache.add(key, entry.node, entry.attributes, entry.colors);
  }

  /**
   * Fetch and register a node's child hierarchy metadata (not point data)
   * so the next traverse() call can recurse into it.
   */
  private expandHierarchy(node: COPCNode): void {
    if (this.loadingHierarchy.has(node.key) || !this.nodeTraversal) {
      return;
    }

    this.loadingHierarchy.add(node.key);
    this.loader.loadChildNodes(node)
      .then(children => {
        for (const child of children) {
          this.nodeTraversal!.registerNode(child);
        }
      })
      .catch(error => console.error(`Failed to load hierarchy for ${node.key}:`, error))
      .finally(() => this.loadingHierarchy.delete(node.key));
  }

  /**
   * Get the primitive collection to add to the scene. Individual node
   * primitives are added/removed from this collection internally as the
   * camera moves (see update()).
   */
  getPrimitive(): PrimitiveCollection {
    return this.collection;
  }

  /**
   * World-space (ECEF) bounding sphere covering the whole point cloud,
   * available once loadRootNode() has resolved. Useful for pointing the
   * camera at data whose location isn't known ahead of time:
   * `viewer.camera.flyToBoundingSphere(provider.getBoundingSphere())`.
   */
  getBoundingSphere(): BoundingSphere | null {
    if (!this.transform) {
      return null;
    }

    const bounds = this.loader.getBounds();
    const localBounds = this.transform.toRelativeBounds(bounds, this.originX, this.originY, this.originZ);

    const centerLocal = new Cartesian3(
      (localBounds.minX + localBounds.maxX) / 2,
      (localBounds.minY + localBounds.maxY) / 2,
      (localBounds.minZ + localBounds.maxZ) / 2
    );
    const centerWorld = Matrix4.multiplyByPoint(this.modelMatrix, centerLocal, new Cartesian3());

    const dx = localBounds.maxX - localBounds.minX;
    const dy = localBounds.maxY - localBounds.minY;
    const dz = localBounds.maxZ - localBounds.minZ;
    const radius = Math.sqrt(dx * dx + dy * dy + dz * dz) / 2;

    return new BoundingSphere(centerWorld, radius);
  }

  /**
   * Update method called by Cesium each frame.
   * Drives camera-based LOD selection and frustum culling.
   */
  update(frameState: any): void {
    if (!this.ready || !this.nodeTraversal || !this.transform) {
      return;
    }

    const frustum = frameState?.camera?.frustum;
    if (!frustum || typeof frustum.fovy !== 'number') {
      // Screen-space-error math assumes a perspective frustum.
      return;
    }

    const viewport = {
      width: frameState.context.drawingBufferWidth,
      height: frameState.context.drawingBufferHeight
    };

    const result = this.nodeTraversal.traverse(
      this.loader.getRootNode(),
      frameState.camera.positionWC,
      frameState.cullingVolume,
      viewport,
      frustum.fovy,
      this.modelMatrix
    );

    for (const node of result.nodesToLoad) {
      this.expandHierarchy(node);
    }

    // `result.nodesToUnload` reflects NodeTraversal's own hierarchy-cache
    // bookkeeping (a parent that was refined into children is still
    // "visited", not "unneeded"), which isn't the same thing as "should
    // still be rendered". Diff the actual visible set against what's
    // currently rendered instead.
    const visibleKeys = new Set(result.visibleNodes.map(node => node.key));

    for (const node of result.visibleNodes) {
      if (!this.renderedNodes.has(node.key) && !this.loadingNodes.has(node.key)) {
        this.loadingNodes.add(node.key);
        this.loadAndRenderNode(node)
          .catch(error => {
            if (error?.name !== 'AbortError') {
              console.error(`Failed to load node ${node.key}:`, error);
            }
          })
          .finally(() => this.loadingNodes.delete(node.key));
      }
    }

    for (const key of this.renderedNodes.keys()) {
      if (!visibleKeys.has(key)) {
        this.unloadNode(key);
      }
    }

    // A node that's no longer needed but hasn't finished decoding yet
    // (e.g. the camera moved on before it arrived) - abort the fetch
    // instead of wasting bandwidth/CPU on data we'll just discard.
    for (const key of this.loadingNodes) {
      if (!visibleKeys.has(key)) {
        this.loader.cancelNode(key);
        this.workerPool?.cancel(key);
      }
    }
  }

  /**
   * Update the rendered point size. gl_PointSize is baked into each node's
   * shader at creation time, so already-rendered nodes are rebuilt from
   * their already-decoded attributes/colors (no re-fetch/re-decode).
   */
  setPointSize(pointSize: number): void {
    this.options.pointSize = pointSize;

    for (const entry of this.renderedNodes.values()) {
      const oldPrimitive = entry.renderer.getPrimitive();
      if (oldPrimitive && this.collection.contains(oldPrimitive)) {
        this.collection.remove(oldPrimitive);
      }
      entry.renderer.destroy();

      entry.renderer.setPointSize(pointSize);
      entry.renderer.setModelMatrix(this.modelMatrix);
      entry.renderer.createPrimitive(entry.attributes, entry.colors);

      const newPrimitive = entry.renderer.getPrimitive();
      if (newPrimitive) {
        this.collection.add(newPrimitive);
      }
    }
  }

  /**
   * Update the maximum screen space error used for LOD selection. Takes
   * effect on the next update() call - no immediate re-render needed.
   */
  setMaximumScreenSpaceError(maximumScreenSpaceError: number): void {
    this.options.maximumScreenSpaceError = maximumScreenSpaceError;
    this.lodSelector?.setMaximumScreenSpaceError(maximumScreenSpaceError);
  }

  /**
   * Current loading/rendering stats, for HUD/debug display.
   */
  getStats(): {
    loadedNodeCount: number;
    totalPointsLoaded: number;
    cachedNodeCount: number;
    cachedMemoryMB: number;
  } {
    const cacheStats = this.nodeCache.getStats();
    return {
      loadedNodeCount: this.renderedNodes.size,
      totalPointsLoaded: this.totalPointsLoaded,
      cachedNodeCount: cacheStats.nodeCount,
      cachedMemoryMB: cacheStats.memoryUsageMB
    };
  }

  /**
   * Destroy and clean up resources
   */
  destroy(): void {
    for (const entry of this.renderedNodes.values()) {
      entry.renderer.destroy();
    }
    this.renderedNodes.clear();
    this.nodeCache.clear();
    this.totalPointsLoaded = 0;

    if (!this.collection.isDestroyed()) {
      this.collection.destroy();
    }

    this.workerPool?.destroy();

    this.initialized = false;
    this.ready = false;
  }

  /**
   * Check if destroyed
   */
  isDestroyed(): boolean {
    return !this.initialized;
  }
}
