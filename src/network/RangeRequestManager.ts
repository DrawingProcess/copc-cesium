/**
 * HTTP Range Request Manager
 * Handles efficient partial file requests with prioritization and abort support
 */
export class RangeRequestManager {
  private url: string;
  private pendingRequests: Map<string, AbortController> = new Map();
  private maxConcurrentRequests: number;
  private activeRequests = 0;
  private requestQueue: QueuedRequest[] = [];

  constructor(url: string, maxConcurrentRequests: number = 6) {
    this.url = url;
    this.maxConcurrentRequests = maxConcurrentRequests;
  }

  /**
   * Fetch a byte range from the file
   */
  async fetchRange(
    offset: number,
    length: number,
    priority: number = 0,
    nodeKey?: string
  ): Promise<ArrayBuffer> {
    const key = nodeKey || `${offset}-${length}`;

    // Check if already requested
    if (this.pendingRequests.has(key)) {
      throw new Error(`Request already pending for ${key}`);
    }

    // Create abort controller
    const controller = new AbortController();
    this.pendingRequests.set(key, controller);

    let slotAcquired = false;
    try {
      // Wait for a concurrency slot, respecting priority order
      await this.acquireSlot(key, priority);
      slotAcquired = true;

      // Perform HTTP Range Request
      const response = await fetch(this.url, {
        headers: {
          'Range': `bytes=${offset}-${offset + length - 1}`,
          'Accept-Encoding': 'identity' // Prevent compression interfering with ranges
        },
        signal: controller.signal
      });

      if (!response.ok) {
        if (response.status === 416) {
          throw new Error(`Range not satisfiable: ${offset}-${offset + length - 1}`);
        }
        throw new Error(`HTTP error ${response.status}: ${response.statusText}`);
      }

      // Check if server supports range requests
      const contentRange = response.headers.get('Content-Range');
      if (!contentRange && response.status !== 206) {
        console.warn('Server may not support range requests');
      }

      const buffer = await response.arrayBuffer();

      // Validate returned data size
      if (buffer.byteLength !== length) {
        console.warn(
          `Expected ${length} bytes, received ${buffer.byteLength} bytes`
        );
      }

      return buffer;
    } finally {
      this.pendingRequests.delete(key);
      // Only release a slot if one was actually acquired (a request
      // cancelled while still queued never consumed one).
      if (slotAcquired) {
        this.activeRequests--;
        this.processQueue();
      }
    }
  }

  /**
   * Fetch multiple adjacent ranges and merge them
   * Optimizes small adjacent requests into single larger request
   */
  async fetchMergedRanges(
    ranges: Array<{ offset: number; length: number; nodeKey: string }>,
    mergeThreshold: number = 4096
  ): Promise<Map<string, ArrayBuffer>> {
    if (ranges.length === 0) {
      return new Map();
    }

    // Sort ranges by offset
    const sorted = [...ranges].sort((a, b) => a.offset - b.offset);

    // Merge adjacent ranges
    const merged: Array<{
      offset: number;
      length: number;
      nodes: Array<{ offset: number; length: number; nodeKey: string }>;
    }> = [];

    let current = {
      offset: sorted[0].offset,
      length: sorted[0].length,
      nodes: [sorted[0]]
    };

    for (let i = 1; i < sorted.length; i++) {
      const range = sorted[i];
      const gap = range.offset - (current.offset + current.length);

      if (gap <= mergeThreshold) {
        // Merge ranges
        current.length = range.offset + range.length - current.offset;
        current.nodes.push(range);
      } else {
        // Start new merged range
        merged.push(current);
        current = {
          offset: range.offset,
          length: range.length,
          nodes: [range]
        };
      }
    }
    merged.push(current);

    console.log(`Merged ${ranges.length} requests into ${merged.length} requests`);

    // Fetch merged ranges
    const results = new Map<string, ArrayBuffer>();

    for (const mergedRange of merged) {
      const buffer = await this.fetchRange(
        mergedRange.offset,
        mergedRange.length,
        0,
        `merged-${mergedRange.offset}`
      );

      // Split buffer back into individual node buffers
      for (const node of mergedRange.nodes) {
        const relativeOffset = node.offset - mergedRange.offset;
        const nodeBuffer = buffer.slice(relativeOffset, relativeOffset + node.length);
        results.set(node.nodeKey, nodeBuffer);
      }
    }

    return results;
  }

  /**
   * Cancel a pending request (whether currently in-flight or still queued)
   */
  cancelRequest(nodeKey: string): void {
    const controller = this.pendingRequests.get(nodeKey);
    if (controller) {
      controller.abort();
      this.pendingRequests.delete(nodeKey);
    }

    const queuedIndex = this.requestQueue.findIndex(request => request.key === nodeKey);
    if (queuedIndex !== -1) {
      const [queued] = this.requestQueue.splice(queuedIndex, 1);
      queued.cancel();
    }
  }

  /**
   * Cancel all pending requests
   */
  cancelAll(): void {
    for (const controller of this.pendingRequests.values()) {
      controller.abort();
    }
    this.pendingRequests.clear();

    for (const queued of this.requestQueue) {
      queued.cancel();
    }
    this.requestQueue = [];
  }

  /**
   * Resolve once a concurrency slot is available, higher-priority callers
   * first. If cancelled while still queued, rejects with an AbortError
   * instead of leaving the caller waiting forever.
   */
  private acquireSlot(key: string, priority: number): Promise<void> {
    if (this.activeRequests < this.maxConcurrentRequests) {
      this.activeRequests++;
      return Promise.resolve();
    }

    return new Promise((resolve, reject) => {
      this.requestQueue.push({
        key,
        priority,
        execute: () => {
          this.activeRequests++;
          resolve();
        },
        cancel: () => {
          reject(new DOMException('Aborted while queued', 'AbortError'));
        }
      });
    });
  }

  /**
   * Hand the next-highest-priority queued request a freed concurrency slot
   */
  private processQueue(): void {
    if (this.activeRequests >= this.maxConcurrentRequests || this.requestQueue.length === 0) {
      return;
    }

    // Sort queue by priority (higher first)
    this.requestQueue.sort((a, b) => b.priority - a.priority);

    const next = this.requestQueue.shift();
    next?.execute();
  }

  /**
   * Check if server supports range requests
   */
  async checkRangeSupport(): Promise<boolean> {
    try {
      const response = await fetch(this.url, {
        method: 'HEAD'
      });

      const acceptRanges = response.headers.get('Accept-Ranges');
      return acceptRanges === 'bytes';
    } catch (error) {
      console.error('Failed to check range support:', error);
      return false;
    }
  }

  /**
   * Get statistics
   */
  getStats() {
    return {
      activeRequests: this.activeRequests,
      pendingRequests: this.pendingRequests.size,
      queuedRequests: this.requestQueue.length
    };
  }
}

interface QueuedRequest {
  key: string;
  priority: number;
  execute: () => void;
  cancel: () => void;
}
