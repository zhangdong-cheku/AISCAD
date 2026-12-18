import scadInstructions from './scadInstructions.txt?raw';
import { renderWithNativeEngine } from './desktopHost';
import { renderScadToStl, type ScadFile } from './openscadEngine';
import {
  SCAD_AI_PROMPT_CATEGORIES,
  SCAD_DESIGN_PROFILES,
  enhanceScadPrompt,
  inferBestDesignProfile,
  retrieveHardwareSpecsForPrompt,
  retrieveScadExemplarsForPrompt,
  type ScadDesignProfile,
} from './scadAiKnowledge';
import {
  alignPlateCutter,
  auditCompiledStlGeometry,
  plateSpec,
  formatCompilerDiagnosticForLlm,
  sanitizeAndNormalizeScadCode,
  upgradeScadCustomizerSliders,
  type ScadGeometryAuditReport,
} from './scadAiValidator';
import {
  retrieveMechanicalRagForPrompt,
  type MatchedTemplateMaterial,
  type MechanicalRagBundle,
  type ScadPartTemplateEntry,
} from './scadPartKnowledgeVault';
import {
  searchPartSpecsOnline,
  type PartWebSearchResult,
} from './scadPartWebSearch';
import {
  decomposeUserModelingRequest,
  parseScadMarkdownSpec,
  synthesizeModelingSpecification,
  type SynthesizedModelingSpecification,
} from './scadMarkdownSpec';

export {
  SCAD_AI_PROMPT_CATEGORIES,
  SCAD_DESIGN_PROFILES,
  enhanceScadPrompt,
  inferBestDesignProfile,
  upgradeScadCustomizerSliders,
  type MatchedTemplateMaterial,
  type ScadDesignProfile,
  type ScadGeometryAuditReport,
  type SynthesizedModelingSpecification,
};

export type ScadAiMode = 'scene' | 'part' | 'edit';

export interface ScadAiConfig {
  enableThinking: boolean;
  thinkingUserSet?: boolean;
  autoRepairWithCompiler: boolean;
  enableTopologyAudit?: boolean;
  designProfile?: ScadDesignProfile | 'auto';
  maxRepairRounds: number;
  /** Retrieve mechanical knowledge & parametric archetype from the 5,400+ built-in template vault */
  enableVaultRag?: boolean;
  /** Automatically search domestic encyclopedias & search engines for part parameters before generating */
  enableWebSearchBeforeGen?: boolean;
  /** Strictly require `# 零件建模规格书` Markdown format in the UI input guard */
  strictMdTemplateGate?: boolean;
  /** Generation backend: built-in offline Nanbeige4.3-3B or OpenAI-compatible coding model endpoint */
  llmBackend?: 'local_nanbeige' | 'remote_openai';
  remoteApiUrl?: string;
  remoteApiKey?: string;
  remoteModelName?: string;
}

export interface NanbeigeMirrorSource {
  id: string;
  name: string;
  url: string;
  region: string;
}

export interface NanbeigeDownloadStatus {
  state: 'idle' | 'downloading' | 'paused' | 'completed' | 'error';
  stage: string;
  downloadedBytes: number;
  totalBytes: number;
  percent: number;
  speedBytesPerSec: number;
  etaSeconds: number;
  activeSourceId: string;
  activeSourceName: string;
  error: string;
  canResume: boolean;
}

export interface NanbeigeHardwareProfile {
  cpuName: string;
  physicalCores: number;
  logicalCores: number;
  hasAvx2: boolean;
  totalRamMB: number;
  availRamMB: number;
  gpuName: string;
  gpuVramMB: number;
  hasVulkan: boolean;
  accelMode: 'gpu-full' | 'gpu-hybrid' | 'cpu' | string;
  accelLabel: string;
  recommendedGpuLayers: number;
  recommendedCtxSize: number;
  recommendedThreads: number;
  recommendedKvCacheType: string;
  recommendedFlashAttn: boolean;
  recommendedThinking?: boolean;
  recommendedReasoningBudget?: number;
  summary: string;
}

export interface NanbeigeHostSettings {
  preferredSourceId: string;
  customSourceUrl: string;
  customModelPath: string;
  tuningMode: 'auto' | 'custom' | string;
  speculativeMode?: 'auto' | 'dflash2' | 'ngram' | 'none' | string;
  customGpuLayers: number;
  customCtxSize: number;
  customThreads: number;
}

export interface NanbeigeTurboPlanInfo {
  ctxSize?: number;
  gpuLayers?: number;
  tierCode: string;
  tierBadge: string;
  specMode: 'dflash2' | 'ngram' | 'none' | string;
  specLabel: string;
  decodeThreads?: number;
  batchThreads?: number;
  lastPromptTokPerSec?: number;
  prefixWarm?: boolean;
  tags: string[];
}

export interface NanbeigeInferenceMetrics {
  active: boolean;
  instantTokPerSec: number;
  avgTokPerSec: number;
  peakTokPerSec: number;
  promptTokPerSec: number;
  lastPromptTokPerSec?: number;
  promptTokens?: number;
  cachedTokens?: number;
  predictedTokens?: number;
  charsPerSec: number;
  generatedTokens: number;
  generatedChars: number;
  ttftMs: number;
  elapsedMs: number;
  draftProposed: number;
  draftAccepted: number;
  draftAcceptPercent: number;
}

export interface NanbeigeResourceTelemetry {
  ok: boolean;
  timestampMs: number;
  systemCpuPercent: number;
  aiCpuPercent: number;
  aiRamMB: number;
  ramUsedMB: number;
  ramTotalMB: number;
  ramPercent: number;
  gpuTelemetryAvailable: boolean;
  gpuName: string;
  gpuUtilPercent: number;
  gpuVramUsedMB: number;
  gpuVramTotalMB: number;
  gpuTempC: number;
  inference: NanbeigeInferenceMetrics;
  turbo: NanbeigeTurboPlanInfo;
}

export interface NanbeigeEngineStatus {
  ok: boolean;
  hostAvailable: boolean;
  engineName: string;
  executionBackend?: 'native-cpp' | string;
  usesWebAssembly?: boolean;
  runtimeReady: boolean;
  runtimePath: string;
  modelReady: boolean;
  isBundledModel?: boolean;
  modelPath: string;
  draftModelReady?: boolean;
  draftModelPath?: string;
  partialPath: string;
  serverState: 'stopped' | 'starting' | 'running' | 'error' | string;
  serverPort: number;
  serverError: string;
  activeRunSummary: string;
  download: NanbeigeDownloadStatus;
  hardware: NanbeigeHardwareProfile;
  settings: NanbeigeHostSettings;
  turbo?: NanbeigeTurboPlanInfo;
  sources: NanbeigeMirrorSource[];
}

export interface ScadValidationResult {
  ok: boolean;
  errors: string[];
  warnings: string[];
}

export interface ScadAiLiveSpeedSnapshot {
  instantTokPerSec: number;
  avgTokPerSec: number;
  peakTokPerSec: number;
  charsPerSec: number;
  generatedTokens: number;
  generatedChars: number;
  ttftMs: number;
  elapsedMs: number;
  draftAcceptPercent: number;
}

export interface ScadAiGenerateOptions {
  prompt: string;
  mode: ScadAiMode;
  currentCode?: string;
  compileError?: string;
  partName?: string;
  extraFiles?: ScadFile[];
  config?: ScadAiConfig;
  preFetchedWebSearch?: PartWebSearchResult | null;
  signal?: AbortSignal;
  onDelta?: (text: string) => void;
  onThinkingDelta?: (delta: string, fullThinking: string) => void;
  onStatus?: (statusText: string) => void;
  onSpeedUpdate?: (speed: ScadAiLiveSpeedSnapshot) => void;
  onMatchedTemplates?: (materials: MatchedTemplateMaterial[]) => void;
  onSynthesizedSpec?: (spec: SynthesizedModelingSpecification) => void;
  fetchImpl?: typeof fetch;
}

export interface ScadAiGenerateResult {
  code: string;
  summary: string;
  thinkingText: string;
  rawText: string;
  engineLabel: string;
  validation: ScadValidationResult;
  compilerVerified: boolean;
  geometryVerified: boolean;
  usedTemplateFallback?: boolean;
  repairRoundsUsed: number;
  compilerLog: string;
  geometryAudit: ScadGeometryAuditReport | null;
  effectiveProfile: ScadDesignProfile;
  matchedHardwareSpecs: string[];
  matchedVaultParts: ScadPartTemplateEntry[];
  matchedTemplateMaterials: MatchedTemplateMaterial[];
  matchedLibraryNames: string[];
  webSearchUsed: PartWebSearchResult | null;
  synthesizedSpec: SynthesizedModelingSpecification;
}

export const NANBEIGE_ENGINE_INFO = {
  id: 'Nanbeige4.3-3B-Q4_K_M',
  name: 'OpenSCAD 专用参数化代码生成引擎 (Nanbeige4.3-3B · 原生 C++)',
  fileName: 'Nanbeige4.3-3B-Q4_K_M.gguf',
  architecture: 'Looped Transformer (3B · 原生 C++ 进程推理 + Manifold 原生三维拓扑闭环精修)',
  sizeLabel: '2.60 GiB (Q4_K_M)',
  license: 'Apache-2.0（开源免费 · 可商用分发）',
  runtime: '原生 C++ 独立进程 llama-server.exe (Vulkan GPU / CPU AVX2 / x64 多核加速 · 禁用 WebAssembly)',
  executionBackend: 'native-cpp',
  usesWebAssembly: false,
} as const;

export const SCAD_AI_QUICK_PROMPTS: Array<{
  label: string;
  mode: ScadAiMode;
  profile?: ScadDesignProfile;
  prompt: string;
}> = SCAD_AI_PROMPT_CATEGORIES.flatMap((cat) =>
  cat.items.slice(0, 2).map((item) => ({
    label: item.label,
    mode: item.mode,
    profile: item.profile,
    prompt: item.prompt,
  }))
);

const CONFIG_STORAGE_KEY = 'openscad-green-nanbeige-ai-config-v4';

export function defaultScadAiConfig(): ScadAiConfig {
  return {
    enableThinking: true,
    thinkingUserSet: false,
    autoRepairWithCompiler: true,
    enableTopologyAudit: true,
    designProfile: 'auto',
    maxRepairRounds: 2,
    enableVaultRag: true,
    enableWebSearchBeforeGen: true,
    strictMdTemplateGate: false,
    llmBackend: 'local_nanbeige',
    remoteApiUrl: '',
    remoteApiKey: '',
    remoteModelName: 'deepseek-chat',
  };
}

/**
 * Deep Thinking is ON by default. It is only turned off if the user explicitly selected Fast mode
 * (`thinkingUserSet && !enableThinking`) or on severely memory-starved 2K-context hosts.
 */
export function resolveEffectiveThinking(
  config: ScadAiConfig,
  hw?: NanbeigeHardwareProfile | null
): boolean {
  if (config.thinkingUserSet) {
    return Boolean(config.enableThinking);
  }
  if (hw && hw.recommendedThinking === false) {
    return false;
  }
  if (hw && hw.recommendedCtxSize > 0 && hw.recommendedCtxSize <= 2048) {
    return false;
  }
  return true;
}

/**
 * Task-complexity adaptive thinking selector:
 * Honors explicit user overrides (`thinkingUserSet`), while skipping unnecessary `<think>` token burn on
 * deterministic centered plates, high-confidence Manifold-verified vault templates, direct compiler line repairs,
 * and post-truncation recovery turns.
 */
export function resolveTaskThinking(params: {
  config: ScadAiConfig;
  hw?: NanbeigeHardwareProfile | null;
  useRemoteOpenAi?: boolean;
  isSimplePlate?: boolean;
  topTemplateScore?: number;
  isMultiPartAssembly?: boolean;
  mode: ScadAiMode;
  hasCompileError?: boolean;
  forceNoThinking?: boolean;
}): boolean {
  if (params.useRemoteOpenAi || params.forceNoThinking) return false;
  if (params.config.thinkingUserSet) {
    return Boolean(params.config.enableThinking);
  }
  if (!resolveEffectiveThinking(params.config, params.hw)) {
    return false;
  }
  if (params.isSimplePlate) return false;
  if (params.mode === 'edit' && params.hasCompileError) return false;
  if (
    params.mode !== 'edit' &&
    !params.isMultiPartAssembly &&
    (params.topTemplateScore ?? 0) >= 18
  ) {
    return false;
  }
  return true;
}

export function resolveEffectiveDesignProfile(
  config: ScadAiConfig | undefined,
  prompt: string
): ScadDesignProfile {
  const configured = config?.designProfile;
  if (configured && configured !== 'auto' && configured in SCAD_DESIGN_PROFILES) {
    return configured;
  }
  return inferBestDesignProfile(prompt);
}

export function loadScadAiConfig(): ScadAiConfig {
  const base = defaultScadAiConfig();
  try {
    const v4Raw = localStorage.getItem(CONFIG_STORAGE_KEY);
    const legacyRaw =
      !v4Raw
        ? localStorage.getItem('openscad-green-nanbeige-ai-config-v3') ||
          localStorage.getItem('openscad-green-nanbeige-ai-config-v2')
        : null;
    const raw = v4Raw || legacyRaw;
    if (!raw) return base;
    const parsed = JSON.parse(raw) as Partial<ScadAiConfig>;
    // When migrating from legacy v2/v3, reset thinking to the new default-ON deep thinking behavior
    const thinkingUserSet = Boolean(v4Raw) && parsed.thinkingUserSet === true;
    const validProfiles = new Set(['auto', '3d_print', 'mechanical', 'enclosure', 'assembly_art']);
    return {
      enableThinking:
        thinkingUserSet && typeof parsed.enableThinking === 'boolean'
          ? parsed.enableThinking
          : true,
      thinkingUserSet,
      autoRepairWithCompiler:
        typeof parsed.autoRepairWithCompiler === 'boolean'
          ? parsed.autoRepairWithCompiler
          : base.autoRepairWithCompiler,
      enableTopologyAudit:
        typeof parsed.enableTopologyAudit === 'boolean'
          ? parsed.enableTopologyAudit
          : base.enableTopologyAudit,
      designProfile:
        typeof parsed.designProfile === 'string' && validProfiles.has(parsed.designProfile)
          ? (parsed.designProfile as ScadDesignProfile | 'auto')
          : 'auto',
      maxRepairRounds:
        typeof parsed.maxRepairRounds === 'number' &&
        parsed.maxRepairRounds >= 0 &&
        parsed.maxRepairRounds <= 4
          ? Math.round(parsed.maxRepairRounds)
          : base.maxRepairRounds,
      enableVaultRag:
        typeof parsed.enableVaultRag === 'boolean' ? parsed.enableVaultRag : base.enableVaultRag,
      enableWebSearchBeforeGen:
        typeof parsed.enableWebSearchBeforeGen === 'boolean'
          ? parsed.enableWebSearchBeforeGen
          : base.enableWebSearchBeforeGen,
      strictMdTemplateGate: false,
      llmBackend:
        parsed.llmBackend === 'remote_openai' ? 'remote_openai' : 'local_nanbeige',
      remoteApiUrl: typeof parsed.remoteApiUrl === 'string' ? parsed.remoteApiUrl : '',
      remoteApiKey: typeof parsed.remoteApiKey === 'string' ? parsed.remoteApiKey : '',
      remoteModelName:
        typeof parsed.remoteModelName === 'string' && parsed.remoteModelName.trim()
          ? parsed.remoteModelName.trim()
          : 'deepseek-chat',
    };
  } catch {
    return base;
  }
}

export function saveScadAiConfig(config: ScadAiConfig): void {
  try {
    localStorage.setItem(CONFIG_STORAGE_KEY, JSON.stringify(config));
  } catch {
    /* ignore storage quota errors */
  }
}

function emptyEngineStatus(): NanbeigeEngineStatus {
  return {
    ok: false,
    hostAvailable: false,
    engineName: NANBEIGE_ENGINE_INFO.name,
    executionBackend: 'native-cpp',
    usesWebAssembly: false,
    runtimeReady: false,
    runtimePath: '',
    modelReady: false,
    modelPath: '',
    partialPath: '',
    serverState: 'stopped',
    serverPort: 0,
    serverError: '离线 3B AI 严格采用原生 C++ 进程 (llama-server.exe)，不使用 WebAssembly，仅在 AISCAD.exe 桌面端提供。',
    activeRunSummary: '',
    download: {
      state: 'idle',
      stage: '',
      downloadedBytes: 0,
      totalBytes: 2793675360,
      percent: 0,
      speedBytesPerSec: 0,
      etaSeconds: 0,
      activeSourceId: '',
      activeSourceName: '',
      error: '',
      canResume: false,
    },
    hardware: {
      cpuName: '未连接本地宿主',
      physicalCores: 0,
      logicalCores: 0,
      hasAvx2: true,
      totalRamMB: 0,
      availRamMB: 0,
      gpuName: '',
      gpuVramMB: 0,
      hasVulkan: false,
      accelMode: 'cpu',
      accelLabel: '本地离线推理',
      recommendedGpuLayers: 0,
      recommendedCtxSize: 8192,
      recommendedThreads: 4,
      recommendedKvCacheType: 'q8_0',
      recommendedFlashAttn: true,
      recommendedThinking: false,
      recommendedReasoningBudget: 640,
      summary: '请在 AISCAD.exe 桌面端使用本地离线 AI 引擎，或配置远程接口。',
    },
    settings: {
      preferredSourceId: 'auto',
      customSourceUrl: '',
      customModelPath: '',
      tuningMode: 'auto',
      speculativeMode: 'auto',
      customGpuLayers: -1,
      customCtxSize: 0,
      customThreads: 0,
    },
    sources: [],
  };
}

async function callAiControlApi(
  endpoint: string,
  body?: Record<string, unknown>
): Promise<NanbeigeEngineStatus & { cancelled?: boolean; error?: string }> {
  try {
    const resp = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body ?? {}),
    });
    const data = (await resp.json()) as Partial<NanbeigeEngineStatus> & {
      cancelled?: boolean;
      error?: string;
      status?: Partial<NanbeigeEngineStatus>;
    };
    const base = emptyEngineStatus();
    const mergedSource = (data.hardware ? data : data.status) || data;
    return {
      ...base,
      ...mergedSource,
      hostAvailable: true,
      ok: Boolean(data.ok ?? true),
      cancelled: data.cancelled,
      error: data.error,
      download: { ...base.download, ...(mergedSource.download || {}) },
      hardware: { ...base.hardware, ...(mergedSource.hardware || {}) },
      settings: { ...base.settings, ...(mergedSource.settings || {}) },
      sources: Array.isArray(mergedSource.sources) ? mergedSource.sources : [],
    };
  } catch (err) {
    return {
      ...emptyEngineStatus(),
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export function getNanbeigeEngineStatus(options?: { autoDownloadIfMissing?: boolean }): Promise<NanbeigeEngineStatus> {
  return callAiControlApi('/api/ai/status', options?.autoDownloadIfMissing ? { autoDownloadIfMissing: true } : {});
}

export async function getNanbeigeTelemetry(): Promise<NanbeigeResourceTelemetry | null> {
  try {
    const resp = await fetch('/api/ai/telemetry', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });
    if (!resp.ok) return null;
    const data = (await resp.json()) as NanbeigeResourceTelemetry;
    return data && data.ok ? data : null;
  } catch {
    return null;
  }
}

export function reprobeNanbeigeHardware(): Promise<NanbeigeEngineStatus> {
  return callAiControlApi('/api/ai/probe');
}

export function updateNanbeigeHostSettings(patch: Partial<NanbeigeHostSettings>): Promise<NanbeigeEngineStatus> {
  return callAiControlApi('/api/ai/settings', patch as Record<string, unknown>);
}

export function startOrResumeWeightDownload(sourceId?: string, customUrl?: string): Promise<NanbeigeEngineStatus> {
  const payload: Record<string, unknown> = {};
  if (sourceId !== undefined) payload.sourceId = sourceId;
  if (customUrl !== undefined) payload.customUrl = customUrl;
  return callAiControlApi('/api/ai/download/start', payload);
}

export function pauseWeightDownload(): Promise<NanbeigeEngineStatus> {
  return callAiControlApi('/api/ai/download/pause');
}

export function switchWeightSourceAndResume(sourceId: string, customUrl?: string): Promise<NanbeigeEngineStatus> {
  const payload: Record<string, unknown> = { sourceId };
  if (customUrl !== undefined) payload.customUrl = customUrl;
  return callAiControlApi('/api/ai/download/switch-source', payload);
}

export function pickLocalGgufModelFile(): Promise<NanbeigeEngineStatus & { cancelled?: boolean; error?: string }> {
  return callAiControlApi('/api/ai/model/pick');
}

export function startNanbeigeServer(): Promise<NanbeigeEngineStatus & { error?: string }> {
  return callAiControlApi('/api/ai/server/start');
}

export function stopNanbeigeServer(): Promise<NanbeigeEngineStatus> {
  return callAiControlApi('/api/ai/stop' in {} ? '/api/ai/server/stop' : '/api/ai/server/stop');
}

const [RAW_STANDARD_INSTRUCTIONS, RAW_BRACKET_INSTRUCTIONS = ''] = scadInstructions
  .trim()
  .split('---BRACKET---');

/**
 * Strictly invariant system prompt across all modes, profiles, and tasks so `llama-server --cache-reuse`
 * and `/slots/0?action=save|restore` achieve 100% zero-recompute KV prefix reuse.
 */
export const STATIC_SCAD_SYSTEM_PROMPT: string = [
  RAW_STANDARD_INSTRUCTIONS.trim(),
  '核心拓扑与代码输出铁律：',
  '1. 显式直径传参：所有直径尺寸显式使用 `d = 直径` 传参，绝不把直径误传给半径 `r`；未经用户要求禁止擅自给外廓叠加公差。',
  '2. 布尔减料层级：`difference() { 第一项为唯一被减增料主体（多块增料先包在第一个 union() 内且相邻实体嵌入重叠 >= 0.2mm）；第二项及之后全部为减料孔槽（两端超出被切面 0.05~0.1mm，严禁把打孔圆柱放进第一个 union() 内！） }`。',
  '3. 纯净代码块：最终回答只输出唯一一个完整可编译的 ```openscad ... ``` 代码块，代码块外不写任何解释文字。',
].join('\n');

let lastWarmupDispatchMs = 0;

export async function warmupNanbeigePrefix(options?: {
  wait?: boolean;
  fetchImpl?: typeof fetch;
}): Promise<{ ok: boolean; status?: string }> {
  const wait = Boolean(options?.wait);
  const now = Date.now();
  if (!wait && now - lastWarmupDispatchMs < 15000) {
    return { ok: true, status: 'throttled' };
  }
  lastWarmupDispatchMs = now;
  const fx = options?.fetchImpl || globalThis.fetch;
  try {
    const resp = await fx('/api/ai/warmup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemPrompt: STATIC_SCAD_SYSTEM_PROMPT,
        wait,
      }),
    });
    if (!resp.ok) return { ok: false, status: `http_${resp.status}` };
    return (await resp.json()) as { ok: boolean; status?: string };
  } catch {
    return { ok: false, status: 'offline' };
  }
}

export function buildScadSystemPrompt(
  _mode: ScadAiMode = 'scene',
  _profile: ScadDesignProfile = '3d_print',
  _prompt = '',
  _compact = false,
  _hasMatchedVaultTemplate = false
): string {
  return STATIC_SCAD_SYSTEM_PROMPT;
}

function buildDynamicTaskFraming({
  mode,
  profile,
  prompt,
  compact,
  hasMatchedVaultTemplate,
  isSimplePlate,
}: {
  mode: ScadAiMode;
  profile: ScadDesignProfile;
  prompt: string;
  compact: boolean;
  hasMatchedVaultTemplate: boolean;
  isSimplePlate: boolean;
}): string {
  const target = {
    scene:
      '目标输出模式（完整模型 scene）：顶部定义带注释的可调尺寸变量（单位 mm），封装结构清晰的 module 并在脚本末尾调用主 module 渲染完整 3D 实体。',
    part:
      '目标输出模式（参数化零件库 part）：将全部几何体封装在唯一一个带默认数值参数的 `module name(p1=..., p2=...)` 中，脚本末尾不要顶层调用。',
    edit:
      '目标输出模式（修改/修复脚本 edit）：在保留原有核心接口参数与无关结构的前提下完成精确修改或报错修复，输出完整可编译的 OpenSCAD 脚本。',
  }[mode];

  const lines: string[] = [target];
  const isBracket = !hasMatchedVaultTemplate && mode !== 'edit' && /支架|角码|bracket/i.test(prompt);
  if (isBracket && RAW_BRACKET_INSTRUCTIONS.trim()) {
    lines.push(RAW_BRACKET_INSTRUCTIONS.trim());
  }
  const isOpenShellBox =
    !hasMatchedVaultTemplate &&
    !isBracket &&
    mode !== 'edit' &&
    /(?:顶部开口|开口无盖|无顶盖|收纳盒|控制盒|底壳|底盒|托盘)/i.test(prompt);
  if (isOpenShellBox) {
    lines.push(
      '开口盒体坐标一致性约束：统一使用 `[0, 0, 0]` 第一象限非居中坐标（严禁在内腔减料块上误加 `center=true` 导致向下切穿底板）：`difference() { cube([L, W, H]); translate([wall, wall, wall]) cube([L - 2 * wall, W - 2 * wall, H]); }`。'
    );
  }

  const rawRules = SCAD_DESIGN_PROFILES[profile]?.promptRules || [];
  const rules = hasMatchedVaultTemplate || isSimplePlate || isBracket || isOpenShellBox || mode === 'edit' ? [] : rawRules;
  const activeRules = compact ? rules.slice(0, 2) : rules;
  if (activeRules.length > 0) {
    lines.push(...activeRules);
  }

  if (isSimplePlate) {
    lines.push(
      '居中平板精确约束：采用 `difference() { cube([w, d, h], center = true); cylinder(h = h + 2, d = hole_d, center = true); }`（无孔则仅居中 cube），严禁添加多余 Z 偏移、圆角或 +0.3mm 公差。'
    );
  } else if (hasMatchedVaultTemplate) {
    lines.push(
      '母版代码协同约束：下方已提供经过 Manifold 水密验证的【母版代码材料】。若用户未要求额外特征，必须 100% 保留母版 `difference() { union() { ... } ... }` 布尔层级与几何公式，仅按《自动合成建模规格书》核定顶部尺寸变量，严禁拆散外层 `difference()` 或画蛇添足。'
    );
  } else if (!compact) {
    lines.push(
      '推理与合成纪律：思考过程控制在 200 字以内聚焦核对直径(d)/半径(r)、孔距、Z 基准面与布尔重叠(>=0.2mm)，完成后立即输出唯一一个 ```openscad 代码块。'
    );
  }
  return lines.join('\n');
}

// Approximate mixed SCAD and CJK input before reserving room for completion.
export function promptCost(text: string): number {
  const wide = text.match(/[^\x00-\x7f]/g)?.length ?? 0;
  return Math.ceil((text.length - wide) / 2.4 + wide * 1.5) + 24;
}

export function buildScadUserPrompt({
  mode,
  prompt,
  profile = '3d_print',
  currentCode = '',
  compileError = '',
  partName = '',
  maxExemplars = 1,
  compact = false,
  ragBundle = null,
  webSearchSummary = '',
  synthesizedSpec = null,
}: {
  mode: ScadAiMode;
  prompt: string;
  profile?: ScadDesignProfile;
  currentCode?: string;
  compileError?: string;
  partName?: string;
  maxExemplars?: number;
  compact?: boolean;
  ragBundle?: MechanicalRagBundle | null;
  webSearchSummary?: string;
  synthesizedSpec?: SynthesizedModelingSpecification | null;
}): { userPrompt: string; matchedSpecTitles: string[] } {
  const sections: string[] = [];
  const plate = plateSpec(prompt);
  const matchedSpecs = retrieveHardwareSpecsForPrompt(prompt).slice(0, compact ? 2 : 3);
  const hasMatchedVaultTemplate = Boolean(ragBundle && ragBundle.templateMaterials.length > 0);

  // Fast path for trivial axis-aligned plate benchmarks (scene/part) so simple plates stay ultra-clean and exact
  if (plate && mode !== 'edit') {
    if (mode === 'part') {
      sections.push(
        '目标输出模式（参数化零件库 part）：将全部几何体封装在唯一一个带默认数值参数的 `module name(...)` 中，脚本末尾不要顶层调用。'
      );
    }
    if (partName) sections.push(`目标零件名称：${partName}`);
    sections.push(prompt.trim());
    if (plate.bore) {
      sections.push(
        `Exact centered through-hole plate: w=${plate.w}; d=${plate.d}; h=${plate.h}; hole_d=${plate.bore}; Use \`difference() { cube([w, d, h], center = true); cylinder(h = h + 2, d = hole_d, center = true); }\` with NO translate() on the cylinder and NO fillets/chamfers/tolerances.`
      );
    } else {
      sections.push(
        `Exact centered rectangular block: \`cube([${plate.w}, ${plate.d}, ${plate.h}], center = true);\` with NO extra features or tolerances.`
      );
    }
    return {
      userPrompt: sections.join('\n\n'),
      matchedSpecTitles: matchedSpecs.map((s) => s.title),
    };
  }

  sections.push(
    buildDynamicTaskFraming({
      mode,
      profile,
      prompt,
      compact,
      hasMatchedVaultTemplate,
      isSimplePlate: false,
    })
  );

  // 1. Auto-Synthesized Modeling Specification (summarizing decomposed user request + vault standards + web params)
  if (synthesizedSpec) {
    sections.push(synthesizedSpec.specMarkdown);
  } else {
    if (matchedSpecs.length > 0) {
      sections.push(
        `【匹配的权威硬件尺寸与工程公差参考】\n${matchedSpecs
          .map((s) => `- ${s.title}：${s.specText}`)
          .join('\n')}`
      );
    }
    if (ragBundle && ragBundle.extractedKnowledgeText) {
      sections.push(
        `【内置零件模板库抽取的机械工程知识与标准参数】\n${ragBundle.extractedKnowledgeText
          .split('\n')
          .slice(0, compact ? 2 : 4)
          .join('\n')}`
      );
    }
    if (webSearchSummary && webSearchSummary.trim()) {
      sections.push(webSearchSummary.trim().slice(0, compact ? 200 : 760));
    }
  }

  // 2. High-Speed Invoked Built-in Template Code Materials (pre-adapted to user dimensions!)
  if (mode !== 'edit') {
    const materials = ragBundle?.templateMaterials || [];
    if (materials.length > 0) {
      const matLimit = compact ? 1 : Math.min(3, materials.length);
      const matBlocks = materials.slice(0, matLimit).map((mat, idx) => {
        const overrideTag =
          mat.overriddenKeys.length > 0
            ? ` · 已按用户需求预代入参数: ${mat.overriddenKeys.join(', ')}`
            : '';
        return `母版代码材料 ${idx + 1}（${mat.entry.name} · ${mat.entry.standard}${overrideTag}）：\n\`\`\`openscad\n${mat.invokedCode.trim()}\n\`\`\``;
      });
      sections.push(
        `【高速调用的内置模板库可执行代码材料（已通过 Manifold 水密验证 · 请以此母版代码为基础材料结合上方建模规格书输出，务必保留 union() 内的增料结构与轴向连通关系）】\n${matBlocks.join('\n\n')}`
      );
    } else if (ragBundle && ragBundle.referenceTemplateCode) {
      sections.push(
        `【高速调用的内置模板库可执行代码材料（${ragBundle.referenceTemplateTitle}）】\n\`\`\`openscad\n${ragBundle.referenceTemplateCode.trim()}\n\`\`\``
      );
    } else if (maxExemplars > 0 && !/支架|角码|bracket/i.test(prompt)) {
      const exemplars = retrieveScadExemplarsForPrompt(prompt, mode, maxExemplars);
      if (exemplars.length > 0) {
        const exBlocks = exemplars
          .map(
            (ex, idx) =>
              `结构范例 ${idx + 1}（${ex.title} · 仅借鉴其防共面、防悬空与参数化写法，尺寸严格按建模规格书设计）：\n\`\`\`openscad\n${ex.code}\n\`\`\``
          )
          .join('\n\n');
        sections.push(`【OpenSCAD 水密代码拓扑范例】\n${exBlocks}`);
      }
    }
  }

  if (partName) {
    sections.push(`目标零件名称：${partName}`);
  }

  if ((mode === 'edit' || (mode === 'part' && partName)) && currentCode.trim()) {
    sections.push(`当前待修改/修复的 OpenSCAD 代码：\n\`\`\`openscad\n${currentCode.trim()}\n\`\`\``);
  }

  if (compileError.trim()) {
    sections.push(formatCompilerDiagnosticForLlm(currentCode, compileError).slice(0, compact ? 520 : 1600));
  }

  sections.push(`【用户原始输入需求】\n${prompt.trim()}`);

  return {
    userPrompt: sections.join('\n\n'),
    matchedSpecTitles: matchedSpecs.map((s) => s.title),
  };
}

export function stripThinkBlocks(rawText: string): { cleanText: string; extractedThinking: string } {
  const text = String(rawText || '');
  const thoughts: string[] = [];
  let cleaned = text.replace(/<think>([\s\S]*?)<\/think>/gi, (_, inner: string) => {
    if (inner && inner.trim()) thoughts.push(inner.trim());
    return '';
  });
  const unclosedIdx = cleaned.search(/<think>/i);
  if (unclosedIdx >= 0) {
    const tail = cleaned.slice(unclosedIdx).replace(/^<think>/i, '').trim();
    if (tail) thoughts.push(tail);
    cleaned = cleaned.slice(0, unclosedIdx);
  }
  return {
    cleanText: cleaned.trim(),
    extractedThinking: thoughts.join('\n\n'),
  };
}

export function extractScadCode(
  rawText: string,
  mode: ScadAiMode = 'scene',
  allowedExtraFiles: string[] = []
): string {
  const { cleanText } = stripThinkBlocks(rawText);
  if (!cleanText) return '';

  const fenceRe = /```(?:openscad|scad|c|cpp)?[ \t]*\r?\n([\s\S]*?)```/gi;
  let best = '';
  let match: RegExpExecArray | null;
  while ((match = fenceRe.exec(cleanText)) !== null) {
    const candidate = match[1].trim();
    if (candidate.length > best.length) best = candidate;
  }
  if (best) return sanitizeAndNormalizeScadCode(best, mode, allowedExtraFiles);

  const unclosedFenceMatch = /```(?:openscad|scad)[ \t]*\r?\n([\s\S]+)$/i.exec(cleanText);
  if (unclosedFenceMatch && unclosedFenceMatch[1].trim()) {
    return sanitizeAndNormalizeScadCode(unclosedFenceMatch[1].trim(), mode, allowedExtraFiles);
  }

  const looksLikeScad =
    /(^|\n)\s*(module\s+[A-Za-z_]\w*\s*\(|difference\s*\(|union\s*\(|cube\s*\(|cylinder\s*\(|sphere\s*\(|linear_extrude\s*\(|\$fn\s*=)/.test(
      cleanText
    );
  if (looksLikeScad) return sanitizeAndNormalizeScadCode(cleanText, mode, allowedExtraFiles);
  return '';
}

export function extractScadSummary(rawText: string): string {
  const { cleanText } = stripThinkBlocks(rawText);
  const cleaned = cleanText
    .replace(/```[\s\S]*?```/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned.slice(0, 260);
}

export function validateScadDraft(code: string): ScadValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const src = String(code || '').trim();
  if (!src) {
    return { ok: false, errors: ['生成结果中未包含 OpenSCAD 代码。'], warnings };
  }

  let paren = 0;
  let brace = 0;
  let bracket = 0;
  let inLineComment = false;
  let inBlockComment = false;
  let inString = false;

  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    const next = src[i + 1];
    if (inLineComment) {
      if (ch === '\n') inLineComment = false;
      continue;
    }
    if (inBlockComment) {
      if (ch === '*' && next === '/') {
        inBlockComment = false;
        i++;
      }
      continue;
    }
    if (inString) {
      if (ch === '\\') {
        i++;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '/' && next === '/') {
      inLineComment = true;
      i++;
      continue;
    }
    if (ch === '/' && next === '*') {
      inBlockComment = true;
      i++;
      continue;
    }
    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === '(') paren++;
    else if (ch === ')') paren--;
    else if (ch === '{') brace++;
    else if (ch === '}') brace--;
    else if (ch === '[') bracket++;
    else if (ch === ']') bracket--;

    if (paren < 0 || brace < 0 || bracket < 0) {
      errors.push('检测到多余的闭合括号，请检查圆括号/花括号/方括号配对。');
      break;
    }
  }

  if (inBlockComment) errors.push('存在未闭合的 /* 注释块。');
  if (inString) errors.push('存在未闭合的双引号字符串。');
  if (paren > 0) errors.push(`缺少 ${paren} 个闭合圆括号 ")"。`);
  if (brace > 0) errors.push(`缺少 ${brace} 个闭合花括号 "}"。`);
  if (bracket > 0) errors.push(`缺少 ${bracket} 个闭合方括号 "]"。`);

  const hasGeometry =
    /\b(cube|cylinder|sphere|polyhedron|linear_extrude|rotate_extrude|surface|text|polygon|circle|square|import|module)\b/.test(
      src
    );
  if (!hasGeometry) {
    warnings.push('未检测到常见 OpenSCAD 几何原语或 module 定义，请检查是否能生成 3D 实体。');
  }
  if (!/\$fn\s*=/.test(src) && /\b(cylinder|sphere|circle)\b/.test(src)) {
    warnings.push('建议在顶部添加 $fn = 48; 以获得更平滑的圆弧曲面。');
  }
  if (/\bminkowski\s*\([\s\S]{0,120}\bsphere\s*\(/.test(src)) {
    warnings.push('检测到 3D minkowski() + sphere()，编译可能较慢；优先推荐 linear_extrude + offset 或 hull()。');
  }

  return { ok: errors.length === 0, errors, warnings };
}

interface StreamTurnOutput {
  contentText: string;
  thinkingText: string;
  truncated?: boolean;
}

async function readNanbeigeSseStream(
  response: Response,
  onDelta?: (cleanAnswerSoFarChunk: string) => void,
  onThinkingDelta?: (delta: string, fullThinking: string) => void,
  onSpeedUpdate?: (speed: ScadAiLiveSpeedSnapshot) => void
): Promise<StreamTurnOutput> {
  const contentType = response.headers.get('content-type') || '';
  if (!response.body || !contentType.includes('text/event-stream')) {
    const json = (await response.json()) as {
      choices?: Array<{ message?: { content?: string; reasoning_content?: string } }>;
      error?: { message?: string } | string;
    };
    if (json.error) {
      throw new Error(typeof json.error === 'string' ? json.error : json.error.message || '本地推理返回错误');
    }
    const rawContent = json.choices?.[0]?.message?.content || '';
    const reasoningField = json.choices?.[0]?.message?.reasoning_content || '';
    const { cleanText, extractedThinking } = stripThinkBlocks(rawContent);
    const combinedThinking = [reasoningField.trim(), extractedThinking].filter(Boolean).join('\n\n');
    if (combinedThinking) onThinkingDelta?.(combinedThinking, combinedThinking);
    if (cleanText) onDelta?.(cleanText);
    return { contentText: cleanText, thinkingText: combinedThinking };
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let rawContentAccum = '';
  let reasoningAccum = '';
  let emittedCleanLen = 0;
  let emittedInlineThinkLen = 0;
  const reqStartMs = performance.now();
  let firstTokMs = 0;
  let totalChars = 0;
  let totalApproxTokens = 0;
  let windowTokens = 0;
  let windowStartMs = reqStartMs;
  let instantTokPerSec = 0;
  let peakTokPerSec = 0;
  let draftAcceptPct = 0;
  let truncated = false;

  const emitLiveSpeed = (
    addedChars: number,
    serverTimings?: {
      predicted_per_second?: number;
      draft_n?: number;
      draft_n_accepted?: number;
    }
  ) => {
    if (!onSpeedUpdate) return;
    const now = performance.now();
    if (addedChars > 0) {
      if (firstTokMs === 0) {
        firstTokMs = now;
        windowStartMs = now;
      }
      const addedTok = Math.max(1, Math.round(addedChars / 2.8));
      totalChars += addedChars;
      totalApproxTokens += addedTok;
      windowTokens += addedTok;
    }
    const decodeMs = firstTokMs > 0 ? Math.max(1, now - firstTokMs) : 1;
    let avgTok =
      firstTokMs > 0 && totalApproxTokens > 1 && decodeMs >= 50
        ? Number(((totalApproxTokens * 1000) / decodeMs).toFixed(1))
        : 0;
    const charsSec =
      firstTokMs > 0 && totalChars > 1 && decodeMs >= 50
        ? Number(((totalChars * 1000) / decodeMs).toFixed(1))
        : 0;

    if (now - windowStartMs >= 380 && windowTokens > 0) {
      const winRate = (windowTokens * 1000) / (now - windowStartMs);
      instantTokPerSec = Number(
        (instantTokPerSec <= 0.1 ? winRate : instantTokPerSec * 0.35 + winRate * 0.65).toFixed(1)
      );
      if (instantTokPerSec > peakTokPerSec) peakTokPerSec = instantTokPerSec;
      windowTokens = 0;
      windowStartMs = now;
    } else if (instantTokPerSec <= 0.1 && avgTok > 0) {
      instantTokPerSec = avgTok;
      if (avgTok > peakTokPerSec) peakTokPerSec = avgTok;
    }

    if (serverTimings?.predicted_per_second && serverTimings.predicted_per_second > 0.05) {
      const srvRate = Number(serverTimings.predicted_per_second.toFixed(1));
      avgTok = srvRate;
      instantTokPerSec = srvRate;
      if (srvRate > peakTokPerSec) peakTokPerSec = srvRate;
    }
    if (serverTimings?.draft_n && serverTimings.draft_n > 0) {
      draftAcceptPct = Number(
        (((serverTimings.draft_n_accepted || 0) * 100) / serverTimings.draft_n).toFixed(1)
      );
    }

    onSpeedUpdate({
      instantTokPerSec,
      avgTokPerSec: avgTok,
      peakTokPerSec,
      charsPerSec: charsSec,
      generatedTokens: totalApproxTokens,
      generatedChars: totalChars,
      ttftMs: firstTokMs > 0 ? Math.max(1, Math.round(firstTokMs - reqStartMs)) : 0,
      elapsedMs: Math.max(1, Math.round(now - reqStartMs)),
      draftAcceptPercent: draftAcceptPct,
    });
  };

  const processRawContentProgress = () => {
    const openMatch = /<think>/i.exec(rawContentAccum);
    if (!openMatch) {
      const partialTagIdx = rawContentAccum.lastIndexOf('<');
      const safeEnd =
        partialTagIdx >= 0 &&
        rawContentAccum.length - partialTagIdx < 8 &&
        '<think>'.startsWith(rawContentAccum.slice(partialTagIdx).toLowerCase())
          ? partialTagIdx
          : rawContentAccum.length;
      if (safeEnd > emittedCleanLen) {
        const chunk = rawContentAccum.slice(emittedCleanLen, safeEnd);
        emittedCleanLen = safeEnd;
        onDelta?.(chunk);
      }
      return;
    }

    const closeMatch = /<\/think>/i.exec(rawContentAccum);
    const thinkBodyStart = openMatch.index + openMatch[0].length;
    if (!closeMatch) {
      const inlineThink = rawContentAccum.slice(thinkBodyStart);
      if (inlineThink.length > emittedInlineThinkLen) {
        const tChunk = inlineThink.slice(emittedInlineThinkLen);
        emittedInlineThinkLen = inlineThink.length;
        const fullT = [reasoningAccum, inlineThink].filter(Boolean).join('\n');
        onThinkingDelta?.(tChunk, fullT);
      }
      return;
    }

    const inlineThink = rawContentAccum.slice(thinkBodyStart, closeMatch.index);
    if (inlineThink.length > emittedInlineThinkLen) {
      const tChunk = inlineThink.slice(emittedInlineThinkLen);
      emittedInlineThinkLen = inlineThink.length;
      const fullT = [reasoningAccum, inlineThink].filter(Boolean).join('\n');
      onThinkingDelta?.(tChunk, fullT);
    }

    const beforeThink = rawContentAccum.slice(0, openMatch.index);
    const afterThink = rawContentAccum.slice(closeMatch.index + closeMatch[0].length);
    const cleanCombined = beforeThink + afterThink;
    if (cleanCombined.length > emittedCleanLen) {
      const aChunk = cleanCombined.slice(emittedCleanLen);
      emittedCleanLen = cleanCombined.length;
      onDelta?.(aChunk);
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    buffer += decoder.decode(value, { stream: !done });
    if (done && buffer) buffer += '\n';
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line.startsWith('data:')) continue;
      const data = line.slice(5).trim();
      if (!data || data === '[DONE]') continue;
      try {
        const parsed = JSON.parse(data) as {
          error?: string | { message?: string };
          choices?: Array<{
            finish_reason?: string;
            delta?: { content?: string; reasoning_content?: string };
            message?: { content?: string; reasoning_content?: string };
          }>;
          timings?: {
            predicted_per_second?: number;
            prompt_per_second?: number;
            draft_n?: number;
            draft_n_accepted?: number;
          };
        };
        if (parsed.error) throw new Error(typeof parsed.error === 'string' ? parsed.error : parsed.error.message || '推理服务中断');
        const choice = parsed.choices?.[0];
        if (choice?.finish_reason === 'length') {
          truncated = true;
        }
        const rDelta = choice?.delta?.reasoning_content || choice?.message?.reasoning_content || '';
        const cDelta = choice?.delta?.content || choice?.message?.content || '';
        if (rDelta) {
          reasoningAccum += rDelta;
          onThinkingDelta?.(rDelta, reasoningAccum);
        }
        if (cDelta) {
          rawContentAccum += cDelta;
          processRawContentProgress();
        }
        if (rDelta || cDelta || parsed.timings) {
          emitLiveSpeed(rDelta.length + cDelta.length, parsed.timings);
        }
      } catch (error) {
        if (error instanceof SyntaxError) throw new Error('推理数据不完整，请重试。');
        throw error;
      }
    }
    if (done) break;
  }

  const { cleanText, extractedThinking } = stripThinkBlocks(rawContentAccum);
  if (cleanText.length > emittedCleanLen) {
    onDelta?.(cleanText.slice(emittedCleanLen));
  }
  const finalThinking = [reasoningAccum.trim(), extractedThinking].filter(Boolean).join('\n\n');
  return {
    contentText: cleanText,
    thinkingText: finalThinking,
    truncated,
  };
}

export function buildCompileVerificationCode(code: string, mode: ScadAiMode): string {
  // Always compile the exact script being applied. Only a library module needs a test call.
  if (mode !== 'part') return code.trim();
  const name = /(?:^|\n)\s*module\s+([A-Za-z_]\w*)\s*\(/.exec(code)?.[1];
  return name ? `${code.trim()}\n${name}();\n` : '';
}

interface CompilerAndTopologyVerification {
  tested: boolean;
  compileSyntaxOk: boolean;
  topologyOk: boolean;
  diagnosticMessage: string;
  fullLog: string;
  geometryAudit: ScadGeometryAuditReport | null;
}

async function verifyWithOpenScadAndAuditTopology(
  code: string,
  options: {
    mode: ScadAiMode;
    prompt: string;
    profile: ScadDesignProfile;
    enableTopologyAudit: boolean;
    extraFiles: ScadFile[];
    nativeOnly?: boolean;
  }
): Promise<CompilerAndTopologyVerification> {
  const testCode = buildCompileVerificationCode(code, options.mode);
  if (!testCode) {
    return {
      tested: false,
      compileSyntaxOk: false,
      topologyOk: false,
      diagnosticMessage: '缺少有效的 module 定义或可执行的 OpenSCAD 代码。',
      fullLog: '',
      geometryAudit: null,
    };
  }

  let ok = false;
  let stl: ArrayBuffer | null = null;
  let log = '';
  let tested = false;

  let nativeRes = await renderWithNativeEngine(testCode, options.extraFiles);
  // Host overloaded (admission control): wait and retry instead of feeding a "busy" message to the
  // LLM as if it were a compiler diagnostic, which would trigger pointless self-repair rounds.
  for (let attempt = 0; nativeRes?.busy && attempt < 4; attempt++) {
    await new Promise<void>((resolve) => window.setTimeout(resolve, 2000 * (attempt + 1)));
    nativeRes = await renderWithNativeEngine(testCode, options.extraFiles);
  }
  if (nativeRes?.busy) {
    // Not a verdict about the code: report as untested rather than as a compile failure.
    tested = false;
  } else if (nativeRes) {
    tested = true;
    ok = nativeRes.ok;
    stl = nativeRes.stl ?? null;
    log = (nativeRes.log || '').trim();
  } else if (!options.nativeOnly) {
    // Offline 3B AI sets nativeOnly=true so neither 3B inference nor compile verification ever loads WebAssembly.
    // WASM fallback is permitted only for remote-API sessions running outside a native desktop engine.
    try {
      const wasmRes = await renderScadToStl(testCode, options.extraFiles, { forceWasm: true });
      tested = true;
      ok = wasmRes.stl.byteLength > 84;
      stl = wasmRes.stl;
      log = (wasmRes.consoleLog || wasmRes.log || '').trim();
    } catch (wasmErr) {
      tested = true;
      ok = false;
      stl = null;
      log = wasmErr instanceof Error ? wasmErr.message : String(wasmErr);
    }
  }

  if (!tested) {
    return {
      tested: false,
      compileSyntaxOk: true,
      topologyOk: true,
      diagnosticMessage: '',
      fullLog: '',
      geometryAudit: null,
    };
  }

  const hasFatalError = /\bERROR\s*:/i.test(log);
  const hasUnknownSymbolWarning =
    /\bWARNING:\s*(?:Ignoring unknown\s+(?:variable|module|function)|variable .+? not specified as parameter|undefined operation|Unable to convert|Object may not be a valid|Can't open (?:include|library) file|Current top level object is (?:not a 3D object|empty))\b/i.test(
      log
    );

  // Critical fix: an empty 0-triangle binary STL is exactly 84 bytes (80-byte header + 4-byte uint32 count=0), so require > 84 bytes!
  if (!ok || !stl || stl.byteLength <= 84 || hasFatalError || hasUnknownSymbolWarning) {
    const formattedDiag = formatCompilerDiagnosticForLlm(
      testCode,
      log || '编译未产出任何 3D 三角网格（空几何体，可能顶层未调用主 module、布尔减料吞没了整个主体、或仅输出了 2D 图形未执行 linear_extrude）。'
    );
    return {
      tested: true,
      compileSyntaxOk: false,
      topologyOk: false,
      diagnosticMessage: formattedDiag,
      fullLog: log,
      geometryAudit: null,
    };
  }

  const audit = auditCompiledStlGeometry(stl, {
    code,
    prompt: options.prompt,
    mode: options.mode,
    profile: options.profile,
  });

  if (audit.fatal) {
    return {
      tested: true,
      compileSyntaxOk: false,
      topologyOk: false,
      diagnosticMessage: audit.diagnosticForLlm,
      fullLog: log,
      geometryAudit: audit,
    };
  }

  if ((options.enableTopologyAudit && !audit.ok) || audit.dimensionMismatch) {
    return {
      tested: true,
      compileSyntaxOk: true,
      topologyOk: false,
      diagnosticMessage: audit.diagnosticForLlm,
      fullLog: log,
      geometryAudit: audit,
    };
  }

  return {
    tested: true,
    compileSyntaxOk: true,
    topologyOk: true,
    diagnosticMessage: '',
    fullLog: log,
    geometryAudit: audit,
  };
}

export async function generateScadCode(options: ScadAiGenerateOptions): Promise<ScadAiGenerateResult> {
  const {
    prompt,
    mode,
    currentCode = '',
    compileError = '',
    partName = '',
    extraFiles = [],
    config = loadScadAiConfig(),
    preFetchedWebSearch = null,
    signal,
    onDelta,
    onThinkingDelta,
    onStatus,
    onSpeedUpdate,
    onMatchedTemplates,
    onSynthesizedSpec,
    fetchImpl = globalThis.fetch,
  } = options;

  if (!prompt.trim()) {
    throw new Error('请先输入你想要生成的 3D 模型或零件描述。');
  }

  const useRemoteOpenAi =
    config.llmBackend === 'remote_openai' && Boolean(config.remoteApiUrl && config.remoteApiUrl.trim());

  let status = await getNanbeigeEngineStatus({ autoDownloadIfMissing: !useRemoteOpenAi });
  if (!useRemoteOpenAi) {
    if (!status.hostAvailable) {
      throw new Error('离线 3B AI 严格采用原生 C++ 进程 (llama-server.exe)，不使用浏览器 WebAssembly；请在 AISCAD.exe 桌面端使用离线 3B 引擎，或配置外部 OpenAI 兼容模型接口。');
    }
    if (!status.modelReady) {
      status = await startOrResumeWeightDownload();
      while (!status.modelReady) {
        if (signal?.aborted) {
          throw new DOMException('Aborted', 'AbortError');
        }
        if (!status.hostAvailable) throw new Error('下载过程中与桌面服务失去连接。');
        if (status.download.state === 'error') {
          throw new Error(`自动下载缺失的模型权重失败：${status.download.error || '网络连接中断，可稍后断点续传'}`);
        }
        if (status.download.state === 'paused') {
          throw new Error('模型权重自动下载已暂停，点击继续下载完成后即可使用。');
        }
        const mbSpeed = (status.download.speedBytesPerSec / 1048576).toFixed(1);
        const srcLabel = status.download.activeSourceName ? ` · ${status.download.activeSourceName}` : '';
        onStatus?.(`未检测到内置权重，正在自动多源断点补齐权重 ${status.download.percent.toFixed(1)}% (${mbSpeed} MB/s${srcLabel})…`);
        await new Promise<void>((resolve) => window.setTimeout(resolve, 1000));
        status = await getNanbeigeEngineStatus();
      }
    }

    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    if (status.serverState !== 'running') {
      onStatus?.('正在加载本地模型…');
      const started = await startNanbeigeServer();
      if (!started.ok || started.serverState !== 'running') {
        throw new Error(started.error || started.serverError || '推理服务无法启动，请检查可用内存。');
      }
      status = started;
    }
  }

  const isSimplePlate = mode !== 'edit' && Boolean(plateSpec(prompt));

  // Stage 1: Free-Input Requirement Decomposition (subject, sub-components, features, mm parameters)
  onStatus?.('① 正在分解用户建模需求（提取主体结构、子部件与尺寸特征）…');
  const decomposed = decomposeUserModelingRequest(partName ? `${partName} ${prompt}` : prompt, mode);

  // Stage 2: Sub-2ms Built-in Code Template Vault Retrieval & High-Speed Code Material Invocation
  let ragBundle: MechanicalRagBundle | null = null;
  if (config.enableVaultRag !== false && !isSimplePlate && mode !== 'edit') {
    onStatus?.('② 正在从内置 5700+ 代码模板库匹配并高速调取参数化代码材料…');
    const rawRag = retrieveMechanicalRagForPrompt(
      prompt,
      mode,
      3,
      decomposed.vaultQueries
    );
    // Guard against weak incidental RAG hits (e.g. generic custom-dimension L-bracket or open box matching a NEMA17 or breadboard tray with score < 16)
    const parsedInputDims = parseScadMarkdownSpec(prompt);
    const hasCustomBoxDims = Boolean(parsedInputDims.targetBoxMm);
    const minScore = hasCustomBoxDims ? 16 : 11.5;
    const filteredMaterials = rawRag.templateMaterials.filter((m) => m.score >= minScore);
    const filteredHits = rawRag.hits.filter((h) => h.score >= minScore);
    ragBundle =
      filteredMaterials.length === 0 && filteredHits.length === 0
        ? null
        : {
            ...rawRag,
            hits: filteredHits,
            templateMaterials: filteredMaterials,
            extractedKnowledgeText: filteredHits.length > 0 ? rawRag.extractedKnowledgeText : '',
            referenceTemplateCode: filteredMaterials.length > 0 ? rawRag.referenceTemplateCode : '',
            referenceTemplateTitle: filteredMaterials.length > 0 ? rawRag.referenceTemplateTitle : '',
          };
    if (ragBundle && ragBundle.templateMaterials.length > 0) {
      onMatchedTemplates?.(ragBundle.templateMaterials);
    }
  }

  // Stage 3: Pre-Generation Domestic Encyclopedia & Multi-Source Web Search Parameter Discovery
  const searchTarget = (decomposed.webQueries[0] || decomposed.coreSubject || '').trim();
  const canReusePrefetched = Boolean(
    preFetchedWebSearch &&
      preFetchedWebSearch.query &&
      searchTarget &&
      preFetchedWebSearch.query.trim().toLowerCase() === searchTarget.toLowerCase()
  );
  let webSearchUsed: PartWebSearchResult | null = canReusePrefetched ? preFetchedWebSearch || null : null;
  if (
    !webSearchUsed &&
    config.enableWebSearchBeforeGen !== false &&
    mode !== 'edit' &&
    !isSimplePlate &&
    status.hostAvailable
  ) {
    if (searchTarget.length >= 2) {
      onStatus?.(`③ 正在联网检索「${searchTarget.slice(0, 24)}」相关结构描述与标准参数…`);
      webSearchUsed = await searchPartSpecsOnline(searchTarget, { signal, fetchImpl });
    }
  }
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');

  // Stage 4: Automatic Synthesis of Unified Modeling Specification (`# 自动合成建模规格书`)
  onStatus?.('④ 正在自动汇总内置模板代码与检索参数，生成《建模规格书》…');
  const hwSpecsForSpec = retrieveHardwareSpecsForPrompt(prompt).slice(0, 3);
  const synthesizedSpec = synthesizeModelingSpecification({
    rawPrompt: prompt,
    mode,
    decomposed,
    ragBundle,
    hardwareSpecs: hwSpecsForSpec,
    webResult: webSearchUsed,
    isSimpleCenteredPlate: isSimplePlate,
  });
  onSynthesizedSpec?.(synthesizedSpec);

  const effectiveProfile = resolveEffectiveDesignProfile(config, prompt);
  const activeCtxSize = useRemoteOpenAi
    ? 32768
    : status.turbo?.ctxSize || status.hardware?.recommendedCtxSize || 8192;
  const cpu = !useRemoteOpenAi && (status.turbo?.gpuLayers === 0 || status.hardware?.accelMode === 'cpu');
  const measuredPromptTokPerSec = status.turbo?.lastPromptTokPerSec || 0;
  const compact =
    cpu &&
    (activeCtxSize < 8192 ||
      status.hardware?.hasAvx2 === false ||
      (measuredPromptTokPerSec > 0 && measuredPromptTokPerSec < 55));
  const hasMatchedVaultTemplate = Boolean(ragBundle && ragBundle.templateMaterials.length > 0);
  const systemPrompt = buildScadSystemPrompt(mode, effectiveProfile, prompt, compact, hasMatchedVaultTemplate);
  const rawWebSummary = webSearchUsed?.promptSummary || '';
  const request = {
    mode,
    prompt,
    profile: effectiveProfile,
    currentCode,
    compileError,
    partName,
    ragBundle,
    webSearchSummary: compact ? rawWebSummary.slice(0, 200) : rawWebSummary,
    synthesizedSpec,
  };
  let user = buildScadUserPrompt({ ...request, compact, maxExemplars: compact ? 0 : 1 });
  if (promptCost(systemPrompt) + promptCost(user.userPrompt) > activeCtxSize * 0.58) {
    user = buildScadUserPrompt({ ...request, compact: true, maxExemplars: 0, webSearchSummary: '' });
  }
  const { userPrompt: initialUserPrompt, matchedSpecTitles } = user;
  const messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: initialUserPrompt },
  ];

  const maxRepairs = config.autoRepairWithCompiler ? Math.max(0, Math.min(4, config.maxRepairRounds)) : 0;
  const enableTopologyAudit = config.enableTopologyAudit !== false;
  const allowedExtraFileNames = extraFiles.map((f) => f.file);

  let lastCode = '';
  let lastSummary = '';
  let lastRawText = '';
  let accumulatedThinking = '';
  let compilerVerified = false;
  let geometryVerified = false;
  let usedTemplateFallback = false;
  let compilerLog = '';
  let lastGeometryAudit: ScadGeometryAuditReport | null = null;
  let repairRoundsUsed = 0;

  // Monotonic quality checkpoint: never regress from a valid compiling 3D model to broken syntax on final repair
  let bestCompilingSnapshot: {
    code: string;
    summary: string;
    rawText: string;
    log: string;
    audit: ScadGeometryAuditReport | null;
    round: number;
  } | null = null;

  const topTemplateScore = ragBundle?.templateMaterials[0]?.score ?? 0;
  const baseTaskThinking = resolveTaskThinking({
    config,
    hw: status.hardware,
    useRemoteOpenAi,
    isSimplePlate,
    topTemplateScore,
    isMultiPartAssembly: decomposed.isMultiPartAssembly,
    mode,
    hasCompileError: Boolean(compileError.trim()),
  });
  let forceNoThinkingNext = false;
  let duplicateRetryUsed = false;
  let boostDiversityNext = false;
  let lastTurnTruncated = false;
  let anyTurnUsedThinking = false;
  const seen = new Set<string>();

  for (let attempt = 0; attempt <= maxRepairs; attempt++) {
    if (signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }

    const isRepair = attempt > 0;
    const available = activeCtxSize - 128 - messages.reduce((n, m) => n + promptCost(m.content), 0);
    if (available < 384) {
      if (isRepair) break;
      throw new Error('当前上下文不足以保留完整脚本，请精简需求或调大上下文。');
    }
    const useThinking = !forceNoThinkingNext && baseTaskThinking && available >= 1024;
    if (useThinking) anyTurnUsedThinking = true;
    forceNoThinkingNext = false;

    const useDiversityBoost = boostDiversityNext;
    boostDiversityNext = false;
    const maxTokens = Math.min(useThinking ? 6144 : 3584, available);
    const samplingTemperature = useDiversityBoost
      ? 0.38
      : useThinking
        ? 0.28
        : isRepair
          ? 0.16
          : 0.12;
    const samplingSeed = useDiversityBoost ? 42 + attempt + 17 : 42 + attempt;

    const tplCount = ragBundle?.templateMaterials.length || 0;
    const ragCount = (ragBundle?.hits.length || 0) + matchedSpecTitles.length;
    const webParamCount = webSearchUsed?.extractedParams?.length || 0;
    const knowledgeBadge =
      tplCount > 0 || ragCount > 0 || webParamCount > 0
        ? `（已合成规格书${tplCount > 0 ? ` · 调用 ${tplCount} 份模板代码` : ''}${webParamCount > 0 ? ` · ${webParamCount} 项联网参数` : ''}）`
        : '（已合成建模规格书）';

    onStatus?.(
      attempt === 0
        ? useRemoteOpenAi
          ? `⑤ 外部大模型 (${config.remoteModelName || 'OpenAI兼容'}) 已连接${knowledgeBadge}，正在深度推理生成代码…`
          : status.serverState === 'running'
            ? `⑤ 建模规格书已提交${knowledgeBadge}，AI 正在${useThinking ? '深度思考并' : '快速'}生成 OpenSCAD 代码…`
            : '正在按本机最佳硬件配置启动 llama-server 并加载 Nanbeige4.3-3B 权重…'
        : `正在执行第 ${attempt}/${maxRepairs} 轮编译器与三维拓扑深度闭环精修…`
    );

    const response = useRemoteOpenAi
      ? await fetchImpl('/api/ai/remote-chat', {
          method: 'POST',
          signal,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            apiUrl: config.remoteApiUrl,
            apiKey: config.remoteApiKey || '',
            payload: {
              model: config.remoteModelName || 'deepseek-chat',
              messages,
              temperature: samplingTemperature,
              max_tokens: maxTokens,
              stream: true,
            },
          }),
        })
      : await fetchImpl('/api/ai/chat', {
          method: 'POST',
          signal,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model: NANBEIGE_ENGINE_INFO.id,
            messages,
            seed: samplingSeed,
            temperature: samplingTemperature,
            top_p: 0.9,
            min_p: 0.06,
            top_k: 25,
            repeat_penalty: 1.05,
            max_tokens: maxTokens,
            cache_prompt: true,
            stream: true,
            timings_per_token: true,
            chat_template_kwargs: {
              enable_thinking: useThinking,
            },
          }),
        });

    if (!response.ok) {
      const errData = (await response.json().catch(() => ({}))) as { error?: { message?: string } | string };
      const msg =
        (typeof errData.error === 'string' ? errData.error : errData.error?.message) ||
        `推理服务返回错误 (${response.status})`;
      throw new Error(msg);
    }

    status.serverState = 'running';
    onStatus?.(
      attempt === 0
        ? useThinking
          ? '推理引擎已就绪 · 正在推演三维坐标与布尔特征…'
          : '推理引擎已就绪 · 正在极速输出参数化 OpenSCAD 代码…'
        : `第 ${attempt}/${maxRepairs} 轮精修连接就绪，正在输出修正后的 OpenSCAD 代码…`
    );

    let attemptCleanStream = '';
    let lastThinkStatusLen = 0;
    let lastCodeStatusLen = 0;
    const turnOut = await readNanbeigeSseStream(
      response,
      (chunk) => {
        attemptCleanStream += chunk;
        if (lastCodeStatusLen === 0 || attemptCleanStream.length - lastCodeStatusLen >= 48) {
          lastCodeStatusLen = attemptCleanStream.length;
          onStatus?.(
            attempt === 0
              ? `正在流式输出 OpenSCAD 参数化代码（已生成 ${attemptCleanStream.length} 字）…`
              : `正在流式输出第 ${attempt}/${maxRepairs} 轮精修代码（已生成 ${attemptCleanStream.length} 字）…`
          );
        }
        onDelta?.(chunk);
      },
      (tDelta, fullTurnThinking) => {
        if (
          lastCodeStatusLen === 0 &&
          (lastThinkStatusLen === 0 || fullTurnThinking.length - lastThinkStatusLen >= 32)
        ) {
          lastThinkStatusLen = fullTurnThinking.length;
          onStatus?.(
            attempt === 0
              ? `正在进行三维结构推理（已推理 ${fullTurnThinking.length} 字）…`
              : `正在分析第 ${attempt}/${maxRepairs} 轮几何/语法修复方案（已推理 ${fullTurnThinking.length} 字）…`
          );
        }
        const prefix = accumulatedThinking ? `${accumulatedThinking}\n\n--- 第 ${attempt} 轮精修思考 ---\n` : '';
        onThinkingDelta?.(tDelta, prefix + fullTurnThinking);
      },
      onSpeedUpdate
    );

    if (turnOut.thinkingText) {
      accumulatedThinking = accumulatedThinking
        ? `${accumulatedThinking}\n\n--- 第 ${attempt} 轮精修思考 ---\n${turnOut.thinkingText}`
        : turnOut.thinkingText;
    }

    lastTurnTruncated = Boolean(turnOut.truncated);
    lastRawText = turnOut.contentText || attemptCleanStream;
    lastCode = extractScadCode(lastRawText, mode, allowedExtraFileNames);
    lastSummary = lastRawText.includes('```') ? extractScadSummary(lastRawText) : '';
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    repairRoundsUsed = attempt;

    let repeatedSameDraft = false;
    if (lastCode && seen.has(lastCode)) {
      if (duplicateRetryUsed || attempt >= maxRepairs) break;
      duplicateRetryUsed = true;
      boostDiversityNext = true;
      repeatedSameDraft = true;
    }
    if (lastCode) seen.add(lastCode);

    const syntaxCheck = validateScadDraft(lastCode);
    let failureReason = '';

    if (!syntaxCheck.ok) {
      lastGeometryAudit = null;
      compilerLog = syntaxCheck.errors.join('\n');
      if (turnOut.truncated) {
        forceNoThinkingNext = true;
        failureReason =
          '上一轮输出因思考或注释过长触及长度上限被截断，导致代码块未闭合：\n' +
          syntaxCheck.errors.join('\n') +
          '\n请跳过冗长推导，直接输出紧凑完整且括号全部闭合的 ```openscad 代码块。';
      } else {
        failureReason = `前端 OpenSCAD 语法括号校验未通过：\n${syntaxCheck.errors.join('\n')}`;
      }
    } else {
      onStatus?.('正在调用本地原生 OpenSCAD Manifold 进程执行实测编译与三维连通拓扑审计…');
      const verifyOptions = {
        mode,
        prompt,
        profile: effectiveProfile,
        enableTopologyAudit,
        extraFiles,
        nativeOnly: !useRemoteOpenAi,
      };
      let check = await verifyWithOpenScadAndAuditTopology(lastCode, verifyOptions);
      if (
        check.geometryAudit?.dimensionMismatch &&
        (mode === 'scene' || mode === 'edit') &&
        config.autoRepairWithCompiler &&
        !signal?.aborted
      ) {
        const aligned = alignPlateCutter(lastCode, prompt);
        if (aligned) {
          onStatus?.('正在校正中心孔并验证贯穿情况…');
          const verified = await verifyWithOpenScadAndAuditTopology(aligned, verifyOptions);
          if (verified.compileSyntaxOk && verified.geometryAudit?.ok) {
            lastCode = aligned;
            lastSummary = '已校正中心孔位置并重新编译。';
            check = verified;
          }
        }
      }
      if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      compilerLog = check.fullLog || check.diagnosticMessage;
      lastGeometryAudit = check.geometryAudit;

      if (
        check.compileSyntaxOk &&
        (!bestCompilingSnapshot ||
          (check.geometryAudit?.issues.length ?? 0) <= (bestCompilingSnapshot.audit?.issues.length ?? 0))
      ) {
        // Save monotonic fallback whenever code compiles into a valid non-empty 3D solid
        bestCompilingSnapshot = {
          code: lastCode,
          summary: lastSummary,
          rawText: lastRawText,
          log: check.fullLog,
          audit: check.geometryAudit,
          round: attempt,
        };
      }

      if (check.tested && check.compileSyntaxOk && check.topologyOk) {
        compilerVerified = true;
        geometryVerified = check.geometryAudit ? Boolean(check.geometryAudit.ok) : true;
        repairRoundsUsed = attempt;
        break;
      }

      if (turnOut.truncated) {
        forceNoThinkingNext = true;
      }
      failureReason = check.diagnosticMessage;
    }

    repairRoundsUsed = attempt;
    if (attempt >= maxRepairs) break;
    onStatus?.(`正在启动第 ${attempt + 1} 轮规格书与拓扑闭环修复…`);

    const antiRepeatNote = repeatedSameDraft
      ? '【重要警告：你上一轮重复输出了与之前完全相同的代码，问题仍未消除！本轮必须实质性修改出错的尺寸变量、translate 坐标偏移或布尔层级，禁止原样输出！】\n'
      : '';
    const wrappedDraft = lastCode
      ? `\`\`\`openscad\n${lastCode.trim()}\n\`\`\``
      : lastRawText.slice(0, 1200);
    const repairFeedbackText = `${antiRepeatNote}${failureReason.slice(0, compact ? 520 : 1400)}\n请严格按建模规格书尺寸修复上述编译或几何拓扑问题，仅输出完整可编译的 \`\`\`openscad 代码块。`;

    // Prefer keeping messages[0] (STATIC_SCAD_SYSTEM_PROMPT) + messages[1] (initialUserPrompt) untouched
    // so `llama-server --cache-reuse` achieves 100% KV cache reuse across repair turns!
    const prefixPreservingCost =
      promptCost(messages[0].content) +
      promptCost(initialUserPrompt) +
      promptCost(wrappedDraft) +
      promptCost(repairFeedbackText);

    if (messages[1]?.content === initialUserPrompt && prefixPreservingCost <= activeCtxSize - 768) {
      messages.splice(
        2,
        messages.length - 2,
        { role: 'assistant', content: wrappedDraft },
        { role: 'user', content: repairFeedbackText }
      );
    } else {
      const primaryTplRef =
        !compact && ragBundle?.templateMaterials[0]
          ? `\n\n【内置验证母版代码参考（${ragBundle.templateMaterials[0].entry.name}）】\n\`\`\`openscad\n${ragBundle.templateMaterials[0].invokedCode.trim()}\n\`\`\``
          : '';
      const repairContextPrompt = isSimplePlate
        ? prompt.trim()
        : `${synthesizedSpec.compactRepairSpec}${primaryTplRef}`;
      messages.splice(
        1,
        messages.length - 1,
        { role: 'user', content: repairContextPrompt },
        { role: 'assistant', content: wrappedDraft },
        { role: 'user', content: repairFeedbackText }
      );
    }
  }

  if (!compilerVerified && bestCompilingSnapshot) {
    lastCode = bestCompilingSnapshot.code;
    lastSummary = bestCompilingSnapshot.summary;
    lastRawText = bestCompilingSnapshot.rawText;
    compilerLog = bestCompilingSnapshot.log;
    lastGeometryAudit = bestCompilingSnapshot.audit;
    compilerVerified = true;
    geometryVerified = Boolean(bestCompilingSnapshot.audit?.ok);
  }

  if (
    (!compilerVerified || !geometryVerified) &&
    mode !== 'edit' &&
    !decomposed.isMultiPartAssembly &&
    ragBundle?.templateMaterials[0] &&
    ragBundle.templateMaterials[0].score >= 16
  ) {
    // Safety net: if all LLM rounds failed to compile OR failed geometric/dimension audit on a high-confidence standard part,
    // verify & adopt the pre-adapted Manifold-verified built-in template code when it passes compilation and audit.
    const fallbackMat = ragBundle.templateMaterials[0];
    const fallbackCheck = await verifyWithOpenScadAndAuditTopology(fallbackMat.invokedCode, {
      mode,
      prompt,
      profile: effectiveProfile,
      enableTopologyAudit,
      extraFiles,
      nativeOnly: !useRemoteOpenAi,
    });
    const fallbackGeomOk =
      fallbackCheck.compileSyntaxOk &&
      fallbackCheck.topologyOk &&
      (!fallbackCheck.geometryAudit || fallbackCheck.geometryAudit.ok);
    if (fallbackGeomOk || (!compilerVerified && fallbackCheck.compileSyntaxOk)) {
      lastCode = fallbackMat.invokedCode;
      lastSummary = `已启用内置水密参数模板「${fallbackMat.entry.name}」高速兜底保障编译与几何尺寸达标。`;
      compilerLog = fallbackCheck.fullLog;
      lastGeometryAudit = fallbackCheck.geometryAudit;
      compilerVerified = true;
      geometryVerified = fallbackGeomOk;
      usedTemplateFallback = true;
    }
  }

  if (!lastCode && lastTurnTruncated) {
    throw new Error('模型输出已达长度上限，请缩短需求或增加上下文。');
  }

  const refreshedStatus = useRemoteOpenAi ? status : await getNanbeigeEngineStatus();
  const accelTag = useRemoteOpenAi
    ? '云端/远程API'
    : refreshedStatus.turbo?.tierBadge ||
      refreshedStatus.hardware?.accelLabel ||
      '本地离线引擎';
  const modeTag = anyTurnUsedThinking || useRemoteOpenAi
    ? '深度思考'
    : '快速直出';
  const profileShort = SCAD_DESIGN_PROFILES[effectiveProfile]?.shortLabel || '3D打印件';
  const modelDisplay = useRemoteOpenAi
    ? config.remoteModelName || 'OpenAI-Compatible'
    : 'Nanbeige4.3-3B';

  return {
    code: lastCode,
    summary: lastSummary,
    thinkingText: accumulatedThinking,
    rawText: lastRawText,
    engineLabel: `${modelDisplay} (${accelTag} · ${profileShort} · ${modeTag})`,
    validation: validateScadDraft(lastCode),
    compilerVerified,
    geometryVerified,
    usedTemplateFallback,
    repairRoundsUsed,
    compilerLog,
    geometryAudit: lastGeometryAudit,
    effectiveProfile,
    matchedHardwareSpecs: matchedSpecTitles,
    matchedVaultParts: ragBundle ? ragBundle.hits.map((h) => h.entry) : [],
    matchedTemplateMaterials: ragBundle ? ragBundle.templateMaterials : [],
    matchedLibraryNames: ragBundle ? ragBundle.libraries.map((l) => l.name) : [],
    webSearchUsed,
    synthesizedSpec,
  };
}
