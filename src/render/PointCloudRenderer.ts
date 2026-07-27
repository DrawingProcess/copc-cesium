import {
  Primitive,
  Geometry,
  GeometryAttribute,
  BoundingSphere,
  ComponentDatatype,
  PrimitiveType,
  Cartesian3,
  Matrix4,
  Color,
  Material,
  PerInstanceColorAppearance
} from 'cesium';

import type { PointAttributes } from '../types';

/**
 * GPU-based point cloud renderer for CesiumJS
 * Uses Cesium Primitives for efficient rendering
 */
export class PointCloudRenderer {
  private primitive: Primitive | null = null;
  private modelMatrix: Matrix4;
  private pointSize: number;

  constructor(pointSize: number = 2) {
    this.pointSize = pointSize;
    this.modelMatrix = Matrix4.IDENTITY.clone();
  }

  /**
   * Cesium's built-in PerInstanceFlatColorAppearanceVS shader (see
   * node_modules/cesium's PerInstanceColorAppearance.js), with a fixed
   * gl_PointSize assignment added.
   */
  private static buildVertexShaderSource(pointSize: number): string {
    return `in vec3 position3DHigh;
in vec3 position3DLow;
in vec4 color;
in float batchId;

out vec4 v_color;

void main()
{
    vec4 p = czm_computePosition();

    v_color = color;

    gl_Position = czm_modelViewProjectionRelativeToEye * p;
    gl_PointSize = ${pointSize.toFixed(1)};
}
`;
  }


  /**
   * Create primitive from point data
   */
  createPrimitive(
    attributes: PointAttributes,
    colors: Uint8Array
  ): void {
    const pointCount = attributes.positions.length / 3;

    // Create geometry
    const geometry = new Geometry({
      attributes: {
        position: new GeometryAttribute({
          componentDatatype: ComponentDatatype.FLOAT,
          componentsPerAttribute: 3,
          values: attributes.positions
        }),
        color: new GeometryAttribute({
          componentDatatype: ComponentDatatype.UNSIGNED_BYTE,
          componentsPerAttribute: 3,
          normalize: true,
          values: colors
        })
      } as any,
      primitiveType: PrimitiveType.POINTS,
      boundingSphere: BoundingSphere.fromVertices(attributes.positions as unknown as number[])
    });

    // Create primitive
    this.primitive = new Primitive({
      geometryInstances: {
        geometry: geometry,
        modelMatrix: this.modelMatrix
      } as any,
      appearance: new PerInstanceColorAppearance({
        flat: true,
        translucent: false,
        // The default PerInstanceFlatColorAppearance vertex shader never
        // sets gl_PointSize, which leaves it at WebGL's spec default of 1px
        // regardless of `pointSize` - bake it in explicitly.
        vertexShaderSource: PointCloudRenderer.buildVertexShaderSource(this.pointSize)
      }),
      asynchronous: false
    });

    console.log(`Created primitive with ${pointCount} points`);
  }


  /**
   * Update the point size used the next time createPrimitive() is called.
   * gl_PointSize is baked into the shader at creation time, so this alone
   * does not affect an already-created primitive - recreate it to apply.
   */
  setPointSize(pointSize: number): void {
    this.pointSize = pointSize;
  }

  /**
   * Set model matrix for coordinate transformation
   */
  setModelMatrix(matrix: Matrix4): void {
    this.modelMatrix = matrix;
  }

  /**
   * Update primitive
   */
  update(frameState: any): void {
    if (!this.primitive) {
      return;
    }

    // Primitive updates itself, just need to ensure it's in the scene
    // The actual update is handled by Cesium's scene rendering loop
  }

  /**
   * Get the primitive for adding to scene
   */
  getPrimitive(): Primitive | null {
    return this.primitive;
  }

  /**
   * Destroy and release resources
   */
  destroy(): void {
    if (this.primitive && !this.primitive.isDestroyed()) {
      this.primitive.destroy();
      this.primitive = null;
    }
  }

  isDestroyed(): boolean {
    return this.primitive === null || this.primitive.isDestroyed();
  }
}
