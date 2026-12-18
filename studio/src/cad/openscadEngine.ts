import { deviceProfile } from './performanceProfile';
import { SCAD_COMPONENT_HEADER } from './scadSyntax';
/**
 * Official OpenSCAD WebAssembly snapshot (2026.10.25) with optional native
 * desktop OpenSCAD Manifold backend bridge when running inside OpenSCADGreen.exe.
 */

import { loadScadLibraryFiles } from './scadPackages';
import { builtinPartFiles, userScadFiles, withBoslPreamble, OPENSCAD_WEB_BUILD } from './scadLibrary';
import { ensurePolyforkFullSources } from './polyforkScadStubs';
import { getPublicBase } from '../engine/publicBase';
import {
  getDesktopHostStatus,
  renderWithNativeEngine,
  exportWithNativeEngine,
  cancelNativeRender,
} from './desktopHost';

export { OPENSCAD_WEB_BUILD };

export interface ScadFile {
  file: string;
  source: string;
}

export interface ScadRenderResult {
  stl: ArrayBuffer;
  log: string;
  consoleLog: string;
  elapsedMs: number;
  backend: 'wasm' | 'native';
  peakMemoryMB?: number;
  triangles?: number;
}

export interface ScadFormatExportResult {
  bytes: Uint8Array;
  consoleLog: string;
  elapsedMs: number;
  backend: 'wasm' | 'native';
  projected2d?: boolean;
}

interface OpenScadModule {
  FS: {
    mkdirTree(path: string): void;
    writeFile(path: string, data: string): void;
    readFile(path: string): Uint8Array;
    analyzePath(path: string): { exists: boolean };
  };
  callMain(args: string[]): number | void;
}

type OpenScadFactory = (options: {
  noInitialRun: boolean;
  wasmBinary: Uint8Array;
  print: (text: string) => void;
  printErr: (text: string) => void;
}) => Promise<OpenScadModule>;

let factoryPromise: Promise<{ create: OpenScadFactory; wasm: Uint8Array }> | null = null;
const inFlightRenders = new Map<string, Promise<ScadRenderResult>>();
let activeRenderCount = 0;
const renderWaiters: Array<{ start: () => void; abort: () => void }> = [];
let previewEpoch = 0;
let preferNativeBackend: boolean | null = null;

const stlCache = new Map<string, ScadRenderResult>();
let stlCacheBytes = 0;
// Keep cache bounded by both count and byte budget so WebView2 never hits OOM
const MAX_CACHE_ENTRIES = 160;
const MAX_CACHE_BYTES = deviceProfile.cacheMB * 1024 * 1024;
const MAX_SINGLE_CACHE_STL_BYTES = 16 * 1024 * 1024;

export function setPreferNativeOpenScad(enabled: boolean): void {
  preferNativeBackend = enabled;
}

export function getPreferNativeOpenScad(): boolean {
  return Boolean(preferNativeBackend);
}

async function shouldUseNativeEngine(explicit?: boolean): Promise<boolean> {
  if (explicit !== undefined) return explicit;
  if (preferNativeBackend !== null) return preferNativeBackend;
  const host = await getDesktopHostStatus();
  if (host.available && host.engineReady) {
    preferNativeBackend = true;
    pumpRenderQueue();
    return true;
  }
  return false;
}

export function clearStlCache(): void {
  stlCache.clear();
  stlCacheBytes = 0;
}

export const clearRenderCache = clearStlCache;

export function cancelPendingCadPreviews(): void {
  previewEpoch++;
}

export async function cancelAllActiveCadRenders(jobId?: string): Promise<void> {
  previewEpoch++;
  // Settle queued (not yet started) jobs instead of silently dropping them: dropped waiters left their
  // promises pending forever, leaking closures and freezing any UI awaiting them.
  const dropped = renderWaiters.splice(0, renderWaiters.length);
  for (const waiter of dropped) waiter.abort();
  await cancelNativeRender(jobId);
}

function importPublic(specifier: string): Promise<{ default: OpenScadFactory }> {
  const load = new Function('s', 'return im' + 'port(s)') as (
    s: string
  ) => Promise<{ default: OpenScadFactory }>;
  return load(specifier);
}

function loadFactory(): Promise<{ create: OpenScadFactory; wasm: Uint8Array }> {
  if (!factoryPromise) {
    const baseUrl = getPublicBase();
    factoryPromise = Promise.all([
      importPublic(new URL(`${baseUrl}openscad/openscad.js`, window.location.origin).href),
      fetch(`${baseUrl}openscad/openscad.wasm`).then((response) => {
        if (!response.ok) throw new Error(`OpenSCAD Web ${OPENSCAD_WEB_BUILD} 加载失败`);
        return response.arrayBuffer();
      }),
    ])
      .then(([mod, buffer]) => ({
        create: mod.default,
        wasm: new Uint8Array(buffer),
      }))
      .catch((err) => {
        factoryPromise = null;
        throw err;
      });
  }
  return factoryPromise;
}

function writeTree(fs: OpenScadModule['FS'], path: string, source: string): void {
  const dir = path.slice(0, path.lastIndexOf('/'));
  if (dir && !fs.analyzePath(dir).exists) fs.mkdirTree(dir);
  fs.writeFile(path, source);
}

function serializeDefines(defines?: Record<string, string | number | boolean>): string {
  if (!defines) return '';
  return Object.entries(defines)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}=${JSON.stringify(v)}`)
    .join(';');
}

function makeCacheKey(
  code: string,
  extraFiles: ScadFile[],
  defines?: Record<string, string | number | boolean>
): string {
  const extras = [...extraFiles]
    .sort((a, b) => a.file.localeCompare(b.file))
    .map((f) => `${f.file}\0${f.source}`)
    .join('\0\0');
  return `${code}\0===\0${extras}\0===\0${serializeDefines(defines)}`;
}

function buildDefineArgs(defines?: Record<string, string | number | boolean>): string[] {
  if (!defines) return [];
  const args: string[] = [];
  for (const [key, value] of Object.entries(defines)) {
    if (typeof value === 'string') {
      args.push('-D', `${key}=${JSON.stringify(value)}`);
    } else if (typeof value === 'boolean') {
      args.push('-D', `${key}=${value ? 'true' : 'false'}`);
    } else if (typeof value === 'number' && Number.isFinite(value)) {
      args.push('-D', `${key}=${value}`);
    }
  }
  return args;
}

export type SimPartBuildRole = 'all' | 'stator' | 'rotor';

function buildPartCodeForRole(source: string, call: string, role: SimPartBuildRole = 'all'): string {
  const cleanCall = call.trim().endsWith(';') ? call.trim() : `${call.trim()};`;
  if (role === 'all') {
    if (source.startsWith(SCAD_COMPONENT_HEADER)) return `${source}\n${cleanCall}\n`;
    return `$fn = 40;\n${source}\n${cleanCall}\n`;
  }
  return `$fn = 40;\n$sim_part = "${role}";\n${source}\n${cleanCall}\n`;
}

// Generated modules already carry their transitive dependencies. Avoid
// sending an entire robot to the renderer for each individual component.
function partDependencies(code: string, extraFiles: ScadFile[]): ScadFile[] {
  return code.startsWith(SCAD_COMPONENT_HEADER) && !/\b(?:use|include)\s*</.test(code) ? [] : extraFiles;
}

export function getCachedPartStl(
  source: string,
  call: string,
  extraFiles: ScadFile[] = [],
  role: SimPartBuildRole = 'all'
): ArrayBuffer | null {
  const code = buildPartCodeForRole(source, call, role);
  return stlCache.get(makeCacheKey(code, partDependencies(code, extraFiles)))?.stl ?? null;
}

export function renderPartPreviewStl(
  source: string,
  call: string,
  extraFiles: ScadFile[] = [],
  role: SimPartBuildRole = 'all',
  cancellable = role === 'all'
): Promise<ScadRenderResult> {
  const code = buildPartCodeForRole(source, call, role);
  // Prefer isolated native Manifold subprocess when available so main UI thread never freezes or leaks WASM heaps
  return renderScadToStl(code, partDependencies(code, extraFiles), { cancellablePreview: cancellable });
}

async function collectVirtualFiles(code: string, extraFiles: ScadFile[]): Promise<Array<{ path: string; source: string }>> {
  const sources = extraFiles.map((file) => file.source);
  const combinedSourceText = `${code}\n${sources.join('\n')}`;
  if (combinedSourceText.includes('pf_')) {
    const referencedPf = new Set<string>();
    for (const m of combinedSourceText.matchAll(/\b(pf_[a-z0-9_]+)\b/gi)) {
      const stem = m[1].replace(/^_/, '').replace(/_mesh$/i, '');
      referencedPf.add(`${stem}.scad`);
    }
    await ensurePolyforkFullSources(referencedPf.size > 0 ? referencedPf : undefined);
  }
  const selectedBuiltins = builtinPartFiles().filter(
    (f) => !f.path.startsWith('parts/') || combinedSourceText.includes(f.path.slice(6))
  );
  return [
    ...selectedBuiltins,
    ...(await loadScadLibraryFiles([code, ...sources])),
    ...userScadFiles(extraFiles),
    { path: 'main.scad', source: withBoslPreamble(code, sources) },
  ];
}

function filterWarningErrors(lines: string[]): string {
  return lines
    .filter((line) => /\b(error|warning)\b/i.test(line) && !/no\s*error/i.test(line))
    .join('\n');
}

async function runWasmOutput(
  code: string,
  extraFiles: ScadFile[],
  outFileName: string,
  extraArgs: string[] = [],
  defines?: Record<string, string | number | boolean>
): Promise<{ bytes: Uint8Array; consoleLog: string; log: string; elapsedMs: number }> {
  // Yield one frame before synchronous Emscripten execution so UI repaints and remains responsive
  await new Promise<void>((resolve) => window.setTimeout(resolve, 16));
  const t0 = performance.now();
  const lines: string[] = [];
  const { create, wasm } = await loadFactory();
  const engine = await create({
    noInitialRun: true,
    wasmBinary: wasm,
    print: (text) => {
      if (lines.length < 2000) lines.push(String(text));
    },
    printErr: (text) => {
      if (lines.length < 2000) lines.push(String(text));
    },
  });
  const files = await collectVirtualFiles(code, extraFiles);
  for (const file of files) writeTree(engine.FS, `/work/${file.path}`, file.source);

  const outPath = `/work/${outFileName}`;
  const args = ['-o', outPath, ...extraArgs, ...buildDefineArgs(defines), '/work/main.scad'];
  let status = 0;
  try {
    status = Number(engine.callMain(args) || 0);
  } catch (err) {
    if (!engine.FS.analyzePath(outPath).exists) {
      const message = err instanceof Error ? err.message : String(err);
      throw new Error(lines.filter(Boolean).join('\n') || message || 'OpenSCAD 渲染失败');
    }
  }
  if (!engine.FS.analyzePath(outPath).exists) {
    throw new Error(lines.filter(Boolean).join('\n') || `OpenSCAD 退出码 ${status}`);
  }
  const bytes = engine.FS.readFile(outPath);
  const elapsedMs = Math.round(performance.now() - t0);
  const consoleLog = lines.filter(Boolean).join('\n');
  return {
    bytes: new Uint8Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)),
    consoleLog,
    log: filterWarningErrors(lines),
    elapsedMs,
  };
}

async function runRenderJob(
  code: string,
  extraFiles: ScadFile[],
  options?: {
    defines?: Record<string, string | number | boolean>;
    forceWasm?: boolean;
    useNative?: boolean;
    jobId?: string;
    signal?: AbortSignal;
  }
): Promise<ScadRenderResult> {
  const key = makeCacheKey(code, extraFiles, options?.defines);
  const hit = stlCache.get(key);
  if (hit) return hit;

  // Use isolated native desktop OpenSCAD Manifold backend whenever available to prevent UI freezes and WASM OOM
  const useNative = !options?.forceWasm && (await shouldUseNativeEngine(options?.useNative));
  if (useNative) {
    const files = await collectVirtualFiles(code, extraFiles);
    const main = files.find((f) => f.path === 'main.scad')?.source ?? code;
    const extras = files
      .filter((f) => f.path !== 'main.scad')
      .map((f) => ({ file: f.path, source: f.source }));
    const nativeRes = await renderWithNativeEngine(main, extras, {
      extraDefines: options?.defines,
      jobId: options?.jobId,
      signal: options?.signal,
    });
    if (nativeRes?.cancelled) {
      throw new DOMException(nativeRes.log || '已取消当前三维渲染任务。', 'AbortError');
    }
    if (nativeRes?.ok && (!nativeRes.stl || nativeRes.stl.byteLength <= 84)) {
      throw new Error(nativeRes.log || '原生 OpenSCAD 未生成有效的三维网格');
    }
    if (nativeRes?.ok && nativeRes.stl) {
      const lines = nativeRes.log.split(/\r?\n/);
      const result: ScadRenderResult = {
        stl: nativeRes.stl,
        log: filterWarningErrors(lines),
        consoleLog: nativeRes.log,
        elapsedMs: nativeRes.elapsedMs,
        backend: 'native',
        peakMemoryMB: nativeRes.peakMemoryMB,
        triangles: nativeRes.triangles,
      };
      storeCache(key, result);
      return result;
    }
    if (nativeRes && !nativeRes.ok) {
      throw new Error(nativeRes.log || '原生 OpenSCAD 渲染失败');
    }
  }

  const out = await runWasmOutput(code, extraFiles, 'out.stl', [], options?.defines);
  const bytes = out.bytes;
  const head = new TextDecoder().decode(bytes.slice(0, 80));
  const binaryTriangles =
    bytes.length >= 84
      ? new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(80, true)
      : 0;
  const looksLikeStl =
    head.trimStart().startsWith('solid') ||
    (bytes.length >= 84 && bytes.length === 84 + binaryTriangles * 50);
  const hasTriangles =
    bytes.length === 84 + binaryTriangles * 50
      ? binaryTriangles > 0
      : /\bfacet\s+normal\b/.test(new TextDecoder().decode(bytes));
  if (!looksLikeStl || !hasTriangles) {
    throw new Error(out.consoleLog || 'OpenSCAD 没有生成实体');
  }
  const copy = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  const result: ScadRenderResult = {
    stl: copy,
    log: out.log,
    consoleLog: out.consoleLog,
    elapsedMs: out.elapsedMs,
    backend: 'wasm',
  };
  storeCache(key, result);
  return result;
}

function storeCache(key: string, result: ScadRenderResult): void {
  const byteLen = result.stl.byteLength;
  if (byteLen > MAX_SINGLE_CACHE_STL_BYTES) {
    return;
  }
  const existing = stlCache.get(key);
  if (existing) {
    stlCacheBytes -= existing.stl.byteLength;
    stlCache.delete(key);
  }
  while (
    stlCache.size > 0 &&
    (stlCache.size >= MAX_CACHE_ENTRIES || stlCacheBytes + byteLen > MAX_CACHE_BYTES)
  ) {
    const oldestKey = stlCache.keys().next().value;
    if (oldestKey === undefined) break;
    const oldestVal = stlCache.get(oldestKey);
    if (oldestVal) stlCacheBytes -= oldestVal.stl.byteLength;
    stlCache.delete(oldestKey);
  }
  stlCache.set(key, result);
  stlCacheBytes += byteLen;
}

function pumpRenderQueue(): void {
  const maxConcurrency = preferNativeBackend === true ? 4 : 1;
  while (activeRenderCount < maxConcurrency && renderWaiters.length > 0) {
    const startNext = renderWaiters.shift()!;
    activeRenderCount++;
    startNext.start();
  }
}

export function renderScadToStl(
  code: string,
  extraFiles: ScadFile[] = [],
  options?: {
    cancellablePreview?: boolean;
    defines?: Record<string, string | number | boolean>;
    forceWasm?: boolean;
    useNative?: boolean;
    jobId?: string;
    signal?: AbortSignal;
  }
): Promise<ScadRenderResult> {
  const key = makeCacheKey(code, extraFiles, options?.defines);
  const hit = stlCache.get(key);
  if (hit) return Promise.resolve(hit);

  if (!options?.cancellablePreview) {
    const inFlight = inFlightRenders.get(key);
    if (inFlight) return inFlight;
  }

  const scheduledEpoch = previewEpoch;
  const job = new Promise<ScadRenderResult>((resolve, reject) => {
    const abort = () => {
      inFlightRenders.delete(key);
      reject(new DOMException('CAD render cancelled', 'AbortError'));
    };
    const start = () => {
      const done = () => {
        activeRenderCount--;
        inFlightRenders.delete(key);
        pumpRenderQueue();
      };
      if (options?.cancellablePreview && scheduledEpoch !== previewEpoch) {
        done();
        reject(new DOMException('CAD preview cancelled', 'AbortError'));
        return;
      }
      runRenderJob(code, extraFiles, options).then(
        (res) => {
          done();
          resolve(res);
        },
        (err) => {
          done();
          reject(err);
        }
      );
    };
    renderWaiters.push({ start, abort });
    pumpRenderQueue();
  });

  if (!options?.cancellablePreview) {
    inFlightRenders.set(key, job);
  }
  return job;
}

/**
 * Exports directly via OpenSCAD engine to CSG / SVG / DXF / OFF / AMF / 3MF.
 * For 2D formats (SVG / DXF), if the script outputs 3D geometry, automatically retries
 * wrapped with `projection(cut=false)` so 3D parts can be exported cleanly to 2D laser/CNC outlines.
 */
export async function exportScadDirectFormat(
  code: string,
  format: 'csg' | 'svg' | 'dxf' | 'off' | 'amf' | '3mf',
  extraFiles: ScadFile[] = [],
  defines?: Record<string, string | number | boolean>
): Promise<ScadFormatExportResult> {
  const runOnce = async (
    scadCode: string
  ): Promise<{ bytes: Uint8Array; consoleLog: string; elapsedMs: number; backend: 'wasm' | 'native' }> => {
    if (await shouldUseNativeEngine()) {
      const files = await collectVirtualFiles(scadCode, extraFiles);
      const main = files.find((f) => f.path === 'main.scad')?.source ?? scadCode;
      const extras = files
        .filter((f) => f.path !== 'main.scad')
        .map((f) => ({ file: f.path, source: f.source }));
      const nativeRes = await exportWithNativeEngine(main, extras, format);
      if (nativeRes && (nativeRes.busy || nativeRes.timedOut)) {
        // Overload / timeout: surface it instead of re-running the same heavy job on the UI thread.
        const busyErr = new Error(nativeRes.log);
        busyErr.name = 'HostBusyError';
        throw busyErr;
      }
      if (nativeRes && nativeRes.ok && nativeRes.bytes && nativeRes.bytes.byteLength > 0) {
        return {
          bytes: nativeRes.bytes,
          consoleLog: nativeRes.log,
          elapsedMs: 0,
          backend: 'native',
        };
      }
    }
    const wasmRes = await runWasmOutput(scadCode, extraFiles, `out.${format}`, [], defines);
    return {
      bytes: wasmRes.bytes,
      consoleLog: wasmRes.consoleLog,
      elapsedMs: wasmRes.elapsedMs,
      backend: 'wasm',
    };
  };

  try {
    const res = await runOnce(code);
    return { ...res, projected2d: false };
  } catch (err) {
    if (err instanceof Error && err.name === 'HostBusyError') throw err;
    if (format === 'svg' || format === 'dxf') {
      const msg = err instanceof Error ? err.message : String(err);
      if (/not a 2D object|3D object/i.test(msg) || !/\bprojection\s*\(/.test(code)) {
        // Wrap top-level geometry in projection(cut = false) so 3D models export cleanly as 2D SVG/DXF
        const headerLines: string[] = [];
        const bodyLines: string[] = [];
        for (const line of code.split('\n')) {
          if (/^\s*(?:use|include)\s*<[^>]+>\s*;?\s*$/.test(line) || /^\s*\$[a-zA-Z_]\w*\s*=/.test(line)) {
            headerLines.push(line);
          } else {
            bodyLines.push(line);
          }
        }
        const wrapped = `${headerLines.join('\n')}\nprojection(cut = false) {\n${bodyLines.join('\n')}\n}\n`;
        const res = await runOnce(wrapped);
        return { ...res, projected2d: true };
      }
    }
    throw err;
  }
}
