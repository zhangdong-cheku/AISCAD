import { decodeBase64Bytes, encodeBase64Bytes } from '../engine/wokwiInterop';
import { APP_VERSION } from './appVersion';
import type { ScadFile } from './openscadEngine';

export interface HostAboutPayload {
  productName: string;
  productNameZh: string;
  productNameEn: string;
  version: string;
  fileVersion: string;
  buildId: string;
  commit: string;
  tagline: string;
  publisher: string;
  publisherOrg: string;
  publisherStudio: string;
  websiteLabel: string;
  websiteUrl: string;
  legacyLineage: string;
  copyright: string;
  osSummary: string;
  dotnetSummary: string;
  isWin7Or8CompatMode: boolean;
  nativeEngineFilePresent: boolean;
  nativeEngineCompatible: boolean;
  nativeEngineReason: string;
  localAiCompatible: boolean;
  localAiReason: string;
  fixedWebView2Dir: string;
  missingWin7Updates: string[];
  totalRamMB: number;
  availRamMB: number;
  cpuThreads: number;
  isLowMemoryHost: boolean;
  maxMeshBytes: number;
  engineVersion: string;
  engineAttribution: string;
  physicsSummary: string;
  aiSummary: string;
  safeMode: boolean;
  safeModeReason: string;
  thirdPartyNoticesExists: boolean;
  dataDir: string;
  diskFreeMB: number;
}

export interface HostFeatureFlags {
  channel: 'stable' | 'beta' | 'labs';
  editor: boolean;
  customizer: boolean;
  scadzAssembly: boolean;
  scadConverter: boolean;
  autosave: boolean;
  partsLibrary: boolean;
  physicsSim: boolean;
  mujocoTransmission: boolean;
  curriculum: boolean;
  localAi: boolean;
  remoteAi: boolean;
  labsEnabled: boolean;
  fem: boolean;
  partWebSearch: boolean;
  wokwi: boolean;
  glbToScad: boolean;
  legacyOpenScadGui: boolean;
  devtools: boolean;
  safeMode?: boolean;
}

export interface DesktopHostStatus {
  available: boolean;
  productName: string;
  version: string;
  engineReady: boolean;
  engineVersion: string;
  initialFile: string;
  cliScadPrefix?: string;
  cliColorScheme?: string;
  cliProjection?: string;
  appRoot: string;
  runtime: string;
  safeMode: boolean;
  uiLanguagePref?: 'auto' | 'zh' | 'en';
  effectiveUiLanguage?: 'zh' | 'en';
  systemLocale?: string;
  maxMeshBytes: number;
  about?: HostAboutPayload;
  features: HostFeatureFlags;
}

export interface DesktopFileResult {
  ok: boolean;
  cancelled?: boolean;
  path?: string;
  fileName?: string;
  bytes?: Uint8Array;
  error?: string;
}

export interface NativeRenderResult {
  ok: boolean;
  stl?: ArrayBuffer;
  triangles?: number;
  peakMemoryMB?: number;
  cancelled?: boolean;
  hitMemoryLimit?: boolean;
  /** Host admission control rejected the job (overloaded); retryable, never fall back to UI-thread WASM. */
  busy?: boolean;
  /** Client-side deadline expired; the host job has been asked to cancel. */
  timedOut?: boolean;
  log: string;
  elapsedMs: number;
}

export interface NativeExportResult {
  ok: boolean;
  bytes?: Uint8Array;
  cancelled?: boolean;
  hitMemoryLimit?: boolean;
  busy?: boolean;
  timedOut?: boolean;
  log: string;
}

export interface NativeRenderProgress {
  ok: boolean;
  found: boolean;
  running: boolean;
  jobId: string;
  elapsedMs: number;
  stage: string;
  peakMemoryMB: number;
  queued?: boolean;
  queuePosition?: number;
}

export interface OfficialExampleGroup {
  group: string;
  files: Array<{ name: string; path: string }>;
}

export interface AutosaveSnapshot {
  exists: boolean;
  bytes?: Uint8Array;
  originalPath?: string;
  openedFile?: string;
  title?: string;
  savedAt?: string;
  tempPath?: string;
}

export const DEFAULT_FEATURE_FLAGS: HostFeatureFlags = {
  channel: 'beta',
  editor: true,
  customizer: true,
  scadzAssembly: true,
  scadConverter: true,
  autosave: true,
  partsLibrary: true,
  physicsSim: true,
  mujocoTransmission: true,
  curriculum: true,
  localAi: true,
  remoteAi: true,
  labsEnabled: true,
  fem: true,
  partWebSearch: true,
  wokwi: false,
  glbToScad: true,
  legacyOpenScadGui: false,
  devtools: false,
};

const BROWSER_AUTOSAVE_KEY = 'aiscad-autosave-recovery-v1';
const LEGACY_BROWSER_AUTOSAVE_KEY = 'oscad-autosave-recovery-v1';

let cachedStatus: DesktopHostStatus | null = null;
let statusPromise: Promise<DesktopHostStatus> | null = null;

export const VIRTUAL_APP_ORIGIN = 'https://aiscad.local';
export const VIRTUAL_API_ORIGIN = 'https://api.aiscad.local';

interface WebView2MessageBridge {
  postMessage(message: string): void;
  addEventListener(type: 'message', listener: (ev: MessageEvent) => void): void;
  removeEventListener(type: 'message', listener: (ev: MessageEvent) => void): void;
}

export function getWebView2Bridge(): WebView2MessageBridge | null {
  if (typeof window === 'undefined') return null;
  const w = window as Window & { chrome?: { webview?: WebView2MessageBridge } };
  return w.chrome?.webview ?? null;
}

export function isInProcDesktopHost(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as Window & { __AISCAD_INPROC__?: boolean };
  return (
    Boolean(w.__AISCAD_INPROC__) ||
    Boolean(getWebView2Bridge()) ||
    window.location.origin === VIRTUAL_APP_ORIGIN
  );
}

export function resolveHostApiUrl(url: string): string {
  if (!isInProcDesktopHost()) return url;
  if (url.startsWith('/api/')) return `${VIRTUAL_API_ORIGIN}${url}`;
  if (url.startsWith(`${VIRTUAL_APP_ORIGIN}/api/`)) {
    return `${VIRTUAL_API_ORIGIN}${url.slice(VIRTUAL_APP_ORIGIN.length)}`;
  }
  return url;
}

let aiStreamSeq = 0;

export function streamHostAiViaWebMessage(
  path: string,
  bodyText: string,
  signal?: AbortSignal | null
): Promise<Response> {
  const bridge = getWebView2Bridge();
  if (!bridge) {
    return fetch(resolveHostApiUrl(path), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: bodyText,
      signal: signal ?? undefined,
    });
  }

  if (signal?.aborted) {
    return Promise.reject(new DOMException('Aborted', 'AbortError'));
  }

  const streamId = `ais-${++aiStreamSeq}-${Date.now().toString(36)}`;
  return new Promise<Response>((resolve, reject) => {
    let settledHeader = false;
    let closed = false;
    let streamCtrl: ReadableStreamDefaultController<Uint8Array> | null = null;

    const cleanup = () => {
      if (closed) return;
      closed = true;
      bridge.removeEventListener('message', onMessage);
      signal?.removeEventListener('abort', onAbort);
    };

    const onAbort = () => {
      try {
        bridge.postMessage(JSON.stringify({ __aiscad: 'ai-stream-abort', streamId }));
      } catch {
        // ignore
      }
      cleanup();
      const abortErr = new DOMException('Aborted', 'AbortError');
      if (!settledHeader) {
        reject(abortErr);
      } else {
        try {
          streamCtrl?.error(abortErr);
        } catch {
          // ignore
        }
      }
    };

    const readable = new ReadableStream<Uint8Array>({
      start(controller) {
        streamCtrl = controller;
      },
      cancel() {
        try {
          bridge.postMessage(JSON.stringify({ __aiscad: 'ai-stream-abort', streamId }));
        } catch {
          // ignore
        }
        cleanup();
      },
    });

    function onMessage(ev: MessageEvent): void {
      const raw = ev.data;
      const msg = (typeof raw === 'string' ? (() => { try { return JSON.parse(raw); } catch { return null; } })() : raw) as {
        __aiscadStream?: string;
        event?: 'start' | 'chunk' | 'end' | 'error';
        status?: number;
        contentType?: string;
        b64?: string;
        message?: string;
      } | null;
      if (!msg || msg.__aiscadStream !== streamId) return;

      if (msg.event === 'start') {
        if (settledHeader) return;
        settledHeader = true;
        resolve(
          new Response(readable, {
            status: msg.status || 200,
            headers: {
              'Content-Type': msg.contentType || 'text/event-stream; charset=utf-8',
            },
          })
        );
        return;
      }

      if (msg.event === 'chunk') {
        if (msg.b64 && streamCtrl) {
          try {
            streamCtrl.enqueue(decodeBase64Bytes(msg.b64));
          } catch {
            // stream already closed
          }
        }
        return;
      }

      if (msg.event === 'error') {
        cleanup();
        const err = new Error(msg.message || 'AI 流式连接中断');
        if (!settledHeader) {
          settledHeader = true;
          reject(err);
        } else {
          try {
            streamCtrl?.error(err);
          } catch {
            // ignore
          }
        }
        return;
      }

      if (msg.event === 'end') {
        cleanup();
        if (!settledHeader) {
          settledHeader = true;
          resolve(new Response('', { status: 200 }));
        }
        try {
          streamCtrl?.close();
        } catch {
          // ignore
        }
      }
    }

    bridge.addEventListener('message', onMessage);
    signal?.addEventListener('abort', onAbort, { once: true });

    try {
      bridge.postMessage(
        JSON.stringify({
          __aiscad: 'ai-stream-start',
          streamId,
          path,
          body: bodyText || '{}',
        })
      );
    } catch (err) {
      cleanup();
      reject(err instanceof Error ? err : new Error(String(err)));
    }
  });
}

const HOST_BUSY_MAX_RETRIES = 3;
const NATIVE_RENDER_CLIENT_TIMEOUT_MS = 160_000;
const HOST_BUSY_MESSAGE = '后台建模任务繁忙（队列已满），请稍后重试。';

function sleepAbortable(ms: number, signal?: AbortSignal | null): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }
    const onAbort = () => {
      window.clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    const timer = window.setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

async function readJsonSafe<T>(resp: Response): Promise<T | null> {
  try {
    return (await resp.json()) as T;
  } catch {
    return null;
  }
}

/**
 * In-process host call over WebView2 virtual host (`https://api.aiscad.local/api/*`).
 * Transparently retries the host's explicit backpressure signal (503 + Retry-After) with
 * jittered linear backoff, so short load spikes don't surface as errors or trigger WASM fallbacks.
 */
export async function hostFetch(input: string, init?: RequestInit): Promise<Response> {
  const targetUrl = resolveHostApiUrl(input);
  const headers = new Headers(init?.headers);
  if (!headers.has('X-AISCAD-Client')) {
    headers.set('X-AISCAD-Client', '1');
  }
  const mergedInit: RequestInit = { ...init, headers };
  // Bodies that can be re-sent verbatim are retried on explicit 503 backpressure.
  const retryable =
    mergedInit.body === undefined ||
    mergedInit.body === null ||
    typeof mergedInit.body === 'string' ||
    mergedInit.body instanceof Uint8Array ||
    mergedInit.body instanceof ArrayBuffer;
  for (let attempt = 0; ; attempt++) {
    const resp = await fetch(targetUrl, mergedInit);
    if (resp.status !== 503 || !retryable || attempt >= HOST_BUSY_MAX_RETRIES) return resp;
    const retryAfter = resp.headers.get('Retry-After');
    if (retryAfter === null) return resp; // a real 503 from an endpoint, not backpressure
    const sec = Number(retryAfter);
    const baseMs = Number.isFinite(sec) && sec > 0 ? Math.min(sec, 5) * 1000 : 1000;
    const delayMs = Math.round(baseMs * (attempt + 1) * (0.75 + Math.random() * 0.5));
    try {
      await resp.body?.cancel();
    } catch {
      // ignore
    }
    await sleepAbortable(delayMs, init?.signal);
  }
}

export async function getDesktopHostStatus(forceRefresh = false): Promise<DesktopHostStatus> {
  if (cachedStatus && !forceRefresh) return cachedStatus;
  if (statusPromise && !forceRefresh) return statusPromise;

  statusPromise = (async () => {
    try {
      const resp = await hostFetch('/api/status', { cache: 'no-store' });
      if (!resp.ok) throw new Error('no host api');
      const data = (await resp.json()) as Partial<DesktopHostStatus>;
      cachedStatus = {
        available: true,
        productName: data.productName || 'AISCAD',
        version: data.version || APP_VERSION,
        engineReady: Boolean(data.engineReady),
        engineVersion: data.engineVersion || 'OpenSCAD 2026',
        initialFile: data.initialFile || '',
        cliScadPrefix: data.cliScadPrefix || '',
        cliColorScheme: data.cliColorScheme || '',
        cliProjection: data.cliProjection || '',
        appRoot: data.appRoot || '',
        runtime: data.runtime || '.NET Framework 4.0',
        safeMode: Boolean(data.safeMode),
        maxMeshBytes: Number(data.maxMeshBytes) || 160 * 1024 * 1024,
        about: data.about,
        features: { ...DEFAULT_FEATURE_FLAGS, ...(data.features || {}) },
      };
      return cachedStatus;
    } catch {
      cachedStatus = {
        available: false,
        productName: 'AISCAD',
        version: APP_VERSION,
        engineReady: false,
        engineVersion: '',
        initialFile: '',
        appRoot: '',
        runtime: 'Browser (WASM)',
        safeMode: false,
        maxMeshBytes: 120 * 1024 * 1024,
        features: { ...DEFAULT_FEATURE_FLAGS, localAi: false },
      };
      return cachedStatus;
    } finally {
      statusPromise = null;
    }
  })();

  return statusPromise;
}

export async function updateHostFeatureFlags(patch: Partial<HostFeatureFlags>): Promise<HostFeatureFlags> {
  const current = await getDesktopHostStatus();
  if (!current.available) {
    const next = { ...current.features, ...patch };
    cachedStatus = { ...current, features: next };
    return next;
  }
  try {
    const resp = await hostFetch('/api/features/update', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    const data = (await resp.json()) as { ok?: boolean; features?: Partial<HostFeatureFlags> };
    const next = { ...DEFAULT_FEATURE_FLAGS, ...current.features, ...(data.features || patch) };
    cachedStatus = { ...current, features: next };
    return next;
  } catch {
    return current.features;
  }
}

export async function sendWatchdogHeartbeat(): Promise<void> {
  if (!isInProcDesktopHost()) return;
  const bridge = getWebView2Bridge();
  if (bridge) {
    try {
      bridge.postMessage('ping');
      return;
    } catch {
      // fall through
    }
  }
  try {
    await hostFetch('/api/watchdog/ping', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
      keepalive: true,
    });
  } catch {
    // ignore transient host busy
  }
}

export async function openWhitelistedExternalUrl(url: string): Promise<boolean> {
  const status = await getDesktopHostStatus();
  if (status.available) {
    try {
      const resp = await hostFetch('/api/system/open-url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url }),
      });
      if (resp.ok) return true;
    } catch {
      // fall through
    }
  }
  if (typeof window !== 'undefined') {
    window.open(url, '_blank', 'noopener,noreferrer');
    return true;
  }
  return false;
}

export async function openHostDataDir(): Promise<{ ok: boolean; path?: string; error?: string }> {
  try {
    const resp = await hostFetch('/api/system/open-data-dir', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });
    return (await resp.json()) as { ok: boolean; path?: string; error?: string };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export async function fetchThirdPartyLicenses(): Promise<{ ok: boolean; path?: string; content: string }> {
  try {
    const resp = await hostFetch('/api/about/licenses', { cache: 'no-store' });
    if (resp.ok) {
      const data = (await resp.json()) as { ok?: boolean; path?: string; content?: string };
      if (data.content) {
        return { ok: true, path: data.path, content: data.content };
      }
    }
  } catch {
    // fallback text when running pure browser mode
  }
  return {
    ok: true,
    content:
      `AISCAD ${APP_VERSION} — 第三方开源许可摘要\n` +
      '出品：墨刻具身工场 · 张工的车库 (https://mooc2.ai)\n\n' +
      '• OpenSCAD 几何求值引擎 (openscad.com / openscad.wasm): GPL-2.0+ (非官方背书分发，源码可自 https://github.com/openscad/openscad 或联系 MOOC2.AI 获取)\n' +
      '• Manifold 布尔内核: Apache-2.0\n' +
      '• BOSL2 标准库: BSD-2-Clause | MCAD 库: LGPL-2.1 | Liberation 字体: OFL-1.1\n' +
      '• MuJoCo 4.1.0 & Dimforge Rapier 0.21: Apache-2.0\n' +
      '• Three.js, Monaco Editor, React, llama.cpp/ggml: MIT License\n' +
      '• Polyfork 低多边形零件集: CC BY 4.0\n' +
      '完整许可全文见安装目录 THIRD_PARTY_NOTICES.txt。',
  };
}

export async function fetchOrExportDiagnosticReport(
  frontendNote: string,
  exportZip = false
): Promise<{ ok: boolean; report: string; savedPath?: string; cancelled?: boolean }> {
  const status = await getDesktopHostStatus();
  if (status.available) {
    try {
      const resp = await hostFetch('/api/about/diagnostic', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ frontendNote, exportZip }),
      });
      if (resp.ok) {
        const data = (await resp.json()) as {
          ok?: boolean;
          report?: string;
          savedPath?: string;
          cancelled?: boolean;
        };
        return {
          ok: Boolean(data.ok),
          report: data.report || frontendNote,
          savedPath: data.savedPath,
          cancelled: data.cancelled,
        };
      }
    } catch {
      // fall through
    }
  }
  return {
    ok: true,
    report: `=== AISCAD ${APP_VERSION} 浏览器诊断摘要 ===\n时间: ${new Date().toISOString()}\n${frontendNote}`,
  };
}

export function subscribeHostExternalOpenFile(onOpenPath: (filePath: string) => void): () => void {
  const bridge = getWebView2Bridge();
  if (!bridge) return () => undefined;
  const listener = (ev: MessageEvent) => {
    try {
      const raw = ev.data;
      const msg = typeof raw === 'string' ? JSON.parse(raw) : raw;
      if (msg && msg.__aiscadHost === 'open-file' && typeof msg.path === 'string' && msg.path.trim()) {
        onOpenPath(msg.path.trim());
      }
    } catch {
      // ignore unrelated messages
    }
  };
  bridge.addEventListener('message', listener);
  return () => bridge.removeEventListener('message', listener);
}

export async function readHostFileByPath(filePath: string): Promise<DesktopFileResult> {
  try {
    const qs = `mode=binary&path=${encodeURIComponent(filePath)}`;
    const resp = await hostFetch(`/api/file/read?${qs}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream' },
    });
    const ct = resp.headers.get('Content-Type') || '';
    if (ct.includes('application/json')) {
      const data = (await resp.json()) as {
        ok?: boolean;
        path?: string;
        fileName?: string;
        base64?: string;
        error?: string;
      };
      if (!resp.ok || !data.ok || !data.base64) {
        return { ok: false, error: data.error || '读取文件失败' };
      }
      return {
        ok: true,
        path: data.path,
        fileName: data.fileName,
        bytes: decodeBase64Bytes(data.base64),
      };
    }
    if (!resp.ok) {
      return { ok: false, error: `读取文件失败 (HTTP ${resp.status})` };
    }
    const rawPathHdr = resp.headers.get('X-AISCAD-Path');
    const rawNameHdr = resp.headers.get('X-AISCAD-FileName');
    const buf = await resp.arrayBuffer();
    return {
      ok: true,
      path: rawPathHdr ? decodeURIComponent(rawPathHdr) : filePath,
      fileName: rawNameHdr ? decodeURIComponent(rawNameHdr) : filePath.split(/[\\/]/).pop() || 'project.scadz',
      bytes: new Uint8Array(buf),
    };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export async function openHostFileDialog(filter?: string): Promise<DesktopFileResult> {
  try {
    const resp = await hostFetch('/api/file/open-dialog', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        filter:
          filter ||
          'AISCAD 项目与 OpenSCAD 脚本 (*.scadz;*.scad;*.csg)|*.scadz;*.scad;*.csg|AISCAD 单文件项目 (*.scadz)|*.scadz|OpenSCAD 脚本 (*.scad;*.csg)|*.scad;*.csg|旧版工程 (*.cad.json;*.json)|*.cad.json;*.json|所有文件 (*.*)|*.*',
      }),
    });
    const data = (await resp.json()) as {
      ok?: boolean;
      cancelled?: boolean;
      path?: string;
      fileName?: string;
      base64?: string;
      error?: string;
    };
    if (data.cancelled) return { ok: false, cancelled: true };
    if (!resp.ok || !data.ok || !data.base64) {
      return { ok: false, error: data.error || '打开文件失败' };
    }
    return {
      ok: true,
      path: data.path,
      fileName: data.fileName,
      bytes: decodeBase64Bytes(data.base64),
    };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export async function saveHostFile(
  bytes: Uint8Array,
  options: {
    path?: string | null;
    suggestedName: string;
    filter: string;
    saveAs?: boolean;
  }
): Promise<DesktopFileResult> {
  try {
    const targetPath = options.saveAs ? '' : options.path || '';
    const qs =
      `mode=binary&path=${encodeURIComponent(targetPath)}` +
      `&suggestedName=${encodeURIComponent(options.suggestedName)}` +
      `&filter=${encodeURIComponent(options.filter)}`;
    const bodyBuf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    const resp = await hostFetch(`/api/file/save?${qs}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: bodyBuf,
    });
    const data = (await resp.json()) as {
      ok?: boolean;
      cancelled?: boolean;
      path?: string;
      fileName?: string;
      error?: string;
    };
    if (data.cancelled) return { ok: false, cancelled: true };
    if (!resp.ok || !data.ok) {
      return { ok: false, error: data.error || '保存文件失败' };
    }
    return { ok: true, path: data.path, fileName: data.fileName };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export async function cancelNativeRender(jobId?: string): Promise<boolean> {
  const host = await getDesktopHostStatus();
  if (!host.available) return false;
  try {
    const resp = await hostFetch('/api/openscad/cancel', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jobId: jobId || '' }),
    });
    return resp.ok;
  } catch {
    return false;
  }
}

export async function getNativeRenderProgress(jobId?: string): Promise<NativeRenderProgress | null> {
  const host = await getDesktopHostStatus();
  if (!host.available || !host.engineReady) return null;
  try {
    const resp = await hostFetch('/api/openscad/progress', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jobId: jobId || '' }),
    });
    if (!resp.ok) return null;
    return (await resp.json()) as NativeRenderProgress;
  } catch {
    return null;
  }
}

export async function renderWithNativeEngine(
  code: string,
  extraFiles: ScadFile[],
  options?: {
    extraDefines?: Record<string, string | number | boolean>;
    jobId?: string;
    signal?: AbortSignal;
  }
): Promise<NativeRenderResult | null> {
  const host = await getDesktopHostStatus();
  if (!host.available || !host.engineReady) return null;

  const jobId = options?.jobId || `job-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  const ctrl = new AbortController();
  let timedOut = false;
  const timer = window.setTimeout(() => {
    // Client deadline: also stop the host-side job, otherwise the orphaned render keeps a
    // native engine slot busy while the UI has already given up on it.
    timedOut = true;
    ctrl.abort();
    void cancelNativeRender(jobId);
  }, NATIVE_RENDER_CLIENT_TIMEOUT_MS);
  const onExternalAbort = () => {
    ctrl.abort();
    void cancelNativeRender(jobId);
  };
  if (options?.signal) {
    if (options.signal.aborted) {
      window.clearTimeout(timer);
      return { ok: false, cancelled: true, log: '已取消当前三维渲染任务。', elapsedMs: 0 };
    }
    options.signal.addEventListener('abort', onExternalAbort, { once: true });
  }

  try {
    const resp = await hostFetch('/api/openscad/render', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        code,
        extraFiles,
        defines: options?.extraDefines ?? {},
        jobId,
        binaryBlob: true,
      }),
      signal: ctrl.signal,
    });
    const data = await readJsonSafe<{
      ok?: boolean;
      busy?: boolean;
      blobUrl?: string;
      base64?: string;
      triangles?: number;
      peakMemoryMB?: number;
      cancelled?: boolean;
      hitMemoryLimit?: boolean;
      log?: string;
      elapsedMs?: number;
    }>(resp);
    if (resp.status === 503 || data?.busy) {
      return { ok: false, busy: true, log: data?.log || HOST_BUSY_MESSAGE, elapsedMs: data?.elapsedMs ?? 0 };
    }
    if (!data) {
      return { ok: false, log: `本地宿主返回了无法解析的响应（HTTP ${resp.status}）`, elapsedMs: 0 };
    }
    if (!data.ok) {
      return {
        ok: false,
        cancelled: Boolean(data.cancelled),
        hitMemoryLimit: Boolean(data.hitMemoryLimit),
        peakMemoryMB: data.peakMemoryMB,
        log: data.log || (data.cancelled ? '已取消当前三维渲染任务。' : '原生几何引擎渲染失败'),
        elapsedMs: data.elapsedMs ?? 0,
      };
    }

    let stl: ArrayBuffer;
    if (data.blobUrl) {
      const blobResp = await hostFetch(data.blobUrl, { signal: ctrl.signal, cache: 'no-store' });
      if (!blobResp.ok) {
        return {
          ok: false,
          log: '读取渲染网格二进制流失败',
          elapsedMs: data.elapsedMs ?? 0,
        };
      }
      stl = await blobResp.arrayBuffer();
    } else if (data.base64) {
      const bytes = decodeBase64Bytes(data.base64);
      stl = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    } else {
      return {
        ok: false,
        log: data.log || '原生几何引擎未返回网格数据',
        elapsedMs: data.elapsedMs ?? 0,
      };
    }

    return {
      ok: true,
      stl,
      triangles: data.triangles,
      peakMemoryMB: data.peakMemoryMB,
      log: data.log || '',
      elapsedMs: data.elapsedMs ?? 0,
    };
  } catch {
    if (options?.signal?.aborted) {
      return { ok: false, cancelled: true, log: '已取消当前三维渲染任务。', elapsedMs: 0 };
    }
    if (timedOut) {
      // Never fall back to a UI-thread WASM render for a model that already exhausted the native budget.
      return {
        ok: false,
        timedOut: true,
        log: '原生几何引擎渲染超时，已中止。可尝试降低 $fn、简化 minkowski/hull 或拆分零件后重试。',
        elapsedMs: NATIVE_RENDER_CLIENT_TIMEOUT_MS,
      };
    }
    return null;
  } finally {
    window.clearTimeout(timer);
    if (options?.signal) {
      options.signal.removeEventListener('abort', onExternalAbort);
    }
  }
}

export async function exportWithNativeEngine(
  code: string,
  extraFiles: ScadFile[],
  format: string,
  options?: { jobId?: string; signal?: AbortSignal }
): Promise<NativeExportResult | null> {
  const host = await getDesktopHostStatus();
  if (!host.available || !host.engineReady) return null;

  const jobId = options?.jobId || `exp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  const ctrl = new AbortController();
  let timedOut = false;
  const timer = window.setTimeout(() => {
    timedOut = true;
    ctrl.abort();
    void cancelNativeRender(jobId);
  }, NATIVE_RENDER_CLIENT_TIMEOUT_MS);
  const onExternalAbort = () => {
    ctrl.abort();
    void cancelNativeRender(jobId);
  };
  if (options?.signal) {
    options.signal.addEventListener('abort', onExternalAbort, { once: true });
  }

  try {
    const resp = await hostFetch('/api/openscad/export', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code, extraFiles, format, jobId, binaryBlob: true }),
      signal: ctrl.signal,
    });
    const data = await readJsonSafe<{
      ok?: boolean;
      busy?: boolean;
      blobUrl?: string;
      base64?: string;
      cancelled?: boolean;
      hitMemoryLimit?: boolean;
      log?: string;
    }>(resp);
    if (resp.status === 503 || data?.busy) {
      return { ok: false, busy: true, log: data?.log || HOST_BUSY_MESSAGE };
    }
    if (!data) {
      return { ok: false, log: `本地宿主返回了无法解析的响应（HTTP ${resp.status}）` };
    }
    if (!data.ok) {
      return {
        ok: false,
        cancelled: Boolean(data.cancelled),
        hitMemoryLimit: Boolean(data.hitMemoryLimit),
        log: data.log || `原生导出 .${format} 失败`,
      };
    }
    if (data.blobUrl) {
      const blobResp = await hostFetch(data.blobUrl, { signal: ctrl.signal, cache: 'no-store' });
      if (!blobResp.ok) {
        return { ok: false, log: `读取导出文件 .${format} 二进制流失败` };
      }
      const buf = await blobResp.arrayBuffer();
      return { ok: true, bytes: new Uint8Array(buf), log: data.log || '' };
    }
    if (data.base64) {
      return { ok: true, bytes: decodeBase64Bytes(data.base64), log: data.log || '' };
    }
    return { ok: false, log: data.log || `原生导出 .${format} 为空` };
  } catch {
    if (options?.signal?.aborted) {
      return { ok: false, cancelled: true, log: '已取消导出任务。' };
    }
    if (timedOut) {
      return { ok: false, timedOut: true, log: `原生导出 .${format} 超时，已中止。` };
    }
    return null;
  } finally {
    window.clearTimeout(timer);
    if (options?.signal) {
      options.signal.removeEventListener('abort', onExternalAbort);
    }
  }
}

export async function listOfficialExamples(): Promise<OfficialExampleGroup[]> {
  try {
    const resp = await hostFetch('/api/openscad/examples', { cache: 'no-store' });
    if (!resp.ok) return [];
    const data = (await resp.json()) as { groups?: OfficialExampleGroup[] };
    return Array.isArray(data.groups) ? data.groups : [];
  } catch {
    return [];
  }
}

export async function registerScadzAssociation(): Promise<{ ok: boolean; message: string }> {
  try {
    const resp = await hostFetch('/api/system/associate', { method: 'POST' });
    const data = (await resp.json()) as { ok?: boolean; message?: string };
    return { ok: Boolean(data.ok), message: data.message || '' };
  } catch {
    return { ok: false, message: '仅在 AISCAD 桌面程序中支持注册文件关联。' };
  }
}

export async function createDesktopShortcut(): Promise<{ ok: boolean; message: string }> {
  try {
    const resp = await hostFetch('/api/system/shortcut', { method: 'POST' });
    const data = (await resp.json()) as { ok?: boolean; message?: string };
    return { ok: Boolean(data.ok), message: data.message || '' };
  } catch {
    return { ok: false, message: '仅在 AISCAD 桌面程序中支持创建桌面快捷方式。' };
  }
}

export async function openOfficialOpenScadGui(code?: string): Promise<{ ok: boolean; message: string }> {
  try {
    const resp = await hostFetch('/api/openscad/gui', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: code || '' }),
    });
    const data = (await resp.json()) as { ok?: boolean; message?: string };
    return { ok: Boolean(data.ok), message: data.message || '' };
  } catch {
    return { ok: false, message: '未连接到本地宿主程序。' };
  }
}

export async function exitDesktopApp(): Promise<boolean> {
  try {
    const resp = await hostFetch('/api/app/exit', { method: 'POST' });
    return resp.ok;
  } catch {
    return false;
  }
}

export async function writeHostAutosave(
  bytes: Uint8Array,
  meta: {
    originalPath: string;
    openedFile: string;
    title: string;
    savedAt: string;
  }
): Promise<boolean> {
  const host = await getDesktopHostStatus();
  if (host.available) {
    try {
      const qs =
        `mode=binary&originalPath=${encodeURIComponent(meta.originalPath)}` +
        `&openedFile=${encodeURIComponent(meta.openedFile)}` +
        `&title=${encodeURIComponent(meta.title)}` +
        `&savedAt=${encodeURIComponent(meta.savedAt)}`;
      const bodyBuf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
      const resp = await hostFetch(`/api/autosave/write?${qs}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/octet-stream' },
        body: bodyBuf,
      });
      const data = (await resp.json()) as { ok?: boolean };
      return Boolean(resp.ok && data.ok);
    } catch {
      return false;
    }
  }

  try {
    const b64 = encodeBase64Bytes(bytes);
    localStorage.setItem(
      BROWSER_AUTOSAVE_KEY,
      JSON.stringify({
        base64: b64,
        originalPath: meta.originalPath,
        openedFile: meta.openedFile,
        title: meta.title,
        savedAt: meta.savedAt,
      })
    );
    return true;
  } catch {
    return false;
  }
}

export async function readHostAutosave(): Promise<AutosaveSnapshot> {
  const host = await getDesktopHostStatus();
  if (host.available) {
    try {
      const resp = await hostFetch('/api/autosave/read?mode=binary', {
        method: 'POST',
        headers: { 'Content-Type': 'application/octet-stream' },
      });
      if (resp.status === 204 || !resp.ok) return { exists: false };
      const ct = resp.headers.get('Content-Type') || '';
      if (ct.includes('application/json')) {
        const data = (await resp.json()) as {
          ok?: boolean;
          exists?: boolean;
          base64?: string;
          originalPath?: string;
          openedFile?: string;
          title?: string;
          savedAt?: string;
          tempPath?: string;
        };
        if (!data.ok || !data.exists || !data.base64) return { exists: false };
        return {
          exists: true,
          bytes: decodeBase64Bytes(data.base64),
          originalPath: data.originalPath || '',
          openedFile: data.openedFile || '',
          title: data.title || '',
          savedAt: data.savedAt || '',
          tempPath: data.tempPath || '',
        };
      }
      const buf = await resp.arrayBuffer();
      if (buf.byteLength === 0) return { exists: false };
      const rawMetaHdr = resp.headers.get('X-AISCAD-Meta');
      let parsedMeta: {
        originalPath?: string;
        openedFile?: string;
        title?: string;
        savedAt?: string;
        tempPath?: string;
      } = {};
      if (rawMetaHdr) {
        try {
          parsedMeta = JSON.parse(decodeURIComponent(rawMetaHdr));
        } catch {
          // ignore malformed meta header
        }
      }
      return {
        exists: true,
        bytes: new Uint8Array(buf),
        originalPath: parsedMeta.originalPath || '',
        openedFile: parsedMeta.openedFile || '',
        title: parsedMeta.title || '',
        savedAt: parsedMeta.savedAt || '',
        tempPath: parsedMeta.tempPath || '',
      };
    } catch {
      return { exists: false };
    }
  }

  try {
    const raw =
      localStorage.getItem(BROWSER_AUTOSAVE_KEY) ||
      localStorage.getItem(LEGACY_BROWSER_AUTOSAVE_KEY);
    if (!raw) return { exists: false };
    const parsed = JSON.parse(raw) as {
      base64?: string;
      originalPath?: string;
      openedFile?: string;
      title?: string;
      savedAt?: string;
    };
    if (!parsed?.base64) return { exists: false };
    return {
      exists: true,
      bytes: decodeBase64Bytes(parsed.base64),
      originalPath: parsed.originalPath || '',
      openedFile: parsed.openedFile || '',
      title: parsed.title || '',
      savedAt: parsed.savedAt || '',
    };
  } catch {
    return { exists: false };
  }
}

export async function clearHostAutosave(): Promise<void> {
  try {
    localStorage.removeItem(BROWSER_AUTOSAVE_KEY);
    localStorage.removeItem(LEGACY_BROWSER_AUTOSAVE_KEY);
  } catch {
    // ignore storage restriction
  }
  const host = await getDesktopHostStatus();
  if (!host.available) return;
  try {
    await hostFetch('/api/autosave/clear', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });
  } catch {
    // ignore network shutdown race
  }
}

export async function syncHostDirtyState(dirty: boolean, fileName = ''): Promise<void> {
  const host = await getDesktopHostStatus();
  if (!host.available) return;
  try {
    await hostFetch('/api/autosave/dirty', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ dirty, fileName }),
    });
  } catch {
    // ignore transient host disconnect
  }
}

export async function setHostUiLanguage(language: 'auto' | 'zh' | 'en'): Promise<void> {
  const host = await getDesktopHostStatus();
  if (!host.available) return;
  try {
    await hostFetch('/api/settings/language', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ language }),
    });
  } catch {
    // ignore transient host disconnect
  }
}

export function sendEmergencyAutosaveBeacon(
  bytes: Uint8Array,
  meta: {
    originalPath: string;
    openedFile: string;
    title: string;
    savedAt: string;
  }
): void {
  try {
    if (cachedStatus?.available) {
      const qs =
        `mode=binary&originalPath=${encodeURIComponent(meta.originalPath)}` +
        `&openedFile=${encodeURIComponent(meta.openedFile)}` +
        `&title=${encodeURIComponent(meta.title)}` +
        `&savedAt=${encodeURIComponent(meta.savedAt)}`;
      const bodyBuf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
      void hostFetch(`/api/autosave/write?${qs}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/octet-stream' },
        body: bodyBuf,
        keepalive: bytes.byteLength <= 60 * 1024,
      }).catch(() => undefined);
      const bridge = getWebView2Bridge();
      if (bridge && bytes.byteLength <= 2 * 1024 * 1024) {
        const b64Small = encodeBase64Bytes(bytes);
        const payloadSmall = JSON.stringify({
          base64: b64Small,
          originalPath: meta.originalPath,
          openedFile: meta.openedFile,
          title: meta.title,
          savedAt: meta.savedAt,
        });
        bridge.postMessage(JSON.stringify({ __aiscad: 'autosave-beacon', payload: payloadSmall }));
      }
      return;
    }
    const b64 = encodeBase64Bytes(bytes);
    const payload = JSON.stringify({
      base64: b64,
      originalPath: meta.originalPath,
      openedFile: meta.openedFile,
      title: meta.title,
      savedAt: meta.savedAt,
    });
    localStorage.setItem(BROWSER_AUTOSAVE_KEY, payload);
  } catch {
    // best-effort emergency backup
  }
}

export function reportFrontendCrashLog(message: string): void {
  try {
    const trimmed = message.slice(0, 4000);
    const bridge = getWebView2Bridge();
    if (bridge) {
      bridge.postMessage(JSON.stringify({ __aiscad: 'crash-log', message: trimmed }));
      return;
    }
    const payload = JSON.stringify({ message: trimmed });
    void hostFetch('/api/crash/log', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: payload,
      keepalive: true,
    }).catch(() => undefined);
  } catch {
    // ignore logging error
  }
}
