import { readFemCase, type FemCase } from './femCase';
import { readExtensionsObject, readRecordArray } from './jsonExtensions';
import { readSimCase, type SimCase } from './simCase';

export type CadMaterialCategory =
  | 'metal'
  | 'polymer'
  | 'composite'
  | 'elastomer'
  | 'ceramic'
  | 'wood'
  | 'custom';

export interface CadEngineeringMaterial {
  id: string;
  name: string;
  category?: CadMaterialCategory;
  /** Density in g/cm³ (= 1000 kg/m³ = 1e-6 kg/mm³). */
  densityGcm3?: number;
  /** Young's elastic modulus E in MPa (= N/mm²). */
  youngModulusMpa?: number;
  /** Poisson's ratio nu (-1 < nu < 0.5). */
  poissonRatio?: number;
  /** Tensile / von Mises yield strength sigma_y in MPa. */
  yieldStrengthMpa?: number;
  /** Ultimate tensile strength sigma_u in MPa. */
  ultimateStrengthMpa?: number;
  /** Coulomb contact friction coefficient (0 .. 5). */
  friction?: number;
  /** Contact restitution / bounce coefficient (0 .. 1). */
  restitution?: number;
  /** Isotropic thermal conductivity k in W/(m·K). */
  thermalConductivityWmK?: number;
  /** Specific heat capacity Cp in J/(kg·K). */
  specificHeatJkgK?: number;
  /** Linear thermal expansion coefficient alpha in 1/K (1/°C). */
  thermalExpansionPerK?: number;
  /** Structural modal damping ratio zeta (0 .. 1). */
  dampingRatio?: number;
  extensions?: Record<string, unknown>;
}

export const ENGINEERING_MATERIALS: Record<string, CadEngineeringMaterial> = {
  aluminum: {
    id: 'aluminum',
    name: '6061-T6 铝合金 (69 GPa)',
    category: 'metal',
    densityGcm3: 2.7,
    youngModulusMpa: 69000,
    poissonRatio: 0.33,
    yieldStrengthMpa: 276,
    ultimateStrengthMpa: 310,
    friction: 0.45,
    restitution: 0.15,
    thermalConductivityWmK: 167,
    specificHeatJkgK: 896,
    thermalExpansionPerK: 2.36e-5,
    dampingRatio: 0.004,
  },
  aluminum_7075: {
    id: 'aluminum_7075',
    name: '7075-T6 航空铝 (71.7 GPa)',
    category: 'metal',
    densityGcm3: 2.81,
    youngModulusMpa: 71700,
    poissonRatio: 0.33,
    yieldStrengthMpa: 503,
    ultimateStrengthMpa: 572,
    friction: 0.45,
    restitution: 0.18,
    thermalConductivityWmK: 130,
    specificHeatJkgK: 960,
    thermalExpansionPerK: 2.34e-5,
    dampingRatio: 0.004,
  },
  steel: {
    id: 'steel',
    name: 'Q235 结构钢 (200 GPa)',
    category: 'metal',
    densityGcm3: 7.85,
    youngModulusMpa: 200000,
    poissonRatio: 0.3,
    yieldStrengthMpa: 235,
    ultimateStrengthMpa: 400,
    friction: 0.5,
    restitution: 0.15,
    thermalConductivityWmK: 50,
    specificHeatJkgK: 480,
    thermalExpansionPerK: 1.2e-5,
    dampingRatio: 0.005,
  },
  steel_45: {
    id: 'steel_45',
    name: '45# 调质钢 (206 GPa)',
    category: 'metal',
    densityGcm3: 7.85,
    youngModulusMpa: 206000,
    poissonRatio: 0.29,
    yieldStrengthMpa: 355,
    ultimateStrengthMpa: 600,
    friction: 0.45,
    restitution: 0.18,
    thermalConductivityWmK: 48,
    specificHeatJkgK: 475,
    thermalExpansionPerK: 1.15e-5,
    dampingRatio: 0.004,
  },
  stainless_304: {
    id: 'stainless_304',
    name: '304 不锈钢 (193 GPa)',
    category: 'metal',
    densityGcm3: 7.93,
    youngModulusMpa: 193000,
    poissonRatio: 0.29,
    yieldStrengthMpa: 205,
    ultimateStrengthMpa: 515,
    friction: 0.45,
    restitution: 0.15,
    thermalConductivityWmK: 16.2,
    specificHeatJkgK: 500,
    thermalExpansionPerK: 1.72e-5,
    dampingRatio: 0.005,
  },
  titanium_tc4: {
    id: 'titanium_tc4',
    name: 'TC4 钛合金 (110 GPa)',
    category: 'metal',
    densityGcm3: 4.43,
    youngModulusMpa: 110000,
    poissonRatio: 0.34,
    yieldStrengthMpa: 880,
    ultimateStrengthMpa: 950,
    friction: 0.42,
    restitution: 0.2,
    thermalConductivityWmK: 6.7,
    specificHeatJkgK: 526,
    thermalExpansionPerK: 0.86e-5,
    dampingRatio: 0.003,
  },
  brass: {
    id: 'brass',
    name: 'H62 黄铜 (105 GPa)',
    category: 'metal',
    densityGcm3: 8.43,
    youngModulusMpa: 105000,
    poissonRatio: 0.34,
    yieldStrengthMpa: 200,
    ultimateStrengthMpa: 370,
    friction: 0.35,
    restitution: 0.15,
    thermalConductivityWmK: 116,
    specificHeatJkgK: 380,
    thermalExpansionPerK: 1.85e-5,
    dampingRatio: 0.005,
  },
  polymer: {
    id: 'polymer',
    name: 'PLA 塑料 (3 GPa)',
    category: 'polymer',
    densityGcm3: 1.25,
    youngModulusMpa: 3000,
    poissonRatio: 0.35,
    yieldStrengthMpa: 45,
    ultimateStrengthMpa: 55,
    friction: 0.45,
    restitution: 0.08,
    thermalConductivityWmK: 0.13,
    specificHeatJkgK: 1800,
    thermalExpansionPerK: 6.8e-5,
    dampingRatio: 0.025,
  },
  abs: {
    id: 'abs',
    name: 'ABS 工程塑料 (2.2 GPa)',
    category: 'polymer',
    densityGcm3: 1.05,
    youngModulusMpa: 2200,
    poissonRatio: 0.37,
    yieldStrengthMpa: 38,
    ultimateStrengthMpa: 44,
    friction: 0.42,
    restitution: 0.12,
    thermalConductivityWmK: 0.17,
    specificHeatJkgK: 1420,
    thermalExpansionPerK: 9.0e-5,
    dampingRatio: 0.03,
  },
  petg: {
    id: 'petg',
    name: 'PETG 韧性塑料 (2.1 GPa)',
    category: 'polymer',
    densityGcm3: 1.27,
    youngModulusMpa: 2100,
    poissonRatio: 0.36,
    yieldStrengthMpa: 48,
    ultimateStrengthMpa: 53,
    friction: 0.45,
    restitution: 0.1,
    thermalConductivityWmK: 0.19,
    specificHeatJkgK: 1300,
    thermalExpansionPerK: 6.0e-5,
    dampingRatio: 0.028,
  },
  nylon_pa6: {
    id: 'nylon_pa6',
    name: 'PA6 尼龙 (2.8 GPa)',
    category: 'polymer',
    densityGcm3: 1.14,
    youngModulusMpa: 2800,
    poissonRatio: 0.39,
    yieldStrengthMpa: 65,
    ultimateStrengthMpa: 78,
    friction: 0.22,
    restitution: 0.15,
    thermalConductivityWmK: 0.25,
    specificHeatJkgK: 1700,
    thermalExpansionPerK: 8.0e-5,
    dampingRatio: 0.035,
  },
  pom: {
    id: 'pom',
    name: 'POM 赛钢/耐磨塑料 (3.1 GPa)',
    category: 'polymer',
    densityGcm3: 1.41,
    youngModulusMpa: 3100,
    poissonRatio: 0.35,
    yieldStrengthMpa: 62,
    ultimateStrengthMpa: 68,
    friction: 0.12,
    restitution: 0.2,
    thermalConductivityWmK: 0.31,
    specificHeatJkgK: 1460,
    thermalExpansionPerK: 11.0e-5,
    dampingRatio: 0.022,
  },
  carbon_nylon: {
    id: 'carbon_nylon',
    name: '碳纤尼龙 PA-CF (7.5 GPa)',
    category: 'composite',
    densityGcm3: 1.28,
    youngModulusMpa: 7500,
    poissonRatio: 0.33,
    yieldStrengthMpa: 95,
    ultimateStrengthMpa: 125,
    friction: 0.35,
    restitution: 0.12,
    thermalConductivityWmK: 0.65,
    specificHeatJkgK: 1450,
    thermalExpansionPerK: 3.2e-5,
    dampingRatio: 0.018,
  },
  rubber_tpu: {
    id: 'rubber_tpu',
    name: 'TPU / 橡胶弹性体 (25 MPa)',
    category: 'elastomer',
    densityGcm3: 1.2,
    youngModulusMpa: 25,
    poissonRatio: 0.47,
    yieldStrengthMpa: 12,
    ultimateStrengthMpa: 28,
    friction: 1.15,
    restitution: 0.58,
    thermalConductivityWmK: 0.19,
    specificHeatJkgK: 1700,
    thermalExpansionPerK: 15.0e-5,
    dampingRatio: 0.08,
  },
};

export type CadStandardSimulationDomain =
  | 'rigid_body'
  | 'multibody'
  | 'fem_static'
  | 'fem_modal'
  | 'fem_buckling'
  | 'fem_fatigue'
  | 'thermal_steady'
  | 'thermal_transient'
  | 'fluid_cfd'
  | 'electromagnetic'
  | 'tolerance_kinematics';

/** Allows standard domains plus custom or vendor-namespaced domains (e.g. `vendor:acme/acoustic`, `x-optic`). */
export type CadSimulationDomain = CadStandardSimulationDomain | (string & {});

export interface CadSimulationUnits {
  length?: string;
  mass?: string;
  time?: string;
  force?: string;
  stress?: string;
  temperature?: string;
  angle?: string;
}

export interface CadSimulationStudy {
  id: string;
  name: string;
  domain: CadSimulationDomain;
  engine?: string;
  enabled?: boolean;
  description?: string;
  /** Target `placements[].id` list; omit or empty for whole assembly. */
  targetIds?: string[];
  coordinateSystem?: 'cad_z_up' | 'workplane_y_up';
  /** Typed mechanical rigid-body / multibody motion configuration. */
  simCase?: SimCase;
  /** Typed linear-elastic static structural FEA configuration. */
  femCase?: FemCase;
  /** Generic extensible boundary condition records for thermal, fluid, modal, or custom solvers. */
  boundaryConditions?: Array<Record<string, unknown>>;
  /** Generic extensible load/excitation records for arbitrary simulation domains. */
  loads?: Array<Record<string, unknown>>;
  /** Domain-specific parameters (e.g. `modeCount`, `ambientTempC`, `inletVelocityMs`). */
  parameters?: Record<string, unknown>;
  /** Solver settings (e.g. `meshSizeMm`, `maxIterations`, `tolerance`, `integrator`). */
  solver?: Record<string, unknown>;
  /** Requested output probes or non-authoritative summary indicators. */
  outputs?: Record<string, unknown>;
  /** Optional relative paths under `sim/` inside `.scadz` archive (e.g. `sim/thermal_01.json`). */
  artifactPaths?: string[];
  extensions?: Record<string, unknown>;
}

export interface CadSimulationCoupling {
  id: string;
  fromStudyId: string;
  toStudyId: string;
  kind: 'force_transfer' | 'thermal_stress' | 'fluid_structure' | 'pose_transfer' | (string & {});
  enabled?: boolean;
  mapping?: Record<string, unknown>;
  extensions?: Record<string, unknown>;
}

export interface CadSimulationSuite {
  schemaVersion: number;
  units?: CadSimulationUnits;
  activeStudyId?: string;
  studies: CadSimulationStudy[];
  couplings?: CadSimulationCoupling[];
  probes?: Array<Record<string, unknown>>;
  extensions?: Record<string, unknown>;
}

export interface ScadzSimArchiveFile {
  /** Normalized relative path inside `sim/`, e.g. `sim/modal_study.json`. */
  path: string;
  data: Uint8Array;
}

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function isFiniteNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

export { readExtensionsObject };

function isSafeRelativeSimPath(p: string): boolean {
  const clean = p.replace(/\\/g, '/').trim();
  if (!clean.startsWith('sim/') || clean.length > 180) return false;
  if (clean.includes('..') || clean.includes('//') || /[:*?"<>|\x00-\x1f]/.test(clean)) return false;
  return clean.length > 4 && !clean.endsWith('/');
}

export function readEngineeringMaterial(
  raw: unknown,
  fallbackId?: string
): CadEngineeringMaterial | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const r = raw as Record<string, unknown>;
  const id = typeof r.id === 'string' && r.id.trim() ? r.id.trim() : fallbackId?.trim();
  const name = typeof r.name === 'string' && r.name.trim() ? r.name.trim() : id;
  if (!id || !name) return undefined;
  const categories = new Set([
    'metal',
    'polymer',
    'composite',
    'elastomer',
    'ceramic',
    'wood',
    'custom',
  ]);
  const mat: CadEngineeringMaterial = { id, name };
  if (typeof r.category === 'string' && categories.has(r.category)) {
    mat.category = r.category as CadMaterialCategory;
  }
  if (isFiniteNum(r.densityGcm3) && r.densityGcm3 > 0 && r.densityGcm3 <= 30) {
    mat.densityGcm3 = r.densityGcm3;
  }
  if (isFiniteNum(r.youngModulusMpa) && r.youngModulusMpa > 0) {
    mat.youngModulusMpa = r.youngModulusMpa;
  }
  if (isFiniteNum(r.poissonRatio) && r.poissonRatio > -1 && r.poissonRatio < 0.5) {
    mat.poissonRatio = r.poissonRatio;
  }
  if (isFiniteNum(r.yieldStrengthMpa) && r.yieldStrengthMpa > 0) {
    mat.yieldStrengthMpa = r.yieldStrengthMpa;
  }
  if (isFiniteNum(r.ultimateStrengthMpa) && r.ultimateStrengthMpa > 0) {
    mat.ultimateStrengthMpa = r.ultimateStrengthMpa;
  }
  if (isFiniteNum(r.friction) && r.friction >= 0 && r.friction <= 5) {
    mat.friction = r.friction;
  }
  if (isFiniteNum(r.restitution) && r.restitution >= 0 && r.restitution <= 1) {
    mat.restitution = r.restitution;
  }
  if (isFiniteNum(r.thermalConductivityWmK) && r.thermalConductivityWmK > 0) {
    mat.thermalConductivityWmK = r.thermalConductivityWmK;
  }
  if (isFiniteNum(r.specificHeatJkgK) && r.specificHeatJkgK > 0) {
    mat.specificHeatJkgK = r.specificHeatJkgK;
  }
  if (isFiniteNum(r.thermalExpansionPerK) && Math.abs(r.thermalExpansionPerK) <= 0.01) {
    mat.thermalExpansionPerK = r.thermalExpansionPerK;
  }
  if (isFiniteNum(r.dampingRatio) && r.dampingRatio >= 0 && r.dampingRatio <= 1) {
    mat.dampingRatio = r.dampingRatio;
  }
  const ext = readExtensionsObject(r.extensions, 4);
  if (ext) mat.extensions = ext;
  return mat;
}

export function readMaterialsCatalog(
  raw: unknown
): Record<string, CadEngineeringMaterial> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const out: Record<string, CadEngineeringMaterial> = {};
  let count = 0;
  for (const [key, val] of Object.entries(raw as Record<string, unknown>)) {
    const cleanKey = key.trim();
    if (!cleanKey || cleanKey.length > 80 || FORBIDDEN_KEYS.has(cleanKey)) continue;
    const mat = readEngineeringMaterial(val, cleanKey);
    if (mat) {
      out[cleanKey] = { ...mat, id: cleanKey };
      if (++count >= 128) break;
    }
  }
  return count > 0 ? out : undefined;
}

export function readSimulationSuite(raw: unknown): CadSimulationSuite | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const r = raw as Record<string, unknown>;
  const schemaVersion =
    isFiniteNum(r.schemaVersion) && Number.isInteger(r.schemaVersion) && r.schemaVersion >= 1
      ? r.schemaVersion
      : 1;

  const studies: CadSimulationStudy[] = [];
  const seenIds = new Set<string>();
  if (Array.isArray(r.studies)) {
    for (const item of r.studies.slice(0, 64)) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
      const s = item as Record<string, unknown>;
      const id = typeof s.id === 'string' ? s.id.trim() : '';
      const name = typeof s.name === 'string' && s.name.trim() ? s.name.trim() : id;
      const domain = typeof s.domain === 'string' ? s.domain.trim() : '';
      if (!id || seenIds.has(id) || !/^[a-z0-9_.:/-]{1,80}$/i.test(domain)) continue;
      seenIds.add(id);

      const study: CadSimulationStudy = { id, name, domain };
      if (typeof s.engine === 'string' && s.engine.trim()) study.engine = s.engine.trim();
      if (typeof s.enabled === 'boolean') study.enabled = s.enabled;
      if (typeof s.description === 'string' && s.description.trim()) {
        study.description = s.description.trim().slice(0, 2000);
      }
      if (Array.isArray(s.targetIds)) {
        const targets = [
          ...new Set(
            s.targetIds
              .filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
              .map((t) => t.trim())
          ),
        ].slice(0, 256);
        if (targets.length) study.targetIds = targets;
      }
      if (s.coordinateSystem === 'cad_z_up' || s.coordinateSystem === 'workplane_y_up') {
        study.coordinateSystem = s.coordinateSystem;
      }
      const parsedSim = readSimCase(s.simCase);
      if (parsedSim) study.simCase = parsedSim;
      const parsedFem = readFemCase(s.femCase);
      if (parsedFem) study.femCase = parsedFem;

      const bcs = readRecordArray(s.boundaryConditions, 64);
      if (bcs) study.boundaryConditions = bcs;
      const loads = readRecordArray(s.loads, 64);
      if (loads) study.loads = loads;
      const params = readExtensionsObject(s.parameters, 5);
      if (params) study.parameters = params;
      const solver = readExtensionsObject(s.solver, 4);
      if (solver) study.solver = solver;
      const outputs = readExtensionsObject(s.outputs, 5);
      if (outputs) study.outputs = outputs;
      if (Array.isArray(s.artifactPaths)) {
        const paths = s.artifactPaths
          .filter((p): p is string => typeof p === 'string' && isSafeRelativeSimPath(p))
          .map((p) => p.replace(/\\/g, '/').trim())
          .slice(0, 32);
        if (paths.length) study.artifactPaths = [...new Set(paths)];
      }
      const ext = readExtensionsObject(s.extensions, 5);
      if (ext) study.extensions = ext;
      studies.push(study);
    }
  }

  const couplings: CadSimulationCoupling[] = [];
  if (Array.isArray(r.couplings)) {
    const seenCouplings = new Set<string>();
    for (const item of r.couplings.slice(0, 64)) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
      const c = item as Record<string, unknown>;
      const id = typeof c.id === 'string' ? c.id.trim() : '';
      const fromStudyId = typeof c.fromStudyId === 'string' ? c.fromStudyId.trim() : '';
      const toStudyId = typeof c.toStudyId === 'string' ? c.toStudyId.trim() : '';
      const kind = typeof c.kind === 'string' ? c.kind.trim() : '';
      if (
        !id ||
        seenCouplings.has(id) ||
        !fromStudyId ||
        !toStudyId ||
        fromStudyId === toStudyId ||
        !kind
      ) {
        continue;
      }
      seenCouplings.add(id);
      const coupling: CadSimulationCoupling = { id, fromStudyId, toStudyId, kind };
      if (typeof c.enabled === 'boolean') coupling.enabled = c.enabled;
      const mapping = readExtensionsObject(c.mapping, 4);
      if (mapping) coupling.mapping = mapping;
      const ext = readExtensionsObject(c.extensions, 4);
      if (ext) coupling.extensions = ext;
      couplings.push(coupling);
    }
  }

  let units: CadSimulationUnits | undefined;
  if (r.units && typeof r.units === 'object' && !Array.isArray(r.units)) {
    const u = r.units as Record<string, unknown>;
    const next: CadSimulationUnits = {};
    for (const key of [
      'length',
      'mass',
      'time',
      'force',
      'stress',
      'temperature',
      'angle',
    ] as const) {
      if (typeof u[key] === 'string' && (u[key] as string).trim().length <= 24) {
        next[key] = (u[key] as string).trim();
      }
    }
    if (Object.keys(next).length > 0) units = next;
  }

  const probes = readRecordArray(r.probes, 64);
  const extensions = readExtensionsObject(r.extensions, 5);
  const activeStudyId =
    typeof r.activeStudyId === 'string' && r.activeStudyId.trim()
      ? r.activeStudyId.trim()
      : undefined;

  if (!studies.length && !couplings.length && !probes && !extensions && !units) {
    return undefined;
  }

  return {
    schemaVersion,
    ...(units ? { units } : {}),
    ...(activeStudyId ? { activeStudyId } : {}),
    studies,
    ...(couplings.length ? { couplings } : {}),
    ...(probes ? { probes } : {}),
    ...(extensions ? { extensions } : {}),
  };
}
