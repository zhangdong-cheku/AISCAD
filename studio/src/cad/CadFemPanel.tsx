import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Activity, Crosshair, Loader2, Plus, ShieldCheck, Trash2, X, Zap } from 'lucide-react';
import { FemFieldView, femNumber, type FemDeformationMode } from './FemFieldView';
import type {
  FemBodyLoad,
  FemFace,
  FemInput,
  FemLoad,
  FemLoadKind,
  FemResult,
  FemSupport,
  FemSupportDof,
} from './femSolver';
import { hasActiveBodyLoad, MAX_FEM_LOADS, MAX_FEM_SUPPORTS, type FemCase } from './femCase';
import type { FemReply } from './fem.worker';
import type { ScadPlacement } from './model';
import type { SimExternalForce } from './simCase';
import { ENGINEERING_MATERIALS, type CadSimulationStudy } from './simulationSuite';
import type { FemDisplayMetric, FemViewportOverlayParams } from './femViewportOverlay';
import './cadFem.css';

export interface FemPickRequest {
  kind: 'load' | 'support';
  index: number;
}

export interface FemPickedSurfaceSample {
  seq: number;
  pointCad: [number, number, number];
  normalCad: [number, number, number];
  partId?: string;
}

export interface CadFemPanelProps {
  getMesh: (signal: AbortSignal, targetPartId?: string | null) => Promise<Float32Array>;
  modelRevision: object;
  savedCase?: FemCase;
  onSaveCase: (value: FemCase) => void;
  onClose: () => void;
  placements?: readonly ScadPlacement[];
  selectedPartId?: string | null;
  simForces?: readonly SimExternalForce[];
  pickRequest?: FemPickRequest | null;
  onRequestPick?: (req: FemPickRequest | null) => void;
  lastPickedSurface?: FemPickedSurfaceSample | null;
  onOverlayChange?: (overlay: FemViewportOverlayParams | null) => void;
  studies?: readonly CadSimulationStudy[];
  onSaveStudy?: (name: string, femCase: FemCase) => void;
  onLoadStudy?: (study: CadSimulationStudy) => void;
  onDeleteStudy?: (studyId: string) => void;
}

const faces: Record<FemFace, string> = {
  'x-': 'X− 左端',
  'x+': 'X+ 右端',
  'y-': 'Y− 前端',
  'y+': 'Y+ 后端',
  'z-': 'Z− 底面',
  'z+': 'Z+ 顶面',
};

interface SupportDraft {
  kind: 'face' | 'point';
  face: FemFace;
  dof: FemSupportDof;
  useRegion: boolean;
  u0: string;
  u1: string;
  v0: string;
  v1: string;
  px: string;
  py: string;
  pz: string;
  radius: string;
  projectToExposed: boolean;
}

interface LoadDraft {
  label: string;
  enabled: boolean;
  kind: FemLoadKind;
  face: FemFace;
  fx: string;
  fy: string;
  fz: string;
  pressure: string;
  tx: string;
  ty: string;
  tz: string;
  useRegion: boolean;
  u0: string;
  u1: string;
  v0: string;
  v1: string;
  px: string;
  py: string;
  pz: string;
  radius: string;
  projectToExposed: boolean;
}

interface Settings {
  targetPartId: string | null;
  supports: SupportDraft[];
  loads: LoadDraft[];
  gravityPreset: 'off' | '1g' | '3g' | '5g' | 'custom';
  gx: string;
  gy: string;
  gz: string;
  centrifugalEnabled: boolean;
  centrifugalAxis: 'z' | 'x' | 'y';
  centrifugalRpm: string;
  thermalEnabled: boolean;
  deltaTempC: string;
  material: string;
  young: string;
  poisson: string;
  yieldStrength: string;
  density: string;
  thermalExpansion: string;
  safetyFactorTarget: string;
  resolution: number;
}

function defaultSupport(face: FemFace = 'x-'): SupportDraft {
  return {
    kind: 'face',
    face,
    dof: 'fixed',
    useRegion: false,
    u0: '0',
    u1: '100',
    v0: '0',
    v1: '100',
    px: '0',
    py: '0',
    pz: '0',
    radius: '4',
    projectToExposed: false,
  };
}

function defaultLoad(face: FemFace = 'x+', fx = '100', fy = '0', fz = '0', idx = 1): LoadDraft {
  return {
    label: `载荷 ${idx}`,
    enabled: true,
    kind: 'force',
    face,
    fx,
    fy,
    fz,
    pressure: '1.5',
    tx: '0',
    ty: '0',
    tz: '1.0',
    useRegion: false,
    u0: '10',
    u1: '90',
    v0: '10',
    v1: '90',
    px: '0',
    py: '0',
    pz: '0',
    radius: '4',
    projectToExposed: false,
  };
}

const defaultMat = ENGINEERING_MATERIALS.aluminum;

const initial: Settings = {
  targetPartId: null,
  supports: [defaultSupport('x-')],
  loads: [defaultLoad('x+', '100', '0', '0', 1)],
  gravityPreset: 'off',
  gx: '0',
  gy: '0',
  gz: '-9.81',
  centrifugalEnabled: false,
  centrifugalAxis: 'z',
  centrifugalRpm: '1200',
  thermalEnabled: false,
  deltaTempC: '40',
  material: 'aluminum',
  young: String(defaultMat.youngModulusMpa),
  poisson: String(defaultMat.poissonRatio),
  yieldStrength: String(defaultMat.yieldStrengthMpa),
  density: String(defaultMat.densityGcm3),
  thermalExpansion: String(defaultMat.thermalExpansionPerK),
  safetyFactorTarget: '1.5',
  resolution: 12,
};

type Phase = 'idle' | 'mesh' | 'solve' | 'done' | 'error' | 'stale' | 'cancelled';

function numeric(value: string) {
  return value.trim() === '' ? NaN : Number(value);
}

function dominantFaceFromNormal(n: [number, number, number]): FemFace {
  const ax = Math.abs(n[0]),
    ay = Math.abs(n[1]),
    az = Math.abs(n[2]);
  if (ax >= ay && ax >= az) return n[0] >= 0 ? 'x+' : 'x-';
  if (ay >= ax && ay >= az) return n[1] >= 0 ? 'y+' : 'y-';
  return n[2] >= 0 ? 'z+' : 'z-';
}

function restoreSettings(saved?: FemCase): Settings {
  if (!saved || (!saved.loads.length && !hasActiveBodyLoad(saved.bodyLoad))) return initial;

  const matchedMat =
    (saved.materialPreset && ENGINEERING_MATERIALS[saved.materialPreset]
      ? saved.materialPreset
      : undefined) ??
    Object.entries(ENGINEERING_MATERIALS).find(
      ([, m]) =>
        m.youngModulusMpa === saved.youngModulus &&
        m.poissonRatio === saved.poissonRatio &&
        (saved.yieldStrength === undefined || m.yieldStrengthMpa === saved.yieldStrength)
    )?.[0] ??
    'custom';

  const matRef = matchedMat !== 'custom' ? ENGINEERING_MATERIALS[matchedMat] : undefined;

  const supports: SupportDraft[] =
    saved.supports && saved.supports.length > 0
      ? saved.supports.map((s) => ({
          kind: s.kind === 'point' ? 'point' : 'face',
          face: s.face ?? saved.fixedFace,
          dof: s.dof ?? 'fixed',
          useRegion: Boolean(s.region),
          u0: s.region ? String(Math.round(s.region[0] * 1000) / 10) : '0',
          u1: s.region ? String(Math.round(s.region[1] * 1000) / 10) : '100',
          v0: s.region ? String(Math.round(s.region[2] * 1000) / 10) : '0',
          v1: s.region ? String(Math.round(s.region[3] * 1000) / 10) : '100',
          px: s.point ? String(s.point[0]) : '0',
          py: s.point ? String(s.point[1]) : '0',
          pz: s.point ? String(s.point[2]) : '0',
          radius: s.radius ? String(s.radius) : '4',
          projectToExposed: Boolean(s.projectToExposed),
        }))
      : [defaultSupport(saved.fixedFace)];

  const loads: LoadDraft[] = saved.loads.length
    ? saved.loads.map((ld, idx) => {
        const kind: FemLoadKind = ld.kind ?? (ld.point ? 'point' : 'force');
        return {
          label: ld.label || `载荷 ${idx + 1}`,
          enabled: ld.enabled !== false,
          kind,
          face: ld.face,
          fx: String(ld.force[0]),
          fy: String(ld.force[1]),
          fz: String(ld.force[2]),
          pressure: String(ld.pressure ?? 1.5),
          tx: String(ld.torqueNm?.[0] ?? 0),
          ty: String(ld.torqueNm?.[1] ?? 0),
          tz: String(ld.torqueNm?.[2] ?? 1),
          useRegion: Boolean(ld.region),
          u0: ld.region ? String(Math.round(ld.region[0] * 1000) / 10) : '10',
          u1: ld.region ? String(Math.round(ld.region[1] * 1000) / 10) : '90',
          v0: ld.region ? String(Math.round(ld.region[2] * 1000) / 10) : '10',
          v1: ld.region ? String(Math.round(ld.region[3] * 1000) / 10) : '90',
          px: ld.point ? String(ld.point[0]) : '0',
          py: ld.point ? String(ld.point[1]) : '0',
          pz: ld.point ? String(ld.point[2]) : '0',
          radius: ld.radius ? String(ld.radius) : '4',
          projectToExposed: Boolean(ld.projectToExposed),
        };
      })
    : [ { ...defaultLoad('x+', '0', '0', '-10', 1), enabled: false } ];

  const g = saved.bodyLoad?.gravity;
  let gravityPreset: Settings['gravityPreset'] = 'off';
  if (g && g.some((v) => v !== 0)) {
    if (g[0] === 0 && g[1] === 0 && Math.abs(g[2] + 9.81) < 0.05) gravityPreset = '1g';
    else if (g[0] === 0 && g[1] === 0 && Math.abs(g[2] + 29.43) < 0.1) gravityPreset = '3g';
    else if (g[0] === 0 && g[1] === 0 && Math.abs(g[2] + 49.05) < 0.1) gravityPreset = '5g';
    else gravityPreset = 'custom';
  }

  const cent = saved.bodyLoad?.centrifugal;
  const cAxis: 'x' | 'y' | 'z' = cent
    ? Math.abs(cent.axisDir[0]) >= Math.abs(cent.axisDir[1]) &&
      Math.abs(cent.axisDir[0]) >= Math.abs(cent.axisDir[2])
      ? 'x'
      : Math.abs(cent.axisDir[1]) >= Math.abs(cent.axisDir[2])
        ? 'y'
        : 'z'
    : 'z';

  return {
    targetPartId: saved.targetPartId ?? null,
    supports,
    loads,
    gravityPreset,
    gx: String(g?.[0] ?? 0),
    gy: String(g?.[1] ?? 0),
    gz: String(g?.[2] ?? -9.81),
    centrifugalEnabled: Boolean(cent && cent.rpm !== 0),
    centrifugalAxis: cAxis,
    centrifugalRpm: String(cent?.rpm ?? 1200),
    thermalEnabled: Boolean(saved.bodyLoad?.deltaTempC),
    deltaTempC: String(saved.bodyLoad?.deltaTempC ?? 40),
    material: matchedMat,
    young: String(saved.youngModulus),
    poisson: String(saved.poissonRatio),
    yieldStrength: String(saved.yieldStrength ?? matRef?.yieldStrengthMpa ?? 240),
    density: String(saved.density ?? matRef?.densityGcm3 ?? 2.7),
    thermalExpansion: String(saved.thermalExpansion ?? matRef?.thermalExpansionPerK ?? 2.3e-5),
    safetyFactorTarget: String(saved.safetyFactorTarget ?? 1.5),
    resolution: saved.resolution,
  };
}

function buildSupports(drafts: SupportDraft[]): FemSupport[] {
  return drafts.map((s) => {
    const region: [number, number, number, number] | undefined = s.useRegion
      ? [numeric(s.u0) / 100, numeric(s.u1) / 100, numeric(s.v0) / 100, numeric(s.v1) / 100]
      : undefined;
    if (s.kind === 'point') {
      const r = numeric(s.radius);
      return {
        kind: 'point',
        face: s.face,
        dof: s.dof,
        point: [numeric(s.px), numeric(s.py), numeric(s.pz)],
        ...(Number.isFinite(r) && r > 0 ? { radius: r } : {}),
      };
    }
    return {
      kind: 'face',
      face: s.face,
      dof: s.dof,
      ...(region ? { region } : {}),
      ...(s.projectToExposed ? { projectToExposed: true } : {}),
    };
  });
}

function buildLoads(drafts: LoadDraft[]): FemLoad[] {
  return drafts.map((d) => {
    const region: [number, number, number, number] | undefined = d.useRegion
      ? [numeric(d.u0) / 100, numeric(d.u1) / 100, numeric(d.v0) / 100, numeric(d.v1) / 100]
      : undefined;
    const base: FemLoad = {
      ...(d.label.trim() ? { label: d.label.trim() } : {}),
      ...(d.enabled ? {} : { enabled: false }),
      ...(d.kind !== 'force' ? { kind: d.kind } : {}),
      face: d.face,
      force: [numeric(d.fx) || 0, numeric(d.fy) || 0, numeric(d.fz) || 0],
      ...(region && d.kind !== 'point' ? { region } : {}),
      ...(d.projectToExposed && d.kind !== 'point' ? { projectToExposed: true } : {}),
    };
    if (d.kind === 'force') {
      base.force = [numeric(d.fx), numeric(d.fy), numeric(d.fz)];
    } else if (d.kind === 'point') {
      base.force = [numeric(d.fx), numeric(d.fy), numeric(d.fz)];
      base.point = [numeric(d.px), numeric(d.py), numeric(d.pz)];
      const r = numeric(d.radius);
      if (Number.isFinite(r) && r > 0) base.radius = r;
    } else if (d.kind === 'pressure') {
      base.force = [0, 0, 0];
      base.pressure = numeric(d.pressure);
    } else if (d.kind === 'torque') {
      base.force = [0, 0, 0];
      base.torqueNm = [numeric(d.tx), numeric(d.ty), numeric(d.tz)];
    }
    return base;
  });
}

function buildBodyLoad(s: Settings): FemBodyLoad | undefined {
  const out: FemBodyLoad = {};
  if (s.gravityPreset === '1g') out.gravity = [0, 0, -9.81];
  else if (s.gravityPreset === '3g') out.gravity = [0, 0, -29.43];
  else if (s.gravityPreset === '5g') out.gravity = [0, 0, -49.05];
  else if (s.gravityPreset === 'custom') {
    out.gravity = [numeric(s.gx), numeric(s.gy), numeric(s.gz)];
  }
  if (s.centrifugalEnabled) {
    const axisDir: [number, number, number] =
      s.centrifugalAxis === 'x' ? [1, 0, 0] : s.centrifugalAxis === 'y' ? [0, 1, 0] : [0, 0, 1];
    out.centrifugal = {
      axisOrigin: [0, 0, 0],
      axisDir,
      rpm: numeric(s.centrifugalRpm),
    };
  }
  if (s.thermalEnabled) {
    out.deltaTempC = numeric(s.deltaTempC);
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function caseKey(item?: FemCase) {
  return item && JSON.stringify(item);
}

function triple(values: number[]) {
  return '(' + values.map((v) => femNumber(v)).join(', ') + ')';
}

export function CadFemPanel({
  getMesh,
  modelRevision,
  savedCase,
  onSaveCase,
  onClose,
  placements = [],
  selectedPartId = null,
  simForces = [],
  pickRequest = null,
  onRequestPick,
  lastPickedSurface = null,
  onOverlayChange,
  studies = [],
  onSaveStudy,
  onLoadStudy,
  onDeleteStudy,
}: CadFemPanelProps) {
  const [settings, setSettings] = useState<Settings>(() => restoreSettings(savedCase));
  const [phase, setPhase] = useState<Phase>('idle');
  const [metric, setMetric] = useState<FemDisplayMetric>('stress');
  const [deformation, setDeformation] = useState<FemDeformationMode>('auto');
  const [show3dOverlay, setShow3dOverlay] = useState(true);
  const [showWireframe, setShowWireframe] = useState(true);
  const [studyNameDraft, setStudyNameDraft] = useState('');
  const [solution, setSolution] = useState<{
    settings: Settings;
    modelRevision: object;
    result: FemResult;
  } | null>(null);
  const result =
    solution?.settings === settings && solution.modelRevision === modelRevision
      ? solution.result
      : null;
  const [error, setError] = useState('');
  const active = useRef<AbortController | null>(null);
  const workerRef = useRef<Worker | null>(null);
  const onRequestPickRef = useRef(onRequestPick);
  const onOverlayChangeRef = useRef(onOverlayChange);
  onRequestPickRef.current = onRequestPick;
  onOverlayChangeRef.current = onOverlayChange;
  const handledPickSeq = useRef<number>(lastPickedSurface?.seq ?? 0);
  const busy = phase === 'mesh' || phase === 'solve';

  const solidParts = useMemo(() => placements.filter((p) => !p.hole), [placements]);
  const supports = useMemo(() => buildSupports(settings.supports), [settings.supports]);
  const loads = useMemo(() => buildLoads(settings.loads), [settings.loads]);
  const bodyLoad = useMemo(() => buildBodyLoad(settings), [settings]);
  const primaryFixedFace: FemFace = supports[0]?.face ?? 'x-';

  const femStudies = useMemo(
    () => studies.filter((st) => st.domain === 'fem_static' && st.femCase),
    [studies]
  );

  const storedKey = caseKey(savedCase);
  const lastStoredKey = useRef(storedKey);
  const pendingSaveKey = useRef<string>();

  useEffect(() => {
    return () => {
      active.current?.abort();
      workerRef.current?.terminate();
      workerRef.current = null;
      onRequestPickRef.current?.(null);
      onOverlayChangeRef.current?.(null);
    };
  }, []);

  useLayoutEffect(() => {
    if (lastStoredKey.current === storedKey) return;
    lastStoredKey.current = storedKey;
    const ownSave = pendingSaveKey.current === storedKey && storedKey !== undefined;
    pendingSaveKey.current = undefined;
    if (ownSave) return;
    setSettings(restoreSettings(savedCase));
  }, [savedCase, storedKey]);

  useLayoutEffect(() => {
    setSolution(null);
    setError('');
    setPhase((old) => (old === 'idle' ? old : 'stale'));
    return () => {
      active.current?.abort();
      active.current = null;
    };
  }, [modelRevision, settings]);

  // Handle 3D viewport click picks for applying force at exact surface coordinates or support
  useEffect(() => {
    if (!lastPickedSurface || lastPickedSurface.seq === handledPickSeq.current) return;
    handledPickSeq.current = lastPickedSurface.seq;
    if (!pickRequest) return;
    const { pointCad, normalCad } = lastPickedSurface;
    const fmt = (n: number) => String(Math.round(n * 100) / 100);
    const faceGuess = dominantFaceFromNormal(normalCad);

    if (pickRequest.kind === 'load') {
      setSettings((prev) => {
        const nextLoads = prev.loads.map((ld, i) => {
          if (i !== pickRequest.index) return ld;
          const prevMag = Math.hypot(numeric(ld.fx) || 0, numeric(ld.fy) || 0, numeric(ld.fz) || 0);
          const mag = prevMag > 0 ? prevMag : 100;
          // Default to pressing inward perpendicular to the picked surface (-normal)
          return {
            ...ld,
            enabled: true,
            kind: 'point' as const,
            face: faceGuess,
            px: fmt(pointCad[0]),
            py: fmt(pointCad[1]),
            pz: fmt(pointCad[2]),
            fx: fmt(-normalCad[0] * mag),
            fy: fmt(-normalCad[1] * mag),
            fz: fmt(-normalCad[2] * mag),
          };
        });
        return { ...prev, loads: nextLoads };
      });
    } else {
      setSettings((prev) => {
        const nextSupports = prev.supports.map((sup, i) =>
          i === pickRequest.index
            ? {
                ...sup,
                kind: 'point' as const,
                face: faceGuess,
                px: fmt(pointCad[0]),
                py: fmt(pointCad[1]),
                pz: fmt(pointCad[2]),
              }
            : sup
        );
        return { ...prev, supports: nextSupports };
      });
    }
    onRequestPick?.(null);
  }, [lastPickedSurface, pickRequest, onRequestPick]);

  // Synchronize 3D viewport deformed stress/safety/displacement cloud & force arrows
  useEffect(() => {
    const notify = onOverlayChangeRef.current;
    if (!notify) return;
    if (!result || !show3dOverlay) {
      notify(null);
      return;
    }
    const [lo, hi] = result.modelBounds;
    const longest = Math.max(1e-6, hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]);
    const autoScale = result.maxDisplacement > 0 ? (longest * 0.15) / result.maxDisplacement : 1;
    const deformationScale =
      deformation === 'auto' ? autoScale : deformation === 'original' ? 0 : 1;
    notify({
      result,
      metric,
      deformationScale,
      showWireframe,
      supports,
      loads,
    });
  }, [result, show3dOverlay, metric, deformation, showWireframe, supports, loads]);

  const change = (patch: Partial<Settings>) => setSettings((s) => ({ ...s, ...patch }));

  const updateSupport = (index: number, patch: Partial<SupportDraft>) =>
    setSettings((s) => ({
      ...s,
      supports: s.supports.map((item, i) => (i === index ? { ...item, ...patch } : item)),
    }));

  const updateLoad = (index: number, patch: Partial<LoadDraft>) =>
    setSettings((s) => ({
      ...s,
      loads: s.loads.map((item, i) => (i === index ? { ...item, ...patch } : item)),
    }));

  const selectMaterial = (key: string) => {
    if (key === 'custom') {
      change({ material: 'custom' });
      return;
    }
    const mat = ENGINEERING_MATERIALS[key];
    if (!mat) return;
    change({
      material: key,
      young: String(mat.youngModulusMpa ?? 69000),
      poisson: String(mat.poissonRatio ?? 0.33),
      yieldStrength: String(mat.yieldStrengthMpa ?? 240),
      density: String(mat.densityGcm3 ?? 2.7),
      thermalExpansion: String(mat.thermalExpansionPerK ?? 2.3e-5),
    });
  };

  const importSimForces = () => {
    const activeSimForces = simForces.filter(
      (f) =>
        f.enabled &&
        (!settings.targetPartId || f.partId === settings.targetPartId) &&
        (f.force.some((v) => v !== 0) || f.torque?.some((v) => v !== 0))
    );
    if (!activeSimForces.length) return;
    const imported: LoadDraft[] = [];
    for (const sf of activeSimForces.slice(0, MAX_FEM_LOADS)) {
      if (sf.force.some((v) => v !== 0)) {
        const part = solidParts.find((p) => p.id === sf.partId);
        const hasPt = Boolean(sf.localPointMm || (part && !settings.targetPartId));
        const pt: [number, number, number] = [
          (part?.x ?? 0) + (sf.localPointMm?.[0] ?? 0),
          (part?.y ?? 0) + (sf.localPointMm?.[1] ?? 0),
          (part?.z ?? 0) + (sf.localPointMm?.[2] ?? 0),
        ];
        const guessFace = dominantFaceFromNormal([
          -sf.force[0],
          -sf.force[1],
          -sf.force[2],
        ]);
        imported.push({
          ...defaultLoad(
            guessFace === primaryFixedFace ? (primaryFixedFace === 'z-' ? 'z+' : 'z-') : guessFace,
            String(sf.force[0]),
            String(sf.force[1]),
            String(sf.force[2]),
            imported.length + 1
          ),
          label: sf.label || `仿真外力 ${imported.length + 1}`,
          ...(hasPt && sf.localPointMm
            ? {
                kind: 'point',
                px: String(pt[0]),
                py: String(pt[1]),
                pz: String(pt[2]),
              }
            : {}),
        });
      }
      if (sf.torque?.some((v) => v !== 0) && imported.length < MAX_FEM_LOADS) {
        const faceForTorque: FemFace = primaryFixedFace === 'x-' ? 'x+' : 'z+';
        imported.push({
          ...defaultLoad(faceForTorque, '0', '0', '0', imported.length + 1),
          label: (sf.label || '仿真力矩') + ' (扭矩)',
          kind: 'torque',
          tx: String(sf.torque[0]),
          ty: String(sf.torque[1]),
          tz: String(sf.torque[2]),
        });
      }
    }
    if (imported.length) change({ loads: imported });
  };

  const solveWithWarmWorker = (input: FemInput, signal: AbortSignal): Promise<FemResult> =>
    new Promise((resolve, reject) => {
      const worker =
        workerRef.current ??
        new Worker(new URL('./fem.worker.ts', import.meta.url), { type: 'module' });
      workerRef.current = worker;

      const killWorker = () => {
        worker.terminate();
        if (workerRef.current === worker) workerRef.current = null;
      };
      const cleanup = () => {
        clearTimeout(timeout);
        signal.removeEventListener('abort', onAbort);
        worker.onmessage = null;
        worker.onerror = null;
      };
      const onAbort = () => {
        cleanup();
        killWorker();
        reject(new DOMException('已取消计算', 'AbortError'));
      };
      const timeout = window.setTimeout(() => {
        cleanup();
        killWorker();
        reject(new Error('计算超时，请降低网格精度或简化模型后重试。'));
      }, 90000);

      if (signal.aborted) {
        onAbort();
        return;
      }
      signal.addEventListener('abort', onAbort, { once: true });
      worker.onerror = (event) => {
        cleanup();
        killWorker();
        reject(new Error(event.message || '无法启动有限元求解器。'));
      };
      worker.onmessage = ({ data }: MessageEvent<FemReply>) => {
        cleanup();
        if ('error' in data) reject(new Error(data.error));
        else resolve(data.result);
      };
      try {
        const positions = new Float32Array(input.positions);
        worker.postMessage({ ...input, positions }, [positions.buffer]);
      } catch (err) {
        cleanup();
        reject(err);
      }
    });

  const buildCurrentFemCase = (): FemCase => {
    const youngModulus = numeric(settings.young);
    const poissonRatio = numeric(settings.poisson);
    const yieldStrength = numeric(settings.yieldStrength);
    const density = numeric(settings.density);
    const thermalExpansion = numeric(settings.thermalExpansion);
    const safetyFactorTarget = numeric(settings.safetyFactorTarget);

    const useSimpleFixed =
      supports.length === 1 &&
      supports[0].kind !== 'point' &&
      !supports[0].region &&
      !supports[0].projectToExposed &&
      (supports[0].dof ?? 'fixed') === 'fixed';

    return {
      fixedFace: primaryFixedFace,
      ...(useSimpleFixed ? {} : { supports }),
      loads,
      ...(bodyLoad ? { bodyLoad } : {}),
      youngModulus,
      poissonRatio,
      ...(Number.isFinite(yieldStrength) && yieldStrength > 0 ? { yieldStrength } : {}),
      ...(Number.isFinite(density) && density > 0 ? { density } : {}),
      ...(Number.isFinite(thermalExpansion) && thermalExpansion !== 0 ? { thermalExpansion } : {}),
      materialPreset: settings.material,
      ...(Number.isFinite(safetyFactorTarget) && safetyFactorTarget > 0
        ? { safetyFactorTarget }
        : {}),
      ...(settings.targetPartId ? { targetPartId: settings.targetPartId } : {}),
      resolution: settings.resolution,
    };
  };

  const run = async () => {
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    setError('');
    setSolution(null);
    onRequestPick?.(null);
    try {
      const youngModulus = numeric(settings.young);
      const poissonRatio = numeric(settings.poisson);
      if (!Number.isFinite(youngModulus) || youngModulus <= 0) {
        throw new Error('弹性模量须大于 0 MPa。');
      }
      if (!(poissonRatio > -1 && poissonRatio < 0.5)) {
        throw new Error('泊松比须在 −1 到 0.5 之间。');
      }
      const solvedCase = buildCurrentFemCase();

      setPhase('mesh');
      const positions = await getMesh(controller.signal, settings.targetPartId);
      if (controller.signal.aborted) return;
      setPhase('solve');
      const next = await solveWithWarmWorker(
        {
          positions,
          ...solvedCase,
        },
        controller.signal
      );
      if (controller.signal.aborted) return;
      setSolution({ settings, modelRevision, result: next });
      setPhase('done');
      pendingSaveKey.current = caseKey(solvedCase);
      onSaveCase(solvedCase);
    } catch (err) {
      if (controller.signal.aborted) return;
      setError(err instanceof Error ? err.message : String(err));
      setPhase('error');
    } finally {
      if (active.current === controller) active.current = null;
    }
  };

  const sfTarget = Number.isFinite(numeric(settings.safetyFactorTarget))
    ? Math.max(0.5, numeric(settings.safetyFactorTarget))
    : 1.5;

  const strengthEvaluation = useMemo(() => {
    if (!result || result.minSafetyFactor === undefined || !result.yieldStrength) return null;
    const sf = result.minSafetyFactor;
    const utilizationPct = Math.min(999, (result.maxStress / result.yieldStrength) * 100);
    const yieldPct =
      result.elementCount > 0
        ? ((result.yieldedElementCount / result.elementCount) * 100).toFixed(1)
        : '0.0';
    if (sf < 1.0) {
      return {
        cls: 'fem-strength-fail',
        verdict: `强度不足（已达屈服极限 · ${yieldPct}% 单元屈服）`,
        detail: `最小安全系数 ${femNumber(sf)}× < 1.0（目标 ${sfTarget}×），峰值应力占屈服强度 ${femNumber(utilizationPct)}%。建议加厚危险截面、增加圆角或改用高强材料。`,
      };
    }
    if (sf < sfTarget) {
      return {
        cls: 'fem-strength-warn',
        verdict: `临界警告（低于设计安全系数 ${sfTarget}×）`,
        detail: `最小安全系数 ${femNumber(sf)}×，未超屈服极限但裕度偏低（应力利用率 ${femNumber(utilizationPct)}%）。`,
      };
    }
    return {
      cls: 'fem-strength-safe',
      verdict: `强度校核通过（安全裕度充足）`,
      detail: `最小安全系数 ${femNumber(sf)}× ≥ 目标 ${sfTarget}×（应力利用率 ${femNumber(utilizationPct)}%）。`,
    };
  }, [result, sfTarget]);

  const totalAppliedForceMag = useMemo(() => {
    if (!result) return 0;
    return Math.hypot(...result.reaction);
  }, [result]);

  const effectiveStiffness =
    result && result.maxDisplacement > 1e-12 && totalAppliedForceMag > 1e-9
      ? totalAppliedForceMag / result.maxDisplacement
      : null;

  return (
    <section className="cad-fem-panel" aria-label="有限元受力测试" data-testid="cad-fem-panel">
      <header>
        <h2>
          <Activity size={15} aria-hidden />
          机械有限元强度仿真 (FEM)
          <span className="ml-1.5 rounded bg-amber-100 border border-amber-300 px-1.5 py-0.5 text-[10px] font-bold text-amber-900">
            Labs
          </span>
        </h2>
        <button
          type="button"
          className="fem-close"
          aria-label="关闭有限元受力测试"
          onClick={onClose}
        >
          <X size={15} />
        </button>
      </header>
      <div className="mx-3 mt-2 rounded border border-amber-300/80 bg-amber-50 px-2.5 py-1.5 text-[11px] leading-snug text-amber-950">
        <strong>实验特性 (Labs)：</strong>基于体素网格的快速教学强度估算，仅用于趋势观察，不可作为实际工程结构安全校核依据。
      </div>

      {solidParts.length > 1 && (
        <div className="fem-card">
          <div className="fem-card-head">
            <span>分析目标范围</span>
            {selectedPartId &&
              solidParts.some((p) => p.id === selectedPartId) &&
              settings.targetPartId !== selectedPartId && (
                <button
                  type="button"
                  className="fem-mini-btn"
                  onClick={() => change({ targetPartId: selectedPartId })}
                >
                  分析当前选中零件
                </button>
              )}
          </div>
          <select
            aria-label="有限元分析对象"
            value={settings.targetPartId ?? ''}
            onChange={(e) => change({ targetPartId: e.target.value || null })}
          >
            <option value="">整机合并实体（适合已固连单连通结构）</option>
            {solidParts.map((part) => (
              <option key={part.id} value={part.id}>
                单件分析：{part.label} ({part.file})
              </option>
            ))}
          </select>
        </div>
      )}

      {/* Boundary Supports Section */}
      <div className="fem-card" data-testid="cad-fem-load">
        <div className="fem-card-head">
          <span>约束与固定支座 ({settings.supports.length})</span>
          {settings.supports.length < MAX_FEM_SUPPORTS && (
            <button
              type="button"
              className="fem-mini-btn inline-flex items-center gap-0.5"
              onClick={() =>
                change({
                  supports: [...settings.supports, defaultSupport('z-')],
                })
              }
            >
              <Plus size={11} /> 添加支座
            </button>
          )}
        </div>

        {settings.supports.map((sup, idx) => {
          const pickingThis = pickRequest?.kind === 'support' && pickRequest.index === idx;
          return (
            <div
              key={idx}
              className="rounded border border-[#e5e4da] bg-white p-1.5 space-y-1.5"
            >
              <div className="flex items-center justify-between gap-1">
                <span className="text-[10.5px] font-semibold text-[#1e40af]">
                  ■ 支座 #{idx + 1}
                </span>
                <div className="flex items-center gap-1">
                  {onRequestPick && (
                    <button
                      type="button"
                      className={`fem-mini-btn inline-flex items-center gap-0.5 ${
                        pickingThis ? 'active' : ''
                      }`}
                      onClick={() =>
                        onRequestPick(pickingThis ? null : { kind: 'support', index: idx })
                      }
                      title="在主 3D 视口中点击零件表面拾取固定位置"
                    >
                      <Crosshair size={11} />
                      {pickingThis ? '点击模型…' : '3D拾取'}
                    </button>
                  )}
                  {settings.supports.length > 1 && (
                    <button
                      type="button"
                      className="fem-mini-btn text-rose-700"
                      title="删除此约束"
                      onClick={() =>
                        change({
                          supports: settings.supports.filter((_, i) => i !== idx),
                        })
                      }
                    >
                      <Trash2 size={11} />
                    </button>
                  )}
                </div>
              </div>

              <div className="fem-grid-3">
                <label>
                  位置方式
                  <select
                    value={sup.kind}
                    onChange={(e) =>
                      updateSupport(idx, { kind: e.target.value as 'face' | 'point' })
                    }
                  >
                    <option value="face">包围端面</option>
                    <option value="point">3D 局部点</option>
                  </select>
                </label>
                {sup.kind === 'face' ? (
                  <label>
                    {idx === 0 ? '固定端面' : '支承端面'}
                    <select
                      aria-label={idx === 0 ? '固定端面' : `支承端面 ${idx + 1}`}
                      value={sup.face}
                      onChange={(e) => updateSupport(idx, { face: e.target.value as FemFace })}
                    >
                      {Object.entries(faces).map(([value, label]) => (
                        <option key={value} value={value}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : (
                  <label>
                    半径 R (mm)
                    <input
                      type="number"
                      min={0.5}
                      step="any"
                      value={sup.radius}
                      onChange={(e) => updateSupport(idx, { radius: e.target.value })}
                    />
                  </label>
                )}
                <label>
                  约束自由度
                  <select
                    value={sup.dof}
                    onChange={(e) =>
                      updateSupport(idx, { dof: e.target.value as FemSupportDof })
                    }
                  >
                    <option value="fixed">全固定 (XYZ)</option>
                    <option value="roller">滑动支承 (法向)</option>
                  </select>
                </label>
              </div>

              {sup.kind === 'point' ? (
                <div className="fem-grid-3">
                  {(['px', 'py', 'pz'] as const).map((k, axisIdx) => (
                    <label key={k}>
                      {'XYZ'[axisIdx]} (mm)
                      <input
                        type="number"
                        step="any"
                        value={sup[k]}
                        onChange={(e) => updateSupport(idx, { [k]: e.target.value })}
                      />
                    </label>
                  ))}
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                  <label className="fem-inline-check">
                    <input
                      type="checkbox"
                      checked={sup.useRegion}
                      onChange={(e) => updateSupport(idx, { useRegion: e.target.checked })}
                    />
                    局部区域%
                  </label>
                  <label className="fem-inline-check">
                    <input
                      type="checkbox"
                      checked={sup.projectToExposed}
                      onChange={(e) =>
                        updateSupport(idx, { projectToExposed: e.target.checked })
                      }
                    />
                    投射台阶面
                  </label>
                </div>
              )}

              {sup.kind === 'face' && sup.useRegion && (
                <div className="fem-grid-4">
                  <label>
                    U起%
                    <input
                      type="number"
                      min={0}
                      max={99}
                      value={sup.u0}
                      onChange={(e) => updateSupport(idx, { u0: e.target.value })}
                    />
                  </label>
                  <label>
                    U终%
                    <input
                      type="number"
                      min={1}
                      max={100}
                      value={sup.u1}
                      onChange={(e) => updateSupport(idx, { u1: e.target.value })}
                    />
                  </label>
                  <label>
                    V起%
                    <input
                      type="number"
                      min={0}
                      max={99}
                      value={sup.v0}
                      onChange={(e) => updateSupport(idx, { v0: e.target.value })}
                    />
                  </label>
                  <label>
                    V终%
                    <input
                      type="number"
                      min={1}
                      max={100}
                      value={sup.v1}
                      onChange={(e) => updateSupport(idx, { v1: e.target.value })}
                    />
                  </label>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Applied Forces / Loads Section */}
      <div className="fem-card">
        <div className="fem-card-head">
          <span>施加力与机械载荷 ({settings.loads.length})</span>
          <div className="flex items-center gap-1">
            {simForces.some((f) => f.enabled) && (
              <button
                type="button"
                className="fem-mini-btn inline-flex items-center gap-0.5 text-emerald-800"
                onClick={importSimForces}
                title="将运动仿真中设置的外力/力矩导入为有限元载荷"
              >
                <Zap size={11} /> 导入仿真力
              </button>
            )}
            {settings.loads.length < MAX_FEM_LOADS && (
              <button
                type="button"
                data-testid="cad-fem-add-load"
                className="fem-mini-btn inline-flex items-center gap-0.5"
                onClick={() =>
                  change({
                    loads: [
                      ...settings.loads,
                      defaultLoad(
                        primaryFixedFace === 'z-' ? 'z+' : 'z-',
                        '0',
                        '0',
                        '-50',
                        settings.loads.length + 1
                      ),
                    ],
                  })
                }
              >
                <Plus size={11} /> 添加施力
              </button>
            )}
          </div>
        </div>

        {settings.loads.map((ld, idx) => {
          const pickingThis = pickRequest?.kind === 'load' && pickRequest.index === idx;
          return (
            <div
              key={idx}
              className="rounded border border-[#e5e4da] bg-white p-1.5 space-y-1.5"
            >
              <div className="flex items-center justify-between gap-1">
                <label className="fem-inline-check font-semibold text-[#c2410c]">
                  <input
                    type="checkbox"
                    checked={ld.enabled}
                    onChange={(e) => updateLoad(idx, { enabled: e.target.checked })}
                  />
                  <span>
                    {ld.kind === 'torque' ? 'M' : ld.kind === 'pressure' ? 'P' : 'F'}
                    {idx + 1} · {ld.label}
                  </span>
                </label>
                <div className="flex items-center gap-1">
                  {onRequestPick && (
                    <button
                      type="button"
                      data-testid={`cad-fem-pick-load-${idx}`}
                      className={`fem-mini-btn inline-flex items-center gap-0.5 ${
                        pickingThis ? 'active' : ''
                      }`}
                      onClick={() =>
                        onRequestPick(pickingThis ? null : { kind: 'load', index: idx })
                      }
                      title="点击 3D 模型任意表面位置施加法向力"
                    >
                      <Crosshair size={11} />
                      {pickingThis ? '点击模型施力…' : '3D点选施力'}
                    </button>
                  )}
                  {settings.loads.length > 1 && (
                    <button
                      type="button"
                      className="fem-mini-btn text-rose-700"
                      title="删除此载荷"
                      onClick={() =>
                        change({
                          loads: settings.loads.filter((_, i) => i !== idx),
                        })
                      }
                    >
                      <Trash2 size={11} />
                    </button>
                  )}
                </div>
              </div>

              <div className="fem-grid">
                <label>
                  施力类型
                  <select
                    aria-label={`施力类型 ${idx + 1}`}
                    value={ld.kind}
                    onChange={(e) =>
                      updateLoad(idx, { kind: e.target.value as FemLoadKind })
                    }
                  >
                    <option value="force">端面合力 (N)</option>
                    <option value="point">3D 局部点施力 (N)</option>
                    <option value="pressure">法向均布压强 (MPa)</option>
                    <option value="torque">端面扭矩/弯矩 (N·m)</option>
                  </select>
                </label>

                {ld.kind !== 'point' ? (
                  <label>
                    {idx === 0 ? '受力端面' : `受力端面 #${idx + 1}`}
                    <select
                      aria-label={idx === 0 ? '受力端面' : `受力端面 ${idx + 1}`}
                      value={ld.face}
                      onChange={(e) =>
                        updateLoad(idx, { face: e.target.value as FemFace })
                      }
                    >
                      {Object.entries(faces).map(([value, label]) => (
                        <option key={value} value={value}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : (
                  <label>
                    作用半径 R (mm)
                    <input
                      type="number"
                      min={0.5}
                      step="any"
                      value={ld.radius}
                      onChange={(e) => updateLoad(idx, { radius: e.target.value })}
                    />
                  </label>
                )}
              </div>

              {ld.kind === 'point' && (
                <div className="fem-grid-3">
                  {(['px', 'py', 'pz'] as const).map((k, axisIdx) => (
                    <label key={k}>
                      施力 {'XYZ'[axisIdx]} (mm)
                      <input
                        type="number"
                        step="any"
                        value={ld[k]}
                        onChange={(e) => updateLoad(idx, { [k]: e.target.value })}
                      />
                    </label>
                  ))}
                </div>
              )}

              {(ld.kind === 'force' || ld.kind === 'point') && (
                <>
                  <div className="fem-grid-3">
                    {(['fx', 'fy', 'fz'] as const).map((key) => (
                      <label key={key}>
                        {'F' + key[1]} (N)
                        <input
                          type="number"
                          step="any"
                          value={ld[key]}
                          onChange={(e) => updateLoad(idx, { [key]: e.target.value })}
                        />
                      </label>
                    ))}
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {(
                      [
                        ['-Z 下压', '0', '0', '-100'],
                        ['+Z 上拉', '0', '0', '100'],
                        ['+X 推力', '100', '0', '0'],
                        ['-X 推力', '-100', '0', '0'],
                        ['+Y 侧向', '0', '100', '0'],
                      ] as const
                    ).map(([lbl, vx, vy, vz]) => {
                      const curMag =
                        Math.hypot(numeric(ld.fx) || 0, numeric(ld.fy) || 0, numeric(ld.fz) || 0) ||
                        100;
                      const scale = curMag / 100;
                      return (
                        <button
                          key={lbl}
                          type="button"
                          className="fem-mini-btn"
                          onClick={() =>
                            updateLoad(idx, {
                              fx: String(Math.round(Number(vx) * scale * 100) / 100),
                              fy: String(Math.round(Number(vy) * scale * 100) / 100),
                              fz: String(Math.round(Number(vz) * scale * 100) / 100),
                            })
                          }
                        >
                          {lbl}
                        </button>
                      );
                    })}
                  </div>
                </>
              )}

              {ld.kind === 'pressure' && (
                <label>
                  法向压强 P (MPa = N/mm²，正值为压入表面，负值为外拉)
                  <input
                    type="number"
                    step="any"
                    value={ld.pressure}
                    onChange={(e) => updateLoad(idx, { pressure: e.target.value })}
                  />
                </label>
              )}

              {ld.kind === 'torque' && (
                <div className="fem-grid-3">
                  {(['tx', 'ty', 'tz'] as const).map((key) => (
                    <label key={key}>
                      {'M' + key[1]} (N·m)
                      <input
                        type="number"
                        step="any"
                        value={ld[key]}
                        onChange={(e) => updateLoad(idx, { [key]: e.target.value })}
                      />
                    </label>
                  ))}
                </div>
              )}

              {ld.kind !== 'point' && (
                <>
                  <div className="flex flex-wrap items-center gap-2 pt-0.5">
                    <label className="fem-inline-check">
                      <input
                        type="checkbox"
                        checked={ld.useRegion}
                        onChange={(e) => updateLoad(idx, { useRegion: e.target.checked })}
                      />
                      局部施力区%
                    </label>
                    <label className="fem-inline-check">
                      <input
                        type="checkbox"
                        checked={ld.projectToExposed}
                        onChange={(e) =>
                          updateLoad(idx, { projectToExposed: e.target.checked })
                        }
                      />
                      投射台阶面
                    </label>
                  </div>
                  {ld.useRegion && (
                    <div className="fem-grid-4">
                      <label>
                        U起%
                        <input
                          type="number"
                          min={0}
                          max={99}
                          value={ld.u0}
                          onChange={(e) => updateLoad(idx, { u0: e.target.value })}
                        />
                      </label>
                      <label>
                        U终%
                        <input
                          type="number"
                          min={1}
                          max={100}
                          value={ld.u1}
                          onChange={(e) => updateLoad(idx, { u1: e.target.value })}
                        />
                      </label>
                      <label>
                        V起%
                        <input
                          type="number"
                          min={0}
                          max={99}
                          value={ld.v0}
                          onChange={(e) => updateLoad(idx, { v0: e.target.value })}
                        />
                      </label>
                      <label>
                        V终%
                        <input
                          type="number"
                          min={1}
                          max={100}
                          value={ld.v1}
                          onChange={(e) => updateLoad(idx, { v1: e.target.value })}
                        />
                      </label>
                    </div>
                  )}
                </>
              )}
            </div>
          );
        })}
      </div>

      {/* Global Body / Inertia / Thermal Loads */}
      <details className="fem-card">
        <summary className="cursor-pointer font-semibold text-[11px] text-[#374151]">
          体积与惯性载荷（自重过载 / 离心旋转 / 温差热应力）
        </summary>
        <div className="space-y-1.5 pt-1">
          <div className="fem-grid">
            <label>
              重力与过载加速度
              <select
                value={settings.gravityPreset}
                onChange={(e) =>
                  change({
                    gravityPreset: e.target.value as Settings['gravityPreset'],
                  })
                }
              >
                <option value="off">不计自重</option>
                <option value="1g">1G 标准自重 (−9.81 m/s²)</option>
                <option value="3g">3G 机动过载 (−29.43 m/s²)</option>
                <option value="5g">5G 冲击过载 (−49.05 m/s²)</option>
                <option value="custom">自定义加速度向量</option>
              </select>
            </label>
            <label>
              材料密度 ρ (g/cm³)
              <input
                type="number"
                min={0.05}
                max={30}
                step="any"
                value={settings.density}
                onChange={(e) => change({ density: e.target.value })}
              />
            </label>
          </div>

          {settings.gravityPreset === 'custom' && (
            <div className="fem-grid-3">
              {(['gx', 'gy', 'gz'] as const).map((k) => (
                <label key={k}>
                  {k.toUpperCase()} (m/s²)
                  <input
                    type="number"
                    step="any"
                    value={settings[k]}
                    onChange={(e) => change({ [k]: e.target.value })}
                  />
                </label>
              ))}
            </div>
          )}

          <div className="fem-grid">
            <label className="fem-inline-check pt-1">
              <input
                type="checkbox"
                checked={settings.centrifugalEnabled}
                onChange={(e) => change({ centrifugalEnabled: e.target.checked })}
              />
              启用旋转离心载荷
            </label>
            <label className="fem-inline-check pt-1">
              <input
                type="checkbox"
                checked={settings.thermalEnabled}
                onChange={(e) => change({ thermalEnabled: e.target.checked })}
              />
              启用热膨胀温差应力
            </label>
          </div>

          {settings.centrifugalEnabled && (
            <div className="fem-grid">
              <label>
                旋转轴（过原点）
                <select
                  value={settings.centrifugalAxis}
                  onChange={(e) =>
                    change({ centrifugalAxis: e.target.value as 'x' | 'y' | 'z' })
                  }
                >
                  <option value="z">绕 CAD Z 轴</option>
                  <option value="x">绕 CAD X 轴</option>
                  <option value="y">绕 CAD Y 轴</option>
                </select>
              </label>
              <label>
                转速 (RPM)
                <input
                  type="number"
                  step="any"
                  value={settings.centrifugalRpm}
                  onChange={(e) => change({ centrifugalRpm: e.target.value })}
                />
              </label>
            </div>
          )}

          {settings.thermalEnabled && (
            <div className="fem-grid">
              <label>
                工作温差 ΔT (°C)
                <input
                  type="number"
                  step="any"
                  value={settings.deltaTempC}
                  onChange={(e) => change({ deltaTempC: e.target.value })}
                />
              </label>
              <label>
                线膨胀系数 α (1/K)
                <input
                  type="number"
                  step="any"
                  value={settings.thermalExpansion}
                  onChange={(e) => change({ thermalExpansion: e.target.value })}
                />
              </label>
            </div>
          )}
        </div>
      </details>

      {/* Material & Mesh Resolution */}
      <div className="fem-grid">
        <label>
          工程材料与强度库
          <select
            aria-label="材料参考值"
            value={settings.material}
            onChange={(e) => selectMaterial(e.target.value)}
          >
            {Object.entries(ENGINEERING_MATERIALS).map(([key, m]) => (
              <option key={key} value={key}>
                {m.name}
              </option>
            ))}
            <option value="custom">自定义材料参数</option>
          </select>
        </label>
        <label>
          网格精度
          <select
            aria-label="网格分辨率"
            value={settings.resolution}
            onChange={(e) => change({ resolution: Number(e.target.value) })}
          >
            <option value={8}>快速 (8 格)</option>
            <option value={12}>标准 (12 格)</option>
            <option value={16}>精细 (16 格)</option>
            <option value={20}>高精 (20 格)</option>
            <option value={24}>超精 (24 格)</option>
            <option value={28}>极精 (28 格)</option>
          </select>
        </label>
      </div>

      <div className="fem-grid">
        <label>
          屈服强度 σy (MPa)
          <input
            type="number"
            min={0.1}
            step="any"
            aria-label="屈服强度"
            value={settings.yieldStrength}
            onChange={(e) => change({ yieldStrength: e.target.value })}
          />
        </label>
        <label>
          目标安全系数 SF
          <input
            type="number"
            min={1}
            max={20}
            step={0.1}
            value={settings.safetyFactorTarget}
            onChange={(e) => change({ safetyFactorTarget: e.target.value })}
          />
        </label>
      </div>

      {settings.material === 'custom' && (
        <div className="fem-grid">
          <label>
            弹性模量 E (MPa)
            <input
              type="number"
              step="any"
              value={settings.young}
              onChange={(e) => change({ young: e.target.value })}
            />
          </label>
          <label>
            泊松比 ν
            <input
              type="number"
              step="any"
              value={settings.poisson}
              onChange={(e) => change({ poisson: e.target.value })}
            />
          </label>
        </div>
      )}

      <div className="fem-actions">
        <button
          type="button"
          className="fem-run"
          data-testid="cad-fem-run"
          disabled={busy}
          onClick={() => void run()}
        >
          {busy && <Loader2 className="animate-spin" size={14} aria-hidden />}
          {phase === 'mesh'
            ? '划分网格…'
            : phase === 'solve'
              ? '求解强度中…'
              : result
                ? '重新计算强度'
                : '运行强度仿真'}
        </button>
        {busy && (
          <button
            type="button"
            onClick={() => {
              active.current?.abort();
              setPhase('cancelled');
            }}
          >
            取消
          </button>
        )}
      </div>

      {error && (
        <p role="alert" className="fem-error" data-testid="cad-fem-error">
          {error}
        </p>
      )}

      <div role="status" className={busy || result ? 'sr-only' : undefined}>
        {pickRequest
          ? '请在左侧 3D 视口中直接单击零件表面以拾取位置与法线方向…'
          : phase === 'stale'
            ? '工况已修改，请重新运行强度计算。'
            : phase === 'cancelled'
              ? '计算已取消。'
              : null}
      </div>

      {result && (
        <section aria-label="求解结果" data-testid="cad-fem-result" className="fem-results">
          {strengthEvaluation && (
            <div
              className={`fem-strength-banner ${strengthEvaluation.cls}`}
              data-testid="cad-fem-strength-verdict"
            >
              <div className="flex items-center justify-between font-bold">
                <span className="inline-flex items-center gap-1">
                  <ShieldCheck size={14} />
                  {strengthEvaluation.verdict}
                </span>
                <span className="font-mono" data-testid="cad-fem-safety-factor">
                  SF = {femNumber(result.minSafetyFactor!)}×
                </span>
              </div>
              <div className="text-[10.5px] opacity-90">{strengthEvaluation.detail}</div>
            </div>
          )}

          <dl className="fem-grid">
            <div>
              <dt>最大位移</dt>
              <dd data-testid="cad-fem-max-displacement">
                {femNumber(result.maxDisplacement)} <small>mm</small>
              </dd>
            </div>
            <div>
              <dt>最大等效应力 (von Mises)</dt>
              <dd data-testid="cad-fem-max-stress">
                {femNumber(result.maxStress)} <small>MPa</small>
              </dd>
            </div>
            <div>
              <dt>最大拉应力 σ₁ / 切应力 τ</dt>
              <dd>
                {femNumber(result.maxPrincipalStress)} / {femNumber(result.maxShearStress)}{' '}
                <small>MPa</small>
              </dd>
            </div>
            <div>
              <dt>等效刚度 / 应变能</dt>
              <dd>
                {effectiveStiffness ? femNumber(effectiveStiffness) : '—'} <small>N/mm</small> ·{' '}
                {femNumber(result.strainEnergyMj)} <small>mJ</small>
              </dd>
            </div>
          </dl>

          <div className="fem-note space-y-0.5">
            <div>
              支座反力 <strong data-testid="cad-fem-reaction">{triple(result.reaction)}</strong> N
              · 反力矩{' '}
              <strong>
                {triple(result.reactionMoment.map((m) => m / 1000))}
              </strong>{' '}
              N·m
            </div>
            <div>
              {result.elementCount} 单元 / {result.nodeCount} 节点 · 迭代 {result.iterations} 步
              {result.massGrams !== undefined ? ` · 估算质量 ${femNumber(result.massGrams)} g` : ''}
            </div>
          </div>

          {onOverlayChange && (
            <div className="flex items-center justify-between gap-2 rounded border border-[#ccfbf1] bg-[#f0fdfa] px-2 py-1 text-[11px]">
              <label className="fem-inline-check font-semibold text-[#115e59]">
                <input
                  type="checkbox"
                  checked={show3dOverlay}
                  onChange={(e) => setShow3dOverlay(e.target.checked)}
                />
                在主 3D 视口叠加变形云图与力矢量
              </label>
              {show3dOverlay && (
                <label className="fem-inline-check text-[#115e59]">
                  <input
                    type="checkbox"
                    checked={showWireframe}
                    onChange={(e) => setShowWireframe(e.target.checked)}
                  />
                  网格线
                </label>
              )}
            </div>
          )}
        </section>
      )}

      <FemFieldView
        result={result}
        fixed={primaryFixedFace}
        supports={supports}
        loads={loads}
        metric={metric}
        onMetricChange={setMetric}
        deformation={deformation}
        onDeformationChange={setDeformation}
      />

      {onSaveStudy && (
        <details className="fem-card">
          <summary className="cursor-pointer font-semibold text-[11px] text-[#374151]">
            多工况仿真方案管理 ({femStudies.length})
          </summary>
          <div className="space-y-1.5 pt-1">
            <div className="flex gap-1">
              <input
                type="text"
                placeholder="输入工况名称，如：极限负载 200N"
                value={studyNameDraft}
                onChange={(e) => setStudyNameDraft(e.target.value)}
              />
              <button
                type="button"
                className="fem-mini-btn shrink-0"
                onClick={() => {
                  const name = studyNameDraft.trim() || `强度工况 ${femStudies.length + 1}`;
                  onSaveStudy(name, buildCurrentFemCase());
                  setStudyNameDraft('');
                }}
              >
                保存工况
              </button>
            </div>
            {femStudies.length > 0 && (
              <div className="space-y-1 max-h-28 overflow-auto">
                {femStudies.map((st) => (
                  <div
                    key={st.id}
                    className="flex items-center justify-between gap-1 rounded border border-[#e5e4da] bg-white px-1.5 py-1 text-[10.5px]"
                  >
                    <button
                      type="button"
                      className="text-left font-semibold text-[#0f766e] hover:underline truncate flex-1"
                      onClick={() => {
                        if (st.femCase) {
                          setSettings(restoreSettings(st.femCase));
                          onLoadStudy?.(st);
                        }
                      }}
                    >
                      {st.name}
                    </button>
                    {onDeleteStudy && (
                      <button
                        type="button"
                        className="text-rose-600 px-1"
                        title="删除工况"
                        onClick={() => onDeleteStudy(st.id)}
                      >
                        ×
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </details>
      )}

      <details className="fem-details">
        <summary>计算说明</summary>
        <p>
          采用三维八节点六面体线弹性/热弹性静力有限元，支持多端面/局部点固定与滑动支承、集中力/法向压强/扭矩/自重/离心旋转与热膨胀工况，输出 von Mises 等效应力、主应力 σ₁、最大切应力 τmax 及屈服安全系数 SF。
        </p>
      </details>
    </section>
  );
}
