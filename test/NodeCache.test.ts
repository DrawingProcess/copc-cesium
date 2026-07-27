import { NodeCache } from '../src/cache/NodeCache';
import type { COPCNode, PointAttributes } from '../src/types';

function makeNode(key: string, pointCount = 1): COPCNode {
  return { key, depth: 0, x: 0, y: 0, z: 0, offset: 0, byteSize: 0, pointCount };
}

function makeAttributes(pointCount: number): PointAttributes {
  return { positions: new Float32Array(pointCount * 3) };
}

// One entry's memorySize: positions + renderColors + 256B overhead.
function entrySize(pointCount: number): number {
  return pointCount * 3 * Float32Array.BYTES_PER_ELEMENT + pointCount * 3 + 256;
}

// LRU ordering is driven by Date.now(), which has coarser resolution than
// this synchronous test suite's back-to-back calls - mock it so ordering is
// deterministic instead of depending on real wall-clock ties.
function mockClock(): { tick: () => void } {
  let now = 0;
  jest.spyOn(Date, 'now').mockImplementation(() => now);
  return { tick: () => { now += 1; } };
}

describe('NodeCache', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('stores and retrieves a node, reporting stats', () => {
    const cache = new NodeCache(512);
    const node = makeNode('a', 10);
    const attributes = makeAttributes(10);
    const colors = new Uint8Array(30);

    expect(cache.has('a')).toBe(false);

    cache.add('a', node, attributes, colors);

    expect(cache.has('a')).toBe(true);
    const got = cache.get('a');
    expect(got?.node).toBe(node);
    expect(got?.attributes).toBe(attributes);
    expect(got?.renderColors).toBe(colors);

    const stats = cache.getStats();
    expect(stats.nodeCount).toBe(1);
    expect(stats.memoryUsageMB).toBeCloseTo(entrySize(10) / 1024 / 1024, 10);
  });

  it('accounts for renderColors separately from attributes.colors (different array when colorMode differs)', () => {
    const cache = new NodeCache(512);
    const node = makeNode('a', 10);
    // attributes.colors is the raw RGB extracted from the file...
    const attributes: PointAttributes = { positions: new Float32Array(30), colors: new Uint8Array(30) };
    // ...while renderColors is what was actually used to render (e.g. colorMode: 'elevation').
    const renderColors = new Uint8Array(30);

    cache.add('a', node, attributes, renderColors);

    const expectedBytes = 30 * Float32Array.BYTES_PER_ELEMENT + 30 /* attributes.colors */ + 30 /* renderColors */ + 256;
    expect(cache.getStats().memoryUsageMB).toBeCloseTo(expectedBytes / 1024 / 1024, 10);
  });

  it('removes a node and frees its memory', () => {
    const cache = new NodeCache(512);
    cache.add('a', makeNode('a', 10), makeAttributes(10), new Uint8Array(30));
    cache.remove('a');

    expect(cache.has('a')).toBe(false);
    expect(cache.getStats().nodeCount).toBe(0);
    expect(cache.getStats().memoryUsageMB).toBe(0);
  });

  it('evicts the least-recently-used node when the budget is exceeded', () => {
    const { tick } = mockClock();
    // Budget for exactly ~2 entries of this size.
    const budgetMB = (entrySize(100) * 2) / 1024 / 1024;
    const cache = new NodeCache(budgetMB);

    cache.add('a', makeNode('a', 100), makeAttributes(100), new Uint8Array(300));
    tick();
    cache.add('b', makeNode('b', 100), makeAttributes(100), new Uint8Array(300));
    expect(cache.getKeys().sort()).toEqual(['a', 'b']);

    // Adding a third entry should evict 'a' (least recently used).
    tick();
    cache.add('c', makeNode('c', 100), makeAttributes(100), new Uint8Array(300));

    expect(cache.has('a')).toBe(false);
    expect(cache.has('b')).toBe(true);
    expect(cache.has('c')).toBe(true);
  });

  it('treats get() as a use, protecting recently-accessed entries from eviction', () => {
    const { tick } = mockClock();
    const budgetMB = (entrySize(100) * 2) / 1024 / 1024;
    const cache = new NodeCache(budgetMB);

    cache.add('a', makeNode('a', 100), makeAttributes(100), new Uint8Array(300));
    tick();
    cache.add('b', makeNode('b', 100), makeAttributes(100), new Uint8Array(300));

    // Touch 'a' so it's now more recently used than 'b'.
    tick();
    cache.get('a');

    tick();
    cache.add('c', makeNode('c', 100), makeAttributes(100), new Uint8Array(300));

    // 'b' should be evicted instead of 'a'.
    expect(cache.has('a')).toBe(true);
    expect(cache.has('b')).toBe(false);
    expect(cache.has('c')).toBe(true);
  });

  it('re-adding the same key replaces rather than double-counts memory', () => {
    const cache = new NodeCache(512);
    cache.add('a', makeNode('a', 10), makeAttributes(10), new Uint8Array(30));
    const sizeAfterFirst = cache.getStats().memoryUsageMB;

    cache.add('a', makeNode('a', 10), makeAttributes(10), new Uint8Array(30));

    expect(cache.getStats().nodeCount).toBe(1);
    expect(cache.getStats().memoryUsageMB).toBeCloseTo(sizeAfterFirst, 10);
  });

  it('lowering the budget via setMaximumMemoryUsage evicts immediately', () => {
    const { tick } = mockClock();
    const cache = new NodeCache(512);
    cache.add('a', makeNode('a', 100), makeAttributes(100), new Uint8Array(300));
    tick();
    cache.add('b', makeNode('b', 100), makeAttributes(100), new Uint8Array(300));
    expect(cache.getStats().nodeCount).toBe(2);

    // Shrink the budget to fit only one entry.
    cache.setMaximumMemoryUsage((entrySize(100) * 1.5) / 1024 / 1024);

    expect(cache.getStats().nodeCount).toBe(1);
    // 'a' was least-recently-used, so it should be the one evicted.
    expect(cache.has('a')).toBe(false);
    expect(cache.has('b')).toBe(true);
  });

  it('clear() empties the cache and resets memory usage', () => {
    const cache = new NodeCache(512);
    cache.add('a', makeNode('a', 10), makeAttributes(10), new Uint8Array(30));
    cache.add('b', makeNode('b', 10), makeAttributes(10), new Uint8Array(30));

    cache.clear();

    expect(cache.getKeys()).toEqual([]);
    expect(cache.getStats().memoryUsageMB).toBe(0);
  });
});
