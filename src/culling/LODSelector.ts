import { Cartesian3, Matrix4 } from 'cesium';
import type { COPCNode, BoundingBox } from '../types';

/**
 * LOD (Level of Detail) Selector
 * Determines which nodes to render based on camera distance and screen space error
 */
export class LODSelector {
  private maximumScreenSpaceError: number;
  private spacing: number; // Root node spacing from COPC

  constructor(maximumScreenSpaceError: number, spacing: number) {
    this.maximumScreenSpaceError = maximumScreenSpaceError;
    this.spacing = spacing;
  }

  /**
   * Calculate geometric error for a node at given depth
   * Uses octree spacing: each level halves the spacing
   */
  getGeometricError(depth: number): number {
    return this.spacing / Math.pow(2, depth);
  }

  /**
   * Calculate screen space error for a node
   * Based on distance from camera and geometric error
   *
   * `nodeBounds` is in the point cloud's local (origin-relative, meters)
   * space; `modelMatrix` transforms its center into world/ECEF space to
   * match `cameraPosition` (e.g. frameState.camera.positionWC).
   */
  calculateScreenSpaceError(
    node: COPCNode,
    nodeBounds: BoundingBox,
    cameraPosition: Cartesian3,
    viewport: { width: number; height: number },
    fovy: number,
    modelMatrix: Matrix4
  ): number {
    // Calculate node center in world space
    const centerX = (nodeBounds.minX + nodeBounds.maxX) / 2;
    const centerY = (nodeBounds.minY + nodeBounds.maxY) / 2;
    const centerZ = (nodeBounds.minZ + nodeBounds.maxZ) / 2;
    const nodeCenter = Matrix4.multiplyByPoint(
      modelMatrix,
      new Cartesian3(centerX, centerY, centerZ),
      new Cartesian3()
    );

    // Calculate distance from camera to node
    const distance = Cartesian3.distance(cameraPosition, nodeCenter);

    if (distance === 0) {
      return 0;
    }

    // Get geometric error for this LOD level
    const geometricError = this.getGeometricError(node.depth);

    // Calculate screen space error
    // SSE = (geometric_error * viewport_height) / (2 * distance * tan(fovy/2))
    const sseDenominator = 2 * distance * Math.tan(fovy / 2);
    const sse = (geometricError * viewport.height) / sseDenominator;

    return sse;
  }

  /**
   * Determine if a node should be refined (load children)
   */
  shouldRefine(
    node: COPCNode,
    nodeBounds: BoundingBox,
    cameraPosition: Cartesian3,
    viewport: { width: number; height: number },
    fovy: number,
    modelMatrix: Matrix4
  ): boolean {
    const sse = this.calculateScreenSpaceError(
      node,
      nodeBounds,
      cameraPosition,
      viewport,
      fovy,
      modelMatrix
    );

    // Refine if screen space error exceeds maximum
    return sse > this.maximumScreenSpaceError;
  }

  /**
   * Compute bounding box for a child node
   * Octree subdivision: divide parent box into 8 children
   */
  computeChildBounds(parentBounds: BoundingBox, childIndex: number): BoundingBox {
    const { minX, minY, minZ, maxX, maxY, maxZ } = parentBounds;
    const midX = (minX + maxX) / 2;
    const midY = (minY + maxY) / 2;
    const midZ = (minZ + maxZ) / 2;

    // Child index bits: ZYX
    // 0: 000 (min, min, min)
    // 1: 001 (max, min, min)
    // 2: 010 (min, max, min)
    // 3: 011 (max, max, min)
    // 4: 100 (min, min, max)
    // 5: 101 (max, min, max)
    // 6: 110 (min, max, max)
    // 7: 111 (max, max, max)

    const xBit = childIndex & 1;
    const yBit = (childIndex >> 1) & 1;
    const zBit = (childIndex >> 2) & 1;

    return {
      minX: xBit === 0 ? minX : midX,
      maxX: xBit === 0 ? midX : maxX,
      minY: yBit === 0 ? minY : midY,
      maxY: yBit === 0 ? midY : maxY,
      minZ: zBit === 0 ? minZ : midZ,
      maxZ: zBit === 0 ? midZ : maxZ
    };
  }

  /**
   * Update maximum screen space error
   */
  setMaximumScreenSpaceError(error: number): void {
    this.maximumScreenSpaceError = error;
  }
}
