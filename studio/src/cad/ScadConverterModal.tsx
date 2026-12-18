import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Boxes,
  Check,
  Code2,
  Cpu,
  Download,
  FolderOpen,
  Layers,
  Loader2,
  RotateCcw,
  Scissors,
  Sparkles,
  Wrench,
  X,
  Zap,
} from 'lucide-react';
import type { CadProjectDesign, ScadPlacement } from './model';
import { getCachedPartStl } from './openscadEngine';
import {
  applyExplosionOffset,
  computeStlLocalBounds,
  decomposeScadToDisassemblableDesign,
  decomposeScadWithAi,
  type PartLocalBounds,
  type ScadDecompositionResult,
  type ScadExplosionMode,
  type ScadHoleMode,
  type ScadSplitGranularity,
} from './scadScadzConverter';
import { decomposeScadInWorkerWithTimeout } from './scadConverterClient';

export interface ScadConverterModalProps {
  open: boolean;
  initialScadSource: string;
  initialFileName: string;
  /** Increments as background Manifold part STLs finish rendering so explosion bounds refine automatically */
  meshReadyTick?: number;
  /** Called immediately whenever decomposition or explosion parameters change so the 3D viewport updates live */
  onApplyConvertedDesign: (design: CadProjectDesign, summaryText: string) => void;
  /** Exports the converted multi-part project directly as a `.scadz` file */
  onExportScadzFile?: (design: CadProjectDesign) => void;
  /** Opens native/browser `.scad` file picker to load another `.scad` into the converter */
  onPickAnotherScadFile?: () => void;
  onClose: () => void;
}

export const ScadConverterModal: React.FC<ScadConverterModalProps> = ({
  open,
  initialScadSource,
  initialFileName,
  meshReadyTick = 0,
  onApplyConvertedDesign,
  onExportScadzFile,
  onPickAnotherScadFile,
  onClose,
}) => {
  const [engineMode, setEngineMode] = useState<'algorithm' | 'ai'>('algorithm');
  const [scadText, setScadText] = useState(initialScadSource);
  const [fileName, setFileName] = useState(initialFileName || 'model.scad');
  const [granularity, setGranularity] = useState<ScadSplitGranularity>('smart');
  const [holeMode, setHoleMode] = useState<ScadHoleMode>('baked_in_parts');
  const [explosionMode, setExplosionMode] = useState<ScadExplosionMode>('assembled');
  const [explosionDist, setExplosionDist] = useState<number>(0);
  const [showSourceEditor, setShowSourceEditor] = useState(false);

  // AI Conversion state
  const [aiHint, setAiHint] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [aiStatus, setAiStatus] = useState('');
  const [aiThinking, setAiThinking] = useState('');
  const [aiStreamPreview, setAiStreamPreview] = useState('');
  const [aiError, setAiError] = useState('');
  const [aiResultCache, setAiResultCache] = useState<{
    basePlacements: ScadPlacement[];
    designTemplate: CadProjectDesign;
    summary: string;
    refactoredScad: string;
  } | null>(null);

  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!open) {
      abortRef.current?.abort();
      abortRef.current = null;
      setAiBusy(false);
      return;
    }
    setScadText(initialScadSource);
    setFileName(initialFileName || 'model.scad');
    setEngineMode('algorithm');
    setGranularity('smart');
    setHoleMode('baked_in_parts');
    setExplosionMode('assembled');
    setExplosionDist(0);
    setAiError('');
    setAiStatus('');
    setAiThinking('');
    setAiStreamPreview('');
    setAiResultCache(null);
  }, [open, initialScadSource, initialFileName]);

  const [workerDecomposed, setWorkerDecomposed] = useState<ScadDecompositionResult | null>(null);
  const [workerBusy, setWorkerBusy] = useState(false);

  useEffect(() => {
    if (!open || scadText.length < 18_000 || !scadText.trim()) {
      setWorkerDecomposed(null);
      setWorkerBusy(false);
      return;
    }
    let cancelled = false;
    setWorkerBusy(true);
    void decomposeScadInWorkerWithTimeout(scadText, {
      fileName,
      granularity,
      holeMode,
      explosionMode: 'assembled',
      explosionDistanceMm: 0,
    })
      .then((res) => {
        if (!cancelled) setWorkerDecomposed(res);
      })
      .catch((err) => {
        if (!cancelled) {
          setAiError(err instanceof Error ? err.message : String(err));
          setWorkerDecomposed(
            decomposeScadToDisassemblableDesign(scadText, {
              fileName,
              granularity: 'single',
              holeMode,
            })
          );
        }
      })
      .finally(() => {
        if (!cancelled) setWorkerBusy(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, scadText, fileName, granularity, holeMode]);

  const algoDecomposed: ScadDecompositionResult = useMemo(() => {
    if (!open || !scadText.trim()) {
      return decomposeScadToDisassemblableDesign('', { fileName });
    }
    if (scadText.length >= 18_000) {
      if (workerDecomposed) return workerDecomposed;
      if (workerBusy) {
        return decomposeScadToDisassemblableDesign(scadText, {
          fileName,
          granularity: 'single',
          holeMode,
        });
      }
    }
    return decomposeScadToDisassemblableDesign(scadText, {
      fileName,
      granularity,
      holeMode,
      explosionMode: 'assembled',
      explosionDistanceMm: 0,
    });
  }, [open, scadText, fileName, granularity, holeMode, workerDecomposed, workerBusy]);

  // A mesh notification is not a design edit. Reuse the map until a new
  // bound arrives, and discard it on source changes (including same-size edits).
  const boundsCache = useMemo(() => new Map<string, PartLocalBounds>(), [algoDecomposed, aiResultCache, engineMode]);
  const boundsCount = useMemo(() => {
    if (!open || explosionMode === 'assembled' || !explosionDist) return 0;
    const baseList =
      engineMode === 'ai' && aiResultCache
        ? aiResultCache.basePlacements
        : algoDecomposed.basePlacements;
    const extraParts =
      engineMode === 'ai' && aiResultCache
        ? aiResultCache.designTemplate.parts
        : algoDecomposed.design.parts;
    for (const pl of baseList) {
      if (boundsCache.has(pl.id)) continue;
      const stl = getCachedPartStl(pl.source, pl.call, extraParts);
      const b = stl && computeStlLocalBounds(stl);
      if (b) boundsCache.set(pl.id, b);
    }
    return boundsCache.size;
  }, [open, engineMode, aiResultCache, algoDecomposed, meshReadyTick, boundsCache, explosionMode, explosionDist]);

  const activePlacements: ScadPlacement[] = useMemo(() => {
    if (engineMode === 'ai' && aiResultCache) {
      return applyExplosionOffset(
        aiResultCache.basePlacements,
        explosionMode,
        explosionDist,
        boundsCache
      );
    }
    return applyExplosionOffset(
      algoDecomposed.basePlacements,
      explosionMode,
      explosionDist,
      boundsCache
    );
  }, [engineMode, aiResultCache, explosionMode, explosionDist, algoDecomposed, boundsCache, boundsCount]);

  const activeDesign: CadProjectDesign = useMemo(() => {
    if (engineMode === 'ai' && aiResultCache) {
      return {
        ...aiResultCache.designTemplate,
        placements: activePlacements,
      };
    }
    return {
      ...algoDecomposed.design,
      placements: activePlacements,
    };
  }, [engineMode, aiResultCache, activePlacements, algoDecomposed]);

  const activeSummary =
    engineMode === 'ai' && aiResultCache ? aiResultCache.summary : algoDecomposed.summary;

  // Sync live changes to the 3D workspace behind the converter modal so users see exploded disassembly live
  const firstMountSkipRef = useRef(true);
  useEffect(() => {
    if (!open) {
      firstMountSkipRef.current = true;
      return;
    }
    if (firstMountSkipRef.current) {
      firstMountSkipRef.current = false;
      return;
    }
    if (activeDesign.placements.length > 0) {
      onApplyConvertedDesign(activeDesign, activeSummary);
    }
  }, [open, activeDesign, activeSummary]);

  const handleRunAiDecomposition = async () => {
    if (!scadText.trim() || aiBusy) return;
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;

    setAiBusy(true);
    setAiError('');
    setAiThinking('');
    setAiStreamPreview('');
    setAiStatus('正在准备 AI 拆装结构分析…');

    try {
      let streamAcc = '';
      const out = await decomposeScadWithAi(scadText, {
        fileName,
        customHint: aiHint,
        explosionMode,
        explosionDistanceMm: explosionDist,
        signal: ctrl.signal,
        onStatus: (s) => setAiStatus(s),
        onThinkingDelta: (_d, full) => setAiThinking(full),
        onDelta: (chunk) => {
          streamAcc += chunk;
          setAiStreamPreview(streamAcc);
        },
      });
      if (ctrl.signal.aborted) return;

      const cachePayload = {
        basePlacements: out.result.basePlacements,
        designTemplate: out.result.design,
        summary: out.result.summary,
        refactoredScad: out.refactoredScad,
      };
      setAiResultCache(cachePayload);
      setEngineMode('ai');
      onApplyConvertedDesign(out.result.design, out.result.summary);
      setAiStatus('');
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        setAiError('已取消 AI 转化。');
      } else {
        setAiError(err instanceof Error ? err.message : String(err));
      }
    } finally {
      if (abortRef.current === ctrl) {
        abortRef.current = null;
        setAiBusy(false);
      }
    }
  };

  if (!open) return null;

  const solidCount = activePlacements.filter((p) => !p.hole).length;
  const holeCount = activePlacements.filter((p) => p.hole).length;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-5"
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !aiBusy) {
          e.preventDefault();
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="scad-converter-title"
        data-testid="cad-scad-converter-modal"
        className="w-full max-w-3xl max-h-[90vh] rounded-2xl border border-slate-700/90 bg-slate-900 text-slate-100 shadow-2xl flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="px-4 py-3 border-b border-slate-800 bg-slate-900/95 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-amber-500/20 border border-amber-400/40 text-amber-300 flex items-center justify-center shrink-0">
              <Boxes className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 id="scad-converter-title" className="text-sm font-bold text-slate-100 truncate">
                  SCAD → SCADZ 多对象可拆装转化器
                </h2>
                <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-400/30 text-[10px] font-mono text-emerald-300">
                  已拆出 {activePlacements.length} 个对象
                </span>
              </div>
              <p className="text-[11px] text-slate-400 truncate">
                源文件：{fileName} · 自动将单脚本拆解为可独立选中、拖拽移动、旋转配合与拆装的 3D 零件组
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {onPickAnotherScadFile && (
              <button
                type="button"
                onClick={onPickAnotherScadFile}
                disabled={aiBusy}
                className="h-7 px-2.5 rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 text-[11px] font-medium text-slate-200 inline-flex items-center gap-1.5 transition"
              >
                <FolderOpen className="w-3.5 h-3.5 text-amber-300" />
                换一个 .scad
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              disabled={aiBusy}
              aria-label="关闭转化器"
              className="w-7 h-7 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 inline-flex items-center justify-center transition"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-4 space-y-3.5 overflow-y-auto flex-1 text-xs">
          {/* Dual Mode Switcher: Algorithm vs AI */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <button
              type="button"
              data-testid="cad-converter-mode-algo"
              aria-pressed={engineMode === 'algorithm'}
              onClick={() => setEngineMode('algorithm')}
              className={`rounded-xl border p-3 text-left transition ${
                engineMode === 'algorithm'
                  ? 'border-amber-400/70 bg-amber-500/15 shadow-sm'
                  : 'border-slate-800 bg-slate-950/60 hover:border-slate-700'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-slate-100 inline-flex items-center gap-1.5">
                  <Zap className="w-3.5 h-3.5 text-amber-400" />
                  按照算法转化（毫秒级语法树拆解）
                </span>
                {engineMode === 'algorithm' && (
                  <span className="px-1.5 py-0.5 rounded bg-amber-400/20 text-amber-200 text-[10px] font-semibold">
                    当前激活
                  </span>
                )}
              </div>
              <p className="mt-1 text-[11px] text-slate-400 leading-relaxed">
                自动解析模块调用、`union()` 分支与 `difference()` 布尔分配律，100% 保持原模型毫米级几何精度与装配原位坐标。
              </p>
            </button>

            <button
              type="button"
              data-testid="cad-converter-mode-ai"
              aria-pressed={engineMode === 'ai'}
              onClick={() => setEngineMode('ai')}
              className={`rounded-xl border p-3 text-left transition ${
                engineMode === 'ai'
                  ? 'border-emerald-400/70 bg-emerald-500/15 shadow-sm'
                  : 'border-slate-800 bg-slate-950/60 hover:border-slate-700'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-slate-100 inline-flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-emerald-400" />
                  使用 AI 转化（深度思考语义拆装）
                </span>
                {engineMode === 'ai' && (
                  <span className="px-1.5 py-0.5 rounded bg-emerald-400/20 text-emerald-200 text-[10px] font-semibold">
                    {aiResultCache ? '已生成' : '待执行'}
                  </span>
                )}
              </div>
              <p className="mt-1 text-[11px] text-slate-400 leading-relaxed">
                调用内置 Nanbeige 3B 深度思考按机械功能语义重构为多个独立 `module`（适合一体式复杂公式或按自定义要求拆分）。
              </p>
            </button>
          </div>

          {/* Mode-Specific Controls */}
          {engineMode === 'algorithm' ? (
            <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="font-semibold text-slate-200 inline-flex items-center gap-1.5">
                  <Wrench className="w-3.5 h-3.5 text-amber-300" />
                  算法拆解粒度与孔槽策略
                </span>
                <div className="flex items-center gap-1.5 flex-wrap">
                  {(
                    [
                      ['smart', '智能部件级拆解 (推荐)'],
                      ['fine', '细粒度特征拆解'],
                      ['single', '保持单整体元件'],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      data-testid={`cad-converter-granularity-${id}`}
                      aria-pressed={granularity === id}
                      onClick={() => setGranularity(id)}
                      className={`px-2.5 py-1 rounded-lg border text-[11px] font-medium transition ${
                        granularity === id
                          ? 'border-amber-400/60 bg-amber-500/20 text-amber-200'
                          : 'border-slate-700 bg-slate-900 text-slate-300 hover:bg-slate-800'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {granularity !== 'single' && (
                <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-slate-800/80 flex-wrap">
                  <span className="text-[11px] text-slate-400">布尔减料孔/卡槽归属方式：</span>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <button
                      type="button"
                      data-testid="cad-converter-hole-baked"
                      aria-pressed={holeMode === 'baked_in_parts'}
                      onClick={() => setHoleMode('baked_in_parts')}
                      className={`px-2.5 py-1 rounded-lg border text-[11px] transition ${
                        holeMode === 'baked_in_parts'
                          ? 'border-sky-400/60 bg-sky-500/20 text-sky-200'
                          : 'border-slate-700 bg-slate-900 text-slate-300 hover:bg-slate-800'
                      }`}
                    >
                      孔槽保留在所属零件上（拆开后零件自带螺孔）
                    </button>
                    <button
                      type="button"
                      data-testid="cad-converter-hole-detach"
                      aria-pressed={holeMode === 'detachable_holes'}
                      onClick={() => setHoleMode('detachable_holes')}
                      className={`px-2.5 py-1 rounded-lg border text-[11px] transition ${
                        holeMode === 'detachable_holes'
                          ? 'border-rose-400/60 bg-rose-500/20 text-rose-200'
                          : 'border-slate-700 bg-slate-900 text-slate-300 hover:bg-slate-800'
                      }`}
                    >
                      将减料孔槽也拆为独立可移“挖孔”对象
                    </button>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="rounded-xl border border-emerald-500/30 bg-emerald-950/20 p-3 space-y-2.5">
              <div className="flex items-center gap-2 flex-wrap">
                <Cpu className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span className="font-semibold text-emerald-200">
                  AI 语义拆装指令（可留空自动按机械装配关系拆分，也可指定拆分部件）
                </span>
              </div>
              <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap">
                <input
                  data-testid="cad-converter-ai-hint"
                  value={aiHint}
                  onChange={(e) => setAiHint(e.target.value)}
                  disabled={aiBusy}
                  placeholder="可选，例如：拆分为底座、中段壳体、前端法兰盖和输出转轴 4 个独立零件…"
                  className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-emerald-400 focus:outline-none"
                />
                {aiBusy ? (
                  <button
                    type="button"
                    onClick={() => abortRef.current?.abort()}
                    className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-semibold inline-flex items-center gap-1.5 shrink-0"
                  >
                    <X className="w-3.5 h-3.5" /> 停止转化
                  </button>
                ) : (
                  <button
                    type="button"
                    data-testid="cad-converter-run-ai-btn"
                    onClick={() => void handleRunAiDecomposition()}
                    className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold inline-flex items-center gap-1.5 shrink-0 shadow-sm transition"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    {aiResultCache ? '重新用 AI 拆分转化' : '开始 AI 智能拆分转化'}
                  </button>
                )}
              </div>

              {aiStatus && (
                <div className="flex items-center gap-2 text-[11px] text-emerald-300">
                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                  <span>{aiStatus}</span>
                </div>
              )}
              {aiError && (
                <div className="rounded-lg border border-rose-500/40 bg-rose-950/50 px-2.5 py-1.5 text-[11px] text-rose-200">
                  {aiError}
                </div>
              )}
              {(aiThinking || aiStreamPreview) && (
                <details open={aiBusy} className="rounded-lg border border-slate-800 bg-slate-950/90 p-2">
                  <summary className="cursor-pointer text-[11px] text-slate-300 font-medium">
                    AI 拆装推理与多模块重构进度 {aiThinking ? `（思考 ${aiThinking.length} 字）` : ''}
                  </summary>
                  <pre className="mt-1.5 max-h-36 overflow-auto font-mono text-[10.5px] text-slate-400 whitespace-pre-wrap">
                    {aiStreamPreview || aiThinking}
                  </pre>
                </details>
              )}
            </div>
          )}

          {/* Real-time Exploded Disassembly Preview Bar */}
          {activePlacements.length > 1 && (
            <div className="rounded-xl border border-slate-800 bg-slate-950/75 p-3 space-y-2">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="font-semibold text-slate-200 inline-flex items-center gap-1.5">
                  <Layers className="w-3.5 h-3.5 text-sky-400" />
                  拆装爆炸预览与摆放模式（拖动滑块可实时拉开各部件观察拆装结构）
                </span>
                <div className="flex items-center gap-1 flex-wrap">
                  {(
                    [
                      ['assembled', '原装装配位', 0],
                      ['axial_z', 'Z轴向爆炸拆开', 18],
                      ['radial_xy', '径向/三维爆炸拆开', 35],
                      ['grid_layout', '工作台平铺拆开', 45],
                    ] as const
                  ).map(([mId, mLabel, defaultDist]) => (
                    <button
                      key={mId}
                      type="button"
                      data-testid={`cad-converter-explode-${mId}`}
                      aria-pressed={explosionMode === mId}
                      onClick={() => {
                        setExplosionMode(mId);
                        if (mId === 'assembled') setExplosionDist(0);
                        else if (explosionDist <= 0) setExplosionDist(defaultDist);
                      }}
                      className={`px-2 py-0.5 rounded border text-[11px] transition ${
                        explosionMode === mId
                          ? 'border-sky-400/60 bg-sky-500/20 text-sky-200'
                          : 'border-slate-700 bg-slate-900 text-slate-300 hover:bg-slate-800'
                      }`}
                    >
                      {mLabel}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center gap-3">
                <span className="text-[11px] text-slate-400 shrink-0">拆解间距：</span>
                <input
                  type="range"
                  data-testid="cad-converter-explode-slider"
                  min={0}
                  max={120}
                  step={1}
                  value={explosionMode === 'assembled' ? 0 : explosionDist}
                  onChange={(e) => {
                    const nextVal = Number(e.target.value);
                    setExplosionDist(nextVal);
                    if (nextVal > 0 && explosionMode === 'assembled') {
                      setExplosionMode('radial_xy');
                    } else if (nextVal === 0) {
                      setExplosionMode('assembled');
                    }
                  }}
                  className="flex-1 accent-sky-400"
                />
                <span className="w-16 text-right font-mono text-[11px] text-sky-300">
                  {explosionMode === 'assembled' ? '0 mm' : `${explosionDist} mm`}
                </span>
                {explosionDist > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setExplosionDist(0);
                      setExplosionMode('assembled');
                    }}
                    className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-[11px] text-slate-300 inline-flex items-center gap-1"
                  >
                    <RotateCcw className="w-3 h-3" /> 复位原装
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Decomposed Disassemblable Objects List */}
          <div className="rounded-xl border border-slate-800 bg-slate-950/80 overflow-hidden">
            <div className="px-3 py-2 border-b border-slate-800 bg-slate-900/70 flex items-center justify-between gap-2 flex-wrap">
              <span className="font-semibold text-slate-200">
                转化出的可拆装对象清单（共 {activePlacements.length} 件：{solidCount} 实体
                {holeCount > 0 ? ` + ${holeCount} 挖孔` : ''}）
              </span>
              <button
                type="button"
                onClick={() => setShowSourceEditor((v) => !v)}
                className="text-[11px] text-amber-300 hover:text-amber-200 inline-flex items-center gap-1"
              >
                <Code2 className="w-3.5 h-3.5" />
                {showSourceEditor ? '收起输入 .scad 源码' : '查看 / 编辑输入 .scad 源码'}
              </button>
            </div>

            {showSourceEditor && (
              <div className="p-2.5 border-b border-slate-800 bg-slate-950">
                <textarea
                  value={scadText}
                  onChange={(e) => setScadText(e.target.value)}
                  rows={7}
                  spellCheck={false}
                  placeholder="在此粘贴或编辑需要转化为多对象的 OpenSCAD (.scad) 源码…"
                  className="w-full rounded-lg border border-slate-800 bg-slate-900/90 p-2.5 font-mono text-[11px] text-emerald-200 focus:border-amber-400 focus:outline-none"
                />
              </div>
            )}

            <div
              data-testid="cad-converter-parts-list"
              className="max-h-52 overflow-y-auto divide-y divide-slate-800/70"
            >
              {activePlacements.map((part, idx) => (
                <div
                  key={part.id}
                  className="px-3 py-2 flex items-center justify-between gap-2 hover:bg-slate-900/60"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className="w-3.5 h-3.5 rounded-sm border border-white/25 shrink-0"
                      style={{ backgroundColor: part.hole ? '#e11d48' : part.color || '#fab005' }}
                    />
                    <span className="font-mono text-[10.5px] text-slate-500 shrink-0">
                      #{idx + 1}
                    </span>
                    <span className="font-medium text-slate-100 truncate">{part.label}</span>
                    <span
                      className={`px-1.5 py-0.2 rounded text-[10px] font-mono shrink-0 ${
                        part.hole
                          ? 'bg-rose-500/20 text-rose-300 border border-rose-400/30'
                          : 'bg-emerald-500/15 text-emerald-300 border border-emerald-400/25'
                      }`}
                    >
                      {part.hole ? (
                        <span className="inline-flex items-center gap-0.5">
                          <Scissors className="w-2.5 h-2.5" /> 挖孔对象
                        </span>
                      ) : (
                        '独立实体'
                      )}
                    </span>
                  </div>
                  <span className="font-mono text-[10.5px] text-slate-400 shrink-0">
                    [{part.x}, {part.y}, {part.z}] mm
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-4 py-2.5 border-t border-slate-800 bg-slate-900/95 flex items-center justify-between gap-2 flex-wrap shrink-0">
          <span className="text-[11px] text-slate-400 truncate max-w-md">{activeSummary}</span>
          <div className="flex items-center gap-2 ml-auto">
            {onExportScadzFile && activeDesign.placements.length > 0 && (
              <button
                type="button"
                data-testid="cad-converter-save-scadz-btn"
                disabled={aiBusy}
                onClick={() => onExportScadzFile(activeDesign)}
                className="px-3 py-1.5 rounded-xl border border-sky-400/40 bg-sky-500/20 hover:bg-sky-500/30 text-xs font-semibold text-sky-200 inline-flex items-center gap-1.5 transition"
              >
                <Download className="w-3.5 h-3.5" /> 另存为 .scadz
              </button>
            )}
            <button
              type="button"
              data-testid="cad-converter-apply-btn"
              disabled={aiBusy || activeDesign.placements.length === 0}
              onClick={() => {
                onApplyConvertedDesign(activeDesign, activeSummary);
                onClose();
              }}
              className="px-4 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold inline-flex items-center gap-1.5 shadow-sm transition"
            >
              <Check className="w-3.5 h-3.5" /> 确认进入 3D 拆装工作台
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
