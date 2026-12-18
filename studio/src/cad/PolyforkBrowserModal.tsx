import React, { useEffect, useMemo, useRef, useState } from 'react';
import { X, Search, Download, CheckCircle2, KeyRound, Sparkles, Loader2, ChevronLeft, ChevronRight, Layers } from 'lucide-react';
import { parseModule, type PolyforkClassId, type ScadPartFile } from './scadLibrary';
import { POLYFORK_LIBRARY_CLASSES } from './cadCatalog';
import { sanitizeScadIdentifier } from './glbToScadConverter';
import { decodePolyforkCatalog, type PolyforkCatalogItem, type PolyforkCatalogPayload } from './polyforkCatalog';
import { fetchPolyfork } from './polyforkBrowserClient';
import { convertGlbInWorker } from './convertGlbInWorker';

interface ConvertedManifestItem {
  id: string;
  file: string;
  scadUrl: string;
  zhLabel?: string;
  credit?: string;
  warnings?: string[];
  defaultDimsMm?: { w: number; d: number; h: number };
  validation?: string;
}

const TOKEN_STORAGE_KEY = 'esp32_cad_polyfork_bearer_token';
const PAGE_SIZE = 30;

const CLASS_CAD_MAP: Record<PolyforkClassId, { category: NonNullable<ScadPartFile['category']>; icon: NonNullable<ScadPartFile['icon']> }> = {
  prop: { category: 'struct', icon: 'rounded-box' },
  building: { category: 'enclosure', icon: 'plate' },
  vehicle: { category: 'drive', icon: 'gear' },
  character: { category: 'actuator', icon: 'servo' },
  animal: { category: 'actuator', icon: 'foot' },
  ultra: { category: 'sensor', icon: 'sensor' },
  attachment: { category: 'hardware', icon: 'bracket' },
  terrain: { category: 'struct', icon: 'plate' },
  hand: { category: 'actuator', icon: 'servo' },
};

export interface PolyforkBrowserModalProps {
  open: boolean;
  initialClass?: 'all' | PolyforkClassId;
  existingParts: readonly ScadPartFile[];
  onClose: () => void;
  onSelectConvertedPart: (part: ScadPartFile, isNewlyConverted: boolean) => void;
}

export const PolyforkBrowserModal: React.FC<PolyforkBrowserModalProps> = ({
  open,
  initialClass = 'all',
  existingParts,
  onClose,
  onSelectConvertedPart,
}) => {
  const [catalog, setCatalog] = useState<PolyforkCatalogPayload | null>(null);
  const [localManifest, setLocalManifest] = useState<Map<string, ConvertedManifestItem>>(new Map());
  const [loadingIndex, setLoadingIndex] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [clsFilter, setClsFilter] = useState<'all' | PolyforkClassId>(initialClass);
  const [kitFilter, setKitFilter] = useState<string>('all');
  const [maxTris, setMaxTris] = useState<number>(Infinity);
  const [onlyLocal, setOnlyLocal] = useState(false);
  const [query, setQuery] = useState('');
  const [pageIdx, setPageIdx] = useState(0);

  const [showAuthBar, setShowAuthBar] = useState(false);
  const [token, setToken] = useState<string>(() => {
    try {
      // Keys belong to this browser session, not to exported projects or permanent storage.
      localStorage.removeItem(TOKEN_STORAGE_KEY);
      return sessionStorage.getItem(TOKEN_STORAGE_KEY) ?? '';
    } catch {
      return '';
    }
  });
  const [authStatus, setAuthStatus] = useState<string>('免密公开模式（CC BY 4.0 免费低多边形网格）');
  const [busyAssetId, setBusyAssetId] = useState<string | null>(null);
  const operation = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!open) { operation.current?.abort(); operation.current = null; setBusyAssetId(null); }
    return () => { operation.current?.abort(); operation.current = null; };
  }, [open]);

  useEffect(() => {
    if (open && initialClass) {
      setClsFilter(initialClass);
      setPageIdx(0);
    }
  }, [open, initialClass]);

  useEffect(() => {
    if (!open || catalog) return;
    let cancelled = false;
    setLoadingIndex(true);
    setErrorMsg(null);
    void (async () => {
      try {
        const [idxRes, manRes] = await Promise.all([
          fetch('/polyfork/catalog-index.json'),
          fetch('/polyfork/converted-manifest.json').catch(() => null),
        ]);
        if (!idxRes.ok) throw new Error(`加载本地 Polyfork 索引失败 (HTTP ${idxRes.status})`);
        const idxJson = decodePolyforkCatalog(await idxRes.json());
        const map = new Map<string, ConvertedManifestItem>();
        if (manRes && manRes.ok) {
          const manJson = (await manRes.json()) as { items?: ConvertedManifestItem[] };
          for (const item of manJson.items ?? []) map.set(item.id, item);
        }
        if (!cancelled) {
          setCatalog(idxJson);
          setLocalManifest(map);
        }
      } catch (err) {
        if (!cancelled) setErrorMsg(err instanceof Error ? err.message : String(err));
      } finally {
        if (!cancelled) setLoadingIndex(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, catalog]);

  const existingByFile = useMemo(() => {
    const map = new Map<string, ScadPartFile>();
    for (const p of existingParts) map.set(p.file, p);
    return map;
  }, [existingParts]);

  const isItemConvertedLocally = (item: PolyforkCatalogItem): { preset?: ScadPartFile; manifest?: ConvertedManifestItem } => {
    const slugFile = `${sanitizeScadIdentifier('pf_' + item.id)}.scad`;
    const preset = existingByFile.get(slugFile);
    const manifest = localManifest.get(item.id);
    return { preset, manifest };
  };

  const filtered = useMemo(() => {
    if (!catalog) return [];
    const q = query.trim().toLowerCase();
    return catalog.assets.filter((item) => {
      if (clsFilter !== 'all' && item.class !== clsFilter) return false;
      if (kitFilter !== 'all' && item.kit !== kitFilter) return false;
      if (item.triangles > maxTris) return false;
      if (onlyLocal) {
        const loc = isItemConvertedLocally(item);
        if (!loc.preset && !loc.manifest) return false;
      }
      if (q) {
        const hay = `${item.title} ${item.zhLabel} ${item.id} ${item.class} ${item.kit ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [catalog, clsFilter, kitFilter, maxTris, onlyLocal, query, existingByFile, localManifest]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(pageIdx, totalPages - 1);
  const pageItems = filtered.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE);

  const handleSaveToken = (nextToken: string) => {
    if (!busyAssetId) { operation.current?.abort(); operation.current = null; }
    setToken(nextToken);
    try {
      setAuthStatus('尚未校验（Token 仅保存在当前浏览器会话）');
      if (nextToken.trim()) sessionStorage.setItem(TOKEN_STORAGE_KEY, nextToken.trim());
      else sessionStorage.removeItem(TOKEN_STORAGE_KEY);
    } catch {
      // Ignore storage quota issues
    }
  };

  const verifyOnlineAccount = async () => {
    setErrorMsg(null);
    setAuthStatus('正在校验账户…');
    operation.current?.abort();
    const controller = new AbortController();
    operation.current = controller;
    try {
      const res = await fetchPolyfork('/api/me', token, controller.signal);
      if (!res.ok) throw new Error(`Polyfork 鉴权校验返回 HTTP ${res.status}`);
      const data = await res.json();
      const who = data?.email ?? data?.user?.email ?? data?.access?.as ?? 'anonymous';
      const rem = data?.remix_bakes_left_this_month ?? data?.access?.remix_bakes_left_this_month;
      if (!controller.signal.aborted && operation.current === controller) setAuthStatus(
        who === 'anonymous'
          ? '免密公开模式（全部低多边形 GLB 免费可用 · CC BY 4.0）'
          : `已认证身份：${who}${rem === undefined ? '' : `（剩余变体烘焙配额 ${rem} 次）`}`
      );
    } catch (err) {
      if (!controller.signal.aborted) {
        setAuthStatus('账户校验失败');
        setErrorMsg(`${err instanceof Error ? err.message : String(err)}。如浏览器跨域访问受限，可使用终端会话登录。`);
      }
    } finally {
      if (operation.current === controller) operation.current = null;
    }
  };

  const handlePickItem = async (item: PolyforkCatalogItem) => {
    if (busyAssetId) return;
    setErrorMsg(null);
    const { preset, manifest } = isItemConvertedLocally(item);
    if (preset) {
      onSelectConvertedPart(preset, false);
      return;
    }

    setBusyAssetId(item.id);
    operation.current?.abort();
    const controller = new AbortController();
    operation.current = controller;
    try {
      const cadMeta = CLASS_CAD_MAP[item.class] ?? CLASS_CAD_MAP.prop;
      const credit = `${item.title} by Polyfork (https://polyfork.dev/asset/${item.id}), CC BY 4.0`;

      if (manifest) {
        const expectedModule = sanitizeScadIdentifier(`pf_${item.id}`);
        if (manifest.file !== `${expectedModule}.scad` || !manifest.scadUrl.endsWith(`/${manifest.file}`)) {
          throw new Error('本地分片与资产标识不一致，请重新同步索引');
        }
        if (!/^\/polyfork\/scad\/[a-z]+\/pf_[a-zA-Z0-9_]+\.scad$/.test(manifest.scadUrl)) {
          throw new Error('本地 Polyfork 分片路径无效，请重新同步索引');
        }
        const localRes = await fetch(manifest.scadUrl, { signal: controller.signal });
        if (localRes.ok) {
          const scadSource = await localRes.text();
          if (parseModule(scadSource)?.name !== expectedModule) throw new Error('本地分片主模块与 Polyfork 资产不一致，请重新同步');
          const part: ScadPartFile = {
            file: manifest.file,
            label: item.zhLabel || item.title,
            category: cadMeta.category,
            icon: cadMeta.icon,
            libraryPack: 'polyfork',
            polyforkClass: item.class,
            polyforkKit: item.kit ?? undefined,
            triangles: item.triangles,
            credit,
            defaultZ: 0,
            dimsHint: manifest.defaultDimsMm ? `${Math.round(manifest.defaultDimsMm.w)}×${Math.round(manifest.defaultDimsMm.d)}×${Math.round(manifest.defaultDimsMm.h)} mm` : '可调模型高度',
            summary: `Polyfork [${item.class}] ${item.title}（本地分片 · ${item.triangles} 面 · ${manifest.validation === 'stl-watertight' ? '默认参数已通过 STL 水密检查' : '尚未验证 STL 水密性'}）${manifest.warnings?.length ? `；转换说明：${manifest.warnings.join('；')}` : ''}`,
            source: scadSource,
          };
          if (!controller.signal.aborted) onSelectConvertedPart(part, true);
          return;
        }
        throw new Error(`本地分片载入失败 (HTTP ${localRes.status})，请重新运行 polyfork:sync`);
      }

      // Live fetch GLB & convert directly in browser!
      const glbRes = await fetchPolyfork(`/cdn/${encodeURIComponent(item.id)}.glb`, token, controller.signal);
      if (!glbRes.ok) {
        throw new Error(`拉取 ${item.title} GLB 失败 (HTTP ${glbRes.status})`);
      }
      const glbBuf = await glbRes.arrayBuffer();
      const modName = sanitizeScadIdentifier(`pf_${item.id}`);
      const conv = await convertGlbInWorker(glbBuf, {
        moduleName: modName,
        title: item.title,
        credit,
      }, controller.signal);

      const newPart: ScadPartFile = {
        file: conv.fileName,
        label: item.zhLabel || item.title,
        category: cadMeta.category,
        icon: cadMeta.icon,
        libraryPack: 'polyfork',
        polyforkClass: item.class,
        polyforkKit: item.kit ?? undefined,
        triangles: conv.inputTriangles,
        credit,
        defaultZ: 0,
        dimsHint: `${Math.round(conv.defaultDimsMm.w)}×${Math.round(conv.defaultDimsMm.d)}×${Math.round(conv.defaultDimsMm.h)} mm`,
        summary: `Polyfork [${item.class}] ${item.title}（转换 ${conv.shellCount} 壳体；尚未验证 STL 水密性）${conv.warnings.length ? `；转换说明：${conv.warnings.join('；')}` : ''}`,
        source: conv.scadSource,
      };
      if (!controller.signal.aborted) onSelectConvertedPart(newPart, true);
    } catch (err) {
      if (!controller.signal.aborted) setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      if (operation.current === controller) { operation.current = null; setBusyAssetId(null); }
    }
  };

  if (!open) return null;

  return (
    <div
      data-testid="polyfork-browser-modal"
      role="dialog"
      aria-modal="true"
      aria-label="Polyfork 全库资源"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-5xl max-h-[88vh] rounded-2xl border border-slate-700 bg-slate-900 text-slate-100 shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-800 bg-slate-950/70">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex items-center justify-center w-8 h-8 rounded-xl bg-amber-500/15 text-amber-400 border border-amber-500/30">
              <Layers className="w-4 h-4" />
            </span>
            <div>
              <h3 className="text-sm font-bold flex items-center gap-2">
                Polyfork Low-Poly 3D 全库资源转换中心
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300 font-mono">
                  {catalog ? `${catalog.total} Assets` : 'Loading...'} · CC BY 4.0
                </span>
              </h3>
              <p className="text-[11px] text-slate-400">
                按类别和主题查找模型，载入本地元件或下载转换为可调高度、底座与安装孔的 OpenSCAD 模型
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              data-testid="polyfork-toggle-auth"
              onClick={() => setShowAuthBar((v) => !v)}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 border transition ${
                showAuthBar || token.trim()
                  ? 'border-amber-500/50 bg-amber-500/10 text-amber-300'
                  : 'border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-600'
              }`}
            >
              <KeyRound className="w-3.5 h-3.5" />
              登录与同步配置
            </button>
            <button
              type="button"
              data-testid="polyfork-close-btn"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition"
              aria-label="关闭 Polyfork 资源中心"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Collapsible Account / CLI Sync Bar */}
        {showAuthBar && (
          <div className="px-5 py-3 border-b border-slate-800 bg-slate-950/90 space-y-2 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-slate-300 font-medium">Polyfork Bearer Token（可选）：</span>
              <input
                type="password"
                aria-label="Polyfork Bearer Token"
                autoComplete="off"
                value={token}
                onChange={(e) => handleSaveToken(e.target.value)}
                placeholder="粘贴 https://polyfork.dev/account 生成的 API Key..."
                className="flex-1 min-w-[240px] rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs font-mono text-slate-100 focus:border-amber-400 focus:outline-none"
              />
              <button
                type="button"
                disabled={Boolean(busyAssetId)}
                onClick={() => void verifyOnlineAccount()}
                className="px-2.5 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/40 font-medium transition"
              >
                校验在线会话
              </button>
              <span className="text-[11px] text-emerald-400">{authStatus}</span>
            </div>
            <div className="text-[11px] text-slate-400 flex flex-wrap items-center gap-x-4 gap-y-1">
              <span>
                终端浏览器交互登录：<code className="px-1.5 py-0.5 rounded bg-slate-900 text-amber-300">npm run polyfork:login</code>
              </span>
              <span>
                批量下载转换到本地：<code className="px-1.5 py-0.5 rounded bg-slate-900 text-emerald-300">npm run polyfork:sync -- --class=prop --limit=100</code>
              </span>
            </div>
          </div>
        )}

        {/* Filters */}
        <div className="px-5 py-3 border-b border-slate-800 space-y-2.5 bg-slate-900/80">
          {/* 9 Official Polyfork Classes */}
          <div className="flex flex-wrap gap-1.5" data-testid="polyfork-modal-classes">
            {POLYFORK_LIBRARY_CLASSES.map((c) => {
              const cnt = c.id === 'all' ? catalog?.total ?? 0 : catalog?.classCounts?.[c.id] ?? 0;
              const active = clsFilter === c.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  data-testid={`polyfork-modal-class-${c.id}`}
                  onClick={() => {
                    setClsFilter(c.id);
                    setPageIdx(0);
                  }}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 border transition ${
                    active
                      ? 'bg-amber-500/20 text-amber-300 border-amber-500/50'
                      : 'bg-slate-950 text-slate-300 border-slate-800 hover:border-slate-700'
                  }`}
                >
                  <span>{c.label}</span>
                  <span className="text-[10px] opacity-65 font-mono">({cnt})</span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                data-testid="polyfork-modal-search"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setPageIdx(0);
                }}
                placeholder="搜索名称、类别或主题（如 robot / drone / tower）..."
                className="w-full rounded-lg border border-slate-700 bg-slate-950 pl-8 pr-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-amber-400 focus:outline-none"
              />
            </div>

            <select
              aria-label="主题套件筛选"
              value={kitFilter}
              onChange={(e) => {
                setKitFilter(e.target.value);
                setPageIdx(0);
              }}
              className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-200"
            >
              <option value="all">全部主题套件 (Kits)</option>
              {(catalog?.kits ?? []).map((k) => (
                <option key={k.id} value={k.id}>
                  {k.title} ({k.parts})
                </option>
              ))}
            </select>

            <select
              aria-label="三角面数上限"
              value={maxTris}
              onChange={(e) => {
                setMaxTris(Number(e.target.value));
                setPageIdx(0);
              }}
              className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-200"
            >
              <option value={Infinity}>不限面数</option>
              <option value={600}>≤ 600 面（极速布尔）</option>
              <option value={1500}>≤ 1500 面（标准打印）</option>
              <option value={4000}>≤ 4000 面（高细节）</option>
            </select>

            <label className="inline-flex items-center gap-1.5 text-xs text-slate-300 cursor-pointer select-none">
              <input
                type="checkbox"
                data-testid="polyfork-only-local"
                checked={onlyLocal}
                onChange={(e) => {
                  setOnlyLocal(e.target.checked);
                  setPageIdx(0);
                }}
                className="rounded border-slate-700 bg-slate-950 text-amber-500"
              />
              仅看本地已转换
            </label>
          </div>
        </div>

        {errorMsg && (
          <div role="alert" className="px-5 py-2 bg-rose-500/15 border-b border-rose-500/30 text-xs text-rose-300">
            {errorMsg}
          </div>
        )}

        {/* Asset Grid */}
        <div className="flex-1 overflow-y-auto p-5">
          {loadingIndex ? (
            <div className="py-16 flex flex-col items-center justify-center gap-2 text-slate-400 text-xs">
              <Loader2 className="w-5 h-5 animate-spin text-amber-400" />
              正在加载本地 Polyfork 目录索引...
            </div>
          ) : pageItems.length === 0 ? (
            <div className="py-16 text-center text-xs text-slate-400">
              当前筛选条件下暂无匹配三维资产，请尝试放宽面数或清除搜索词。
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-3">
              {pageItems.map((item) => {
                const { preset, manifest } = isItemConvertedLocally(item);
                const isLocal = Boolean(preset || manifest);
                const isBusy = busyAssetId === item.id;
                return (
                  <div
                    key={item.id}
                    data-testid={`polyfork-item-${item.id}`}
                    className="rounded-xl border border-slate-800 bg-slate-950/90 hover:border-amber-400/70 p-3 flex flex-col justify-between gap-2 transition"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center justify-between gap-1">
                        <span className="px-1.5 py-0.5 rounded text-[9px] font-semibold uppercase bg-slate-800 text-slate-300">
                          {item.class}
                        </span>
                        {isLocal ? (
                          <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[9px] font-semibold bg-emerald-500/15 text-emerald-400">
                            <CheckCircle2 className="w-2.5 h-2.5" />
                            已转本地
                          </span>
                        ) : (
                          <span className="px-1.5 py-0.5 rounded text-[9px] font-mono text-amber-400/90 bg-amber-500/10">
                            GLB→SCAD
                          </span>
                        )}
                      </div>
                      <div className="text-xs font-semibold text-slate-100 leading-snug line-clamp-1" title={item.zhLabel}>
                        {item.zhLabel}
                      </div>
                      <div className="text-[10px] text-slate-400 line-clamp-1" title={item.title}>
                        {item.title}
                      </div>
                      <div className="text-[10px] font-mono text-slate-500 flex items-center justify-between pt-0.5">
                        <span>{item.triangles} 面</span>
                        <span>
                          {item.sizeM.x || item.sizeM.y || item.sizeM.z ? `${item.sizeM.x}×${item.sizeM.y}×${item.sizeM.z}m` : '尺寸未标注'}
                        </span>
                      </div>
                      <a href={item.page} target="_blank" rel="noreferrer" className="block text-[9px] text-amber-300/80 hover:underline line-clamp-2"
                        title={`${item.title} by Polyfork (${item.page}), CC BY 4.0`}>
                        {item.title} by Polyfork · CC BY 4.0
                      </a>
                    </div>

                    <button
                      type="button"
                      disabled={Boolean(busyAssetId)}
                      data-testid={`polyfork-convert-${item.id}`}
                      onClick={() => void handlePickItem(item)}
                      className={`w-full py-1.5 px-2 rounded-lg text-[11px] font-semibold inline-flex items-center justify-center gap-1 transition ${
                        isLocal
                          ? 'bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/40'
                          : 'bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/40'
                      }`}
                    >
                      {isBusy ? (
                        <>
                          <Loader2 className="w-3 h-3 animate-spin" />
                          转换中...
                        </>
                      ) : isLocal ? (
                        <>
                          <Sparkles className="w-3 h-3" />
                          载入 OpenSCAD
                        </>
                      ) : (
                        <>
                          <Download className="w-3 h-3" />
                          下载转 OpenSCAD
                        </>
                      )}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer Pagination */}
        <div className="px-5 py-2.5 border-t border-slate-800 bg-slate-950/80 flex items-center justify-between text-xs text-slate-400">
          <span>
            匹配 <strong className="text-slate-200">{filtered.length}</strong> 款低多边形资源 · 转换模块自动附带高度/底座/安装孔参数及 CC BY 4.0 署名
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={safePage <= 0}
              onClick={() => setPageIdx((p) => Math.max(0, p - 1))}
              className="px-2 py-1 rounded border border-slate-700 disabled:opacity-40 hover:bg-slate-800 inline-flex items-center gap-1 text-slate-200"
            >
              <ChevronLeft className="w-3.5 h-3.5" /> 上一页
            </button>
            <span className="font-mono">
              {safePage + 1} / {totalPages}
            </span>
            <button
              type="button"
              disabled={safePage + 1 >= totalPages}
              onClick={() => setPageIdx((p) => Math.min(totalPages - 1, p + 1))}
              className="px-2 py-1 rounded border border-slate-700 disabled:opacity-40 hover:bg-slate-800 inline-flex items-center gap-1 text-slate-200"
            >
              下一页 <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
