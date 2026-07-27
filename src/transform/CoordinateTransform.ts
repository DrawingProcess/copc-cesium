import proj4 from 'proj4';
import { Cartesian3, Matrix4, Transforms } from 'cesium';
import type { BoundingBox } from '../types';

/**
 * Coordinate Transformation Utilities
 * Handles CRS transformation from various projections to Cesium's ECEF
 */
export class CoordinateTransform {
  private sourceProjection: string;
  private targetProjection: string = 'EPSG:4326'; // WGS84
  private transformer: any;
  private linearUnitScale: number;

  constructor(wkt: string) {
    this.sourceProjection = this.parseWKT(wkt);
    this.linearUnitScale = this.parseLinearUnitScale(this.sourceProjection);
    this.initializeTransformer();
  }

  /**
   * Parse WKT and extract projection
   */
  private parseWKT(wkt: string): string {
    // COPC files commonly embed a compound CRS (horizontal + vertical, e.g.
    // "COMPD_CS[...]"). proj4's WKT parser only understands a top-level
    // PROJCS/GEOGCS, so pull out just the horizontal component for
    // reprojecting X/Y; Z is passed through unchanged regardless.
    if (wkt.includes('COMPD_CS[')) {
      wkt = this.extractHorizontalCRS(wkt);
    }

    // Common Korean projections (matched by name/code since their WKT isn't
    // always fully parseable by proj4's WKT parser)
    if (wkt.includes('Korea_2000') || wkt.includes('5186')) {
      return 'EPSG:5186'; // Korea 2000 / Central Belt
    }
    if (wkt.includes('5187')) {
      return 'EPSG:5187'; // Korea 2000 / Central Belt 2010
    }
    if (wkt.includes('5185')) {
      return 'EPSG:5185'; // Korea 2000 / West Belt
    }

    // If WKT contains projection info, use it directly
    if (wkt.length > 0) {
      return wkt;
    }

    // Default to WGS84
    return 'EPSG:4326';
  }

  /**
   * Extract the horizontal PROJCS/GEOGCS node from a compound CRS WKT
   * by scanning for its balanced brackets.
   */
  private extractHorizontalCRS(wkt: string): string {
    const start = wkt.indexOf('PROJCS[');
    const idx = start >= 0 ? start : wkt.indexOf('GEOGCS[');
    if (idx < 0) {
      return wkt;
    }

    let depth = 0;
    for (let i = idx; i < wkt.length; i++) {
      if (wkt[i] === '[') {
        depth++;
      } else if (wkt[i] === ']') {
        depth--;
        if (depth === 0) {
          return wkt.slice(idx, i + 1);
        }
      }
    }

    return wkt;
  }

  /**
   * Extract the linear (X/Y) unit-to-meters factor from a PROJCS WKT, e.g.
   * `UNIT["foot", 0.3048, ...]`. A PROJCS always nests a GEOGCS with its own
   * (angular, degree) UNIT clause earlier in the string, so the *last*
   * UNIT[...] match is the projected CRS's own linear unit.
   */
  private parseLinearUnitScale(projection: string): number {
    if (!projection.includes('PROJCS[')) {
      return 1;
    }

    const matches = [...projection.matchAll(/UNIT\[\s*"[^"]*"\s*,\s*([0-9.]+)/g)];
    if (matches.length === 0) {
      return 1;
    }

    return parseFloat(matches[matches.length - 1][1]);
  }

  /**
   * Initialize proj4 transformer
   */
  private initializeTransformer(): void {
    // Register common Korean projections
    proj4.defs('EPSG:5186',
      '+proj=tmerc +lat_0=38 +lon_0=127 +k=1 +x_0=200000 +y_0=600000 +ellps=GRS80 +units=m +no_defs');
    proj4.defs('EPSG:5187',
      '+proj=tmerc +lat_0=38 +lon_0=129 +k=1 +x_0=200000 +y_0=600000 +ellps=GRS80 +units=m +no_defs');
    proj4.defs('EPSG:5185',
      '+proj=tmerc +lat_0=38 +lon_0=125 +k=1 +x_0=200000 +y_0=600000 +ellps=GRS80 +units=m +no_defs');

    if (this.sourceProjection !== this.targetProjection) {
      this.transformer = proj4(this.sourceProjection, this.targetProjection);
    }
  }

  /**
   * Transform a single point to WGS84
   */
  transformToWGS84(x: number, y: number, z: number = 0): [number, number, number] {
    if (!this.transformer) {
      return [x, y, z];
    }

    const [lon, lat] = this.transformer.forward([x, y]);
    return [lon, lat, z];
  }

  /**
   * Transform multiple points to WGS84
   */
  transformPointsToWGS84(
    positions: Float32Array
  ): Float32Array {
    if (!this.transformer) {
      return positions;
    }

    const pointCount = positions.length / 3;
    const transformed = new Float32Array(positions.length);

    for (let i = 0; i < pointCount; i++) {
      const x = positions[i * 3];
      const y = positions[i * 3 + 1];
      const z = positions[i * 3 + 2];

      const [lon, lat, alt] = this.transformToWGS84(x, y, z);
      transformed[i * 3] = lon;
      transformed[i * 3 + 1] = lat;
      transformed[i * 3 + 2] = alt;
    }

    return transformed;
  }

  /**
   * Compute model matrix for relative coordinates
   * More efficient than transforming every point
   */
  computeModelMatrix(
    originX: number,
    originY: number,
    originZ: number = 0
  ): Matrix4 {
    // Transform origin to WGS84
    const [lon, lat, alt] = this.transformToWGS84(originX, originY, originZ);

    // Create Cartesian3 from geographic coordinates
    const origin = Cartesian3.fromDegrees(lon, lat, alt);

    // Create ENU (East-North-Up) transform at origin
    return Transforms.eastNorthUpToFixedFrame(origin);
  }

  /**
   * Transform points to relative coordinates around origin
   * Used with ModelMatrix approach for GPU efficiency
   */
  toRelativeCoordinates(
    positions: Float32Array,
    originX: number,
    originY: number,
    originZ: number = 0
  ): Float32Array {
    const pointCount = positions.length / 3;
    const relative = new Float32Array(positions.length);

    for (let i = 0; i < pointCount; i++) {
      relative[i * 3] = (positions[i * 3] - originX) * this.linearUnitScale;
      relative[i * 3 + 1] = (positions[i * 3 + 1] - originY) * this.linearUnitScale;
      relative[i * 3 + 2] = (positions[i * 3 + 2] - originZ) * this.linearUnitScale;
    }

    return relative;
  }

  /**
   * Transform a bounding box to relative (origin-centered, meters) coordinates
   * using the same convention as toRelativeCoordinates.
   */
  toRelativeBounds(
    bounds: BoundingBox,
    originX: number,
    originY: number,
    originZ: number = 0
  ): BoundingBox {
    return {
      minX: (bounds.minX - originX) * this.linearUnitScale,
      maxX: (bounds.maxX - originX) * this.linearUnitScale,
      minY: (bounds.minY - originY) * this.linearUnitScale,
      maxY: (bounds.maxY - originY) * this.linearUnitScale,
      minZ: (bounds.minZ - originZ) * this.linearUnitScale,
      maxZ: (bounds.maxZ - originZ) * this.linearUnitScale
    };
  }

  /**
   * Check if transformation is needed
   */
  needsTransformation(): boolean {
    return this.sourceProjection !== this.targetProjection;
  }

  /**
   * Get source projection
   */
  getSourceProjection(): string {
    return this.sourceProjection;
  }

  /**
   * Get the linear unit-to-meters scale factor (1 if already in meters)
   */
  getLinearUnitScale(): number {
    return this.linearUnitScale;
  }
}
