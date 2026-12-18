import { useEffect, useMemo, useRef, useState } from 'react';
import type { FemFace, FemLoad, FemResult, FemSupport } from './femSolver';
import { displacedNodes, femSurface, surfacePatch, type Surface } from './femSurface';
import type { FemDisplayMetric } from './femViewportOverlay';

type Vec = [number, number, number];
type View = 'iso' | 'xy' | 'xz' | 'yz';
type Point = [number, number];
export type FemDeformationMode = 'auto' | 'actual' | 'original';
type HitFace = { polygon: Point[]; cell: number };

const AXES = ['X', 'Y', 'Z'];
const LOAD_COLORS = ['#ff9874', '#d9b4ff', '#ffd36f', '#75dfd6', '#f472b6', '#34d399'];
const PALETTE = [
  [62, 61, 144],
  [43, 112, 142],
  [34, 161, 135],
  [121, 201, 84],
  [251, 231, 77],
  [239, 78, 42],
];
const SAFETY_PALETTE = [
  [225, 36, 56],
  [245, 122, 31],
  [245, 209, 56],
  [46, 189, 112],
  [36, 117, 199],
];

function buildColorTable(stops: number[][]): string[] {
  return Array.from({ length: 256 }, (_, i) => {
    const value = (i / 255) * (stops.length - 1);
    const low = Math.min(Math.floor(value), stops.length - 2);
    return (
      'rgb(' +
      stops[low]
        .map((v, k) => Math.round(v + (stops[low + 1][k] - v) * (value - low)))
        .join(',') +
      ')'
    );
  });
}

const COLORS = buildColorTable(PALETTE);
const SAFETY_COLORS = buildColorTable(SAFETY_PALETTE);

const FACE_NORMALS: Record<FemFace, Vec> = {
  'x-': [-1, 0, 0],
  'x+': [1, 0, 0],
  'y-': [0, -1, 0],
  'y+': [0, 1, 0],
  'z-': [0, 0, -1],
  'z+': [0, 0, 1],
};

const VIEWS: Record<View, { right: Vec; up: Vec; camera: Vec }> = {
  iso: { right: [0.8, 0.6, 0], up: [-0.36, 0.48, 0.8], camera: [0.48, -0.64, 0.6] },
  xy: { right: [1, 0, 0], up: [0, 1, 0], camera: [0, 0, 1] },
  xz: { right: [1, 0, 0], up: [0, 0, 1], camera: [0, -1, 0] },
  yz: { right: [0, 1, 0], up: [0, 0, 1], camera: [1, 0, 0] },
};

function dot(a: Vec, b: Vec) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

export function femNumber(value: number): string {
  if (!value || !Number.isFinite(value)) return '0';
  const absolute = Math.abs(value);
  return absolute < 0.001 || absolute >= 1e6
    ? value.toExponential(2)
    : Number(value.toPrecision(4)).toString();
}

function path(ctx: CanvasRenderingContext2D, polygon: Point[]) {
  ctx.beginPath();
  polygon.forEach(([x, y], i) => {
    if (i) ctx.lineTo(x, y);
    else ctx.moveTo(x, y);
  });
  ctx.closePath();
}

function frontFacing(points: Point[], axis: number, side: number) {
  let area = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i],
      b = points[(i + 1) % points.length];
    area += a[0] * b[1] - a[1] * b[0];
  }
  return area * (axis === 1 ? -side : side) < -1e-6;
}

function hitFace(p: Point, faces: HitFace[]) {
  for (let i = faces.length - 1; i >= 0; i--) {
    const { polygon, cell } = faces[i];
    let inside = false;
    for (let j = 0; j < polygon.length; j++) {
      const a = polygon[j],
        b = polygon[(j + 1) % polygon.length];
      if (
        a[1] > p[1] !== b[1] > p[1] &&
        p[0] < a[0] + ((p[1] - a[1]) * (b[0] - a[0])) / (b[1] - a[1])
      ) {
        inside = !inside;
      }
    }
    if (inside) return cell;
  }
  return null;
}

function drawForce(
  ctx: CanvasRenderingContext2D,
  [x, y]: Point,
  force: Vec,
  color: string,
  view: View,
  torqueRing = false
) {
  const { right, up, camera } = VIEWS[view];
  const norm = Math.hypot(...force);
  if (!norm || !Number.isFinite(norm)) return;
  const dx = (23 * dot(force, right)) / norm,
    dy = (-23 * dot(force, up)) / norm;
  ctx.strokeStyle = ctx.fillStyle = color;
  ctx.lineWidth = 1.8;
  if (torqueRing) {
    ctx.beginPath();
    ctx.arc(x, y, 8, 0.25 * Math.PI, 1.75 * Math.PI);
    ctx.stroke();
  }
  if (Math.hypot(dx, dy) > 2.5) {
    const angle = Math.atan2(dy, dx),
      tx = x + dx,
      ty = y + dy;
    ctx.beginPath();
    ctx.arc(x, y, 3, 0, 2 * Math.PI);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(tx, ty);
    ctx.stroke();
    path(ctx, [
      [tx, ty],
      [tx - 6 * Math.cos(angle - 0.55), ty - 6 * Math.sin(angle - 0.55)],
      [tx - 6 * Math.cos(angle + 0.55), ty - 6 * Math.sin(angle + 0.55)],
    ]);
    ctx.fill();
  } else {
    ctx.beginPath();
    ctx.arc(x, y, 5, 0, 2 * Math.PI);
    ctx.fillStyle = '#172332';
    ctx.fill();
    ctx.stroke();
    if (dot(force, camera) > 0) {
      ctx.beginPath();
      ctx.arc(x, y, 1.8, 0, 2 * Math.PI);
      ctx.fillStyle = color;
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.moveTo(x - 3, y - 3);
      ctx.lineTo(x + 3, y + 3);
      ctx.moveTo(x + 3, y - 3);
      ctx.lineTo(x - 3, y + 3);
      ctx.stroke();
    }
  }
}

function mapPointToDiagram(
  point: Vec,
  resultBounds: [Vec, Vec] | undefined,
  surfaceBounds: [Vec, Vec]
): Vec {
  if (!resultBounds) {
    // Map arbitrary point roughly onto preview box
    return [
      Math.min(surfaceBounds[1][0], Math.max(surfaceBounds[0][0], point[0])),
      Math.min(surfaceBounds[1][1], Math.max(surfaceBounds[0][1], point[1])),
      Math.min(surfaceBounds[1][2], Math.max(surfaceBounds[0][2], point[2])),
    ];
  }
  return point;
}

function drawMap(
  canvas: HTMLCanvasElement,
  surface: Surface,
  nodes: Vec[],
  result: FemResult | null,
  fields: Float32Array | null,
  metric: FemDisplayMetric,
  minimum: number,
  maximum: number,
  view: View,
  supports: FemSupport[],
  loads: FemLoad[],
  selected: number | null
): HitFace[] {
  const ctx = canvas.getContext('2d');
  const width = canvas.clientWidth,
    height = canvas.clientHeight;
  if (!ctx || !width || !height) return [];
  const ratio = Math.min(window.devicePixelRatio || 1, 2.5);
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  ctx.scale(ratio, ratio);

  const { right, up, camera } = VIEWS[view];
  let left = Infinity,
    bottom = Infinity,
    top = -Infinity,
    rightmost = -Infinity;
  const fit = (p: Vec) => {
    const x = dot(p, right),
      y = dot(p, up);
    left = Math.min(left, x);
    rightmost = Math.max(rightmost, x);
    bottom = Math.min(bottom, y);
    top = Math.max(top, y);
  };
  surface.original.forEach(fit);
  if (nodes !== surface.original) nodes.forEach(fit);
  const scale = Math.min(
    Math.max(1, width - 72) / Math.max(rightmost - left, 1e-15),
    Math.max(1, height - 52) / Math.max(top - bottom, 1e-15)
  );
  const project = (p: Vec): Point => [
    width / 2 + scale * (dot(p, right) - (left + rightmost) / 2),
    height / 2 - scale * (dot(p, up) - (top + bottom) / 2),
  ];
  const screen = nodes.map(project),
    depths = nodes.map((p) => dot(p, camera));
  const ordered = surface.faces
    .map((f) => ({
      cell: f.cell,
      polygon: f.nodes.map((i) => screen[i]),
      depth: f.nodes.reduce((s, i) => s + depths[i], 0),
      axis: f.axis,
      side: f.side,
    }))
    .filter((f) => frontFacing(f.polygon, f.axis, f.side))
    .sort((a, b) => a.depth - b.depth);

  for (const { cell, polygon } of ordered) {
    let color = '#304257';
    if (fields) {
      if (metric === 'safety') {
        const t = (Math.min(4, Math.max(0.5, fields[cell])) - 0.5) / 3.5;
        color = SAFETY_COLORS[Math.min(255, Math.max(0, Math.round(255 * t)))];
      } else {
        const span = Math.max(1e-12, maximum - minimum);
        const idx = maximum > minimum ? Math.min(255, Math.max(0, Math.round((255 * (fields[cell] - minimum)) / span))) : 0;
        color = COLORS[idx];
      }
    }
    path(ctx, polygon);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.strokeStyle = result ? color : '#6a7c93';
    ctx.lineWidth = 0.6;
    ctx.stroke();
  }

  if (nodes !== surface.original) {
    const original = surface.original.map(project);
    const edges = new Map<number, [number, number]>();
    for (const f of surface.faces) {
      if (!frontFacing(f.nodes.map((i) => original[i]), f.axis, f.side)) continue;
      f.nodes.forEach((a, i) => {
        const b = f.nodes[(i + 1) % 4],
          key = Math.min(a, b) * original.length + Math.max(a, b);
        if (!edges.delete(key)) edges.set(key, [a, b]);
      });
    }
    ctx.strokeStyle = '#e8f0fa';
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 2]);
    ctx.beginPath();
    for (const [a, b] of edges.values()) {
      ctx.moveTo(...original[a]);
      ctx.lineTo(...original[b]);
    }
    ctx.stroke();
    ctx.setLineDash([]);
  }

  for (const sup of supports) {
    if (sup.enabled === false) continue;
    let center: Vec | null = null;
    if (sup.kind === 'point' && sup.point) {
      center = mapPointToDiagram(sup.point, result?.modelBounds, surface.bounds);
    } else if (sup.face) {
      const patch = surfacePatch(surface, nodes, sup.face, sup.region);
      if (patch) {
        center = patch.center;
        if (sup.region) {
          ctx.fillStyle = '#60a5fa28';
          ctx.strokeStyle = '#60a5fabb';
          ctx.lineWidth = 0.8;
          for (const quad of patch.polygons) {
            path(ctx, quad.map(project));
            ctx.fill();
            ctx.stroke();
          }
        }
      }
    }
    if (center) {
      const [x, y] = project(center);
      ctx.fillStyle = sup.dof === 'roller' ? '#38bdf8' : '#79afff';
      ctx.strokeStyle = '#0c1727';
      ctx.lineWidth = 1.2;
      if (sup.dof === 'roller') {
        ctx.beginPath();
        ctx.arc(x, y, 4.5, 0, 2 * Math.PI);
        ctx.fill();
        ctx.stroke();
      } else {
        ctx.fillRect(x - 4, y - 4, 8, 8);
        ctx.strokeRect(x - 4, y - 4, 8, 8);
      }
    }
  }

  loads.forEach((load, index) => {
    if (load.enabled === false) return;
    const kind = load.kind ?? (load.point ? 'point' : 'force');
    const color = LOAD_COLORS[index % LOAD_COLORS.length];
    let center: Vec | null = null;

    if (kind === 'point' && load.point) {
      center = mapPointToDiagram(load.point, result?.modelBounds, surface.bounds);
    } else {
      const patch = surfacePatch(surface, nodes, load.face, load.region);
      if (!patch) return;
      center = patch.center;
      ctx.fillStyle = color + '20';
      ctx.strokeStyle = color + 'aa';
      ctx.lineWidth = 0.8;
      for (const quad of patch.polygons) {
        path(ctx, quad.map(project));
        ctx.fill();
        ctx.stroke();
      }
    }
    if (!center) return;
    const anchor = project(center);
    let drawVec: Vec = load.force;
    if (kind === 'pressure' && load.pressure) {
      const n = FACE_NORMALS[load.face];
      const s = load.pressure > 0 ? -1 : 1;
      drawVec = [n[0] * s, n[1] * s, n[2] * s];
    } else if (kind === 'torque' && load.torqueNm) {
      drawVec = load.torqueNm;
    }
    drawForce(ctx, anchor, drawVec, color, view, kind === 'torque');
    ctx.font = 'bold 10px sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#172332';
    ctx.fillStyle = color;
    const lx = Math.max(1, Math.min(width - 24, anchor[0] + 5));
    const ly = Math.max(12, Math.min(height - 6, anchor[1] - 3));
    const tag = (kind === 'torque' ? 'M' : kind === 'pressure' ? 'P' : 'F') + (index + 1);
    ctx.strokeText(tag, lx, ly);
    ctx.fillText(tag, lx, ly);
  });

  if (result && selected !== null && selected < result.elementCount) {
    const center: Vec = [0, 0, 0];
    for (let k = 0; k < 8; k++) {
      const p = nodes[result.elementNodes[8 * selected + k]];
      for (let axis = 0; axis < 3; axis++) center[axis] += p[axis] / 8;
    }
    const [x, y] = project(center);
    ctx.beginPath();
    ctx.arc(x, y, 5, 0, 2 * Math.PI);
    ctx.strokeStyle = '#172332';
    ctx.lineWidth = 3.5;
    ctx.stroke();
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }

  ctx.font = '10px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let i = 0; i < 3; i++) {
    if (Math.hypot(right[i], up[i]) < 0.1) continue;
    const ox = 20,
      oy = height - 20;
    ctx.strokeStyle = ctx.fillStyle = ['#ffa591', '#88dfa9', '#92baff'][i];
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(ox, oy);
    ctx.lineTo(ox + right[i] * 13, oy - up[i] * 13);
    ctx.stroke();
    ctx.fillText(AXES[i], ox + right[i] * 20, oy - up[i] * 20);
  }
  return ordered;
}

export function FemFieldView({
  result,
  fixed,
  supports,
  loads,
  metric: controlledMetric,
  onMetricChange,
  deformation: controlledDeformation,
  onDeformationChange,
}: {
  result: FemResult | null;
  fixed: FemFace;
  supports?: FemSupport[];
  loads: FemLoad[];
  metric?: FemDisplayMetric;
  onMetricChange?: (m: FemDisplayMetric) => void;
  deformation?: FemDeformationMode;
  onDeformationChange?: (d: FemDeformationMode) => void;
}) {
  const [innerMetric, setInnerMetric] = useState<FemDisplayMetric>('stress');
  const [view, setView] = useState<View>('iso');
  const [innerDeformation, setInnerDeformation] = useState<FemDeformationMode>('auto');
  const [probe, setProbe] = useState<{ result: FemResult; index: number } | null>(null);

  const metric = controlledMetric ?? innerMetric;
  const deformation = controlledDeformation ?? innerDeformation;
  const setMetric = (m: FemDisplayMetric) => {
    setInnerMetric(m);
    onMetricChange?.(m);
  };
  const setDeformation = (d: FemDeformationMode) => {
    setInnerDeformation(d);
    onDeformationChange?.(d);
  };

  const hits = useRef<HitFace[]>([]);
  const selected = result && probe?.result === result ? probe.index : null;

  useEffect(() => {
    setProbe(null);
  }, [result]);

  const effectiveSupports = useMemo<FemSupport[]>(
    () =>
      supports && supports.length > 0
        ? supports
        : [{ kind: 'face', face: fixed, dof: 'fixed', enabled: true }],
    [supports, fixed]
  );

  const canvas = useRef<HTMLCanvasElement>(null);
  const surface = useMemo(() => femSurface(result), [result]);
  const longest = Math.max(...surface.bounds[1].map((x, k) => x - surface.bounds[0][k]));
  const auto = result?.maxDisplacement ? (longest * 0.15) / result.maxDisplacement : 1;
  const multiplier = deformation === 'auto' ? auto : deformation === 'original' ? 0 : 1;
  const nodes = useMemo(
    () => displacedNodes(surface, result, multiplier),
    [surface, result, multiplier]
  );

  const fields =
    result &&
    (metric === 'displacement'
      ? result.displacements
      : metric === 'safety'
        ? result.safetyFactors
        : metric === 'principal'
          ? result.principalStresses
          : metric === 'shear'
            ? result.shearStresses
            : result.stresses);

  const peak = useMemo(() => {
    if (!fields || !fields.length) return 0;
    if (metric === 'safety') {
      return fields.reduce((worst, v, i) => (v > 0 && v < fields[worst] ? i : worst), 0);
    }
    return fields.reduce((best, v, i) => (v > fields[best] ? i : best), 0);
  }, [fields, metric]);

  const minimum = useMemo(() => {
    if (!fields || !fields.length) return 0;
    if (metric === 'principal') return Math.min(0, ...fields);
    if (metric === 'safety') return 0.5;
    return 0;
  }, [fields, metric]);

  const maximum = metric === 'safety' ? 4.0 : (fields?.[peak] ?? 0);
  const unit =
    metric === 'displacement' ? 'mm' : metric === 'safety' ? '×' : 'MPa';
  const metricTitle: Record<FemDisplayMetric, string> = {
    stress: '等效应力',
    safety: '安全系数',
    principal: '第一主应力',
    shear: '最大切应力',
    displacement: '位移大小',
  };

  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const redraw = () => {
      hits.current = drawMap(
        el,
        surface,
        nodes,
        result,
        fields,
        metric,
        minimum,
        maximum,
        result ? view : 'iso',
        effectiveSupports,
        loads,
        selected
      );
    };
    const observer = new ResizeObserver(redraw);
    observer.observe(el);
    redraw();
    return () => observer.disconnect();
  }, [
    surface,
    nodes,
    result,
    fields,
    metric,
    minimum,
    maximum,
    view,
    effectiveSupports,
    loads,
    selected,
  ]);

  return (
    <figure className="fem-figure">
      <figcaption>
        <span>{result ? '强度与变形云图' : '工况约束与载荷示意'}</span>
        {result && (
          <button
            type="button"
            className="rounded border border-[#c5c3b6] bg-[#fafaf6] hover:bg-[#fff8dc] px-1.5 py-0.5 text-[11px] font-semibold"
            data-testid="cad-fem-peak"
            onClick={() => setProbe({ result, index: peak })}
          >
            {metric === 'safety' ? '定位最薄弱处' : '定位峰值'}
          </button>
        )}
      </figcaption>

      {result && (
        <div className="fem-grid-3">
          <label>
            显示量
            <select
              value={metric}
              onChange={(e) => setMetric(e.target.value as FemDisplayMetric)}
            >
              <option value="stress">等效应力 (von Mises)</option>
              {result.yieldStrength && <option value="safety">安全系数 (SF)</option>}
              <option value="principal">第一主应力 (拉 σ₁)</option>
              <option value="shear">最大切应力 (τmax)</option>
              <option value="displacement">位移大小 (|u|)</option>
            </select>
          </label>
          <label>
            视角
            <select value={view} onChange={(e) => setView(e.target.value as View)}>
              <option value="iso">轴测</option>
              <option value="xy">XY 俯视</option>
              <option value="xz">XZ 正视</option>
              <option value="yz">YZ 侧视</option>
            </select>
          </label>
          <label>
            变形
            <select
              data-testid="cad-fem-deformation"
              value={deformation}
              onChange={(e) => setDeformation(e.target.value as FemDeformationMode)}
            >
              <option value="auto">自动放大</option>
              <option value="actual">实际 ×1</option>
              <option value="original">原始几何</option>
            </select>
          </label>
        </div>
      )}

      <canvas
        ref={canvas}
        className={result ? 'fem-map' : 'fem-diagram'}
        data-testid={result ? 'cad-fem-map' : 'cad-fem-diagram'}
        role="img"
        aria-label={
          result
            ? `单元${metricTitle[metric]}分布，范围 ${femNumber(minimum)} 至 ${femNumber(maximum)} ${unit}`
            : '示意方块上的固定端面与施力方向'
        }
        onClick={(event) => {
          if (!result) return;
          const box = event.currentTarget.getBoundingClientRect();
          const index = hitFace([event.clientX - box.left, event.clientY - box.top], hits.current);
          setProbe(index === null ? null : { result, index });
        }}
      />

      {result && (
        <div className={`fem-scale ${metric === 'safety' ? 'fem-scale-safety' : ''}`}>
          <span>{metric === 'safety' ? '≤0.5 危险' : femNumber(minimum)}</span>
          <i />
          <span>
            {metric === 'safety' ? '≥4.0 安全' : `${femNumber(maximum)} ${unit}`}
          </span>
        </div>
      )}

      <div className="fem-marks" style={{ flexWrap: 'wrap' }}>
        {effectiveSupports
          .filter((s) => s.enabled !== false)
          .map((s, idx) => (
            <span key={`sup-${idx}`} className="text-[#1d4ed8] font-semibold">
              {s.dof === 'roller' ? '● 滑动 ' : '■ 固定 '}
              {s.kind === 'point' ? '3D点' : (s.face ?? fixed).toUpperCase()}
            </span>
          ))}
        {loads
          .filter((l) => l.enabled !== false)
          .map((load, i) => {
            const kind = load.kind ?? (load.point ? 'point' : 'force');
            const prefix = kind === 'torque' ? 'M' : kind === 'pressure' ? 'P' : 'F';
            return (
              <span key={`ld-${i}`} style={{ color: '#c2410c', fontWeight: 600 }}>
                {prefix}
                {i + 1} {kind === 'point' ? '3D点' : load.face.toUpperCase()}
              </span>
            );
          })}
        {result && (
          <span className="ml-auto text-[#6b7280]" data-testid="cad-fem-scale">
            {multiplier ? `变形 ${femNumber(multiplier)}×` : '未放大'}
          </span>
        )}
      </div>

      {result && selected !== null && (
        <output className="fem-probe" data-testid="cad-fem-probe" aria-live="polite">
          单元 #{selected + 1} (
          {Array.from(result.centers.subarray(3 * selected, 3 * selected + 3))
            .map(femNumber)
            .join(', ')}
          ) mm · 位移 {femNumber(result.displacements[selected])} mm · 等效应力{' '}
          {femNumber(result.stresses[selected])} MPa · σ₁{' '}
          {femNumber(result.principalStresses[selected])} MPa · τmax{' '}
          {femNumber(result.shearStresses[selected])} MPa
          {result.yieldStrength
            ? ` · 安全系数 ${femNumber(result.safetyFactors[selected])}×`
            : ''}
        </output>
      )}
    </figure>
  );
}
