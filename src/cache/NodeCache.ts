import type { COPCNode, PointAttributes } from '../types';

/**
 * Cached node data. Only ever holds CPU-side decoded data - nodes that are
 * actively rendered keep their own GPU Primitive elsewhere and are never
 * placed in this cache (see COPCPointCloudProvider).
 */
interface CachedNode {
  node: COPCNode;
  attributes: PointAttributes;
  /** The colors actually used to render this node (post colorMode). */
  renderColors: Uint8Array;
  memorySize: number;
  lastUsed: number;
}

/**
 * Node Cache with LRU eviction
 * Manages memory-efficient caching of point cloud data
 */
export class NodeCache {
  private cache: Map<string, CachedNode> = new Map();
  private maximumMemoryUsage: number; // in bytes
  private currentMemoryUsage = 0;

  constructor(maximumMemoryUsageMB: number = 512) {
    this.maximumMemoryUsage = maximumMemoryUsageMB * 1024 * 1024;
  }

  /**
   * Add a node's decoded data (no longer rendered) to the cache
   */
  add(nodeKey: string, node: COPCNode, attributes: PointAttributes, renderColors: Uint8Array): void {
    // Calculate memory size
    const memorySize = this.calculateMemorySize(attributes, renderColors);

    // Remove old entry if exists
    if (this.cache.has(nodeKey)) {
      this.remove(nodeKey);
    }

    // Evict nodes if necessary to make room
    this.evictToFit(memorySize);

    // Add to cache
    const cached: CachedNode = {
      node,
      attributes,
      renderColors,
      memorySize,
      lastUsed: Date.now()
    };

    this.cache.set(nodeKey, cached);
    this.currentMemoryUsage += memorySize;
  }

  /**
   * Get node from cache
   */
  get(nodeKey: string): CachedNode | undefined {
    const cached = this.cache.get(nodeKey);
    if (cached) {
      // Update last used time
      cached.lastUsed = Date.now();
    }
    return cached;
  }

  /**
   * Check if node is in cache
   */
  has(nodeKey: string): boolean {
    return this.cache.has(nodeKey);
  }

  /**
   * Remove node from cache
   */
  remove(nodeKey: string): void {
    const cached = this.cache.get(nodeKey);
    if (cached) {
      this.currentMemoryUsage -= cached.memorySize;
      this.cache.delete(nodeKey);
    }
  }

  /**
   * Evict nodes to fit new data
   * Uses LRU (Least Recently Used) strategy
   */
  private evictToFit(requiredSize: number): void {
    const targetMemory = this.maximumMemoryUsage - requiredSize;

    while (this.currentMemoryUsage > targetMemory && this.cache.size > 0) {
      // Find least recently used node
      let oldestKey: string | null = null;
      let oldestTime = Infinity;

      for (const [key, cached] of this.cache) {
        if (cached.lastUsed < oldestTime) {
          oldestTime = cached.lastUsed;
          oldestKey = key;
        }
      }

      if (oldestKey) {
        this.remove(oldestKey);
      } else {
        break;
      }
    }
  }

  /**
   * Calculate memory size of point attributes + the colors used to render them
   */
  private calculateMemorySize(attributes: PointAttributes, renderColors: Uint8Array): number {
    let size = 0;

    // Positions (Float32Array)
    size += attributes.positions.byteLength;

    // Colors (Uint8Array)
    if (attributes.colors) {
      size += attributes.colors.byteLength;
    }

    // Intensities (Uint16Array)
    if (attributes.intensities) {
      size += attributes.intensities.byteLength;
    }

    // Classifications (Uint8Array)
    if (attributes.classifications) {
      size += attributes.classifications.byteLength;
    }

    // Colors actually used to render (may differ from attributes.colors
    // when colorMode is 'elevation'/'intensity'/'classification')
    size += renderColors.byteLength;

    // Add overhead for object structure (~256 bytes estimate)
    size += 256;

    return size;
  }

  /**
   * Clear entire cache
   */
  clear(): void {
    for (const key of this.cache.keys()) {
      this.remove(key);
    }
    this.cache.clear();
    this.currentMemoryUsage = 0;
  }

  /**
   * Get cache statistics
   */
  getStats() {
    return {
      nodeCount: this.cache.size,
      memoryUsageMB: this.currentMemoryUsage / 1024 / 1024,
      maxMemoryMB: this.maximumMemoryUsage / 1024 / 1024,
      utilizationPercent: (this.currentMemoryUsage / this.maximumMemoryUsage) * 100
    };
  }

  /**
   * Get all cached node keys
   */
  getKeys(): string[] {
    return Array.from(this.cache.keys());
  }

  /**
   * Update maximum memory usage
   */
  setMaximumMemoryUsage(megabytes: number): void {
    this.maximumMemoryUsage = megabytes * 1024 * 1024;

    // Evict if over new limit
    if (this.currentMemoryUsage > this.maximumMemoryUsage) {
      this.evictToFit(0);
    }
  }
}
