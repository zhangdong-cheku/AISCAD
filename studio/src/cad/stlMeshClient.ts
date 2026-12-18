import { deviceProfile } from './performanceProfile';
import {
  type ParsedWorkplaneStlArrays,
  parseStlToWorkplaneArrays,
} from './stlMeshParser';
import type { StlWorkerResponse } from './stlMesh.worker';

const INLINE_PARSE_BYTE_THRESHOLD = 260_000; // ~5,200 triangles (< 0.4ms inline)
const WORKER_TIMEOUT_MS = 25_000;

let sharedWorker: Worker | null = null;
let nextRequestId = 1;
const pendingJobs = new Map<
  number,
  {
    resolve: (res: ParsedWorkplaneStlArrays) => void;
    reject: (err: Error) => void;
    timer: number;
  }
>();

function resetWorkerWithError(err: Error): void {
  if (sharedWorker) {
    try {
      sharedWorker.terminate();
    } catch {
      // ignore
    }
    sharedWorker = null;
  }
  for (const job of pendingJobs.values()) {
    window.clearTimeout(job.timer);
    job.reject(err);
  }
  pendingJobs.clear();
}

function getOrCreateWorker(): Worker | null {
  if (typeof Worker === 'undefined') return null;
  if (sharedWorker) return sharedWorker;
  try {
    const w = new Worker(new URL('./stlMesh.worker.ts', import.meta.url), { type: 'module' });
    w.onmessage = (ev: MessageEvent<StlWorkerResponse>) => {
      const msg = ev.data;
      const job = pendingJobs.get(msg.id);
      if (!job) return;
      pendingJobs.delete(msg.id);
      window.clearTimeout(job.timer);
      if (msg.ok && msg.positions && msg.normals) {
        job.resolve({
          positions: msg.positions,
          normals: msg.normals,
          workplaneBounds: msg.workplaneBounds,
          telemetry: msg.telemetry ?? null,
          totalTriangles: msg.totalTriangles ?? 0,
          displayedTriangles: msg.displayedTriangles ?? 0,
          decimated: Boolean(msg.decimated),
          stride: msg.stride ?? 1,
        });
      } else {
        job.reject(new Error(msg.error || 'STL 网格工作线程解析失败'));
      }
    };
    w.onerror = (ev) => {
      resetWorkerWithError(new Error(ev.message || 'STL 网格工作线程异常退出'));
    };
    sharedWorker = w;
    return w;
  } catch {
    return null;
  }
}

export async function parseStlOffMainThread(
  stl: ArrayBuffer,
  maxDisplayTriangles = deviceProfile.maxDisplayTriangles
): Promise<ParsedWorkplaneStlArrays> {
  if (stl.byteLength <= INLINE_PARSE_BYTE_THRESHOLD) {
    return parseStlToWorkplaneArrays(stl, maxDisplayTriangles);
  }

  const worker = getOrCreateWorker();
  if (!worker) {
    return parseStlToWorkplaneArrays(stl, maxDisplayTriangles);
  }

  // Clone slice so caller's cached `stl` ArrayBuffer remains intact for STL/3MF export
  const transferableCopy = stl.slice(0);
  const id = nextRequestId++;

  return new Promise<ParsedWorkplaneStlArrays>((resolve, reject) => {
    const timer = window.setTimeout(() => {
      pendingJobs.delete(id);
      resetWorkerWithError(new Error('超大 STL 网格解析超过 25 秒限时，已自动终止工作线程以保护界面响应'));
      reject(new Error('超大 STL 网格解析超时'));
    }, WORKER_TIMEOUT_MS);

    pendingJobs.set(id, { resolve, reject, timer });
    worker.postMessage(
      { id, stl: transferableCopy, maxDisplayTriangles },
      [transferableCopy]
    );
  });
}
