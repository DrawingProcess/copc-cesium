import { Copc, Hierarchy } from 'copc';
import { RangeRequestManager } from '../network/RangeRequestManager';
import type { COPCNode, BoundingBox } from '../types';

/**
 * COPC file loader and parser
 * Handles COPC file reading and hierarchy traversal
 */
export class COPCLoader {
  private url: string;
  private copc: any = null;
  private rootNode: COPCNode | null = null;
  // Hierarchy nodes discovered so far, keyed by octree key ("d-x-y-z").
  private nodeMap: Map<string, COPCNode> = new Map();
  // Sub-hierarchy pages not yet fetched, keyed by the octree key at which they start.
  private pageMap: Map<string, Hierarchy.Page> = new Map();
  private requestManager: RangeRequestManager;

  constructor(url: string) {
    this.url = url;
    this.requestManager = new RangeRequestManager(url);
  }

  /**
   * Build a copc.js Getter that routes through RangeRequestManager instead
   * of copc.js issuing its own unmanaged fetch() per range - this gives us
   * concurrency limiting, priority ordering, and per-node cancellation.
   */
  private createGetter(priority: number = 0, nodeKey?: string) {
    return async (begin: number, end: number): Promise<Uint8Array> => {
      const buffer = await this.requestManager.fetchRange(begin, end - begin, priority, nodeKey);
      return new Uint8Array(buffer);
    };
  }

  /**
   * Initialize COPC file and load metadata
   */
  async initialize(): Promise<void> {
    // Create COPC instance from URL
    this.copc = await Copc.create(this.createGetter());

    // Load root hierarchy page
    const { nodes, pages } = await Copc.loadHierarchyPage(
      this.createGetter(),
      this.copc.info.rootHierarchyPage
    );
    this.mergeHierarchyPage(nodes, pages);

    const rootKey = '0-0-0-0';
    const root = this.nodeMap.get(rootKey);
    if (!root) {
      throw new Error('Failed to load COPC root node');
    }

    this.rootNode = root;
  }

  /**
   * Merge a fetched hierarchy page's nodes/sub-pages into the known hierarchy.
   */
  private mergeHierarchyPage(nodes: Hierarchy.Node.Map, pages: Hierarchy.Page.Map): void {
    for (const [key, node] of Object.entries(nodes)) {
      if (!node) {
        continue;
      }
      const [d, x, y, z] = key.split('-').map(Number);
      this.nodeMap.set(key, {
        key,
        depth: d,
        x,
        y,
        z,
        offset: node.pointDataOffset,
        byteSize: node.pointDataLength,
        pointCount: node.pointCount
      });
    }

    for (const [key, page] of Object.entries(pages)) {
      if (page) {
        this.pageMap.set(key, page);
      }
    }
  }

  /**
   * Get COPC metadata
   */
  getMetadata() {
    if (!this.copc) {
      throw new Error('COPC not initialized');
    }

    return {
      header: this.copc.header,
      info: this.copc.info,
      wkt: this.copc.wkt,
      bounds: this.getBounds()
    };
  }

  /**
   * Get bounding box from COPC info
   */
  getBounds(): BoundingBox {
    if (!this.copc) {
      throw new Error('COPC not initialized');
    }

    const cube = this.copc.info.cube;
    return {
      minX: cube[0],
      minY: cube[1],
      minZ: cube[2],
      maxX: cube[3],
      maxY: cube[4],
      maxZ: cube[5]
    };
  }

  /**
   * Get root node
   */
  getRootNode(): COPCNode {
    if (!this.rootNode) {
      throw new Error('COPC not initialized');
    }
    return this.rootNode;
  }

  /**
   * Fetch a node's raw (still LAZ-compressed) point data bytes, without
   * decoding them - used for the Web Worker decode path, where decoding
   * happens off the main thread.
   */
  async loadNodeData(node: COPCNode, priority: number = 0): Promise<ArrayBuffer> {
    return this.requestManager.fetchRange(
      node.offset,
      node.byteSize,
      priority,
      node.key
    );
  }

  /**
   * Minimal Copc payload needed by copc.js's loadPointDataView (just the
   * LAS header + extra-bytes descriptors) - small enough to postMessage to
   * a worker without shipping the whole Copc object (vlrs/wkt/etc).
   */
  getCopcHeader(): { header: any; eb: any } {
    if (!this.copc) {
      throw new Error('COPC not initialized');
    }
    return { header: this.copc.header, eb: this.copc.eb };
  }

  /**
   * Load multiple nodes efficiently using merged range requests
   */
  async loadMultipleNodes(nodes: COPCNode[]): Promise<Map<string, ArrayBuffer>> {
    const ranges = nodes.map(node => ({
      offset: node.offset,
      length: node.byteSize,
      nodeKey: node.key
    }));

    return this.requestManager.fetchMergedRanges(ranges);
  }

  /**
   * Cancel loading a specific node
   */
  cancelNode(nodeKey: string): void {
    this.requestManager.cancelRequest(nodeKey);
  }

  /**
   * Cancel all pending requests
   */
  cancelAllRequests(): void {
    this.requestManager.cancelAll();
  }

  /**
   * Decode LAZ compressed point data.
   * `priority` and the node's key (used for cancellation via cancelNode())
   * are threaded through to RangeRequestManager.
   */
  async decodePointData(node: COPCNode, priority: number = 0): Promise<any> {
    if (!this.copc) {
      throw new Error('COPC not initialized');
    }

    // Load point data view using copc.js (expects Hierarchy.Node field names)
    const view = await Copc.loadPointDataView(this.createGetter(priority, node.key), this.copc, {
      pointDataOffset: node.offset,
      pointDataLength: node.byteSize,
      pointCount: node.pointCount
    } as any);

    return view;
  }

  /**
   * Load child nodes for a given parent node.
   * Fetches the sub-hierarchy page for a child key if it isn't in
   * nodeMap yet (COPC hierarchy pages split for large octrees).
   */
  async loadChildNodes(parentNode: COPCNode): Promise<COPCNode[]> {
    const children: COPCNode[] = [];
    const childDepth = parentNode.depth + 1;

    for (let i = 0; i < 8; i++) {
      const childKey = `${childDepth}-${parentNode.x * 2 + (i & 1)}-${parentNode.y * 2 + ((i >> 1) & 1)}-${parentNode.z * 2 + ((i >> 2) & 1)}`;

      let node = this.nodeMap.get(childKey);
      if (!node && this.pageMap.has(childKey)) {
        const page = this.pageMap.get(childKey)!;
        this.pageMap.delete(childKey);
        const { nodes, pages } = await Copc.loadHierarchyPage(
          this.createGetter(0, `hierarchy-${childKey}`),
          page
        );
        this.mergeHierarchyPage(nodes, pages);
        node = this.nodeMap.get(childKey);
      }

      if (node) {
        children.push(node);
      }
    }

    return children;
  }

  /**
   * Get point spacing (resolution) for LOD calculation
   */
  getSpacing(): number {
    if (!this.copc) {
      throw new Error('COPC not initialized');
    }
    return this.copc.info.spacing;
  }
}
