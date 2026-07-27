/**
 * LAZ Decoder Web Worker
 * Decodes LAZ compressed point data in a separate thread
 * to prevent blocking the main thread and UI
 */

import { Copc } from 'copc';
// The default 'laz-perf' resolution (its `browser` field) is compiled with
// ENVIRONMENT_IS_WORKER=false and isn't meant to run inside a worker; the
// package ships a separate build for that under this deep import.
import { createLazPerf } from 'laz-perf/lib/worker';

// Message types
interface DecodeRequest {
  type: 'decode';
  id: number;
  nodeKey: string;
  buffer: ArrayBuffer;
  pointCount: number;
  offset: number;
  byteSize: number;
  copcMetadata: { header: unknown; eb: unknown };
}

interface DecodeResponse {
  type: 'decoded';
  id: number;
  nodeKey: string;
  positions: Float32Array;
  colors?: Uint8Array;
  intensities?: Uint16Array;
  classifications?: Uint8Array;
  pointCount: number;
}

interface ErrorResponse {
  type: 'error';
  id: number;
  nodeKey: string;
  error: string;
}

type WorkerRequest = DecodeRequest;
type WorkerResponse = DecodeResponse | ErrorResponse;

// A single laz-perf WASM instance, shared across all decode calls in this worker.
// locateFile is pinned explicitly: the bundler-computed relative path for
// the .wasm binary is unreliable across dev/build setups (it depends on
// where this worker script itself ends up being served from), so we point
// it at the same fixed URL the main-thread build already uses.
const lazPerfPromise = createLazPerf({ locateFile: () => '/laz-perf.wasm' });

// Worker message handler
self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const request = event.data;

  if (request.type === 'decode') {
    try {
      const result = await decodeNode(request);
      const transferables = [
        result.positions.buffer,
        result.colors?.buffer,
        result.intensities?.buffer,
        result.classifications?.buffer
      ].filter((buffer): buffer is ArrayBuffer => !!buffer);
      self.postMessage(result, transferables);
    } catch (error: any) {
      const errorResponse: ErrorResponse = {
        type: 'error',
        id: request.id,
        nodeKey: request.nodeKey,
        error: error?.message || 'Unknown error during decode'
      };
      self.postMessage(errorResponse);
    }
  }
};

/**
 * Decode a single COPC node
 */
async function decodeNode(request: DecodeRequest): Promise<DecodeResponse> {
  const { id, nodeKey, buffer, pointCount, offset, byteSize, copcMetadata } = request;
  const lazPerf = await lazPerfPromise;

  // We already have the full compressed buffer for this node in memory, so
  // the getter just needs to slice out the requested (sub-)range as a
  // Uint8Array - copc.js's Getter contract, not a raw ArrayBuffer.
  const getter = async (begin: number, end: number): Promise<Uint8Array> => {
    return new Uint8Array(buffer, begin - offset, end - begin);
  };

  // Use copc.js to decode LAZ data (expects Hierarchy.Node field names)
  const view = await Copc.loadPointDataView(
    getter,
    copcMetadata as any,
    { pointDataOffset: offset, pointDataLength: byteSize, pointCount } as any,
    { lazPerf }
  );

  // Extract point data
  const getX = view.getter('X');
  const getY = view.getter('Y');
  const getZ = view.getter('Z');

  const positions = new Float32Array(pointCount * 3);
  for (let i = 0; i < pointCount; i++) {
    positions[i * 3] = getX(i);
    positions[i * 3 + 1] = getY(i);
    positions[i * 3 + 2] = getZ(i);
  }

  // Extract colors if available
  let colors: Uint8Array | undefined;
  if (view.dimensions.Red && view.dimensions.Green && view.dimensions.Blue) {
    const getRed = view.getter('Red');
    const getGreen = view.getter('Green');
    const getBlue = view.getter('Blue');

    colors = new Uint8Array(pointCount * 3);
    for (let i = 0; i < pointCount; i++) {
      colors[i * 3] = Math.floor((getRed(i) / 65535) * 255);
      colors[i * 3 + 1] = Math.floor((getGreen(i) / 65535) * 255);
      colors[i * 3 + 2] = Math.floor((getBlue(i) / 65535) * 255);
    }
  }

  // Extract intensity if available
  let intensities: Uint16Array | undefined;
  if (view.dimensions.Intensity) {
    const getIntensity = view.getter('Intensity');
    intensities = new Uint16Array(pointCount);
    for (let i = 0; i < pointCount; i++) {
      intensities[i] = getIntensity(i);
    }
  }

  // Extract classification if available
  let classifications: Uint8Array | undefined;
  if (view.dimensions.Classification) {
    const getClassification = view.getter('Classification');
    classifications = new Uint8Array(pointCount);
    for (let i = 0; i < pointCount; i++) {
      classifications[i] = getClassification(i);
    }
  }

  return {
    type: 'decoded',
    id,
    nodeKey,
    positions,
    colors,
    intensities,
    classifications,
    pointCount
  };
}

export {};
