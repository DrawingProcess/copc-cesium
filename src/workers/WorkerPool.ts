import type { PointAttributes } from '../types';

/**
 * Decode request
 */
interface DecodeRequest {
  id: number;
  nodeKey: string;
  buffer: ArrayBuffer;
  pointCount: number;
  offset: number;
  byteSize: number;
  copcMetadata: any;
}

/**
 * Decode result
 */
export interface DecodeResult {
  nodeKey: string;
  attributes: PointAttributes;
}

/**
 * Web Worker Pool for LAZ decoding
 * Manages multiple worker threads for parallel decoding
 */
export class WorkerPool {
  private workers: Worker[] = [];
  private availableWorkers: Worker[] = [];
  private pendingRequests: Map<number, {
    resolve: (result: DecodeResult) => void;
    reject: (error: Error) => void;
  }> = new Map();
  // Requests waiting for a worker to free up, in FIFO order.
  private pendingQueue: DecodeRequest[] = [];
  private nodeKeyToRequestId: Map<string, number> = new Map();
  private requestId = 0;
  private workerPath: string | URL;

  constructor(workerPath: string | URL, poolSize: number = 4) {
    this.workerPath = workerPath;
    this.initializeWorkers(poolSize);
  }

  /**
   * Initialize worker pool
   */
  private initializeWorkers(poolSize: number): void {
    for (let i = 0; i < poolSize; i++) {
      const worker = new Worker(this.workerPath, { type: 'module' });

      worker.onmessage = (event) => {
        this.handleWorkerMessage(worker, event.data);
      };

      worker.onerror = (error) => {
        console.error('Worker error:', error);
      };

      this.workers.push(worker);
      this.availableWorkers.push(worker);
    }

    console.log(`Initialized worker pool with ${poolSize} workers`);
  }

  /**
   * Handle message from worker
   */
  private handleWorkerMessage(worker: Worker, message: any): void {
    const { type, id, nodeKey } = message;

    if (type === 'decoded') {
      const request = this.pendingRequests.get(id);
      if (request) {
        const attributes: PointAttributes = {
          positions: message.positions,
          colors: message.colors,
          intensities: message.intensities,
          classifications: message.classifications
        };

        request.resolve({
          nodeKey,
          attributes
        });

        this.pendingRequests.delete(id);
        this.nodeKeyToRequestId.delete(nodeKey);
      }

      // Return worker to available pool
      this.availableWorkers.push(worker);
      this.processQueue();
    } else if (type === 'error') {
      const request = this.pendingRequests.get(id);
      if (request) {
        request.reject(new Error(message.error));
        this.pendingRequests.delete(id);
        this.nodeKeyToRequestId.delete(nodeKey);
      }

      // Return worker to available pool
      this.availableWorkers.push(worker);
      this.processQueue();
    }
  }

  /**
   * Decode LAZ data in worker
   */
  async decode(
    nodeKey: string,
    buffer: ArrayBuffer,
    pointCount: number,
    offset: number,
    byteSize: number,
    copcMetadata: any
  ): Promise<DecodeResult> {
    return new Promise((resolve, reject) => {
      const id = this.requestId++;

      const request: DecodeRequest = {
        id,
        nodeKey,
        buffer,
        pointCount,
        offset,
        byteSize,
        copcMetadata
      };

      this.pendingRequests.set(id, { resolve, reject });
      this.nodeKeyToRequestId.set(nodeKey, id);

      if (this.availableWorkers.length > 0) {
        this.dispatch(request);
      } else {
        this.pendingQueue.push(request);
      }
    });
  }

  /**
   * Cancel a request that's still waiting for a worker (a no-op once it's
   * already been dispatched - an in-progress decode can't be interrupted).
   */
  cancel(nodeKey: string): void {
    const id = this.nodeKeyToRequestId.get(nodeKey);
    if (id === undefined) {
      return;
    }

    const queueIndex = this.pendingQueue.findIndex(request => request.id === id);
    if (queueIndex === -1) {
      return;
    }

    this.pendingQueue.splice(queueIndex, 1);
    this.pendingRequests.get(id)?.reject(new DOMException('Cancelled while queued', 'AbortError'));
    this.pendingRequests.delete(id);
    this.nodeKeyToRequestId.delete(nodeKey);
  }

  /**
   * Send a request to a free worker, transferring the input buffer.
   */
  private dispatch(request: DecodeRequest): void {
    const worker = this.availableWorkers.pop()!;
    worker.postMessage({
      type: 'decode',
      ...request
    }, [request.buffer]); // Transfer buffer ownership
  }

  /**
   * Hand the oldest queued request a freed-up worker
   */
  private processQueue(): void {
    if (this.availableWorkers.length === 0 || this.pendingQueue.length === 0) {
      return;
    }

    const next = this.pendingQueue.shift()!;
    this.dispatch(next);
  }

  /**
   * Terminate all workers
   */
  destroy(): void {
    for (const worker of this.workers) {
      worker.terminate();
    }
    this.workers = [];
    this.availableWorkers = [];
    this.pendingRequests.clear();
    this.pendingQueue = [];
    this.nodeKeyToRequestId.clear();
  }

  /**
   * Get pool statistics
   */
  getStats() {
    return {
      totalWorkers: this.workers.length,
      availableWorkers: this.availableWorkers.length,
      pendingRequests: this.pendingRequests.size,
      queuedRequests: this.pendingQueue.length
    };
  }
}
