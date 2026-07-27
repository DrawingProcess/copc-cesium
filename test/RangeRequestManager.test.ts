import { RangeRequestManager } from '../src/network/RangeRequestManager';

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason?: unknown) => void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function fakeResponse(byteLength: number, signal?: AbortSignal): Response {
  return {
    ok: true,
    status: 206,
    statusText: 'Partial Content',
    headers: new Headers({ 'Content-Range': `bytes 0-${byteLength - 1}/999999` }),
    arrayBuffer: async () => {
      if (signal?.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }
      return new ArrayBuffer(byteLength);
    }
  } as unknown as Response;
}

describe('RangeRequestManager', () => {
  let fetchMock: jest.Mock;

  beforeEach(() => {
    fetchMock = jest.fn();
    (global as any).fetch = fetchMock;
  });

  it('limits concurrent requests and dispatches queued ones once a slot frees up', async () => {
    const manager = new RangeRequestManager('http://example.com/file.laz', 2);

    const inFlight = [deferred<Response>(), deferred<Response>(), deferred<Response>()];
    fetchMock
      .mockImplementationOnce(() => inFlight[0].promise)
      .mockImplementationOnce(() => inFlight[1].promise)
      .mockImplementationOnce(() => inFlight[2].promise);

    const p1 = manager.fetchRange(0, 10, 0, 'a');
    const p2 = manager.fetchRange(10, 10, 0, 'b');
    const p3 = manager.fetchRange(20, 10, 0, 'c');

    // Let microtasks settle so acquireSlot() resolves for the first two.
    await Promise.resolve();
    await Promise.resolve();

    expect(fetchMock).toHaveBeenCalledTimes(2);
    // pendingRequests tracks every request that holds an AbortController
    // (active or still queued), not just the ones currently in flight.
    expect(manager.getStats()).toEqual({ activeRequests: 2, pendingRequests: 3, queuedRequests: 1 });

    // Freeing a slot should let the third (queued) request start.
    inFlight[0].resolve(fakeResponse(10));
    await p1;
    await Promise.resolve();
    await Promise.resolve();

    expect(fetchMock).toHaveBeenCalledTimes(3);

    inFlight[1].resolve(fakeResponse(10));
    inFlight[2].resolve(fakeResponse(10));
    await Promise.all([p2, p3]);

    expect(manager.getStats()).toEqual({ activeRequests: 0, pendingRequests: 0, queuedRequests: 0 });
  });

  it('dispatches the highest-priority queued request first', async () => {
    const manager = new RangeRequestManager('http://example.com/file.laz', 1);

    const dispatched: string[] = [];
    fetchMock.mockImplementation((_url, init) => {
      // Identify which call this is by the Range header (a stand-in for node key).
      dispatched.push(init.headers.Range);
      return Promise.resolve(fakeResponse(10));
    });

    // First request occupies the only slot and never resolves during this test.
    const blocker = deferred<Response>();
    fetchMock.mockImplementationOnce(() => blocker.promise);

    const pBlocker = manager.fetchRange(0, 10, 0, 'blocker');
    await Promise.resolve();

    // Queue three more at different priorities, lowest first.
    const pLow = manager.fetchRange(100, 10, 1, 'low');
    const pMed = manager.fetchRange(200, 10, 5, 'med');
    const pHigh = manager.fetchRange(300, 10, 9, 'high');
    await Promise.resolve();

    expect(manager.getStats().queuedRequests).toBe(3);

    // Release the blocker; the queue should drain highest-priority first.
    blocker.resolve(fakeResponse(10));
    await pBlocker;
    await pHigh;
    await pMed;
    await pLow;

    expect(dispatched).toEqual(['bytes=300-309', 'bytes=200-209', 'bytes=100-109']);
  });

  it('rejects with AbortError (and does not hang) when cancelled while still queued', async () => {
    const manager = new RangeRequestManager('http://example.com/file.laz', 1);

    const blocker = deferred<Response>();
    fetchMock.mockImplementationOnce(() => blocker.promise);

    const pBlocker = manager.fetchRange(0, 10, 0, 'blocker');
    await Promise.resolve();

    const pQueued = manager.fetchRange(100, 10, 0, 'queued');
    await Promise.resolve();
    expect(manager.getStats().queuedRequests).toBe(1);

    manager.cancelRequest('queued');

    await expect(pQueued).rejects.toMatchObject({ name: 'AbortError' });
    // Cancelling a queued (never-dispatched) request must not consume a slot.
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(manager.getStats().queuedRequests).toBe(0);

    blocker.resolve(fakeResponse(10));
    await pBlocker;
  });

  it('aborts the underlying fetch when cancelling an in-flight request', async () => {
    const manager = new RangeRequestManager('http://example.com/file.laz', 1);

    let capturedSignal: AbortSignal | undefined;
    fetchMock.mockImplementationOnce((_url, init) => {
      capturedSignal = init.signal;
      return new Promise((_resolve, reject) => {
        init.signal.addEventListener('abort', () => {
          reject(new DOMException('Aborted', 'AbortError'));
        });
      });
    });

    const pActive = manager.fetchRange(0, 10, 0, 'active');
    await Promise.resolve();

    expect(capturedSignal?.aborted).toBe(false);
    manager.cancelRequest('active');
    expect(capturedSignal?.aborted).toBe(true);

    await expect(pActive).rejects.toMatchObject({ name: 'AbortError' });
    expect(manager.getStats()).toEqual({ activeRequests: 0, pendingRequests: 0, queuedRequests: 0 });
  });

  it('rejects a second concurrent request for the same key instead of silently deduplicating', async () => {
    const manager = new RangeRequestManager('http://example.com/file.laz', 2);
    fetchMock.mockImplementation(() => new Promise(() => {})); // never resolves

    void manager.fetchRange(0, 10, 0, 'dup').catch(() => {});
    await expect(manager.fetchRange(0, 10, 0, 'dup')).rejects.toThrow('Request already pending for dup');
  });
});
