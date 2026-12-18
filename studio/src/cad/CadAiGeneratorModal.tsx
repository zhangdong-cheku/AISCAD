import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  BookOpen,
  Box,
  Brain,
  Check,
  ChevronDown,
  ChevronRight,
  Code2,
  Copy,
  Cpu,
  Database,
  Download,
  ExternalLink,
  FileText,
  FolderOpen,
  Globe,
  HardDrive,
  Layers,
  Loader2,
  Pause,
  Play,
  Power,
  RefreshCw,
  Search,
  Send,
  Settings2,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Square,
  Wand2,
  Wrench,
  X,
  Zap,
} from 'lucide-react';
import { useDialogFocus } from '../components/useDialogFocus';
import { retrieveHardwareSpecsForPrompt } from './scadAiKnowledge';
import { OPENSCAD_ECOSYSTEM_LIBRARIES } from './scadEcosystemLibraries';
import {
  SCAD_PART_DOMAINS,
  adaptVaultTemplateToUserPrompt,
  buildPartTemplateScadCode,
  getPartKnowledgeVaultStats,
  retrieveMechanicalRagForPrompt,
  searchPartKnowledgeVault,
  type MatchedTemplateMaterial,
  type ScadPartDomain,
  type ScadPartTemplateEntry,
} from './scadPartKnowledgeVault';
import {
  decomposeUserModelingRequest,
  synthesizeModelingSpecification,
  validateScadInputSpec,
  type SynthesizedModelingSpecification,
} from './scadMarkdownSpec';
import {
  getPartWebSearchConfig,
  searchPartSpecsOnline,
  updatePartWebSearchConfig,
  type PartWebSearchConfigResponse,
  type PartWebSearchResult,
} from './scadPartWebSearch';
import {
  NANBEIGE_ENGINE_INFO,
  SCAD_AI_PROMPT_CATEGORIES,
  SCAD_DESIGN_PROFILES,
  enhanceScadPrompt,
  generateScadCode,
  getNanbeigeEngineStatus,
  getNanbeigeTelemetry,
  loadScadAiConfig,
  pauseWeightDownload,
  pickLocalGgufModelFile,
  reprobeNanbeigeHardware,
  resolveEffectiveDesignProfile,
  resolveEffectiveThinking,
  saveScadAiConfig,
  startNanbeigeServer,
  startOrResumeWeightDownload,
  stopNanbeigeServer,
  switchWeightSourceAndResume,
  updateNanbeigeHostSettings,
  upgradeScadCustomizerSliders,
  validateScadDraft,
  warmupNanbeigePrefix,
  type NanbeigeEngineStatus,
  type NanbeigeResourceTelemetry,
  type ScadAiConfig,
  type ScadAiLiveSpeedSnapshot,
  type ScadAiMode,
  type ScadDesignProfile,
  type ScadGeometryAuditReport,
} from './scadAiService';

export interface CadAiGeneratorModalProps {
  open: boolean;
  initialMode?: ScadAiMode;
  initialPrompt?: string;
  currentCode: string;
  compileError?: string;
  onClose: () => void;
  onApplyMasterScript: (code: string) => void;
  onOpenAsPart: (code: string) => void;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let val = bytes;
  let idx = 0;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx++;
  }
  return `${val.toFixed(idx >= 3 ? 2 : idx >= 2 ? 1 : 0)} ${units[idx]}`;
}

function formatEta(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '';
  if (seconds < 60) return `${Math.round(seconds)} 秒`;
  const m = Math.floor(seconds / 60);
  const s = Math.round(seconds % 60);
  if (m < 60) return `${m} 分 ${s} 秒`;
  const h = Math.floor(m / 60);
  return `${h} 小时 ${m % 60} 分`;
}

export const CadAiGeneratorModal: React.FC<CadAiGeneratorModalProps> = ({
  open,
  initialMode = 'scene',
  initialPrompt = '',
  currentCode,
  compileError = '',
  onClose,
  onApplyMasterScript,
  onOpenAsPart,
}) => {
  const dialogRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const thinkingPreRef = useRef<HTMLPreElement>(null);
  const streamPreRef = useRef<HTMLPreElement>(null);
  useDialogFocus(dialogRef);

  const [mode, setMode] = useState<ScadAiMode>(initialMode);
  const [prompt, setPrompt] = useState(() => initialPrompt || '');
  const [activeCategoryId, setActiveCategoryId] = useState<string>(SCAD_AI_PROMPT_CATEGORIES[0]?.id || 'mounts');
  const [refinePrompt, setRefinePrompt] = useState('');
  const [config, setConfig] = useState<ScadAiConfig>(() => loadScadAiConfig());
  const [engineStatus, setEngineStatus] = useState<NanbeigeEngineStatus | null>(null);
  const [showEngineDrawer, setShowEngineDrawer] = useState(false);
  const [customUrlInput, setCustomUrlInput] = useState('');
  const [serverToggleBusy, setServerToggleBusy] = useState(false);

  // Built-in 5,450+ Cross-Domain Part Knowledge Vault & OpenSCAD Ecosystem Browser state
  const [showVaultDrawer, setShowVaultDrawer] = useState(false);
  const [vaultDomain, setVaultDomain] = useState<ScadPartDomain | 'all' | 'libs'>('all');
  const [vaultQuery, setVaultQuery] = useState('');

  // Federated Domestic Encyclopedia & Multi-Source Search Engine state
  const [webSearchBusy, setWebSearchBusy] = useState(false);
  const [webSearchResult, setWebSearchResult] = useState<PartWebSearchResult | null>(null);
  const [webSearchCfg, setWebSearchCfg] = useState<PartWebSearchConfigResponse | null>(null);
  const [bochaKeyInput, setBochaKeyInput] = useState('');
  const [searxngUrlInput, setSearxngUrlInput] = useState('');

  const [modified, setModified] = useState(false);
  const [resultMode, setResultMode] = useState<ScadAiMode>('scene');
  const [busy, setBusy] = useState(false);
  const [stageText, setStageText] = useState('');
  const [streamPreview, setStreamPreview] = useState('');
  const [thinkingText, setThinkingText] = useState('');
  const [showThinking, setShowThinking] = useState(false);
  const [generatedCode, setGeneratedCode] = useState('');
  const [summary, setSummary] = useState('');
  const [engineLabel, setEngineLabel] = useState('');
  const [compilerVerified, setCompilerVerified] = useState(false);
  const [repairRoundsUsed, setRepairRoundsUsed] = useState(0);
  const [geometryAudit, setGeometryAudit] = useState<ScadGeometryAuditReport | null>(null);
  const [matchedVaultParts, setMatchedVaultParts] = useState<ScadPartTemplateEntry[]>([]);
  const [matchedTemplateMaterials, setMatchedTemplateMaterials] = useState<MatchedTemplateMaterial[]>([]);
  const [synthesizedSpec, setSynthesizedSpec] = useState<SynthesizedModelingSpecification | null>(null);
  const [matchedLibraryNames, setMatchedLibraryNames] = useState<string[]>([]);
  const [errorMsg, setErrorMsg] = useState('');
  const [copied, setCopied] = useState(false);
  const [telemetry, setTelemetry] = useState<NanbeigeResourceTelemetry | null>(null);
  const [liveSpeed, setLiveSpeed] = useState<ScadAiLiveSpeedSnapshot | null>(null);

  const vaultStats = useMemo(() => getPartKnowledgeVaultStats(), []);
  const vaultHits = useMemo(() => {
    if (!showVaultDrawer || vaultDomain === 'libs') return [];
    return searchPartKnowledgeVault(vaultQuery, {
      domain: vaultDomain,
      limit: 18,
    });
  }, [showVaultDrawer, vaultDomain, vaultQuery]);

  const liveVaultPreviewHits = useMemo(() => {
    if (!prompt.trim()) return [];
    return searchPartKnowledgeVault(prompt, { limit: 3 }).filter((h) => h.score >= 9.5);
  }, [prompt]);

  const specReport = useMemo(
    () => validateScadInputSpec(prompt, mode, false),
    [prompt, mode]
  );

  const matchedSpecs = useMemo(() => retrieveHardwareSpecsForPrompt(prompt), [prompt]);
  const effectiveProfile = useMemo(
    () => resolveEffectiveDesignProfile(config, prompt),
    [config, prompt]
  );

  const refreshStatus = async (autoTriggerIfMissing = false) => {
    const useRemote = config.llmBackend === 'remote_openai' && Boolean(config.remoteApiUrl?.trim());
    const st = await getNanbeigeEngineStatus({ autoDownloadIfMissing: autoTriggerIfMissing && !useRemote });
    setEngineStatus(st);
    if (st.settings?.customSourceUrl) {
      setCustomUrlInput((prev) => prev || st.settings.customSourceUrl);
    }
    if (autoTriggerIfMissing && !useRemote && (!st.modelReady || !st.runtimeReady)) {
      setShowEngineDrawer(true);
    }
    return st;
  };

  useEffect(() => {
    if (!open) return;
    setMode(initialMode);
    if (initialPrompt) {
      setPrompt(initialPrompt);
    } else {
      setPrompt((prev) => (prev.startsWith('# 零件建模规格书') || prev.startsWith('# 脚本修改规格书') ? '' : prev));
    }
    setErrorMsg('');
    void refreshStatus(true).then((st) => {
      const useRemote = config.llmBackend === 'remote_openai' && Boolean(config.remoteApiUrl?.trim());
      if (!useRemote && st.hostAvailable && st.runtimeReady && st.modelReady) {
        void warmupNanbeigePrefix();
      }
    });
    void getPartWebSearchConfig().then((cfg) => {
      if (cfg) {
        setWebSearchCfg(cfg);
        setSearxngUrlInput(cfg.config.searxngBaseUrl || '');
      }
    });
  }, [open, initialMode, initialPrompt]);

  // Poll download / server startup progress automatically while active
  useEffect(() => {
    if (!open) return;
    const isDownloading = engineStatus?.download.state === 'downloading';
    const isStarting = engineStatus?.serverState === 'starting';
    const needServerPoll = busy && engineStatus?.serverState !== 'running';
    if (!isDownloading && !isStarting && !needServerPoll) return;

    const timer = window.setInterval(() => {
      void getNanbeigeEngineStatus().then((st) => setEngineStatus(st));
    }, 900);
    return () => window.clearInterval(timer);
  }, [open, busy, engineStatus?.download.state, engineStatus?.serverState]);

  // Poll live CPU / RAM / GPU / VRAM telemetry & server inference metrics while modal is open
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    let pending = false;
    const poll = () => {
      if (pending || document.hidden) return;
      pending = true;
      void getNanbeigeTelemetry().then((snap) => {
        if (!cancelled && snap) setTelemetry(snap);
      }).finally(() => { pending = false; });
    };
    poll();
    const intervalMs = busy ? 550 : 1600;
    const timer = window.setInterval(poll, intervalMs);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [open, busy]);

  // Auto-scroll thinking trace and streaming code preview to bottom as tokens arrive
  useEffect(() => {
    if (!open || !thinkingText) return;
    const el = thinkingPreRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [open, thinkingText]);

  useEffect(() => {
    if (!open || !streamPreview) return;
    const el = streamPreRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [open, streamPreview]);

  useEffect(() => {
    if (!open) {
      abortRef.current?.abort();
      abortRef.current = null;
      setBusy(false);
    }
  }, [open]);

  if (!open) return null;

  const updateConfig = (patch: Partial<ScadAiConfig>) => {
    setConfig((prev) => {
      const merged = { ...prev, ...patch };
      saveScadAiConfig(merged);
      return merged;
    });
  };

  const dl = engineStatus?.download;
  const hw = engineStatus?.hardware;
  const hostCfg = engineStatus?.settings;
  const effectiveThinking = resolveEffectiveThinking(config, hw);
  const isDownloading = dl?.state === 'downloading';
  const modelReady = Boolean(engineStatus?.modelReady);
  const runtimeReady = Boolean(engineStatus?.runtimeReady);
  const serverRunning = engineStatus?.serverState === 'running';

  const handleSourceChange = async (nextSourceId: string) => {
    if (isDownloading) {
      const st = await switchWeightSourceAndResume(
        nextSourceId,
        nextSourceId === 'custom' ? customUrlInput : undefined
      );
      setEngineStatus(st);
    } else {
      const st = await updateNanbeigeHostSettings({
        preferredSourceId: nextSourceId,
        ...(nextSourceId === 'custom' ? { customSourceUrl: customUrlInput } : {}),
      });
      setEngineStatus(st);
    }
  };

  const handleStartOrResumeDownload = async () => {
    setErrorMsg('');
    const pref = hostCfg?.preferredSourceId || 'auto';
    const st = await startOrResumeWeightDownload(
      pref,
      pref === 'custom' ? customUrlInput : undefined
    );
    setEngineStatus(st);
  };

  const handlePauseDownload = async () => {
    const st = await pauseWeightDownload();
    setEngineStatus(st);
  };

  const handlePickLocalGguf = async () => {
    setErrorMsg('');
    const res = await pickLocalGgufModelFile();
    if (res.cancelled) return;
    if (!res.ok && res.error) {
      setErrorMsg(res.error);
      return;
    }
    setEngineStatus(res);
  };

  const handleReprobeHardware = async () => {
    const st = await reprobeNanbeigeHardware();
    setEngineStatus(st);
  };

  const handleToggleServer = async () => {
    if (serverToggleBusy) return;
    setServerToggleBusy(true);
    setErrorMsg('');
    try {
      if (serverRunning) {
        const st = await stopNanbeigeServer();
        setEngineStatus(st);
      } else {
        const st = await startNanbeigeServer();
        setEngineStatus(st);
        if (!st.ok && st.error) {
          setErrorMsg(st.error);
        }
      }
    } finally {
      setServerToggleBusy(false);
    }
  };

  const handleEnhancePrompt = () => {
    if (!prompt.trim() || busy) return;
    setPrompt(enhanceScadPrompt(prompt, mode, effectiveProfile));
  };

  const handlePreviewSpecAndWebSearch = async (forceRefresh = false) => {
    if (webSearchBusy || busy) return;
    const raw = prompt.trim();
    if (!raw) {
      setErrorMsg('请先自由输入你想要生成的零件或建模需求（如：生成42byg 电机、608ZZ深沟球轴承、DN25法兰）。');
      return;
    }
    setWebSearchBusy(true);
    setErrorMsg('');
    try {
      const decomposed = decomposeUserModelingRequest(raw, mode);
      const ragBundle = retrieveMechanicalRagForPrompt(raw, mode, 3, decomposed.vaultQueries);
      setMatchedTemplateMaterials(ragBundle.templateMaterials);
      setMatchedVaultParts(ragBundle.hits.map((h) => h.entry));

      const searchTarget = decomposed.webQueries[0] || decomposed.coreSubject;
      const res = await searchPartSpecsOnline(searchTarget, { forceRefresh });
      if (res && res.ok) {
        setWebSearchResult(res);
      }
      const spec = synthesizeModelingSpecification({
        rawPrompt: raw,
        mode,
        decomposed,
        ragBundle,
        hardwareSpecs: matchedSpecs,
        webResult: res && res.ok ? res : null,
      });
      setSynthesizedSpec(spec);
      void getPartWebSearchConfig().then((cfg) => {
        if (cfg) setWebSearchCfg(cfg);
      });
    } finally {
      setWebSearchBusy(false);
    }
  };

  const handleDirectEmitVaultTemplate = (entry: ScadPartTemplateEntry, adaptFromCurrentPrompt = false) => {
    const targetMode = mode === 'part' ? 'part' : 'scene';
    const adapted =
      adaptFromCurrentPrompt && prompt.trim()
        ? adaptVaultTemplateToUserPrompt(entry, prompt, targetMode)
        : {
            entry,
            score: 100,
            invokedCode: buildPartTemplateScadCode(entry, targetMode),
            effectiveParams: entry.params,
            overriddenKeys: [],
          };
    const code = adapted.invokedCode;
    if (!prompt.trim()) {
      setPrompt(entry.name);
    }
    setGeneratedCode(code);
    setResultMode(targetMode);
    setModified(false);
    setCompilerVerified(true);
    setRepairRoundsUsed(0);
    setGeometryAudit(null);
    setMatchedVaultParts([entry]);
    setMatchedTemplateMaterials([adapted]);
    const overrideNote =
      adapted.overriddenKeys.length > 0
        ? `（已按你的输入自动代入参数：${adapted.overriddenKeys.join(', ')}）`
        : '';
    setSummary(
      `已从内置 ${vaultStats.totalParts} 代码模板库高速调用「${entry.name} (${entry.standard})」水密参数化代码${overrideNote}。${entry.mechanicalKnowledge}`
    );
    setEngineLabel(`内置代码模板高速调用 (${SCAD_PART_DOMAINS[entry.domain].shortLabel})`);
    setErrorMsg('');
    setShowVaultDrawer(false);
  };

  const handleUpgradeCustomizer = () => {
    if (!generatedCode.trim() || busy) return;
    const upgraded = upgradeScadCustomizerSliders(generatedCode);
    setGeneratedCode(upgraded);
    setSummary('已为脚本顶部数值参数自动生成 /* [核心可调尺寸参数] */ 分组与滑块区间注释。');
  };

  const runGenerationJob = async (jobOptions: {
    targetPrompt: string;
    targetMode: ScadAiMode;
    baseCode: string;
    baseError: string;
  }) => {
    if (!jobOptions.targetPrompt.trim() || busy) return;
    if (engineStatus && !engineStatus.modelReady) {
      setShowEngineDrawer(true);
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setBusy(true);
    setModified(false);
    setResultMode(jobOptions.targetMode);
    setErrorMsg('');
    setStageText('正在准备 OpenSCAD 专用推理与几何校验管线…');
    setStreamPreview('');
    setThinkingText('');
    setGeneratedCode('');
    setSummary('');
    setCompilerVerified(false);
    setRepairRoundsUsed(0);
    setGeometryAudit(null);
    setMatchedVaultParts([]);
    setMatchedTemplateMaterials([]);
    setSynthesizedSpec(null);
    setMatchedLibraryNames([]);
    const targetSubject = (
      decomposeUserModelingRequest(jobOptions.targetPrompt, jobOptions.targetMode).webQueries[0] || ''
    )
      .trim()
      .toLowerCase();
    const reusableWebSearch =
      webSearchResult &&
      webSearchResult.query &&
      webSearchResult.query.trim().toLowerCase() === targetSubject
        ? webSearchResult
        : null;
    if (!reusableWebSearch) {
      setWebSearchResult(null);
    }
    setLiveSpeed({
      instantTokPerSec: 0,
      avgTokPerSec: 0,
      peakTokPerSec: 0,
      charsPerSec: 0,
      generatedTokens: 0,
      generatedChars: 0,
      ttftMs: 0,
      elapsedMs: 0,
      draftAcceptPercent: 0,
    });

    let preview = '';
    let lastPaint = 0;
    try {
      const result = await generateScadCode({
        prompt: jobOptions.targetPrompt,
        mode: jobOptions.targetMode,
        currentCode: jobOptions.baseCode,
        compileError: jobOptions.baseError,
        config,
        preFetchedWebSearch: reusableWebSearch,
        signal: controller.signal,
        onStatus: (text) => {
          setStageText(text);
          if (text.includes('自动回传修复') || text.includes('闭环精修')) {
            preview = '';
            setStreamPreview('');
          }
        },
        onThinkingDelta: (_delta, fullThinking) => {
          setThinkingText(fullThinking);
        },
        onDelta: (delta) => {
          preview += delta;
          if (performance.now() - lastPaint > 80) {
            lastPaint = performance.now();
            setStreamPreview(preview);
          }
        },
        onSpeedUpdate: (spd) => setLiveSpeed(spd),
        onMatchedTemplates: (mats) => {
          setMatchedTemplateMaterials(mats);
          setMatchedVaultParts(mats.map((m) => m.entry));
        },
        onSynthesizedSpec: (spec) => {
          setSynthesizedSpec(spec);
        },
      });
      if (abortRef.current !== controller || controller.signal.aborted) throw new DOMException('Aborted', 'AbortError');
      setGeneratedCode(result.code);
      setSummary(result.summary);
      setThinkingText(result.thinkingText);
      setEngineLabel(result.engineLabel);
      setCompilerVerified(result.compilerVerified);
      setRepairRoundsUsed(result.repairRoundsUsed);
      setGeometryAudit(result.geometryAudit);
      setMatchedVaultParts(result.matchedVaultParts || []);
      setMatchedTemplateMaterials(result.matchedTemplateMaterials || []);
      setSynthesizedSpec(result.synthesizedSpec);
      setMatchedLibraryNames(result.matchedLibraryNames || []);
      setWebSearchResult(result.webSearchUsed || null);
      void refreshStatus(false);
      void getNanbeigeTelemetry().then((snap) => {
        if (snap) setTelemetry(snap);
      });

      if (result.code && !result.compilerVerified) {
        setErrorMsg('编译未通过，暂时保留草稿。' + (result.validation.errors[0] || result.compilerLog.split('\n')[0] || '请检查模块定义与调用。'));
      }
      if (!result.code) {
        setErrorMsg('模型输出中未提取到合法的 OpenSCAD 代码块，请补充具体尺寸或切换深度思考模式后重试。');
      }
    } catch (err) {
      if (abortRef.current !== controller) return;
      if (err instanceof Error && err.name === 'AbortError') {
        setErrorMsg('已停止生成。');
      } else {
        setErrorMsg(err instanceof Error ? err.message : String(err));
      }
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
        setBusy(false);
        setStageText('');
      }
    }
  };

  const handleGenerate = async () => {
    const check = validateScadInputSpec(prompt, mode, false);
    if (!check.valid) {
      setErrorMsg(check.blockingErrors[0] || '请输入你想要生成的 3D 零件或建模需求。');
      return;
    }
    await runGenerationJob({
      targetPrompt: prompt,
      targetMode: mode,
      baseCode: currentCode,
      baseError: mode === 'edit' ? compileError : '',
    });
  };

  const handleIterativeRefine = async () => {
    if (!refinePrompt.trim() || !generatedCode.trim() || busy) return;
    const instruction = refinePrompt.trim();
    setRefinePrompt('');
    await runGenerationJob({
      targetPrompt: instruction,
      targetMode: 'edit',
      baseCode: generatedCode,
      baseError: '',
    });
  };

  const handleCopy = async () => {
    if (!generatedCode) return;
    try {
      await navigator.clipboard.writeText(generatedCode);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      /* ignore clipboard error */
    }
  };

  const validation = generatedCode ? validateScadDraft(generatedCode) : null;
  const activeCategory =
    SCAD_AI_PROMPT_CATEGORIES.find((c) => c.id === activeCategoryId) || SCAD_AI_PROMPT_CATEGORIES[0];

  const statusBadgeText = (() => {
    if (!engineStatus?.hostAvailable) return '桌面引擎未连接';
    if (isDownloading) return `缺失权重自动补齐中 ${dl?.percent.toFixed(1)}%`;
    if (!modelReady) return '缺失权重 · 待自动下载';
    if (serverRunning) return `内置模型运行中 · ${hw?.accelLabel || '本地加速'}`;
    return `${engineStatus?.isBundledModel ? '内置权重已就绪' : '本地权重已就绪'} · ${hw?.accelLabel || '离线可用'}`;
  })();

  return (
    <div
      className="fixed inset-0 z-[100] bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-3"
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="scad-ai-title"
        data-testid="cad-ai-generator-modal"
        className="w-full max-w-4xl max-h-[94vh] rounded-2xl border border-slate-700 bg-slate-900 text-slate-100 shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault();
            onClose();
          }
        }}
      >
        {/* Header */}
        <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between gap-2 shrink-0 flex-wrap">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-emerald-500/20 border border-emerald-400/35 text-emerald-300 flex items-center justify-center shrink-0">
              <Sparkles className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 id="scad-ai-title" className="text-sm font-bold text-slate-100 truncate">
                  AI 建模
                </h2>
                <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-400/30 text-[10px] font-mono text-emerald-300">
                  本地原生 C++ · Nanbeige 3B (非 WASM)
                </span>
              </div>
              <p className="text-[11px] text-slate-400 truncate">
                描述形状、尺寸和孔位，生成后可直接修改源码。
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setShowEngineDrawer((v) => !v)}
              aria-pressed={showEngineDrawer}
              className={`h-7 px-2.5 rounded-lg border text-[11px] font-medium inline-flex items-center gap-1.5 transition ${
                showEngineDrawer
                  ? 'border-emerald-400/50 bg-emerald-500/20 text-emerald-200'
                  : !modelReady
                    ? 'border-amber-400/50 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25'
                    : 'border-slate-700 bg-slate-800 hover:bg-slate-700 text-slate-200'
              }`}
            >
              <Settings2 className="w-3.5 h-3.5" />
              <span className="max-w-[190px] truncate">{statusBadgeText}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="关闭"
              className="w-7 h-7 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 inline-flex items-center justify-center transition"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Collapsible Hardware Resource Auto-Detection & Multi-Source Resumable Weight Downloader */}
        {showEngineDrawer && (
          <div className="px-4 py-3 bg-slate-950/95 border-b border-slate-800 space-y-3 text-xs shrink-0 max-h-[46vh] overflow-y-auto">
            {/* Section 1: Multi-Source Breakpoint-Resumable Weight Manager */}
            <div className="rounded-xl border border-slate-800 bg-slate-900/80 p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2">
                  <HardDrive className="w-4 h-4 text-sky-400 shrink-0" />
                  <span className="font-semibold text-slate-100">
                    模型权重与运行时管理（支持断点续传 · 多源自动切源）
                  </span>
                </div>
                <div className="flex items-center gap-1.5 text-[10.5px] font-mono">
                  <span
                    className={`px-1.5 py-0.5 rounded ${
                      runtimeReady ? 'bg-emerald-500/15 text-emerald-300' : 'bg-amber-500/20 text-amber-300'
                    }`}
                  >
                    原生 llama-server.exe: {runtimeReady ? '已就绪 (非 WASM)' : '待自动部署'}
                  </span>
                  <span
                    className={`px-1.5 py-0.5 rounded ${
                      modelReady ? 'bg-emerald-500/15 text-emerald-300' : 'bg-amber-500/20 text-amber-300'
                    }`}
                  >
                    GGUF 权重:{' '}
                    {modelReady
                      ? engineStatus?.isBundledModel
                        ? '程序已内置 (2.60 GB · 免下载)'
                        : '本地已就绪 (2.60 GB)'
                      : isDownloading
                        ? `自动补齐下载中 (${dl?.percent.toFixed(1)}%)`
                        : dl?.canResume
                          ? `可断点续传 (${dl.percent.toFixed(1)}%)`
                          : '缺失待自动补齐'}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end">
                <label className="sm:col-span-6 space-y-1">
                  <span className="text-[11px] text-slate-400">
                    权重下载源（下载途中切换将保留断点并无缝续传）
                  </span>
                  <select
                    value={hostCfg?.preferredSourceId || 'auto'}
                    onChange={(e) => void handleSourceChange(e.target.value)}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100 focus:border-sky-400 focus:outline-none"
                  >
                    <option value="auto">智能多源优选（推荐 · 魔搭 / HF镜像 / 官方源故障自动切源）</option>
                    {(engineStatus?.sources || []).map((src) => (
                      <option key={src.id} value={src.id}>
                        {src.name}
                      </option>
                    ))}
                    <option value="custom">自定义 GGUF 权重直链地址</option>
                  </select>
                </label>

                <div className="sm:col-span-6 flex items-center gap-1.5 flex-wrap">
                  {isDownloading ? (
                    <button
                      type="button"
                      onClick={() => void handlePauseDownload()}
                      className="h-8 px-3 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 text-amber-200 font-semibold inline-flex items-center gap-1.5 transition"
                    >
                      <Pause className="w-3.5 h-3.5" /> 暂停（保留断点）
                    </button>
                  ) : !modelReady ? (
                    <button
                      type="button"
                      onClick={() => void handleStartOrResumeDownload()}
                      className="h-8 px-3 rounded-lg bg-sky-500 hover:bg-sky-400 text-white font-semibold inline-flex items-center gap-1.5 shadow-sm transition"
                    >
                      <Download className="w-3.5 h-3.5" />
                      {dl?.canResume ? `断点继续下载 (${dl.percent.toFixed(1)}%)` : '一键多源下载权重 (2.60 GB)'}
                    </button>
                  ) : null}

                  <button
                    type="button"
                    onClick={() => void handlePickLocalGguf()}
                    title="直接指定电脑上已下载好的 Nanbeige4.3-3B GGUF 文件，无需重复下载"
                    className="h-8 px-2.5 rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 text-slate-200 inline-flex items-center gap-1.5 transition"
                  >
                    <FolderOpen className="w-3.5 h-3.5 text-amber-400" /> 关联本地已有 .gguf
                  </button>
                </div>
              </div>

              {hostCfg?.preferredSourceId === 'custom' && (
                <div className="flex items-center gap-2">
                  <input
                    value={customUrlInput}
                    onChange={(e) => setCustomUrlInput(e.target.value)}
                    onBlur={() => void updateNanbeigeHostSettings({ customSourceUrl: customUrlInput })}
                    placeholder="输入自定义 Nanbeige4.3-3B-Q4_K_M.gguf HTTP/HTTPS 下载直链（需支持 Range 续传）…"
                    className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs font-mono text-slate-100 focus:border-sky-400 focus:outline-none"
                  />
                </div>
              )}

              {(isDownloading || dl?.canResume || dl?.state === 'error') && !modelReady && dl && (
                <div className="space-y-1.5 pt-1">
                  <div className="h-2 w-full rounded-full bg-slate-950 border border-slate-800 overflow-hidden">
                    <div
                      className={`h-full transition-all duration-300 ${
                        isDownloading ? 'bg-sky-400' : dl.state === 'error' ? 'bg-rose-400' : 'bg-amber-400'
                      }`}
                      style={{ width: `${Math.max(1, Math.min(100, dl.percent))}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between gap-2 text-[11px] text-slate-300 flex-wrap font-mono">
                    <span>
                      {formatBytes(dl.downloadedBytes)} / {formatBytes(dl.totalBytes)} ({dl.percent.toFixed(2)}%)
                      {dl.activeSourceName ? ` · 当前源：${dl.activeSourceName}` : ''}
                    </span>
                    <span>
                      {isDownloading
                        ? `${formatBytes(dl.speedBytesPerSec)}/s${dl.etaSeconds > 0 ? ` · 剩余 ${formatEta(dl.etaSeconds)}` : ''}`
                        : dl.state === 'paused'
                          ? '已暂停 · 断点缓存已安全落盘'
                          : ''}
                    </span>
                  </div>
                  {dl.error && (
                    <div className="text-[11px] text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-lg px-2.5 py-1">
                      {dl.error}
                    </div>
                  )}
                </div>
              )}

              {modelReady && engineStatus?.modelPath && (
                <div className="text-[11px] text-slate-400 font-mono truncate" title={engineStatus.modelPath}>
                  当前权重路径：{engineStatus.modelPath}
                </div>
              )}
            </div>

            {/* Section 2: Hardware Auto-Probe & Optimal Inference Profile */}
            <div className="rounded-xl border border-slate-800 bg-slate-900/80 p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2">
                  <Cpu className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span className="font-semibold text-slate-100">本机硬件自动探测与最佳推理参数</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void handleReprobeHardware()}
                    className="h-6 px-2 rounded border border-slate-700 bg-slate-800 hover:bg-slate-700 text-[11px] text-slate-200 inline-flex items-center gap-1 transition"
                  >
                    <RefreshCw className="w-3 h-3" /> 重新探测硬件
                  </button>
                  {modelReady && (
                    <button
                      type="button"
                      disabled={serverToggleBusy}
                      onClick={() => void handleToggleServer()}
                      className={`h-6 px-2.5 rounded border text-[11px] font-medium inline-flex items-center gap-1 transition ${
                        serverRunning
                          ? 'border-rose-500/40 bg-rose-500/15 hover:bg-rose-500/25 text-rose-200'
                          : 'border-emerald-500/40 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-200'
                      }`}
                    >
                      <Power className="w-3 h-3" />
                      {serverToggleBusy
                        ? '处理中…'
                        : serverRunning
                          ? '停止引擎释放显存'
                          : '预热启动引擎'}
                    </button>
                  )}
                </div>
              </div>

              {hw && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px]">
                  <div className="rounded-lg bg-slate-950/80 border border-slate-800 px-2.5 py-1.5">
                    <div className="text-slate-400">处理器 (CPU)</div>
                    <div className="font-medium text-slate-200 truncate" title={hw.cpuName}>
                      {hw.cpuName}
                    </div>
                    <div className="font-mono text-[10.5px] text-slate-400">
                      {hw.physicalCores} 物理核 / {hw.logicalCores} 线程 · {hw.hasAvx2 ? 'AVX2 支持' : '标准 x64'}
                    </div>
                  </div>

                  <div className="rounded-lg bg-slate-950/80 border border-slate-800 px-2.5 py-1.5">
                    <div className="text-slate-400">显卡加速 (GPU / Vulkan)</div>
                    <div className="font-medium text-slate-200 truncate" title={hw.gpuName || '未检测到独显'}>
                      {hw.gpuName || '集成显卡 / 纯 CPU 模式'}
                    </div>
                    <div className="font-mono text-[10.5px] text-slate-400">
                      {hw.gpuVramMB > 0 ? `显存 ${(hw.gpuVramMB / 1024).toFixed(1)} GB` : '共享系统内存'} ·{' '}
                      {hw.hasVulkan ? 'Vulkan 就绪' : 'CPU 后端'}
                    </div>
                  </div>

                  <div className="rounded-lg bg-slate-950/80 border border-slate-800 px-2.5 py-1.5">
                    <div className="text-slate-400">系统内存 (RAM)</div>
                    <div className="font-medium text-slate-200">
                      总计 {(hw.totalRamMB / 1024).toFixed(1)} GB
                    </div>
                    <div className="font-mono text-[10.5px] text-slate-400">
                      当前可用 {(hw.availRamMB / 1024).toFixed(1)} GB
                    </div>
                  </div>
                </div>
              )}

              {hw && (
                <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1.5 text-[11px] text-emerald-200 flex items-center justify-between gap-2 flex-wrap">
                  <span>{hw.summary}</span>
                  {engineStatus?.activeRunSummary && (
                    <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-100">
                      活动实例：{engineStatus.activeRunSummary}
                    </span>
                  )}
                </div>
              )}

              <div className="flex items-center justify-between gap-2 flex-wrap pt-0.5">
                <div className="inline-flex items-center gap-2 text-[11px]">
                  <span className="text-slate-400">推理参数策略：</span>
                  <button
                    type="button"
                    onClick={() => void updateNanbeigeHostSettings({ tuningMode: 'auto' }).then(setEngineStatus)}
                    className={`px-2 py-0.5 rounded border transition ${
                      (hostCfg?.tuningMode || 'auto') === 'auto'
                        ? 'border-emerald-400/50 bg-emerald-500/20 text-emerald-200 font-semibold'
                        : 'border-slate-700 bg-slate-950 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    自动选择最佳配置（推荐）
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void updateNanbeigeHostSettings({
                        tuningMode: 'custom',
                        customGpuLayers:
                          hostCfg && hostCfg.customGpuLayers >= 0
                            ? hostCfg.customGpuLayers
                            : hw?.recommendedGpuLayers ?? 99,
                        customCtxSize:
                          hostCfg && hostCfg.customCtxSize >= 2048
                            ? hostCfg.customCtxSize
                            : hw?.recommendedCtxSize ?? 16384,
                        customThreads:
                          hostCfg && hostCfg.customThreads >= 1
                            ? hostCfg.customThreads
                            : hw?.recommendedThreads ?? 6,
                      }).then(setEngineStatus)
                    }
                    className={`px-2 py-0.5 rounded border transition ${
                      hostCfg?.tuningMode === 'custom'
                        ? 'border-sky-400/50 bg-sky-500/20 text-sky-200 font-semibold'
                        : 'border-slate-700 bg-slate-950 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    手动覆盖参数
                  </button>
                </div>

                <div className="inline-flex items-center gap-1.5 text-[11px] flex-wrap">
                  <span className="text-slate-400">极速投机引擎：</span>
                  {[
                    { id: 'auto', label: '自动最高速 (推荐)' },
                    {
                      id: 'dflash2',
                      label: engineStatus?.draftModelReady ? 'DFlash2 块扩散 (已内置)' : 'DFlash2 块扩散',
                    },
                    { id: 'ngram', label: 'N-Gram 零开销投机' },
                    { id: 'none', label: '直通解码' },
                  ].map((sp) => {
                    const curSpec = hostCfg?.speculativeMode || 'auto';
                    const active = curSpec === sp.id;
                    return (
                      <button
                        key={sp.id}
                        type="button"
                        onClick={() =>
                          void updateNanbeigeHostSettings({ speculativeMode: sp.id }).then(setEngineStatus)
                        }
                        className={`px-2 py-0.5 rounded border transition ${
                          active
                            ? 'border-amber-400/50 bg-amber-500/20 text-amber-200 font-semibold'
                            : 'border-slate-700 bg-slate-950 text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {sp.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {hostCfg?.tuningMode === 'custom' && (
                <div className="grid grid-cols-3 gap-2 pt-1">
                  <label className="space-y-0.5">
                    <span className="text-[10.5px] text-slate-400">GPU 卸载层数 (-ngl，0=纯CPU，99=全GPU)</span>
                    <input
                      type="number"
                      min={0}
                      max={99}
                      value={hostCfg.customGpuLayers >= 0 ? hostCfg.customGpuLayers : 0}
                      onChange={(e) =>
                        void updateNanbeigeHostSettings({ customGpuLayers: Number(e.target.value) }).then(setEngineStatus)
                      }
                      className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs font-mono text-slate-100"
                    />
                  </label>
                  <label className="space-y-0.5">
                    <span className="text-[10.5px] text-slate-400">上下文窗口 (-c)</span>
                    <select
                      value={hostCfg.customCtxSize || 16384}
                      onChange={(e) =>
                        void updateNanbeigeHostSettings({ customCtxSize: Number(e.target.value) }).then(setEngineStatus)
                      }
                      className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs font-mono text-slate-100"
                    >
                      <option value={4096}>4096 (低内存省显存)</option>
                      <option value={8192}>8192 (标准建模)</option>
                      <option value={16384}>16384 (推荐长脚本)</option>
                      <option value={32768}>32768 (大显存深度思考)</option>
                    </select>
                  </label>
                  <label className="space-y-0.5">
                    <span className="text-[10.5px] text-slate-400">CPU 线程数 (-t)</span>
                    <input
                      type="number"
                      min={1}
                      max={64}
                      value={hostCfg.customThreads || 4}
                      onChange={(e) =>
                        void updateNanbeigeHostSettings({ customThreads: Number(e.target.value) }).then(setEngineStatus)
                      }
                      className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs font-mono text-slate-100"
                    />
                  </label>
                </div>
              )}
            </div>

            {/* Section 3: Dual-Engine Coding LLM Switch (Local Nanbeige 3B <-> Optional OpenAI-Compatible API) */}
            <div className="rounded-xl border border-slate-800 bg-slate-900/80 p-3 space-y-2">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-violet-400 shrink-0" />
                  <span className="font-semibold text-slate-100">双引擎代码生成后端（内置离线 3B ⇄ 可选云端/局域网大模型）</span>
                </div>
                <div className="inline-flex items-center gap-1.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => updateConfig({ llmBackend: 'local_nanbeige' })}
                    className={`px-2.5 py-0.5 rounded border transition ${
                      (config.llmBackend || 'local_nanbeige') === 'local_nanbeige'
                        ? 'border-emerald-400/50 bg-emerald-500/20 text-emerald-200 font-semibold'
                        : 'border-slate-700 bg-slate-950 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    内置离线 Nanbeige4.3-3B
                  </button>
                  <button
                    type="button"
                    onClick={() => updateConfig({ llmBackend: 'remote_openai' })}
                    className={`px-2.5 py-0.5 rounded border transition ${
                      config.llmBackend === 'remote_openai'
                        ? 'border-violet-400/50 bg-violet-500/20 text-violet-200 font-semibold'
                        : 'border-slate-700 bg-slate-950 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    外部 OpenAI 兼容编程大模型
                  </button>
                </div>
              </div>
              {config.llmBackend === 'remote_openai' && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
                  <input
                    value={config.remoteApiUrl || ''}
                    onChange={(e) => updateConfig({ remoteApiUrl: e.target.value })}
                    placeholder="API Base URL (如 https://api.deepseek.com/v1)"
                    className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs font-mono text-slate-100 focus:border-violet-400 focus:outline-none"
                  />
                  <input
                    type="password"
                    value={config.remoteApiKey || ''}
                    onChange={(e) => updateConfig({ remoteApiKey: e.target.value })}
                    placeholder="API Key (sk-... 本地 Ollama 可留空)"
                    className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs font-mono text-slate-100 focus:border-violet-400 focus:outline-none"
                  />
                  <input
                    value={config.remoteModelName || ''}
                    onChange={(e) => updateConfig({ remoteModelName: e.target.value })}
                    placeholder="模型名 (如 deepseek-chat / qwen2.5-coder:32b)"
                    className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs font-mono text-slate-100 focus:border-violet-400 focus:outline-none"
                  />
                </div>
              )}
            </div>

            {/* Section 4: Federated Domestic Encyclopedia & Multi-Source Search Engine + Anti-Blocking Protection */}
            <div className="rounded-xl border border-slate-800 bg-slate-900/80 p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2">
                  <Globe className="w-4 h-4 text-teal-400 shrink-0" />
                  <span className="font-semibold text-slate-100">
                    国内百科与多源联网搜索引擎（7天持久化缓存 · 礼貌限流与断路器防屏蔽保护）
                  </span>
                </div>
                <div className="flex items-center gap-2 text-[11px]">
                  <span className="px-2 py-0.5 rounded bg-teal-500/15 border border-teal-400/30 font-mono text-teal-200">
                    本地缓存命中库：{webSearchCfg?.cacheEntries ?? 0} 条
                  </span>
                  {webSearchCfg && webSearchCfg.cacheEntries > 0 && (
                    <button
                      type="button"
                      onClick={() => void updatePartWebSearchConfig({ clearCache: true }).then((r) => r && setWebSearchCfg(r))}
                      className="px-2 py-0.5 rounded border border-slate-700 bg-slate-800 hover:bg-slate-700 text-slate-300"
                    >
                      清空缓存
                    </button>
                  )}
                </div>
              </div>

              {webSearchCfg && (
                <div className="flex items-center gap-1.5 flex-wrap text-[11px]">
                  {[
                    { key: 'enableBaiduBaike', label: '百度百科', val: webSearchCfg.config.enableBaiduBaike },
                    { key: 'enableBingCn', label: '必应国内(RSS)', val: webSearchCfg.config.enableBingCn },
                    { key: 'enableZhWikipedia', label: '中文维基API', val: webSearchCfg.config.enableZhWikipedia },
                    { key: 'enableSoBaike', label: '360百科', val: webSearchCfg.config.enableSoBaike },
                  ].map((src) => (
                    <button
                      key={src.key}
                      type="button"
                      onClick={() =>
                        void updatePartWebSearchConfig({ [src.key]: !src.val }).then((r) => r && setWebSearchCfg(r))
                      }
                      className={`px-2 py-0.5 rounded border transition ${
                        src.val
                          ? 'border-teal-400/45 bg-teal-500/15 text-teal-200'
                          : 'border-slate-700 bg-slate-950 text-slate-500'
                      }`}
                    >
                      {src.val ? '✓ ' : ''}{src.label}
                    </button>
                  ))}
                  {webSearchCfg.providers.map((p) =>
                    p.state === 'cooldown' ? (
                      <span
                        key={p.id}
                        className="px-2 py-0.5 rounded bg-amber-500/15 border border-amber-400/35 text-amber-200 font-mono text-[10px]"
                      >
                        {p.name}: 冷却保护 {p.cooldownSeconds}s
                      </span>
                    ) : null
                  )}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  type="password"
                  value={bochaKeyInput}
                  onChange={(e) => setBochaKeyInput(e.target.value)}
                  onBlur={() => {
                    if (bochaKeyInput.trim()) {
                      void updatePartWebSearchConfig({ bochaApiKey: bochaKeyInput.trim() }).then((r) => {
                        if (r) setWebSearchCfg(r);
                        setBochaKeyInput('');
                      });
                    }
                  }}
                  placeholder={
                    webSearchCfg?.config.hasBochaApiKey
                      ? `已配置博查 AI 官方搜索 API (${webSearchCfg.config.bochaApiKeyMasked})`
                      : '可选：填入博查 AI 搜索 API Key (零封禁国内高准度检索)'
                  }
                  className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs font-mono text-slate-100 focus:border-teal-400 focus:outline-none"
                />
                <input
                  value={searxngUrlInput}
                  onChange={(e) => setSearxngUrlInput(e.target.value)}
                  onBlur={() =>
                    void updatePartWebSearchConfig({ searxngBaseUrl: searxngUrlInput.trim() }).then(
                      (r) => r && setWebSearchCfg(r)
                    )
                  }
                  placeholder="可选：自建 SearXNG 聚合元搜索地址 (如 http://127.0.0.1:8080)"
                  className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs font-mono text-slate-100 focus:border-teal-400 focus:outline-none"
                />
              </div>
            </div>
          </div>
        )}

        {/* Body */}
        <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-3">
          {/* Row 1: Generation Target Mode + Thinking Switch + Compiler & Topology Closed-Loop Switches */}
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="inline-flex items-center p-0.5 rounded-xl bg-slate-950 border border-slate-800">
              {[
                { id: 'scene' as const, label: '完整模型' },
                { id: 'part' as const, label: '参数零件' },
                { id: 'edit' as const, label: '修改脚本' },
              ].map((item) => (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={mode === item.id}
                  onClick={() => setMode(item.id)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-medium transition ${
                    mode === item.id
                      ? 'bg-emerald-500/20 text-emerald-200 border border-emerald-400/40'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1.5 flex-wrap">
              {/* Thinking / Non-Thinking Dual Mode Switch (Deep Thinking ON by default) */}
              <div
                className="inline-flex items-center p-0.5 rounded-xl bg-slate-950 border border-slate-800 text-[11px]"
                role="group"
                aria-label="思考模式切换"
              >
                <button
                  type="button"
                  data-testid="cad-ai-thinking-deep-btn"
                  aria-pressed={effectiveThinking}
                  onClick={() => updateConfig({ enableThinking: true, thinkingUserSet: true })}
                  title={`默认启用深度思考链（enable_thinking=true${
                    hw?.recommendedReasoningBudget ? ` · 思考预算 ${hw.recommendedReasoningBudget} tok` : ''
                  }），结合自动合成建模规格书与内置代码模板推演三维坐标与布尔特征`}
                  className={`px-2.5 py-1 rounded-lg inline-flex items-center gap-1 font-medium transition ${
                    effectiveThinking
                      ? 'bg-violet-500/25 text-violet-200 border border-violet-400/40'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Brain className="w-3.5 h-3.5" />
                  深度思考
                </button>
                <button
                  type="button"
                  data-testid="cad-ai-thinking-fast-btn"
                  aria-pressed={!effectiveThinking}
                  onClick={() => updateConfig({ enableThinking: false, thinkingUserSet: true })}
                  title="关闭深度思考链（enable_thinking=false），快速流式输出 OpenSCAD 代码"
                  className={`px-2 py-1 rounded-lg inline-flex items-center gap-1 font-medium transition ${
                    !effectiveThinking
                      ? 'bg-amber-500/25 text-amber-200 border border-amber-400/40'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Zap className="w-3.5 h-3.5" />
                  快速
                </button>
              </div>

              {/* Automatic OpenSCAD Compiler Feedback Repair Toggle */}
              <button
                type="button"
                aria-pressed={config.autoRepairWithCompiler}
                onClick={() => updateConfig({ autoRepairWithCompiler: !config.autoRepairWithCompiler })}
                title="生成后自动调用 OpenSCAD (Manifold) 编译实测；若出现语法/未定义符号/空网格报错，附带精确报错行源码上下文自动回传修复"
                className={`px-2.5 py-1 rounded-xl border text-[11px] font-medium inline-flex items-center gap-1 transition ${
                  config.autoRepairWithCompiler
                    ? 'border-sky-400/45 bg-sky-500/15 text-sky-200'
                    : 'border-slate-800 bg-slate-950 text-slate-400 hover:text-slate-200'
                }`}
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                自动修复 {config.autoRepairWithCompiler ? '开' : '关'}
              </button>

              {/* 3D Mesh Connected-Island Topology Check Toggle */}
              <button
                type="button"
                aria-pressed={config.enableTopologyAudit !== false}
                onClick={() => updateConfig({ enableTopologyAudit: config.enableTopologyAudit === false })}
                title="对编译后的三维 STL 网格执行连通分支（孤岛）拓扑审计：自动揪出悬空未粘合的凸台/加强筋并回传坐标纠偏"
                className={`px-2.5 py-1 rounded-xl border text-[11px] font-medium inline-flex items-center gap-1 transition ${
                  config.enableTopologyAudit !== false
                    ? 'border-teal-400/45 bg-teal-500/15 text-teal-200'
                    : 'border-slate-800 bg-slate-950 text-slate-400 hover:text-slate-200'
                }`}
              >
                <Layers className="w-3.5 h-3.5" />
                检查连接 {config.enableTopologyAudit !== false ? '开' : '关'}
              </button>

              {/* Pre-Generation Encyclopedia & Search Auto-Lookup Toggle */}
              <button
                type="button"
                aria-pressed={config.enableWebSearchBeforeGen !== false}
                onClick={() => updateConfig({ enableWebSearchBeforeGen: config.enableWebSearchBeforeGen === false })}
                title="遇到要生成的零件时，自动先通过国内百科与多源搜索引擎查找尺寸标准参数再生成代码"
                className={`px-2.5 py-1 rounded-xl border text-[11px] font-medium inline-flex items-center gap-1 transition ${
                  config.enableWebSearchBeforeGen !== false
                    ? 'border-indigo-400/45 bg-indigo-500/15 text-indigo-200'
                    : 'border-slate-800 bg-slate-950 text-slate-400 hover:text-slate-200'
                }`}
              >
                <Globe className="w-3.5 h-3.5" />
                百科搜参 {config.enableWebSearchBeforeGen !== false ? '开' : '关'}
              </button>
            </div>
          </div>

          <details className="ai-disclosure">
            <summary>工艺设置 · {SCAD_DESIGN_PROFILES[effectiveProfile].shortLabel}</summary>
          <div className="rounded-xl border border-slate-800 bg-slate-950/70 px-3 py-2 flex items-center justify-between gap-2 flex-wrap text-[11px]">
            <div className="inline-flex items-center gap-1.5 flex-wrap">
              <SlidersHorizontal className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <span className="text-slate-400 font-medium">专项工艺规范：</span>
              {(
                [
                  { id: 'auto', label: `智能匹配 (${SCAD_DESIGN_PROFILES[effectiveProfile].shortLabel})` },
                  { id: '3d_print', label: 'FDM 3D打印件' },
                  { id: 'mechanical', label: '精密机械传动' },
                  { id: 'enclosure', label: '电子机壳/支架' },
                  { id: 'assembly_art', label: '多件机构/造型' },
                ] as const
              ).map((prof) => {
                const selected = (config.designProfile || 'auto') === prof.id;
                return (
                  <button
                    key={prof.id}
                    type="button"
                    onClick={() => updateConfig({ designProfile: prof.id as ScadDesignProfile | 'auto' })}
                    className={`px-2 py-0.5 rounded-lg border transition ${
                      selected
                        ? 'border-emerald-400/50 bg-emerald-500/20 text-emerald-200 font-semibold'
                        : 'border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {prof.label}
                  </button>
                );
              })}
            </div>
            <span className="text-[10.5px] text-slate-400 truncate max-w-full">
              明确指定的尺寸优先
            </span>
          </div>

          </details>
          {mode === 'edit' && compileError && (
            <div className="rounded-xl border border-rose-500/40 bg-rose-950/40 px-3 py-2 text-[11px] text-rose-200 flex items-start gap-2">
              <Wrench className="w-3.5 h-3.5 text-rose-400 mt-0.5 shrink-0" />
              <div className="min-w-0">
                <div className="font-semibold">已附带最近一次 OpenSCAD 编译报错源码定位供精准修复：</div>
                <pre className="mt-1 whitespace-pre-wrap font-mono text-[10.5px] text-rose-100/90 max-h-20 overflow-auto">
                  {compileError}
                </pre>
              </div>
            </div>
          )}

          {/* Free Natural-Language Modeling Input + Built-in 5,799+ Code Template Vault + Auto Spec Preview */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-1.5 flex-wrap text-[11px]">
              <div className="inline-flex items-center gap-1.5 flex-wrap">
                <span className="inline-flex items-center gap-1 font-semibold text-emerald-300">
                  <Sparkles className="w-3.5 h-3.5" />
                  自由建模需求输入
                </span>
                <span className="text-[10.5px] text-slate-400">
                  自动分解需求 → 调取内置模板代码与互联网参数 → 合成建模规格书 → AI 深度思考建模
                </span>
              </div>

              <div className="inline-flex items-center gap-1.5 flex-wrap">
                <button
                  type="button"
                  data-testid="cad-ai-web-search-btn"
                  disabled={webSearchBusy || busy}
                  onClick={() => void handlePreviewSpecAndWebSearch(false)}
                  title="预先执行需求分解、匹配内置模板代码与互联网百科尺寸检索，预览自动合成的《建模规格书》（不覆盖原始输入）"
                  className="px-2.5 py-0.5 rounded-lg border border-sky-400/45 bg-sky-500/15 hover:bg-sky-500/25 text-sky-200 font-medium inline-flex items-center gap-1 transition"
                >
                  {webSearchBusy ? <Loader2 className="w-3 h-3 animate-spin" /> : <Search className="w-3 h-3" />}
                  {webSearchBusy ? '正在检索并合成规格书…' : '预检索并预览规格书'}
                </button>
                <button
                  type="button"
                  data-testid="cad-ai-vault-btn"
                  aria-pressed={showVaultDrawer}
                  onClick={() => setShowVaultDrawer((v) => !v)}
                  title={`打开内置 ${vaultStats.totalParts} 种带完整 OpenSCAD 可执行代码的跨领域零件模板库`}
                  className={`px-2.5 py-0.5 rounded-lg border font-medium inline-flex items-center gap-1 transition ${
                    showVaultDrawer
                      ? 'border-violet-400/55 bg-violet-500/25 text-violet-200 font-semibold'
                      : 'border-violet-400/35 bg-violet-500/15 hover:bg-violet-500/25 text-violet-200'
                  }`}
                >
                  <Database className="w-3 h-3" />
                  内置代码模板库 ({vaultStats.totalParts})
                </button>
              </div>
            </div>

            {/* Collapsible 5,799+ Built-in Cross-Domain OpenSCAD Code Template & Ecosystem Knowledge Vault */}
            {showVaultDrawer && (
              <div
                data-testid="cad-ai-vault-drawer"
                className="rounded-xl border border-violet-500/35 bg-slate-950/95 p-3 space-y-2.5 text-xs"
              >
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="inline-flex items-center gap-1 flex-wrap text-[11px]">
                    {(
                      [
                        { id: 'all', label: `全部 (${vaultStats.totalParts})` },
                        { id: 'common', label: `通用件 (${vaultStats.byDomain.common})` },
                        { id: 'daily', label: `生活件 (${vaultStats.byDomain.daily})` },
                        { id: 'industrial', label: `工业件 (${vaultStats.byDomain.industrial})` },
                        { id: 'agriculture', label: `农业件 (${vaultStats.byDomain.agriculture})` },
                        { id: 'research', label: `科研件 (${vaultStats.byDomain.research})` },
                        { id: 'libs', label: `OpenSCAD生态库 (${vaultStats.ecosystemLibraryCount})` },
                      ] as const
                    ).map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setVaultDomain(tab.id)}
                        className={`px-2 py-0.5 rounded-md border transition ${
                          vaultDomain === tab.id
                            ? 'border-violet-400/50 bg-violet-500/25 text-violet-200 font-semibold'
                            : 'border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>
                  {vaultDomain !== 'libs' && (
                    <input
                      data-testid="cad-ai-vault-search-input"
                      value={vaultQuery}
                      onChange={(e) => setVaultQuery(e.target.value)}
                      placeholder={`毫秒级检索 ${vaultStats.totalParts} 套含代码零件模板（如：42BYG电机 / 608ZZ轴承 / DN25法兰 / 玉米排种盘 / 比色皿）…`}
                      className="w-full sm:w-80 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs text-slate-100 placeholder:text-slate-500 focus:border-violet-400 focus:outline-none"
                    />
                  )}
                </div>

                {vaultDomain === 'libs' ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-56 overflow-y-auto pr-1">
                    {OPENSCAD_ECOSYSTEM_LIBRARIES.map((lib) => (
                      <div
                        key={lib.id}
                        className="rounded-lg border border-slate-800 bg-slate-900/80 p-2.5 space-y-1 text-[11px]"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-violet-200 truncate">{lib.name}</span>
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10px] shrink-0 ${
                              lib.bundledInWorkspace
                                ? 'bg-emerald-500/15 text-emerald-300'
                                : 'bg-sky-500/15 text-sky-300'
                            }`}
                          >
                            {lib.bundledInWorkspace ? '工作台已内置' : '标准规范已内置'}
                          </span>
                        </div>
                        <div className="text-slate-300 leading-snug">{lib.summary}</div>
                        <div className="text-[10.5px] text-slate-400 leading-snug">{lib.mechanicalKnowledge}</div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-60 overflow-y-auto pr-1">
                    {vaultHits.map(({ entry }) => (
                      <div
                        key={entry.id}
                        className="rounded-lg border border-slate-800 bg-slate-900/80 p-2.5 flex flex-col justify-between gap-1.5 text-[11px]"
                      >
                        <div className="space-y-0.5">
                          <div className="flex items-center justify-between gap-1.5">
                            <span className="font-semibold text-slate-100 truncate" title={entry.name}>
                              {entry.name}
                            </span>
                            <div className="inline-flex items-center gap-1 shrink-0">
                              <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-400/25 text-[10px] font-mono text-emerald-300">
                                含代码
                              </span>
                              <span className="px-1.5 py-0.5 rounded bg-slate-800 text-[10px] text-violet-300">
                                {SCAD_PART_DOMAINS[entry.domain].shortLabel}
                              </span>
                            </div>
                          </div>
                          <div className="text-[10.5px] font-mono text-emerald-300/90 truncate">{entry.dimsSummary}</div>
                          <div className="text-[10.5px] text-slate-400 line-clamp-2">{entry.mechanicalKnowledge}</div>
                        </div>
                        <div className="flex items-center justify-end gap-1.5 pt-1">
                          <button
                            type="button"
                            onClick={() => {
                              setPrompt(`生成 ${entry.name}，`);
                              setErrorMsg('');
                              setShowVaultDrawer(false);
                            }}
                            className="px-2 py-0.5 rounded border border-emerald-400/40 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-200 text-[10.5px]"
                          >
                            选为AI定制基材
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDirectEmitVaultTemplate(entry, false)}
                            className="px-2 py-0.5 rounded border border-sky-400/40 bg-sky-500/15 hover:bg-sky-500/25 text-sky-200 text-[10.5px] font-semibold"
                          >
                            ⚡ 高速直出模板代码
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            <div className="relative">
              <textarea
                rows={4}
                aria-label="OpenSCAD 建模需求描述"
                data-testid="cad-ai-prompt-input"
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                    e.preventDefault();
                    void handleGenerate();
                  }
                }}
                placeholder={
                  mode === 'part'
                    ? '自由输入你要生成的参数化零件（无需任何模板），如：生成 608ZZ 深沟球轴承 / 模数1.5 24齿直齿轮配5mm D型轴孔…'
                    : mode === 'edit'
                      ? '自由输入修改要求，如：把底板加厚到 5mm，四角改为 M4 沉头安装孔，边缘加 3mm 圆角…'
                      : '自由输入任意建模需求（无需固定格式），如：生成 42BYG 步进电机 / 608ZZ 深沟球轴承及轴承座 / DN25 平焊法兰 / 10mm 石英比色皿…'
                }
                className="w-full rounded-xl border border-slate-700 focus:border-emerald-400 bg-slate-950 px-3 py-2 text-xs leading-relaxed text-slate-100 placeholder:text-slate-500 focus:outline-none resize-y"
              />
            </div>

            {/* Live Sub-2ms Matched Built-in Code Templates Bar (Fast Call + AI Material Indicator) */}
            {liveVaultPreviewHits.length > 0 && (
              <div className="rounded-lg border border-violet-500/30 bg-violet-950/20 px-2.5 py-1.5 flex items-center justify-between gap-2 flex-wrap text-[11px]">
                <div className="inline-flex items-center gap-1.5 flex-wrap min-w-0">
                  <span className="text-violet-300 font-semibold shrink-0">⚡ 匹配内置代码模板（生成时将自动作为 AI 基材调入）：</span>
                  {liveVaultPreviewHits.slice(0, 2).map(({ entry }) => (
                    <span
                      key={entry.id}
                      title={entry.dimsSummary}
                      className="px-1.5 py-0.5 rounded bg-violet-500/15 border border-violet-400/30 text-violet-200 truncate max-w-[260px]"
                    >
                      {entry.name}
                    </span>
                  ))}
                </div>
                <button
                  type="button"
                  data-testid="cad-ai-fast-call-template-btn"
                  disabled={busy}
                  onClick={() => handleDirectEmitVaultTemplate(liveVaultPreviewHits[0].entry, true)}
                  title="无需等待大模型推理，0.1毫秒直接高速调用此内置模板的完整参数化 OpenSCAD 代码（自动代入你在输入中指定的尺寸）"
                  className="px-2 py-0.5 rounded border border-sky-400/45 bg-sky-500/15 hover:bg-sky-500/25 text-sky-200 text-[10.5px] font-semibold shrink-0 transition"
                >
                  ⚡ 毫秒级高速调用模板代码
                </button>
              </div>
            )}

            {((!specReport.valid && prompt.trim().length > 0) || specReport.warnings.length > 0) && (
              <div className="rounded-lg border border-amber-500/35 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-200">
                {[...specReport.blockingErrors, ...specReport.warnings][0]}
              </div>
            )}

            {/* Auto-Synthesized Modeling Specification & Invoked Template Code Material Preview */}
            {synthesizedSpec && (
              <details
                data-testid="cad-ai-synthesized-spec-card"
                className="rounded-xl border border-emerald-500/30 bg-emerald-950/15 px-3 py-2 text-[11px]"
                open={busy && !streamPreview}
              >
                <summary className="cursor-pointer font-medium text-emerald-200 flex items-center justify-between gap-2 flex-wrap">
                  <span className="inline-flex items-center gap-1.5">
                    <FileText className="w-3.5 h-3.5 text-emerald-400" />
                    自动合成《建模规格书》：{synthesizedSpec.title}
                    {matchedTemplateMaterials.length > 0
                      ? `（已高速调入 ${matchedTemplateMaterials.length} 份内置模板代码材料）`
                      : ''}
                  </span>
                  <span className="text-[10px] font-mono text-emerald-300/80">
                    已提交 AI 深度思考
                  </span>
                </summary>
                <div className="mt-2 space-y-2">
                  <pre className="p-2.5 rounded-lg bg-slate-950/90 border border-slate-800 font-mono text-[10.5px] leading-relaxed text-slate-200 whitespace-pre-wrap max-h-44 overflow-y-auto">
                    {synthesizedSpec.specMarkdown}
                  </pre>
                  {matchedTemplateMaterials.length > 0 && (
                    <div className="flex items-center justify-between gap-2 flex-wrap pt-0.5">
                      <span className="text-[10.5px] text-violet-300">
                        协同内置模板代码：{matchedTemplateMaterials.map((m) => m.entry.name).join(' + ')}
                      </span>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleDirectEmitVaultTemplate(matchedTemplateMaterials[0].entry, true)}
                        className="px-2 py-0.5 rounded border border-sky-400/40 bg-sky-500/15 hover:bg-sky-500/25 text-sky-200 text-[10.5px]"
                      >
                        直接采用母版代码
                      </button>
                    </div>
                  )}
                </div>
              </details>
            )}

            {/* Retrieved Domestic Encyclopedia & Web Search Parameter Summary Card */}
            {webSearchResult && (webSearchResult.snippets.length > 0 || webSearchResult.extractedParams.length > 0) && (
              <details className="rounded-xl border border-sky-500/30 bg-sky-950/20 px-3 py-2 text-[11px]">
                <summary className="cursor-pointer font-medium text-sky-200 flex items-center justify-between gap-2 flex-wrap">
                  <span className="inline-flex items-center gap-1.5">
                    <BookOpen className="w-3.5 h-3.5 text-sky-400" />
                    互联网检索到「{webSearchResult.query}」结构与参数参考（
                    {webSearchResult.fromCache ? '缓存命中' : `${webSearchResult.elapsedMs}ms 实时检索`} ·{' '}
                    {webSearchResult.snippets.length} 条来源）
                  </span>
                </summary>
                <div className="mt-2 space-y-1.5">
                  {(webSearchResult.extractedParams.length > 0 || webSearchResult.standards.length > 0) && (
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {webSearchResult.standards.map((std) => (
                        <span
                          key={std}
                          className="px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-400/30 font-mono text-[10px] text-emerald-200"
                        >
                          标准 {std}
                        </span>
                      ))}
                      {webSearchResult.extractedParams.map((ep) => (
                        <span
                          key={ep.key}
                          className="px-1.5 py-0.5 rounded bg-sky-500/15 border border-sky-400/30 font-mono text-[10px] text-sky-200"
                        >
                          {ep.label}: {ep.valueText} ({ep.source})
                        </span>
                      ))}
                    </div>
                  )}
                  {webSearchResult.snippets.slice(0, 2).map((sn, idx) => (
                    <div key={`${sn.sourceId}-${idx}`} className="text-[10.5px] text-slate-300 leading-relaxed">
                      <span className="text-sky-300 font-semibold">[{sn.sourceName} · {sn.title}]</span>{' '}
                      {sn.summary}
                      {sn.url && (
                        <a
                          href={sn.url}
                          target="_blank"
                          rel="noreferrer"
                          className="ml-1 inline-flex items-center text-sky-400 hover:underline"
                        >
                          <ExternalLink className="w-2.5 h-2.5" />
                        </a>
                      )}
                    </div>
                  ))}
                </div>
              </details>
            )}

            {/* Live Matched Hardware Dimension Knowledge Badges */}
            {matchedSpecs.length > 0 && (
              <div className="flex items-center gap-1.5 flex-wrap text-[10.5px]">
                <span className="text-sky-300 font-medium">尺寸参考</span>
                {matchedSpecs.map((spec) => (
                  <span
                    key={spec.id}
                    title={spec.specText}
                    className="px-2 py-0.5 rounded-md bg-sky-500/15 border border-sky-400/30 text-sky-200"
                  >
                    {spec.title}
                  </span>
                ))}
              </div>
            )}

            {/* Categorized OpenSCAD Prompt Library + Prompt Enhancer + Generate Button */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="inline-flex items-center gap-1 flex-wrap">
                  {SCAD_AI_PROMPT_CATEGORIES.map((cat) => (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setActiveCategoryId(cat.id)}
                      className={`px-2 py-0.5 rounded-md text-[11px] font-medium transition ${
                        activeCategory.id === cat.id
                          ? 'bg-slate-800 text-emerald-300 border border-slate-700'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {cat.label}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-1.5 ml-auto">
                  <button
                    type="button"
                    disabled={!prompt.trim() || busy}
                    onClick={handleEnhancePrompt}
                    title="自动为简短描述补全标准硬件安装孔距、最小壁厚、倒角与 3D 打印装配公差规范"
                    className="px-2.5 py-1 rounded-xl border border-amber-400/35 bg-amber-500/10 hover:bg-amber-500/20 disabled:opacity-40 text-[11px] font-medium text-amber-200 inline-flex items-center gap-1 transition"
                  >
                    <Wand2 className="w-3 h-3" /> 补全公差
                  </button>

                  {busy ? (
                    <button
                      type="button"
                      onClick={() => abortRef.current?.abort()}
                      className="px-3 py-1.5 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/40 text-xs font-semibold text-rose-200 inline-flex items-center gap-1.5 transition"
                    >
                      <Square className="w-3 h-3" /> 停止推理
                    </button>
                  ) : (
                    <button
                      type="button"
                      data-testid="cad-ai-submit-btn"
                      disabled={!prompt.trim()}
                      onClick={() => void handleGenerate()}
                      className="px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-xs font-semibold text-white inline-flex items-center gap-1.5 shadow-sm transition"
                    >
                      <Sparkles className="w-3.5 h-3.5" /> 生成 OpenSCAD 代码
                    </button>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-1.5 flex-wrap">
                {activeCategory?.items.map((chip) => (
                  <button
                    key={chip.label}
                    type="button"
                    onClick={() => {
                      setMode(chip.mode);
                      setPrompt(chip.prompt);
                    }}
                    className="px-2.5 py-0.5 rounded-full border border-slate-700/90 bg-slate-950 hover:border-emerald-400/60 hover:text-emerald-200 text-[11px] text-slate-300 transition"
                  >
                    {chip.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {errorMsg && (
            <div role="alert" className="rounded-xl border border-rose-500/40 bg-rose-950/50 px-3 py-2 text-xs text-rose-200">
              {errorMsg}
            </div>
          )}

          <details className="ai-disclosure">
            <summary>性能监测 · {engineStatus?.turbo?.gpuLayers ? 'GPU' : 'CPU'} · {engineStatus?.turbo?.decodeThreads ?? '–'} 线程
              {busy && liveSpeed ? ` · ${liveSpeed.avgTokPerSec.toFixed(1)} token/s` : ''}
            </summary>
          {(() => {
            const srvInf = telemetry?.inference;
            const activeTokSec =
              (srvInf && srvInf.instantTokPerSec > 0 ? srvInf.instantTokPerSec : liveSpeed?.instantTokPerSec) || 0;
            const avgTokSec =
              (srvInf && srvInf.avgTokPerSec > 0 ? srvInf.avgTokPerSec : liveSpeed?.avgTokPerSec) || 0;
            const peakTokSec = Math.max(srvInf?.peakTokPerSec || 0, liveSpeed?.peakTokPerSec || 0);
            const charsSec =
              (liveSpeed && liveSpeed.charsPerSec > 0 ? liveSpeed.charsPerSec : srvInf?.charsPerSec) || 0;
            const genTokens = Math.max(liveSpeed?.generatedTokens || 0, srvInf?.generatedTokens || 0);
            const ttftMs = (liveSpeed && liveSpeed.ttftMs > 0 ? liveSpeed.ttftMs : srvInf?.ttftMs) || 0;
            const elapsedMs = (liveSpeed && liveSpeed.elapsedMs > 0 ? liveSpeed.elapsedMs : srvInf?.elapsedMs) || 0;
            const acceptPct = Math.max(liveSpeed?.draftAcceptPercent || 0, srvInf?.draftAcceptPercent || 0);

            const sysCpu = telemetry?.systemCpuPercent ?? 0;
            const aiCpu = telemetry?.aiCpuPercent ?? 0;
            const aiRamMB = telemetry?.aiRamMB ?? 0;
            const ramUsedGB = ((telemetry?.ramUsedMB ?? 0) / 1024).toFixed(1);
            const ramTotalGB = (((telemetry?.ramTotalMB || hw?.totalRamMB) ?? 0) / 1024).toFixed(1);
            const ramPct = telemetry?.ramPercent ?? 0;

            const hasGpuTelem = Boolean(telemetry?.gpuTelemetryAvailable);
            const gpuUtil = telemetry?.gpuUtilPercent ?? 0;
            const vramUsedGB = ((telemetry?.gpuVramUsedMB ?? 0) / 1024).toFixed(2);
            const vramTotalGB = (((telemetry?.gpuVramTotalMB || hw?.gpuVramMB) ?? 0) / 1024).toFixed(1);
            const vramPct =
              telemetry && telemetry.gpuVramTotalMB > 0
                ? Math.min(100, Math.round((telemetry.gpuVramUsedMB * 100) / telemetry.gpuVramTotalMB))
                : 0;

            const turboInfo = telemetry?.turbo || engineStatus?.turbo;
            const speedBarPct = Math.min(100, Math.round(((busy ? activeTokSec : avgTokSec) / 100) * 100));

            return (
              <div
                data-testid="cad-ai-telemetry-bar"
                className="rounded-xl border border-slate-800 bg-slate-950/90 px-3 py-2 space-y-2"
              >
                <div className="flex items-center justify-between gap-2 flex-wrap text-[11px]">
                  <div className="inline-flex items-center gap-1.5 min-w-0 flex-wrap">
                    <Activity className={`w-3.5 h-3.5 shrink-0 ${busy ? 'text-emerald-400 animate-pulse' : 'text-emerald-400'}`} />
                    <span className="font-semibold text-slate-200">极速推理引擎与实时资源监控</span>
                    {turboInfo?.tierBadge && (
                      <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-400/30 text-[10px] font-medium text-emerald-300">
                        ⚡ {turboInfo.tierBadge}
                      </span>
                    )}
                    {engineStatus?.draftModelReady && (
                      <span className="px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-400/30 text-[10px] font-mono text-amber-200">
                        DFlash2 权重就绪
                      </span>
                    )}
                  </div>
                  <div className="inline-flex items-center gap-2 text-[10.5px] font-mono text-slate-400">
                    {ttftMs > 0 && <span>首字 {(ttftMs / 1000).toFixed(2)}s</span>}
                    {elapsedMs > 0 && <span>耗时 {(elapsedMs / 1000).toFixed(1)}s</span>}
                    {acceptPct > 0 && <span className="text-amber-300">投机命中 {acceptPct.toFixed(0)}%</span>}
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
                  <div className="rounded-lg border border-slate-800/90 bg-slate-900/70 px-2.5 py-1.5 space-y-1">
                    <div className="flex items-center justify-between text-[10.5px] text-slate-400">
                      <span>生成速度</span>
                      <span className="font-mono text-emerald-300 font-semibold">
                        {(busy ? activeTokSec || avgTokSec : avgTokSec).toFixed(1)} tok/s
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
                      <div
                        className="h-full bg-gradient-to-r from-emerald-500 to-teal-300 transition-all duration-300"
                        style={{ width: `${Math.max(busy && genTokens > 0 ? 6 : 0, speedBarPct)}%` }}
                      />
                    </div>
                    <div className="flex items-center justify-between font-mono text-[10px] text-slate-400">
                      <span>{charsSec > 0 ? `${charsSec.toFixed(0)} 字/s` : busy ? '预热/计算中' : '待命'}</span>
                      <span>{peakTokSec > 0 ? `峰值 ${peakTokSec.toFixed(1)}` : `${genTokens} tok`}</span>
                    </div>
                  </div>

                  <div className="rounded-lg border border-slate-800/90 bg-slate-900/70 px-2.5 py-1.5 space-y-1">
                    <div className="flex items-center justify-between text-[10.5px] text-slate-400">
                      <span>CPU 使用率</span>
                      <span className="font-mono text-sky-300 font-semibold">{sysCpu.toFixed(1)}%</span>
                    </div>
                    <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
                      <div
                        className="h-full bg-gradient-to-r from-sky-500 to-cyan-300 transition-all duration-300"
                        style={{ width: `${Math.min(100, Math.max(2, Math.round(sysCpu)))}%` }}
                      />
                    </div>
                    <div className="flex items-center justify-between font-mono text-[10px] text-slate-400">
                      <span>AI引擎 {aiCpu.toFixed(1)}%</span>
                      <span>{hw?.logicalCores ? `${hw.logicalCores} 线程` : ''}</span>
                    </div>
                  </div>

                  <div className="rounded-lg border border-slate-800/90 bg-slate-900/70 px-2.5 py-1.5 space-y-1">
                    <div className="flex items-center justify-between text-[10.5px] text-slate-400">
                      <span>内存占用</span>
                      <span className="font-mono text-violet-300 font-semibold">
                        {ramUsedGB} / {ramTotalGB} GB
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
                      <div
                        className="h-full bg-gradient-to-r from-violet-500 to-fuchsia-400 transition-all duration-300"
                        style={{ width: `${Math.min(100, Math.max(2, ramPct))}%` }}
                      />
                    </div>
                    <div className="flex items-center justify-between font-mono text-[10px] text-slate-400">
                      <span>AI进程 {aiRamMB > 0 ? `${(aiRamMB / 1024).toFixed(2)} GB` : '未驻留'}</span>
                      <span>{ramPct}%</span>
                    </div>
                  </div>

                  <div className="rounded-lg border border-slate-800/90 bg-slate-900/70 px-2.5 py-1.5 space-y-1">
                    <div className="flex items-center justify-between text-[10.5px] text-slate-400">
                      <span>GPU / 显存</span>
                      <span className="font-mono text-amber-300 font-semibold">
                        {hasGpuTelem
                          ? `${gpuUtil}%`
                          : hw && hw.gpuVramMB > 0
                            ? `${(hw.gpuVramMB / 1024).toFixed(1)} GB`
                            : '纯 CPU'}
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
                      <div
                        className="h-full bg-gradient-to-r from-amber-500 to-yellow-300 transition-all duration-300"
                        style={{
                          width: `${
                            hasGpuTelem
                              ? Math.min(100, Math.max(vramPct, gpuUtil))
                              : hw && hw.gpuVramMB > 0 && serverRunning
                                ? 35
                                : 0
                          }%`,
                        }}
                      />
                    </div>
                    <div className="flex items-center justify-between font-mono text-[10px] text-slate-400">
                      {hasGpuTelem ? (
                        <>
                          <span>
                            显存 {vramUsedGB}/{vramTotalGB}G
                          </span>
                          <span>{telemetry?.gpuTempC ? `${telemetry.gpuTempC}°C` : ''}</span>
                        </>
                      ) : (
                        <>
                          <span className="truncate">{hw && hw.gpuVramMB > 0 ? 'Vulkan 加速' : '共享内存 0 显存'}</span>
                          <span>{turboInfo?.specMode === 'dflash2' ? 'DFlash2' : turboInfo?.specMode === 'ngram' ? 'N-Gram' : ''}</span>
                        </>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            );
          })()}

          </details>
          {thinkingText && (
            <div className="rounded-xl border border-violet-500/30 bg-violet-950/20 overflow-hidden">
              <button
                type="button"
                onClick={() => setShowThinking((v) => !v)}
                className="w-full px-3 py-1.5 flex items-center justify-between text-[11px] text-violet-200 hover:bg-violet-500/10 transition"
              >
                <span className="inline-flex items-center gap-1.5 font-medium">
                  <Brain className="w-3.5 h-3.5 text-violet-400" />
                  三维结构推理轨迹（{thinkingText.length} 字）
                  {busy && !streamPreview ? ' · 正在推理…' : ''}
                </span>
                {showThinking ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
              </button>
              {(showThinking || (busy && !streamPreview)) && (
                <pre
                  ref={thinkingPreRef}
                  className="px-3 py-2 border-t border-violet-500/20 font-mono text-[11px] leading-relaxed text-violet-200/80 whitespace-pre-wrap max-h-40 overflow-y-auto"
                >
                  {thinkingText}
                </pre>
              )}
            </div>
          )}

          {/* Streaming / Generated Code Preview + 3D Geometry Quality Report */}
          {(busy || generatedCode || streamPreview) && (
            <div className="rounded-xl border border-slate-800 bg-slate-950 overflow-hidden">
              <div className="px-3 py-2 border-b border-slate-800 flex items-center justify-between gap-2 text-[11px] flex-wrap">
                <span className="inline-flex items-center gap-1.5 font-semibold text-slate-200">
                  {busy ? (
                    <Loader2 className="w-3.5 h-3.5 text-emerald-400 animate-spin" />
                  ) : (
                    <Code2 className="w-3.5 h-3.5 text-emerald-400" />
                  )}
                  {busy
                    ? stageText || '正在生成 OpenSCAD 参数化代码…'
                    : `生成结果${engineLabel ? ` · ${engineLabel}` : ''}`}
                </span>
                <div className="flex items-center gap-1.5 flex-wrap">
                  {!busy && compilerVerified && (
                    <span className="px-1.5 py-0.5 rounded bg-sky-500/15 border border-sky-400/30 text-[10px] font-medium text-sky-300 inline-flex items-center gap-1">
                      <ShieldCheck className="w-3 h-3" />
                      {geometryAudit?.dimensionMismatch ? '编译成功，尺寸不符' : repairRoundsUsed > 0
                        ? `经 ${repairRoundsUsed} 轮闭环精修 · Manifold 编译通过`
                        : 'OpenSCAD 编译通过'}
                    </span>
                  )}
                  {validation && !busy && (
                    <span
                      className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${
                        validation.ok ? 'bg-emerald-500/15 text-emerald-300' : 'bg-rose-500/20 text-rose-300'
                      }`}
                    >
                      {validation.ok ? (modified ? '已编辑，待重新编译' : '括号检查通过') : validation.errors[0]}
                    </span>
                  )}
                  {generatedCode && (
                    <>
                      <button
                        type="button"
                        onClick={handleUpgradeCustomizer}
                        title="自动把脚本顶部的尺寸常量升级为带滑块区间的 OpenSCAD Customizer 参数"
                        className="px-2 py-0.5 rounded-lg bg-violet-500/20 hover:bg-violet-500/30 border border-violet-400/35 text-violet-200 inline-flex items-center gap-1 transition"
                      >
                        <SlidersHorizontal className="w-3 h-3" /> 参数滑块化
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleCopy()}
                        className="px-2 py-0.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 inline-flex items-center gap-1 transition"
                      >
                        {copied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                        {copied ? '已复制' : '复制'}
                      </button>
                    </>
                  )}
                </div>
              </div>

              {/* 3D STL Mesh Geometry & Connected-Island Topology Telemetry Bar */}
              {!busy && geometryAudit?.telemetry && (
                <div className="px-3 py-1.5 border-b border-slate-800/80 bg-slate-900/80 flex items-center gap-2 flex-wrap text-[10.5px] font-mono">
                  <span className="inline-flex items-center gap-1 text-emerald-300">
                    <Box className="w-3 h-3" />
                    包络 {geometryAudit.telemetry.sizeMm.x} × {geometryAudit.telemetry.sizeMm.y} ×{' '}
                    {geometryAudit.telemetry.sizeMm.z} mm
                  </span>
                  <span className="text-slate-600">|</span>
                  <span className="text-slate-300">
                    {geometryAudit.telemetry.triangles} 三角面 · {geometryAudit.telemetry.volumeCm3} cm³ (约{' '}
                    {geometryAudit.telemetry.plaInfill25Grams}g PLA)
                  </span>
                  <span className="text-slate-600">|</span>
                  <span
                    className={
                      geometryAudit.telemetry.isWatertight ? 'text-teal-300' : 'text-amber-300'
                    }
                  >
                    {geometryAudit.telemetry.isWatertight ? '2-Manifold 水密实体' : '含开放边界'}
                  </span>
                  <span className="text-slate-600">|</span>
                  <span
                    className={
                      !geometryAudit.hasFloatingIslands ? 'text-sky-300' : 'text-amber-300'
                    }
                  >
                    {geometryAudit.islandCount === 1
                      ? '单一连通实体 (0 悬空孤岛)'
                      : `${geometryAudit.islandCount} 个几何分块`}
                  </span>
                  {(geometryAudit.customizerParamCount > 0 || geometryAudit.moduleParamCount > 0) && (
                    <>
                      <span className="text-slate-600">|</span>
                      <span className="text-violet-300">
                        可调参数滑块：{Math.max(geometryAudit.customizerParamCount, geometryAudit.moduleParamCount)} 项
                      </span>
                    </>
                  )}
                  {typeof geometryAudit.bedContactAreaMm2 === 'number' && (
                    <>
                      <span className="text-slate-600">|</span>
                      <span className="text-emerald-200/90">
                        贴床底面：{geometryAudit.bedContactAreaMm2} mm²
                      </span>
                    </>
                  )}
                </div>
              )}

              {!busy && (matchedVaultParts.length > 0 || matchedLibraryNames.length > 0) && (
                <div className="px-3 py-1.5 border-b border-slate-800/80 bg-violet-950/20 flex items-center gap-1.5 flex-wrap text-[10.5px]">
                  <span className="text-violet-300 font-semibold">已抽取机械知识源：</span>
                  {matchedVaultParts.map((vp) => (
                    <span
                      key={vp.id}
                      title={vp.mechanicalKnowledge}
                      className="px-1.5 py-0.5 rounded bg-violet-500/15 border border-violet-400/30 text-violet-200"
                    >
                      {vp.name}
                    </span>
                  ))}
                  {matchedLibraryNames.map((ln) => (
                    <span
                      key={ln}
                      className="px-1.5 py-0.5 rounded bg-teal-500/15 border border-teal-400/30 text-teal-200"
                    >
                      {ln.split('(')[0].trim()}
                    </span>
                  ))}
                </div>
              )}

              {summary && !busy && (
                <div className="px-3 py-1.5 border-b border-slate-800/80 text-[11px] text-slate-300 bg-slate-900/40">
                  {summary}
                </div>
              )}

              {generatedCode ? (
                <textarea
                  aria-label="生成的 OpenSCAD 代码"
                  value={generatedCode}
                  onChange={(e) => {
                    setGeneratedCode(e.target.value);
                    setCompilerVerified(false);
                    setModified(true);
                    setGeometryAudit(null);
                    setSummary('');
                    setErrorMsg('');
                  }}
                  spellCheck={false}
                  rows={12}
                  className="w-full bg-slate-950 p-3 font-mono text-xs leading-relaxed text-emerald-200 focus:outline-none resize-y"
                />
              ) : (
                <pre
                  ref={streamPreRef}
                  className="p-3 font-mono text-xs leading-relaxed text-slate-300 whitespace-pre-wrap max-h-60 overflow-auto"
                >
                  {streamPreview || (thinkingText ? '三维结构推演中，即将流式输出 OpenSCAD 代码块…' : '正在等待本地模型输出…')}
                </pre>
              )}

              {validation?.warnings.length || geometryAudit?.issues.length ? (
                <div className="px-3 py-1.5 border-t border-slate-800 bg-amber-500/5 text-[11px] text-amber-300">
                  提示：{([...(geometryAudit?.issues || []), ...(validation?.warnings || [])]).join(' ')}
                </div>
              ) : null}

              {/* Inline Iterative Refinement Bar */}
              {generatedCode && !busy && (
                <div className="px-3 py-2 border-t border-slate-800 bg-slate-900/75 flex items-center gap-2">
                  <input
                    value={refinePrompt}
                    onChange={(e) => setRefinePrompt(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        void handleIterativeRefine();
                      }
                    }}
                    placeholder="在此代码基础上继续追问精修（如：底板加厚到 5mm、四角改 M4 沉头孔、边缘加 3mm 圆角）…"
                    className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-emerald-400 focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={!refinePrompt.trim()}
                    onClick={() => void handleIterativeRefine()}
                    className="px-3 py-1.5 rounded-lg bg-violet-500/25 hover:bg-violet-500/35 border border-violet-400/40 disabled:opacity-40 text-xs font-semibold text-violet-200 inline-flex items-center gap-1.5 shrink-0 transition"
                  >
                    <Send className="w-3 h-3" /> 继续精修
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-4 py-2.5 border-t border-slate-800 bg-slate-900/90 flex items-center justify-between gap-2 shrink-0 flex-wrap">
          <span className="text-[11px] text-slate-400">
            Ctrl + Enter 生成 · 请核对实际尺寸与孔位
          </span>
          <div className="flex items-center gap-2 ml-auto">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 transition"
            >
              取消
            </button>
            <button
              type="button"
              data-testid="cad-ai-open-part-btn"
              disabled={!validation?.ok || busy}
              onClick={() => {
                onOpenAsPart(generatedCode);
                onClose();
              }}
              className="px-3 py-1.5 rounded-xl bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/40 disabled:opacity-40 text-xs font-semibold text-sky-200 inline-flex items-center gap-1.5 transition"
            >
              <Code2 className="w-3.5 h-3.5" /> 作为参数零件预览
            </button>
            <button
              type="button"
              data-testid="cad-ai-apply-render-btn"
              disabled={!validation?.ok || busy}
              onClick={() => {
                const mod = resultMode === 'part' && /(?:^|\n)\s*module\s+([A-Za-z_]\w*)\s*\(/.exec(generatedCode);
                onApplyMasterScript(mod ? `${generatedCode.trim()}\n${mod[1]}();\n` : generatedCode);
                onClose();
              }}
              className="px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-xs font-semibold text-white inline-flex items-center gap-1.5 shadow-sm transition"
            >
              <Play className="w-3.5 h-3.5" /> {compilerVerified && !geometryAudit?.dimensionMismatch ? '应用并渲染' : '应用草稿并编译'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
