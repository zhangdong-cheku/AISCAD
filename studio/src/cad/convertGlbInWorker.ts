import type { GlbConvertOptions, GlbConvertResult } from './glbToScadConverter';

export function convertGlbInWorker(bytes: ArrayBuffer, options: GlbConvertOptions, signal: AbortSignal): Promise<GlbConvertResult> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) { reject(new DOMException('已取消', 'AbortError')); return; }
    const worker = new Worker(new URL('./glbToScad.worker.ts', import.meta.url), { type: 'module' });
    const dispose = () => { worker.terminate(); clearTimeout(timeout); signal.removeEventListener('abort', abort); };
    const abort = () => { dispose(); reject(new DOMException('已取消', 'AbortError')); };
    const timeout = setTimeout(() => { dispose(); reject(new Error('模型转换超时，请使用 CLI 离线转换')); }, 60000);
    signal.addEventListener('abort', abort, { once: true });
    worker.onerror = (event) => { dispose(); reject(new Error(event.message || '模型转换失败')); };
    worker.onmessage = (event) => {
      dispose();
      if (event.data.error) reject(new Error(event.data.error));
      else resolve(event.data.result);
    };
    worker.postMessage({ bytes, options }, [bytes]);
  });
}
