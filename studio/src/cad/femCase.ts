import { readExtensionsObject } from './jsonExtensions';
import type { FemBodyLoad, FemFace, FemLoad, FemLoadKind, FemSupport, FemSupportDof } from './femSolver';

export const MAX_FEM_LOADS = 16;
export const MAX_FEM_SUPPORTS = 8;
export const MIN_FEM_RESOLUTION = 4;
export const MAX_FEM_RESOLUTION = 28;

/** Inputs of a structural finite-element strength analysis. Result fields depend on the current mesh. */
export interface FemCase {
  /** Primary clamp face kept for backward compatibility with SCADZ v1 readers. */
  fixedFace: FemFace;
  /** Optional multi-support boundary constraints (face sub-regions, roller supports, or 3D picked points). */
  supports?: FemSupport[];
  /** Surface/point external loads (force, pressure, torque, or 3D point loads). */
  loads: FemLoad[];
  /** Optional global body loads (gravity/G-overload, centrifugal rotation, uniform thermal expansion). */
  bodyLoad?: FemBodyLoad;
  /** Elastic modulus E in MPa (= N/mm²). */
  youngModulus: number;
  /** Poisson's ratio nu (-1 < nu < 0.5). */
  poissonRatio: number;
  /** Material tensile / von Mises yield strength sigma_y in MPa for safety factor assessment. */
  yieldStrength?: number;
  /** Ultimate tensile strength sigma_u in MPa. */
  ultimateStrength?: number;
  /** Material density in g/cm³ (= 1e-6 kg/mm³) for self-weight, centrifugal force, and mass calculation. */
  density?: number;
  /** Linear thermal expansion coefficient alpha in 1/K (1/°C). */
  thermalExpansion?: number;
  /** Optional preset material identifier (e.g. `'aluminum'`, `'steel'`, `'polymer'`, `'titanium_tc4'`, `'custom'`). */
  materialPreset?: string;
  /** Required minimum safety factor target (default 1.5). */
  safetyFactorTarget?: number;
  /** Optional target single-part `placements[].id`; null/omitted analyzes the whole assembly solid. */
  targetPartId?: string | null;
  /** Voxel grid division count along the longest bounding axis (4 .. 28). */
  resolution: number;
  /** Preserved vendor / custom FEA solver extensions. */
  extensions?: Record<string, unknown>;
}

export function isFemFace(value: unknown): value is FemFace {
  return typeof value === 'string' && /^[xyz][+-]$/.test(value);
}

function finiteTuple(value: unknown, length: number): value is number[] {
  return Array.isArray(value) && value.length === length && value.every(Number.isFinite);
}

function readRegion(raw: unknown): [number, number, number, number] | null | undefined {
  if (raw === undefined) return undefined;
  if (!finiteTuple(raw, 4)) return null;
  const [u0, u1, v0, v1] = raw;
  if (!(0 <= u0 && u0 < u1 && u1 <= 1 && 0 <= v0 && v0 < v1 && v1 <= 1)) return null;
  return [u0, u1, v0, v1];
}

function regionsDisjoint(
  a?: [number, number, number, number],
  b?: [number, number, number, number]
): boolean {
  const [au0, au1, av0, av1] = a ?? [0, 1, 0, 1];
  const [bu0, bu1, bv0, bv1] = b ?? [0, 1, 0, 1];
  return au1 <= bu0 || bu1 <= au0 || av1 <= bv0 || bv1 <= av0;
}

function readSupport(raw: unknown): FemSupport | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const dof: FemSupportDof = r.dof === 'roller' ? 'roller' : 'fixed';
  const kind = r.kind === 'point' || (!r.face && Array.isArray(r.point)) ? 'point' : 'face';
  const region = readRegion(r.region);
  if (region === null) return null;

  const out: FemSupport = { kind, dof };
  if (typeof r.id === 'string' && r.id.trim()) out.id = r.id.trim();
  if (typeof r.label === 'string' && r.label.trim()) out.label = r.label.trim();
  if (typeof r.enabled === 'boolean') out.enabled = r.enabled;
  if (
    Array.isArray(r.lockAxes) &&
    r.lockAxes.length === 3 &&
    r.lockAxes.every((b) => typeof b === 'boolean') &&
    r.lockAxes.some(Boolean)
  ) {
    out.lockAxes = [r.lockAxes[0], r.lockAxes[1], r.lockAxes[2]];
  }
  if (r.projectToExposed === true) out.projectToExposed = true;

  if (kind === 'point') {
    if (!finiteTuple(r.point, 3)) return null;
    out.point = [r.point[0], r.point[1], r.point[2]];
    if (typeof r.radius === 'number' && Number.isFinite(r.radius) && r.radius > 0) {
      out.radius = Math.min(5000, Math.max(0.1, r.radius));
    }
    if (isFemFace(r.face)) out.face = r.face;
    return out;
  }

  if (!isFemFace(r.face)) return null;
  out.face = r.face;
  if (region) out.region = region;
  return out;
}

function readBodyLoad(raw: unknown): FemBodyLoad | null | undefined {
  if (raw === undefined) return undefined;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const out: FemBodyLoad = {};
  if (r.gravity !== undefined) {
    if (!finiteTuple(r.gravity, 3) || !Number.isFinite(Math.hypot(...r.gravity))) return null;
    if (r.gravity.some((v) => v !== 0)) {
      out.gravity = [r.gravity[0], r.gravity[1], r.gravity[2]];
    }
  }
  if (r.centrifugal !== undefined) {
    if (!r.centrifugal || typeof r.centrifugal !== 'object') return null;
    const c = r.centrifugal as Record<string, unknown>;
    if (
      !finiteTuple(c.axisOrigin, 3) ||
      !finiteTuple(c.axisDir, 3) ||
      Math.hypot(...c.axisDir) < 1e-9 ||
      typeof c.rpm !== 'number' ||
      !Number.isFinite(c.rpm)
    ) {
      return null;
    }
    if (c.rpm !== 0) {
      out.centrifugal = {
        axisOrigin: [c.axisOrigin[0], c.axisOrigin[1], c.axisOrigin[2]],
        axisDir: [c.axisDir[0], c.axisDir[1], c.axisDir[2]],
        rpm: c.rpm,
      };
    }
  }
  if (r.deltaTempC !== undefined) {
    if (typeof r.deltaTempC !== 'number' || !Number.isFinite(r.deltaTempC)) return null;
    if (r.deltaTempC !== 0) out.deltaTempC = r.deltaTempC;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

export function hasActiveBodyLoad(bodyLoad?: FemBodyLoad): boolean {
  if (!bodyLoad) return false;
  const hasG = Boolean(bodyLoad.gravity && bodyLoad.gravity.some((v) => v !== 0));
  const hasRot = Boolean(bodyLoad.centrifugal && bodyLoad.centrifugal.rpm !== 0);
  const hasTemp = Boolean(bodyLoad.deltaTempC && bodyLoad.deltaTempC !== 0);
  return hasG || hasRot || hasTemp;
}

/** Invalid optional settings in an imported project must not prevent opening its geometry. */
export function readFemCase(value: unknown): FemCase | undefined {
  if (!value || typeof value !== 'object') return;
  const raw = value as Record<string, unknown>;
  const { youngModulus, poissonRatio, resolution } = raw as Partial<FemCase>;

  if (
    typeof youngModulus !== 'number' ||
    !Number.isFinite(youngModulus) ||
    youngModulus <= 0 ||
    typeof poissonRatio !== 'number' ||
    !(poissonRatio > -1 && poissonRatio < 0.5) ||
    typeof resolution !== 'number' ||
    !Number.isInteger(resolution) ||
    resolution < MIN_FEM_RESOLUTION ||
    resolution > MAX_FEM_RESOLUTION
  ) {
    return;
  }

  let supports: FemSupport[] | undefined;
  if (raw.supports !== undefined) {
    if (!Array.isArray(raw.supports) || raw.supports.length === 0 || raw.supports.length > MAX_FEM_SUPPORTS) {
      return;
    }
    const parsedSupports: FemSupport[] = [];
    for (const s of raw.supports) {
      const parsed = readSupport(s);
      if (!parsed) return;
      parsedSupports.push(parsed);
    }
    if (!parsedSupports.some((s) => s.enabled !== false)) return;
    supports = parsedSupports;
  }

  const fallbackFace = supports?.find((s) => s.face)?.face;
  const fixedFace = isFemFace(raw.fixedFace) ? raw.fixedFace : fallbackFace;
  if (!fixedFace) return;

  const bodyLoad = readBodyLoad(raw.bodyLoad);
  if (bodyLoad === null) return;
  const activeBody = hasActiveBodyLoad(bodyLoad);

  const rawLoads = raw.loads;
  if (!Array.isArray(rawLoads) || rawLoads.length > MAX_FEM_LOADS || (!rawLoads.length && !activeBody)) {
    return;
  }

  const singleFullFixedFace =
    !supports ||
    (supports.length === 1 &&
      supports[0].kind !== 'point' &&
      supports[0].face === fixedFace &&
      !supports[0].region &&
      (supports[0].dof ?? 'fixed') === 'fixed');

  const restored: FemLoad[] = [];
  for (const item of rawLoads) {
    if (!item || typeof item !== 'object') return;
    const entry = item as Record<string, unknown>;
    const kind: FemLoadKind =
      entry.kind === 'pressure' || entry.kind === 'torque' || entry.kind === 'point' || entry.kind === 'force'
        ? entry.kind
        : Array.isArray(entry.point)
          ? 'point'
          : 'force';

    const face: FemFace = isFemFace(entry.face) ? entry.face : kind === 'point' ? 'z+' : ('' as FemFace);
    if (!isFemFace(face)) return;

    const region = readRegion(entry.region);
    if (region === null) return;

    if (kind !== 'point' && singleFullFixedFace && face === fixedFace && regionsDisjoint(region, undefined) === false) {
      // Whole-face fixed clamp leaves zero free DOFs on that exact face unless projected into interior steps.
      if (entry.projectToExposed !== true) return;
    }

    let forceTuple: [number, number, number] = [0, 0, 0];
    if (entry.force !== undefined) {
      if (!finiteTuple(entry.force, 3) || !Number.isFinite(Math.hypot(...entry.force))) return;
      forceTuple = [entry.force[0], entry.force[1], entry.force[2]];
    }

    const load: FemLoad = { face, force: forceTuple };
    if (entry.kind !== undefined || kind !== 'force') load.kind = kind;
    if (typeof entry.id === 'string' && entry.id.trim()) load.id = entry.id.trim();
    if (typeof entry.label === 'string' && entry.label.trim()) load.label = entry.label.trim();
    if (typeof entry.enabled === 'boolean') load.enabled = entry.enabled;
    if (region) load.region = region;
    if (entry.projectToExposed === true) load.projectToExposed = true;

    if (kind === 'force') {
      if (!forceTuple.some((n) => n !== 0)) return;
    } else if (kind === 'point') {
      if (!finiteTuple(entry.point, 3) || !forceTuple.some((n) => n !== 0)) return;
      load.point = [entry.point[0], entry.point[1], entry.point[2]];
      if (typeof entry.radius === 'number' && Number.isFinite(entry.radius) && entry.radius > 0) {
        load.radius = Math.min(5000, Math.max(0.1, entry.radius));
      }
    } else if (kind === 'pressure') {
      if (typeof entry.pressure !== 'number' || !Number.isFinite(entry.pressure) || entry.pressure === 0) {
        return;
      }
      load.pressure = entry.pressure;
    } else if (kind === 'torque') {
      if (
        !finiteTuple(entry.torqueNm, 3) ||
        !Number.isFinite(Math.hypot(...entry.torqueNm)) ||
        !entry.torqueNm.some((n) => n !== 0)
      ) {
        return;
      }
      load.torqueNm = [entry.torqueNm[0], entry.torqueNm[1], entry.torqueNm[2]];
    }

    restored.push(load);
  }

  if (!restored.some((l) => l.enabled !== false) && !activeBody) return;

  const out: FemCase = {
    fixedFace,
    ...(supports ? { supports } : {}),
    loads: restored,
    ...(bodyLoad ? { bodyLoad } : {}),
    youngModulus,
    poissonRatio,
    resolution,
  };

  if (typeof raw.yieldStrength === 'number' && Number.isFinite(raw.yieldStrength) && raw.yieldStrength > 0) {
    out.yieldStrength = raw.yieldStrength;
  }
  if (
    typeof raw.ultimateStrength === 'number' &&
    Number.isFinite(raw.ultimateStrength) &&
    raw.ultimateStrength > 0
  ) {
    out.ultimateStrength = raw.ultimateStrength;
  }
  if (typeof raw.density === 'number' && Number.isFinite(raw.density) && raw.density > 0 && raw.density <= 30) {
    out.density = raw.density;
  }
  if (
    typeof raw.thermalExpansion === 'number' &&
    Number.isFinite(raw.thermalExpansion) &&
    Math.abs(raw.thermalExpansion) <= 0.01
  ) {
    out.thermalExpansion = raw.thermalExpansion;
  }
  if (typeof raw.materialPreset === 'string' && raw.materialPreset.trim()) {
    out.materialPreset = raw.materialPreset.trim();
  }
  if (
    typeof raw.safetyFactorTarget === 'number' &&
    Number.isFinite(raw.safetyFactorTarget) &&
    raw.safetyFactorTarget >= 0.5 &&
    raw.safetyFactorTarget <= 50
  ) {
    out.safetyFactorTarget = raw.safetyFactorTarget;
  }
  if (raw.targetPartId === null) {
    out.targetPartId = null;
  } else if (typeof raw.targetPartId === 'string' && raw.targetPartId.trim()) {
    out.targetPartId = raw.targetPartId.trim();
  }
  const extensions = readExtensionsObject(raw.extensions, 5);
  if (extensions) out.extensions = extensions;

  return out;
}
