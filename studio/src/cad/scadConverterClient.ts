import type { CadProjectDesign, ScadPlacement } from './model';
import { renderPartPreviewStl, cancelPendingCadPreviews } from './openscadEngine';
import {
  buildWholeImportedScadDesign,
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

export interface AutoScadImportOutcome {
  design: CadProjectDesign;
  message: string;
  usedFallbackWhole: boolean;
}

/**
 * Automatic `.scad` / `.csg` Split-Import with Automatic Whole-Import Fallback:
 * 1. Runs AST + Boolean-Distributivity decomposition (`分割导入`, via Web Worker for >=18 KB scripts);
 * 2. Calls `onProvisionalSplit` immediately when >=2 parts are extracted so the 3D viewport updates right away;
 * 3. Verifies every unique decomposed part compiles cleanly through OpenSCAD;
 * 4. If AST decomposition throws/times out, yields 0 parts, fails structural self-check, or ANY split sub-part
 *    fails OpenSCAD compilation, automatically falls back to single-object Whole-Import (`整体导入`, with 0.2 mm
 *    extrude fallback for pure 2D OpenSCAD drawings).
 */
export async function autoImportScadWithWholeFallback(
  scadText: string,
  fileName: string,
  callbacks: {
    isCancelled: () => boolean;
    onProvisionalSplit?: (design: CadProjectDesign, summaryMessage: string) => void;
  }
): Promise<AutoScadImportOutcome | null> {
  const buildVerifiedWhole = async (reason: string): Promise<AutoScadImportOutcome | null> => {
    if (callbacks.isCancelled()) return null;
    cancelPendingCadPreviews();
    let wholeDesign = buildWholeImportedScadDesign(scadText, { fileName });
    const firstPl = wholeDesign.placements[0];
    let suffix = '';

    if (firstPl) {
      try {
        await renderPartPreviewStl(firstPl.source, firstPl.call, wholeDesign.parts, 'all', false);
      } catch (err) {
        if (callbacks.isCancelled()) return null;
        const errMsg = err instanceof Error ? err.message : String(err);
        if (/not a 3D object|2D object/i.test(errMsg)) {
          const extruded = buildWholeImportedScadDesign(scadText, {
            fileName,
            extrude2dHeightMm: 0.2,
          });
          const pl2d = extruded.placements[0];
          if (pl2d) {
            try {
              await renderPartPreviewStl(pl2d.source, pl2d.call, extruded.parts, 'all', false);
              wholeDesign = extruded;
              suffix = '（检测到 2D 平面图形，已按 0.2 mm 薄片整体导入预览）';
            } catch {
              // keep standard wholeDesign
            }
          }
        } else if (/top level object is empty|没有生成实体/i.test(errMsg)) {
          suffix = '（脚本未实例化顶层几何体，已作为模块库整体载入）';
        }
      }
    }
    if (callbacks.isCancelled()) return null;
    const message = reason
      ? `${fileName}：分割导入未通过（${reason}），已自动切换为整体导入${suffix}`
      : `${fileName}：已自动整体导入为单个三维对象${suffix}`;
    return { design: wholeDesign, message, usedFallbackWhole: true };
  };

  let decomposed: ScadDecompositionResult;
  try {
    decomposed = await decomposeScadInWorkerWithTimeout(scadText, {
      fileName,
      granularity: 'smart',
      holeMode: 'baked_in_parts',
    });
  } catch (err) {
    const reason = (err instanceof Error ? err.message : String(err)).slice(0, 80);
    return buildVerifiedWhole(reason);
  }

  if (callbacks.isCancelled()) return null;
  const placedParts = decomposed.design.placements;
  if (placedParts.length === 0) {
    return buildVerifiedWhole(decomposed.summary || '未能提取独立三维零件');
  }
  if (
    decomposed.strategyUsed === 'single_wrapped' &&
    decomposed.summary.includes('自动拆解未通过自检')
  ) {
    return buildVerifiedWhole('拆解结构自检未通过');
  }

  if (placedParts.length === 1) {
    const onlyPart = placedParts[0];
    callbacks.onProvisionalSplit?.(decomposed.design, `${fileName}：${decomposed.summary}`);
    try {
      await renderPartPreviewStl(onlyPart.source, onlyPart.call, decomposed.design.parts, 'all', false);
      if (callbacks.isCancelled()) return null;
      return {
        design: decomposed.design,
        message: `${fileName}：${decomposed.summary}`,
        usedFallbackWhole: false,
      };
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return null;
      const msg = err instanceof Error ? err.message : String(err);
      if (/not a 3D object|2D object|top level object is empty/i.test(msg)) {
        return buildVerifiedWhole('');
      }
      return {
        design: decomposed.design,
        message: `${fileName}：${decomposed.summary}`,
        usedFallbackWhole: false,
      };
    }
  }

  callbacks.onProvisionalSplit?.(decomposed.design, `${fileName}：${decomposed.summary}`);

  const uniqueParts = new Map<string, ScadPlacement>();
  for (const pl of placedParts) {
    const sig = `${pl.source}\0${pl.call}`;
    if (!uniqueParts.has(sig)) uniqueParts.set(sig, pl);
  }

  const queue = [...uniqueParts.values()];
  let cursor = 0;
  let firstFailure: string | null = null;
  await Promise.all(
    Array.from({ length: Math.min(4, queue.length) }, async () => {
      while (!callbacks.isCancelled() && firstFailure === null) {
        const idx = cursor++;
        if (idx >= queue.length) break;
        const part = queue[idx];
        try {
          await renderPartPreviewStl(part.source, part.call, decomposed.design.parts, 'all', false);
        } catch (err) {
          if (err instanceof DOMException && err.name === 'AbortError') return;
          const errText = err instanceof Error ? err.message : String(err);
          if (!/队列已满|繁忙/.test(errText) && firstFailure === null) {
            firstFailure = `子件「${part.label}」几何编译失败`;
          }
        }
      }
    })
  );

  if (callbacks.isCancelled()) return null;
  if (firstFailure !== null) {
    return buildVerifiedWhole(firstFailure);
  }

  return {
    design: decomposed.design,
    message: `已自动分割导入 ${fileName}（共 ${placedParts.length} 个可拆装部件）`,
    usedFallbackWhole: false,
  };
}
