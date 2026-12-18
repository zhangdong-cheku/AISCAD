import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  FileText,
  FolderOpen,
  Layers,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import {
  type DesktopHostStatus,
  type HostFeatureFlags,
  fetchOrExportDiagnosticReport,
  fetchThirdPartyLicenses,
  openHostDataDir,
  openWhitelistedExternalUrl,
  updateHostFeatureFlags,
} from './desktopHost';
import { OPENSCAD_WEB_BUILD } from './scadLibrary';
import { APP_VERSION } from './appVersion';
import { useUiLanguage, type UiLanguagePref } from './i18n';

function detectWebGlRendererLabel(): { renderer: string; isSoftware: boolean } {
  if (typeof document === 'undefined') return { renderer: '未知 GPU', isSoftware: false };
  try {
    const canvas = document.createElement('canvas');
    const gl =
      (canvas.getContext('webgl2') as WebGL2RenderingContext | null) ||
      (canvas.getContext('webgl') as WebGLRenderingContext | null);
    if (!gl) return { renderer: 'WebGL 未启用', isSoftware: true };
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const raw = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || '') : String(gl.getParameter(gl.RENDERER) || '');
    const isSoftware = /swiftshader|llvmpipe|basic render|virtualbox|vmware|warp\b/i.test(raw);
    return { renderer: raw || '标准 WebGL 渲染器', isSoftware };
  } catch {
    return { renderer: 'WebGL 渲染器', isSoftware: false };
  }
}

export const AboutAiscadModal: React.FC<{
  open: boolean;
  hostStatus: DesktopHostStatus | null;
  onClose: () => void;
  onFeaturesChanged?: (next: HostFeatureFlags) => void;
}> = ({ open, hostStatus, onClose, onFeaturesChanged }) => {
  const [tab, setTab] = useState<'about' | 'maturity' | 'licenses'>('about');
  const [copied, setCopied] = useState(false);
  const [actionHint, setActionHint] = useState('');
  const [licenseText, setLicenseText] = useState('');
  const [loadingLic, setLoadingLic] = useState(false);
  const [features, setFeatures] = useState<HostFeatureFlags | null>(hostStatus?.features ?? null);
  const { pref: uiLangPref, systemLang, setPref: setUiLangPref, tr } = useUiLanguage();

  useEffect(() => {
    if (hostStatus?.features) setFeatures(hostStatus.features);
  }, [hostStatus]);

  const gpuInfo = useMemo(() => (open ? detectWebGlRendererLabel() : { renderer: '', isSoftware: false }), [open]);

  useEffect(() => {
    if (!open || tab !== 'licenses' || licenseText) return;
    setLoadingLic(true);
    void fetchThirdPartyLicenses()
      .then((res) => setLicenseText(res.content))
      .finally(() => setLoadingLic(false));
  }, [open, tab, licenseText]);

  if (!open) return null;

  const about = hostStatus?.about;
  const version = about?.version || hostStatus?.version || APP_VERSION;
  const buildId = about?.buildId || '20261218';
  const commit = about?.commit || `release-${APP_VERSION}`;
  const totalRamGB = about?.totalRamMB
    ? `${(about.totalRamMB / 1024).toFixed(1)} GB (${about.availRamMB} MB 可用)`
    : typeof navigator !== 'undefined' && 'deviceMemory' in navigator
      ? `~${String((navigator as Navigator & { deviceMemory?: number }).deviceMemory || 8)} GB`
      : '8+ GB';
  const threads = about?.cpuThreads || (typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 4 : 4);
  const osText = about
    ? `${about.osSummary} · ${about.dotnetSummary}`
    : `${typeof navigator !== 'undefined' ? navigator.userAgent : 'Browser'} · WebAssembly`;

  const handleCopyDiag = async () => {
    const frontendNote = `GPU: ${gpuInfo.renderer}${gpuInfo.isSoftware ? ' [软件渲染]' : ''} | UA: ${typeof navigator !== 'undefined' ? navigator.userAgent : ''}`;
    const res = await fetchOrExportDiagnosticReport(frontendNote, false);
    try {
      await navigator.clipboard.writeText(res.report);
      setCopied(true);
      setActionHint('已将完整环境与硬件诊断信息复制到剪贴板');
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      setActionHint('复制失败，请点击“导出诊断包”保存文件');
    }
  };

  const handleExportDiagZip = async () => {
    const frontendNote = `GPU: ${gpuInfo.renderer}${gpuInfo.isSoftware ? ' [软件渲染]' : ''}`;
    const res = await fetchOrExportDiagnosticReport(frontendNote, true);
    if (res.cancelled) return;
    if (res.savedPath) {
      setActionHint(`诊断压缩包已保存：${res.savedPath}`);
    } else {
      const blob = new Blob([res.report], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `AISCAD_Diagnostic_${Date.now()}.txt`;
      a.click();
      URL.revokeObjectURL(url);
      setActionHint('诊断报告已下载');
    }
  };

  const handleOpenDataDir = async () => {
    const res = await openHostDataDir();
    if (res.ok) setActionHint(`已在资源管理器打开数据与日志目录：${res.path || ''}`);
    else setActionHint('当前运行在纯浏览器模式，无本地宿主日志目录');
  };

  const handleToggleFeature = async (key: keyof HostFeatureFlags, value: boolean) => {
    const next = await updateHostFeatureFlags({ [key]: value });
    setFeatures(next);
    onFeaturesChanged?.(next);
    setActionHint('特性开关已更新并保存至 data/features.json');
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="关于 AISCAD"
      data-testid="about-aiscad-modal"
      className="fixed inset-0 z-[220] flex items-center justify-center bg-black/45 p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl rounded-xl border border-[#bdbba8] bg-[#fafaf5] text-[#1f2428] shadow-2xl overflow-hidden flex flex-col max-h-[88vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Brand Header */}
        <div className="bg-gradient-to-r from-[#23272e] via-[#2c313a] to-[#3a3220] px-6 py-5 text-white flex items-start justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 className="text-xl font-extrabold tracking-tight text-[#fcd34d]">
                AISCAD
              </h2>
              <span className="rounded bg-amber-400/20 border border-amber-300/40 px-2 py-0.5 text-xs font-mono text-amber-200">
                v{version}
              </span>
              <span className="text-[11px] font-mono text-stone-300">
                build {buildId} · {commit}
              </span>
              {about?.safeMode && (
                <span className="rounded bg-rose-500/30 border border-rose-300/50 px-2 py-0.5 text-[11px] font-semibold text-rose-100">
                  安全模式
                </span>
              )}
              {about?.isWin7Or8CompatMode && (
                <span className="rounded bg-sky-500/30 border border-sky-300/50 px-2 py-0.5 text-[11px] font-semibold text-sky-100">
                  Win7/8 兼容模式
                </span>
              )}
            </div>
            <p className="mt-1 text-sm text-stone-200 font-medium">
              用代码设计可以动起来的机器
            </p>
            <div className="mt-2.5 flex flex-wrap items-center gap-2 text-xs">
              <span className="rounded-md bg-white/10 px-2.5 py-1 font-semibold text-amber-100 border border-white/15">
                墨刻具身工场 · 张工的车库 出品
              </span>
              <button
                type="button"
                data-testid="about-mooc2-link"
                onClick={() => void openWhitelistedExternalUrl('https://mooc2.ai')}
                className="inline-flex items-center gap-1 rounded-md bg-[#f59f00] hover:bg-[#fab005] px-2.5 py-1 font-bold text-[#1e1600] shadow-sm transition-colors"
                title="使用系统默认浏览器打开 MOOC2.AI"
              >
                <span>MOOC2.AI</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </button>
              <span className="text-[11px] text-stone-300">
                （原 OpenSCAD 绿色版 2.0 的后继产品）
              </span>
            </div>
          </div>
          <button
            type="button"
            aria-label="关闭关于窗口"
            onClick={onClose}
            className="rounded-lg p-1.5 text-stone-300 hover:bg-white/10 hover:text-white"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="flex items-center gap-1 border-b border-[#dcdac9] bg-[#f1f0e7] px-5 pt-2 text-xs font-semibold">
          <button
            type="button"
            onClick={() => setTab('about')}
            className={`rounded-t-lg px-3.5 py-2 border-t border-x ${
              tab === 'about'
                ? 'bg-[#fafaf5] border-[#dcdac9] text-[#7c4d00]'
                : 'border-transparent text-[#5a626a] hover:text-[#1f2428]'
            }`}
          >
            运行环境与引擎
          </button>
          <button
            type="button"
            onClick={() => setTab('maturity')}
            className={`rounded-t-lg px-3.5 py-2 border-t border-x inline-flex items-center gap-1 ${
              tab === 'maturity'
                ? 'bg-[#fafaf5] border-[#dcdac9] text-[#7c4d00]'
                : 'border-transparent text-[#5a626a] hover:text-[#1f2428]'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            0.2 功能成熟度与实验开关
          </button>
          <button
            type="button"
            data-testid="about-licenses-tab"
            onClick={() => setTab('licenses')}
            className={`rounded-t-lg px-3.5 py-2 border-t border-x inline-flex items-center gap-1 ${
              tab === 'licenses'
                ? 'bg-[#fafaf5] border-[#dcdac9] text-[#7c4d00]'
                : 'border-transparent text-[#5a626a] hover:text-[#1f2428]'
            }`}
          >
            <FileText className="w-3.5 h-3.5" />
            第三方开源许可
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 overflow-y-auto px-6 py-4 text-xs space-y-3">
          {tab === 'about' && (
            <>
              <div className="rounded-lg border border-[#dedcd0] bg-white divide-y divide-[#efeee6]">
                <div className="grid grid-cols-[92px_1fr] gap-3 px-3.5 py-2.5">
                  <span className="font-bold text-[#5a626a]">出品信息</span>
                  <span className="font-semibold text-[#1f2428]">
                    墨刻具身工场 · 张工的车库 出品 ·{' '}
                    <button
                      type="button"
                      onClick={() => void openWhitelistedExternalUrl('https://mooc2.ai')}
                      className="text-[#b46900] underline hover:text-[#8a4b00] font-bold"
                    >
                      MOOC2.AI
                    </button>
                  </span>
                </div>
                <div className="grid grid-cols-[92px_1fr] gap-3 px-3.5 py-2.5">
                  <span className="font-bold text-[#5a626a]">运行环境</span>
                  <span className="font-mono text-[#24292f]">{osText}</span>
                </div>
                <div className="grid grid-cols-[92px_1fr] gap-3 px-3.5 py-2.5">
                  <span className="font-bold text-[#5a626a]">硬件与显卡</span>
                  <div className="text-[#24292f] space-y-0.5">
                    <div className="font-mono">
                      {totalRamGB} · {threads} 逻辑线程
                      {about?.isLowMemoryHost ? ' · [8GB 内存守护策略已开启]' : ''}
                    </div>
                    <div className="text-[11px] text-[#5a626a] break-all">
                      GPU: {gpuInfo.renderer}
                      {gpuInfo.isSoftware && (
                        <span className="ml-1.5 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-900">
                          软件光栅渲染（已自动启用 30fps 流畅保护档）
                        </span>
                      )}
                    </div>
                  </div>
                </div>
                <div className="grid grid-cols-[92px_1fr] gap-3 px-3.5 py-2.5">
                  <span className="font-bold text-[#5a626a]">建模引擎</span>
                  <div className="space-y-0.5">
                    <div className="font-mono text-[#1f2428]">
                      {about?.engineVersion || hostStatus?.engineVersion || `OpenSCAD ${OPENSCAD_WEB_BUILD} (WASM)`}
                    </div>
                    <div className="text-[11px] text-[#646b73]">
                      基于开源 OpenSCAD 引擎（GPL-2.0+ 许可，独立子进程/WASM 求值，非官方背书分发）
                    </div>
                  </div>
                </div>
                <div className="grid grid-cols-[92px_1fr] gap-3 px-3.5 py-2.5">
                  <span className="font-bold text-[#5a626a]">物理引擎</span>
                  <span className="font-mono text-[#24292f]">
                    {about?.physicsSummary || 'MuJoCo 4.1.0 · Rapier 0.21'}
                  </span>
                </div>
                <div className="grid grid-cols-[92px_1fr] gap-3 px-3.5 py-2.5">
                  <span className="font-bold text-[#5a626a]">AI 建模</span>
                  <span className="text-[#24292f]">
                    {about?.aiSummary || '支持本地原生 C++ Nanbeige4.3-3B 离线进程（非 WebAssembly）及外部 OpenAI 兼容接口'}
                  </span>
                </div>
                <div className="grid grid-cols-[92px_1fr] gap-3 px-3.5 py-2.5 items-center">
                  <span className="font-bold text-[#5a626a]">{tr('界面语言', 'UI Language')}</span>
                  <div data-no-i18n className="flex flex-wrap items-center gap-1.5">
                    {(
                      [
                        ['auto', `${tr('自动跟随系统', 'Auto (System)')} (${systemLang === 'en' ? 'English' : '中文'})`],
                        ['zh', '简体中文'],
                        ['en', 'English'],
                      ] as Array<[UiLanguagePref, string]>
                    ).map(([val, labelText]) => (
                      <button
                        key={val}
                        type="button"
                        data-testid={`about-lang-${val}`}
                        onClick={() => setUiLangPref(val)}
                        className={`rounded border px-2.5 py-0.5 text-[11px] font-semibold transition-colors ${
                          uiLangPref === val
                            ? 'border-[#c59600] bg-[#fff3c4] text-[#6b4700]'
                            : 'border-[#d4d2c5] bg-[#fafaf6] hover:bg-[#f0efe6] text-[#3a4046]'
                        }`}
                      >
                        {labelText}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {about?.missingWin7Updates && about.missingWin7Updates.length > 0 && (
                <div className="rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-amber-950">
                  <div className="font-bold">Windows 7 前置组件提醒</div>
                  <div className="mt-0.5 text-[11px]">
                    检测到系统尚未安装：{about.missingWin7Updates.join('、')}。建议安装上述补丁以提升运行库安全性。
                  </div>
                </div>
              )}

              <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 px-3.5 py-2.5 text-[11px] text-emerald-950 flex items-start gap-2">
                <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                <div>
                  <span className="font-bold">0.2 防崩溃与防卡死保护已激活：</span>
                  Win32 作业进程内存上限、二进制流网格传输（上限{' '}
                  {Math.round((hostStatus?.maxMeshBytes || 160 * 1024 * 1024) / (1024 * 1024))} MB）、一键取消渲染、视口三角面预算自动降级、30 秒心跳看门狗与三代保存备份轮转。
                </div>
              </div>
            </>
          )}

          {tab === 'maturity' && (
            <div className="space-y-3">
              <div className="rounded-lg border border-[#dedcd0] bg-white p-3.5 space-y-2">
                <div className="font-bold text-[#1f2428]">稳定核心 (GA · 默认启用)</div>
                <p className="text-[11px] text-[#5a626a] leading-relaxed">
                  Monaco 参数化编辑器与报错行号跳转、Manifold 原生/WASM 建模与多格式导出、Customizer 参数定制面板、
                  <code className="mx-1 rounded bg-stone-100 px-1">.scadz</code>
                  单文件多零件拆装、SCAD⇄SCADZ 双向无损转换器、零件库按需分片加载、崩溃自动保存恢复。
                </p>
              </div>

              <div className="rounded-lg border border-[#dedcd0] bg-white p-3.5 space-y-2">
                <div className="font-bold text-[#1f2428] flex items-center gap-1.5">
                  <span>公开测试特性</span>
                  <span className="rounded bg-sky-100 px-1.5 py-0.5 text-[10px] font-bold text-sky-800">Beta</span>
                </div>
                <p className="text-[11px] text-[#5a626a] leading-relaxed">
                  Rapier 刚体机构与搬运机器人仿真、MuJoCo 接触传力 20 讲课堂、教学课程窗口、本地 Nanbeige4.3-3B 原生 C++ 离线进程推理（禁用 WebAssembly，8 GB 机器自动内存互斥守护）与远程兼容 AI 对话。
                </p>
              </div>

              <div className="rounded-lg border border-amber-200 bg-amber-50/50 p-3.5 space-y-2.5">
                <div className="font-bold text-[#1f2428] flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-amber-700" />
                  <span>实验室特性开关</span>
                  <span className="rounded bg-amber-200/80 px-1.5 py-0.5 text-[10px] font-bold text-amber-950">Labs</span>
                </div>
                <p className="text-[11px] text-[#6b5a3e]">
                  实验特性供课堂演示与探索使用，结果仅供教学参考，不可直接作为工程结构安全依据。
                </p>
                {features && (
                  <div className="space-y-2 pt-1">
                    <label className="flex items-center justify-between rounded border border-[#e3decb] bg-white px-3 py-2 cursor-pointer">
                      <div>
                        <div className="font-semibold">有限元受力测试 (FEM 教学强度估算)</div>
                        <div className="text-[10px] text-[#646b73]">体素网格线弹性估算，仅供教学演示，不能用于实际工程校核</div>
                      </div>
                      <input
                        type="checkbox"
                        checked={Boolean(features.fem)}
                        onChange={(e) => void handleToggleFeature('fem', e.target.checked)}
                      />
                    </label>
                    <label className="flex items-center justify-between rounded border border-[#e3decb] bg-white px-3 py-2 cursor-pointer">
                      <div>
                        <div className="font-semibold">AI 零件尺寸联网检索</div>
                        <div className="text-[10px] text-[#646b73]">离线环境自动降级使用内置零件知识库</div>
                      </div>
                      <input
                        type="checkbox"
                        checked={Boolean(features.partWebSearch)}
                        onChange={(e) => void handleToggleFeature('partWebSearch', e.target.checked)}
                      />
                    </label>
                    <label className="flex items-center justify-between rounded border border-[#e3decb] bg-white px-3 py-2 cursor-pointer">
                      <div>
                        <div className="font-semibold">外部 GLB 网格转参数化 SCAD</div>
                        <div className="text-[10px] text-[#646b73]">支持低多边形 GLB 导入转换，复杂高面数网格建议直接用 import()</div>
                      </div>
                      <input
                        type="checkbox"
                        checked={Boolean(features.glbToScad)}
                        onChange={(e) => void handleToggleFeature('glbToScad', e.target.checked)}
                      />
                    </label>
                  </div>
                )}
              </div>
            </div>
          )}

          {tab === 'licenses' && (
            <div className="space-y-2">
              <div className="text-[11px] text-[#5a626a]">
                以下内容同步自安装目录 <code className="rounded bg-stone-100 px-1">THIRD_PARTY_NOTICES.txt</code>：
              </div>
              <pre
                data-testid="about-licenses-content"
                className="max-h-[42vh] overflow-auto rounded-lg border border-[#d6d4c6] bg-white p-3 font-mono text-[11px] leading-relaxed text-[#24292f] whitespace-pre-wrap"
              >
                {loadingLic ? '正在读取第三方许可证全文…' : licenseText}
              </pre>
            </div>
          )}
        </div>

        {/* Footer Action Bar */}
        <div className="border-t border-[#dcdac9] bg-[#f1f0e7] px-6 py-3 flex flex-col gap-2">
          {actionHint && (
            <div className="text-[11px] font-medium text-[#7c4d00] truncate">{actionHint}</div>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <button
                type="button"
                data-testid="about-copy-diag-btn"
                onClick={() => void handleCopyDiag()}
                className="inline-flex items-center gap-1 rounded border border-[#c5c3b6] bg-white hover:bg-[#fff8dc] px-2.5 py-1.5 font-medium text-[#1f2428]"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5 text-[#5a626a]" />}
                <span>{copied ? '已复制诊断' : '复制诊断信息'}</span>
              </button>
              <button
                type="button"
                onClick={() => void handleExportDiagZip()}
                className="inline-flex items-center gap-1 rounded border border-[#c5c3b6] bg-white hover:bg-[#fff8dc] px-2.5 py-1.5 font-medium text-[#1f2428]"
              >
                <Download className="w-3.5 h-3.5 text-[#2563eb]" />
                <span>导出诊断包</span>
              </button>
              {hostStatus?.available && (
                <button
                  type="button"
                  onClick={() => void handleOpenDataDir()}
                  className="inline-flex items-center gap-1 rounded border border-[#c5c3b6] bg-white hover:bg-[#fff8dc] px-2.5 py-1.5 font-medium text-[#1f2428]"
                >
                  <FolderOpen className="w-3.5 h-3.5 text-[#b47800]" />
                  <span>打开日志目录</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setTab('licenses')}
                className="inline-flex items-center gap-1 rounded border border-[#c5c3b6] bg-white hover:bg-[#fff8dc] px-2.5 py-1.5 font-medium text-[#1f2428]"
              >
                <FileText className="w-3.5 h-3.5 text-[#0f766e]" />
                <span>第三方许可</span>
              </button>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="rounded border border-[#b98300] bg-[#f9d72c] hover:bg-[#f2ca16] px-4 py-1.5 text-xs font-bold text-[#2a1f00]"
            >
              关闭
            </button>
          </div>
          <div className="text-[10px] text-[#6d6b5e]">
            {about?.copyright || '© 2026 墨刻具身工场 · 张工的车库 (MOOC2.AI)。本软件包含遵循各自开源许可的第三方组件。'}
          </div>
        </div>
      </div>
    </div>
  );
};
