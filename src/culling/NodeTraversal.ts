import { CullingVolume, Cartesian3, Matrix4 } from 'cesium';
import { LODSelector } from './LODSelector';
import { FrustumCuller } from './FrustumCuller';
import type { COPCNode, BoundingBox } from '../types';

/**
 * Result of node traversal
 */
export interface TraversalResult {
  /** Nodes to render (visible and at appropriate LOD) */
  visibleNodes: COPCNode[];

  /** Nodes to load (children of nodes that need refinement) */
  nodesToLoad: COPCNode[];

  /** Nodes to unload (no longer visible or needed) */
  nodesToUnload: string[];
}

/**
 * Node Traversal System
 * Traverses COPC octree hierarchy based on camera frustum and LOD
 */
export class NodeTraversal {
  private lodSelector: LODSelector;
  private rootBounds: BoundingBox;
  private loadedNodes: Map<string, COPCNode> = new Map();

  constructor(lodSelector: LODSelector, rootBounds: BoundingBox) {
    this.lodSelector = lodSelector;
    this.rootBounds = rootBounds;
  }

  /**
   * Traverse octree and determine visible nodes
   */
  traverse(
    rootNode: COPCNode,
    cameraPosition: Cartesian3,
    cullingVolume: CullingVolume,
    viewport: { width: number; height: number },
    fovy: number,
    modelMatrix: Matrix4
  ): TraversalResult {
    const visibleNodes: COPCNode[] = [];
    const nodesToLoad: COPCNode[] = [];
    const nodesToUnload: string[] = [];

    // Track which loaded nodes are still needed
    const stillNeeded = new Set<string>();

    // Start traversal from root
    this.traverseNode(
      rootNode,
      this.rootBounds,
      cameraPosition,
      cullingVolume,
      viewport,
      fovy,
      modelMatrix,
      visibleNodes,
      nodesToLoad,
      stillNeeded
    );

    // Determine which loaded nodes to unload
    for (const key of this.loadedNodes.keys()) {
      if (!stillNeeded.has(key)) {
        nodesToUnload.push(key);
      }
    }

    return {
      visibleNodes,
      nodesToLoad,
      nodesToUnload
    };
  }

  /**
   * Recursively traverse a node
   */
  private traverseNode(
    node: COPCNode,
    bounds: BoundingBox,
    cameraPosition: Cartesian3,
    cullingVolume: CullingVolume,
    viewport: { width: number; height: number },
    fovy: number,
    modelMatrix: Matrix4,
    visibleNodes: COPCNode[],
    nodesToLoad: COPCNode[],
    stillNeeded: Set<string>
  ): void {
    // Frustum culling test
    if (!FrustumCuller.intersectsFrustum(bounds, cullingVolume, modelMatrix)) {
      return; // Node not visible, skip entire subtree
    }

    // Mark node as still needed
    stillNeeded.add(node.key);

    // LOD selection: should we refine this node?
    const shouldRefine = this.lodSelector.shouldRefine(
      node,
      bounds,
      cameraPosition,
      viewport,
      fovy,
      modelMatrix
    );

    if (shouldRefine) {
      // Need to refine - try to load/render children
      const children = this.getChildNodes(node);

      if (children.length > 0) {
        // Children available, traverse them
        for (let i = 0; i < children.length; i++) {
          const child = children[i];
          const childBounds = this.lodSelector.computeChildBounds(bounds, i);

          this.traverseNode(
            child,
            childBounds,
            cameraPosition,
            cullingVolume,
            viewport,
            fovy,
            modelMatrix,
            visibleNodes,
            nodesToLoad,
            stillNeeded
          );
        }
      } else {
        // Children not loaded yet
        // Add current node to visible list (temporary)
        // And request children to be loaded
        visibleNodes.push(node);
        nodesToLoad.push(node);
      }
    } else {
      // Don't refine - render this node
      visibleNodes.push(node);
    }
  }

  /**
   * Get child nodes (from cache or return empty if not loaded)
   */
  private getChildNodes(parent: COPCNode): COPCNode[] {
    const children: COPCNode[] = [];

    for (let i = 0; i < 8; i++) {
      const childKey = this.computeChildKey(parent, i);
      const child = this.loadedNodes.get(childKey);

      if (child) {
        children.push(child);
      }
    }

    return children;
  }

  /**
   * Compute child node key based on octree indexing
   */
  private computeChildKey(parent: COPCNode, childIndex: number): string {
    const childDepth = parent.depth + 1;
    const childX = parent.x * 2 + (childIndex & 1);
    const childY = parent.y * 2 + ((childIndex >> 1) & 1);
    const childZ = parent.z * 2 + ((childIndex >> 2) & 1);

    return `${childDepth}-${childX}-${childY}-${childZ}`;
  }

  /**
   * Register a loaded node
   */
  registerNode(node: COPCNode): void {
    this.loadedNodes.set(node.key, node);
  }

  /**
   * Unregister a node
   */
  unregisterNode(key: string): void {
    this.loadedNodes.delete(key);
  }

  /**
   * Get all loaded nodes
   */
  getLoadedNodes(): Map<string, COPCNode> {
    return this.loadedNodes;
  }

  /**
   * Clear all loaded nodes
   */
  clear(): void {
    this.loadedNodes.clear();
  }
}
