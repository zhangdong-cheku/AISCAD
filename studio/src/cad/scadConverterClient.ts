import {
  decomposeScadToDisassemblableDesign,
  type ScadDecompositionResult,
} from './scadScadzConverter';
import type { ConverterWorkerResponse } from './scadConverter.worker';

type DecomposeOpts = NonNullable<Parameters<typeof decomposeScadToDisassemblableDesign>[1]>;
const WORKER_TIMEOUT_MS = 30_000;

export async function decomposeScadInWorkerWithTimeout(
  scadText: string,
  options: Omit<DecomposeOpts, 'resolveInclude' | 'resolveAssetPath'> = {},
  timeoutMs = WORKER_TIMEOUT_MS
): Promise<ScadDecompositionResult> {
  if (typeof Worker === 'undefined' || scadText.length < 18_000) {
    return decomposeScadToDisassemblableDesign(scadText, options);
  }

  return new Promise<ScadDecompositionResult>((resolve, reject) => {
    let settled = false;
    let worker: Worker | null = null;
    try {
      worker = new Worker(new URL('./scadConverter.worker.ts', import.meta.url), {
        type: 'module',
      });
    } catch {
      resolve(decomposeScadToDisassemblableDesign(scadText, options));
      return;
    }

    const timer = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      try {
        worker?.terminate();
      } catch {
        // ignore
      }
      reject(new Error('SCAD 模块化拆解超过 30 秒限时，已自动中止工作线程以防界面卡死。建议改用 single 模式或缩小脚本后再试。'));
    }, timeoutMs);

    worker.onmessage = (ev: MessageEvent<ConverterWorkerResponse>) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      try {
        worker?.terminate();
      } catch {
        // ignore
      }
      if (ev.data.ok && ev.data.result) {
        resolve(ev.data.result);
      } else {
        reject(new Error(ev.data.error || 'SCAD 拆解工作线程执行失败'));
      }
    };

    worker.onerror = (ev) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      try {
        worker?.terminate();
      } catch {
        // ignore
      }
      reject(new Error(ev.message || 'SCAD 拆解工作线程异常'));
    };

    worker.postMessage({ id: 1, scadText, options });
  });
}
