/**
 * Color mode for point cloud rendering
 */
export type ColorMode = 'rgb' | 'intensity' | 'classification' | 'elevation';

/**
 * COPC Provider configuration options
 */
export interface COPCProviderOptions {
  /** URL to the COPC file */
  url: string;

  /** Color rendering mode */
  colorMode?: ColorMode;

  /** Point size in pixels */
  pointSize?: number;

  /** Maximum memory usage in MB */
  maximumMemoryUsage?: number;

  /** Maximum concurrent HTTP requests */
  maximumScreenSpaceError?: number;

  /** Skip LOD levels (for debugging) */
  skipLevels?: number;

  /**
   * URL of the LAZ decoder Web Worker script (see src/workers/laz-decoder.worker.ts).
   * When provided, point data is decoded off the main thread. Left unset,
   * decoding runs on the main thread (the original behavior).
   */
  workerUrl?: string | URL;

  /** Number of decoder workers to spawn when workerUrl is set (default 4) */
  workerPoolSize?: number;
}

/**
 * COPC Node information from hierarchy
 */
export interface COPCNode {
  key: string;
  depth: number;
  x: number;
  y: number;
  z: number;
  offset: number;
  byteSize: number;
  pointCount: number;
}

/**
 * Bounding box
 */
export interface BoundingBox {
  minX: number;
  minY: number;
  minZ: number;
  maxX: number;
  maxY: number;
  maxZ: number;
}

/**
 * Point data attributes
 */
export interface PointAttributes {
  positions: Float32Array;
  colors?: Uint8Array;
  intensities?: Uint16Array;
  classifications?: Uint8Array;
}
