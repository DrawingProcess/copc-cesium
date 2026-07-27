import { CullingVolume, Cartesian3, Matrix4, BoundingSphere } from 'cesium';
import type { BoundingBox } from '../types';

/**
 * Frustum Culler
 * Determines which nodes are visible in the camera frustum
 */
export class FrustumCuller {
  /**
   * Test if a bounding box intersects the frustum.
   *
   * `bounds` is expected in the point cloud's local (origin-relative,
   * meters) space; `modelMatrix` transforms it into world/ECEF space,
   * matching the space the Cesium `cullingVolume` operates in.
   */
  static intersectsFrustum(
    bounds: BoundingBox,
    cullingVolume: CullingVolume,
    modelMatrix: Matrix4
  ): boolean {
    // Create 8 corner points of the bounding box, transformed to world space
    const corners = [
      new Cartesian3(bounds.minX, bounds.minY, bounds.minZ),
      new Cartesian3(bounds.maxX, bounds.minY, bounds.minZ),
      new Cartesian3(bounds.minX, bounds.maxY, bounds.minZ),
      new Cartesian3(bounds.maxX, bounds.maxY, bounds.minZ),
      new Cartesian3(bounds.minX, bounds.minY, bounds.maxZ),
      new Cartesian3(bounds.maxX, bounds.minY, bounds.maxZ),
      new Cartesian3(bounds.minX, bounds.maxY, bounds.maxZ),
      new Cartesian3(bounds.maxX, bounds.maxY, bounds.maxZ)
    ].map(corner => Matrix4.multiplyByPoint(modelMatrix, corner, corner));

    // Test if bounding box intersects frustum
    // INTERSECT = 0, INSIDE = 1, OUTSIDE = -1
    const visibility = cullingVolume.computeVisibility(
      this.createBoundingSphere(corners)
    );

    return visibility !== -1; // Not completely outside
  }

  /**
   * Create a bounding sphere from corner points
   * Simple approximation using center and max distance
   */
  private static createBoundingSphere(corners: Cartesian3[]): BoundingSphere {
    // Calculate center
    const center = new Cartesian3(0, 0, 0);
    for (const corner of corners) {
      Cartesian3.add(center, corner, center);
    }
    Cartesian3.multiplyByScalar(center, 1 / corners.length, center);

    // Calculate radius (max distance from center to corner)
    let radiusSquared = 0;
    for (const corner of corners) {
      const distSquared = Cartesian3.distanceSquared(center, corner);
      if (distSquared > radiusSquared) {
        radiusSquared = distSquared;
      }
    }

    return new BoundingSphere(center, Math.sqrt(radiusSquared));
  }

  /**
   * Test if a point is inside the frustum
   */
  static pointInFrustum(
    point: Cartesian3,
    cullingVolume: CullingVolume
  ): boolean {
    const visibility = cullingVolume.computeVisibility(
      new BoundingSphere(point, 0)
    );

    return visibility !== -1;
  }

  /**
   * Conservative frustum test using bounding box center
   * Faster but less accurate than full intersection test
   */
  static conservativeTest(
    bounds: BoundingBox,
    cullingVolume: CullingVolume,
    modelMatrix: Matrix4
  ): boolean {
    const centerX = (bounds.minX + bounds.maxX) / 2;
    const centerY = (bounds.minY + bounds.maxY) / 2;
    const centerZ = (bounds.minZ + bounds.maxZ) / 2;
    const center = Matrix4.multiplyByPoint(
      modelMatrix,
      new Cartesian3(centerX, centerY, centerZ),
      new Cartesian3()
    );

    // Calculate approximate radius (modelMatrix is rotation+translation only,
    // so distances - and therefore the radius - are preserved)
    const dx = bounds.maxX - bounds.minX;
    const dy = bounds.maxY - bounds.minY;
    const dz = bounds.maxZ - bounds.minZ;
    const radius = Math.sqrt(dx * dx + dy * dy + dz * dz) / 2;

    const visibility = cullingVolume.computeVisibility(
      new BoundingSphere(center, radius)
    );

    return visibility !== -1;
  }
}
