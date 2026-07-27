// The library (dist/index.esm.js) imports from the npm 'cesium' package,
// while these demo pages load Cesium via the official CDN <script> tag as
// `window.Cesium`. Those are two separate module instances of CesiumJS;
// mixing class instances across them breaks Cesium's internal singletons
// (e.g. ContextLimits), causing errors like "the maximum number of vertex
// texture image units must be greater than zero" even though the real
// WebGL context supports it. Aliasing the 'cesium' specifier to this shim
// (see vite.config.ts resolve.alias) makes the library use the same
// instance as the page instead of bundling a second copy.
const Cesium = window.Cesium;

export const {
  Primitive,
  PrimitiveCollection,
  Geometry,
  GeometryAttribute,
  BoundingSphere,
  ComponentDatatype,
  PrimitiveType,
  Cartesian3,
  Matrix4,
  Transforms,
  Color,
  Material,
  PerInstanceColorAppearance,
  CullingVolume
} = Cesium;
