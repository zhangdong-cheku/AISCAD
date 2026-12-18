import { type FastStlTelemetry, parseStlToWorkplaneArrays } from './stlMeshParser';

export interface StlWorkerRequest {
  id: number;
  stl: ArrayBuffer;
  maxDisplayTriangles: number;
}

export interface StlWorkerResponse {
  id: number;
  ok: boolean;
  positions?: Float32Array;
  normals?: Float32Array;
  workplaneBounds?: Float32Array;
  telemetry?: FastStlTelemetry | null;
  totalTriangles?: number;
  displayedTriangles?: number;
  decimated?: boolean;
  stride?: number;
  error?: string;
}

self.onmessage = (event: MessageEvent<StlWorkerRequest>) => {
  const { id, stl, maxDisplayTriangles } = event.data;
  try {
    const parsed = parseStlToWorkplaneArrays(stl, maxDisplayTriangles);
    const transfers: Transferable[] = [parsed.positions.buffer, parsed.normals.buffer];
    if (parsed.workplaneBounds) transfers.push(parsed.workplaneBounds.buffer);
    const response: StlWorkerResponse = {
      id,
      ok: true,
      positions: parsed.positions,
      normals: parsed.normals,
      workplaneBounds: parsed.workplaneBounds,
      telemetry: parsed.telemetry,
      totalTriangles: parsed.totalTriangles,
      displayedTriangles: parsed.displayedTriangles,
      decimated: parsed.decimated,
      stride: parsed.stride,
    };
    (self as unknown as Worker).postMessage(response, transfers);
  } catch (err) {
    const response: StlWorkerResponse = {
      id,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
    (self as unknown as Worker).postMessage(response);
  }
};
