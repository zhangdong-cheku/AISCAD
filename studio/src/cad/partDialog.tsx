import React, { useEffect, useRef, useState } from 'react';
import { deviceProfile, viewportProfile } from './performanceProfile';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { createViewportFrames } from './viewportFrames';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
import {
  Box,
  Code2,
  Compass,
  CopyPlus,
  Download,
  LayoutGrid,
  Loader2,
  Moon,
  RefreshCw,
  RotateCcw,
  Scissors,
  SlidersHorizontal,
  Sparkles,
  Sun,
  X,
} from 'lucide-react';
import { generateScadCode, loadScadAiConfig } from './scadAiService';
import { configureMonacoWorkspace } from '../engine/monacoSetup';
import { errorMessage } from '../engine/userMessages';
import { useDialogFocus } from '../components/useDialogFocus';
import { scadParameterLabel } from './parameterLabels';
import { buildWokwiZipArchive } from '../engine/wokwiInterop';
import { saveBlobToLocalFile } from '../engine/localProjects';
import { SHAPE_COLORS } from './model';
import { renderPartPreviewStl, type ScadFile } from './openscadEngine';
import { buildLibraryAdapter, type LibraryModule } from './importedScadModules';
import { loadScadLibraryFiles } from './scadPackages';
import { buildCall, userScadFiles, withBoslPreamble, paramsFromCall, parseModule, type ScadParam } from './scadLibrary';

export interface PartDraft {
  mode: 'insert' | 'edit';
  id: string | null;
  file: string;
  label: string;
  source: string;
  params: ScadParam[];
  libraryModule?: LibraryModule;
  call: string;
  x: number;
  y: number;
  z: number;
  rx: number;
  ry: number;
  rz: number;
  color: string;
  hole: boolean;
  description?: string;
  credit?: string;
}

function withParams(draft: PartDraft, params: ScadParam[], source = draft.source): PartDraft {
  if (draft.libraryModule) return { ...draft, ...buildLibraryAdapter(draft.libraryModule, params), params };
  const parsed = parseModule(source);
  return {
    ...draft,
    source,
    params,
    call: parsed ? buildCall(parsed.name, params) : draft.call,
  };
}

function disposePreviewObject(object:THREE.Object3D) {
  object.traverse(node=>{
    const drawable=node as THREE.Mesh;
    drawable.geometry?.dispose();
    const materials=Array.isArray(drawable.material) ? drawable.material : [drawable.material];
    materials.forEach(material=>material?.dispose());
  });
}

const Editor = React.lazy<React.ComponentType<import('@monaco-editor/react').EditorProps>>(() => import('../engine/ScadEditor').catch(() => ({
  default: (props: import('@monaco-editor/react').EditorProps) => <>{props.loading}</>,
})));

export const PartDialog: React.FC<{
  draft: PartDraft;
  extraFiles?: ScadFile[];
  canUpdateSelected?: boolean;
  editorDark?: boolean;
  onToggleEditorDark?: () => void;
  onChange: (draft: PartDraft) => void;
  onCancel: () => void;
  onCommit: (action?: 'insert' | 'update') => void;
}> = ({
  draft,
  extraFiles = [],
  canUpdateSelected = false,
  editorDark = false,
  onToggleEditorDark,
  onChange,
  onCancel,
  onCommit,
}) => {
  const parsed = parseModule(draft.source);
  const missingRequired = draft.params.some(param => param.required && !param.value.trim());
  const previewHostRef = useRef<HTMLDivElement | null>(null);
  const previewMeshRef = useRef<THREE.Mesh | null>(null);
  const previewSceneRef = useRef<THREE.Scene | null>(null);
  const previewCameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const previewControlsRef = useRef<OrbitControls | null>(null);
  const invalidatePreviewRef = useRef<(() => void) | null>(null);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [previewSizeText, setPreviewSizeText] = useState<string>('');
  const [manualTick, setManualTick] = useState(0);
  const dialogRef=useRef<HTMLDivElement>(null);
  useDialogFocus(dialogRef);
  const [compiledKey,setCompiledKey]=useState('');
  const [previewDetails,setPreviewDetails]=useState('');
  const [aiBarOpen, setAiBarOpen] = useState(false);
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [aiStatus, setAiStatus] = useState('');
  const draftRef=useRef(draft);draftRef.current=draft;
  const previewKey=JSON.stringify([draft.source,draft.call,extraFiles]);
  const canCommit=Boolean(compiledKey===previewKey && !previewBusy && !previewError && parsed && !missingRequired &&
    [draft.x,draft.y,draft.z,draft.rx,draft.ry,draft.rz].every(Number.isFinite));

  // Set up interactive Three.js preview viewport inside the modal
  useEffect(() => {
    const host = previewHostRef.current;
    if (!host) return;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: !deviceProfile.low });
    } catch {
      setPreviewError('无法初始化 WebGL，仍可编辑并导出源码。');
      return;
    }
    const profile = viewportProfile(renderer.getContext());
    renderer.setClearColor(0x0b1220, 1);
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.add(new THREE.HemisphereLight(0xffffff, 0x334155, 1.2));
    const dir = new THREE.DirectionalLight(0xffffff, 0.95);
    dir.position.set(60, 100, 50);
    scene.add(dir);
    const grid = new THREE.GridHelper(120, 12, 0x334155, 0x1e293b);
    scene.add(grid);

    const axes = new THREE.AxesHelper(22);
    axes.position.set(0, 0.08, 0);
    scene.add(axes);

    const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 2000);
    camera.position.set(62, 48, 62);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.target.set(0, 4, 0);

    previewSceneRef.current = scene;
    previewCameraRef.current = camera;
    previewControlsRef.current = controls;

    const frames = createViewportFrames(controls, () => renderer.render(scene, camera));
    invalidatePreviewRef.current = frames.invalidate;
    renderer.domElement.addEventListener('webglcontextrestored', frames.invalidate);
    const resize = () => {
      const w = host.clientWidth || 1;
      const h = host.clientHeight || 1;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setDrawingBufferSize(w, h, Math.min(window.devicePixelRatio || 1, profile.maxDpr, Math.sqrt(profile.maxPixels/(w*h))));
      frames.invalidate();
    };
    resize();
    const obs = new ResizeObserver(resize);
    obs.observe(host);

    return () => {
      frames.dispose();
      invalidatePreviewRef.current = null;
      renderer.domElement.removeEventListener('webglcontextrestored', frames.invalidate);
      obs.disconnect();
      controls.dispose();
      disposePreviewObject(scene);
      renderer.dispose();
      if (renderer.domElement.parentNode === host) {
        host.removeChild(renderer.domElement);
      }
      previewSceneRef.current = null;
      previewMeshRef.current = null;
      previewCameraRef.current = null;
      previewControlsRef.current = null;
    };
  }, []);

  // Debounced live OpenSCAD WASM preview compilation
  useEffect(() => {
    if (previewMeshRef.current) {
      previewMeshRef.current.visible = false;
      invalidatePreviewRef.current?.();
    }
    setPreviewSizeText('');
    setPreviewDetails('');
    if (!previewSceneRef.current) return;
    if (missingRequired || !parsed || !draft.call.trim()) {
      setPreviewBusy(false);
      setPreviewSizeText('');
      setPreviewError(missingRequired ? '填写必填参数后可预览。' : '请先定义建模模块并填写调用表达式。');
      return;
    }
    let cancelled = false;
    setPreviewBusy(true);
    setPreviewError(null);
    const timer = window.setTimeout(async () => {
      setPreviewBusy(true);
      setPreviewError(null);
      setPreviewSizeText('');
      try {
        const res = await renderPartPreviewStl(draft.source, draft.call, extraFiles);
        if (cancelled) return;
        const scene = previewSceneRef.current;
        if (!scene) return;
        if (previewMeshRef.current) {
          scene.remove(previewMeshRef.current);
          disposePreviewObject(previewMeshRef.current);
          previewMeshRef.current = null;
        }
        const geo = new STLLoader().parse(res.stl);
        geo.rotateX(-Math.PI / 2);
        geo.scale(1, 1, -1);
        const pos = geo.getAttribute('position');
        if (pos && pos.itemSize === 3) {
          const arr = pos.array as Float32Array;
          for (let i = 0; i + 8 < arr.length; i += 9) {
            const x1 = arr[i + 3];
            const y1 = arr[i + 4];
            const z1 = arr[i + 5];
            arr[i + 3] = arr[i + 6];
            arr[i + 4] = arr[i + 7];
            arr[i + 5] = arr[i + 8];
            arr[i + 6] = x1;
            arr[i + 7] = y1;
            arr[i + 8] = z1;
          }
          pos.needsUpdate = true;
        }
        geo.computeVertexNormals();
        geo.computeBoundingBox();
        const bb = geo.boundingBox;
        if (bb) {
          const sx = Math.round((bb.max.x - bb.min.x) * 10) / 10;
          const sy = Math.round((bb.max.z - bb.min.z) * 10) / 10;
          const sz = Math.round((bb.max.y - bb.min.y) * 10) / 10;
          setPreviewSizeText(`${sx} × ${sy} × ${sz} mm`);
        }
        const mat = new THREE.MeshStandardMaterial({
          color: draftRef.current.hole ? 0x94a3b8 : draftRef.current.color || '#f59f00',
          roughness: 0.36,
          metalness: 0.08,
          transparent: draftRef.current.hole,
          opacity: draftRef.current.hole ? 0.52 : 1,
        });
        const mesh = new THREE.Mesh(geo, mat);
        mesh.rotation.set(
          THREE.MathUtils.degToRad(draftRef.current.rx),
          THREE.MathUtils.degToRad(draftRef.current.rz),
          THREE.MathUtils.degToRad(draftRef.current.ry)
        );
        const edges = new THREE.LineSegments(
          new THREE.EdgesGeometry(geo, 28),
          new THREE.LineBasicMaterial({
            color: draft.hole ? 0xf43f5e : 0x38bdf8,
            transparent: true,
            opacity: 0.42,
          })
        );
        mesh.add(edges);
        scene.add(mesh);
        previewMeshRef.current = mesh;
        const lens=previewCameraRef.current;
        const orbit=previewControlsRef.current;
        if(lens && orbit && draft.file.startsWith('kit_')){
          const bounds=new THREE.Box3().setFromObject(mesh);
          const center=bounds.getCenter(new THREE.Vector3());
          const half=THREE.MathUtils.degToRad(lens.fov/2);
          const fov=Math.min(half,Math.atan(Math.tan(half)*lens.aspect));
          const distance=bounds.getSize(new THREE.Vector3()).length()*.53/Math.sin(fov);
          const direction=lens.position.clone().sub(orbit.target).normalize();
          orbit.target.copy(center);
          lens.position.copy(center).addScaledVector(direction,distance);
          lens.far=Math.max(2000,distance*2);
          lens.updateProjectionMatrix();
          orbit.update();
        }
        invalidatePreviewRef.current?.();
        setCompiledKey(previewKey);
      } catch (err) {
        if (!cancelled) {
          setPreviewError(errorMessage(err,'预览编译'));
          setPreviewDetails(err instanceof Error ? err.message : String(err));
        }
      } finally {
        if (!cancelled) setPreviewBusy(false);
      }
    }, manualTick > 0 ? 40 : 320);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [previewKey, manualTick]);

  // Update preview mesh rotation/color immediately without waiting for re-compile
  useEffect(() => {
    const mesh = previewMeshRef.current;
    if (!mesh) return;
    mesh.rotation.set(
      THREE.MathUtils.degToRad(draft.rx),
      THREE.MathUtils.degToRad(draft.rz),
      THREE.MathUtils.degToRad(draft.ry)
    );
    const mat = mesh.material as THREE.MeshStandardMaterial;
    mat.color.set(draft.hole ? '#94a3b8' : draft.color || '#f59f00');
    mat.transparent = draft.hole;
    mat.opacity = draft.hole ? 0.52 : 1;
    mat.needsUpdate = true;
    invalidatePreviewRef.current?.();
  }, [draft.rx, draft.ry, draft.rz, draft.color, draft.hole]);

  const setPreviewCamera = (pos: [number, number, number]) => {
    if (!previewCameraRef.current || !previewControlsRef.current) return;
    previewCameraRef.current.position.set(...pos);
    previewControlsRef.current.target.set(0, 4, 0);
    previewControlsRef.current.update();
  };

  const handleSourceEdit = (source: string) => {
    if (draft.libraryModule) return;
    const prevParsed = parseModule(draft.source);
    const prevDefaults = new Map<string, string>(
      (prevParsed?.params ?? []).map((p) => [p.name, p.value])
    );
    const next = parseModule(source);
    if (!next) {
      onChange({ ...draft, source });
      return;
    }
    const params = next.params.map((param) => {
      const prev = draft.params.find((item) => item.name === param.name);
      const oldDefault = prevDefaults.get(param.name);
      if (oldDefault !== undefined && oldDefault !== param.value) {
        return param;
      }
      return prev ? { ...param, value: prev.value } : param;
    });
    onChange(withParams(draft, params, source));
  };

  const handleExportSingleScad = async () => {
    const fullScad = `${draft.source.trim()}\n\n// 默认调用示例\n${draft.call.trim()}\n`;
    const outName = draft.file.endsWith('.scad') ? draft.file : `${draft.file}.scad`;
    let libraries;
    try { libraries = await loadScadLibraryFiles([fullScad, ...extraFiles.map(file => file.source)]); }
    catch (error) { setPreviewError(errorMessage(error,'加载建模库')); return; }
    if (libraries.length || extraFiles.some(file => file.file.includes('/'))) {
      const files = new Map(libraries.map(file => [file.path, file.source]));
      for (const file of userScadFiles(extraFiles)) files.set(file.path, file.source);
      files.set('main.scad', withBoslPreamble(fullScad, extraFiles.map(file => file.source)));
      const zip = buildWokwiZipArchive([...files].map(([name, data]) => ({ name, data })));
      await saveBlobToLocalFile(new Blob([new Uint8Array(zip)], { type: 'application/zip' }), `${outName}.zip`,
        'OpenSCAD 零件与库 (.zip)', 'application/zip', ['.zip']);
      return;
    }
    const blob = new Blob([fullScad], { type: 'text/plain;charset=utf-8' });
    await saveBlobToLocalFile(blob, outName, 'OpenSCAD 3D 模型源码 (.scad)', 'text/plain', ['.scad']);
  };

  const handleAiRewritePart = async (overridePrompt?: string) => {
    const requestText = (overridePrompt ?? aiPrompt).trim();
    if (!requestText || aiBusy || draft.libraryModule) return;
    setAiBusy(true);
    setAiStatus('AI 正在生成参数化零件代码…');
    try {
      const result = await generateScadCode({
        prompt: requestText,
        mode: 'part',
        currentCode: draft.source,
        compileError: previewError || '',
        partName: draft.label,
        extraFiles,
        config: loadScadAiConfig(),
        onStatus: (st) => setAiStatus(st),
        onSpeedUpdate: (spd) => {
          if (spd.instantTokPerSec > 0) {
            setAiStatus(
              `极速生成中 · ${spd.instantTokPerSec.toFixed(1)} tok/s (${spd.charsPerSec.toFixed(0)} 字/s · 已生成 ${spd.generatedChars} 字)…`
            );
          }
        },
      });
      if (!result.code) {
        setAiStatus('未提取到有效的 OpenSCAD 代码，请细化尺寸需求后重试。');
        return;
      }
      if (!result.compilerVerified || result.geometryAudit?.dimensionMismatch || draftRef.current.source !== draft.source) {
        setAiStatus('未自动替换源码。请检查尺寸、编译错误，或确认生成期间是否更改了源码。');
        return;
      }
      handleSourceEdit(result.code);
      setAiPrompt('');
      const sizeTag = result.geometryAudit?.telemetry
        ? ` · 包络 ${result.geometryAudit.telemetry.sizeMm.x}×${result.geometryAudit.telemetry.sizeMm.y}×${result.geometryAudit.telemetry.sizeMm.z}mm`
        : '';
      const topoTag =
        result.geometryAudit?.telemetry?.isWatertight && result.geometryAudit.islandCount === 1 ? ' · 单一水密实体' : '';
      setAiStatus(`已由 ${result.engineLabel} 更新代码${sizeTag}${topoTag}，正在刷新 3D 预览…`);
    } catch (err) {
      setAiStatus(err instanceof Error ? err.message : String(err));
    } finally {
      setAiBusy(false);
    }
  };

  const plainEditor = (
    <textarea
      aria-label="建模源码"
      value={draft.source}
      readOnly={!!draft.libraryModule}
      spellCheck={false}
      onChange={(e) => handleSourceEdit(e.target.value)}
      className="w-full h-full bg-slate-950 p-3 font-mono text-xs text-slate-100 focus:outline-none"
    />
  );


  return (
    <div
      role="dialog"
      ref={dialogRef}
      aria-label="参数化元件编辑器"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0f172a]/55 backdrop-blur-sm p-3 sm:p-5"
      onKeyDown={(e) => {
        if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
          e.preventDefault();
          e.stopPropagation();
          if(canCommit) onCommit(draft.mode === 'edit' ? 'update' : 'insert');
        } else if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          onCancel();
        }
      }}
    >
      <div className="w-full max-w-5xl max-h-[92vh] flex flex-col overflow-hidden rounded-2xl border border-slate-700 bg-slate-900 shadow-2xl">
        {/* Header */}
        <div className="px-4 py-2.5 border-b border-slate-800 flex items-center justify-between gap-3 shrink-0 bg-slate-900">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-emerald-500/12 text-emerald-300 border border-emerald-500/30 shrink-0"
              data-tip={draft.mode === 'insert' ? '新建参数化元件' : '编辑已放置元件'}
              data-sub="修改参数或 OpenSCAD 源码，右侧视口实时编译 3D 预览"
            >
              <Code2 className="w-3.5 h-3.5" />
              {draft.mode === 'insert' ? '插入元件' : '编辑元件'}
            </span>
            <input
              value={draft.label}
              onChange={(e) => onChange({ ...draft, label: e.target.value })}
              placeholder="元件显示名称"
              data-tip="自定义工作区元件标签名称"
              className="bg-slate-950 border border-slate-700 focus:border-emerald-500 rounded-lg px-2.5 py-1 text-sm font-semibold text-slate-100 focus:outline-none w-36 sm:w-52"
            />
            <span className="hidden md:inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-950 border border-slate-800 text-[11px] font-mono text-slate-400 truncate">
              parts/{draft.file}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            {!draft.libraryModule && (
              <button
                type="button"
                data-testid="part-ai-toggle-btn"
                onClick={() => setAiBarOpen((v) => !v)}
                aria-pressed={aiBarOpen}
                data-tip="AI 生成或修改当前零件的 OpenSCAD 代码"
                className={`px-2 py-1 rounded-lg border text-[11px] font-semibold inline-flex items-center gap-1 transition ${
                  aiBarOpen
                    ? 'border-violet-400/50 bg-violet-500/20 text-violet-200'
                    : 'border-violet-400/35 bg-violet-500/10 hover:bg-violet-500/20 text-violet-200'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>AI 写代码</span>
              </button>
            )}
            {onToggleEditorDark && (
              <button
                type="button"
                onClick={onToggleEditorDark}
                data-tip={editorDark ? '切换为浅色编辑器主题' : '切换为深色编辑器主题'}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800 transition"
              >
                {editorDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
              </button>
            )}
            <button
              type="button"
              onClick={onCancel}
              data-tip="关闭编辑器"
              data-kbd="Esc"
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800 transition"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {(draft.credit || draft.description?.includes('转换说明')) && <div className="px-4 py-2 text-[11px] text-slate-300 bg-slate-950 border-b border-slate-800 max-h-24 overflow-y-auto">
          {draft.credit && <div>{draft.credit}</div>}
          {draft.description && <div role="status" className="text-amber-300">{draft.description}</div>}
        </div>}
        {/* Body: Left Code Editor + Right 3D Live Preview & Transform */}
        <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 overflow-y-auto lg:overflow-hidden">
          {/* Left: OpenSCAD Code Editor & Module Parameters */}
          <div className="lg:col-span-7 flex flex-col border-b lg:border-b-0 lg:border-r border-slate-800 min-h-[360px] lg:min-h-0">
            {draft.params.length > 0 && (
              <div className="px-4 py-2.5 border-b border-slate-800 bg-slate-950/75 shrink-0">
                <div className="text-[11px] font-semibold text-slate-300 mb-1.5 flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5">
                    <SlidersHorizontal className="w-3.5 h-3.5 text-emerald-400" />
                    参数调节（自动同步调用与 3D 预览）
                  </span>
                  <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-300">
                    模块 {parsed?.name}()
                  </span>
                </div>
                <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                  {draft.params.map((param, index) => {
                    const enumOpts: ReadonlyArray<[string, string]> | null =
                      param.name === 'motor_preset'
                        ? [
                            ['"TT"', 'TT 黄色减速电机'],
                            ['"N20"', 'N20 微型金属电机'],
                            ['"370"', 'JGA25-370 编码电机'],
                            ['"NEMA17"', 'NEMA17 42步进电机'],
                            ['"42BYG"', '42BYG 两相步进电机'],
                            ['"57BYG"', '57BYG 两相步进电机'],
                            ['"775"', '775 大功率直流电机'],
                            ['"995"', '995 直流电机'],
                            ['"CUSTOM"', '自定义参数电机'],
                          ]
                        : param.name === 'servo_preset'
                          ? [
                              ['"SG90"', 'SG90 (9g微型舵机)'],
                              ['"MG995"', 'MG995 金属齿轮舵机'],
                              ['"MG996R"', 'MG996R (40mm标准舵机)'],
                              ['"DS3218"', 'DS3218 (双轴云台舵机)'],
                            ]
                          : param.name === 'horn_style'
                            ? [
                                ['"cross"', '十字四臂舵盘'],
                                ['"single"', '单摆臂连杆舵盘'],
                                ['"disc"', '25T 圆盘法兰盘'],
                                ['"u_bracket"', 'U型双轴云台支架'],
                              ]
                            : null;
                    return (
                    <label key={param.name} className="block">
                      <span className="text-[10px] font-mono font-medium text-slate-400">
                        {scadParameterLabel(param.name,draft.params.map(p=>p.name))} · {param.name}
                      </span>
                      {enumOpts ? (
                        <select
                          data-param-name={param.name}
                          aria-label={`${scadParameterLabel(param.name,draft.params.map(p=>p.name))}（${param.name}）`}
                          value={param.value}
                          onChange={(event) => {
                            const params = draft.params.map((item, i) =>
                              i === index ? { ...item, value: event.target.value } : item
                            );
                            onChange(withParams(draft, params));
                          }}
                          className="mt-0.5 w-full rounded-lg border border-slate-700 bg-slate-900 px-1.5 py-1 text-xs text-emerald-300 focus:border-emerald-500 focus:outline-none"
                        >
                          {enumOpts.map(([val, label]) => (
                            <option key={val} value={val}>{label}</option>
                          ))}
                        </select>
                      ) : (
                      <input
                        data-param-name={param.name}
                        aria-label={`${scadParameterLabel(param.name,draft.params.map(p=>p.name))}（${param.name}）`}
                        value={param.value}
                        placeholder={param.required ? '必填' : param.defaultValue}
                        title={param.name === 'mount_hole_d'
                          ? '底部盲孔保留顶厚；有底座时仅在底座内挖孔，无底座且局部材料过薄时不切穿。'
                          : param.defaultValue === undefined ? undefined : `库默认值：${param.defaultValue}`}
                        onChange={(event) => {
                          const params = draft.params.map((item, i) =>
                            i === index ? { ...item, value: event.target.value } : item
                          );
                          onChange(withParams(draft, params));
                        }}
                        className="mt-0.5 w-full rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 text-xs font-mono text-slate-100 focus:border-emerald-500 focus:outline-none"
                      />
                      )}
                    </label>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="px-4 py-2 border-b border-slate-800 flex items-center gap-2 bg-slate-900 shrink-0">
              <span className="text-[11px] font-medium text-slate-400 shrink-0">调用</span>
              <input
                value={draft.call}
                readOnly={!!draft.libraryModule}
                spellCheck={false}
                data-tip="模块调用语句"
                data-sub="直接编辑实参表达式，自动反向同步上方参数框"
                onChange={(event) => {
                  const nextCall = event.target.value;
                  const nextParams = parsed ? paramsFromCall(parsed.params, nextCall) : draft.params;
                  onChange({ ...draft, call: nextCall, params: nextParams });
                }}
                className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 font-mono text-xs text-emerald-300 focus:border-emerald-500 focus:outline-none"
              />
            </div>

            {!parsed && (
              <div className="px-4 py-1 bg-rose-950 border-b border-rose-500/30 text-[11px] text-rose-300 font-semibold shrink-0">
                请保留至少一个 module 名称(...) 定义以便参数化调用
              </div>
            )}

            {aiBarOpen && !draft.libraryModule && (
              <div className="px-3 py-2 bg-violet-950/35 border-b border-violet-500/30 space-y-1.5 shrink-0">
                <div className="flex items-center gap-1.5">
                  <input
                    value={aiPrompt}
                    onChange={(e) => setAiPrompt(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        void handleAiRewritePart();
                      }
                    }}
                    disabled={aiBusy}
                    placeholder="描述如何修改或重绘此参数零件（例如：增加四角 M3 安装孔与 3mm 加强筋）…"
                    className="flex-1 rounded-lg border border-violet-500/35 bg-slate-950 px-2.5 py-1 text-xs text-slate-100 placeholder:text-slate-500 focus:border-violet-400 focus:outline-none"
                  />
                  {previewError && (
                    <button
                      type="button"
                      disabled={aiBusy}
                      onClick={() => void handleAiRewritePart('请根据 OpenSCAD 编译错误修复此 module 代码并保持参数可调。')}
                      className="px-2 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/40 text-[11px] font-semibold text-rose-200 shrink-0 transition"
                    >
                      AI 修复
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={aiBusy || !aiPrompt.trim()}
                    onClick={() => void handleAiRewritePart()}
                    className="px-2.5 py-1 rounded-lg bg-violet-500 hover:bg-violet-400 disabled:opacity-50 text-[11px] font-semibold text-white inline-flex items-center gap-1 shrink-0 transition"
                  >
                    {aiBusy ? <Loader2 className="w-3 h-3 animate-spin" /> : <Sparkles className="w-3 h-3" />}
                    {aiBusy ? '生成中' : '生成'}
                  </button>
                </div>
                {aiStatus && <div className="text-[11px] text-violet-200/90">{aiStatus}</div>}
              </div>
            )}

            <div className="flex-1 min-h-[240px] bg-slate-950 relative">
              <React.Suspense fallback={plainEditor}>
                <Editor
                  height="100%"
                  language="openscad"
                  theme={editorDark ? 'openwokwi-dark' : 'openwokwi-light'}
                  beforeMount={configureMonacoWorkspace}
                  value={draft.source}
                  onChange={(val) => handleSourceEdit(val ?? '')}
                  loading={plainEditor}
                  options={{
                    readOnly: !!draft.libraryModule,
                    minimap: { enabled: false },
                    fontSize: 12.5,
                    lineNumbers: 'on',
                    scrollBeyondLastLine: false,
                    wordWrap: 'on',
                    tabSize: 2,
                    automaticLayout: true,
                    padding: { top: 8, bottom: 8 },
                  }}
                />
              </React.Suspense>
            </div>
          </div>

          {/* Right: Live 3D STL Preview + Placement Controls */}
          <div className="lg:col-span-5 flex flex-col bg-slate-900 min-h-0">
            <div className="px-4 py-2 border-b border-slate-800 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-100">
                <Sparkles className="w-3.5 h-3.5 text-sky-400" />
                实时 3D 预览
                {previewSizeText && (
                  <span
                    className="ml-1 px-1.5 py-0.5 rounded bg-slate-950 border border-slate-800 text-[10px] font-mono text-emerald-300"
                    data-tip="实时包络外廓尺寸 (宽 × 深 × 高)"
                  >
                    <span data-testid="cad-part-preview-size">{previewSizeText}</span>
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => setManualTick((t) => t + 1)}
                disabled={previewBusy}
                data-tip="重新编译 OpenSCAD 实时预览"
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-[11px] font-medium text-slate-200 disabled:opacity-50 transition"
              >
                <RefreshCw className={`w-3 h-3 ${previewBusy ? 'animate-spin text-emerald-400' : ''}`} />
                {previewBusy ? '编译中' : '刷新'}
              </button>
            </div>

            <div className="relative h-56 lg:flex-1 min-h-[190px] bg-[#0b1220]">
              <div
                ref={previewHostRef}
                className="absolute inset-0 [&_canvas]:block [&_canvas]:!w-full [&_canvas]:!h-full"
              />
              {previewError && (
                <div className="absolute inset-x-2 bottom-2 rounded-lg bg-[#2a0e17]/95 border border-rose-500/50 px-2.5 py-1.5 text-[11px] font-mono text-white max-h-24 overflow-y-auto">
                  <div role="alert">{previewError}</div>
                  {previewDetails && <details><summary>编译详情</summary><pre className="whitespace-pre-wrap">{previewDetails}</pre></details>}
                </div>
              )}
              <div className="absolute right-2.5 top-2.5 flex items-center gap-1 glass-dock-dark rounded-full p-1">
                <button
                  type="button"
                  onClick={() => setPreviewCamera([62, 48, 62])}
                  data-tip="等轴透视视角"
                  className="p-1 rounded-full text-white/80 hover:text-white hover:bg-white/15 transition"
                >
                  <Compass className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewCamera([0, 110, 0.1])}
                  data-tip="俯视平面视角"
                  className="p-1 rounded-full text-white/80 hover:text-white hover:bg-white/15 transition"
                >
                  <LayoutGrid className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => onChange({ ...draft, rx: 0, ry: 0, rz: 0 })}
                  data-tip="旋转角度归零"
                  className="p-1 rounded-full text-white/80 hover:text-white hover:bg-white/15 transition"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Position, Rotation, Color & Hole Mode */}
            <div className="p-3.5 border-t border-slate-800 space-y-2.5 shrink-0 bg-slate-900">
              <div className="grid grid-cols-2 gap-1 p-0.5 rounded-xl bg-slate-800">
                <button
                  type="button"
                  onClick={() => onChange({ ...draft, hole: false })}
                  data-tip="实心并集 (Union)"
                  data-sub="与其他实心几何体布尔合并为整体实体"
                  className={`py-1.5 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition ${
                    !draft.hole
                      ? 'bg-emerald-500 text-white shadow-sm'
                      : 'text-slate-300 hover:text-slate-100'
                  }`}
                >
                  <Box className="w-3.5 h-3.5" /> 实心实体
                </button>
                <button
                  type="button"
                  onClick={() => onChange({ ...draft, hole: true })}
                  data-tip="布尔挖孔 (Difference)"
                  data-sub="在布尔合并时从周围实心模型中减去此形状"
                  data-tone="rose"
                  className={`py-1.5 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition ${
                    draft.hole
                      ? 'bg-rose-500 text-white shadow-sm'
                      : 'text-slate-300 hover:text-slate-100'
                  }`}
                >
                  <Scissors className="w-3.5 h-3.5" /> 布尔挖孔
                </button>
              </div>

              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    ['X (mm)', 'x', '#ef4444'],
                    ['Y (mm)', 'y', '#10b981'],
                    ['Z (mm)', 'z', '#3b82f6'],
                  ] as const
                ).map(([label, key, dot]) => (
                  <label key={key} className="block">
                    <span className="inline-flex items-center gap-1 text-[10px] font-medium text-slate-400">
                      <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: dot }} />
                      {label}
                    </span>
                    <input
                      type="number"
                      value={draft[key]}
                      onChange={(event) => onChange({ ...draft, [key]: Number(event.target.value) })}
                      className="mt-0.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-xs font-mono text-slate-100 focus:border-emerald-500 focus:outline-none"
                    />
                  </label>
                ))}
              </div>

              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    ['转 X (°)', 'rx'],
                    ['转 Y (°)', 'ry'],
                    ['转 Z (°)', 'rz'],
                  ] as const
                ).map(([label, key]) => (
                  <label key={key} className="block">
                    <span className="text-[10px] font-medium text-slate-400">{label}</span>
                    <input
                      type="number"
                      step={15}
                      value={draft[key]}
                      onChange={(event) => onChange({ ...draft, [key]: Number(event.target.value) })}
                      className="mt-0.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-xs font-mono text-slate-100 focus:border-emerald-500 focus:outline-none"
                    />
                  </label>
                ))}
              </div>

              {!draft.hole && (
                <div className="flex items-center justify-between gap-2 pt-0.5">
                  <span className="text-[11px] font-medium text-slate-400">材质配色</span>
                  <div className="flex items-center gap-1.5">
                    {SHAPE_COLORS.map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => onChange({ ...draft, color: c })}
                        data-tip={`模型颜色 ${c}`}
                        className={`w-5 h-5 rounded-full border-2 transition ${
                          draft.color === c
                            ? 'border-slate-100 scale-110 shadow-sm'
                            : 'border-transparent opacity-80 hover:opacity-100'
                        }`}
                        style={{ background: c }}
                      />
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-4 py-2.5 border-t border-slate-800 flex flex-wrap items-center justify-between gap-2 bg-slate-900 shrink-0">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void handleExportSingleScad().catch(error=>setPreviewError(errorMessage(error,'导出源码')))}
              data-tip="导出单个元件 .scad 文件"
              data-sub="保存模块源码与调用示例，库依赖将一并打包"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition"
            >
              <Download className="w-3.5 h-3.5 text-emerald-400" /> .SCAD
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onCancel}
              data-tip="放弃本次更改"
              data-kbd="Esc"
              className="px-3.5 py-1.5 rounded-xl text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 transition"
            >
              取消
            </button>
            {draft.mode === 'edit' && (
              <button
                type="button"
                onClick={() => onCommit('insert')}
                disabled={!canCommit}
                data-tip="保留原元件，作为新副本插入工作区"
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-emerald-300 border border-emerald-500/40 disabled:opacity-40 transition"
              >
                <CopyPlus className="w-3.5 h-3.5" /> 另存新元件
              </button>
            )}
            {draft.mode === 'insert' && canUpdateSelected && (
              <button
                type="button"
                onClick={() => onCommit('update')}
                disabled={!canCommit}
                data-tip="替换当前工作区中已选中的元件"
                className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border border-sky-500/35 disabled:opacity-40 transition"
              >
                替换选中元件
              </button>
            )}
            <button
              type="button"
              onClick={() => onCommit(draft.mode === 'edit' ? 'update' : 'insert')}
              disabled={!canCommit}
              data-tip={draft.mode === 'insert' ? '编译并放入 3D 工作平面' : '应用更改并刷新 3D 工作区'}
              data-kbd="Ctrl+Enter"
              className="px-4 py-1.5 rounded-xl text-xs font-bold bg-emerald-500 hover:bg-emerald-600 text-white disabled:opacity-40 shadow-sm transition"
            >
              {draft.mode === 'insert' ? '插入到工作区' : '更新到工作区'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
