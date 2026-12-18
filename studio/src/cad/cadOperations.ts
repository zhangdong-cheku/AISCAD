import { SHAPE_COLORS, type ScadPlacement } from './model';
import { PRESET_SCAD_PARTS, buildCall, parseModule, placementSize } from './scadLibrary';
import type { CadAssemblyTemplate } from './scadModuleLibs';

function roundCoord(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.round(v * 100) / 100;
}

function normDeg(deg: number): number {
  if (!Number.isFinite(deg)) return 0;
  const wrapped = ((deg % 360) + 540) % 360 - 180;
  return Math.abs(wrapped) < 1e-6 ? 0 : Math.round(wrapped * 100) / 100;
}

/**
 * Creates a symmetric mirror copy of `part` across the world X=0 or Y=0 plane.
 * If the part is sitting right on the mirror plane (`|coord| < 1mm`), shifts the
 * mirrored copy cleanly beside the original so the two parts do not overlap.
 */
export function mirrorPlacement(
  part: ScadPlacement,
  axis: 'x' | 'y',
  nextId: string
): ScadPlacement {
  const size = placementSize(part.call);
  const rx = part.rx ?? 0;
  const ry = part.ry ?? 0;
  const rz = part.rz ?? 0;

  if (axis === 'x') {
    const mirroredX =
      Math.abs(part.x) >= 1 ? roundCoord(-part.x) : roundCoord(part.x + Math.max(24, size.w + 10));
    return {
      ...part,
      id: nextId,
      label: `${part.label.replace(/\s*\(X镜像\)$/, '')} (X镜像)`,
      x: mirroredX,
      rx: normDeg(rx),
      ry: normDeg(-ry),
      rz: normDeg(-rz),
    };
  }

  const mirroredY =
    Math.abs(part.y) >= 1 ? roundCoord(-part.y) : roundCoord(part.y + Math.max(24, size.d + 10));
  return {
    ...part,
    id: nextId,
    label: `${part.label.replace(/\s*\(Y镜像\)$/, '')} (Y镜像)`,
    y: mirroredY,
    rx: normDeg(-rx),
    ry: normDeg(ry),
    rz: normDeg(180 - rz),
  };
}

export interface LinearArrayOptions {
  countX: number;
  countY: number;
  stepX: number;
  stepY: number;
}

/**
 * Generates `(countX * countY - 1)` parametric linear grid copies starting from `part` at `(0, 0)` index.
 */
export function createLinearArrayPlacements(
  part: ScadPlacement,
  options: LinearArrayOptions,
  makeId: (index: number) => string
): ScadPlacement[] {
  const nx = Math.max(1, Math.min(8, Math.round(options.countX || 1)));
  const ny = Math.max(1, Math.min(8, Math.round(options.countY || 1)));
  const sx = Number.isFinite(options.stepX) ? options.stepX : 30;
  const sy = Number.isFinite(options.stepY) ? options.stepY : 30;

  const copies: ScadPlacement[] = [];
  let seq = 0;
  for (let iy = 0; iy < ny; iy++) {
    for (let ix = 0; ix < nx; ix++) {
      if (ix === 0 && iy === 0) continue;
      seq++;
      copies.push({
        ...part,
        id: makeId(seq),
        x: roundCoord(part.x + ix * sx),
        y: roundCoord(part.y + iy * sy),
      });
    }
  }
  return copies;
}

export interface CircularArrayOptions {
  totalCount: number;
  radiusMm: number;
  rotateItems?: boolean;
}

/**
 * Generates `totalCount - 1` circular polar array copies evenly distributed over 360°.
 * - If `part` is already away from the world origin (`hypot(x, y) >= 2`), orbits around `(0, 0)` at `radiusMm`
 *   (or its current radial angle).
 * - If `part` sits at `(0, 0)`, places the circle center at `(-radiusMm, 0)` so `part` stays on the ring
 *   and all `totalCount - 1` copies form a clean ring of radius `radiusMm`.
 */
export function createCircularArrayPlacements(
  part: ScadPlacement,
  options: CircularArrayOptions,
  makeId: (index: number) => string
): ScadPlacement[] {
  const count = Math.max(2, Math.min(24, Math.round(options.totalCount || 4)));
  const r = Math.max(4, Math.abs(Number.isFinite(options.radiusMm) ? options.radiusMm : 36));
  const rotateItems = options.rotateItems !== false;

  const distFromOrigin = Math.hypot(part.x, part.y);
  const cx = distFromOrigin >= 2 ? 0 : roundCoord(part.x - r);
  const cy = distFromOrigin >= 2 ? 0 : part.y;
  const baseAngleRad = distFromOrigin >= 2 ? Math.atan2(part.y, part.x) : 0;
  const effectiveR = distFromOrigin >= 2 && options.radiusMm <= 0 ? distFromOrigin : r;
  const baseRz = part.rz ?? 0;

  const copies: ScadPlacement[] = [];
  for (let i = 1; i < count; i++) {
    const deltaDeg = (360 * i) / count;
    const theta = baseAngleRad + (deltaDeg * Math.PI) / 180;
    copies.push({
      ...part,
      id: makeId(i),
      x: roundCoord(cx + effectiveR * Math.cos(theta)),
      y: roundCoord(cy + effectiveR * Math.sin(theta)),
      rz: rotateItems ? normDeg(baseRz + deltaDeg) : baseRz,
    });
  }
  return copies;
}

/**
 * Neatly arranges solid parts onto a centered 3D-printer build plate grid while keeping any
 * boolean-hole parts (`hole: true`) anchored at their relative offsets to their nearest host solid!
 */
export function arrangePlacementsOnBuildPlate(
  placements: ScadPlacement[],
  spacingMm = 12
): ScadPlacement[] {
  if (placements.length <= 1) {
    return placements.map((p) => {
      if (p.hole) return p;
      const sz = placementSize(p.call);
      return { ...p, x: 0, y: 0, z: roundCoord(sz.h / 2) };
    });
  }

  const solids = placements.filter((p) => !p.hole);
  const holes = placements.filter((p) => p.hole);
  if (solids.length === 0) return placements;

  // Record each hole's nearest host solid BEFORE moving solids so CSG cutouts travel with their host!
  const holeHostDelta = new Map<string, { hostId: string; dx: number; dy: number; dz: number }>();
  for (const h of holes) {
    let bestHost = solids[0];
    let bestDist = Infinity;
    for (const s of solids) {
      const d = Math.hypot(h.x - s.x, h.y - s.y, h.z - s.z);
      if (d < bestDist) {
        bestDist = d;
        bestHost = s;
      }
    }
    holeHostDelta.set(h.id, {
      hostId: bestHost.id,
      dx: h.x - bestHost.x,
      dy: h.y - bestHost.y,
      dz: h.z - bestHost.z,
    });
  }

  const cols = Math.max(1, Math.ceil(Math.sqrt(solids.length)));
  const rows = Math.ceil(solids.length / cols);
  const sizes = solids.map((s) => placementSize(s.call));

  const colWidths = new Array<number>(cols).fill(20);
  const rowDepths = new Array<number>(rows).fill(20);
  solids.forEach((_, idx) => {
    const c = idx % cols;
    const r = Math.floor(idx / cols);
    colWidths[c] = Math.max(colWidths[c], sizes[idx].w);
    rowDepths[r] = Math.max(rowDepths[r], sizes[idx].d);
  });

  const gap = Math.max(4, spacingMm);
  const totalW = colWidths.reduce((a, b) => a + b, 0) + gap * Math.max(0, cols - 1);
  const totalD = rowDepths.reduce((a, b) => a + b, 0) + gap * Math.max(0, rows - 1);

  const colCenters: number[] = [];
  let cursorX = -totalW / 2;
  for (let c = 0; c < cols; c++) {
    colCenters.push(cursorX + colWidths[c] / 2);
    cursorX += colWidths[c] + gap;
  }

  const rowCenters: number[] = [];
  let cursorY = -totalD / 2;
  for (let r = 0; r < rows; r++) {
    rowCenters.push(cursorY + rowDepths[r] / 2);
    cursorY += rowDepths[r] + gap;
  }

  const movedSolidsById = new Map<string, ScadPlacement>();
  solids.forEach((s, idx) => {
    const c = idx % cols;
    const r = Math.floor(idx / cols);
    const sz = sizes[idx];
    const next: ScadPlacement = {
      ...s,
      x: roundCoord(colCenters[c]),
      y: roundCoord(rowCenters[r]),
      z: roundCoord(sz.h / 2),
    };
    movedSolidsById.set(s.id, next);
  });

  return placements.map((p) => {
    if (!p.hole) return movedSolidsById.get(p.id) ?? p;
    const rel = holeHostDelta.get(p.id);
    const host = rel ? movedSolidsById.get(rel.hostId) : undefined;
    if (!rel || !host) return p;
    return {
      ...p,
      x: roundCoord(host.x + rel.dx),
      y: roundCoord(host.y + rel.dy),
      z: roundCoord(host.z + rel.dz),
    };
  });
}

/**
 * Instantiates a multi-part `CadAssemblyTemplate` into ready-to-insert `ScadPlacement[]`.
 */
export function instantiateAssemblyTemplate(
  template: CadAssemblyTemplate,
  makeId: (index: number) => string,
  offset: { x?: number; y?: number } = {}
): ScadPlacement[] {
  const ox = offset.x ?? 0;
  const oy = offset.y ?? 0;
  const out: ScadPlacement[] = [];

  template.items.forEach((item, idx) => {
    const preset = PRESET_SCAD_PARTS.find((p) => p.file === item.file);
    if (!preset) return;
    const parsed = parseModule(preset.source);
    const defaultCall = parsed ? buildCall(parsed.name, parsed.params) : `${preset.file.replace(/\.scad$/, '')}();`;
    out.push({
      id: makeId(idx + 1),
      file: preset.file,
      label: preset.label,
      source: preset.source,
      call: item.callOverride || defaultCall,
      x: roundCoord(item.x + ox),
      y: roundCoord(item.y + oy),
      z: roundCoord(item.z),
      rx: item.rx ?? 0,
      ry: item.ry ?? 0,
      rz: item.rz ?? 0,
      color: item.color || SHAPE_COLORS[idx % SHAPE_COLORS.length],
      hole: Boolean(item.hole),
    });
  });

  return out;
}
