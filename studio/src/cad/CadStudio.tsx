import { deviceProfile, estimateScadComplexity, viewportProfile } from './performanceProfile';
import { APP_VERSION } from './appVersion';
import {
  BASIC_GEOMETRY_PARTS,
  CAD_LIBRARY_CATEGORIES,
  CAD_LIBRARY_PACKS,
  POLYFORK_LIBRARY_CLASSES,
  SAND3D_LIBRARY_GROUPS,
  cadPartCategory as presetCategory,
  cadPartPack,
  filterCadLibrary,
  groupCadLibrary,
  type CadLibraryCategory,
  type CadLibraryPackFilter,
} from './cadCatalog';
const LazyPolyforkBrowserModal = lazy(() =>
  import('./PolyforkBrowserModal').then((m) => ({ default: m.PolyforkBrowserModal }))
);
import { persistPolyforkPart, restorePolyforkPart } from './polyforkPartMetadata';
import { CadPartThumb } from '../components/CadPartThumb';
import React, { Suspense, lazy, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { createViewportFrames } from './viewportFrames';
import { migrateRobot, robotBuildStage, robotDesign, robotLesson, stages as robotStages } from './robotKit';
import { SimJointTool, pickSimConnectorFeature, type SimJointDraft } from './SimJointTool';
import { useCadPhysicsSimulation } from './useCadPhysicsSimulation';
import {
  createExternalStore,
  useExternalStore,
  type ExternalStore,
  type Hovered3dOverlay,
  type SimLiveTelemetrySnapshot,
} from './viewportLiveStores';

const LazyCadFemPanel = lazy(() =>
  import('./CadFemPanel').then((m) => ({ default: m.CadFemPanel }))
);
import type { FemPickRequest, FemPickedSurfaceSample } from './CadFemPanel';
import type { FemViewportOverlayParams } from './femViewportOverlay';
import type { SimForcePickRequest } from './SimForceSpringSettings';
import type { CadSimulationStudy, ScadzSimArchiveFile } from './simulationSuite';
const LazySimControlPanel = lazy(() =>
  import('./SimControlPanel').then((m) => ({ default: m.SimControlPanel }))
);
const LazySimTimelineDrawer = lazy(() =>
  import('./SimTimelineDrawer').then((m) => ({ default: m.SimTimelineDrawer }))
);
import { createDefaultSimCase, readSimCase } from './simCase';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
import {
  ArrowDownToLine,
  ArrowLeft,
  BookOpen,
  BookmarkPlus,
  Box,
  Boxes,
  Camera,
  CircleDashed,
  Code2,
  Cog,
  Columns2,
  Compass,
  Copy,
  Cpu,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FileCode2,
  FilePlus2,
  Film,
  FolderOpen,
  Grid3x3,
  HelpCircle,
  History,
  Layers,
  LayoutGrid,
  Link2,
  Loader2,
  Moon,
  MousePointerClick,
  Move,
  Package,
  PanelBottom,
  Pause,
  Play,
  Radar,
  RefreshCw,
  FlipHorizontal2,
  Redo2,
  RotateCcw,
  Ruler,
  Save,
  Scissors,
  SlidersHorizontal,
  Terminal,
  Undo2,
  Search,
  Shapes,
  Sparkles,
  Square,
  Sun,
  Trash2,
  Upload,
  Zap,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { IconAi, IconBoolean, IconCube, IconExamples, IconExport, IconOpen, IconSave, IconScript, IconSolid } from './toolbarIcons';
import { catalogLibraryParts, findLibraryModule, libraryParameters } from './importedScadModules';
import { loadScadLibraryFiles, readScadLibraryZip } from './scadPackages';
import { buildWokwiZipArchive } from '../engine/wokwiInterop';
import { errorMessage } from '../engine/userMessages';
import { writeStoredJson, markDamagedStorage } from '../engine/browserStorage';
import {
  loadStoredCadDesign,
  normalizeStoredCadDesign,
  saveBlobToLocalFile as saveBrowserFile,
  saveStoredCadDesign,
} from '../engine/localProjects';
import {
  type CadProjectDesign,
  type ScadPlacement,
  createEmptyCadDesign,
  SHAPE_COLORS,
  designToScad,
  normalizeCadDesign,
  pairIntersectionToScad,
} from './model';
import {
  cancelAllActiveCadRenders,
  cancelPendingCadPreviews,
  clearRenderCache,
  getCachedPartStl,
  renderPartPreviewStl,
  renderScadToStl,
  setPreferNativeOpenScad,
  type ScadFile,
} from './openscadEngine';
import {
  OPENSCAD_WEB_BUILD,
  PRESET_SCAD_PARTS,
  builtinPartFiles,
  userScadFiles,
  withBoslPreamble,
  type ScadPartFile,
  type Sand3dGroupId,
  type PolyforkClassId,
  buildCall,
  paramsFromCall,
  parseModule,
  placementSize,
} from './scadLibrary';
import { CAD_AXIS_COLORS, createSelectionGizmo } from './selectionGizmo';
import { selectMateFace, solveFaceMate, workplaneRotation, type CadPose, type MateFace } from './faceMate';
import { CAD_MEASUREMENTS, cadNumber, circleFromPoints, circleOutline, pickCadSurface, type SurfacePick } from './cadInspection';
import { findCadInference, type CadInference } from './cadInference';
import type { MeasurementDraft } from './CadMeasurementPanel';
import type { CadGuide, CadSection } from './CadViewportTools';
import type { CadSketchTool } from './CadSketchPanel';
const LazyCadMeasurementPanel = lazy(() =>
  import('./CadMeasurementPanel').then((m) => ({ default: m.CadMeasurementPanel }))
);
const LazyCadViewportTools = lazy(() =>
  import('./CadViewportTools').then((m) => ({ default: m.CadViewportTools }))
);
const LazyCadSketchPanel = lazy(() =>
  import('./CadSketchPanel').then((m) => ({ default: m.CadSketchPanel }))
);
import { makeSketchPlacement, readSketchPlacement, sketchDimension, sketchProfile, updateSketchPlacement, type SketchPoint } from './sketchModel';
import type { ScadTraining } from './openScadTraining';
import type { PartDraft } from './partDialog';
const LazyPartDialog = lazy(() =>
  import('./partDialog').then((m) => ({ default: m.PartDialog }))
);
const LazyCadAiGeneratorModal = lazy(() =>
  import('./CadAiGeneratorModal').then((m) => ({ default: m.CadAiGeneratorModal }))
);
import type { ScadAiMode } from './scadAiService';
import type { CadExampleTemplate } from './cadExamples';
const LazyTeachingLessonWindow = lazy(() =>
  import('./TeachingLessonWindow').then((m) => ({ default: m.TeachingLessonWindow }))
);
import { CAD_ASSEMBLY_TEMPLATES } from './scadModuleLibs';
import { analyzeStlTelemetry, cacheStlTelemetry } from './stlTelemetry';
import type { ColoredMeshInput } from './cadExporters';
import {
  buildScadzArchive,
  buildWholeImportedScadDesign,
  convertDesignToStandaloneScad,
  parseScadzArchive,
  projectMainSource,
} from './scadzProject';
const LazyScadConverterModal = lazy(() =>
  import('./ScadConverterModal').then((m) => ({ default: m.ScadConverterModal }))
);
import { registerEmergencyAutosave } from './crashGuard';
import {
  clearHostAutosave,
  createDesktopShortcut,
  exitDesktopApp,
  exportWithNativeEngine,
  getDesktopHostStatus,
  getNativeRenderProgress,
  listOfficialExamples,
  openHostFileDialog,
  openOfficialOpenScadGui,
  readHostAutosave,
  readHostFileByPath,
  registerScadzAssociation,
  reportFrontendCrashLog,
  saveHostFile,
  sendEmergencyAutosaveBeacon,
  subscribeHostExternalOpenFile,
  syncHostDirtyState,
  writeHostAutosave,
  type DesktopHostStatus,
  type OfficialExampleGroup,
} from './desktopHost';
import {
  syncHostLanguageStatus,
  useUiLanguage,
  type UiLanguagePref,
} from './i18n';
import {
  OPENSCAD_COLOR_SCHEMES,
  getOpenScadColorScheme,
  type OpenScadColorSchemeId,
} from './openScadThemes';
import {
  parseOpenScadCustomizer,
  updateOpenScadCustomizerValue,
  type CustomizerParam,
} from './openScadCustomizer';
const LazyAboutAiscadModal = lazy(() =>
  import('./AboutAiscadModal').then((m) => ({ default: m.AboutAiscadModal }))
);
const LazyOpenScadCheatSheetModal = lazy(() =>
  import('./OpenScadCheatSheetModal').then((m) => ({ default: m.OpenScadCheatSheetModal }))
);
import { OpenScadCustomizerPanel } from './OpenScadCustomizerPanel';
import { OpenScadConsolePanel } from './OpenScadConsolePanel';
import { ensurePolyforkFullSources } from './polyforkScadStubs';
import { parseStlOffMainThread } from './stlMeshClient';
import { parseStlToWorkplaneArrays, type ParsedWorkplaneStlArrays } from './stlMeshParser';
import type { ExampleKind, ExampleLesson } from '../curriculum/exampleCurriculum';

interface LoadedExamplesCatalog {
  allExamples: CadExampleTemplate[];
  robotExamples: CadExampleTemplate[];
  transmissionExamples: CadExampleTemplate[];
  getLesson: (kind: ExampleKind, id: string) => ExampleLesson | undefined;
  lessonLabel: (lesson: ExampleLesson) => string;
}

let cachedExamplesCatalog: LoadedExamplesCatalog | null = null;
let pendingExamplesCatalog: Promise<LoadedExamplesCatalog> | null = null;
function loadExamplesCatalog(): Promise<LoadedExamplesCatalog> {
  if (cachedExamplesCatalog) return Promise.resolve(cachedExamplesCatalog);
  if (!pendingExamplesCatalog) {
    pendingExamplesCatalog = Promise.all([
      import('./cadExamples'),
      import('./transmissionCadExamples'),
      import('../curriculum/exampleCurriculum'),
    ]).then(([exMod, trMod, curMod]) => {
      cachedExamplesCatalog = {
        allExamples: exMod.CAD_EXAMPLE_DESIGNS,
        robotExamples: exMod.ROBOT_CAD_EXAMPLES,
        transmissionExamples: trMod.TRANSMISSION_CAD_EXAMPLES,
        getLesson: curMod.getLesson,
        lessonLabel: curMod.lessonLabel,
      };
      return cachedExamplesCatalog;
    });
  }
  return pendingExamplesCatalog;
}

export interface CadStudioProps {
  design?: CadProjectDesign;
  openScript?: boolean;
  training?: ScadTraining;
  onChangeDesign?: (design: CadProjectDesign) => void;
  onOpenProjectFile?: (file: File) => void;
  onOpenGuide?: (id: string) => void;
}

interface FaceMateDraft {
  mode: 'plane' | 'axis';
  faces: Array<MateFace & { radius?: number; rim?: THREE.Vector3[] }>;
  axisPicks: SurfacePick[];
  opposed: boolean;
  centerFaces: boolean;
  gap: string;
  message?: string;
}

function pickAxisRim(draft: FaceMateDraft, hit: THREE.Intersection | undefined): FaceMateDraft {
  const pick = hit ? pickCadSurface(hit, true) : null;
  if (!pick?.id) return { ...draft, message: '请点击可编辑零件的圆边。' };
  const faces = draft.faces.length === 2 ? [] : draft.faces;
  if (faces[0]?.id === pick.id) return { ...draft, message: '目标圆边须来自另一个零件。' };
  const [first] = draft.axisPicks;
  if (first && first.id !== pick.id) return { ...draft, message: '同一圆边的三个点须来自同一零件。' };
  if (draft.axisPicks.some(({ point }) => point.distanceToSquared(pick.point) < 1e-8))
    return { ...draft, message: '请选择圆边上的不同顶点。' };
  const picks = [...draft.axisPicks, pick];
  if (picks.length < 3) return { ...draft, faces, axisPicks: picks, message: undefined };
  const circle = circleFromPoints(picks[0].point, picks[1].point, picks[2].point);
  if (!circle) return { ...draft, message: '三个点无法定圆。换一个分散的圆边顶点。' };
  const { center, normal, radius } = circle;
  const { origin, orientation } = picks[0];
  return { ...draft, axisPicks: [], message: undefined, faces: [
    ...faces, { id: pick.id, center, normal, radius, origin, orientation, triangles: [], rim: circleOutline(circle, picks[0].point) },
  ] };
}

const AXIS_SWATCHES = CAD_AXIS_COLORS.map(color => '#' + color.toString(16));

interface SavedDesign extends CadProjectDesign {
  id: string;
  savedAt: string;
}

const LIBRARY_KEY = 'tinker-cad-library-v1';
const DRAG_PRESET_MIME = 'application/x-openscad-preset';

function loadLibrary(): SavedDesign[] {
  try {
    const raw = localStorage.getItem(LIBRARY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as SavedDesign[];
    if(!Array.isArray(parsed)) {markDamagedStorage(LIBRARY_KEY);return [];}
    return parsed.filter(item=>item && typeof item.id==='string' && typeof item.title==='string' && typeof item.savedAt==='string')
      .map(item=>({...normalizeStoredCadDesign(item,item.title),id:item.id,savedAt:item.savedAt}));
  } catch {
    markDamagedStorage(LIBRARY_KEY);
    return [];
  }
}

type PresetCategory = CadLibraryCategory;

function snap(value: number): number {
  return Math.round(value);
}

function Field({
  label,
  value,
  step = 1,
  axis,
  onChange,
}: {
  label: string;
  value: number;
  step?: number;
  axis?: 0 | 1 | 2;
  onChange: (value: number) => void;
}) {
  return (
    <label className="block">
      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#5a626a]">
        {axis !== undefined && <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: AXIS_SWATCHES[axis] }} />}
        {label}
      </span>
      <input
        type="number"
        value={Number.isFinite(value) ? value : 0}
        step={step}
        onChange={(e) => onChange(Number(e.target.value))}
        className="mt-0.5 w-full rounded border border-[#c5c3b6] bg-white px-2 py-1 text-xs font-mono text-[#1f2428] focus:border-[#c98a00] focus:outline-none transition"
      />
    </label>
  );
}

/**
 * Parses an OpenSCAD STL buffer (Z-up right-handed) into CadStudio's Three.js
 * workplane coordinates `(x, z, y)` while restoring counter-clockwise outward
 * triangle winding so surface normals and lighting point outward.
 */
const preParsedStlCache = new WeakMap<ArrayBuffer, ParsedWorkplaneStlArrays>();
const sharedPartGeometryCache = new WeakMap<ArrayBuffer, THREE.BufferGeometry>();
const sharedGeometryFinalizer =
  typeof FinalizationRegistry !== 'undefined'
    ? new FinalizationRegistry<THREE.BufferGeometry>((geom) => {
        try {
          const cachedEdges = geom.userData?.__sharedEdges25 as THREE.BufferGeometry | undefined;
          cachedEdges?.dispose();
          geom.dispose();
        } catch {
          // ignore
        }
      })
    : null;

function canBuildSafeEdges(geometry: THREE.BufferGeometry): boolean {
  const pos = geometry.getAttribute('position');
  if (!pos) return false;
  const triangles = Math.floor(pos.count / 3);
  return triangles > 0 && triangles <= deviceProfile.maxEdgeTriangles;
}

function parseStlGeometryToWorkplane(stl: ArrayBuffer): THREE.BufferGeometry {
  const parsed =
    preParsedStlCache.get(stl) ??
    parseStlToWorkplaneArrays(stl, deviceProfile.maxDisplayTriangles);
  if (parsed.telemetry !== undefined) {
    cacheStlTelemetry(stl, parsed.telemetry);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(parsed.positions, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(parsed.normals, 3));
  if (parsed.workplaneBounds && parsed.workplaneBounds.length >= 6) {
    const b = parsed.workplaneBounds;
    const box = new THREE.Box3(
      new THREE.Vector3(b[0], b[1], b[2]),
      new THREE.Vector3(b[3], b[4], b[5])
    );
    geometry.boundingBox = box;
    geometry.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
  }
  geometry.userData.totalTriangles = parsed.totalTriangles;
  geometry.userData.displayedTriangles = parsed.displayedTriangles;
  geometry.userData.decimated = parsed.decimated;
  return geometry;
}

function getSharedPartGeometry(stl: ArrayBuffer): THREE.BufferGeometry {
  let geom = sharedPartGeometryCache.get(stl);
  if (!geom) {
    geom = parseStlGeometryToWorkplane(stl);
    geom.userData.__sharedPool = true;
    sharedPartGeometryCache.set(stl, geom);
    sharedGeometryFinalizer?.register(stl, geom);
  }
  return geom;
}

function getSharedPartEdgesGeometry(geometry: THREE.BufferGeometry): THREE.EdgesGeometry {
  let edgesGeom = geometry.userData.__sharedEdges25 as THREE.EdgesGeometry | undefined;
  if (!edgesGeom) {
    edgesGeom = new THREE.EdgesGeometry(geometry, 25);
    edgesGeom.userData.__sharedPool = true;
    geometry.userData.__sharedEdges25 = edgesGeom;
  }
  return edgesGeom;
}

/**
 * Wraps any external `.scad` file into a standalone OpenSCAD module component so it can
 * be imported into the 3D assembly workspace as an independent movable/selectable part
 * without opening a raw script editor.
 */
function wrapScadAsComponent(
  rawSource: string,
  fileName: string
): { file: string; label: string; source: string; call: string } {
  const stem = fileName.replace(/\.scad$/i, '').trim() || 'imported_part';
  const cleanText = rawSource.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').trim();
  const safeId =
    stem
      .replace(/[^a-zA-Z0-9_]+/g, '_')
      .replace(/^_+/, '')
      .replace(/_+$/, '') || 'part';
  const uniqueSuffix = Date.now().toString(36).slice(-4);

  // Check if file is already a pure module definition with no top-level geometry calls
  const parsed = parseModule(cleanText);
  const strippedNoComments = cleanText
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/[^\n]*/g, '');
  const hasTopLevelGeometry = /\b(cube|sphere|cylinder|polyhedron|square|circle|polygon|text|union|difference|intersection|hull|minkowski|linear_extrude|rotate_extrude|translate|rotate|scale|mirror|color|import)\s*\(/.test(
    strippedNoComments.replace(/\bmodule\s+[a-zA-Z_]\w*\s*\([^)]*\)\s*\{[\s\S]*?\}/g, '')
  );

  if (parsed && !hasTopLevelGeometry) {
    const modFile = `${safeId}_${uniqueSuffix}.scad`;
    const call = buildCall(parsed.name, parsed.params);
    return {
      file: modFile,
      label: stem,
      source: cleanText.endsWith('\n') ? cleanText : `${cleanText}\n`,
      call: call.endsWith(';') ? call : `${call};`,
    };
  }

  const wrapWhole = buildWholeImportedScadDesign(cleanText, { fileName });
  const wholePl = wrapWhole.placements[0];
  if (wholePl) {
    return {
      file: wholePl.file,
      label: stem,
      source: wholePl.source,
      call: wholePl.call,
    };
  }
  const modName = `imported_${safeId}_${uniqueSuffix}`;
  return {
    file: `${modName}.scad`,
    label: stem,
    source: `module ${modName}() {\n  ${cleanText}\n}\n`,
    call: `${modName}();`,
  };
}

function makeSolidMesh(
  stl: ArrayBuffer,
  solidColor = 0xf9d72c,
  edgeColor = 0x3b3316,
  showEdges = true,
  wireframe = false
): THREE.Mesh {
  const geometry = parseStlGeometryToWorkplane(stl);
  const mesh = new THREE.Mesh(
    geometry,
    new THREE.MeshStandardMaterial({
      color: solidColor,
      roughness: 0.44,
      metalness: 0.06,
      wireframe,
      polygonOffset: showEdges,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
    })
  );
  if (showEdges && !wireframe && canBuildSafeEdges(geometry)) {
    const edges = new THREE.LineSegments(
      new THREE.EdgesGeometry(geometry, 24),
      new THREE.LineBasicMaterial({ color: edgeColor, transparent: true, opacity: 0.55 })
    );
    edges.name = '__oscad_edges';
    mesh.add(edges);
  }
  return mesh;
}

function fitSolidView(camera: THREE.PerspectiveCamera, controls: OrbitControls, mesh: THREE.Object3D, direction?: THREE.Vector3) {
  const bounds = new THREE.Box3().setFromObject(mesh);
  if (bounds.isEmpty()) return;
  const center = bounds.getCenter(new THREE.Vector3());
  const radius = Math.max(1, bounds.getSize(new THREE.Vector3()).length() / 2);
  const viewDirection = direction?.clone() ?? camera.position.clone().sub(controls.target);
  if (viewDirection.lengthSq() < 1e-8) viewDirection.set(1, .8, 1);
  viewDirection.normalize();
  const verticalHalfFov = THREE.MathUtils.degToRad(camera.fov / 2);
  const horizontalHalfFov = Math.atan(Math.tan(verticalHalfFov) * camera.aspect);
  const distance = radius * 1.12 / Math.sin(Math.min(verticalHalfFov, horizontalHalfFov));
  controls.target.copy(center);
  camera.position.copy(center).addScaledVector(viewDirection, distance);
  camera.near = Math.max(.1, distance - radius * 2);
  camera.far = Math.max(4000, distance + radius * 4);
  camera.updateProjectionMatrix();
  controls.update();
}



function resolvePartFileName(originalFile: string, moduleName: string): string {
  const cleanMod = moduleName.replace(/[^\w\-]/g, '');
  if (!cleanMod) return originalFile;
  if (originalFile === 'custom_module.scad' && cleanMod !== 'custom_part') {
    return `${cleanMod}.scad`;
  }
  const preset = PRESET_SCAD_PARTS.find((item) => item.file === originalFile);
  if (preset) {
    const defaultParsed = parseModule(preset.source);
    if (defaultParsed && defaultParsed.name !== cleanMod) {
      return `${cleanMod}.scad`;
    }
  }
  return originalFile;
}

const ViewportInferenceOverlay: React.FC<{ store: ExternalStore<CadInference | null> }> = React.memo(
  ({ store }) => {
    const inference = useExternalStore(store);
    if (!inference) return null;
    return (
      <div
        data-testid="cad-inference"
        data-kind={inference.kind}
        className="pointer-events-none absolute z-20 flex -translate-y-1/2 items-center gap-2"
        style={{ left: inference.screen.x - 5, top: inference.screen.y }}
      >
        <span
          className={`h-2.5 w-2.5 shrink-0 border-2 border-white shadow ${
            inference.kind === 'vertex'
              ? 'rounded-full bg-emerald-500'
              : inference.kind === 'midpoint'
                ? 'rotate-45 bg-sky-500'
                : 'rounded-sm bg-orange-500'
          }`}
        />
        <span className="whitespace-nowrap rounded bg-stone-900/90 px-1.5 py-0.5 text-[11px] font-semibold text-white shadow">
          {{ vertex: '顶点', midpoint: '边中点', edge: '边线上' }[inference.kind]}
        </span>
      </div>
    );
  }
);

const ViewportHoveredPartOverlay: React.FC<{
  store: ExternalStore<Hovered3dOverlay | null>;
  selectedId: string | null;
  dragOverViewport: boolean;
  viewportRef: React.RefObject<HTMLDivElement | null>;
}> = React.memo(({ store, selectedId, dragOverViewport, viewportRef }) => {
  const hovered3d = useExternalStore(store);
  if (!hovered3d || hovered3d.id === selectedId || dragOverViewport) return null;
  return (
    <div
      className="pointer-events-none absolute z-20 rounded bg-[#1f2428]/92 border border-white/15 px-2.5 py-1.5 shadow-xl text-white max-w-[260px]"
      style={{
        left: Math.max(12, Math.min(hovered3d.cx + 14, (viewportRef.current?.clientWidth ?? 600) - 250)),
        top: Math.max(12, hovered3d.cy - 44),
      }}
    >
      <div className="flex items-center gap-1.5 text-[11px] font-semibold">
        {hovered3d.hole ? (
          <Scissors className="w-3 h-3 text-rose-400 shrink-0" />
        ) : (
          <Code2 className="w-3 h-3 text-amber-300 shrink-0" />
        )}
        <span className="truncate">{hovered3d.label}</span>
        <span
          className={`ml-auto px-1 rounded text-[9px] font-mono ${
            hovered3d.hole ? 'bg-rose-500/25 text-rose-200' : 'bg-amber-500/25 text-amber-200'
          }`}
        >
          {hovered3d.hole ? '挖孔' : 'SCAD'}
        </span>
      </div>
      <div className="mt-0.5 text-[10px] font-mono text-slate-300 truncate">{hovered3d.sub}</div>
    </div>
  );
});

const SimStatusTimeText: React.FC<{ store: ExternalStore<SimLiveTelemetrySnapshot> }> = React.memo(
  ({ store }) => {
    const simTimeSec = useExternalStore(store, (s) => s.simTimeSec);
    return <>{simTimeSec.toFixed(2)} s</>;
  }
);

export const CadStudio: React.FC<CadStudioProps> = ({
  design,
  openScript = false,
  training,
  onChangeDesign,
  onOpenProjectFile,
  onOpenGuide,
}) => {
  const [internalDesign, setInternalDesign] = useState<CadProjectDesign>(() => {
    const loaded = loadStoredCadDesign();
    // Default startup is empty; do not auto-load pure-script editor content
    if (loaded.placements.length === 0 && loaded.shapes.length === 0) {
      return createEmptyCadDesign('未命名 3D 设计');
    }
    return { ...loaded, script: null };
  });
  const storedDesign = design ?? internalDesign;
  const activeDesign = useMemo(() => storedDesign.shapes.length ? normalizeCadDesign(storedDesign) : storedDesign, [storedDesign]);
  const designRef = useRef<CadProjectDesign>(activeDesign);
  designRef.current = activeDesign;

  const cloneDesignSnapshot = (snap: CadProjectDesign): CadProjectDesign => ({
    ...snap,
    shapes: snap.shapes.map((s) => ({ ...s })),
    placements: snap.placements.map((p) => ({ ...p })),
    parts: snap.parts.map((f) => ({ ...f })),
  });
  const historyPastRef = useRef<CadProjectDesign[]>([]);
  const historyFutureRef = useRef<CadProjectDesign[]>([]);
  const suppressHistoryRef = useRef(false);
  const [historyCounts, setHistoryCounts] = useState({ past: 0, future: 0 });
  const syncHistoryCounts = () =>
    setHistoryCounts({
      past: historyPastRef.current.length,
      future: historyFutureRef.current.length,
    });
  const pushUndoSnapshot = (snap: CadProjectDesign) => {
    historyPastRef.current = [...historyPastRef.current.slice(-49), cloneDesignSnapshot(snap)];
    historyFutureRef.current = [];
    syncHistoryCounts();
  };

  const suppressDirtyRef = useRef(false);
  const changeVersionRef = useRef(0);
  const autosavedVersionRef = useRef(0);
  const scadAutoImportSeqRef = useRef(0);
  const autoSplitVerifyingRef = useRef(false);
  const [dirtyVersion, setDirtyVersion] = useState(0);
  const localStoreTimerRef = useRef<number | null>(null);

  const commitDesignState = (next: CadProjectDesign) => {
    designRef.current = next;
    if (!suppressDirtyRef.current) {
      changeVersionRef.current += 1;
      setDirty(true);
      setDirtyVersion((v) => v + 1);
    }
    if (onChangeDesign) {
      onChangeDesign(next);
    } else {
      setInternalDesign(next);
      if (localStoreTimerRef.current !== null) {
        window.clearTimeout(localStoreTimerRef.current);
      }
      localStoreTimerRef.current = window.setTimeout(() => {
        localStoreTimerRef.current = null;
        try {
          saveStoredCadDesign(designRef.current);
        } catch (error) {
          setStatus(errorMessage(error, '保存设计'));
        }
      }, 800);
    }
  };

  const runProgrammaticDesignLoad = (loader: () => void) => {
    const prevDirtySuppress = suppressDirtyRef.current;
    const prevHistorySuppress = suppressHistoryRef.current;
    suppressDirtyRef.current = true;
    suppressHistoryRef.current = true;
    try {
      loader();
    } finally {
      suppressDirtyRef.current = prevDirtySuppress;
      suppressHistoryRef.current = prevHistorySuppress;
    }
  };

  const updateDesign = (updater: (prev: CadProjectDesign) => CadProjectDesign) => {
    const prev = designRef.current;
    const next = updater(prev);
    if (next === prev) return;
    if (!suppressHistoryRef.current) {
      pushUndoSnapshot(prev);
    }
    commitDesignState(next);
  };

  const { title, placements, parts: customParts, script } = activeDesign;
  const runtimePolyforkParts = useMemo(() => customParts.map(restorePolyforkPart).filter((p): p is ScadPartFile => p !== null), [customParts]);
  const libraryCatalog = useMemo(() => catalogLibraryParts(customParts), [customParts]);
  const availablePresets = useMemo(() => {
    const known = new Set([...BASIC_GEOMETRY_PARTS, ...PRESET_SCAD_PARTS].map((p) => p.file));
    const extraPf = runtimePolyforkParts.filter((p) => !known.has(p.file));
    return [...BASIC_GEOMETRY_PARTS, ...PRESET_SCAD_PARTS, ...extraPf, ...libraryCatalog.tools];
  }, [runtimePolyforkParts, libraryCatalog]);

  const setTitle = (nextTitle: string) =>
    updateDesign((prev) => ({ ...prev, title: nextTitle }));
  const setPlacements = (
    updater: ScadPlacement[] | ((prev: ScadPlacement[]) => ScadPlacement[])
  ) =>
    updateDesign((prev) => ({
      ...prev,
      placements: typeof updater === 'function' ? updater(prev.placements) : updater,
    }));
  const applyObjectPose = (id: string, patch: Partial<CadPose>) => {
    setPlacements(parts => parts.map(part => part.id === id ? { ...part, ...patch } : part));
  };
  const setCustomParts = (updater: ScadFile[] | ((prev: ScadFile[]) => ScadFile[])) =>
    updateDesign((prev) => ({
      ...prev,
      parts: typeof updater === 'function' ? updater(prev.parts) : updater,
    }));
  const setScript = (nextScript: string | null) =>
    updateDesign((prev) => ({ ...prev, script: nextScript }));

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [faceMate, setFaceMate] = useState<FaceMateDraft | null>(() =>
    training?.tool === 'axis' && script === null && placements.length > 1
      ? { mode: 'axis', faces: [], axisPicks: [], opposed: false, centerFaces: true, gap: '0' } : null);
  const [measurement, setMeasurement] = useState<MeasurementDraft | null>(() =>
    training?.tool === 'circle' ? { kind: 'circle', snap: true, picks: [] } : null);
  const [showSketch, setShowSketch] = useState(false);
  const [sketchTool, setSketchTool] = useState<CadSketchTool>('select');
  const [sketchGrid, setSketchGrid] = useState(true);
  const [sketchFeedback, setSketchFeedback] = useState('');
  const [sketchOutline, setSketchOutline] = useState<THREE.Vector3[]>([]);
  const sketchToolRef = useRef(sketchTool);
  const sketchStart = useRef<SketchPoint | null>(null);
  const sketchPull = useRef<{ id: string; origin: THREE.Vector3; axis: THREE.Vector3; height: number } | null>(null);
  const [showViewportTools, setShowViewportTools] = useState(false);
  const [showInference, setShowInference] = useState(true);
  const showInferenceRef = useRef(showInference);
  showInferenceRef.current = showInference;
  const inferenceStoreRef = useRef(createExternalStore<CadInference | null>(null));
  const inferenceStore = inferenceStoreRef.current;
  const setInference = inferenceStore.set;
  const [section, setSection] = useState<CadSection | null>(null);
  const [guides, setGuides] = useState<CadGuide[]>([]);
  const sectionPlane = useMemo(() => {
    if (!section) return null;
    const axis = section.axis === 'x' ? 0 : section.axis === 'y' ? 2 : 1;
    const normal = new THREE.Vector3().setComponent(axis, section.flip ? 1 : -1);
    return new THREE.Plane(normal, section.flip ? -section.at : section.at);
  }, [section]);
  const sectionPlaneRef = useRef(sectionPlane);
  sectionPlaneRef.current = sectionPlane;
  const [objectMenu, setObjectMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const objectMenuRef = useRef<HTMLDivElement>(null);
  const openObjectMenu = (id: string, event: Pick<MouseEvent, 'clientX' | 'clientY'>) => {
    setHovered3d(null);
    setObjectMenu({ id, x: event.clientX, y: event.clientY });
  };
  const [showFem, setShowFem] = useState(false);
  const [showSim, setShowSim] = useState(false);
  const [femPickReq, setFemPickReq] = useState<FemPickRequest | null>(null);
  const [femPickedSample, setFemPickedSample] = useState<FemPickedSurfaceSample | null>(null);
  const [femOverlay, setFemOverlay] = useState<FemViewportOverlayParams | null>(null);
  const [simForcePickReq, setSimForcePickReq] = useState<SimForcePickRequest | null>(null);
  const femPickSeqRef = useRef(0);
  const femPickReqRef = useRef<FemPickRequest | null>(null);
  const simForcePickReqRef = useRef<SimForcePickRequest | null>(null);
  const femOverlayGroupRef = useRef<THREE.Group | null>(null);
  const loadedSimFilesRef = useRef<ScadzSimArchiveFile[] | undefined>(undefined);
  const moreToolsBtnRef = useRef<HTMLButtonElement | null>(null);
  femPickReqRef.current = femPickReq;
  simForcePickReqRef.current = simForcePickReq;
  const robotStage=useMemo(()=>robotBuildStage(placements),[placements]);
  const [showLeftPane, setShowLeftPane] = useState(true);
  const [showRightPane, setShowRightPane] = useState(true);
  const [showConsole, setShowConsole] = useState(() => window.innerHeight >= 680);
  const [teachingWindow, setTeachingWindow] = useState<{ id: string; title: string; lessonUrl: string } | null>(null);
  // Persisted mouse-resizable pane sizes (left parts library, right inspector, bottom console)
  const [leftWidth, setLeftWidth] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem('oscad-pane-left-w'));
      return Number.isFinite(saved) && saved >= 180 && saved <= 560 ? saved : 264;
    } catch { return 264; }
  });
  const [rightWidth, setRightWidth] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem('oscad-pane-right-w'));
      return Number.isFinite(saved) && saved >= 200 && saved <= 560 ? saved : 288;
    } catch { return 288; }
  });
  const [consoleHeight, setConsoleHeight] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem('oscad-pane-console-h'));
      return Number.isFinite(saved) && saved >= 72 && saved <= 420 ? saved : 140;
    } catch { return 140; }
  });
  const studioRootRef = useRef<HTMLDivElement | null>(null);
  const [resizingPane, setResizingPane] = useState<'left' | 'right' | 'console' | null>(null);
  const startPaneResize = (pane: 'left' | 'right' | 'console', e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const startX = e.clientX;
    const startY = e.clientY;
    const startLeft = leftWidth;
    const startRight = rightWidth;
    const startConsole = consoleHeight;
    let latestVal = pane === 'left' ? startLeft : pane === 'right' ? startRight : startConsole;
    let rafId: number | null = null;
    const cssVar =
      pane === 'left'
        ? '--oscad-left-w'
        : pane === 'right'
          ? '--oscad-right-w'
          : '--oscad-console-h';
    setResizingPane(pane);

    // Mutate only the CSS custom property during drag -> zero React component re-renders at 60Hz!
    const applyCssPreview = () => {
      rafId = null;
      const rootEl = studioRootRef.current;
      if (rootEl) {
        if (pane === 'right') {
          const effRight = showFem || showSim ? Math.max(latestVal, 344) : latestVal;
          rootEl.style.setProperty(cssVar, `${effRight}px`);
        } else {
          rootEl.style.setProperty(cssVar, `${latestVal}px`);
        }
      }
      invalidateViewportRef.current?.();
    };

    const onMove = (ev: PointerEvent) => {
      if (pane === 'left') {
        latestVal = Math.max(180, Math.min(560, Math.round(startLeft + (ev.clientX - startX))));
      } else if (pane === 'right') {
        latestVal = Math.max(200, Math.min(560, Math.round(startRight - (ev.clientX - startX))));
      } else {
        latestVal = Math.max(72, Math.min(420, Math.round(startConsole - (ev.clientY - startY))));
      }
      if (rafId === null) {
        rafId = window.requestAnimationFrame(applyCssPreview);
      }
    };
    const onUp = () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        applyCssPreview();
      }
      if (pane === 'left') setLeftWidth(latestVal);
      else if (pane === 'right') setRightWidth(latestVal);
      else setConsoleHeight(latestVal);
      setResizingPane(null);
      try {
        const storageKey =
          pane === 'left'
            ? 'oscad-pane-left-w'
            : pane === 'right'
              ? 'oscad-pane-right-w'
              : 'oscad-pane-console-h';
        localStorage.setItem(storageKey, String(latestVal));
      } catch {
        // ignore storage quota error
      }
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      invalidateViewportRef.current?.();
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };
  const [showCheatSheet, setShowCheatSheet] = useState(false);
  const [showAboutModal, setShowAboutModal] = useState(false);
  const [renderElapsedSec, setRenderElapsedSec] = useState(0);
  const renderAbortRef = useRef<AbortController | null>(null);
  const renderJobIdRef = useRef<string>('');
  const [converterModal, setConverterModal] = useState<{
    open: boolean;
    source: string;
    fileName: string;
  }>({ open: false, source: '', fileName: 'model.scad' });
  const [showExportMenu, setShowExportMenu] = useState(false);
  const [autoPreview, setAutoPreview] = useState(true);
  const [orthographic, setOrthographic] = useState(false);
  const [showEdges, setShowEdges] = useState(true);
  const [wireframe, setWireframe] = useState(false);
  const [colorSchemeId, setColorSchemeId] = useState<OpenScadColorSchemeId>('cornfield');
  const colorScheme = useMemo(() => getOpenScadColorScheme(colorSchemeId), [colorSchemeId]);
  const [showAnimBar, setShowAnimBar] = useState(false);
  const [animPlaying, setAnimPlaying] = useState(false);
  const [animT, setAnimT] = useState(0);
  const [animSteps, setAnimSteps] = useState(24);
  const [animFps, setAnimFps] = useState(6);
  const [consoleLogs, setConsoleLogs] = useState<Array<{ time: string; level: 'info' | 'warn' | 'error'; text: string }>>([
    { time: new Date().toLocaleTimeString(), level: 'info', text: 'AISCAD 0.2 已就绪（墨刻具身工场 · 张工的车库 出品 · MOOC2.AI）。按 F5 预览渲染，Ctrl+S 保存 .scadz 单文件项目。' },
  ]);
  const appendConsole = (text: string, level: 'info' | 'warn' | 'error' = 'info') => {
    const clean = text.trim();
    if (!clean) return;
    const time = new Date().toLocaleTimeString();
    setConsoleLogs((prev) => [...prev.slice(-120), { time, level, text: clean }]);
  };
  const [hostStatus, setHostStatus] = useState<DesktopHostStatus | null>(null);
  const [currentFilePath, setCurrentFilePath] = useState<string>('');
  const [dirty, setDirty] = useState(false);
  const [lastAutosaveAt, setLastAutosaveAt] = useState<string>('');
  const [showSolid, setShowSolid] = useState(false);
  const [status, setStatus] = useState(
    'AISCAD 0.2 就绪 · F5 预览渲染 · Ctrl+S 保存 .scadz'
  );
  const [openedFile, setOpenedFile] = useState('');
  const currentFilePathRef = useRef(currentFilePath);
  currentFilePathRef.current = currentFilePath;
  const openedFileRef = useRef(openedFile);
  openedFileRef.current = openedFile;
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;
  const colorSchemeIdRef = useRef(colorSchemeId);
  colorSchemeIdRef.current = colorSchemeId;
  const autosaveTimerRef = useRef<number | null>(null);

  const cancelPendingAutosave = () => {
    if (autosaveTimerRef.current !== null) {
      window.clearTimeout(autosaveTimerRef.current);
      autosaveTimerRef.current = null;
    }
  };

  const markCleanAndClearAutosave = () => {
    cancelPendingAutosave();
    autosavedVersionRef.current = changeVersionRef.current;
    setDirty(false);
    setLastAutosaveAt('');
    void clearHostAutosave();
  };

  // Sync dirty flag & displayed file name with WinForms host window
  useEffect(() => {
    const displayFile =
      openedFile ||
      (currentFilePath ? currentFilePath.split(/[\\/]/).pop() || '' : '');
    void syncHostDirtyState(dirty, displayFile);
  }, [dirty, openedFile, currentFilePath]);

  // Preventive 60-second temporary auto-save when user has unsaved modifications
  useEffect(() => {
    if (!dirty) {
      cancelPendingAutosave();
      return;
    }
    if (changeVersionRef.current <= autosavedVersionRef.current) {
      return;
    }
    if (autosaveTimerRef.current !== null) {
      return;
    }

    const scheduleAutosave = () => {
      if (autosaveTimerRef.current !== null) return;
      const curStlBytes = stlRef.current?.byteLength ?? 0;
      const curScriptLen = designRef.current.script?.length ?? 0;
      const isLargeProject =
        curStlBytes > 12 * 1024 * 1024 ||
        designRef.current.placements.length > 180 ||
        curScriptLen > 500_000;
      const delayMs = isLargeProject ? 120_000 : 60_000;

      autosaveTimerRef.current = window.setTimeout(() => {
        autosaveTimerRef.current = null;
        const runSave = () => {
          void (async () => {
            if (!dirtyRef.current) return;
            const targetVersion = changeVersionRef.current;
            if (targetVersion <= autosavedVersionRef.current) return;
            try {
              const latestDesign = designRef.current;
              const previewBuf = stlRef.current;
              // Omit embedding >8 MB preview STL inside temporary autosave zip so large meshes never stall IPC
              const safePreviewStl =
                previewBuf && previewBuf.byteLength <= 8 * 1024 * 1024 ? previewBuf : null;
              const archive = buildScadzArchive(latestDesign, {
                mainSource: projectMainSource(latestDesign),
                previewStl: safePreviewStl,
                colorScheme: colorSchemeIdRef.current,
                simFiles: loadedSimFilesRef.current,
              });
              const now = new Date();
              const pad = (n: number) => String(n).padStart(2, '0');
              const savedAt = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
              const timeShort = `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
              const ok = await writeHostAutosave(archive, {
                originalPath: currentFilePathRef.current,
                openedFile: openedFileRef.current,
                title: latestDesign.title || '未命名 3D 设计',
                savedAt,
              });
              if (ok) {
                autosavedVersionRef.current = Math.max(
                  autosavedVersionRef.current,
                  targetVersion
                );
                setLastAutosaveAt(timeShort);
                const originTarget =
                  currentFilePathRef.current ||
                  openedFileRef.current ||
                  `${latestDesign.title || '未命名'}.scadz（未指定原路径）`;
                appendConsole(
                  `已自动保存临时恢复文件（${timeShort}），原文件保存路径保持不变：${originTarget}`,
                  'info'
                );
              }
            } catch (err) {
              appendConsole(
                `自动保存临时文件失败：${err instanceof Error ? err.message : String(err)}`,
                'warn'
              );
            } finally {
              if (
                dirtyRef.current &&
                changeVersionRef.current > autosavedVersionRef.current
              ) {
                scheduleAutosave();
              }
            }
          })();
        };

        const winWithIdle = window as Window & {
          requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
        };
        if (isLargeProject && typeof winWithIdle.requestIdleCallback === 'function') {
          winWithIdle.requestIdleCallback(runSave, { timeout: 3000 });
        } else {
          runSave();
        }
      }, delayMs);
    };

    scheduleAutosave();
  }, [dirty, dirtyVersion]);

  const intentionalExitRef = useRef(false);

  // Register global unhandled error / rejection / pagehide protection & emergency temporary backup
  useEffect(() => {
    const flushEmergencyBackup = () => {
      if (intentionalExitRef.current || !dirtyRef.current) return;
      if (changeVersionRef.current <= autosavedVersionRef.current) return;
      try {
        const latestDesign = designRef.current;
        const archive = buildScadzArchive(latestDesign, {
          mainSource:projectMainSource(latestDesign),
          colorScheme: colorSchemeIdRef.current,
          simFiles: loadedSimFilesRef.current,
        });
        const now = new Date();
        const pad = (n: number) => String(n).padStart(2, '0');
        const savedAt = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
        sendEmergencyAutosaveBeacon(archive, {
          originalPath: currentFilePathRef.current,
          openedFile: openedFileRef.current,
          title: latestDesign.title || '未命名 3D 设计',
          savedAt,
        });
        autosavedVersionRef.current = changeVersionRef.current;
      } catch {
        // ignore emergency backup error
      }
    };

    registerEmergencyAutosave(flushEmergencyBackup);

    const onWindowError = (ev: ErrorEvent) => {
      const msg = ev.error instanceof Error ? ev.error.stack || ev.error.message : ev.message || 'Unknown error';
      // Ignore benign ResizeObserver loop notifications
      if (/ResizeObserver loop/i.test(msg)) return;
      flushEmergencyBackup();
      reportFrontendCrashLog(`WindowError: ${msg}`);
      appendConsole(`已拦截运行异常并保护当前进度：${ev.message || '未知异常'}`, 'warn');
    };

    const onUnhandledRejection = (ev: PromiseRejectionEvent) => {
      const reason = ev.reason;
      if (reason instanceof DOMException && reason.name === 'AbortError') return;
      const msg = reason instanceof Error ? reason.stack || reason.message : String(reason);
      flushEmergencyBackup();
      reportFrontendCrashLog(`UnhandledRejection: ${msg}`);
      appendConsole(`已拦截异步异常并保护当前进度：${reason instanceof Error ? reason.message : msg}`, 'warn');
    };

    const onPageHide = () => {
      flushEmergencyBackup();
    };

    window.addEventListener('error', onWindowError);
    window.addEventListener('unhandledrejection', onUnhandledRejection);
    window.addEventListener('pagehide', onPageHide);

    return () => {
      registerEmergencyAutosave(null);
      window.removeEventListener('error', onWindowError);
      window.removeEventListener('unhandledrejection', onUnhandledRejection);
      window.removeEventListener('pagehide', onPageHide);
      cancelPendingAutosave();
      if (localStoreTimerRef.current !== null) {
        window.clearTimeout(localStoreTimerRef.current);
      }
    };
  }, []);
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const [openSubMenu, setOpenSubMenu] = useState<string | null>(null);
  const { pref: uiLangPref, lang: uiLang, systemLang, setPref: setUiLangPref, tr } = useUiLanguage();
  const [rendering, setRendering] = useState(false);
  const pendingRenderRef = useRef<Promise<ArrayBuffer | null> | null>(null);
  const pendingRenderCodeRef = useRef<string>('');
  const savingFileRef=useRef(false);
  const saveBlobToLocalFile:typeof saveBrowserFile=async (blob, suggestedName, description, mimeType, extensions) => {
    if(savingFileRef.current) return false;
    savingFileRef.current=true;
    try {
      const host = await getDesktopHostStatus();
      if (host.available) {
        const bytes = new Uint8Array(await blob.arrayBuffer());
        const extPattern = extensions.map((ext) => `*${ext}`).join(';');
        const res = await saveHostFile(bytes, {
          suggestedName,
          filter: `${description} (${extPattern})|${extPattern}|所有文件 (*.*)|*.*`,
          saveAs: true,
        });
        if (res.cancelled) {
          setStatus('已取消保存，当前设计仍可继续编辑。');
          return false;
        }
        if (!res.ok) {
          setStatus(res.error || '导出文件失败');
          return false;
        }
        return true;
      }
      const saved=await saveBrowserFile(blob, suggestedName, description, mimeType, extensions);
      if(!saved) setStatus('已取消保存，当前设计仍可继续编辑。');
      return saved;
    } catch(error) {setStatus(errorMessage(error,'导出文件'));return false;}
    finally {savingFileRef.current=false;}
  };
  const [stl, setStl] = useState<ArrayBuffer | null>(null);
  const [draft, setDraft] = useState<PartDraft | null>(null);
  const [library, setLibrary] = useState<SavedDesign[]>(() => loadLibrary());
  const [showLibrary, setShowLibrary] = useState(false);
  const [showExamples, setShowExamples] = useState(false);
  const [exampleSearch, setExampleSearch] = useState('');
  const [showAiGenerator, setShowAiGenerator] = useState(false);
  const [aiInitialMode, setAiInitialMode] = useState<ScadAiMode>('scene');
  const [aiInitialPrompt, setAiInitialPrompt] = useState('');
  const [lastCompileError, setLastCompileError] = useState('');
  const [exampleBadgeFilter, setExampleBadgeFilter] = useState<string>('all');
  const [dragOverViewport, setDragOverViewport] = useState(false);
  const [presetPack, setPresetPack] = useState<CadLibraryPackFilter>('all');
  const [sand3dGroup, setSand3dGroup] = useState<'all' | Sand3dGroupId>('all');
  const [polyforkClass, setPolyforkClass] = useState<'all' | PolyforkClassId>('all');
  const [showPolyforkModal, setShowPolyforkModal] = useState(false);
  const [polyforkTotal, setPolyforkTotal] = useState<number | null>(null);
  useEffect(() => {
    if (presetPack !== 'polyfork' || polyforkTotal !== null) return;
    const controller = new AbortController();
    void fetch('/polyfork/catalog-summary.json', { signal: controller.signal })
      .then(r => r.ok ? r.json() : null)
      .then(data => { if (Number.isSafeInteger(data?.total) && data.total > 0) setPolyforkTotal(data.total); })
      .catch(() => {});
    return () => controller.abort();
  }, [presetPack, polyforkTotal]);
  const [presetCat, setPresetCat] = useState<PresetCategory>('all');
  const [presetSearch, setPresetSearch] = useState('');
  const [darkViewport, setDarkViewport] = useState(false);
  const [showWorkGrid, setShowWorkGrid] = useState(true);
  const [editorDark, setEditorDark] = useState(false);
  const hovered3dStoreRef = useRef(createExternalStore<Hovered3dOverlay | null>(null));
  const hovered3dStore = hovered3dStoreRef.current;
  const setHovered3d = hovered3dStore.set;
  const [partMeshTick, setPartMeshTick] = useState(0);
  const [arrayCountX, setArrayCountX] = useState(2);
  const [arrayCountY, setArrayCountY] = useState(2);
  const [arrayStepX, setArrayStepX] = useState(32);
  const [arrayStepY, setArrayStepY] = useState(32);
  const [polarCount, setPolarCount] = useState(4);
  const [polarRadius, setPolarRadius] = useState(38);
  const [selectedAssemblyId, setSelectedAssemblyId] = useState<string>(
    CAD_ASSEMBLY_TEMPLATES[0]?.id ?? ''
  );
  const stlTelemetry = useMemo(() => (stl ? analyzeStlTelemetry(stl) : null), [stl]);

  const scadInputRef = useRef<HTMLInputElement>(null);
  const libraryInputRef = useRef<HTMLInputElement>(null);
  const projectOpenInputRef = useRef<HTMLInputElement>(null);
  const scadOpenInputRef = useRef<HTMLInputElement>(null);
  const editPartRef = useRef<(id: string) => void>(() => {});

  const viewportRef = useRef<HTMLDivElement>(null);
  const placementsRef = useRef(placements);
  const customPartsRef = useRef(customParts);
  const selectedRef = useRef(selectedId);
  const faceMateRef = useRef(faceMate);
  const measurementRef = useRef(measurement);
  const showSolidRef = useRef(showSolid);
  const stlRef = useRef(stl);
  placementsRef.current = placements;
  customPartsRef.current = customParts;
  selectedRef.current = selectedId;
  faceMateRef.current = faceMate;
  measurementRef.current = measurement;
  showSolidRef.current = showSolid;
  stlRef.current = stl;

  useEffect(() => setInference(null), [showInference, sectionPlane, placements, showSolid, stl, faceMate?.mode, measurement?.kind, measurement?.snap]);

  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const invalidateViewportRef = useRef<(() => void) | null>(null);
  const envGroupRef = useRef<THREE.Group | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const proxyRef = useRef<THREE.Group | null>(null);
  const selectedMeshRef = useRef<THREE.Mesh | null>(null);
  const solidRef = useRef<THREE.Mesh | null>(null);
  const solidSourceRef = useRef<ArrayBuffer | null>(null);
  const syncRef = useRef<() => void>(() => {});

  const generated = useMemo(() => designToScad([], placements), [placements]);
  const source = script ?? generated;
  const compileInput = useMemo(() => {
    const files = new Map(customParts.map(part => [part.file, part.source]));
    for (const part of placements) files.set(part.file, part.source);
    return { code: source.trim(), files: Array.from(files, ([file, source]) => ({ file, source })) };
  }, [source, customParts, placements]);
  const getFemMesh = async (signal: AbortSignal, targetPartId?: string | null) => {
    let targetCode = compileInput.code;
    if (targetPartId) {
      const single = placements.find((p) => p.id === targetPartId && !p.hole);
      if (!single) throw new Error('未找到指定的目标实心零件，请重新选择分析对象。');
      targetCode = designToScad([], [single]).trim();
    }
    if (!targetCode) throw new Error('请先放置一个实心零件，或输入生成实体的 OpenSCAD 脚本。');
    const { stl: compiledStl } = await renderScadToStl(targetCode, compileInput.files);
    if (signal.aborted) throw new DOMException('已取消', 'AbortError');
    if (!targetPartId) {
      const parsedFem = await parseStlOffMainThread(compiledStl, deviceProfile.maxDisplayTriangles);
      preParsedStlCache.set(compiledStl, parsedFem);
      if (parsedFem.telemetry !== undefined) {
        cacheStlTelemetry(compiledStl, parsedFem.telemetry);
      }
      setStl(compiledStl);
      stlRef.current = compiledStl;
      setShowSolid(true);
    }
    // FEM uses the original OpenSCAD XYZ axes in mm. The viewport swaps Y and Z.
    const geometry = new STLLoader().parse(compiledStl);
    try {
      return geometry.getAttribute('position').array as Float32Array;
    } finally {
      geometry.dispose();
    }
  };
  const sim = useCadPhysicsSimulation({
    showSim,
    design: activeDesign,
    placements,
    customParts,
    sceneRef,
    cameraRef,
    controlsRef,
    proxyRef,
    solidRef,
    rendererRef,
    invalidateViewportRef,
    partMeshTick,
    onSaveSimCase: (nextCase) => {
      if (JSON.stringify(designRef.current.simCase) !== JSON.stringify(nextCase)) {
        updateDesign((prev) => ({ ...prev, simCase: nextCase }));
      }
    },
    onBakePlacements: (baked) => {
      setPlacements(baked);
    },
    onStatus: setStatus,
    onConsole: appendConsole,
  });
  const simJointDraftRef = useRef<SimJointDraft | null>(null);
  const simActiveRef = useRef(false);
  const simRenderGroupRef = sim.simRenderGroupRef;
  const simGetSelectedMeshRef = useRef(sim.getSelectedSimMesh);
  const simGetLivePoseRef = useRef(sim.getLivePartPose);
  const simManipulatePoseRef = useRef(sim.manipulatePartPose);
  simJointDraftRef.current = sim.jointDraft;
  simActiveRef.current = sim.isSimActive;
  useEffect(() => {
    if (!sim.isSimActive || !simRenderGroupRef.current || !cameraRef.current || !controlsRef.current) return;
    // Preview meshes can finish loading while the worker initializes.
    if(proxyRef.current)proxyRef.current.visible=false;
    if(solidRef.current)solidRef.current.visible=false;
    fitSolidView(cameraRef.current, controlsRef.current, simRenderGroupRef.current);
    invalidateViewportRef.current?.();
  }, [sim.isSimActive, simRenderGroupRef]);
  useEffect(()=>{
    const renderer=rendererRef.current;
    if(!renderer)return;
    renderer.shadowMap.enabled=sim.isSimActive && !viewportProfile(renderer.getContext()).low;
    invalidateViewportRef.current?.();
  },[sim.isSimActive]);
  simGetSelectedMeshRef.current = sim.getSelectedSimMesh;
  simGetLivePoseRef.current = sim.getLivePartPose;
  simManipulatePoseRef.current = sim.manipulatePartPose;
  const [examplesCatalog, setExamplesCatalog] = useState<LoadedExamplesCatalog | null>(() => cachedExamplesCatalog);
  const selectedPart = placements.find((part) => part.id === selectedId) ?? null;
  const activeMechanism = useMemo(
    () => examplesCatalog?.allExamples.find((example) => example.activities && example.design.title === title),
    [examplesCatalog, title]
  );
  const selectedSketch = selectedPart && readSketchPlacement(selectedPart);
  const setSketchMode = (tool: CadSketchTool) => {
    sketchToolRef.current = tool;
    sketchStart.current = null;
    sketchPull.current = null;
    setSketchTool(tool);
    setSketchFeedback('');
    setSketchOutline([]);
    setHovered3d(null);
    setInference(null);
    invalidateViewportRef.current?.();
  };
  const toggleSketch = () => {
    if (!showSketch) {
      setShowSolid(false);
      setFaceMate(null);
      setMeasurement(null);
    }
    setSketchMode('select');
    setShowSketch(!showSketch);
  };
  const applySketchValue = (id: string, key: 'h' | 'wall', value: number) => {
    const part = designRef.current.placements.find(item => item.id === id);
    const next = part && updateSketchPlacement(part, key, value);
    if (next) setPlacements(items => items.map(item => item.id === next.id ? next : item));
  };
  const sketchPointerRef = useRef<(ray: THREE.Ray, hit: THREE.Intersection | undefined, commit: boolean) => void>(() => {});
  sketchPointerRef.current = (ray, hit, commit) => {
    const tool = sketchToolRef.current;
    if (tool === 'select' || designRef.current.script !== null) return;
    if (tool === 'pull') {
      const pull = sketchPull.current;
      if (!pull) {
        if (!commit) return;
        const surface = hit && pickCadSurface(hit, false);
        const part = designRef.current.placements.find(item => item.id === surface?.id);
        const sketch = part && readSketchPlacement(part);
        const axis = surface && new THREE.Vector3(0, 1, 0).applyQuaternion(surface.orientation);
        if (!surface || !part || !sketch || !axis || !hit?.object.userData.faceMateReady || surface.normal.dot(axis) < .999) {
          setSketchFeedback('请选择已生成的草图实体顶面。');
          return;
        }
        setSelectedId(part.id);
        sketchPull.current = { id: part.id, origin: surface.point.clone(), axis, height: sketch.h };
        setSketchFeedback(`当前高度 ${sketch.h} mm`);
        return;
      }
      if (!designRef.current.placements.some(item => item.id === pull.id)) {
        setSketchMode('select');
        return;
      }
      const angle = ray.direction.dot(pull.axis);
      if (1 - angle * angle < .002) {
        setSketchFeedback('请转动视角，或在右侧输入高度。');
        return;
      }
      const relative = ray.origin.clone().sub(pull.origin);
      const delta = (relative.dot(pull.axis) - angle * relative.dot(ray.direction)) / (1 - angle * angle);
      const height = Math.max(.1, Math.min(1000, sketchGrid ? Math.round(pull.height + delta) : sketchDimension(pull.height + delta)));
      if (commit) {
        applySketchValue(pull.id, 'h', height);
        setSketchMode('select');
        setSketchFeedback(`已设定高度 ${height} mm`);
      } else {
        setSketchFeedback(`高度 ${height} mm`);
        setSketchOutline([pull.origin, pull.origin.clone().addScaledVector(pull.axis, height - pull.height)]);
      }
      return;
    }
    const point = ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), new THREE.Vector3());
    if (!point || Math.max(Math.abs(point.x), Math.abs(point.z)) > 120) {
      if (commit) setSketchFeedback('请在 240 × 240 mm 工作平面内选点。');
      return;
    }
    const coordinate = sketchGrid ? Math.round : sketchDimension;
    const last = { x: coordinate(point.x), y: coordinate(point.z) };
    const first = sketchStart.current;
    if (!first) {
      if (commit) {
        sketchStart.current = last;
        setSketchFeedback(`起点 X ${last.x} / Y ${last.y} mm`);
      }
      return;
    }
    if (commit) {
      const next = makeSketchPlacement(tool, first, last, `sketch_${Date.now().toString(36)}_${designRef.current.placements.length}`);
      if (!next) {
        setSketchFeedback('轮廓尺寸至少为 0.1 mm。');
        return;
      }
      setPlacements(items => [...items, next]);
      setSelectedId(next.id);
      setSketchMode('select');
      return;
    }
    const profile = sketchProfile(tool, first, last);
    if (tool === 'rectangle') {
      setSketchFeedback(`${profile.values.w} × ${profile.values.d} mm`);
      setSketchOutline([first, { x: last.x, y: first.y }, last, { x: first.x, y: last.y }, first]
        .map(({ x, y }) => new THREE.Vector3(x, .1, y)));
    } else {
      const r = profile.values.r ?? 0;
      setSketchFeedback(`半径 ${r} mm`);
      setSketchOutline(Array.from({ length: 65 }, (_, index) => {
        const angle = index * Math.PI / 32;
        return new THREE.Vector3(first.x + Math.cos(angle) * r, .1, first.y + Math.sin(angle) * r);
      }));
    }
  };
  const menuPart = placements.find((part) => part.id === objectMenu?.id);
  const menuLabel = menuPart?.label;
  const objectLabel = (id: string) => placements.find(part => part.id === id)?.label;
  const startFaceMate = (mode: FaceMateDraft['mode']) => {
    setSketchMode('select');
    setShowSolid(false);
    setHovered3d(null);
    setMeasurement(null);
    setFaceMate({ mode, faces: [], axisPicks: [], opposed: mode === 'plane', centerFaces: true, gap: '0' });
  };
  const gap = Number(faceMate?.gap);
  const mateSolution = useMemo(() => faceMate?.faces.length === 2 && faceMate.gap.trim() &&
    Number.isFinite(gap) && (faceMate.mode === 'axis' || gap >= 0)
    ? solveFaceMate(faceMate.faces[0], faceMate.faces[1], faceMate.opposed, faceMate.centerFaces, gap)
    : null, [faceMate, gap]);
  const [mateCollision, setMateCollision] = useState<{ solution: NonNullable<typeof mateSolution>; message: string } | null>(null);
  const [showMoreTools, setShowMoreTools] = useState(false);
  const movingPart = placements.find((part) => part.id === faceMate?.faces[0]?.id);
  const targetPart = placements.find((part) => part.id === faceMate?.faces[1]?.id);
  const canCheckMateCollision = mateSolution && movingPart && targetPart && !movingPart.hole && !targetPart.hole;
  const checkMateCollision = async () => {
    if (!canCheckMateCollision) return;
    const solution = mateSolution;
    const files = new Map(customParts.map((file) => [file.file, file.source]));
    for (const part of placements) files.set(part.file, part.source);
    setMateCollision({ solution, message: '正在计算两件实体的交集…' });
    let message: string;
    try {
      const { stl } = await renderScadToStl(
        pairIntersectionToScad({ ...movingPart, ...solution.pose }, targetPart),
        [...files].map(([file, sourceText]) => ({ file, source: sourceText }))
      );
      const result = analyzeStlTelemetry(stl);
      message = !result || result.volumeMm3 === 0 ? '两件实体无可测体积交叠。' : `检测到交叠 · ${result.volumeMm3} mm³`;
    } catch (error) {
      const log = error instanceof Error ? error.message : String(error);
      message = /top level object is empty/i.test(log) && !/\bERROR\s*:/i.test(log)
        ? '两件实体无可测体积交叠。'
        : errorMessage(error, '干涉检查');
    }
    setMateCollision((current) => current?.solution === solution ? { solution, message } : current);
  };

  useEffect(() => {
    setFaceMate(current => current && (current.faces.length || current.axisPicks.length)
      ? { ...current, faces: [], axisPicks: [], message: '对象已修改，请重新选取。' }
      : current);
  }, [placements, customParts, source]);

  useEffect(() => {
    setMeasurement(current => current?.picks.length ? { ...current, picks: [] } : current);
  }, [placements, customParts, source, showSolid, stl]);

  useEffect(() => {
    if (draft || showSolid) setFaceMate(null);
    if (draft) setMeasurement(null);
    if ((draft || showSolid || script !== null) && sketchToolRef.current !== 'select') setSketchMode('select');
  }, [draft, showSolid, script]);

  const mating = faceMate !== null;
  const inspecting = mating || measurement !== null;
  useEffect(() => {
    const controls = controlsRef.current;
    if (controls) controls.maxPolarAngle = Math.PI * (inspecting ? .99 : .49);
  }, [inspecting]);

  useEffect(() => {
    const menu = objectMenuRef.current;
    if (!menu) return;
    menu.querySelector('button')?.focus({ preventScroll: true });
    const dismiss = () => setObjectMenu(null);
    const onOutsidePointer = (event: PointerEvent) => {
      if (!menu.contains(event.target as Node)) dismiss();
    };
    window.addEventListener('pointerdown', onOutsidePointer, true);
    window.addEventListener('resize', dismiss);
    window.addEventListener('blur', dismiss);
    return () => {
      window.removeEventListener('pointerdown', onOutsidePointer, true);
      window.removeEventListener('resize', dismiss);
      window.removeEventListener('blur', dismiss);
    };
  }, [objectMenu]);

  // Invalidate combined boolean STL preview when editable shapes/placements/script change
  useLayoutEffect(() => {
    const nextCode = compileInput.code.trim();
    if (pendingRenderRef.current && pendingRenderCodeRef.current === nextCode) {
      return;
    }
    setStl(null);
    stlRef.current = null;
    setShowSolid(false);
    setRendering(false);
    pendingRenderRef.current = null;
    pendingRenderCodeRef.current = '';
  }, [source, customParts, placements]);

  // Compile & cache individual 3D OpenSCAD meshes for placed components in parallel (deduplicated by unique part signature)
  useEffect(() => {
    let cancelled = false;
    const uniqueByKey = new Map<string, ScadPlacement>();
    for (const part of placements) {
      if (getCachedPartStl(part.source, part.call, customParts)) continue;
      const sig = `${part.source}\0${part.call}`;
      if (!uniqueByKey.has(sig)) uniqueByKey.set(sig, part);
    }
    if (uniqueByKey.size === 0) return;

    const queue = [...uniqueByKey.values()];
    const concurrency = Math.min(4, queue.length);
    let cursor = 0;
    let tickScheduled = false;
    let tickTimer: number | null = null;
    const scheduleTick = () => {
      if (cancelled || tickScheduled) return;
      tickScheduled = true;
      tickTimer = window.setTimeout(() => {
        tickScheduled = false;
        tickTimer = null;
        if (!cancelled) setPartMeshTick((t) => t + 1);
      }, 90);
    };

    void (async () => {
      await Promise.all(
        Array.from({ length: concurrency }, async () => {
          while (!cancelled) {
            const idx = cursor++;
            if (idx >= queue.length) break;
            const part = queue[idx];
            try {
              await renderPartPreviewStl(part.source, part.call, customParts);
              scheduleTick();
            } catch {
              if (!cancelled && !autoSplitVerifyingRef.current) {
                setStatus(`「${part.label}」OpenSCAD 渲染失败，请在场景大纲中打开编辑器修正。`);
              }
            }
          }
        })
      );
      if (!cancelled) {
        if (tickTimer !== null) {
          window.clearTimeout(tickTimer);
          tickTimer = null;
        }
        setPartMeshTick((t) => t + 1);
      }
    })();

    return () => {
      cancelled = true;
      if (tickTimer !== null) window.clearTimeout(tickTimer);
      cancelPendingCadPreviews();
    };
  }, [placements, customParts]);

  useEffect(() => {
    const host = viewportRef.current;
    if (!host) return;
    // The workplane is presented by the browser compositor; it is never read back
    // with toDataURL/toBlob. Retaining every drawing buffer only adds GPU copies.
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: !deviceProfile.low, preserveDrawingBuffer: false, powerPreference: 'high-performance' });
    } catch (err) {
      try {
        renderer = new THREE.WebGLRenderer({ antialias: false, preserveDrawingBuffer: false });
      } catch (fallbackErr) {
        const msg = fallbackErr instanceof Error ? fallbackErr.message : String(fallbackErr);
        reportFrontendCrashLog(`WebGLInitFailed: ${msg}`);
        setStatus('当前显卡或驱动暂无法初始化 WebGL 3D 视口，仍可使用脚本与原生渲染导出。');
        return;
      }
    }
    renderer.localClippingEnabled = true;
    const profile = viewportProfile(renderer.getContext());
    renderer.setClearColor(0xe7eef5, 1);
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.add(new THREE.HemisphereLight(0xffffff, 0xc5d0dc, 1.28));
    const sun = new THREE.DirectionalLight(0xffffff, 0.85);
    sun.position.set(240, 480, 120);
    if(!profile.low){
      renderer.shadowMap.enabled=false;
      renderer.shadowMap.type=THREE.PCFShadowMap;
      sun.castShadow=true;
      sun.shadow.mapSize.set(1024,1024);
      Object.assign(sun.shadow.camera,{left:-240,right:240,top:240,bottom:-240,near:1,far:950});
      sun.shadow.camera.updateProjectionMatrix();
      sun.shadow.normalBias=.18;
      sun.shadow.bias=-.00012;
    }
    scene.add(sun);

    const envGroup = new THREE.Group();
    const grid = new THREE.GridHelper(240, 24, 0x7b8fa3, 0xc3ceda);
    envGroup.add(grid);
    const borderPts = [
      new THREE.Vector3(-120, 0.05, -120),
      new THREE.Vector3(120, 0.05, -120),
      new THREE.Vector3(120, 0.05, 120),
      new THREE.Vector3(-120, 0.05, 120),
    ];
    const plateBorder = new THREE.LineLoop(
      new THREE.BufferGeometry().setFromPoints(borderPts),
      new THREE.LineBasicMaterial({ color: 0x3b82f6, transparent: true, opacity: 0.45 })
    );
    envGroup.add(plateBorder);
    const axes = new THREE.AxesHelper(34);
    axes.setColors(new THREE.Color(CAD_AXIS_COLORS[0]), new THREE.Color(CAD_AXIS_COLORS[2]), new THREE.Color(CAD_AXIS_COLORS[1]));
    axes.position.set(-116, 0.14, -116);
    envGroup.add(axes);
    scene.add(envGroup);

    const proxy = new THREE.Group();
    const selectionGizmo = createSelectionGizmo();
    scene.add(proxy, selectionGizmo.group);

    const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 4000);
    if (training) camera.position.set(0, 148, 0.1);
    else camera.position.set(90, 70, 90);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.target.set(0, 8, 0);
    controls.maxPolarAngle = Math.PI * (training ? .99 : .49);

    rendererRef.current = renderer;
    envGroupRef.current = envGroup;
    sceneRef.current = scene;
    cameraRef.current = camera;
    controlsRef.current = controls;
    proxyRef.current = proxy;

    let viewportHeight = 1;
    const getActiveSelectedMesh = () => {
      const mesh = simActiveRef.current
        ? simGetSelectedMeshRef.current(selectedRef.current)
        : selectedMeshRef.current;
      return mesh && mesh.visible ? mesh : null;
    };
    const frames = createViewportFrames(controls, () => {
      try {
        if (renderer.getContext().isContextLost()) return;
        selectionGizmo.update(
          faceMateRef.current ||
            measurementRef.current ||
            simJointDraftRef.current ||
            sketchToolRef.current !== 'select'
            ? null
            : getActiveSelectedMesh(),
          camera,
          viewportHeight
        );
        renderer.render(scene, camera);
      } catch (renderErr) {
        reportFrontendCrashLog(`ThreeRenderError: ${renderErr instanceof Error ? renderErr.message : String(renderErr)}`);
      }
    });
    invalidateViewportRef.current = frames.invalidate;
    const onContextLost = (ev: Event) => {
      ev.preventDefault();
      setStatus('检测到显卡 WebGL 上下文重置，正在自动恢复 3D 视口…');
      appendConsole('检测到 WebGL 显卡上下文重置，已阻止白屏并等待自动恢复…', 'warn');
    };
    const onContextRestored = () => {
      setStatus('3D 视口已从显卡重置中自动恢复');
      appendConsole('WebGL 3D 视口已自动恢复正常。', 'info');
      frames.invalidate();
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost, false);
    renderer.domElement.addEventListener('webglcontextrestored', onContextRestored, false);
    const resize = () => {
      const width = host.clientWidth || 1;
      viewportHeight = host.clientHeight || 1;
      camera.aspect = width / viewportHeight;
      camera.updateProjectionMatrix();
      const dpr = Math.min(window.devicePixelRatio || 1, profile.maxDpr, Math.sqrt(profile.maxPixels / (width * viewportHeight)));
      renderer.setDrawingBufferSize(width, viewportHeight, dpr);
      setInference(null);
      frames.invalidate();
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(host);

    let gizmoDrag: {
      id: string;
      pointerId: number;
      initial: Partial<CadPose>;
      last: CadPose;
      start: THREE.Vector2;
      moved: boolean;
      solve: ReturnType<typeof selectionGizmo.beginDrag>;
    } | null = null;
    let controlsDragging = false;
    const onControlsStart = () => {
      controlsDragging = true;
      setHovered3d((prev) => prev ? null : prev);
      setInference(null);
      renderer.domElement.style.cursor = 'grabbing';
    };
    const onControlsEnd = () => {
      controlsDragging = false;
      if (!gizmoDrag) renderer.domElement.style.cursor = '';
    };
    controls.addEventListener('start', onControlsStart);
    controls.addEventListener('end', onControlsEnd);

    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let rightPress: { x: number; y: number; moved: boolean } | null = null;
    let inspectionPress: { x: number; y: number } | null = null;
    let sketchPress: { x: number; y: number; pointerId: number } | null = null;
    const pointerToRay = (event: MouseEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
    };
    const firstVisibleHit = (hits: THREE.Intersection[]) =>
      hits.find((hit) => !sectionPlaneRef.current || sectionPlaneRef.current.distanceToPoint(hit.point) >= -1e-6);

    const pickObject = (event: MouseEvent) => {
      pointerToRay(event);
      const rawTargets =
        simActiveRef.current && simRenderGroupRef.current
          ? simRenderGroupRef.current.children
          : proxy.children;
      const targets = rawTargets.filter((child) => child.visible);
      return firstVisibleHit(raycaster.intersectObjects(targets, false));
    };
    const pickVisible = (event: MouseEvent) => {
      const solid = solidRef.current;
      if (!solid?.visible) return pickObject(event);
      pointerToRay(event);
      return firstVisibleHit(raycaster.intersectObject(solid, false));
    };

    const screenPoint = (event: MouseEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      return { point: new THREE.Vector2(event.clientX - rect.left, event.clientY - rect.top), width: rect.width, height: rect.height };
    };
    const inferAt = (event: MouseEvent, surface: THREE.Intersection | undefined) => {
      const measurement = measurementRef.current;
      if (!showInferenceRef.current || faceMateRef.current || (measurement && (!measurement.snap || measurement.kind === 'planes'))) return null;
      const viewport = screenPoint(event);
      const solid = solidRef.current;
      const setRay = (x: number, y: number) => {
        pointer.set(x / viewport.width * 2 - 1, 1 - y / viewport.height * 2);
        raycaster.setFromCamera(pointer, camera);
      };
      const visibleProxyChildren = () => proxy.children.filter((child) => child.visible);
      const visibleHit = () => firstVisibleHit(solid?.visible
        ? raycaster.intersectObject(solid, false)
        : raycaster.intersectObjects(visibleProxyChildren(), false));
      const tried = new Set<THREE.Mesh>();
      const check = (hit: THREE.Intersection | undefined) => {
        if (!hit || !(hit.object instanceof THREE.Mesh) || tried.has(hit.object)) return null;
        tried.add(hit.object);
        const candidate = findCadInference(hit.object, camera, viewport, measurement?.kind === 'circle',
          sectionPlaneRef.current, ({ point, screen }) => {
            setRay(screen.x, screen.y);
            const front = visibleHit();
            return !front || front.distance + 0.02 >= raycaster.ray.origin.distanceTo(point);
          });
        return candidate ? { candidate, hit } : null;
      };
      const direct = check(surface);
      if (direct || (surface && solid?.visible)) return direct;
      const neighbors = visibleProxyChildren().filter((part) => part !== surface?.object);
      if (!solid?.visible && !neighbors.length) return null;
      // The pointer may be outside the part's silhouette or over an adjacent part.
      for (const [x, y] of [[9, 0], [-9, 0], [0, 9], [0, -9], [7, 7], [-7, 7], [7, -7], [-7, -7]]) {
        setRay(viewport.point.x + x, viewport.point.y + y);
        const hit = solid?.visible ? visibleHit() : firstVisibleHit(raycaster.intersectObjects(neighbors, false));
        const nearby = check(hit);
        if (nearby) return nearby;
      }
      return null;
    };
    const pickGizmo = (event: MouseEvent) => {
      if (faceMateRef.current || measurementRef.current || simJointDraftRef.current || !getActiveSelectedMesh()) return null;
      const { point, width, height } = screenPoint(event);
      return selectionGizmo.pick(point, camera, width, height);
    };
    const finishGizmoDrag = (restore = false) => {
      const active = gizmoDrag;
      if (!active) return;
      gizmoDrag = null;
      controls.enabled = true;
      if (renderer.domElement.hasPointerCapture(active.pointerId)) renderer.domElement.releasePointerCapture(active.pointerId);
      renderer.domElement.style.cursor = '';
      if (active.moved) {
        if (restore) {
          if (simActiveRef.current) {
            simManipulatePoseRef.current(active.id, active.initial, {
              dragging: false,
              commitTopology: true,
            });
          } else {
            suppressHistoryRef.current = true;
            applyObjectPose(active.id, active.initial);
            historyPastRef.current.pop();
            syncHistoryCounts();
          }
        } else if (simActiveRef.current) {
          simManipulatePoseRef.current(active.id, active.last, {
            dragging: false,
            commitTopology: true,
          });
        }
        suppressHistoryRef.current = false;
      }
    };
    const onGizmoKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !gizmoDrag) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      finishGizmoDrag(true);
    };

    const onDown = (event: PointerEvent) => {
      if (gizmoDrag) {
        event.preventDefault();
        event.stopImmediatePropagation();
        return;
      }
      if (event.button === 2) {
        setInference(null);
        rightPress = { x: event.clientX, y: event.clientY, moved: false };
        return;
      }
      if (event.button !== 0) return;
      if (sketchToolRef.current !== 'select') {
        sketchPress = { x: event.clientX, y: event.clientY, pointerId: event.pointerId };
        event.preventDefault();
        event.stopImmediatePropagation();
        return;
      }
      if (
        faceMateRef.current ||
        measurementRef.current ||
        simJointDraftRef.current ||
        femPickReqRef.current ||
        simForcePickReqRef.current
      ) {
        inspectionPress = { x: event.clientX, y: event.clientY };
        return;
      }
      if (showSolidRef.current && stlRef.current) return;
      const handle = pickGizmo(event);
      const activeId = selectedRef.current;
      const selectedObject = placementsRef.current.find(part => part.id === activeId);
      if (handle && selectedObject) {
        event.preventDefault();
        event.stopImmediatePropagation();
        const livePose = simActiveRef.current ? simGetLivePoseRef.current(selectedObject.id) : null;
        const base = livePose ?? selectedObject;
        const { x, y, z, rx, ry, rz } = base;
        const initial = { x, y, z, rx, ry, rz };
        const pose = { x, y, z, rx: rx ?? 0, ry: ry ?? 0, rz: rz ?? 0 };
        pointerToRay(event);
        const start = screenPoint(event).point;
        gizmoDrag = {
          id: selectedObject.id, pointerId: event.pointerId, initial, last: pose, start, moved: false,
          solve: selectionGizmo.beginDrag(handle, raycaster.ray, start, camera, pose),
        };
        controls.enabled = false;
        renderer.domElement.setPointerCapture(event.pointerId);
        renderer.domElement.style.cursor = 'grabbing';
        setHovered3d(null);
        setInference(null);
        return;
      }
      const id = pickObject(event)?.object.userData.id as string | undefined;
      if (!id) {
        setSelectedId(null);
        return;
      }
      event.stopImmediatePropagation();
      event.preventDefault();
      setSelectedId(id);
    };
    const onMove = (event: PointerEvent) => {
      const active = gizmoDrag;
      if (active) {
        if (event.pointerId !== active.pointerId) return;
        if (selectedRef.current !== active.id || !getActiveSelectedMesh() || faceMateRef.current || measurementRef.current) {
          finishGizmoDrag();
          return;
        }
        const { point } = screenPoint(event);
        if (!active.moved && point.distanceToSquared(active.start) < 4) return;
        if (!active.moved) {
          if (!simActiveRef.current) {
            pushUndoSnapshot(designRef.current);
            suppressHistoryRef.current = true;
          }
          active.moved = true;
        }
        pointerToRay(event);
        const patch = active.solve(raycaster.ray, point);
        if (patch) {
          const changed = (Object.keys(patch) as Array<keyof CadPose>).filter(key => patch[key] !== active.last[key]);
          if (changed.length) {
            active.last = { ...active.last, ...patch };
            const values = Object.fromEntries(changed.map(key => [
              key, active.last[key] === (active.initial[key] ?? 0) ? active.initial[key] : active.last[key],
            ]));
            if (!simActiveRef.current) applyObjectPose(active.id, values);
            else {
              simManipulatePoseRef.current(active.id, active.last, { dragging: true });
            }
          }
        }
        return;
      }
      if (rightPress && Math.hypot(event.clientX - rightPress.x, event.clientY - rightPress.y) >= 4) {
        rightPress.moved = true;
      }
      if (inspectionPress && Math.hypot(event.clientX - inspectionPress.x, event.clientY - inspectionPress.y) >= 4) {
        inspectionPress = null;
      }
      // Camera navigation has no hover target. Avoid raycasting every triangle,
      // projecting the selection handles, and rerendering the catalog tooltip
      // on each pointer move while OrbitControls owns the active gesture.
      if (controlsDragging || event.buttons !== 0) return;
      if (event.target !== renderer.domElement) return;
      if (sketchToolRef.current !== 'select') {
        pointerToRay(event);
        sketchPointerRef.current(raycaster.ray, undefined, false);
        renderer.domElement.style.cursor = 'crosshair';
        return;
      }
      const handle = pickGizmo(event);
      const hit = handle ? undefined : pickVisible(event);
      const candidate = handle ? null : inferAt(event, hit)?.candidate ?? null;
      setInference((current) => current && candidate && current.kind === candidate.kind &&
        current.screen.equals(candidate.screen) ? current : candidate);
      if (candidate) {
        setHovered3d(null);
        renderer.domElement.style.cursor = 'crosshair';
        return;
      }
      if (
        faceMateRef.current ||
        measurementRef.current ||
        simJointDraftRef.current ||
        femPickReqRef.current ||
        simForcePickReqRef.current
      ) {
        renderer.domElement.style.cursor = hit ? 'crosshair' : '';
        return;
      }
      if (showSolidRef.current && stlRef.current) {
        renderer.domElement.style.cursor = '';
        setHovered3d((prev) => (prev ? null : prev));
        return;
      }

      if (handle) {
        renderer.domElement.style.cursor = 'grab';
        setHovered3d(null);
        return;
      }
      const id = hit?.object.userData.id as string | undefined;
      if (!id) {
        renderer.domElement.style.cursor = '';
        setHovered3d((prev) => (prev ? null : prev));
        return;
      }

      const part = placementsRef.current.find((item) => item.id === id);
      if (!part) {
        renderer.domElement.style.cursor = '';
        setHovered3d((prev) => (prev ? null : prev));
        return;
      }

      renderer.domElement.style.cursor = 'pointer';
      const rect = renderer.domElement.getBoundingClientRect();
      const cx = Math.round(event.clientX - rect.left);
      const cy = Math.round(event.clientY - rect.top);
      const label = part.label;
      const sub = `X:${part.x} Y:${part.y} Z:${part.z} · 单击选中 / 右击操作`;
      setHovered3d((prev) => {
        if (
          prev &&
          prev.id === id &&
          prev.label === label &&
          prev.sub === sub &&
          Math.hypot(prev.cx - cx, prev.cy - cy) < 3
        ) {
          return prev;
        }
        return {
          id,
          label,
          sub,
          cx,
          cy,
          hole: part.hole,
        };
      });
    };
    const onUp = (event: PointerEvent) => {
      if (gizmoDrag) {
        if (event.pointerId === gizmoDrag.pointerId && event.button === 0) {
          onMove(event);
          finishGizmoDrag();
        }
        return;
      }
      if (event.button === 2) {
        const press = rightPress;
        rightPress = null;
        if (!press || press.moved || Math.hypot(event.clientX - press.x, event.clientY - press.y) >= 4 ||
            event.target !== renderer.domElement || faceMateRef.current || measurementRef.current ||
            sketchToolRef.current !== 'select' ||
            (showSolidRef.current && stlRef.current)) return;
        const id = pickObject(event)?.object.userData.id as string | undefined;
        if (id) {
          setSelectedId(id);
          openObjectMenu(id, event);
        }
        return;
      }
      if (event.button === 0) {
        const activeSketchPress = sketchPress;
        sketchPress = null;
        if (activeSketchPress) {
          if (activeSketchPress.pointerId === event.pointerId && event.target === renderer.domElement &&
              Math.hypot(event.clientX - activeSketchPress.x, event.clientY - activeSketchPress.y) < 4) {
            const hit = sketchToolRef.current === 'pull' && !sketchPull.current ? pickObject(event) : undefined;
            pointerToRay(event);
            sketchPointerRef.current(raycaster.ray, hit, true);
          }
          return;
        }
        const press = inspectionPress;
        inspectionPress = null;
        if (press && event.target === renderer.domElement &&
            Math.hypot(event.clientX - press.x, event.clientY - press.y) < 4) {
          if (measurementRef.current) {
            const surface = pickVisible(event);
            const inferred = inferAt(event, surface);
            const hit = inferred?.hit ?? surface;
            if (hit) {
              const sample = pickCadSurface(hit, !inferred && measurementRef.current.kind === 'circle' && measurementRef.current.snap);
              if (sample && inferred) sample.point = inferred.candidate.point;
              if (sample) setMeasurement(current => {
                if (!current) return null;
                const picks = current.picks.length === CAD_MEASUREMENTS[current.kind].count ? [] : current.picks;
                return { ...current, picks: [...picks, sample] };
              });
            }
          } else if (simJointDraftRef.current) {
            const hit = pickObject(event);
            sim.setJointDraft((current) => (current ? pickSimConnectorFeature(current, hit) : null));
          } else if (femPickReqRef.current) {
            const hit = pickVisible(event);
            const sample = hit ? pickCadSurface(hit, false) : null;
            if (sample) {
              const n = sample.normal.clone().normalize();
              setFemPickedSample({
                seq: ++femPickSeqRef.current,
                pointCad: [sample.point.x, sample.point.z, sample.point.y],
                normalCad: [n.x, n.z, n.y],
                partId: sample.id,
              });
            }
          } else if (simForcePickReqRef.current) {
            const reqId = simForcePickReqRef.current.forceId;
            const hit = pickObject(event) ?? pickVisible(event);
            const sample = hit ? pickCadSurface(hit, false) : null;
            if (sample && hit) {
              const n = sample.normal.clone().normalize();
              const normalCad: [number, number, number] = [n.x, n.z, n.y];
              const localThree = hit.object.worldToLocal(hit.point.clone());
              const localCadMm: [number, number, number] = [
                Math.round(localThree.x * 100) / 100,
                Math.round(localThree.z * 100) / 100,
                Math.round(localThree.y * 100) / 100,
              ];
              sim.updateSimCase((prev) => ({
                ...prev,
                forces: (prev.forces ?? []).map((f) => {
                  if (f.id !== reqId) return f;
                  const mag = Math.hypot(...f.force) || 5;
                  return {
                    ...f,
                    partId: sample.id && placementsRef.current.some((p) => p.id === sample.id && !p.hole)
                      ? sample.id
                      : f.partId,
                    space: 'world',
                    localPointMm: localCadMm,
                    force: [
                      Math.round(-normalCad[0] * mag * 100) / 100,
                      Math.round(-normalCad[1] * mag * 100) / 100,
                      Math.round(-normalCad[2] * mag * 100) / 100,
                    ],
                  };
                }),
              }));
              setSimForcePickReq(null);
              setStatus('已在 3D 模型表面设置施力点与法向推力方向。');
            }
          } else if (faceMateRef.current) {
            const hit = pickObject(event);
            if (faceMateRef.current.mode === 'axis') {
              setFaceMate(current => current ? pickAxisRim(current, hit) : null);
            } else {
              const mesh = hit?.object as THREE.Mesh | undefined;
              const face = mesh?.userData.faceMateReady && hit?.faceIndex != null
                ? selectMateFace(mesh, hit.faceIndex) : null;
              setFaceMate(current => {
                if (!current) return null;
                if (!face) return { ...current, message: '请选择已生成的平面。' };
                if (current.faces.length === 2) return { ...current, faces: [face], message: undefined };
                if (current.faces[0]?.id === face.id) return { ...current, message: '目标面须来自另一个对象。' };
                return { ...current, faces: [...current.faces, face], message: undefined };
              });
            }
          }
        }
        renderer.domElement.style.cursor = '';
      }
    };
    const onCancel = (event: PointerEvent) => {
      if (event.pointerId === gizmoDrag?.pointerId) finishGizmoDrag();
      rightPress = null;
      inspectionPress = null;
      sketchPress = null;
      controlsDragging = false;
      renderer.domElement.style.cursor = '';
    };
    const onDoubleClick = (event: MouseEvent) => {
      if (faceMateRef.current || measurementRef.current || sketchToolRef.current !== 'select' ||
          (showSolidRef.current && stlRef.current) || pickGizmo(event)) return;
      const id = pickObject(event)?.object.userData.id as string | undefined;
      if (id) editPartRef.current(id);
    };
    const onLeave = () => {
      setInference(null);
      setSketchOutline(current => current.length ? [] : current);
      if (!gizmoDrag) {
        renderer.domElement.style.cursor = '';
        setHovered3d(null);
      }
    };

    renderer.domElement.addEventListener('pointerdown', onDown, true);
    renderer.domElement.addEventListener('pointerleave', onLeave);
    renderer.domElement.addEventListener('dblclick', onDoubleClick);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp, true);
    window.addEventListener('pointercancel', onCancel);
    window.addEventListener('keydown', onGizmoKey, true);
    syncRef.current();

    return () => {
      frames.dispose();
      invalidateViewportRef.current = null;
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost, false);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored, false);
      observer.disconnect();
      renderer.domElement.removeEventListener('pointerdown', onDown, true);
      renderer.domElement.removeEventListener('pointerleave', onLeave);
      renderer.domElement.removeEventListener('dblclick', onDoubleClick);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp, true);
      window.removeEventListener('pointercancel', onCancel);
      window.removeEventListener('keydown', onGizmoKey, true);
      finishGizmoDrag();
      controls.removeEventListener('start', onControlsStart);
      controls.removeEventListener('end', onControlsEnd);
      controls.dispose();
      selectionGizmo.dispose();
      selectedMeshRef.current = null;
      proxy.children.forEach(disposeCadMesh);
      if (solidRef.current) disposeCadMesh(solidRef.current);
      solidRef.current = null;
      solidSourceRef.current = null;
      renderer.dispose();
      if (renderer.domElement.parentNode === host) {
        host.removeChild(renderer.domElement);
      }
      rendererRef.current = null;
      envGroupRef.current = null;
      sceneRef.current = null;
    };
  }, []);

  useEffect(() => {
    const scheme = getOpenScadColorScheme(colorSchemeId);
    rendererRef.current?.setClearColor(scheme.background, 1);
    const env = envGroupRef.current;
    if (env) {
      env.position.y=robotStage ? -11.2 : 0;
      env.visible = showWorkGrid;
      const oldGrid = env.getObjectByName('__oscad_grid');
      if (oldGrid) {
        env.remove(oldGrid);
        disposeCadMesh(oldGrid);
      } else if (env.children[0] instanceof THREE.GridHelper) {
        const g0 = env.children[0];
        env.remove(g0);
        disposeCadMesh(g0);
      }
      const nextGrid = new THREE.GridHelper(240, 24, scheme.gridMajor, scheme.gridMinor);
      nextGrid.name = '__oscad_grid';
      env.add(nextGrid);
    }
    const solid = solidRef.current;
    if (solid && solid.material instanceof THREE.MeshStandardMaterial) {
      solid.material.color.setHex(scheme.solidColor);
      solid.material.wireframe = wireframe;
      solid.material.polygonOffset = showEdges;
      solid.material.needsUpdate = true;
      const existingEdges = solid.getObjectByName('__oscad_edges');
      if (existingEdges) {
        solid.remove(existingEdges);
        disposeCadMesh(existingEdges);
      }
      if (showEdges && !wireframe && canBuildSafeEdges(solid.geometry)) {
        const edges = new THREE.LineSegments(
          new THREE.EdgesGeometry(solid.geometry, 24),
          new THREE.LineBasicMaterial({ color: scheme.edgeColor, transparent: true, opacity: 0.55 })
        );
        edges.name = '__oscad_edges';
        solid.add(edges);
      }
    }
    invalidateViewportRef.current?.();
  }, [colorSchemeId, darkViewport, showWorkGrid, showEdges, wireframe, robotStage]);

  useEffect(() => {
    const camera = cameraRef.current;
    const controls = controlsRef.current;
    if (!camera || !controls) return;
    const targetFov = orthographic ? 3 : 42;
    if (Math.abs(camera.fov - targetFov) < 0.01) return;
    const oldFovRad = THREE.MathUtils.degToRad(camera.fov / 2);
    const newFovRad = THREE.MathUtils.degToRad(targetFov / 2);
    const ratio = Math.tan(oldFovRad) / Math.tan(newFovRad);
    const offset = camera.position.clone().sub(controls.target).multiplyScalar(ratio);
    camera.fov = targetFov;
    camera.near = orthographic ? 1 : 0.1;
    camera.far = orthographic ? 40000 : 4000;
    camera.position.copy(controls.target).add(offset);
    camera.updateProjectionMatrix();
    controls.update();
    invalidateViewportRef.current?.();
  }, [orthographic]);

  const fitPending=useRef(false);
  const syncMeshes = () => {
    const proxy = proxyRef.current;
    const scene = sceneRef.current;
    if (!proxy || !scene) return;
    const existing = new Map(proxy.children.map(child => [child.userData.id, child]));
    const current = selectedRef.current;
    const hideProxy = showSolidRef.current && Boolean(stlRef.current);
    selectedMeshRef.current = null;
    // Keep geometry and its selection outline when only an object's pose changes.
    const syncObject = (object: ScadPlacement, key: string, stl: ArrayBuffer | null, build: () => THREE.Mesh) => {
      const previous = existing.get(object.id);
      existing.delete(object.id);
      let mesh: THREE.Mesh;
      if (previous instanceof THREE.Mesh && previous.userData.renderKey === key && previous.userData.renderStl === stl) {
        mesh = previous;
        setWorkplanePose(mesh, object);
      } else {
        if (previous) { proxy.remove(previous); disposeCadMesh(previous); }
        mesh = build();
        mesh.userData.renderKey = key;
        mesh.userData.renderStl = stl;
        proxy.add(mesh);
      }
      if (object.id === current) selectedMeshRef.current = mesh;
    };
    const hiddenIds = new Set(
      placementsRef.current.filter((part) => part.hidden).map((part) => part.id)
    );
    if (!hideProxy) {
      for (const part of placementsRef.current) {
        if (part.hidden) continue;
        const cached = getCachedPartStl(part.source, part.call, customPartsRef.current);
        if (!cached) continue;
        const selected = part.id === current;
        const key = JSON.stringify([part.call, part.color, part.hole, selected]);
        syncObject(part, key, cached, () => buildPartMesh(part, selected, cached));
      }
    }
    if (simRenderGroupRef.current) {
      for (const child of simRenderGroupRef.current.children) {
        if (typeof child.userData?.id === 'string') {
          child.visible = !hiddenIds.has(child.userData.id);
        }
      }
    }
    for (const mesh of existing.values()) {
      proxy.remove(mesh);
      disposeCadMesh(mesh);
    }
    const visiblePlacementCount = placementsRef.current.length - hiddenIds.size;
    if (
      fitPending.current &&
      !hideProxy &&
      visiblePlacementCount > 0 &&
      proxy.children.length === visiblePlacementCount &&
      cameraRef.current &&
      controlsRef.current
    ) {
      fitPending.current = false;
      if (!simActiveRef.current) fitSolidView(cameraRef.current, controlsRef.current, proxy);
    }
    const solidSource = stlRef.current;
    if (solidSourceRef.current !== solidSource) {
      if (solidRef.current) {
        scene.remove(solidRef.current);
        disposeCadMesh(solidRef.current);
      }
      const scheme = getOpenScadColorScheme(colorSchemeId);
      solidRef.current = solidSource
        ? makeSolidMesh(solidSource, scheme.solidColor, scheme.edgeColor, showEdges, wireframe)
        : null;
      solidSourceRef.current = solidSource;
      if (solidRef.current) scene.add(solidRef.current);
    }
    const solid = solidRef.current;
    proxy.visible = !hideProxy && !simRenderGroupRef.current && !femOverlayGroupRef.current;
    if (solid) solid.visible = hideProxy && !simRenderGroupRef.current && !femOverlayGroupRef.current;
    const clipping = sectionPlaneRef.current ? [sectionPlaneRef.current] : null;
    const applyClipping = (object: THREE.Object3D) => {
      const material = (object as THREE.Mesh | THREE.Line).material;
      if (material) for (const item of Array.isArray(material) ? material : [material]) item.clippingPlanes = clipping;
    };
    proxy.traverse(applyClipping);
    solid?.traverse(applyClipping);
    invalidateViewportRef.current?.();
  };
  syncRef.current = syncMeshes;

  useEffect(() => {
    syncMeshes();
  }, [placements, customParts, selectedId, partMeshTick, showSolid, stl, sectionPlane]);

  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene || sketchOutline.length < 2) return;
    const geometry = new THREE.BufferGeometry().setFromPoints(sketchOutline);
    const material = new THREE.LineBasicMaterial({ color: 0x0ea5e9, depthTest: false });
    const outline = new THREE.Line(geometry, material);
    outline.renderOrder = 10;
    scene.add(outline);
    invalidateViewportRef.current?.();
    return () => {
      scene.remove(outline);
      geometry.dispose();
      material.dispose();
      invalidateViewportRef.current?.();
    };
  }, [sketchOutline]);

  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene || !guides.length) return;
    const group = new THREE.Group();
    const material = new THREE.LineDashedMaterial({ color: 0x7c3aed, dashSize: 3, gapSize: 1.5, depthTest: false });
    for (const guide of guides) {
      const points = [-120, 120].map((along) => guide.axis === 'x'
        ? new THREE.Vector3(guide.at, .12, along) : new THREE.Vector3(along, .12, guide.at));
      const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(points), material);
      line.computeLineDistances();
      group.add(line);
    }
    scene.add(group);
    invalidateViewportRef.current?.();
    return () => {
      scene.remove(group);
      group.children.forEach((child) => (child as THREE.Line).geometry.dispose());
      material.dispose();
      invalidateViewportRef.current?.();
    };
  }, [guides]);

  useEffect(() => {
    const scene = sceneRef.current;
    invalidateViewportRef.current?.();
    if (!scene || (!measurement && !faceMate)) return;
    const overlays = new THREE.Group();
    const line = (points: THREE.Vector3[], color: number) => {
      overlays.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(points),
        new THREE.LineBasicMaterial({ color, depthTest: false, depthWrite: false })));
    };
    const markers = (points: THREE.Vector3[], color: number) => {
      if (!points.length) return;
      const pointsObject = new THREE.Points(new THREE.BufferGeometry().setFromPoints(points),
        new THREE.PointsMaterial({ color, size: 8, sizeAttenuation: false, depthTest: false, depthWrite: false }));
      pointsObject.renderOrder = 2;
      overlays.add(pointsObject);
    };
    if (measurement) {
      const points = measurement.picks.map(({ point }) => point);
      markers(points, 0xffb42e);
      if (points.length >= 2 && measurement.kind !== 'circle') line(points, 0xe27a14);
      if (measurement.kind === 'circle' && points.length === 3) {
        const circle = circleFromPoints(points[0], points[1], points[2]);
        if (circle) line(circleOutline(circle, points[0]), 0xe27a14);
      }
    }
    faceMate?.faces.forEach((face, i) => {
      const color = i === 0 ? 0x30a9ff : 0xff932f;
      if (face.rim && face.radius !== undefined) {
        line(face.rim, color);
        line([face.center.clone().addScaledVector(face.normal, -face.radius),
          face.center.clone().addScaledVector(face.normal, face.radius)], color);
        markers([face.center], color);
        return;
      }
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(face.triangles, 3));
      const material = new THREE.MeshBasicMaterial({
        color, side: THREE.DoubleSide,
        transparent: true, opacity: .72, depthWrite: false,
        polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
      });
      overlays.add(new THREE.Mesh(geometry, material));
    });
    if (faceMate?.axisPicks.length) {
      markers(faceMate.axisPicks.map(({ point }) => point), faceMate.faces.length ? 0xff932f : 0x30a9ff);
    }
    const moving = faceMate?.faces[0];
    const movingMesh = moving && proxyRef.current?.children.find(mesh => mesh.userData.id === moving.id) as THREE.Mesh | undefined;
    if (movingMesh && mateSolution) {
      const ghost = new THREE.Mesh(movingMesh.geometry.clone(), new THREE.MeshBasicMaterial({
        color: 0x18be86, transparent: true, opacity: .42, depthWrite: false,
      }));
      ghost.position.copy(mateSolution.position);
      ghost.quaternion.copy(mateSolution.orientation);
      overlays.add(ghost);
    }
    scene.add(overlays);
    return () => {
      scene.remove(overlays);
      invalidateViewportRef.current?.();
      disposeCadMesh(overlays);
    };
  }, [faceMate, mateSolution, measurement]);

  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;
    const clearOverlay = () => {
      if (femOverlayGroupRef.current) {
        scene.remove(femOverlayGroupRef.current);
        femOverlayGroupRef.current.traverse((node) => {
          const m = node as THREE.Mesh;
          m.geometry?.dispose();
          if (Array.isArray(m.material)) m.material.forEach((mat) => mat.dispose());
          else m.material?.dispose();
        });
        femOverlayGroupRef.current = null;
      }
    };
    clearOverlay();
    let cancelled = false;
    if (showFem && femOverlay?.result && !femPickReq && !sim.isSimActive) {
      const targetOverlay = femOverlay;
      void import('./femViewportOverlay').then(({ buildFemViewportOverlayGroup }) => {
        if (cancelled) return;
        const grp = buildFemViewportOverlayGroup(targetOverlay);
        scene.add(grp);
        femOverlayGroupRef.current = grp;
        syncRef.current();
      });
    } else {
      syncRef.current();
    }
    return () => {
      cancelled = true;
      clearOverlay();
      syncRef.current();
    };
  }, [showFem, femOverlay, femPickReq, sim.isSimActive]);

  // A script may describe an entire assembly far beyond the default 30mm part.
  // Reframe only a new compiled mesh, preserving user navigation on normal rerenders.
  useEffect(() => {
    if (stl && solidRef.current && cameraRef.current && controlsRef.current) {
      fitSolidView(cameraRef.current, controlsRef.current, solidRef.current);
    }
  }, [stl]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (draft || objectMenu || (event.target as HTMLElement | null)?.closest?.('[role="dialog"], [data-testid="cad-fem-panel"]')) return;
      if (faceMate || measurement || sim.jointDraft || femPickReq || simForcePickReq) {
        if (event.key === 'Escape') {
          setFaceMate(null);
          setMeasurement(null);
          sim.setJointDraft(null);
          setFemPickReq(null);
          setSimForcePickReq(null);
        }
        return;
      }
      if (sketchToolRef.current !== 'select' && event.key === 'Escape') {
        setSketchMode('select');
        return;
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'o' && !event.shiftKey) {
        event.preventDefault();
        void openProjectUnified();
        return;
      }
      if (event.key === 'F5' || event.key === 'F6') {
        event.preventDefault();
        void renderSolid();
        return;
      }
      const tag = (event.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if ((event.target as HTMLElement | null)?.closest?.('.monaco-editor')) return;
      if ((event.ctrlKey || event.metaKey) && !event.altKey) {
        const lower = event.key.toLowerCase();
        if (lower === 'z' && !event.shiftKey) {
          event.preventDefault();
          undoDesign();
          return;
        }
        if (lower === 'y' || (lower === 'z' && event.shiftKey)) {
          event.preventDefault();
          redoDesign();
          return;
        }
      }
      if (event.key === 'Delete' || event.key === 'Backspace') {
        event.preventDefault();
        removeSelected();
      } else if (event.key === 'Escape') {
        setSelectedId(null);
      } else if (event.key === 'Enter' && selectedPart) {
        event.preventDefault();
        openDraft(
          selectedPart.file,
          selectedPart.label,
          selectedPart.source,
          selectedPart.hole,
          selectedPart
        );
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [draft, objectMenu, faceMate, measurement, selectedId, placements, selectedPart]);

  const applyFaceMate = () => {
    if (!faceMate || !mateSolution) return;
    const id = faceMate.faces[0].id;
    const name = objectLabel(id);
    applyObjectPose(id, mateSolution.pose);
    setSelectedId(id);
    setFaceMate(null);
    setStatus(`已应用「${name}」的${faceMate.mode === 'axis' ? '同轴配合' : '面配合'}。`);
  };

  const updateSelectedPart = (patch: Partial<ScadPlacement>) => {
    if (!selectedId) return;
    if (sim.isSimActive && Object.keys(patch).every(key => ['x', 'y', 'z', 'rx', 'ry', 'rz'].includes(key))) {
      sim.manipulatePartPose(selectedId, patch, { dragging: false, commitTopology: true });
      return;
    }
    setPlacements((prev) =>
      prev.map((part) => (part.id === selectedId ? { ...part, ...patch } : part))
    );
  };

  const removeSelected = () => {
    if (!selectedId) return;
    setPlacements((prev) => prev.filter((part) => part.id !== selectedId));
    setSelectedId(null);
  };

  const cancelActiveSolidRender = async (): Promise<void> => {
    const jobId = renderJobIdRef.current;
    renderAbortRef.current?.abort();
    renderAbortRef.current = null;
    pendingRenderRef.current = null;
    pendingRenderCodeRef.current = '';
    setRendering(false);
    setRenderElapsedSec(0);
    await cancelAllActiveCadRenders(jobId || undefined);
    setStatus('已取消三维渲染任务');
    appendConsole('已取消当前三维布尔渲染任务。', 'warn');
  };

  const renderSolid = (overrideCode?: string, animTime?: number): Promise<ArrayBuffer | null> => {
    if (pendingRenderRef.current && !overrideCode && animTime === undefined) return pendingRenderRef.current;
    const baseCode = overrideCode ?? compileInput.code;
    const files = compileInput.files;
    if (!baseCode) {
      setStatus('先输入 OpenSCAD 脚本或放一个实心零件。');
      return Promise.resolve(null);
    }
    const effectiveT = animTime !== undefined ? animTime : showAnimBar ? animT : undefined;
    const code = effectiveT !== undefined ? `$t = ${Number(effectiveT.toFixed(4))};\n${baseCode}` : baseCode;

    const complexity = estimateScadComplexity(code);
    if (complexity.level === 'L4' && complexity.warning) {
      appendConsole(`[负载预估 ${complexity.level}] ${complexity.warning}`, 'warn');
    }

    renderAbortRef.current?.abort();
    const abortCtrl = new AbortController();
    renderAbortRef.current = abortCtrl;
    const jobId = `solid-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    renderJobIdRef.current = jobId;

    setRendering(true);
    setRenderElapsedSec(0);
    setLastCompileError('');
    setStatus('正在编译渲染三维几何体…（可随时点击“取消”中止）');
    pendingRenderCodeRef.current = code.trim();

    const startedAt = Date.now();
    const progressTimer = window.setInterval(() => {
      const sec = Math.max(1, Math.round((Date.now() - startedAt) / 1000));
      setRenderElapsedSec(sec);
      if (sec >= 2) {
        void getNativeRenderProgress(jobId).then((prog) => {
          if (prog?.running && renderJobIdRef.current === jobId) {
            const memTxt = prog.peakMemoryMB > 0 ? ` · 引擎内存 ${prog.peakMemoryMB} MB` : '';
            setStatus(`${prog.stage || '正在计算布尔几何…'} (${sec}s${memTxt})`);
          }
        });
      }
    }, 1000);

    const pending = renderScadToStl(code, files, { jobId, signal: abortCtrl.signal })
      .then(async (result) => {
        if (pendingRenderRef.current !== pending || abortCtrl.signal.aborted) return null;
        // Parse STL in Web Worker off main thread before triggering Three.js syncMeshes
        const parsedArrays = await parseStlOffMainThread(
          result.stl,
          deviceProfile.maxDisplayTriangles
        );
        if (pendingRenderRef.current !== pending || abortCtrl.signal.aborted) return null;
        preParsedStlCache.set(result.stl, parsedArrays);
        if (parsedArrays.telemetry !== undefined) {
          cacheStlTelemetry(result.stl, parsedArrays.telemetry);
        }

        setStl(result.stl);
        stlRef.current = result.stl;
        setShowSolid(true);
        setLastCompileError('');
        const telemetry = analyzeStlTelemetry(result.stl);
        const triCount = parsedArrays.totalTriangles || telemetry?.triangles || 0;
        const backendLabel = result.backend || 'OpenSCAD';
        const timeStr = result.elapsedMs !== undefined ? `${result.elapsedMs} ms` : '';
        const memStr = result.peakMemoryMB ? ` · 峰值 ${result.peakMemoryMB} MB` : '';
        if (result.log) {
          appendConsole(result.log, /error/i.test(result.log) ? 'error' : 'warn');
        }
        if (parsedArrays.decimated) {
          appendConsole(
            `[视口预算保护] 模型共 ${triCount.toLocaleString()} 三角面，视口已按 1/${parsedArrays.stride} 采样显示 ${parsedArrays.displayedTriangles.toLocaleString()} 面以保障流畅帧率；导出 STL/3MF 文件仍保留完整精度。`,
            'warn'
          );
        } else if (showEdges && triCount > deviceProfile.maxEdgeTriangles) {
          appendConsole(
            `[视口流畅保护] 模型共 ${triCount.toLocaleString()} 三角面（超过 ${deviceProfile.maxEdgeTriangles.toLocaleString()} 边线预算），已自动跳过边线网格叠加。`,
            'info'
          );
        }
        appendConsole(
          `[${backendLabel}] 渲染完成 ${timeStr}${memStr}${telemetry ? ` · ${triCount} 三角面 · ${telemetry.sizeMm.x}×${telemetry.sizeMm.y}×${telemetry.sizeMm.z} mm` : ''}`,
          'info'
        );
        setStatus(
          result.log
            ? `渲染完成 (${timeStr})，控制台有提示信息`
            : `渲染完成 (${timeStr}${triCount ? ` · ${triCount} 面` : ''})`
        );
        return result.stl;
      })
      .catch((error) => {
        if (
          abortCtrl.signal.aborted ||
          (error instanceof DOMException && error.name === 'AbortError')
        ) {
          return null;
        }
        const msg = errorMessage(error, '渲染');
        const detail = error instanceof Error ? error.message : msg;
        if (pendingRenderRef.current === pending) {
          setStatus(msg);
          setLastCompileError(detail);
          appendConsole(detail, 'error');
        }
        return null;
      })
      .finally(() => {
        window.clearInterval(progressTimer);
        if (pendingRenderRef.current !== pending) return;
        pendingRenderRef.current = null;
        pendingRenderCodeRef.current = '';
        renderAbortRef.current = null;
        setRendering(false);
        setRenderElapsedSec(0);
      });
    pendingRenderRef.current = pending;
    return pending;
  };

  const customizerParams = useMemo(() => parseOpenScadCustomizer(source), [source]);
  const customizerDebounceRef = useRef<number | null>(null);
  const handleCustomizerChange = (param: CustomizerParam, value: string | number | boolean) => {
    const nextCode = updateOpenScadCustomizerValue(source, param, value);
    if (nextCode === source) return;
    setScript(nextCode);
    setDirty(true);
    if (autoPreview) {
      if (customizerDebounceRef.current) window.clearTimeout(customizerDebounceRef.current);
      customizerDebounceRef.current = window.setTimeout(() => {
        void renderSolid(nextCode);
      }, 280);
    }
  };

  // Animation $t playback loop (sequential async loop: awaits each frame compile before advancing, zero side effects inside state updater)
  const animTRef = useRef(animT);
  animTRef.current = animT;
  const renderSolidAnimRef = useRef(renderSolid);
  renderSolidAnimRef.current = renderSolid;
  useEffect(() => {
    if (!showAnimBar || !animPlaying) return;
    let cancelled = false;
    let timeoutId: number | null = null;
    const intervalMs = Math.max(80, Math.round(1000 / Math.max(1, animFps)));
    const step = 1 / Math.max(2, animSteps);

    const tick = async () => {
      if (cancelled) return;
      const t0 = performance.now();
      const next = animTRef.current + step;
      const wrapped = next >= 1 ? 0 : Number(next.toFixed(4));
      animTRef.current = wrapped;
      setAnimT(wrapped);
      try {
        await renderSolidAnimRef.current(undefined, wrapped);
      } catch {
        // renderSolid logs errors internally
      }
      if (cancelled) return;
      const elapsed = performance.now() - t0;
      const waitMs = Math.max(16, Math.round(intervalMs - elapsed));
      timeoutId = window.setTimeout(() => {
        void tick();
      }, waitMs);
    };

    timeoutId = window.setTimeout(() => {
      void tick();
    }, intervalMs);
    return () => {
      cancelled = true;
      if (timeoutId !== null) window.clearTimeout(timeoutId);
    };
  }, [showAnimBar, animPlaying, animFps, animSteps]);

  // Helper to collect colored multi-part inputs when exporting GLB/glTF/USDZ in assembly mode
  const collectExportGeometry = async (): Promise<ArrayBuffer | ColoredMeshInput[] | null> => {
    if (!showSolid && placements.length > 0 && !script?.trim()) {
      const uniqueMissing = new Map<string, ScadPlacement>();
      for (const part of placements) {
        if (part.hole || getCachedPartStl(part.source, part.call, customParts)) continue;
        const sig = `${part.source}\0${part.call}`;
        if (!uniqueMissing.has(sig)) uniqueMissing.set(sig, part);
      }
      if (uniqueMissing.size > 0) {
        const q = [...uniqueMissing.values()];
        let cur = 0;
        await Promise.all(
          Array.from({ length: Math.min(4, q.length) }, async () => {
            while (cur < q.length) {
              const p = q[cur++];
              try {
                await renderPartPreviewStl(p.source, p.call, customParts);
              } catch {
                // handled below if cache still empty
              }
            }
          })
        );
      }
      const items: ColoredMeshInput[] = [];
      for (const part of placements) {
        if (part.hole) continue;
        const partStl = getCachedPartStl(part.source, part.call, customParts);
        if (partStl) {
          items.push({
            name: part.label,
            stl: partStl,
            color: part.color || colorScheme.solidHex,
            position: [part.x, part.y, part.z],
            rotationDeg: [part.rx ?? 0, part.ry ?? 0, part.rz ?? 0],
          });
        }
      }
      if (items.length > 0 && placements.every((p) => !p.hole)) {
        return items;
      }
    }
    return stlRef.current ?? (await renderSolid());
  };

  const openAiGenerator = (mode: ScadAiMode = 'scene', promptText = '') => {
    setAiInitialMode(mode);
    setAiInitialPrompt(promptText);
    setShowAiGenerator(true);
  };

  const handleApplyAiMasterScript = (code: string) => {
    const clean = code.trim();
    if (!clean) return;
    importScadSourceAsComponent(clean, 'ai_model.scad');
  };

  const handleOpenAiGeneratedPart = (code: string) => {
    const clean = code.trim();
    if (!clean) return;
    const parsed = parseModule(clean);
    if (parsed) {
      const fileName = `${parsed.name.replace(/[^\w\-]/g, '_') || 'ai_part'}.scad`;
      openDraft(fileName, parsed.name, clean + '\n', false);
      setStatus(`已载入 AI 生成的参数零件「${parsed.name}」，可调滑块后插入工作区`);
      return;
    }
    const wrapped = `module ai_generated_part(scale_k = 1) {\n  scale([scale_k, scale_k, scale_k]) {\n${clean
      .split('\n')
      .map((line) => `    ${line}`)
      .join('\n')}\n  }\n}\n`;
    openDraft('ai_generated_part.scad', 'AI 生成零件', wrapped, false);
    setStatus('已将 AI 生成的模型封装为参数零件，正在实时 3D 预览');
  };

  const undoDesign = () => {
    const prevSnap = historyPastRef.current.pop();
    if (!prevSnap) return;
    setSketchMode('select');
    historyFutureRef.current = [...historyFutureRef.current, cloneDesignSnapshot(designRef.current)];
    syncHistoryCounts();
    suppressHistoryRef.current = true;
    commitDesignState(prevSnap);
    suppressHistoryRef.current = false;
    setStl(null);
    stlRef.current = null;
    setShowSolid(false);
    setSelectedId((cur) =>
      cur && prevSnap.placements.some((p) => p.id === cur) ? cur : null
    );
    setStatus('已撤销上一步操作 (Ctrl+Z)');
  };

  const redoDesign = () => {
    const nextSnap = historyFutureRef.current.pop();
    if (!nextSnap) return;
    setSketchMode('select');
    historyPastRef.current = [...historyPastRef.current, cloneDesignSnapshot(designRef.current)];
    syncHistoryCounts();
    suppressHistoryRef.current = true;
    commitDesignState(nextSnap);
    suppressHistoryRef.current = false;
    setStl(null);
    stlRef.current = null;
    setShowSolid(false);
    setSelectedId((cur) =>
      cur && nextSnap.placements.some((p) => p.id === cur) ? cur : null
    );
    setStatus('已重做操作 (Ctrl+Y)');
  };

  const [alignTargetId, setAlignTargetId] = useState('');
  const alignSelected = (kind: 'origin' | 'ground' | 'x' | 'y' | 'z' | 'xyz') => {
    if (!selectedPart) return;
    const target = placements.find((p) => p.id === alignTargetId && p.id !== selectedPart.id);
    const patch: Partial<ScadPlacement> = {};
    if (kind === 'origin') { patch.x = 0; patch.y = 0; }
    else if (kind === 'ground') { patch.z = Math.round((placementSize(selectedPart.call).h / 2) * 10) / 10; }
    else {
      if (!target) { setStatus('请先在下拉框选择对齐目标元件'); return; }
      if (kind === 'x' || kind === 'xyz') patch.x = target.x;
      if (kind === 'y' || kind === 'xyz') patch.y = target.y;
      if (kind === 'z' || kind === 'xyz') patch.z = target.z;
    }
    updateSelectedPart(patch);
    setShowSolid(false);
    setStl(null);
    setStatus('已对齐「' + selectedPart.label + '」');
  };

  const handleMirrorSelected = async (axis: 'x' | 'y') => {
    if (!selectedPart) return;
    const { mirrorPlacement } = await import('./cadOperations');
    const nextId = `p${Date.now().toString(36)}${placements.length + 1}`;
    const mirrored = mirrorPlacement(selectedPart, axis, nextId);
    setPlacements((prev) => [...prev, mirrored]);
    setSelectedId(mirrored.id);
    setShowSolid(false);
    setStl(null);
    setStatus(`已沿 ${axis.toUpperCase()} 轴生成对称镜像件「${mirrored.label}」`);
  };

  const handleLinearArraySelected = async () => {
    if (!selectedPart) return;
    const { createLinearArrayPlacements } = await import('./cadOperations');
    const stamp = Date.now().toString(36);
    const copies = createLinearArrayPlacements(
      selectedPart,
      { countX: arrayCountX, countY: arrayCountY, stepX: arrayStepX, stepY: arrayStepY },
      (idx) => `p${stamp}_${placements.length + idx}`
    );
    if (!copies.length) {
      setStatus('线性阵列行列数至少有一项大于 1');
      return;
    }
    setPlacements((prev) => [...prev, ...copies]);
    setShowSolid(false);
    setStl(null);
    setStatus(`已生成 ${arrayCountX}×${arrayCountY} 线性阵列（新增 ${copies.length} 个构件）`);
  };

  const handleCircularArraySelected = async () => {
    if (!selectedPart) return;
    const { createCircularArrayPlacements } = await import('./cadOperations');
    const stamp = Date.now().toString(36);
    const copies = createCircularArrayPlacements(
      selectedPart,
      { totalCount: polarCount, radiusMm: polarRadius, rotateItems: true },
      (idx) => `p${stamp}_c${placements.length + idx}`
    );
    if (!copies.length) return;
    setPlacements((prev) => [...prev, ...copies]);
    setShowSolid(false);
    setStl(null);
    setStatus(`已生成 ${polarCount} 等分圆周阵列（半径 ${polarRadius}mm，新增 ${copies.length} 个构件）`);
  };

  const handleAutoLayoutBuildPlate = async () => {
    if (!placements.length) return;
    const { arrangePlacementsOnBuildPlate } = await import('./cadOperations');
    const arranged = arrangePlacementsOnBuildPlate(placements, 12);
    setPlacements(arranged);
    setShowSolid(false);
    setStl(null);
    setStatus(`已将 ${arranged.length} 个场景构件自动居中平铺排版至打印热床`);
  };

  const handleInsertAssemblyTemplate = async () => {
    const tpl = CAD_ASSEMBLY_TEMPLATES.find((t) => t.id === selectedAssemblyId);
    if (!tpl) return;
    const { instantiateAssemblyTemplate } = await import('./cadOperations');
    const stamp = Date.now().toString(36);
    const offsetX = placements.length > 0 ? 56 : 0;
    const items = instantiateAssemblyTemplate(
      tpl,
      (idx) => `p${stamp}_asm${placements.length + idx}`,
      { x: offsetX, y: 0 }
    );
    if (!items.length) return;
    setPlacements((prev) => [...prev, ...items]);
    setSelectedId(items[0].id);
    setShowSolid(false);
    setStl(null);
    setStatus(`已追加子装配体「${tpl.title}」（共 ${items.length} 个参数化构件）`);
  };

  const downloadStl = async () => {
    const contents = stlRef.current ?? (await renderSolid());
    if (!contents) return;
    const blob = new Blob([contents], { type: 'model/stl' });
    const safeName = (title || 'design').replace(/[\\/:*?"<>|]+/g, '_');
    const saved = await saveBlobToLocalFile(
      blob,
      `${safeName}.stl`,
      '3D 打印网格模型 (.stl)',
      'model/stl',
      ['.stl']
    );
    const message = `已导出 3D 模型文件 ${safeName}.stl`;
    if (saved) setStatus(message);
    if (document.documentElement.dataset.questCadLive === 'true') {
      window.dispatchEvent(new CustomEvent('m2:quest-cad-stl', { detail: { saved, message } }));
    }
  };

  const download3mf = async () => {
    const contents = stlRef.current ?? (await renderSolid());
    if (!contents) return;
    const safeName = (title || 'design').replace(/[\\/:*?"<>|]+/g, '_');
    const { stlTo3mfArchive } = await import('./cadExporters');
    const archive = stlTo3mfArchive(contents, title || 'ESP32 CAD Model');
    const blob = new Blob([new Uint8Array(archive)], {
      type: 'application/vnd.ms-package.3dmanufacturing-3dmodel+xml',
    });
    const saved = await saveBlobToLocalFile(
      blob,
      `${safeName}.3mf`,
      '3MF 切片工程包 (.3mf)',
      'model/3mf',
      ['.3mf']
    );
    if (saved) setStatus(`已导出现代切片格式 ${safeName}.3mf（含毫米单位与元数据）`);
  };

  const downloadObj = async () => {
    const contents = stlRef.current ?? (await renderSolid());
    if (!contents) return;
    const safeName = (title || 'design').replace(/[\\/:*?"<>|]+/g, '_');
    const { stlToObjText } = await import('./cadExporters');
    const objText = stlToObjText(contents, safeName);
    const blob = new Blob([objText], { type: 'text/plain;charset=utf-8' });
    const saved = await saveBlobToLocalFile(
      blob,
      `${safeName}.obj`,
      'Wavefront 网格模型 (.obj)',
      'text/plain',
      ['.obj']
    );
    if (saved) setStatus(`已导出通用三维网格 ${safeName}.obj`);
  };

  const exportStandaloneScadFile = async () => {
    const latestDesign = designRef.current;
    const safeName = (latestDesign.title || title || 'design').replace(/[\\/:*?"<>|]+/g, '_');
    const standaloneScad = convertDesignToStandaloneScad(latestDesign, {
      includeRoundtripMarkers: true,
    });
    const blob = new Blob([standaloneScad], { type: 'text/plain;charset=utf-8' });
    const saved = await saveBlobToLocalFile(
      blob,
      `${safeName}.scad`,
      'OpenSCAD 独立单文件脚本 (.scad)',
      'text/plain',
      ['.scad']
    );
    if (saved) {
      const msg = `已将当前设计导出为独立 OpenSCAD 文件 ${safeName}.scad（含 ${latestDesign.placements.length} 个可拆装对象）`;
      setStatus(msg);
      appendConsole(msg, 'info');
    }
  };

  const downloadScadProjectZip = async () => {
    const fullParts = new Map<string, string>();
    for (const part of customParts) fullParts.set(part.file, part.source);
    for (const placed of placements) fullParts.set(placed.file, placed.source);

    const mainCode = source.trim();
    const safeName = (title || 'design').replace(/[\\/:*?"<>|]+/g, '_');
    let libraries;
    try {
      libraries = await loadScadLibraryFiles([mainCode, ...fullParts.values()]);
    } catch (error) {
      setStatus(errorMessage(error, '加载建模库'));
      return;
    }
    const files = new Map(builtinPartFiles().map((file) => [file.path, file.source]));
    libraries.forEach((file) => files.set(file.path, file.source));
    for (const file of userScadFiles([...fullParts].map(([file, source]) => ({ file, source })))) {
      files.set(file.path, file.source);
    }
    files.set('main.scad', withBoslPreamble(mainCode, fullParts.values()));
    const zip = buildWokwiZipArchive([...files].map(([name, data]) => ({ name, data })));
    const saved = await saveBlobToLocalFile(
      new Blob([new Uint8Array(zip)], { type: 'application/zip' }),
      `${safeName}.scad.zip`,
      'OpenSCAD 多文件工程包 (.zip)',
      'application/zip',
      ['.zip']
    );
    if (saved) setStatus(`已导出 OpenSCAD 多文件工程包 ${safeName}.scad.zip`);
  };

  const downloadMainScad = async () => {
    await exportStandaloneScadFile();
  };

  const downloadGlb = async () => {
    const geom = await collectExportGeometry();
    if (!geom) return;
    const safeName = (title || 'design').replace(/[\\/:*?"<>|]+/g, '_');
    try {
      setStatus('正在生成 Binary glTF 2.0 (.glb)…');
      const { exportToGlb } = await import('./cadExporters');
      const glbBytes = await exportToGlb(geom, safeName, colorScheme.solidHex);
      const saved = await saveBlobToLocalFile(
        new Blob([new Uint8Array(glbBytes)], { type: 'model/gltf-binary' }),
        `${safeName}.glb`,
        'glTF 2.0 二进制 3D 模型 (.glb)',
        'model/gltf-binary',
        ['.glb']
      );
      if (saved) {
        const msg = `已导出 3D 源格式 ${safeName}.glb (${(glbBytes.byteLength / 1024).toFixed(1)} KB)`;
        setStatus(msg);
        appendConsole(msg, 'info');
      }
    } catch (err) {
      const msg = errorMessage(err, '导出 GLB');
      setStatus(msg);
      appendConsole(msg, 'error');
    }
  };

  const downloadGltf = async () => {
    const geom = await collectExportGeometry();
    if (!geom) return;
    const safeName = (title || 'design').replace(/[\\/:*?"<>|]+/g, '_');
    try {
      setStatus('正在生成 glTF 2.0 JSON (.gltf)…');
      const { exportToGltfText } = await import('./cadExporters');
      const gltfText = await exportToGltfText(geom, safeName, colorScheme.solidHex);
      const saved = await saveBlobToLocalFile(
        new Blob([gltfText], { type: 'model/gltf+json' }),
        `${safeName}.gltf`,
        'glTF 2.0 JSON 源格式 (.gltf)',
        'model/gltf+json',
        ['.gltf']
      );
      if (saved) {
        const msg = `已导出 glTF 2.0 源格式 ${safeName}.gltf`;
        setStatus(msg);
        appendConsole(msg, 'info');
      }
    } catch (err) {
      const msg = errorMessage(err, '导出 glTF');
      setStatus(msg);
      appendConsole(msg, 'error');
    }
  };

  const downloadUsdz = async () => {
    const geom = await collectExportGeometry();
    if (!geom) return;
    const safeName = (title || 'design').replace(/[\\/:*?"<>|]+/g, '_');
    try {
      setStatus('正在生成 USDZ (.usdz)…');
      const { exportToUsdz } = await import('./cadExporters');
      const bytes = await exportToUsdz(geom, safeName, colorScheme.solidHex);
      const saved = await saveBlobToLocalFile(
        new Blob([new Uint8Array(bytes)], { type: 'model/vnd.usdz+zip' }),
        `${safeName}.usdz`,
        'Universal Scene Description (.usdz)',
        'model/vnd.usdz+zip',
        ['.usdz']
      );
      if (saved) {
        const msg = `已导出 AR/3D 格式 ${safeName}.usdz`;
        setStatus(msg);
        appendConsole(msg, 'info');
      }
    } catch (err) {
      const msg = errorMessage(err, '导出 USDZ');
      setStatus(msg);
      appendConsole(msg, 'error');
    }
  };

  const downloadAsciiStl = async () => {
    const contents = stlRef.current ?? (await renderSolid());
    if (!contents) return;
    const safeName = (title || 'design').replace(/[\\/:*?"<>|]+/g, '_');
    const { stlToAsciiText } = await import('./cadExporters');
    const text = stlToAsciiText(contents, safeName);
    const saved = await saveBlobToLocalFile(
      new Blob([text], { type: 'text/plain;charset=utf-8' }),
      `${safeName}_ascii.stl`,
      'ASCII STL 文本网格 (.stl)',
      'text/plain',
      ['.stl']
    );
    if (saved) setStatus(`已导出 ASCII STL ${safeName}_ascii.stl`);
  };

  const downloadPly = async () => {
    const contents = stlRef.current ?? (await renderSolid());
    if (!contents) return;
    const safeName = (title || 'design').replace(/[\\/:*?"<>|]+/g, '_');
    const { stlToPlyText } = await import('./cadExporters');
    const plyText = stlToPlyText(contents);
    const saved = await saveBlobToLocalFile(
      new Blob([plyText], { type: 'text/plain;charset=utf-8' }),
      `${safeName}.ply`,
      'Polygon File Format (.ply)',
      'text/plain',
      ['.ply']
    );
    if (saved) setStatus(`已导出 PLY 网格 ${safeName}.ply`);
  };

  const downloadOff = async () => {
    const safeName = (title || 'design').replace(/[\\/:*?"<>|]+/g, '_');
    const native = await exportWithNativeEngine(compileInput.code, compileInput.files, 'off');
    let blob: Blob;
    if (native?.ok && native.bytes) {
      blob = new Blob([new Uint8Array(native.bytes)], { type: 'text/plain;charset=utf-8' });
    } else {
      const contents = stlRef.current ?? (await renderSolid());
      if (!contents) return;
      const { stlToOffText } = await import('./cadExporters');
      blob = new Blob([stlToOffText(contents)], { type: 'text/plain;charset=utf-8' });
    }
    const saved = await saveBlobToLocalFile(blob, `${safeName}.off`, 'Object File Format (.off)', 'text/plain', ['.off']);
    if (saved) setStatus(`已导出 OFF 网格 ${safeName}.off`);
  };

  const downloadAmf = async () => {
    const contents = stlRef.current ?? (await renderSolid());
    if (!contents) return;
    const safeName = (title || 'design').replace(/[\\/:*?"<>|]+/g, '_');
    const { stlToAmfText } = await import('./cadExporters');
    const text = stlToAmfText(contents, title || safeName);
    const saved = await saveBlobToLocalFile(
      new Blob([text], { type: 'application/xml;charset=utf-8' }),
      `${safeName}.amf`,
      'Additive Manufacturing Format (.amf)',
      'application/xml',
      ['.amf']
    );
    if (saved) setStatus(`已导出 AMF 增材制造格式 ${safeName}.amf`);
  };

  const downloadWrl = async () => {
    const safeName = (title || 'design').replace(/[\\/:*?"<>|]+/g, '_');
    const native = await exportWithNativeEngine(compileInput.code, compileInput.files, 'wrl');
    let blob: Blob;
    if (native?.ok && native.bytes) {
      blob = new Blob([new Uint8Array(native.bytes)], { type: 'model/vrml' });
    } else {
      const contents = stlRef.current ?? (await renderSolid());
      if (!contents) return;
      const { stlToWrlText } = await import('./cadExporters');
      blob = new Blob([stlToWrlText(contents)], { type: 'model/vrml' });
    }
    const saved = await saveBlobToLocalFile(blob, `${safeName}.wrl`, 'VRML 2.0 三维格式 (.wrl)', 'model/vrml', ['.wrl']);
    if (saved) setStatus(`已导出 VRML 格式 ${safeName}.wrl`);
  };

  const downloadSvg = async () => {
    const safeName = (title || 'design').replace(/[\\/:*?"<>|]+/g, '_');
    const native = await exportWithNativeEngine(compileInput.code, compileInput.files, 'svg');
    let blob: Blob;
    if (native?.ok && native.bytes) {
      blob = new Blob([new Uint8Array(native.bytes)], { type: 'image/svg+xml' });
    } else {
      const contents = stlRef.current ?? (await renderSolid());
      if (!contents) return;
      const { stlToProjectedSvgText } = await import('./cadExporters');
      blob = new Blob([stlToProjectedSvgText(contents, title || safeName)], { type: 'image/svg+xml' });
    }
    const saved = await saveBlobToLocalFile(blob, `${safeName}.svg`, 'SVG 2D 矢量图 (.svg)', 'image/svg+xml', ['.svg']);
    if (saved) setStatus(`已导出 SVG 矢量图 ${safeName}.svg`);
  };

  const downloadDxf = async () => {
    const safeName = (title || 'design').replace(/[\\/:*?"<>|]+/g, '_');
    const native = await exportWithNativeEngine(compileInput.code, compileInput.files, 'dxf');
    let blob: Blob;
    if (native?.ok && native.bytes) {
      blob = new Blob([new Uint8Array(native.bytes)], { type: 'application/dxf' });
    } else {
      const contents = stlRef.current ?? (await renderSolid());
      if (!contents) return;
      const { stlToProjectedDxfText } = await import('./cadExporters');
      blob = new Blob([stlToProjectedDxfText(contents)], { type: 'application/dxf' });
    }
    const saved = await saveBlobToLocalFile(blob, `${safeName}.dxf`, 'AutoCAD 2D DXF (.dxf)', 'application/dxf', ['.dxf']);
    if (saved) setStatus(`已导出 DXF 图纸 ${safeName}.dxf`);
  };

  const downloadCsg = async () => {
    const safeName = (title || 'design').replace(/[\\/:*?"<>|]+/g, '_');
    const native = await exportWithNativeEngine(compileInput.code, compileInput.files, 'csg');
    const blob =
      native?.ok && native.bytes
        ? new Blob([new Uint8Array(native.bytes)], { type: 'text/plain;charset=utf-8' })
        : new Blob([source], { type: 'text/plain;charset=utf-8' });
    const saved = await saveBlobToLocalFile(blob, `${safeName}.csg`, 'OpenSCAD CSG 树 (.csg)', 'text/plain', ['.csg']);
    if (saved) setStatus(`已导出 CSG 源码树 ${safeName}.csg`);
  };

  const downloadViewportPng = async () => {
    const renderer = rendererRef.current;
    const scene = sceneRef.current;
    const camera = cameraRef.current;
    if (!renderer || !scene || !camera) return;
    renderer.render(scene, camera);
    const blob = await new Promise<Blob | null>((resolve) =>
      renderer.domElement.toBlob((b) => resolve(b), 'image/png')
    );
    if (!blob) return;
    const safeName = (title || 'design').replace(/[\\/:*?"<>|]+/g, '_');
    const saved = await saveBlobToLocalFile(blob, `${safeName}.png`, 'PNG 视口截图 (.png)', 'image/png', ['.png']);
    if (saved) setStatus(`已导出 3D 视口截图 ${safeName}.png`);
  };

  const saveScadzProject = async (saveAs = false) => {
    const latestDesign = designRef.current;
    const safeName = (latestDesign.title || 'design').replace(/[\\/:*?"<>|]+/g, '_');
    const archive = buildScadzArchive(latestDesign, {
      mainSource:projectMainSource(latestDesign),
      previewStl: stlRef.current,
      colorScheme: colorSchemeId,
      simFiles: loadedSimFilesRef.current,
    });
    const host = await getDesktopHostStatus();
    if (host.available) {
      const targetPath =
        !saveAs && currentFilePath && /\.scadz$/i.test(currentFilePath) ? currentFilePath : '';
      const res = await saveHostFile(archive, {
        path: targetPath,
        suggestedName: `${safeName}.scadz`,
        filter: 'AISCAD 单文件项目 (*.scadz)|*.scadz|所有文件 (*.*)|*.*',
        saveAs: saveAs || !targetPath,
      });
      if (res.cancelled) {
        setStatus('已取消保存');
        return;
      }
      if (!res.ok) {
        setStatus(res.error || '保存 .scadz 失败');
        return;
      }
      const savedPath = res.path || currentFilePath;
      const fileName = res.fileName || `${safeName}.scadz`;
      setCurrentFilePath(savedPath);
      setOpenedFile(fileName);
      markCleanAndClearAutosave();
      const msg = `已保存单文件项目 ${savedPath || fileName}（含 ${latestDesign.placements.length} 个元件）`;
      setStatus(msg);
      appendConsole(msg, 'info');
      return;
    }

    const blob = new Blob([new Uint8Array(archive)], { type: 'application/octet-stream' });
    const saved = await saveBlobToLocalFile(
      blob,
      `${safeName}.scadz`,
      'AISCAD 单文件项目 (.scadz)',
      'application/octet-stream',
      ['.scadz']
    );
    if (saved) {
      setOpenedFile(`${safeName}.scadz`);
      markCleanAndClearAutosave();
      const msg = `已保存单文件项目 ${safeName}.scadz（含 ${latestDesign.placements.length} 个元件）`;
      setStatus(msg);
      appendConsole(msg, 'info');
    }
  };

  const importScadSourceAsComponent = (rawText: string, fileName: string, offsetIndex?: number) => {
    const trimmed = rawText.trim();
    if (!trimmed) {
      setStatus('这个 .scad 文件是空的。');
      return null;
    }
    const wrapped = wrapScadAsComponent(trimmed, fileName);
    const currentPlacements = designRef.current.placements;
    const idx = offsetIndex ?? currentPlacements.length;
    const placed: ScadPlacement = {
      id: `p${Date.now().toString(36)}${idx}`,
      file: wrapped.file,
      label: wrapped.label,
      source: wrapped.source,
      call: wrapped.call,
      x: 0,
      y: 0,
      z: 0,
      rx: 0,
      ry: 0,
      rz: 0,
      color: SHAPE_COLORS[idx % SHAPE_COLORS.length],
      hole: false,
    };
    updateDesign((prev) => ({
      ...prev,
      script: null,
      parts: [
        ...prev.parts.filter((p) => p.file.toLowerCase() !== wrapped.file.toLowerCase()),
        { file: wrapped.file, source: wrapped.source },
      ],
      placements: [...prev.placements, placed],
    }));
    setSelectedId(placed.id);
    setShowSolid(false);
    setPartMeshTick((t) => t + 1);
    setDirty(true);
    const msg = `已将 ${fileName} 导入为独立 3D 元件「${wrapped.label}」`;
    setStatus(msg);
    appendConsole(msg, 'info');
    return placed;
  };

  const loadScadzBytes = async (
    bytes: Uint8Array,
    fileName: string,
    fullPath = '',
    options?: {
      asRecovery?: boolean;
      openedFileOverride?: string;
      savedAt?: string;
    }
  ) => {
    const stem = fileName.replace(/\.scadz$/i, '') || '未命名设计';
    const loaded = await parseScadzArchive(bytes, stem);
    loadedSimFilesRef.current = loaded.simFiles;
    let nextDesign = migrateRobot(loaded.design);
    const migrated=nextDesign!==loaded.design;

    if (!options?.asRecovery) {
      // If a legacy .scadz contained only a raw script with no placements, import that script as a standalone component
      if (nextDesign.placements.length === 0 && nextDesign.script && nextDesign.script.trim()) {
        const wrapped = wrapScadAsComponent(nextDesign.script, `${nextDesign.title || stem}.scad`);
        const placed: ScadPlacement = {
          id: `p${Date.now().toString(36)}0`,
          file: wrapped.file,
          label: nextDesign.title || wrapped.label,
          source: wrapped.source,
          call: wrapped.call,
          x: 0,
          y: 0,
          z: 0,
          rx: 0,
          ry: 0,
          rz: 0,
          color: '#f9d72c',
          hole: false,
        };
        nextDesign = {
          ...nextDesign,
          script: null,
          parts: [
            ...nextDesign.parts.filter((p) => p.file.toLowerCase() !== wrapped.file.toLowerCase()),
            { file: wrapped.file, source: wrapped.source },
          ],
          placements: [placed],
        };
      } else if (nextDesign.script !== null) {
        nextDesign = { ...nextDesign, script: null };
      }
    }

    runProgrammaticDesignLoad(() => {
      updateDesign(() => nextDesign);
    });
    historyPastRef.current = [];
    historyFutureRef.current = [];
    syncHistoryCounts();
    resetViewState();
    setCurrentFilePath(migrated?'':fullPath);
    fitPending.current=!!nextDesign.simCase;
    if(nextDesign.simCase && nextDesign.placements.length){
      setShowSim(true);
      setShowRightPane(true);
    }
    if(robotBuildStage(nextDesign.placements)){
      const camera=cameraRef.current,controls=controlsRef.current;
      if(camera && controls){
        controls.target.set(0,92,0);
        camera.position.copy(controls.target).addScaledVector(
          new THREE.Vector3(.22,.58,1).normalize(),550/Math.min(1,camera.aspect));
        camera.near=.1;camera.far=5000;camera.updateProjectionMatrix();
        controls.update();invalidateViewportRef.current?.();
      }
    }

    if (loaded.meta.colorScheme) {
      setColorSchemeId(getOpenScadColorScheme(loaded.meta.colorScheme).id);
    }
    if (loaded.previewStl) {
      setStl(loaded.previewStl);
      stlRef.current = loaded.previewStl;
    }
    setPartMeshTick((t) => t + 1);

    if (options?.asRecovery) {
      const displayFile =
        options.openedFileOverride !== undefined
          ? options.openedFileOverride
          : fullPath
            ? fullPath.split(/[\\/]/).pop() || fileName
            : '';
      setOpenedFile(displayFile);
      changeVersionRef.current += 1;
      autosavedVersionRef.current = changeVersionRef.current;
      setDirty(true);
      if (options.savedAt) {
        const timePart = options.savedAt.split(' ').pop() || options.savedAt;
        setLastAutosaveAt(timePart);
      }
      const targetDesc = fullPath
        ? `保存路径仍为原文件：${fullPath}`
        : displayFile
          ? `原文件名：${displayFile}`
          : '原项目尚未保存过磁盘路径';
      const msg = `已自动恢复上次未保存的临时备份${options.savedAt ? `（${options.savedAt}）` : ''} · ${targetDesc}（按 Ctrl+S 保存）`;
      setStatus(msg);
      appendConsole(msg, 'warn');
      return;
    }

    setOpenedFile(fileName);
    markCleanAndClearAutosave();
    const msg = migrated ? '旧版搬运项目已载入，使用标准时间轴，未执行旧程序。请另存为新项目。' :
      `已打开项目 ${fileName}（共 ${nextDesign.placements.length} 个元件）`;
    setStatus(msg);
    appendConsole(`已加载单文件项目: ${fullPath || fileName}（${nextDesign.placements.length} 个元件）`, 'info');
  };

  const applyConvertedDisassemblableDesign = (
    nextDesign: CadProjectDesign,
    summaryText: string,
    sourceFileName?: string,
    options?: { markDirty?: boolean }
  ) => {
    runProgrammaticDesignLoad(() => {
      updateDesign(() => nextDesign);
    });
    historyPastRef.current = [];
    historyFutureRef.current = [];
    syncHistoryCounts();
    resetViewState();
    fitPending.current = true;
    setCurrentFilePath('');
    if (sourceFileName) {
      setOpenedFile(sourceFileName);
    }
    setShowSolid(false);
    setPartMeshTick((t) => t + 1);
    if (options?.markDirty === false) {
      markCleanAndClearAutosave();
    } else {
      setDirty(true);
    }
    setStatus(summaryText);
    appendConsole(summaryText, 'info');
  };

  const openScadAsDisassemblableProject = async (
    rawText: string,
    fileName: string,
    openConverterWindow = false
  ) => {
    const trimmed = rawText.trim();
    if (!trimmed) {
      setStatus('这个 .scad 文件是空的。');
      return;
    }

    const sessionSeq = ++scadAutoImportSeqRef.current;
    let snapshotChangeVer = changeVersionRef.current;
    let appliedProvisional = false;
    setConverterModal({ open: openConverterWindow, source: trimmed, fileName });
    setStatus(`正在自动分割导入 ${fileName}…`);
    autoSplitVerifyingRef.current = true;

    try {
      const { autoImportScadWithWholeFallback } = await import('./scadConverterClient');
      const outcome = await autoImportScadWithWholeFallback(trimmed, fileName, {
        isCancelled: () =>
          scadAutoImportSeqRef.current !== sessionSeq ||
          (appliedProvisional && changeVersionRef.current !== snapshotChangeVer),
        onProvisionalSplit: (provisionalDesign, summaryMsg) => {
          applyConvertedDisassemblableDesign(provisionalDesign, summaryMsg, fileName, {
            markDirty: openConverterWindow,
          });
          snapshotChangeVer = changeVersionRef.current;
          appliedProvisional = true;
        },
      });
      if (!outcome || scadAutoImportSeqRef.current !== sessionSeq) return;
      if (outcome.usedFallbackWhole || !appliedProvisional) {
        applyConvertedDisassemblableDesign(outcome.design, outcome.message, fileName, {
          markDirty: openConverterWindow,
        });
      } else {
        setPartMeshTick((t) => t + 1);
        setStatus(outcome.message);
        appendConsole(outcome.message, 'info');
      }
    } finally {
      if (scadAutoImportSeqRef.current === sessionSeq) {
        autoSplitVerifyingRef.current = false;
      }
    }
  };

  const openScadConverterWindow = async (pickFileFirst = false) => {
    if (pickFileFirst) {
      const host = await getDesktopHostStatus();
      if (host.available) {
        const res = await openHostFileDialog('OpenSCAD 脚本 (*.scad)|*.scad|所有文件 (*.*)|*.*');
        if (res.cancelled) return;
        if (!res.ok || !res.bytes || !res.fileName) {
          setStatus(res.error || '读取 .scad 文件失败');
          return;
        }
        const text = new TextDecoder('utf-8').decode(res.bytes);
        await openScadAsDisassemblableProject(text, res.fileName, true);
        return;
      }
      scadOpenInputRef.current?.click();
      return;
    }

    const currentDesign = designRef.current;
    const hasOriginalOpenedScad =
      Boolean(converterModal.source && converterModal.source.trim()) &&
      Boolean(openedFile && /\.(?:scad|csg)$/i.test(openedFile));
    const seedScad = hasOriginalOpenedScad
      ? converterModal.source
      : currentDesign.placements.length > 0 || currentDesign.shapes.length > 0 || currentDesign.script
        ? convertDesignToStandaloneScad(currentDesign, { includeRoundtripMarkers: true })
        : converterModal.source;
    const seedName = openedFile && /\.(?:scad|csg)$/i.test(openedFile)
      ? openedFile
      : `${currentDesign.title || 'design'}.scad`;

    if (!seedScad.trim()) {
      await openScadConverterWindow(true);
      return;
    }
    setConverterModal({
      open: true,
      source: seedScad,
      fileName: seedName,
    });
  };

  const openProjectUnified = async () => {
    const host = await getDesktopHostStatus();
    if (host.available) {
      const res = await openHostFileDialog();
      if (res.cancelled) return;
      if (!res.ok || !res.bytes || !res.fileName) {
        setStatus(res.error || '打开文件失败');
        return;
      }
      if (/\.scadz$/i.test(res.fileName)) {
        await loadScadzBytes(res.bytes, res.fileName, res.path || '');
        return;
      }
      if (/\.(?:scad|csg)$/i.test(res.fileName)) {
        const text = new TextDecoder('utf-8').decode(res.bytes);
        await openScadAsDisassemblableProject(text, res.fileName, false);
        return;
      }
      const file = new File([new Uint8Array(res.bytes)], res.fileName);
      await loadProjectFile(file);
      return;
    }
    projectOpenInputRef.current?.click();
  };

  const importScadDialogUnified = async () => {
    const host = await getDesktopHostStatus();
    if (host.available) {
      const res = await openHostFileDialog('OpenSCAD 元件脚本 (*.scad)|*.scad|所有文件 (*.*)|*.*');
      if (res.cancelled) return;
      if (!res.ok || !res.bytes || !res.fileName) {
        setStatus(res.error || '导入 .scad 失败');
        return;
      }
      const text = new TextDecoder('utf-8').decode(res.bytes);
      importScadSourceAsComponent(text, res.fileName);
      return;
    }
    scadInputRef.current?.click();
  };

  const saveStandaloneCadJson = async () => {
    const payload = JSON.stringify(activeDesign, null, 2);
    const blob = new Blob([payload], { type: 'application/json;charset=utf-8' });
    const safeName = (title || 'cad-design').replace(/[\\/:*?"<>|]+/g, '_');
    const saved = await saveBlobToLocalFile(
      blob,
      `${safeName}.cad.json`,
      '3D 设计工程文件 (.cad.json)',
      'application/json',
      ['.json']
    );
    if(saved) setStatus(`已保存 3D 设计文件 ${safeName}.cad.json 到本地`);
  };

  const saveToLibrary = () => {
    const item: SavedDesign = {
      ...activeDesign,
      id: `cad-${Date.now()}`,
      title: title || '未命名 3D 设计',
      savedAt: new Date().toLocaleString(),
    };
    const next = [item, ...library.filter((entry) => entry.title !== item.title)].slice(0, 24);
    try {writeStoredJson(LIBRARY_KEY,next);} catch(error) {setStatus(errorMessage(error,'保存快照'));return;}
    setLibrary(next);
    setStatus('3D 设计快照已保存到浏览器缓存');
  };

  const openSaved = (item: SavedDesign) => {
    runProgrammaticDesignLoad(() => {
      updateDesign(() => normalizeCadDesign(item, item.title));
    });
    setCurrentFilePath('');
    setOpenedFile('');
    markCleanAndClearAutosave();
    setSelectedId(null);
    setShowSolid(false);
    setStl(null);
    setShowLibrary(false);
    setStatus(`已加载浏览器快照「${item.title}」`);
  };

  const deleteSaved = (id: string) => {
    const next = library.filter((entry) => entry.id !== id);
    try {writeStoredJson(LIBRARY_KEY,next);} catch(error) {setStatus(errorMessage(error,'删除快照'));return;}
    setLibrary(next);
  };

  const openDraft = (
    file: string,
    label: string,
    partSource: string,
    hole = false,
    existing?: ScadPlacement,
    dropPos?: { x: number; y: number },
    defaultZ?: number
  ) => {
    const parsed = parseModule(partSource);
    const libraryModule = findLibraryModule(partSource, libraryCatalog.modules);
    const parameters = libraryModule ? libraryParameters(libraryModule) : parsed?.params ?? [];
    const params = paramsFromCall(parameters, existing?.call ?? '');
    const call = existing?.call ?? (parsed ? buildCall(parsed.name, params) : '');
    const size = placementSize(call);
    const color =
      existing?.color ?? SHAPE_COLORS[(placements.length + 1) % SHAPE_COLORS.length];
    setDraft({
      mode: existing ? 'edit' : 'insert',
      id: existing?.id ?? null,
      file,
      label: existing?.label ?? label,
      source: partSource,
      libraryModule,
      params,
      call,
      x: dropPos ? dropPos.x : existing?.x ?? (placements.length % 4) * 32 - 32,
      y: dropPos ? dropPos.y : existing?.y ?? Math.floor(placements.length / 4) * 32,
      z: existing?.z ?? defaultZ ?? Math.round((size.h / 2) * 10) / 10,
      rx: existing?.rx ?? 0,
      ry: existing?.ry ?? 0,
      rz: existing?.rz ?? 0,
      color,
      hole: existing?.hole ?? hole,
    });
  };

  const openPresetTool = (part: ScadPartFile, dropPos?: { x: number; y: number }) => {
    const launch = (resolvedSource: string) => {
      const customized = placements.find((p) => p.file === part.file);
      openDraft(
        part.file,
        part.label,
        customized ? customized.source : resolvedSource,
        Boolean(part.hole),
        undefined,
        dropPos,
        part.defaultZ
      );
      setDraft((current) =>
        current ? { ...current, description: part.summary, credit: part.credit } : current
      );
      setStatus(`已打开「${part.label}」OpenSCAD 代码编辑器，修改后点击插入或更新工作区`);
    };

    if ((part.libraryPack === 'polyfork' || part.file.startsWith('pf_')) && part.source.includes('Lazy stub')) {
      setStatus(`正在按需加载「${part.label}」多面体源码…`);
      void ensurePolyforkFullSources([part.file]).then((map) => {
        launch(map.get(part.file) || part.source);
      });
      return;
    }
    launch(part.source);
  };

  editPartRef.current = (id: string) => {
    const part = placementsRef.current.find((item) => item.id === id);
    if (part) {
      openDraft(part.file, part.label, part.source, part.hole, part);
      setStatus(`正在编辑工作区元件「${part.label}」的 OpenSCAD 代码`);
    }
  };

  const commitDraft = (action?: 'insert' | 'update') => {
    if (!draft || draft.params.some(param => param.required && !param.value.trim())) return;
    const parsed = parseModule(draft.source);
    if (!parsed || !draft.call.trim()) return;
    const modeAction = action ?? (draft.mode === 'edit' ? 'update' : 'insert');
    const call = draft.call.trim().endsWith(';') ? draft.call.trim() : `${draft.call.trim()};`;
    const resolvedFile = resolvePartFileName(draft.file, parsed.name);

    const targetUpdateId =
      modeAction === 'update' ? draft.id ?? selectedPart?.id ?? null : null;

    if (modeAction === 'update' && targetUpdateId) {
      setPlacements((prev) =>
        prev.map((part) => {
          if (part.id === targetUpdateId) {
            return {
              ...part,
              file: resolvedFile,
              label: draft.label,
              source: draft.source,
              call,
              x: draft.x,
              y: draft.y,
              z: draft.z,
              rx: draft.rx,
              ry: draft.ry,
              rz: draft.rz,
              color: draft.color,
              hole: draft.hole,
            };
          }
          if (part.file === resolvedFile) {
            return { ...part, source: draft.source };
          }
          return part;
        })
      );
      setSelectedId(targetUpdateId);
      setScript(null);
      setShowSolid(false);
      setPartMeshTick((t) => t + 1);
      setStatus(`已更新工作区元件「${draft.label}」`);
    } else {
      const placed: ScadPlacement = {
        id: `p${Date.now().toString(36)}${placements.length}`,
        file: resolvedFile,
        label: draft.label,
        source: draft.source,
        call,
        x: draft.x,
        y: draft.y,
        z: draft.z,
        rx: draft.rx,
        ry: draft.ry,
        rz: draft.rz,
        color: draft.color,
        hole: draft.hole,
      };
      setPlacements((prev) => [
        ...prev.map((part) =>
          part.file === placed.file ? { ...part, source: placed.source } : part
        ),
        placed,
      ]);
      setSelectedId(placed.id);
      setScript(null);
      setShowSolid(false);
      setPartMeshTick((t) => t + 1);
      setStatus(`已插入「${draft.label}」到工作区。右击模型可打开编辑器。`);
    }
    setDraft(null);
  };

  const importScadLibrary = async (file: File) => {
    try {
      const incoming = await readScadLibraryZip(file);
      const previous = designRef.current;
      const parts = new Map(previous.parts.map(part => [part.file.toLowerCase(), part]));
      for (const part of incoming) {
        const key = part.file.toLowerCase();
        const old = parts.get(key);
        if (old && (old.source !== part.source || old.file !== part.file)) {
          throw new Error(`库文件已存在且内容不同：${part.file}`);
        }
        parts.set(key, part);
      }
      const nextParts = [...parts.values()];
      setCustomParts(nextParts);
      setPresetPack('all');
      setPresetCat('imported');
      setStatus(`已导入 ${file.name}（${incoming.length} 个文件）。可在「已导入」中打开识别出的零件模块。`);
    } catch (error) {
      setStatus(errorMessage(error,'导入建模库'));
    }
  };

  const loadScadFile = async (file: File) => {
    try {
      const fileText = await file.text();
      importScadSourceAsComponent(fileText, file.name);
    } catch (error) {
      setStatus(errorMessage(error, '导入 .scad 元件'));
    }
  };

  const resetViewState = () => {
    setSelectedId(null);
    setShowSolid(false);
    setStl(null);
    stlRef.current = null;
    setDraft(null);
    setFaceMate(null);
    setMeasurement(null);
    setFemPickReq(null);
    setSimForcePickReq(null);
    setFemOverlay(null);
    setSketchMode('select');
    setShowExamples(false);
    setShowLibrary(false);
    setOpenedFile('');
  };

  const buildRobot=(stage:number)=>{
    if(!robotStage || stage===robotStage || stage<1 || stage>robotStages.length)return;
    sim.stopAndReset();
    sim.setJointDraft(null);
    sim.setTimelineOpen(false);
    updateDesign(prev=>{
      const kit=robotDesign(robotLesson(prev),stage);
      const current=new Map(prev.placements.map(p=>[p.id,p]));
      return {...prev,placements:kit.placements.map(p=>current.get(p.id)??p),
        simCase:{...kit.simCase!,timeScale:prev.simCase?.timeScale??1}};
    });
    setSelectedId(null);
    setFaceMate(null);
    setShowSolid(false);
    setStl(null);
    setStatus('搬运机器人 · '+robotStages[stage-1][0]+'（'+stage+' / '+robotStages.length+'）');
  };
  const openSimLibrary=()=>{
    setPresetPack('all');setPresetCat('simulation');setPresetSearch('');setPresetSort('default');
    setSand3dGroup('all');setPolyforkClass('all');
    setShowLeftPane(true);setShowLibrary(false);
  };

  const newProject = () => {
    if (activeDesign.shapes.length + activeDesign.placements.length > 0 || activeDesign.script) {
      if (!window.confirm('新建将清空当前设计（撤销栈可恢复）。是否继续？')) return;
    }
    runProgrammaticDesignLoad(() => {
      updateDesign(() => createEmptyCadDesign());
    });
    loadedSimFilesRef.current = undefined;
    resetViewState();
    setCurrentFilePath('');
    markCleanAndClearAutosave();
    setStatus('已新建空白设计');
  };

  const loadProjectFile = async (file: File) => {
    try {
      if (/\.scadz$/i.test(file.name)) {
        const bytes = new Uint8Array(await file.arrayBuffer());
        await loadScadzBytes(bytes, file.name, '');
        return;
      }
      if (/\.(?:scad|csg)$/i.test(file.name)) {
        const scadText = await file.text();
        await openScadAsDisassemblableProject(scadText, file.name, false);
        return;
      }
      if (/\.zip$/i.test(file.name)) { await importScadLibrary(file); return; }
      if (onOpenProjectFile) { onOpenProjectFile(file); return; }
      const raw: unknown = JSON.parse(await file.text());
      const rec = raw as { shapes?: unknown; placements?: unknown; script?: unknown } | null;
      if (!rec || typeof rec !== 'object' || (!Array.isArray(rec.shapes) && !Array.isArray(rec.placements) && typeof rec.script !== 'string')) {
        setStatus('不是有效的 .scadz / .cad.json 工程文件。');
        return;
      }
      const stem = file.name.replace(/\.cad\.json$|\.json$/i, '') || '未命名 3D 设计';
      const next = normalizeStoredCadDesign(raw, stem);
      if (next.placements.length === 0 && next.script && next.script.trim()) {
        runProgrammaticDesignLoad(() => {
          updateDesign(() => createEmptyCadDesign(stem));
        });
        resetViewState();
        importScadSourceAsComponent(next.script, `${stem}.scad`);
        setCurrentFilePath('');
        setOpenedFile(file.name);
        markCleanAndClearAutosave();
        return;
      }
      runProgrammaticDesignLoad(() => {
        updateDesign(() => ({ ...next, script: null }));
      });
      resetViewState();
      setCurrentFilePath('');
      setOpenedFile(file.name);
      markCleanAndClearAutosave();
      setPartMeshTick((t) => t + 1);
      setStatus(`已打开工程 ${file.name}（共 ${next.placements.length} 个元件）`);
    } catch (error) {
      setStatus(errorMessage(error, '打开工程文件'));
    }
  };

  // Detect desktop host, auto-recover crash temporary file (preserving original user file path), or load CLI-opened file
  const bootedRef = useRef(false);
  useEffect(() => {
    if (bootedRef.current) return;
    bootedRef.current = true;
    void (async () => {
      const statusInfo = await getDesktopHostStatus();
      syncHostLanguageStatus(statusInfo.uiLanguagePref, statusInfo.systemLocale);
      setHostStatus(statusInfo);
      setPreferNativeOpenScad(Boolean(statusInfo.available && statusInfo.engineReady));
      if (statusInfo.available) {
        appendConsole(
          `桌面绿色版宿主已连接 (${statusInfo.runtime}) · 引擎: ${statusInfo.engineReady ? statusInfo.engineVersion + ' (Native Manifold)' : 'WASM'}`,
          'info'
        );
      }

      // Check for crash recovery temporary autosave first
      const autosave = await readHostAutosave();
      if (autosave.exists && autosave.bytes && autosave.bytes.length > 0) {
        const initNorm = (statusInfo.initialFile || '').trim().toLowerCase();
        const origNorm = (autosave.originalPath || '').trim().toLowerCase();
        const recoveryLabel =
          autosave.originalPath ||
          autosave.openedFile ||
          `${autosave.title || '未命名设计'}.scadz`;
        const shouldRecover =
          !initNorm ||
          initNorm === origNorm ||
          window.confirm(
            `检测到上次异常退出自动保存的临时恢复文件：\n${recoveryLabel}${autosave.savedAt ? `\n保存时间：${autosave.savedAt}` : ''}\n\n是否加载该临时恢复文件？（选“取消”将打开刚指定的 ${statusInfo.initialFile}）`
          );

        if (shouldRecover) {
          try {
            const origPath = autosave.originalPath || '';
            const origOpened =
              autosave.openedFile ||
              (origPath ? origPath.split(/[\\/]/).pop() || '' : '');
            const archiveName =
              origOpened || `${autosave.title || '未命名设计'}.scadz`;
            await loadScadzBytes(autosave.bytes, archiveName, origPath, {
              asRecovery: true,
              openedFileOverride: origOpened,
              savedAt: autosave.savedAt,
            });
            return;
          } catch (err) {
            appendConsole(
              `读取临时恢复文件失败，已跳过：${err instanceof Error ? err.message : String(err)}`,
              'error'
            );
          }
        }
      }

      if (statusInfo.cliColorScheme) {
        setColorSchemeId(getOpenScadColorScheme(statusInfo.cliColorScheme).id);
      }
      if (statusInfo.cliProjection) {
        setOrthographic(statusInfo.cliProjection.toLowerCase().startsWith('o'));
      }

      if (statusInfo.available && statusInfo.initialFile) {
        const res = await readHostFileByPath(statusInfo.initialFile);
        if (res.ok && res.bytes && res.fileName) {
          if (/\.scadz$/i.test(res.fileName)) {
            await loadScadzBytes(res.bytes, res.fileName, res.path || statusInfo.initialFile);
            return;
          }
          if (/\.(?:scad|csg)$/i.test(res.fileName)) {
            const decoded = new TextDecoder('utf-8').decode(res.bytes);
            const text = statusInfo.cliScadPrefix
              ? `${decoded}\n\n// --- CLI -D / -P Overrides ---\n${statusInfo.cliScadPrefix}`
              : decoded;
            await openScadAsDisassemblableProject(text, res.fileName, false);
            return;
          }
        }
      }
    })();
  }, []);

  const externalOpenHandlerRef = useRef<(filePath: string) => void>(() => {});
  externalOpenHandlerRef.current = (filePath: string) => {
    void (async () => {
      if (dirty && !window.confirm(`当前设计有未保存的修改，是否放弃当前修改并打开新文件？\n${filePath}`)) {
        return;
      }
      const res = await readHostFileByPath(filePath);
      if (res.ok && res.bytes && res.fileName) {
        if (/\.scadz$/i.test(res.fileName)) {
          await loadScadzBytes(res.bytes, res.fileName, res.path || filePath);
        } else if (/\.(?:scad|csg)$/i.test(res.fileName)) {
          const text = new TextDecoder('utf-8').decode(res.bytes);
          await openScadAsDisassemblableProject(text, res.fileName, false);
        }
      }
    })();
  };
  useEffect(() => {
    return subscribeHostExternalOpenFile((filePath) => externalOpenHandlerRef.current(filePath));
  }, []);

  // Ctrl+S saves .scadz project; Ctrl+Shift+S saves as; Escape closes menus.
  const saveShortcutRef = useRef<(saveAs?: boolean) => void>(() => {});
  saveShortcutRef.current = (saveAs = false) => void saveScadzProject(saveAs);
  useEffect(() => {
    const onGlobalKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpenMenu(null);
        setShowMoreTools(false);
        setShowExportMenu(false);
        setShowLibrary(false);
        setShowExamples(false);
        setShowCheatSheet(false);
        return;
      }
      if (event.key === 'F5' || event.key === 'F6') {
        event.preventDefault();
        void renderSolid();
        return;
      }
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
      const k = event.key.toLowerCase();
      if (k === 's') {
        event.preventDefault();
        saveShortcutRef.current(event.shiftKey);
      }
    };
    window.addEventListener('keydown', onGlobalKey);
    return () => window.removeEventListener('keydown', onGlobalKey);
  }, []);

  const computeDropPointOnWorkplane = (clientX: number, clientY: number): { x: number; y: number } => {
    const host = viewportRef.current;
    const camera = cameraRef.current;
    if (!host || !camera) return { x: 0, y: 0 };
    const rect = host.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1,
      -((clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1
    );
    const raycaster = new THREE.Raycaster();
    raycaster.setFromCamera(ndc, camera);
    const workplane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const hitPoint = new THREE.Vector3();
    if (raycaster.ray.intersectPlane(workplane, hitPoint)) {
      return {
        x: Math.max(-110, Math.min(110, snap(hitPoint.x))),
        y: Math.max(-110, Math.min(110, snap(hitPoint.z))),
      };
    }
    return { x: 0, y: 0 };
  };

  const handleViewportDrop = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragOverViewport(false);
    const dropPos = computeDropPointOnWorkplane(event.clientX, event.clientY);

    const presetFile = event.dataTransfer.getData(DRAG_PRESET_MIME);
    if (presetFile) {
      const preset = availablePresets.find((item) => item.file === presetFile);
      if (preset) {
        openPresetTool(preset, dropPos);
        return;
      }
    }

    const droppedFile = event.dataTransfer.files?.[0];
    if (droppedFile) {
      void loadProjectFile(droppedFile);
    }
  };

  useEffect(() => {
    if (examplesCatalog) return;
    let cancelled = false;
    const apply = () => {
      void loadExamplesCatalog().then((cat) => {
        if (!cancelled) setExamplesCatalog(cat);
      });
    };
    if (showExamples || openMenu === 'examples' || teachingWindow !== null) {
      apply();
      return () => {
        cancelled = true;
      };
    }
    const timer = window.setTimeout(apply, 500);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [examplesCatalog, showExamples, openMenu, teachingWindow]);

  const allCadExamples = examplesCatalog?.allExamples ?? [];
  const transmissionExamples = examplesCatalog?.transmissionExamples ?? [];
  const robotExamples = examplesCatalog?.robotExamples ?? [];

  // Only expose component-based 3D assembly examples (exclude pure-editor script examples)
  const componentExamples = useMemo(
    () => allCadExamples.filter((tpl) => tpl.design.placements.length > 0 || tpl.design.shapes.length > 0),
    [allCadExamples]
  );

  const exampleBadges = useMemo(() => {
    const set = new Set<string>();
    for (const tpl of componentExamples) set.add(tpl.badge);
    return ['all', ...Array.from(set)];
  }, [componentExamples]);

  const filteredCadExamples = useMemo(() => {
    const q = exampleSearch.trim().toLowerCase();
    const resolveLesson = examplesCatalog?.getLesson;
    return componentExamples.filter((tpl) => {
      if (exampleBadgeFilter !== 'all' && tpl.badge !== exampleBadgeFilter) return false;
      if (!q) return true;
      return (
        tpl.title.toLowerCase().includes(q) ||
        tpl.subtitle.toLowerCase().includes(q) ||
        tpl.badge.toLowerCase().includes(q) ||
        tpl.description.toLowerCase().includes(q) ||
        tpl.id.toLowerCase().includes(q)
      );
    }).sort((a, b) => (resolveLesson?.('cad', a.id)?.lessonOrder ?? 999) - (resolveLesson?.('cad', b.id)?.lessonOrder ?? 999));
  }, [componentExamples, exampleSearch, exampleBadgeFilter, examplesCatalog]);

  const loadCadExample = (tpl: CadExampleTemplate) => {
    sim.stopAndReset();
    sim.setTimelineOpen(false);
    setShowLibrary(false);
    const clonedSimCase = tpl.design.simCase
      ? readSimCase(JSON.parse(JSON.stringify(tpl.design.simCase)))
      : undefined;
    const cloned: CadProjectDesign = {
      ...(tpl.design.femCase ? { femCase: JSON.parse(JSON.stringify(tpl.design.femCase)) } : {}),
      ...(clonedSimCase ? { simCase: clonedSimCase } : {}),
      title: tpl.design.title,
      shapes: tpl.design.shapes.map((s) => ({ ...s })),
      placements: tpl.design.placements.map((p) => ({ ...p })),
      parts: tpl.design.parts.map((f) => ({ ...f })),
      script: tpl.design.script,
    };
    runProgrammaticDesignLoad(() => {
      updateDesign(() => cloned);
    });
    setCurrentFilePath('');
    setOpenedFile('');
    markCleanAndClearAutosave();
    setSelectedId(null);
    setFaceMate(null);
    sim.setJointDraft(null);
    setSketchMode('select');
    setShowSolid(false);
    setStl(null);
    setShowExamples(false);
    fitPending.current=!!clonedSimCase;
    if (clonedSimCase) {
      setShowRightPane(true);
      setShowSim(true);
    }
    if (tpl.lessonUrl && !clonedSimCase) {
      setTeachingWindow({ id: tpl.id, title: tpl.title, lessonUrl: tpl.lessonUrl });
    } else {
      setTeachingWindow(null);
    }
    setStatus(`已载入 3D 示例「${tpl.title}」（共 ${cloned.placements.length} 个参数化构件，双击或右击可调参，点击「布尔合并」或「.STL」可导出）`);
    const camera = cameraRef.current;
    const controls = controlsRef.current;
    if (camera && controls) {
      if(robotBuildStage(cloned.placements)){
        controls.target.set(0,94,0);
        camera.position.copy(controls.target).addScaledVector(new THREE.Vector3(.28,.65,1).normalize(),550/Math.min(1,camera.aspect));
        camera.near=.1;camera.far=5000;
      } else if (tpl.id === 'mg996-4dof-arm-assembly') {
        controls.target.set(62, 86, 0);
        camera.position.set(275, 215, 285);
      } else {
        controls.target.set(0, 14, 0);
        camera.position.set(115, 95, 115);
      }
      camera.updateProjectionMatrix();
      controls.update();
    }
  };

  const look = (position: [number, number, number]) => {
    const camera = cameraRef.current;
    const controls = controlsRef.current;
    if (!camera || !controls) return;
    const model = simRenderGroupRef.current ?? (showSolidRef.current ? solidRef.current : proxyRef.current);
    if (model) {
      fitSolidView(camera, controls, model, new THREE.Vector3(...position).sub(new THREE.Vector3(0, 8, 0)));
      return;
    }
    camera.position.set(...position);
    controls.target.set(0, 8, 0);
    controls.update();
  };

  const zoomCamera = (factor: number) => {
    const camera = cameraRef.current;
    const controls = controlsRef.current;
    if (!camera || !controls) return;
    const offset = camera.position.clone().sub(controls.target);
    const max=orthographic?30000:3500;
    const nextLen = Math.max(24, Math.min(max, offset.length() * factor));
    camera.near=Math.max(.1,nextLen-3000);
    camera.far=Math.max(4000,nextLen+3000);
    camera.updateProjectionMatrix();
    offset.setLength(nextLen);
    camera.position.copy(controls.target).add(offset);
    controls.update();
  };

  const duplicateObject = (id = selectedId) => {
    if (!id) return;
    const part = placements.find((item) => item.id === id);
    if (part) {
      const copy: ScadPlacement = {
        ...part,
        id: `p${Date.now().toString(36)}${placements.length}`,
        label: `${part.label} 副本`,
        hidden: undefined,
        x: Math.min(110, part.x + 18),
        y: Math.min(110, part.y + 18),
      };
      setPlacements((prev) => [...prev, copy]);
      setSelectedId(copy.id);
      setShowSolid(false);
      setStatus(`已复制参数化元件「${part.label}」`);
      return;
    }
  };

  const removeObjectById = (id: string) => {
    setPlacements((prev) => prev.filter((part) => part.id !== id));
    if (selectedId === id) setSelectedId(null);
  };

  const toggleObjectVisibility = (id: string) => {
    const target = placements.find((item) => item.id === id);
    if (!target) return;
    const nextHidden = !target.hidden;
    setPlacements((prev) =>
      prev.map((part) => (part.id === id ? { ...part, hidden: nextHidden || undefined } : part))
    );
    if (nextHidden && hovered3dStore.getSnapshot()?.id === id) setHovered3d(null);
    if (showSolid) setShowSolid(false);
    setStatus(nextHidden ? `已隐藏场景对象「${target.label}」` : `已显示场景对象「${target.label}」`);
  };

  const [presetSort, setPresetSort] = useState('default');
  const filteredPresets = useMemo(
    () =>
      filterCadLibrary(availablePresets, presetCat, presetSearch, presetSort, {
        pack: presetPack,
        sand3dGroup,
        polyforkClass,
      }),
    [availablePresets, presetCat, presetSearch, presetSort, presetPack, sand3dGroup, polyforkClass]
  );
  const presetGroups = useMemo(() => presetPack === 'sand3d' || presetPack === 'polyfork'
    ? [{ id: presetPack, label: '', parts: filteredPresets }]
    : groupCadLibrary(filteredPresets), [filteredPresets, presetPack]);
  const sand3dPresets = useMemo(
    () => availablePresets.filter((part) => cadPartPack(part) === 'sand3d'),
    [availablePresets]
  );
  const polyforkPresets = useMemo(
    () => availablePresets.filter((part) => cadPartPack(part) === 'polyfork'),
    [availablePresets]
  );
  const categoryBasePresets = useMemo(
    () =>
      presetPack === 'all'
        ? availablePresets
        : availablePresets.filter((part) => cadPartPack(part) === presetPack),
    [availablePresets, presetPack]
  );

  const solidCount =
    placements.filter((p) => !p.hole).length;
  const holeCount =
    placements.filter((p) => p.hole).length;

  const closeMenu = () => {
    setOpenMenu(null);
    setOpenSubMenu(null);
  };
  const exitApplication = async () => {
    if (dirty && !window.confirm('当前项目有未保存的修改，确定要退出吗？')) {
      return;
    }
    intentionalExitRef.current = true;
    cancelPendingAutosave();
    await clearHostAutosave();
    const closedByHost = await exitDesktopApp();
    if (!closedByHost) {
      window.close();
    }
  };
  const runMenu = (action: () => void) => {
    closeMenu();
    action();
  };
  const menuButton = (label: string, action: () => void, disabled = false, testId?: string) => (
    <button
      type="button"
      data-testid={testId}
      disabled={disabled}
      onClick={() => runMenu(action)}
      className="flex w-full items-center justify-between gap-3 rounded px-2.5 py-1 text-left text-[#1f2428] hover:bg-[#fff3c4] hover:text-[#6b4700] disabled:opacity-40"
    >
      <span>{label}</span>
    </button>
  );

  const openInspectorTool = (fn: () => void) => {
    setShowRightPane(true);
    fn();
  };

  const renderPartsPane = () => (
    <div className="flex-1 min-w-0 min-h-0 bg-[#f4f3ec] p-2.5 overflow-y-auto space-y-3">
      <div>
        <div className="flex items-center justify-between mb-1.5">
          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#1f2428]">
            <Cpu className="w-3.5 h-3.5 text-[#b47800]" />
            3D 参数化零件库
            <span className="text-[10px] font-mono text-[#646b73]">({filteredPresets.length})</span>
          </span>
          {(presetPack !== 'all' || presetCat !== 'all' || presetSearch) && (
            <button
              type="button"
              onClick={() => { setPresetPack('all'); setPresetCat('all'); setSand3dGroup('all'); setPolyforkClass('all'); setPresetSearch(''); setPresetSort('default'); }}
              className="text-[10px] font-semibold text-[#b47800] hover:underline"
            >
              重置
            </button>
          )}
        </div>

        <div className="relative mb-2">
          <Search className="w-3.5 h-3.5 text-[#7a786b] absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={presetSearch}
            onChange={(e) => setPresetSearch(e.target.value)}
            placeholder="搜索外壳 / 舵机 / 齿轮 / 支架…"
            className="w-full rounded border border-[#c5c3b6] bg-white pl-7 pr-6 py-1 text-[11px] text-[#1f2428] placeholder:text-[#8c8a7a] focus:border-[#c98a00] focus:outline-none"
          />
          {presetSearch && (
            <button
              type="button"
              onClick={() => setPresetSearch('')}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-[11px] text-[#646b73] hover:text-[#1f2428]"
            >
              ×
            </button>
          )}
        </div>

        {presetPack !== 'sand3d' && presetPack !== 'polyfork' && (
          <div className="grid grid-cols-2 gap-1 p-0.5 mb-2 rounded bg-[#e8e7df] border border-[#cbc9bc]">
            {CAD_LIBRARY_CATEGORIES.filter((cat) => ['all', 'simulation', 'robot_drive', 'case', 'hole'].includes(cat.id)).map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setPresetCat(cat.id)}
                data-tip={cat.tip}
                data-testid={`cad-category-${cat.id}`}
                aria-pressed={presetCat === cat.id}
                className={`${cat.id==='simulation'?'col-span-2 order-first text-emerald-900 bg-emerald-50':''} py-1 px-1 rounded text-[10.5px] font-semibold inline-flex items-center justify-center transition ${
                  presetCat === cat.id
                    ? 'bg-white text-[#8c5a00] shadow-sm border border-[#d6b656]'
                    : 'text-[#5a626a] hover:text-[#1f2428]'
                }`}
              >
                <span>{cat.label}</span>
              </button>
            ))}
          </div>
        )}

        <details className="mb-2 rounded border border-[#cbc9bc] bg-white px-2 py-1.5">
          <summary className="cursor-pointer text-[10.5px] font-semibold text-[#374151] select-none">
            更多分类与专题图库 ▾
          </summary>
          <div className="pt-2 space-y-2">
            {presetPack !== 'sand3d' && presetPack !== 'polyfork' && (
              <div className="grid grid-cols-3 gap-1">
                {CAD_LIBRARY_CATEGORIES.filter((cat) => !['all', 'simulation', 'robot_drive', 'case', 'hole'].includes(cat.id)).map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setPresetCat(cat.id)}
                    data-testid={`cad-category-${cat.id}`}
                    aria-pressed={presetCat === cat.id}
                    className={`py-1 px-1 rounded text-[10px] font-semibold inline-flex items-center justify-center transition ${
                      presetCat === cat.id
                        ? 'bg-[#fff5cc] text-[#7a4f00] border border-[#d6b656]'
                        : 'bg-[#f4f3ec] text-[#5a626a] hover:text-[#1f2428]'
                    }`}
                  >
                    <span className="truncate">{cat.label}</span>
                  </button>
                ))}
              </div>
            )}
            <div className="grid grid-cols-5 gap-0.5 p-0.5 rounded bg-[#eeede5] border border-[#d4d2c5]">
              {CAD_LIBRARY_PACKS.map((pack) => (
                <button
                  key={pack.id}
                  type="button"
                  onClick={() => {
                    setPresetPack(pack.id);
                    if (pack.id === 'sand3d') setSand3dGroup('all');
                    if (pack.id === 'polyfork') setPolyforkClass('all');
                  }}
                  data-tip={pack.tip}
                  data-testid={`cad-pack-${pack.id}`}
                  aria-pressed={presetPack === pack.id}
                  className={`py-1 px-0.5 rounded text-[10px] font-semibold inline-flex items-center justify-center transition ${
                    presetPack === pack.id
                      ? 'bg-[#fff5cc] text-[#7a4f00] border border-[#d6b656]'
                      : 'text-[#5a626a] hover:text-[#1f2428]'
                  }`}
                >
                  <span className="truncate">{pack.shortLabel}</span>
                </button>
              ))}
            </div>
            {presetPack === 'sand3d' && (
              <div className="grid grid-cols-2 gap-1">
                {SAND3D_LIBRARY_GROUPS.map((grp) => (
                  <button
                    key={grp.id}
                    type="button"
                    onClick={() => setSand3dGroup(grp.id)}
                    data-testid={`cad-sand3d-group-${grp.id}`}
                    aria-pressed={sand3dGroup === grp.id}
                    className={`py-1 px-1.5 rounded text-[10px] font-semibold inline-flex items-center justify-between transition ${
                      sand3dGroup === grp.id
                        ? 'bg-sky-50 text-sky-800 border border-sky-400'
                        : 'text-[#5a626a] hover:bg-[#f4f3ec]'
                    }`}
                  >
                    <span className="truncate">{grp.label}</span>
                  </button>
                ))}
              </div>
            )}
            {presetPack === 'polyfork' && (
              <div className="space-y-1.5">
                <div className="grid grid-cols-2 gap-1">
                  {POLYFORK_LIBRARY_CLASSES.map((cls) => (
                    <button
                      key={cls.id}
                      type="button"
                      onClick={() => setPolyforkClass(cls.id)}
                      data-testid={`cad-polyfork-class-${cls.id}`}
                      aria-pressed={polyforkClass === cls.id}
                      className={`py-1 px-1.5 rounded text-[10px] font-semibold inline-flex items-center justify-between transition ${
                        polyforkClass === cls.id
                          ? 'bg-amber-50 text-amber-900 border border-amber-400'
                          : 'text-[#5a626a] hover:bg-[#f4f3ec]'
                      }`}
                    >
                      <span className="truncate">{cls.label}</span>
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  data-testid="open-polyfork-browser-btn"
                  onClick={() => setShowPolyforkModal(true)}
                  className="w-full py-1 px-2 rounded bg-amber-50 hover:bg-amber-100 border border-amber-400 text-[10.5px] font-semibold text-amber-900 inline-flex items-center justify-center gap-1 transition"
                >
                  <Sparkles className="w-3 h-3 shrink-0" />
                  <span className="truncate">打开低多边形全库</span>
                </button>
              </div>
            )}
            <div className="flex items-center gap-2 text-[10px] text-[#5a626a]">
              <span>排序</span>
              <select aria-label="3D 元件排序" value={presetSort} onChange={(e) => setPresetSort(e.target.value)} className="min-w-0 flex-1 rounded border border-[#c5c3b6] bg-white px-1.5 py-0.5 text-[#1f2428]">
                <option value="default">默认顺序</option><option value="name">名称排序</option>
              </select>
            </div>
          </div>
        </details>

        {presetCat === 'imported' && !filteredPresets.length && !presetSearch && (
          <p className="mb-2 text-xs text-[#646b73]">暂无可用模块。可在下方导入 OpenSCAD 库 ZIP。</p>
        )}
        {presetSearch && !filteredPresets.length && (
          <p className="mb-2 text-xs text-[#646b73]">未找到匹配的参数化元件。</p>
        )}

        <div className="space-y-3">
          {presetGroups.map((group) => (
            <section key={group.id} aria-label={group.label || undefined} data-testid={`cad-part-group-${group.id}`}>
              {group.label && (
                <h3 className="mb-1 flex items-center justify-between text-[11px] font-bold text-[#374151]">
                  {group.label}<span className="font-mono text-[#7a786b]">{group.parts.length}</span>
                </h3>
              )}
              <div className="grid grid-cols-2 gap-1.5">
                {group.parts.map((part) => (
                  <button
                    key={part.file}
                    data-testid={`cad-preset-${part.file}`}
                    type="button"
                    draggable
                    onDragStart={(event) => {
                      event.dataTransfer.setData(DRAG_PRESET_MIME, part.file);
                      event.dataTransfer.effectAllowed = 'copy';
                    }}
                    onClick={() => openPresetTool(part)}
                    data-tip={part.label}
                    aria-label={part.category === 'imported' ? `${part.label} · ${part.summary}` : part.label}
                    data-sub={[part.summary, part.credit].filter(Boolean).join(' · ') || '点击或拖入工作平面，打开 OpenSCAD 参数与源码实时预览器'}
                    data-tone={part.hole ? 'amber' : 'accent'}
                    className="group relative rounded border border-[#cbc9bc] bg-white hover:border-[#c98a00] hover:bg-[#fffdf2] p-2 flex flex-col items-center justify-center gap-1 text-[#1f2428] transition-all shadow-sm cursor-pointer"
                  >
                    <span className="absolute z-10 right-1 top-1 opacity-55 group-hover:opacity-100 text-[#646b73] group-hover:text-[#b47800]">
                      <Code2 className="w-3 h-3" />
                    </span>
                    {part.hole ? (
                      <span className="absolute z-10 left-1 top-1 px-1 rounded text-[9px] font-semibold bg-rose-100 text-rose-700 border border-rose-300">
                        挖孔
                      </span>
                    ) : cadPartPack(part) === 'sand3d' ? (
                      <span className="absolute z-10 left-1 top-1 px-1 rounded text-[9px] font-semibold bg-sky-100 text-sky-800 border border-sky-300">
                        S3D
                      </span>
                    ) : cadPartPack(part) === 'polyfork' ? (
                      <span className="absolute z-10 left-1 top-1 px-1 rounded text-[9px] font-semibold bg-amber-100 text-amber-800 border border-amber-300">
                        PF
                      </span>
                    ) : null}
                    <CadPartThumb part={part} />
                    <span className="text-[11px] font-semibold text-center leading-tight line-clamp-2 min-h-[2.2em]">
                      {part.label}
                    </span>
                    {part.dimsHint && (
                      <span className="text-[9px] font-mono text-[#7a786b] leading-none line-clamp-1">
                        {part.dimsHint}
                      </span>
                    )}
                    {part.polyforkClass && (
                      <span className="text-[9px] text-amber-800" title={part.credit}>
                        {part.triangles ?? 0} 面 · CC BY 4.0
                      </span>
                    )}
                  </button>
                ))}
              </div>
            </section>
          ))}
        </div>

        <details className="mt-2.5 rounded border border-[#cbc9bc] bg-white px-2.5 py-1.5 text-[11px] text-[#374151]">
          <summary className="cursor-pointer font-semibold select-none">导入自定义模块与库 ▾</summary>
          <div className="pt-2 space-y-1.5">
            <button
              type="button"
              onClick={() => void importScadDialogUnified()}
              className="w-full py-1 px-2 rounded border border-dashed border-[#b8b6a8] hover:border-[#c98a00] text-xs font-medium text-[#1f2428] bg-[#fafaf5] inline-flex items-center justify-center gap-1.5"
            >
              <Upload className="w-3.5 h-3.5 text-[#b47800]" /> 导入 .scad 为独立元件
            </button>
            <button
              type="button"
              onClick={() => libraryInputRef.current?.click()}
              className="w-full py-1 px-2 rounded border border-dashed border-[#b8b6a8] hover:border-[#c98a00] text-xs font-medium text-[#1f2428] bg-[#fafaf5] inline-flex items-center justify-center gap-1.5"
            >
              <Package className="w-3.5 h-3.5 text-[#b47800]" /> 导入 OpenSCAD 库 ZIP
            </button>
            <button
              type="button"
              data-testid="sidebar-polyfork-modal-btn"
              onClick={() => setShowPolyforkModal(true)}
              className="w-full py-1 px-2 rounded border border-amber-400 bg-amber-50 hover:bg-amber-100 text-xs font-medium text-amber-900 inline-flex items-center justify-center gap-1.5"
            >
              <Sparkles className="w-3.5 h-3.5 text-amber-700" /> Polyfork 全库转换
            </button>
            <div className="pt-1 text-[10px] text-[#5a626a] max-h-24 overflow-auto font-mono break-all space-y-0.5" data-testid="cad-library-paths">
              <div>use &lt;MCAD/involute_gears.scad&gt;</div>
              <div>include &lt;BOSL2/std.scad&gt;</div>
              <div>use &lt;lib/servos_motors.scad&gt;</div>
              <div>use &lt;lib/esp32_footprints.scad&gt;</div>
              <div>use &lt;lib/fasteners.scad&gt;</div>
              {customParts.filter(part => part.file.includes('/') && /\.scad$/i.test(part.file))
                .map(part => <div key={part.file}>{part.file}</div>)}
            </div>
          </div>
        </details>
      </div>
    </div>
  );

  return (
    <div
      ref={studioRootRef}
      style={
        {
          '--oscad-left-w': `${leftWidth}px`,
          '--oscad-right-w': `${showFem || showSim ? Math.max(rightWidth, 344) : rightWidth}px`,
          '--oscad-console-h': `${consoleHeight}px`,
        } as React.CSSProperties
      }
      className="flex-1 min-h-0 flex flex-col bg-[#ecebe3] text-[#1f2428] select-none"
    >
      {/* Hidden File Inputs */}
      <input
        ref={scadInputRef}
        type="file"
        accept=".scad,text/plain"
        className="hidden"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file) void loadScadFile(file);
        }}
      />
      <input
        ref={libraryInputRef}
        data-testid="cad-library-zip-input"
        type="file"
        accept=".zip"
        className="hidden"
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = '';
          if (file) void importScadLibrary(file);
        }}
      />
      <input
        ref={scadOpenInputRef}
        type="file"
        accept=".scadz,.scad,.csg,text/plain"
        className="hidden"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file) void loadProjectFile(file);
        }}
      />
      <input
        ref={projectOpenInputRef}
        type="file"
        accept=".scadz,.scad,.csg,.json,.zip"
        className="hidden"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file) void loadProjectFile(file);
        }}
      />

      {/* OpenSCAD-style Native Desktop Menu Bar */}
      <div className="relative z-40 h-7 shrink-0 flex items-center gap-0.5 px-1.5 border-b border-[#c5c3b6] bg-[#e8e7df] text-[12px] text-[#1f2428]">
        {openMenu && <div className="fixed inset-0 z-20" onClick={closeMenu} />}
        {(
          [
            ['file', tr('文件 (F)', 'File (F)')],
            ['edit', tr('编辑 (E)', 'Edit (E)')],
            ['design', tr('设计 (D)', 'Design (D)')],
            ['view', tr('视图 (V)', 'View (V)')],
            ['examples', tr('示例 (X)', 'Examples (X)')],
            ['language', tr('语言 (L)', 'Language (L)')],
            ['help', tr('帮助 (H)', 'Help (H)')],
          ] as const
        ).map(([id, label]) => (
          <div key={id} className="relative z-30">
            <button
              type="button"
              data-testid={`cad-menu-${id}`}
              aria-expanded={openMenu === id}
              onClick={() => setOpenMenu(openMenu === id ? null : id)}
              onMouseEnter={() => { if (openMenu && openMenu !== id) setOpenMenu(id); }}
              className={`px-2 h-6 rounded-sm text-[12px] ${
                openMenu === id
                  ? 'bg-[#fff3c4] text-[#6b4700] border border-[#d6b656]'
                  : 'hover:bg-[#dcdad0]'
              }`}
            >
              {label}
            </button>
            {openMenu === id && (
              <div
                role="menu"
                data-testid={`cad-menu-panel-${id}`}
                className={`absolute left-0 top-full mt-0.5 z-50 min-w-56 rounded border border-[#b5b3a6] bg-[#fafaf6] p-1 text-xs shadow-xl ${
                  id === 'file' || id === 'examples' ? 'overflow-visible' : 'max-h-[80vh] overflow-y-auto'
                }`}
              >
                {id === 'file' && (
                  <>
                    {menuButton('新建空白设计', () => { newProject(); })}
                    {menuButton('打开项目 / 脚本 (.scadz / .scad)…  Ctrl+O', () => void openProjectUnified())}
                    {menuButton('保存单文件项目 (.scadz)  Ctrl+S', () => void saveScadzProject(false))}
                    {menuButton('另存为 .scadz…  Ctrl+Shift+S', () => void saveScadzProject(true))}
                    {menuButton('导出设计为 .scad 文件…', () => void exportStandaloneScadFile(), false, 'cad-menu-export-scad')}
                    <div className="my-1 border-t border-[#e0ded2]" />
                    {menuButton('SCAD 多对象拆装转化器 (算法 / AI)…', () => void openScadConverterWindow(false), false, 'cad-menu-scad-converter')}
                    {menuButton('追加导入单个 .scad 元件…', () => void importScadDialogUnified())}
                    {menuButton('导入 OpenSCAD 库 (.zip)…', () => libraryInputRef.current?.click())}
                    {menuButton('导入旧版工程 (.cad.json)…', () => projectOpenInputRef.current?.click())}
                    {menuButton('存浏览器快照', saveToLibrary)}
                    {menuButton(`快照历史 (${library.length})`, () => { setShowExamples(false); setShowLibrary((v) => !v); })}
                    <div className="my-1 border-t border-[#e0ded2]" />
                    {/* 二级导出子菜单 */}
                    <div
                      className="relative"
                      onMouseEnter={() => setOpenSubMenu('export')}
                      onMouseLeave={() => setOpenSubMenu((cur) => (cur === 'export' ? null : cur))}
                    >
                      <button
                        type="button"
                        data-testid="cad-menu-export-submenu"
                        aria-haspopup="menu"
                        aria-expanded={openSubMenu === 'export'}
                        onClick={() => setOpenSubMenu((cur) => (cur === 'export' ? null : 'export'))}
                        className={`flex w-full items-center justify-between rounded px-2.5 py-1 text-left ${
                          openSubMenu === 'export' ? 'bg-[#fff3c4] text-[#6b4700]' : 'hover:bg-[#fff3c4]'
                        }`}
                      >
                        <span>更多导出格式 (3D / 工程包)</span>
                        <span className="ml-4 text-[10px] text-[#7a786b]">▸</span>
                      </button>
                      {openSubMenu === 'export' && (
                        <div
                          role="menu"
                          data-testid="cad-menu-panel-export-sub"
                          className="absolute left-full top-0 ml-0.5 z-50 min-w-60 max-h-[75vh] overflow-y-auto rounded border border-[#b5b3a6] bg-[#fafaf6] p-1 text-xs shadow-xl"
                        >
                          {menuButton('导出 SCAD (独立单文件脚本)', () => void exportStandaloneScadFile())}
                          {menuButton('导出 OpenSCAD 多文件工程包 (.zip)', () => void downloadScadProjectZip())}
                          <div className="my-1 border-t border-[#e0ded2]" />
                          {menuButton('导出 GLB (glTF 2.0 二进制)', () => void downloadGlb())}
                          {menuButton('导出 glTF (glTF 2.0 源码)', () => void downloadGltf())}
                          {menuButton('导出 STL (二进制网格)', () => void downloadStl())}
                          {menuButton('导出 STL (ASCII 文本)', () => void downloadAsciiStl())}
                          {menuButton('导出 3MF (现代切片包)', () => void download3mf())}
                          {menuButton('导出 OBJ (Wavefront)', () => void downloadObj())}
                          {menuButton('导出 PLY (多边形网格)', () => void downloadPly())}
                          {menuButton('导出 OFF (CGAL 网格)', () => void downloadOff())}
                          {menuButton('导出 AMF (增材制造 XML)', () => void downloadAmf())}
                          {menuButton('导出 WRL (VRML 2.0)', () => void downloadWrl())}
                          {menuButton('导出 USDZ (Apple AR 3D)', () => void downloadUsdz())}
                          <div className="my-1 border-t border-[#e0ded2]" />
                          {menuButton('导出 DXF (2D CAD 投影)', () => void downloadDxf())}
                          {menuButton('导出 SVG (2D 矢量图)', () => void downloadSvg())}
                          {menuButton('导出 CSG (OpenSCAD 语法树)', () => void downloadCsg())}
                          {menuButton('导出兼容 .cad.json', () => void saveStandaloneCadJson())}
                          {menuButton('导出 PNG (3D 视口截图)', () => void downloadViewportPng())}
                        </div>
                      )}
                    </div>
                    {hostStatus?.available && (
                      <>
                        <div className="my-1 border-t border-[#e0ded2]" />
                        {menuButton('关联 .scadz / .scad 文件到本程序', () => {
                          void registerScadzAssociation().then((r) => {
                            setStatus(r.message);
                            appendConsole(r.message, r.ok ? 'info' : 'warn');
                          });
                        })}
                        {menuButton('创建桌面快捷方式', () => {
                          void createDesktopShortcut().then((r) => {
                            setStatus(r.message);
                            appendConsole(r.message, r.ok ? 'info' : 'warn');
                          });
                        })}
                      </>
                    )}
                    <div className="my-1 border-t border-[#e0ded2]" />
                    {menuButton('退出 (Exit)  Alt+F4', () => void exitApplication())}
                  </>
                )}
                {id === 'edit' && (
                  <>
                    {menuButton('撤销  Ctrl+Z', undoDesign, historyCounts.past === 0)}
                    {menuButton('重做  Ctrl+Y', redoDesign, historyCounts.future === 0)}
                    <div className="my-1 border-t border-[#e0ded2]" />
                    {menuButton('复制选中零件', () => duplicateObject(), !selectedPart)}
                    {menuButton('删除选中零件  Del', removeSelected, !selectedPart)}
                    {menuButton('恢复自动同步脚本', () => setScript(null), script === null)}
                  </>
                )}
                {id === 'design' && (
                  <>
                    {menuButton('预览渲染 (F5)', () => void renderSolid(), rendering)}
                    {menuButton('实体布尔合并 (F6)', () => void renderSolid(), rendering)}
                    {rendering && menuButton('取消当前渲染', () => void cancelActiveSolidRender())}
                    {menuButton(autoPreview ? '✓ 调参自动预览' : '  调参自动预览', () => setAutoPreview((v) => !v))}
                    {menuButton('清除渲染缓存', () => { clearRenderCache(); setStatus('已清除 OpenSCAD 几何缓存'); appendConsole('几何渲染缓存已清空', 'info'); })}
                    <div className="my-1 border-t border-[#e0ded2]" />
                    {menuButton('AI 智能建模 / 修复报错', () => openAiGenerator(script ? 'edit' : 'scene', ''))}
                    {menuButton('草图建模', () => openInspectorTool(toggleSketch), script !== null)}
                    {menuButton('测量尺寸', () => openInspectorTool(() => {
                      setSketchMode('select');
                      setFaceMate(null);
                      setHovered3d(null);
                      setMeasurement(measurement ? null : { kind: 'distance', snap: true, picks: [] });
                    }))}
                    {menuButton('平面配合', () => openInspectorTool(() => { faceMate?.mode === 'plane' ? setFaceMate(null) : startFaceMate('plane'); }), placements.length < 2 || script !== null)}
                    {menuButton('同轴配合', () => openInspectorTool(() => { faceMate?.mode === 'axis' ? setFaceMate(null) : startFaceMate('axis'); }), placements.length < 2 || script !== null)}
                    {menuButton(showSim ? '退出仿真' : '运动仿真', () => {
                      if (showSim) {
                        sim.stopAndReset();
                        sim.setJointDraft(null);
                        setShowSim(false);
                      } else {
                        openInspectorTool(() => {
                          setShowSolid(false);
                          setShowSim(true);
                        });
                      }
                    }, script !== null)}
                    {menuButton('有限元受力测试 (FEM · Labs)', () => openInspectorTool(() => setShowFem((open) => !open)))}
                    {hostStatus?.engineReady && Boolean(hostStatus?.features?.legacyOpenScadGui) && (
                      <>
                        <div className="my-1 border-t border-[#e0ded2]" />
                        {menuButton('用官方 OpenSCAD 原界面打开', () => {
                          void openOfficialOpenScadGui(source).then((r) => setStatus(r.message));
                        })}
                      </>
                    )}
                  </>
                )}
                {id === 'view' && (
                  <>
                    {menuButton(!showSolid ? '✓ 积木零件编辑视图' : '  积木零件编辑视图', () => setShowSolid(false))}
                    {menuButton(showSolid ? '✓ OpenSCAD 实体预览' : '  OpenSCAD 实体预览', () => { if (stl) setShowSolid(true); else void renderSolid(); })}
                    <div className="my-1 border-t border-[#e0ded2]" />
                    {menuButton(orthographic ? '✓ 正交投影 (Orthogonal)' : '  正交投影 (Orthogonal)', () => setOrthographic(true))}
                    {menuButton(!orthographic ? '✓ 透视投影 (Perspective)' : '  透视投影 (Perspective)', () => setOrthographic(false))}
                    {menuButton(showEdges ? '✓ 显示边线 (Show Edges)' : '  显示边线 (Show Edges)', () => setShowEdges((v) => !v))}
                    {menuButton(wireframe ? '✓ 线框模式 (Wireframe)' : '  线框模式 (Wireframe)', () => setWireframe((v) => !v))}
                    {menuButton(showWorkGrid ? '✓ 显示坐标轴与网格' : '  显示坐标轴与网格', () => setShowWorkGrid((v) => !v))}
                    {menuButton(showAnimBar ? '✓ 动画时间轴 ($t)' : '  动画时间轴 ($t)', () => setShowAnimBar((v) => !v))}
                    {menuButton(showViewportTools ? '✓ 剖切与辅助线' : '  剖切与辅助线', () => openInspectorTool(() => setShowViewportTools((v) => !v)))}
                    {menuButton(showInference ? '✓ 捕捉提示' : '  捕捉提示', () => setShowInference((v) => !v))}
                    <div className="my-1 border-t border-[#e0ded2]" />
                    <div className="px-2 py-0.5 text-[10px] font-bold text-[#7a786b]">OpenSCAD 视口配色</div>
                    {OPENSCAD_COLOR_SCHEMES.map((scheme) => (
                      <button
                        key={scheme.id}
                        type="button"
                        onClick={() => runMenu(() => setColorSchemeId(scheme.id))}
                        className="flex w-full items-center gap-2 rounded px-2.5 py-1 text-left hover:bg-[#fff3c4]"
                      >
                        <span className="w-3 h-3 rounded-sm border border-stone-400 shrink-0" style={{ background: scheme.backgroundCss }} />
                        <span className="truncate">{colorSchemeId === scheme.id ? `✓ ${scheme.label}` : scheme.label}</span>
                      </button>
                    ))}
                    <div className="my-1 border-t border-[#e0ded2]" />
                    {menuButton(showLeftPane ? '✓ 左侧 3D 零件库' : '  左侧 3D 零件库', () => setShowLeftPane((v) => !v))}
                    {menuButton(showRightPane ? '✓ 右侧属性检查器' : '  右侧属性检查器', () => setShowRightPane((v) => !v))}
                    {menuButton(showConsole ? '✓ 底部控制台 (Console)' : '  底部控制台 (Console)', () => setShowConsole((v) => !v))}
                    {menuButton('重置各面板默认尺寸', () => {
                      setLeftWidth(264);
                      setRightWidth(288);
                      setConsoleHeight(140);
                      try {
                        localStorage.removeItem('oscad-pane-left-w');
                        localStorage.removeItem('oscad-pane-right-w');
                        localStorage.removeItem('oscad-pane-console-h');
                      } catch { }
                    })}
                  </>
                )}
                {id === 'examples' && (
                  <>
                    {[
                      {group:'transmission',label:'传动示例',items:transmissionExamples},
                      {group:'robot',label:'机器人示例',items:robotExamples}
                    ].map(({group,label,items})=>(
                    <div key={group}
                      className="relative"
                      onMouseEnter={() => setOpenSubMenu(group)}
                      onMouseLeave={() => setOpenSubMenu((cur) => (cur === group ? null : cur))}
                    >
                      <button
                        type="button"
                        data-testid={`cad-menu-${group}-submenu`}
                        aria-haspopup="menu"
                        aria-expanded={openSubMenu === group}
                        onClick={() => setOpenSubMenu(group)}
                        className={`flex w-full items-center justify-between rounded px-2.5 py-1 text-left font-semibold ${
                          openSubMenu === group ? 'bg-[#fff3c4] text-[#6b4700]' : 'hover:bg-[#fff3c4] text-[#1f2428]'
                        }`}
                      >
                        <span>{label} ({items.length} 讲)</span>
                        <span className="ml-4 text-[10px] text-[#7a786b]">▸</span>
                      </button>
                      {openSubMenu === group && (
                        <div
                          role="menu"
                          data-testid={`cad-menu-panel-${group}-sub`}
                          className="absolute left-full top-0 z-50 min-w-60 max-h-[75vh] overflow-y-auto rounded border border-[#b5b3a6] bg-[#fafaf6] p-1 text-xs shadow-xl"
                        >
                          {items.map((tpl) => (
                            <button
                              key={tpl.id} data-testid={`cad-example-${tpl.id}`}
                              type="button"
                              onClick={() => runMenu(() => loadCadExample(tpl))}
                              className="flex w-full items-center justify-between gap-2 rounded px-2.5 py-1 text-left hover:bg-[#fff3c4]"
                            >
                              <span className="truncate font-medium">{tpl.title}</span>
                              <span className="text-[10px] text-[#7a786b] shrink-0">{tpl.design.placements.length} 件</span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                    ))}
                    <div className="my-1 border-t border-[#e0ded2]" />
                    {menuButton(`打开 3D 机械装配示例库 (${componentExamples.length})…`, () => { setShowLibrary(false); setShowExamples(true); })}
                  </>
                )}
                {id === 'language' && (
                  <div data-no-i18n>
                    <button
                      type="button"
                      data-testid="cad-lang-auto"
                      onClick={() => runMenu(() => {
                        setUiLangPref('auto');
                        setStatus(systemLang === 'en' ? 'UI language: Auto (Following system · English)' : '界面语言：已设为自动跟随系统（简体中文）');
                      })}
                      className="flex w-full items-center justify-between rounded px-2.5 py-1 text-left hover:bg-[#fff3c4]"
                    >
                      <span>{uiLangPref === 'auto' ? '✓ ' : '  '}{tr('自动跟随系统 (Auto)', 'Auto (Follow System)')}</span>
                      <span className="ml-3 text-[10px] text-[#7a786b]">{systemLang === 'en' ? 'EN' : '中文'}</span>
                    </button>
                    <button
                      type="button"
                      data-testid="cad-lang-zh"
                      onClick={() => runMenu(() => {
                        setUiLangPref('zh');
                        setStatus('界面语言已切换为简体中文');
                      })}
                      className="flex w-full items-center justify-between rounded px-2.5 py-1 text-left hover:bg-[#fff3c4]"
                    >
                      <span>{uiLangPref === 'zh' ? '✓ ' : '  '}简体中文</span>
                      <span className="ml-3 text-[10px] text-[#7a786b]">zh-CN</span>
                    </button>
                    <button
                      type="button"
                      data-testid="cad-lang-en"
                      onClick={() => runMenu(() => {
                        setUiLangPref('en');
                        setStatus('UI language switched to English');
                      })}
                      className="flex w-full items-center justify-between rounded px-2.5 py-1 text-left hover:bg-[#fff3c4]"
                    >
                      <span>{uiLangPref === 'en' ? '✓ ' : '  '}English</span>
                      <span className="ml-3 text-[10px] text-[#7a786b]">en-US</span>
                    </button>
                  </div>
                )}
                {id === 'help' && (
                  <>
                    {menuButton('OpenSCAD 语法速查表 (Cheat Sheet)', () => setShowCheatSheet(true))}
                    {menuButton('关于 AISCAD…', () => setShowAboutModal(true))}
                  </>
                )}
              </div>
            )}
          </div>
        ))}
        <div className="flex-1" />
        <span className="text-[11px] text-[#5a626a] pr-2 hidden md:inline font-mono" title={currentFilePath || undefined}>
          {openedFile ? `${openedFile}${dirty ? ' *' : ''}` : `${title || tr('未命名', 'untitled')}.scadz${dirty ? ' *' : ''}`}
          {dirty && lastAutosaveAt ? ` · ${tr('临时已存', 'Autosaved')} ${lastAutosaveAt}` : ''}
        </span>
        <label
          data-no-i18n
          className="inline-flex items-center gap-1 rounded border border-[#c5c3b6] bg-[#f7f6f0] hover:bg-white px-1.5 h-5 text-[11px] text-[#3a4046] shrink-0"
          title={tr('切换界面语言（支持自动跟随系统 / 中英双语）', 'Switch UI Language (Auto / 中文 / English)')}
        >
          <span className="text-[10px] font-semibold text-[#7a786b] select-none">{uiLang === 'en' ? 'EN' : '中'}</span>
          <select
            data-testid="cad-lang-select"
            aria-label="UI Language"
            value={uiLangPref}
            onChange={(e) => {
              const next = e.target.value as UiLanguagePref;
              setUiLangPref(next);
            }}
            className="bg-transparent text-[11px] font-medium text-[#1f2428] focus:outline-none cursor-pointer"
          >
            <option value="auto">{uiLang === 'en' ? 'Auto' : '自动'}</option>
            <option value="zh">中文</option>
            <option value="en">English</option>
          </select>
        </label>
      </div>

      {/* OpenSCAD Classic Compact Icon Toolbar */}
      <div role="toolbar" aria-label="建模工具" className="m2-studio-subbar h-10 shrink-0 flex items-center gap-1.5 px-2.5 border-b border-[#c5c3b6] bg-[#f3f2eb]">
        <button type="button" aria-label="切换零件库" title="切换零件库" aria-pressed={showLeftPane}
          onClick={() => setShowLeftPane(v => !v)} className="studio-dock-toggle"><span /></button>
        <button type="button" aria-label="切换属性面板" title="切换属性面板" aria-pressed={showRightPane}
          onClick={() => setShowRightPane(v => !v)} className="studio-dock-toggle dock-right"><span /></button>
        <input
          value={title}
          onChange={(e) => { setTitle(e.target.value); setDirty(true); }}
          placeholder="项目名称"
          title="当前单文件项目名称（保存为 .scadz）"
          className="w-32 sm:w-40 bg-white border border-[#c5c3b6] focus:border-[#c98a00] rounded px-2 py-0.5 text-xs font-semibold text-[#1f2428] focus:outline-none shrink-0"
        />

        <div className="h-5 w-px bg-[#d0cec0] mx-0.5" />

        <button type="button" onClick={() => newProject()} title="新建设计"
          className="h-7 px-2 rounded border border-[#cbc9bc] bg-white hover:bg-[#faf8ee] text-[#1f2428] inline-flex items-center gap-1 text-xs shrink-0">
          <FilePlus2 className="w-3.5 h-3.5 text-[#5a626a]" />
          <span className="hidden 2xl:inline">新建</span>
        </button>
        <button type="button" onClick={() => void openProjectUnified()} title="打开 .scadz 单文件项目 (Ctrl+O)"
          className="h-7 px-2 rounded border border-[#cbc9bc] bg-white hover:bg-[#faf8ee] text-[#1f2428] inline-flex items-center gap-1 text-xs shrink-0">
          <FolderOpen className="w-3.5 h-3.5 text-[#b47800]" />
          <span className="hidden xl:inline">打开</span>
        </button>
        <button type="button" onClick={() => void saveScadzProject(false)} title="保存为 .scadz 单文件项目 (Ctrl+S)"
          className="h-7 px-2 rounded border border-[#cbc9bc] bg-white hover:bg-[#faf8ee] text-[#1f2428] inline-flex items-center gap-1 text-xs font-medium shrink-0">
          <Save className="w-3.5 h-3.5 text-[#2563eb]" />
          <span className="hidden xl:inline">保存 .scadz</span>
        </button>
        <button type="button" onClick={() => void importScadDialogUnified()} title="导入外部 .scad 文件为独立 3D 元件"
          className="h-7 px-2 rounded border border-[#cbc9bc] bg-white hover:bg-[#faf8ee] text-[#1f2428] inline-flex items-center gap-1 text-xs shrink-0">
          <Upload className="w-3.5 h-3.5 text-[#0f766e]" />
          <span className="hidden xl:inline">导入 .scad</span>
        </button>

        <div className="inline-flex items-center gap-0.5 shrink-0">
          <button type="button" data-testid="cad-undo-btn" disabled={historyCounts.past === 0} onClick={undoDesign} title="撤销 (Ctrl+Z)"
            className="w-7 h-7 rounded border border-[#cbc9bc] bg-white hover:bg-[#faf8ee] disabled:opacity-35 text-[#1f2428] inline-flex items-center justify-center">
            <Undo2 className="w-3.5 h-3.5" />
          </button>
          <button type="button" data-testid="cad-redo-btn" disabled={historyCounts.future === 0} onClick={redoDesign} title="重做 (Ctrl+Y)"
            className="w-7 h-7 rounded border border-[#cbc9bc] bg-white hover:bg-[#faf8ee] disabled:opacity-35 text-[#1f2428] inline-flex items-center justify-center">
            <Redo2 className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="h-5 w-px bg-[#d0cec0] mx-0.5" />

        {/* OpenSCAD Iconic F5 Preview & Cancelable Render Button */}
        <button
          type="button"
          data-testid="cad-render-f5-btn"
          onClick={() => (rendering ? void cancelActiveSolidRender() : void renderSolid())}
          title={rendering ? '正在编译渲染，点击立即取消任务' : '预览与布尔渲染 (F5 / F6)'}
          className={`h-7 px-2.5 rounded border inline-flex items-center gap-1.5 text-xs font-bold shadow-sm shrink-0 ${
            rendering
              ? 'border-rose-500 bg-rose-50 hover:bg-rose-100 text-rose-800'
              : 'border-[#c59600] bg-[#f9d72c] hover:bg-[#f2ca16] text-[#2a1f00]'
          }`}
        >
          {rendering ? <Loader2 className="w-3.5 h-3.5 animate-spin text-rose-600" /> : <Play className="w-3.5 h-3.5 fill-current" />}
          <span>{rendering ? `取消${renderElapsedSec > 0 ? ` ${renderElapsedSec}s` : '…'}` : '预览 F5'}</span>
        </button>

        {/* View Mode Switch */}
        <div className="inline-flex items-center p-0.5 rounded bg-[#e4e2d8] border border-[#cbc9bc] shrink-0">
          <button
            type="button"
            onClick={() => setShowSolid(false)}
            title="积木零件编辑视图"
            className={`px-2 py-0.5 rounded text-[11px] font-semibold inline-flex items-center gap-1 ${
              !showSolid ? 'bg-white text-[#8c5a00] shadow-sm' : 'text-[#5a626a] hover:text-[#1f2428]'
            }`}
          >
            <Box className="w-3 h-3" />
            <span className="hidden lg:inline">零件</span>
          </button>
          <button
            type="button"
            onClick={() => { if (stl) setShowSolid(true); else void renderSolid(); }}
            aria-pressed={Boolean(showSolid && stl)}
            title="OpenSCAD 实体视图 (F6)"
            className={`px-2 py-0.5 rounded text-[11px] font-semibold inline-flex items-center gap-1 ${
              showSolid && stl ? 'bg-white text-[#8c5a00] shadow-sm' : 'text-[#5a626a] hover:text-[#1f2428]'
            }`}
          >
            <Boxes className="w-3 h-3" />
            <span className="hidden lg:inline">实体</span>
          </button>
        </div>

        {/* Multi-Format 3D Export Dropdown */}
        <div className="relative shrink-0">
          <button
            type="button"
            data-testid="cad-export-dropdown-btn"
            onClick={() => { setShowMoreTools(false); setShowExportMenu((v) => !v); }}
            title="导出 GLB / glTF / STL / 3MF / OBJ / PLY / OFF / AMF / WRL / USDZ / DXF / SVG / CSG"
            className="h-7 px-2.5 rounded border border-[#2b6cb0]/60 bg-[#eef5ff] hover:bg-[#dbeafe] text-[#1e40af] inline-flex items-center gap-1 text-xs font-semibold"
          >
            <Download className="w-3.5 h-3.5" />
            <span>导出 3D ▾</span>
          </button>
          {showExportMenu && (
            <>
              <div className="fixed inset-0 z-40" onClick={() => setShowExportMenu(false)} />
              <div className="absolute left-0 top-full mt-1 z-50 w-72 max-h-[75vh] overflow-auto rounded border border-[#b5b3a6] bg-[#fafaf6] shadow-2xl p-2 text-xs space-y-2">
                <div>
                  <div className="px-1.5 py-0.5 text-[10px] font-bold text-[#7a786b]">现代 3D 源格式与场景 (含材质/多部件)</div>
                  <div className="grid grid-cols-2 gap-1 mt-1">
                    <button type="button" data-testid="cad-export-glb-btn" onClick={() => { setShowExportMenu(false); void downloadGlb(); }}
                      className="rounded border border-[#d6b656] bg-[#fff8dc] hover:bg-[#ffefb0] px-2 py-1.5 text-left font-bold text-[#6b4700]">
                      .GLB (glTF 2.0)
                    </button>
                    <button type="button" data-testid="cad-export-gltf-btn" onClick={() => { setShowExportMenu(false); void downloadGltf(); }}
                      className="rounded border border-[#cbc9bc] bg-white hover:bg-[#f2f1ea] px-2 py-1.5 text-left font-medium">
                      .glTF (JSON)
                    </button>
                    <button type="button" data-testid="cad-export-3mf-btn" onClick={() => { setShowExportMenu(false); void download3mf(); }}
                      className="rounded border border-[#cbc9bc] bg-white hover:bg-[#f2f1ea] px-2 py-1.5 text-left font-medium">
                      .3MF (切片工程)
                    </button>
                    <button type="button" onClick={() => { setShowExportMenu(false); void downloadUsdz(); }}
                      className="rounded border border-[#cbc9bc] bg-white hover:bg-[#f2f1ea] px-2 py-1.5 text-left font-medium">
                      .USDZ (AR 3D)
                    </button>
                  </div>
                </div>
                <div className="border-t border-[#e0ded2] pt-1.5">
                  <div className="px-1.5 py-0.5 text-[10px] font-bold text-[#7a786b]">经典 3D 网格格式</div>
                  <div className="grid grid-cols-2 gap-1 mt-1">
                    <button type="button" onClick={() => { setShowExportMenu(false); void downloadStl(); }}
                      className="rounded border border-[#cbc9bc] bg-white hover:bg-[#f2f1ea] px-2 py-1 text-left font-medium">.STL (二进制)</button>
                    <button type="button" onClick={() => { setShowExportMenu(false); void downloadAsciiStl(); }}
                      className="rounded border border-[#cbc9bc] bg-white hover:bg-[#f2f1ea] px-2 py-1 text-left font-medium">.STL (ASCII)</button>
                    <button type="button" data-testid="cad-export-obj-btn" onClick={() => { setShowExportMenu(false); void downloadObj(); }}
                      className="rounded border border-[#cbc9bc] bg-white hover:bg-[#f2f1ea] px-2 py-1 text-left font-medium">.OBJ (Wavefront)</button>
                    <button type="button" onClick={() => { setShowExportMenu(false); void downloadPly(); }}
                      className="rounded border border-[#cbc9bc] bg-white hover:bg-[#f2f1ea] px-2 py-1 text-left font-medium">.PLY (网格/点云)</button>
                    <button type="button" onClick={() => { setShowExportMenu(false); void downloadOff(); }}
                      className="rounded border border-[#cbc9bc] bg-white hover:bg-[#f2f1ea] px-2 py-1 text-left font-medium">.OFF (CGAL)</button>
                    <button type="button" onClick={() => { setShowExportMenu(false); void downloadAmf(); }}
                      className="rounded border border-[#cbc9bc] bg-white hover:bg-[#f2f1ea] px-2 py-1 text-left font-medium">.AMF (XML)</button>
                    <button type="button" onClick={() => { setShowExportMenu(false); void downloadWrl(); }}
                      className="rounded border border-[#cbc9bc] bg-white hover:bg-[#f2f1ea] px-2 py-1 text-left font-medium">.WRL (VRML)</button>
                    <button type="button" onClick={() => { setShowExportMenu(false); void downloadViewportPng(); }}
                      className="rounded border border-[#cbc9bc] bg-white hover:bg-[#f2f1ea] px-2 py-1 text-left font-medium">.PNG (视口截图)</button>
                  </div>
                </div>
                <div className="border-t border-[#e0ded2] pt-1.5">
                  <div className="px-1.5 py-0.5 text-[10px] font-bold text-[#7a786b]">2D 工程图与 OpenSCAD 源码</div>
                  <div className="grid grid-cols-2 gap-1 mt-1">
                    <button type="button" onClick={() => { setShowExportMenu(false); void downloadDxf(); }}
                      className="rounded border border-[#cbc9bc] bg-white hover:bg-[#f2f1ea] px-2 py-1 text-left font-medium">.DXF (2D CAD)</button>
                    <button type="button" onClick={() => { setShowExportMenu(false); void downloadSvg(); }}
                      className="rounded border border-[#cbc9bc] bg-white hover:bg-[#f2f1ea] px-2 py-1 text-left font-medium">.SVG (2D 矢量)</button>
                    <button type="button" onClick={() => { setShowExportMenu(false); void downloadCsg(); }}
                      className="rounded border border-[#cbc9bc] bg-white hover:bg-[#f2f1ea] px-2 py-1 text-left font-medium">.CSG (语法树)</button>
                    <button type="button" onClick={() => { setShowExportMenu(false); void downloadMainScad(); }}
                      className="rounded border border-[#cbc9bc] bg-white hover:bg-[#f2f1ea] px-2 py-1 text-left font-medium">.SCAD (纯源码)</button>
                  </div>
                </div>
              </div>
            </>
          )}
        </div>

        <div className="flex-1" />

        <button
          type="button"
          data-testid="cad-examples-btn"
          onClick={() => { setShowLibrary(false); setShowExamples((v) => !v); }}
          title={`加载内置 ${allCadExamples.length || ''} 3D 示例装配`}
          className={`h-7 px-2 rounded border text-xs font-medium inline-flex items-center gap-1 shrink-0 ${
            showExamples ? 'bg-[#eef5ff] text-[#1e40af] border-[#60a5fa]' : 'bg-white hover:bg-[#faf8ee] text-[#1f2428] border-[#cbc9bc]'
          }`}
        >
          <Package className="w-3.5 h-3.5 text-[#2563eb]" />
          <span className="hidden lg:inline">示例</span>
        </button>

        <button
          type="button"
          data-testid="cad-sim-toggle-btn"
          aria-pressed={showSim}
          disabled={script !== null}
          onClick={() => {
            if (showSim) {
              sim.stopAndReset();
              sim.setJointDraft(null);
              setShowSim(false);
            } else {
              openInspectorTool(() => {
                setShowSolid(false);
                setShowSim(true);
              });
            }
          }}
          title={
            showSim
              ? '退出仿真模式并恢复常规 CAD 建模状态'
              : '打开机械运动仿真工作台（支持电机/舵机、齿轮连杆与时序关键帧）'
          }
          className={`h-7 px-2.5 rounded border inline-flex items-center gap-1 text-xs font-semibold shrink-0 transition-colors disabled:opacity-40 ${
            showSim
              ? 'border-rose-600 bg-rose-600 hover:bg-rose-700 text-white shadow-sm'
              : 'border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-900'
          }`}
        >
          <Zap className={`w-3.5 h-3.5 ${showSim ? 'text-amber-200' : 'text-emerald-600'} ${sim.isSimActive ? 'animate-pulse' : ''}`} />
          <span>{showSim ? '退出仿真' : '物理仿真'}</span>
        </button>

        <button
          type="button"
          data-testid="cad-fem-toggle-btn"
          aria-label="强度仿真"
          aria-pressed={showFem}
          onClick={() => openInspectorTool(() => setShowFem((open) => !open))}
          title="打开机械有限元强度仿真（施加力/压强/扭矩、应力变形云图与屈服安全系数校核）"
          className={`h-7 px-2 rounded border inline-flex items-center gap-1 text-xs font-semibold shrink-0 transition-colors ${
            showFem
              ? 'border-teal-700 bg-teal-600 hover:bg-teal-700 text-white shadow-sm'
              : 'border-teal-300 bg-teal-50 hover:bg-teal-100 text-teal-900'
          }`}
        >
          <Radar className={`w-3.5 h-3.5 ${showFem ? 'text-teal-100' : 'text-teal-600'}`} />
          <span className="hidden xl:inline">{showFem ? '退出强度' : '强度'}</span>
        </button>

        <button
          type="button"
          data-testid="cad-ai-generate-btn"
          onClick={() => openAiGenerator(script ? 'edit' : 'scene', '')}
          title="AI 智能生成 / 修改 OpenSCAD 模型"
          className="h-7 px-2 rounded border border-violet-300 bg-violet-50 hover:bg-violet-100 text-violet-900 inline-flex items-center gap-1 text-xs font-semibold shrink-0"
        >
          <Sparkles className="w-3.5 h-3.5 text-violet-600" />
          <span className="inline">AI 建模</span>
        </button>

        <button
          type="button"
          onClick={() => setShowCheatSheet(true)}
          title="打开 OpenSCAD 语法速查表"
          className="h-7 px-2 rounded border border-[#cbc9bc] bg-white hover:bg-[#faf8ee] text-[#1f2428] inline-flex items-center gap-1 text-xs shrink-0"
        >
          <BookOpen className="w-3.5 h-3.5 text-[#a16c00]" />
          <span className="hidden xl:inline">速查表</span>
        </button>

        {/* Engineering Tools Dropdown (Preserving ALL existing CAD tools!) */}
        <div className="relative shrink-0">
          <button
            ref={moreToolsBtnRef}
            type="button"
            onClick={() => { setShowExportMenu(false); setShowMoreTools((v) => !v); }}
            aria-expanded={showMoreTools}
            className={`h-7 px-2.5 rounded border text-xs font-semibold inline-flex items-center gap-1 ${
              showMoreTools || measurement !== null || showViewportTools || showSketch || showFem || showSim || faceMate !== null
                ? 'bg-[#fff5cc] border-[#c5a028] text-[#6b4700]'
                : 'bg-white hover:bg-[#faf8ee] border-[#cbc9bc] text-[#1f2428]'
            }`}
          >
            <span>工程工具 ▾</span>
          </button>

          {showMoreTools && (() => {
            const rect = moreToolsBtnRef.current?.getBoundingClientRect();
            const menuWidth = 288;
            const left = rect
              ? Math.max(8, Math.min(window.innerWidth - menuWidth - 8, rect.right - menuWidth))
              : undefined;
            const top = rect ? rect.bottom + 4 : undefined;
            return (
            <>
              <div className="fixed inset-0 z-40" onClick={() => setShowMoreTools(false)} />
              <div
                style={left !== undefined && top !== undefined ? { position: 'fixed', left, top } : undefined}
                className={`${left !== undefined ? '' : 'absolute right-0 top-full mt-1 '}z-50 w-72 max-h-[75vh] overflow-auto rounded border border-[#b5b3a6] bg-[#fafaf6] shadow-2xl p-2 text-xs space-y-2`}
              >
                <div>
                  <div className="px-1.5 py-0.5 text-[10px] font-bold text-[#7a786b]">建模、测量与工程分析</div>
                  <div className="grid grid-cols-2 gap-1 mt-1">
                    <button type="button" aria-pressed={showSketch} disabled={script !== null}
                      onClick={() => { openInspectorTool(toggleSketch); setShowMoreTools(false); }}
                      className="flex items-center gap-1.5 rounded border border-[#dedcd0] bg-white hover:bg-[#fff8dc] px-2 py-1.5 text-[#1f2428] disabled:opacity-40">
                      <Shapes className="h-3.5 w-3.5 text-sky-600" />草图建模
                    </button>
                    <button type="button" aria-pressed={measurement !== null}
                      onClick={() => {
                        openInspectorTool(() => {
                          setSketchMode('select');
                          setFaceMate(null);
                          setHovered3d(null);
                          setMeasurement(measurement ? null : { kind: 'distance', snap: true, picks: [] });
                        });
                        setShowMoreTools(false);
                      }}
                      className="flex items-center gap-1.5 rounded border border-[#dedcd0] bg-white hover:bg-[#fff8dc] px-2 py-1.5 text-[#1f2428]">
                      <Ruler className="h-3.5 w-3.5 text-amber-600" />测量尺寸
                    </button>
                    <button type="button" aria-pressed={showViewportTools}
                      onClick={() => { openInspectorTool(() => setShowViewportTools(!showViewportTools)); setShowMoreTools(false); }}
                      className="flex items-center gap-1.5 rounded border border-[#dedcd0] bg-white hover:bg-[#fff8dc] px-2 py-1.5 text-[#1f2428]">
                      <Scissors className="h-3.5 w-3.5 text-violet-600" />剖切与辅助
                    </button>
                    <button type="button" aria-pressed={faceMate?.mode === 'plane'} disabled={placements.length < 2 || script !== null}
                      onClick={() => { openInspectorTool(() => { faceMate?.mode === 'plane' ? setFaceMate(null) : startFaceMate('plane'); }); setShowMoreTools(false); }}
                      className="flex items-center gap-1.5 rounded border border-[#dedcd0] bg-white hover:bg-[#fff8dc] px-2 py-1.5 text-[#1f2428] disabled:opacity-40">
                      <Layers className="h-3.5 w-3.5 text-sky-600" />平面配合
                    </button>
                    <button type="button" aria-pressed={faceMate?.mode === 'axis'} disabled={placements.length < 2 || script !== null}
                      onClick={() => { openInspectorTool(() => { faceMate?.mode === 'axis' ? setFaceMate(null) : startFaceMate('axis'); }); setShowMoreTools(false); }}
                      className="flex items-center gap-1.5 rounded border border-[#dedcd0] bg-white hover:bg-[#fff8dc] px-2 py-1.5 text-[#1f2428] disabled:opacity-40">
                      <CircleDashed className="h-3.5 w-3.5 text-sky-600" />同轴配合
                    </button>
                    <button type="button" aria-pressed={showSim} disabled={script !== null}
                      onClick={() => {
                        if (showSim) {
                          sim.stopAndReset();
                          sim.setJointDraft(null);
                          setShowSim(false);
                        } else {
                          openInspectorTool(() => { setShowSolid(false); setShowSim(true); });
                        }
                        setShowMoreTools(false);
                      }}
                      className={`flex items-center gap-1.5 rounded border px-2 py-1.5 font-semibold disabled:opacity-40 ${
                        showSim
                          ? 'border-rose-600 bg-rose-600 hover:bg-rose-700 text-white'
                          : 'border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-950'
                      }`}>
                      <Zap className={`h-3.5 w-3.5 ${showSim ? 'text-amber-200' : 'text-emerald-600'}`} />
                      {showSim ? '退出仿真' : '运动仿真'}
                    </button>
                    <button type="button" aria-pressed={showFem} aria-label="有限元受力测试"
                      onClick={() => { openInspectorTool(() => setShowFem((open) => !open)); setShowMoreTools(false); }}
                      className="flex items-center gap-1.5 rounded border border-[#dedcd0] bg-white hover:bg-[#fff8dc] px-2 py-1.5 text-[#1f2428]">
                      <Radar className="h-3.5 w-3.5 text-emerald-600" />受力测试 (FEM)
                    </button>
                    <button type="button" aria-pressed={showInference}
                      onClick={() => setShowInference((enabled) => !enabled)}
                      className="flex items-center gap-1.5 rounded border border-[#dedcd0] bg-white hover:bg-[#fff8dc] px-2 py-1.5 text-[#1f2428]">
                      <Compass className="h-3.5 w-3.5 text-emerald-600" />捕捉提示
                    </button>
                    <button type="button" aria-pressed={showAnimBar}
                      onClick={() => { setShowAnimBar((v) => !v); setShowMoreTools(false); }}
                      className="flex items-center gap-1.5 rounded border border-[#dedcd0] bg-white hover:bg-[#fff8dc] px-2 py-1.5 text-[#1f2428]">
                      <Film className="h-3.5 w-3.5 text-amber-700" />动画 $t
                    </button>
                  </div>
                </div>
                <div className="border-t border-[#e0ded2] pt-1.5">
                  <div className="px-1.5 py-0.5 text-[10px] font-bold text-[#7a786b]">快照、兼容存档与关于</div>
                  <div className="grid grid-cols-2 gap-1 mt-1">
                    <button type="button" onClick={() => { saveToLibrary(); setShowMoreTools(false); }}
                      className="flex items-center gap-1.5 rounded border border-[#dedcd0] bg-white hover:bg-[#fff8dc] px-2 py-1.5 text-[#1f2428]">
                      <BookmarkPlus className="w-3.5 h-3.5 text-amber-600" />存浏览器快照
                    </button>
                    <button type="button" onClick={() => { setShowLibrary((v) => !v); setShowMoreTools(false); }}
                      className="flex items-center gap-1.5 rounded border border-[#dedcd0] bg-white hover:bg-[#fff8dc] px-2 py-1.5 text-[#1f2428]">
                      <History className="w-3.5 h-3.5 text-sky-600" />快照历史 ({library.length})
                    </button>
                    <button type="button" onClick={() => { void saveStandaloneCadJson(); setShowMoreTools(false); }}
                      className="flex items-center gap-1.5 rounded border border-[#dedcd0] bg-white hover:bg-[#fff8dc] px-2 py-1.5 text-[#1f2428]">
                      <FileCode2 className="w-3.5 h-3.5 text-emerald-600" />另存 .cad.json
                    </button>
                    <button type="button" onClick={() => { setShowAboutModal(true); setShowMoreTools(false); }}
                      className="flex items-center gap-1.5 rounded border border-[#dedcd0] bg-white hover:bg-[#fff8dc] px-2 py-1.5 text-[#1f2428]">
                      <Sparkles className="w-3.5 h-3.5 text-amber-700" />关于 AISCAD
                    </button>
                  </div>
                </div>
              </div>
            </>
            );
          })()}
        </div>
      </div>

      {/* Main Resizable OpenSCAD 3-Pane Workspace: Left 3D Parts Library | Center 3D Viewport + Console | Right Inspector */}
      <div className="relative flex-1 min-h-0 flex">
        {resizingPane && (
          <div
            className={`fixed inset-0 z-[120] ${resizingPane === 'console' ? 'cursor-row-resize' : 'cursor-col-resize'}`}
          />
        )}

        {/* Left Dock: Resizable 3D Parts Library */}
        {showLeftPane && (
          <>
            <div
              style={{ width: `min(var(--oscad-left-w, ${leftWidth}px), ${showRightPane ? 24 : 48}vw)` }}
              className="max-w-[52vw] shrink-0 bg-[#f4f3ec] flex flex-col min-h-0"
            >
              <div className="flex-1 min-h-0 flex">
                {renderPartsPane()}
              </div>
            </div>
            <div
              role="separator"
              aria-orientation="vertical"
              title="拖动调整左侧零件库宽度（双击重置）"
              onPointerDown={(e) => startPaneResize('left', e)}
              onDoubleClick={() => { setLeftWidth(264); try { localStorage.removeItem('oscad-pane-left-w'); } catch { } }}
              className={`w-1.5 shrink-0 cursor-col-resize transition-colors border-x border-[#c5c3b6] ${
                resizingPane === 'left' ? 'bg-[#d9a300]' : 'bg-[#e6e5dc] hover:bg-[#e5c158]'
              }`}
            />
          </>
        )}

        {/* Center Column: 3D Cornfield Viewport + OpenSCAD Viewport Strip + Animation Bar + Console */}
        <div className="flex-1 min-w-0 min-h-0 flex flex-col">
          {/* 3D Canvas Container */}
          <div
            className={`relative flex-1 min-h-0 overflow-hidden ${
              dragOverViewport ? 'ring-2 ring-inset ring-[#c98a00]' : ''
            }`}
            onDragOver={(event) => {
              event.preventDefault();
              event.dataTransfer.dropEffect = 'copy';
              if (!dragOverViewport) setDragOverViewport(true);
            }}
            onDragLeave={() => setDragOverViewport(false)}
            onDrop={handleViewportDrop}
          >
            <div
              ref={viewportRef}
              data-testid="cad-workplane"
              className="absolute inset-0 [&_canvas]:block [&_canvas]:!h-full [&_canvas]:!w-full"
            />

            <ViewportInferenceOverlay store={inferenceStore} />

            {section && (
              <span
                className="pointer-events-none absolute right-3 top-3 rounded bg-violet-900/90 px-2 py-1 text-xs text-violet-100 shadow"
                data-testid="cad-section-active"
              >
                剖切 {section.axis.toUpperCase()} {section.at} mm
              </span>
            )}

            {(sketchTool !== 'select' || measurement || sim.jointDraft || femPickReq || simForcePickReq || sim.isSimActive || (!showSolid && placements.length > 0)) && (
              <div className="glass-dock pointer-events-none absolute left-3 top-3 z-10 rounded px-2.5 py-1 text-[11px]">
                {sim.isSimActive
                  ? (
                    <>
                      {sim.runState === 'paused' ? '已暂停' : '仿真中'} · <SimStatusTimeText store={sim.telemetryStore} /> · {sim.simCase.engine === 'mujoco' ? '可在右侧锁止关节' : '选中零件后拖动箭头或圆环'}
                    </>
                  )
                  : femPickReq
                    ? `3D 拾取模式 · 单击模型表面以设置${femPickReq.kind === 'load' ? '施力点与法向推力' : '约束支座位置'} (Esc 退出)`
                    : simForcePickReq
                      ? '外力拾取模式 · 单击零件表面设置施力点与法向推力方向 (Esc 退出)'
                      : sim.jointDraft
                    ? '运动副拾取模式 · 依次点击两个零件的连接面或圆孔边 (Esc 退出)'
                    : sketchTool !== 'select'
                      ? '草图建模 · Esc 取消'
                  : measurement
                    ? CAD_MEASUREMENTS[measurement.kind].label + ' · 单击模型选点'
                    : faceMate?.mode === 'axis'
                      ? faceMate.faces.length === 2
                        ? '检查同轴预览并应用'
                        : '依次点击每处圆边的三个顶点'
                      : faceMate
                        ? faceMate.faces.length === 0
                          ? '点击要移动的面'
                          : faceMate.faces.length === 1
                            ? '点击另一个对象的目标面'
                            : '检查配合预览并应用'
                        : '左键选中 · 右击对象打开菜单'}
              </div>
            )}

            {/* Browser 3D Snapshot Library Popover */}
            {showLibrary && (
              <div
                data-testid="cad-library-panel"
                className="absolute right-3 top-3 z-30 w-80 max-w-[calc(100%-24px)] max-h-[min(32rem,calc(100%-24px))] rounded-lg border border-[#b5b3a6] bg-[#fafaf6]/98 p-3 shadow-2xl flex flex-col gap-2 text-[#1f2428]"
              >
                <div className="flex items-center justify-between shrink-0">
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold">
                    <History className="w-3.5 h-3.5 text-[#b47800]" />
                    浏览器 3D 快照库
                    <span className="ml-1 px-1.5 py-0.5 rounded bg-[#e8e7df] text-[10px] font-mono text-[#5a626a]">
                      {library.length}/24
                    </span>
                  </span>
                  <button type="button" onClick={() => setShowLibrary(false)} className="px-1.5 py-0.5 rounded text-xs text-[#5a626a] hover:bg-[#e8e7df]">
                    关闭
                  </button>
                </div>
                <div className="space-y-1.5 overflow-y-auto pr-0.5 min-h-0 flex-1">
                  {library.length === 0 && (
                    <p className="text-xs text-[#646b73] py-4 text-center">暂无快照，可在「文件 → 存浏览器快照」中保存</p>
                  )}
                  {library.map((item) => (
                    <div key={item.id} className="flex items-center gap-1 rounded bg-white border border-[#d4d2c5] px-2.5 py-1.5">
                      <button
                        type="button"
                        onClick={() => openSaved(item)}
                        className="flex-1 min-w-0 text-left text-xs text-[#1f2428] truncate hover:text-[#b47800]"
                      >
                        {item.title}
                        <span className="block text-[10px] text-[#7a786b]">{item.savedAt}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteSaved(item.id)}
                        className="w-6 h-6 rounded hover:bg-rose-100 text-rose-600 inline-flex items-center justify-center"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* 3D Example Assemblies Quick-Picker Popover */}
            {showExamples && (
              <div
                data-testid="cad-examples-panel"
                className="absolute right-3 top-3 z-30 w-[26rem] max-w-[calc(100%-24px)] max-h-[min(36rem,calc(100%-24px))] rounded-lg border border-[#b5b3a6] bg-[#fafaf6]/98 p-3 shadow-2xl flex flex-col gap-2.5 text-[#1f2428]"
              >
                <div className="flex items-center justify-between shrink-0">
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold">
                    <Package className="w-3.5 h-3.5 text-[#2563eb]" />
                    内置 OpenSCAD 3D 示例装配库
                    <span className="ml-1 px-1.5 py-0.5 rounded bg-[#eef5ff] text-[10px] font-mono text-[#1e40af]">
                      {filteredCadExamples.length}/{allCadExamples.length}
                    </span>
                  </span>
                  <button type="button" onClick={() => setShowExamples(false)} className="px-1.5 py-0.5 rounded text-xs text-[#5a626a] hover:bg-[#e8e7df]">
                    关闭
                  </button>
                </div>
                <div className="flex items-center gap-2 shrink-0 rounded border border-[#c5c3b6] bg-white px-2.5 py-1">
                  <Search className="w-3.5 h-3.5 text-[#2563eb] shrink-0" />
                  <input
                    value={exampleSearch}
                    onChange={(e) => setExampleSearch(e.target.value)}
                    placeholder="搜索示例（机械臂、机壳、齿轮…）"
                    className="flex-1 bg-transparent text-xs text-[#1f2428] focus:outline-none"
                  />
                </div>
                <div className="flex items-center gap-1 overflow-x-auto shrink-0 pb-0.5">
                  {exampleBadges.map((badge) => (
                    <button
                      key={badge}
                      type="button"
                      onClick={() => setExampleBadgeFilter(badge)}
                      className={`px-2 py-0.5 rounded text-[10px] font-semibold shrink-0 ${
                        exampleBadgeFilter === badge
                          ? 'bg-[#2563eb] text-white'
                          : 'bg-white text-[#5a626a] hover:text-[#1f2428] border border-[#cbc9bc]'
                      }`}
                    >
                      {badge === 'all' ? '全部' : badge}
                    </button>
                  ))}
                </div>
                <div className="space-y-2 overflow-y-auto pr-0.5 min-h-0 flex-1">
                  {filteredCadExamples.length === 0 ? (
                    <div className="text-center text-xs text-[#7a786b] py-8">没有匹配的 3D 示例</div>
                  ) : (
                    filteredCadExamples.map((tpl) => (
                      <div key={tpl.id} className="space-y-1">
                        <button
                          type="button"
                          data-testid={`cad-example-${tpl.id}`}
                          onClick={() => {
                            loadCadExample(tpl);
                          }}
                          className="w-full text-left rounded border border-[#d4d2c5] bg-white hover:border-[#c98a00] hover:bg-[#fffdf2] p-2.5 transition space-y-1"
                        >
                          {examplesCatalog?.getLesson('cad', tpl.id) && (
                            <div className="text-[10px] font-semibold text-amber-700">
                              {examplesCatalog.lessonLabel(examplesCatalog.getLesson('cad', tpl.id)!)}
                            </div>
                          )}
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-bold text-[#1f2428]">{tpl.title}</span>
                            <span className="shrink-0 px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-[#eef5ff] text-[#1e40af] border border-blue-200">
                              {tpl.badge}
                            </span>
                          </div>
                          <div className="text-[11px] font-mono text-[#0f766e] line-clamp-1">{tpl.subtitle}</div>
                          <p className="text-[11px] text-[#5a626a] leading-relaxed line-clamp-2">{tpl.description}</p>
                        </button>
                        {onOpenGuide && !tpl.activities && (
                          <button type="button" data-testid={`cad-studio-brief-${tpl.id}`} onClick={() => onOpenGuide(tpl.id)}
                            className="w-full rounded border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 text-[10px] font-semibold py-1">
                            📖 简介
                          </button>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}

            {!mating && !showSolid && selectedPart && sketchTool === 'select' && (
              <div data-testid="cad-selection-axes" aria-label="选中元件的坐标轴"
                className="glass-dock pointer-events-none absolute right-3 top-3 z-10 flex items-center gap-2 rounded px-2.5 py-1 text-[11px]">
                <span className="inline-flex gap-1 font-semibold text-white">
                  {Array.from('XYZ', (axis, i) => (
                    <span key={axis} className="rounded px-1" style={{ backgroundColor: AXIS_SWATCHES[i] }}>{axis}</span>
                  ))}
                </span>
                <span>拖动平移箭头 · 拖动旋转环</span>
              </div>
            )}

            {dragOverViewport && (
              <div className="pointer-events-none absolute inset-x-0 top-4 flex justify-center z-20">
                <div className="agy-toast-enter px-4 py-1.5 rounded-full bg-[#1f2428]/95 border border-[#f9d72c] text-xs font-semibold text-white shadow-xl inline-flex items-center gap-2">
                  <Sparkles className="w-3.5 h-3.5 text-[#f9d72c]" />
                  松开鼠标放入 3D 零件，或打开拖入的 .scadz / .scad 文件
                </div>
              </div>
            )}

            <ViewportHoveredPartOverlay
              store={hovered3dStore}
              selectedId={selectedId}
              dragOverViewport={dragOverViewport}
              viewportRef={viewportRef}
            />

            {/* Top-left subtle OpenSCAD Axis Legend */}
            <div className="pointer-events-none absolute left-3 bottom-2 z-10 flex items-center gap-2 text-[10px] font-mono opacity-80 bg-white/75 px-2 py-0.5 rounded border border-[#cbc9bc]">
              <span className="text-red-600 font-bold">X</span>
              <span className="text-emerald-700 font-bold">Y</span>
              <span className="text-blue-600 font-bold">Z</span>
              <span className="text-[#5a626a]">| 左键旋转 · 右键平移 · 滚轮缩放</span>
            </div>
          </div>

          {/* Authentic OpenSCAD Bottom Viewport Toolbar */}
          <div className="studio-viewbar h-8 shrink-0 px-2 border-t border-[#c5c3b6] bg-[#eae9e1] flex items-center gap-1 overflow-x-auto text-[11px] text-[#1f2428]">
            <button type="button" onClick={() => look([90, 70, 90])} title="等轴测斜视 (Diagonal)"
              className="h-6 px-1.5 rounded border border-[#cbc9bc] bg-white hover:bg-[#fff8dc] font-medium shrink-0">斜视</button>
            <button type="button" onClick={() => look([0, 260, 0.1])} title="俯视 (Top)"
              className="h-6 px-1.5 rounded border border-[#cbc9bc] bg-white hover:bg-[#fff8dc] font-medium shrink-0">俯视</button>
            <button type="button" onClick={() => look([0, -260, 0.1])} title="仰视 (Bottom)"
              className="h-6 px-1.5 rounded border border-[#cbc9bc] bg-white hover:bg-[#fff8dc] font-medium shrink-0">仰视</button>
            <button type="button" onClick={() => look([0, 30, 240])} title="前视 (Front)"
              className="h-6 px-1.5 rounded border border-[#cbc9bc] bg-white hover:bg-[#fff8dc] font-medium shrink-0">前视</button>
            <button type="button" onClick={() => look([0, 30, -240])} title="后视 (Back)"
              className="h-6 px-1.5 rounded border border-[#cbc9bc] bg-white hover:bg-[#fff8dc] font-medium shrink-0">后视</button>
            <button type="button" onClick={() => look([-240, 30, 0])} title="左视 (Left)"
              className="h-6 px-1.5 rounded border border-[#cbc9bc] bg-white hover:bg-[#fff8dc] font-medium shrink-0">左视</button>
            <button type="button" onClick={() => look([240, 30, 0])} title="右视 (Right)"
              className="h-6 px-1.5 rounded border border-[#cbc9bc] bg-white hover:bg-[#fff8dc] font-medium shrink-0">右视</button>

            <div className="h-4 w-px bg-[#c5c3b6] mx-0.5 shrink-0" />

            <button type="button" onClick={() => zoomCamera(1.22)} title="缩小视图"
              className="w-6 h-6 rounded border border-[#cbc9bc] bg-white hover:bg-[#fff8dc] inline-flex items-center justify-center shrink-0">
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <button type="button" onClick={() => zoomCamera(0.82)} title="放大视图"
              className="w-6 h-6 rounded border border-[#cbc9bc] bg-white hover:bg-[#fff8dc] inline-flex items-center justify-center shrink-0">
              <ZoomIn className="w-3.5 h-3.5" />
            </button>

            <div className="h-4 w-px bg-[#c5c3b6] mx-0.5 shrink-0" />

            <button type="button" onClick={() => setOrthographic((v) => !v)} title="切换透视 / 正交投影"
              className={`h-6 px-2 rounded border font-semibold shrink-0 ${
                orthographic ? 'bg-[#fff5cc] border-[#c5a028] text-[#6b4700]' : 'bg-white border-[#cbc9bc] hover:bg-[#faf8ee]'
              }`}>
              {orthographic ? '正交' : '透视'}
            </button>
            <button type="button" onClick={() => setShowEdges((v) => !v)} title="显示几何边线 (Show Edges)"
              className={`h-6 px-1.5 rounded border font-medium shrink-0 ${
                showEdges ? 'bg-[#fff5cc] border-[#c5a028] text-[#6b4700]' : 'bg-white border-[#cbc9bc] hover:bg-[#faf8ee]'
              }`}>
              边线
            </button>
            <button type="button" onClick={() => setWireframe((v) => !v)} title="线框模式 (Wireframe)"
              className={`h-6 px-1.5 rounded border font-medium shrink-0 ${
                wireframe ? 'bg-[#fff5cc] border-[#c5a028] text-[#6b4700]' : 'bg-white border-[#cbc9bc] hover:bg-[#faf8ee]'
              }`}>
              线框
            </button>
            <button type="button" onClick={() => setShowWorkGrid((v) => !v)} title="显示 / 隐藏坐标轴与网格"
              className={`h-6 px-1.5 rounded border inline-flex items-center gap-1 shrink-0 ${
                showWorkGrid ? 'bg-[#fff5cc] border-[#c5a028] text-[#6b4700]' : 'bg-white border-[#cbc9bc] hover:bg-[#faf8ee]'
              }`}>
              <Grid3x3 className="w-3 h-3" /> 网格
            </button>
            <button type="button" onClick={() => setShowAnimBar((v) => !v)} title="OpenSCAD 动画 ($t) 控制栏"
              className={`h-6 px-1.5 rounded border inline-flex items-center gap-1 shrink-0 ${
                showAnimBar ? 'bg-[#fff5cc] border-[#c5a028] text-[#6b4700]' : 'bg-white border-[#cbc9bc] hover:bg-[#faf8ee]'
              }`}>
              <Film className="w-3 h-3" /> $t
            </button>

            <div className="flex-1" />

            <select
              aria-label="OpenSCAD 视口配色方案"
              value={colorSchemeId}
              onChange={(e) => setColorSchemeId(e.target.value as OpenScadColorSchemeId)}
              className="h-6 rounded border border-[#cbc9bc] bg-white px-1.5 text-[11px] text-[#1f2428] shrink-0"
            >
              {OPENSCAD_COLOR_SCHEMES.map((s) => (
                <option key={s.id} value={s.id}>{s.label}</option>
              ))}
            </select>

            <button type="button" onClick={() => void downloadViewportPng()} title="保存 3D 视口 PNG 截图"
              className="h-6 px-1.5 rounded border border-[#cbc9bc] bg-white hover:bg-[#fff8dc] inline-flex items-center gap-1 shrink-0">
              <Camera className="w-3 h-3 text-[#2563eb]" />
            </button>
          </div>

          {/* OpenSCAD Animation ($t) Bar */}
          {showAnimBar && (
            <div className="h-8 shrink-0 px-3 border-t border-[#c5c3b6] bg-[#f7f6f0] flex items-center gap-3 text-[11px]">
              <button
                type="button"
                onClick={() => setAnimPlaying((p) => !p)}
                className="h-6 px-2 rounded border border-[#c5a028] bg-[#fff5cc] hover:bg-[#ffe999] text-[#6b4700] font-semibold inline-flex items-center gap-1"
              >
                {animPlaying ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                {animPlaying ? '暂停' : '播放'}
              </button>
              <label className="flex items-center gap-1.5 flex-1 max-w-xs">
                <span className="font-mono font-bold text-[#7a4f00]">$t = {animT.toFixed(2)}</span>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.02}
                  value={animT}
                  onChange={(e) => {
                    const nextT = Number(e.target.value);
                    setAnimT(nextT);
                    void renderSolid(undefined, nextT);
                  }}
                  className="flex-1 accent-[#c98a00]"
                />
              </label>
              <label className="inline-flex items-center gap-1">
                <span>FPS</span>
                <input type="number" min={1} max={30} value={animFps} onChange={(e) => setAnimFps(Math.max(1, Number(e.target.value) || 4))}
                  className="w-12 rounded border border-[#c5c3b6] bg-white px-1 py-0.5 font-mono" />
              </label>
              <label className="inline-flex items-center gap-1">
                <span>步数</span>
                <input type="number" min={4} max={240} value={animSteps} onChange={(e) => setAnimSteps(Math.max(4, Number(e.target.value) || 24))}
                  className="w-14 rounded border border-[#c5c3b6] bg-white px-1 py-0.5 font-mono" />
              </label>
            </div>
          )}

          {/* Multi-Actuator Motion Simulation Keyframe Timeline Drawer */}
          {showSim && sim.timelineOpen && (
            <Suspense fallback={null}>
              <LazySimTimelineDrawer
                timeline={
                  sim.simCase.timeline ?? {
                    enabled: false,
                    durationSec: 4,
                    loop: true,
                    tracks: [],
                  }
                }
                actuators={[
                  ...(sim.graph?.actuators.map((a) => ({
                    id: a.placementId,
                    label: a.label,
                    config: sim.simCase.actuators[a.placementId] ?? a.config,
                  })) ?? []),
                  ...(sim.simCase.grippers ?? []).map((g) => ({
                    id: g.toolId,
                    label: placements.find((p) => p.id === g.toolId)?.label ?? '吸附开关',
                    config: { kind: 'magnet' as const },
                  })),
                ]}
                telemetryStore={sim.telemetryStore}
                onChangeTimeline={sim.updateTimelineLive}
                onClose={() => sim.setTimelineOpen(false)}
              />
            </Suspense>
          )}

          {/* Classic OpenSCAD Console Panel with Mouse-Resizable Top Splitter */}
          {showConsole && (
            <>
              <div
                role="separator"
                aria-orientation="horizontal"
                title="拖动调整控制台高度（双击重置）"
                onPointerDown={(e) => startPaneResize('console', e)}
                onDoubleClick={() => { setConsoleHeight(140); try { localStorage.removeItem('oscad-pane-console-h'); } catch { } }}
                className={`h-1.5 shrink-0 cursor-row-resize transition-colors border-y border-[#c5c3b6] ${
                  resizingPane === 'console' ? 'bg-[#d9a300]' : 'bg-[#e6e5dc] hover:bg-[#e5c158]'
                }`}
              />
              <OpenScadConsolePanel
                logs={consoleLogs}
                hasError={Boolean(lastCompileError)}
                height={`min(var(--oscad-console-h, ${consoleHeight}px), ${showSim && sim.timelineOpen ? 14 : 26}vh)`}
                onClear={() => setConsoleLogs([])}
                onAiFix={() => openAiGenerator('edit', '请根据附带的 OpenSCAD 编译报错修复当前脚本，并保持原有 3D 设计结构。')}
                onClose={() => setShowConsole(false)}
                onJumpToLine={(line, errFile) => {
                  const cleanFile = errFile ? errFile.replace(/^parts\//i, '') : '';
                  const byFile = cleanFile
                    ? placements.find((p) => p.file.toLowerCase() === cleanFile.toLowerCase())
                    : undefined;
                  const target = byFile ?? selectedPart ?? placements[0];
                  if (target) {
                    setSelectedId(target.id);
                    editPartRef.current(target.id);
                    setStatus(`已打开「${target.label}」源码编辑器（请查看第 ${line} 行）`);
                  } else {
                    openDraft('script_part.scad', title || '脚本元件', source, false);
                    setStatus(`已打开脚本源码编辑器（请查看第 ${line} 行）`);
                  }
                }}
              />
            </>
          )}
        </div>

        {/* Right Dock: Resizable Scene & Property Inspector */}
        {showRightPane && (
          <>
            <div
              role="separator"
              aria-orientation="vertical"
              title="拖动调整右侧属性面板宽度（双击重置）"
              hidden={!showRightPane}
              onPointerDown={(e) => startPaneResize('right', e)}
              onDoubleClick={() => { setRightWidth(288); try { localStorage.removeItem('oscad-pane-right-w'); } catch { } }}
              className={`w-1.5 shrink-0 cursor-col-resize transition-colors border-x border-[#c5c3b6] ${
                resizingPane === 'right' ? 'bg-[#d9a300]' : 'bg-[#e6e5dc] hover:bg-[#e5c158]'
              }`}
            />
            <aside
              style={{
                display: showRightPane ? undefined : 'none',
                width: `min(var(--oscad-right-w, ${showFem || showSim ? Math.max(rightWidth, 344) : rightWidth}px), ${showLeftPane ? 36 : 48}vw)`,
              }}
              className="max-w-[52vw] shrink-0 bg-[#f4f3ec] flex flex-col min-h-0"
            >
              <div className="h-7 shrink-0 px-2.5 bg-[#e6e5dc] border-b border-[#cbc9bc] flex items-center justify-between text-[11px]">
                <span className="font-semibold text-[#7a4f00] inline-flex items-center gap-1">
                  <Layers className="w-3.5 h-3.5" /> 场景与属性检查器
                </span>
                <span className="font-mono text-[10px] text-[#5a626a]">{placements.length} 元件</span>
              </div>

              <div className="flex-1 min-h-0 overflow-y-auto p-2.5 flex flex-col oscad-light-subpanels">
                <div className="flex-1 shrink-0 flex flex-col">
                  <div className="shrink-0">
                  {showSim && (
                    <Suspense fallback={null}>
                      <LazySimControlPanel
                        onSelectLibrary={openSimLibrary}
                        telemetryStore={sim.telemetryStore}
                        lesson={
                          robotStage
                            ? {
                                stage: robotStage,
                                number: robotLesson(activeDesign),
                                onBuild: buildRobot,
                              }
                            : undefined
                        }
                        onOpenLesson={
                          activeMechanism?.lessonUrl
                            ? () =>
                                setTeachingWindow({
                                  id: activeMechanism.id,
                                  title: activeMechanism.title,
                                  lessonUrl: activeMechanism.lessonUrl!,
                                })
                            : undefined
                        }
                        runState={sim.runState}
                        simCase={sim.simCase ?? createDefaultSimCase()}
                        placements={placements}
                        selectedPartId={selectedId}
                        graph={sim.graph}
                        engine={sim.engine}
                        forcePickRequest={simForcePickReq}
                        onRequestForcePick={(req) => {
                          setFemPickReq(null);
                          setSimForcePickReq(req);
                        }}
                        onOpenFemWithForces={() => {
                          setShowFem(true);
                          setShowRightPane(true);
                        }}
                        onLockJoint={sim.lockJoint}
                        errorMessage={sim.errorMessage}
                        jointToolOpen={sim.jointDraft !== null}
                        timelineOpen={sim.timelineOpen}
                        onStartOrResume={() => void sim.startOrResume()}
                        onPause={sim.pause}
                        onStepOnce={sim.stepOnce}
                        onStopAndReset={sim.stopAndReset}
                        onBakeCurrentPoses={sim.bakeCurrentPoses}
                        onUpdateSimCase={sim.updateSimCase}
                        onUpdateActuatorLive={sim.updateActuatorLive}
                        onToggleJointTool={sim.toggleJointTool}
                        onToggleTimeline={() => sim.setTimelineOpen((v) => !v)}
                        onQuickInsertActuator={(file) => {
                          const preset = PRESET_SCAD_PARTS.find((item) => item.file === file);
                          if (preset) {
                            sim.stopAndReset();
                            openPresetTool(preset);
                          }
                        }}
                        onSelectPart={(id) => setSelectedId(id)}
                        onManipulatePartPose={(partId, patch) => {
                          if (!sim.isSimActive) applyObjectPose(partId, patch);
                          else
                            sim.manipulatePartPose(partId, patch, {
                              dragging: false,
                              commitTopology: true,
                            });
                        }}
                        getLivePartPose={sim.getLivePartPose}
                        onClose={() => {
                          sim.stopAndReset();
                          sim.setJointDraft(null);
                          setShowSim(false);
                        }}
                      />
                    </Suspense>
                  )}
                  {sim.jointDraft && (
                    <SimJointTool
                      draft={sim.jointDraft}
                      placements={placements}
                      existingJoints={sim.simCase.joints}
                      existingTransmissions={sim.simCase.transmissions}
                      onChangeDraft={sim.setJointDraft}
                      onAddJoint={sim.addJoint}
                      onAddTransmission={sim.addTransmission}
                      onRemoveJoint={sim.removeJoint}
                      onRemoveTransmission={sim.removeTransmission}
                      onClose={() => sim.setJointDraft(null)}
                    />
                  )}
                  {showFem && (
                    <Suspense fallback={null}>
                      <LazyCadFemPanel
                        getMesh={getFemMesh}
                        modelRevision={compileInput}
                        savedCase={activeDesign.femCase}
                        placements={placements}
                        selectedPartId={selectedId}
                        simForces={sim.simCase.forces}
                        pickRequest={femPickReq}
                        onRequestPick={(req) => {
                          setSimForcePickReq(null);
                          setFemPickReq(req);
                        }}
                        lastPickedSurface={femPickedSample}
                        onOverlayChange={setFemOverlay}
                        studies={activeDesign.simulations?.studies}
                        onSaveStudy={(studyName, femCaseVal) => {
                          const id = `fem_${Date.now().toString(36)}`;
                          const nextStudy: CadSimulationStudy = {
                            id,
                            name: studyName,
                            domain: 'fem_static',
                            engine: 'voxel_h8_pcg',
                            enabled: true,
                            coordinateSystem: 'cad_z_up',
                            ...(femCaseVal.targetPartId
                              ? { targetIds: [femCaseVal.targetPartId] }
                              : {}),
                            femCase: femCaseVal,
                          };
                          updateDesign((prev) => ({
                            ...prev,
                            femCase: femCaseVal,
                            simulations: {
                              schemaVersion: prev.simulations?.schemaVersion ?? 1,
                              ...prev.simulations,
                              activeStudyId: id,
                              studies: [...(prev.simulations?.studies ?? []), nextStudy],
                            },
                          }));
                          setStatus(`已保存强度仿真工况「${studyName}」至工程多物理场配置`);
                        }}
                        onLoadStudy={(study) => {
                          if (!study.femCase) return;
                          updateDesign((prev) => ({
                            ...prev,
                            femCase: study.femCase,
                            ...(prev.simulations
                              ? {
                                  simulations: {
                                    ...prev.simulations,
                                    activeStudyId: study.id,
                                  },
                                }
                              : {}),
                          }));
                          setStatus(`已切换至强度仿真工况「${study.name}」`);
                        }}
                        onDeleteStudy={(studyId) => {
                          updateDesign((prev) => {
                            if (!prev.simulations) return prev;
                            const remaining = prev.simulations.studies.filter(
                              (s) => s.id !== studyId
                            );
                            const nextSuite =
                              remaining.length > 0 || prev.simulations.couplings?.length
                                ? {
                                    ...prev.simulations,
                                    studies: remaining,
                                    activeStudyId:
                                      prev.simulations.activeStudyId === studyId
                                        ? remaining[0]?.id
                                        : prev.simulations.activeStudyId,
                                  }
                                : undefined;
                            const copy = { ...prev };
                            if (nextSuite) copy.simulations = nextSuite;
                            else delete copy.simulations;
                            return copy;
                          });
                        }}
                        onSaveCase={(value) => {
                          if (
                            JSON.stringify(designRef.current.femCase) !== JSON.stringify(value)
                          ) {
                            updateDesign((prev) => ({ ...prev, femCase: value }));
                          }
                        }}
                        onClose={() => {
                          setFemPickReq(null);
                          setFemOverlay(null);
                          setShowFem(false);
                        }}
                      />
                    </Suspense>
                  )}
                  {showViewportTools && (
                    <Suspense fallback={null}>
                      <LazyCadViewportTools
                        section={section}
                        onSection={setSection}
                        guides={guides}
                        onGuides={setGuides}
                        canMove={!!selectedPart && script === null && !showSolid}
                        measuredPoint={measurement?.picks[0] && { x: measurement.picks[0].point.x, y: measurement.picks[0].point.z }}
                        onAlign={(guide) => { if (selectedPart) applyObjectPose(selectedPart.id, { [guide.axis]: guide.at }); }}
                        onMove={(axis, delta) => {
                          if (!selectedPart) return;
                          const at = Number((selectedPart[axis] + delta).toFixed(6));
                          if (Number.isFinite(at)) applyObjectPose(selectedPart.id, { [axis]: at });
                        }}
                      />
                    </Suspense>
                  )}
                  {showSketch && script === null && (
                    <Suspense fallback={null}>
                      <LazyCadSketchPanel
                        key={selectedPart?.id}
                        tool={sketchTool}
                        onTool={(tool) => { setFaceMate(null); setMeasurement(null); setShowSolid(false); setSketchMode(tool); }}
                        onClose={toggleSketch}
                        grid={sketchGrid}
                        onGrid={setSketchGrid}
                        feedback={sketchFeedback}
                        selection={selectedPart && selectedSketch ? { label: selectedPart.label, sketch: selectedSketch } : null}
                        onUpdate={(key, value) => {
                          if (!selectedPart) return;
                          applySketchValue(selectedPart.id, key, value);
                          setSketchMode('select');
                        }}
                      />
                    </Suspense>
                  )}
                  {training && (
                    <section className="mb-3 rounded border border-[#cbc9bc] bg-white p-2.5 text-xs text-[#374151]" aria-label="实训目标">
                      <h2 className="mb-1 font-semibold text-[#8c5a00]">{training.number} · {training.title}</h2>
                      <p>{training.goal}</p>
                      <p className="mt-1 text-[#5a626a]">{training.expected}</p>
                    </section>
                  )}
                  {activeMechanism?.activities && (
                    <section aria-label="机构学习步骤" className="mb-3 space-y-1.5 rounded border border-[#cbc9bc] bg-white p-2.5 text-xs text-[#374151]">
                      <h2 className="font-semibold text-[#1e40af]">{activeMechanism.title}</h2>
                      <p>{activeMechanism.description}</p>
                      <ol className="list-decimal space-y-1 pl-4 text-[#5a626a]">
                        {activeMechanism.activities.map((activity) => <li key={activity}>{activity}</li>)}
                      </ol>
                      {activeMechanism.lessonUrl && (
                        <button
                          type="button"
                          onClick={() =>
                            setTeachingWindow({
                              id: activeMechanism.id,
                              title: activeMechanism.title,
                              lessonUrl: activeMechanism.lessonUrl!,
                            })
                          }
                          className="w-full mt-1 py-1.5 px-2 rounded border border-[#c59600] bg-[#fff5cc] hover:bg-[#ffe899] text-[#6b4700] font-semibold inline-flex items-center justify-center gap-1.5"
                        >
                          <BookOpen className="w-3.5 h-3.5" /> 弹出实物动画教学窗口
                        </button>
                      )}
                    </section>
                  )}
                  {measurement && (
                    <Suspense fallback={null}>
                      <LazyCadMeasurementPanel draft={measurement} onChange={setMeasurement} onClose={() => setMeasurement(null)} />
                    </Suspense>
                  )}
                  {faceMate && (
                    <section aria-label={faceMate.mode === 'axis' ? '同轴配合设置' : '面配合设置'} className="mb-3 rounded border border-sky-400 bg-white p-2.5 space-y-2 text-xs text-[#1f2428]">
                      <h2 className="font-semibold">{faceMate.mode === 'axis' ? '同轴配合' : '面配合'}</h2>
                      <ol className="space-y-1 text-[#374151]">
                        <li data-testid="cad-mate-moving"><span className="text-sky-600 font-semibold">① {faceMate.mode === 'axis' ? '移动圆边' : '移动面'}</span> · {faceMate.faces[0] ? objectLabel(faceMate.faces[0].id) : '点击画布'}</li>
                        <li data-testid="cad-mate-target"><span className="text-orange-600 font-semibold">② {faceMate.mode === 'axis' ? '目标圆边' : '目标面'}</span> · {faceMate.faces[1] ? objectLabel(faceMate.faces[1].id) : '点击另一对象'}</li>
                      </ol>
                      {faceMate.mode === 'axis' && <p className="text-[#5a626a]">各选同一圆边上三个分散顶点。当前已选 {faceMate.axisPicks.length} / 3 点。</p>}
                      <label className="block">配合方式<select value={faceMate.opposed ? 'mate' : 'align'}
                        onChange={(event) => setFaceMate({ ...faceMate, opposed: event.target.value === 'mate' })}
                        className="mt-1 block w-full rounded border border-[#c5c3b6] bg-[#fafaf6] px-2 py-1">
                        <option value="mate">{faceMate.mode === 'axis' ? '轴线反向' : '贴合 · 法线相对'}</option>
                        <option value="align">{faceMate.mode === 'axis' ? '轴线同向' : '对齐 · 法线同向'}</option>
                      </select></label>
                      {faceMate.mode === 'plane' && <label className="flex items-center gap-2"><input type="checkbox" checked={faceMate.centerFaces}
                        onChange={(event) => setFaceMate({ ...faceMate, centerFaces: event.target.checked })} />中心对齐</label>}
                      <label className="flex items-center justify-between gap-2">{faceMate.mode === 'axis' ? '轴向偏移' : '间距'}（mm）<input type="number" min={faceMate.mode === 'plane' ? 0 : undefined} step="any" value={faceMate.gap}
                        onChange={(event) => setFaceMate({ ...faceMate, gap: event.target.value })}
                        className="w-24 rounded border border-[#c5c3b6] bg-[#fafaf6] px-2 py-1" /></label>
                      {faceMate.message && <p role="status" className="text-amber-700">{faceMate.message}</p>}
                      {faceMate.faces[0]?.radius !== undefined && faceMate.faces[1]?.radius !== undefined && (
                        <output className="block text-sky-700" data-testid="cad-radial-clearance">
                          径向差（目标 − 移动）{cadNumber(faceMate.faces[1].radius - faceMate.faces[0].radius)} mm
                        </output>
                      )}
                      {mateSolution && <p className="text-emerald-700">绿色轮廓为预览。目标对象固定。</p>}
                      {canCheckMateCollision && (
                        <>
                          <button type="button" onClick={() => void checkMateCollision()} className="rounded border border-[#c5c3b6] bg-[#fafaf6] px-2 py-1">检查两件干涉</button>
                          {mateCollision?.solution === mateSolution && (
                            <output data-testid="cad-mate-interference" aria-live="polite" className="block text-sky-700">{mateCollision.message}</output>
                          )}
                        </>
                      )}
                      <div className="flex flex-wrap gap-1.5">
                        <button type="button" disabled={!mateSolution} onClick={applyFaceMate} className="rounded bg-emerald-600 px-2.5 py-1 font-medium text-white disabled:opacity-40">应用配合</button>
                        <button type="button" disabled={!faceMate.faces.length && !faceMate.axisPicks.length} onClick={() => setFaceMate({ ...faceMate, faces: [], axisPicks: [], message: undefined })} className="rounded border border-[#c5c3b6] bg-white px-2 py-1 disabled:opacity-40">重选</button>
                        <button type="button" onClick={() => setFaceMate(null)} className="rounded border border-[#c5c3b6] bg-white px-2 py-1">取消</button>
                      </div>
                    </section>
                  )}

                  {stlTelemetry && (
                    <section data-testid="cad-stl-telemetry" className="mb-3 rounded border border-[#cbc9bc] bg-white p-2.5 space-y-1.5 text-[11px]">
                      <div className="flex items-center justify-between gap-1">
                        <span className="font-bold text-[#1f2428] inline-flex items-center gap-1">
                          <Boxes className="w-3.5 h-3.5 text-[#b47800]" />
                          打印网格工程遥测
                        </span>
                        <span className={`px-1.5 py-0.5 rounded text-[9px] font-semibold ${
                          stlTelemetry.isWatertight
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-300'
                            : 'bg-amber-50 text-amber-800 border border-amber-300'
                        }`}>
                          {stlTelemetry.isWatertight ? '水密可切片 ✓' : `开放边 ${stlTelemetry.openEdges}`}
                        </span>
                      </div>
                      <div className="grid grid-cols-2 gap-1 text-[10px] font-mono text-[#374151]">
                        <div className="rounded bg-[#f7f6f0] border border-[#e0ded2] px-2 py-1">
                          <div className="text-[#7a786b]">包络尺寸 (mm)</div>
                          <div>{stlTelemetry.sizeMm.x}×{stlTelemetry.sizeMm.y}×{stlTelemetry.sizeMm.z}</div>
                        </div>
                        <div className="rounded bg-[#f7f6f0] border border-[#e0ded2] px-2 py-1">
                          <div className="text-[#7a786b]">三角面 / 体积</div>
                          <div>{stlTelemetry.triangles} 面 · {stlTelemetry.volumeCm3} cm³</div>
                          <div>表面积 {stlTelemetry.surfaceAreaCm2} cm²</div>
                        </div>
                      </div>
                      <div className="flex items-center justify-between text-[10px] text-[#5a626a]">
                        <span>PLA 耗材估算 (25% / 实心)</span>
                        <span className="font-mono text-[#1e40af]">{stlTelemetry.plaInfill25Grams}g / {stlTelemetry.plaSolidGrams}g</span>
                      </div>
                    </section>
                  )}
                  </div>

                  <div className="flex-1 min-h-0 flex flex-col">
                    {!selectedPart ? (
                      <div className="flex-1 min-h-0 flex flex-col gap-3">
                        {placements.length === 0 && (
                          <div className="shrink-0 rounded border border-dashed border-[#c5c3b6] bg-white p-3 text-center space-y-2">
                            <div className="text-xs font-semibold text-[#1f2428]">工作区为空</div>
                            <p className="text-[11px] text-[#5a626a]">从左侧零件库点击/拖入元件，或导入 .scad 文件为独立元件。</p>
                            <button
                              type="button"
                              onClick={() => void importScadDialogUnified()}
                              className="w-full py-1.5 px-2.5 rounded border border-teal-400 bg-teal-50 hover:bg-teal-100 text-xs font-semibold text-teal-900 inline-flex items-center justify-center gap-1.5"
                            >
                              <Upload className="w-3.5 h-3.5" /> 导入 .scad 为独立元件
                            </button>
                            <button
                              type="button"
                              onClick={() => loadCadExample(componentExamples.find((e) => e.id === 'mg996-4dof-arm-assembly') ?? componentExamples[0])}
                              className="w-full py-1.5 px-2.5 rounded border border-blue-300 bg-[#eef5ff] hover:bg-blue-100 text-xs font-semibold text-[#1e40af] inline-flex items-center justify-center gap-1.5"
                            >
                              <Cog className="w-3.5 h-3.5" /> 载入 MG996R 四自由度机械臂
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                const espCase = PRESET_SCAD_PARTS.find((item) => item.file === 'esp32_case.scad');
                                if (espCase) openPresetTool(espCase);
                              }}
                              className="w-full py-1.5 px-2.5 rounded border border-[#c5a028] bg-[#fff5cc] hover:bg-[#ffe999] text-xs font-semibold text-[#6b4700] inline-flex items-center justify-center gap-1.5"
                            >
                              <Sparkles className="w-3.5 h-3.5" /> 试试 ESP32 外壳
                            </button>
                          </div>
                        )}

                        {!script?.trim() && (
                          <div className="shrink-0 rounded border border-[#cbc9bc] bg-white p-2.5 space-y-1.5">
                            <div className="flex items-center justify-between text-[11px] font-semibold text-[#1f2428]">
                              <span className="inline-flex items-center gap-1">
                                <Package className="w-3.5 h-3.5 text-[#2563eb]" />
                                标准子装配体快插
                              </span>
                              <span className="text-[9px] font-mono text-[#7a786b]">{CAD_ASSEMBLY_TEMPLATES.length} 套</span>
                            </div>
                            <select
                              aria-label="选择标准子装配体模板"
                              data-testid="cad-insert-assembly-select"
                              value={selectedAssemblyId}
                              onChange={(e) => setSelectedAssemblyId(e.target.value)}
                              className="w-full rounded border border-[#c5c3b6] bg-[#fafaf6] px-2 py-1 text-[11px] text-[#1f2428]"
                            >
                              {CAD_ASSEMBLY_TEMPLATES.map((tpl) => (
                                <option key={tpl.id} value={tpl.id}>
                                  {tpl.title} ({tpl.items.length}件)
                                </option>
                              ))}
                            </select>
                            <button
                              type="button"
                              data-testid="cad-insert-assembly-btn"
                              onClick={handleInsertAssemblyTemplate}
                              className="w-full py-1.5 rounded border border-blue-300 bg-[#eef5ff] hover:bg-blue-100 text-[11px] font-semibold text-[#1e40af] inline-flex items-center justify-center gap-1"
                            >
                              <Sparkles className="w-3 h-3" /> 追加子装配体到场景
                            </button>
                          </div>
                        )}

                        {!script?.trim() && placements.length > 0 && (
                          <div
                            data-testid="cad-scene-outline"
                            className="flex-1 min-h-[12rem] pt-2 border-t border-[#d4d2c5] flex flex-col gap-1.5"
                          >
                            <div className="shrink-0 flex items-center justify-between gap-1">
                              <div className="text-[11px] font-semibold text-[#374151]">场景对象大纲</div>
                            </div>
                            <div
                              data-testid="cad-scene-outline-list"
                              className="flex-1 min-h-0 space-y-1 overflow-y-auto pr-0.5"
                            >
                              {placements.map((part) => (
                                <div
                                  key={part.id}
                                  onContextMenu={(event) => { event.preventDefault(); openObjectMenu(part.id, event); }}
                                  className={`group flex items-center gap-1 rounded border px-2 py-1 ${
                                    part.hidden
                                      ? 'border-[#dedcd0] bg-[#f8f7f2]'
                                      : 'border-[#d4d2c5] bg-white hover:border-[#c98a00]'
                                  }`}
                                >
                                  <button
                                    type="button"
                                    onClick={() => setSelectedId(part.id)}
                                    className={`flex-1 min-w-0 flex items-center gap-1.5 text-left ${part.hidden ? 'opacity-55' : ''}`}
                                  >
                                    <span className="w-2.5 h-2.5 rounded-full shrink-0 border border-stone-400" style={{ background: part.hole ? '#e11d48' : part.color || '#f59f00' }} />
                                    <span className="min-w-0 flex-1">
                                      <span className="block text-xs font-semibold text-[#1f2428] truncate">{part.label}</span>
                                      <span className="block text-[10px] font-mono text-[#7a786b] truncate">{part.call}</span>
                                    </span>
                                  </button>
                                  <button
                                    type="button"
                                    data-testid={`cad-outline-visibility-${part.id}`}
                                    aria-label={part.hidden ? `显示 ${part.label}` : `隐藏 ${part.label}`}
                                    aria-pressed={!part.hidden}
                                    title={part.hidden ? '显示对象' : '隐藏对象'}
                                    onClick={() => toggleObjectVisibility(part.id)}
                                    className={`w-6 h-6 rounded inline-flex items-center justify-center shrink-0 ${
                                      part.hidden
                                        ? 'bg-[#e8e7df] text-[#8a8f96] hover:bg-[#dcdad0]'
                                        : 'hover:bg-[#e8e7df] text-[#374151]'
                                    }`}
                                  >
                                    {part.hidden ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                                  </button>
                                  <button type="button" onClick={() => openDraft(part.file, part.label, part.source, part.hole, part)}
                                    title="编辑代码与参数"
                                    className="w-6 h-6 rounded bg-[#fff5cc] hover:bg-[#ffe999] text-[#7a4f00] inline-flex items-center justify-center shrink-0">
                                    <Code2 className="w-3.5 h-3.5" />
                                  </button>
                                  <button type="button" onClick={() => duplicateObject(part.id)}
                                    title="复制对象"
                                    className="w-6 h-6 rounded hover:bg-[#e8e7df] text-[#5a626a] inline-flex items-center justify-center shrink-0">
                                    <Copy className="w-3 h-3" />
                                  </button>
                                  <button type="button" onClick={() => removeObjectById(part.id)}
                                    title="删除对象"
                                    className="w-6 h-6 rounded hover:bg-rose-100 text-rose-600 inline-flex items-center justify-center shrink-0">
                                    <Trash2 className="w-3 h-3" />
                                  </button>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    ) : selectedPart ? (
                      <div className="shrink-0 space-y-3">
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            data-testid="cad-back-to-outline-btn"
                            onClick={() => setSelectedId(null)}
                            title="返回场景对象列表"
                            className="px-2 h-7 rounded bg-white border border-[#c5c3b6] hover:bg-[#faf8ee] text-xs font-semibold text-[#374151] inline-flex items-center justify-center shrink-0 whitespace-nowrap"
                          >
                            列表
                          </button>
                          <input
                            value={selectedPart.label}
                            onChange={(e) => updateSelectedPart({ label: e.target.value })}
                            className="flex-1 min-w-0 bg-white border border-[#c5c3b6] focus:border-[#c98a00] rounded px-2 py-1 text-xs font-semibold text-[#1f2428] focus:outline-none"
                          />
                          <button
                            type="button"
                            data-testid="cad-selected-visibility-btn"
                            onClick={() => toggleObjectVisibility(selectedPart.id)}
                            title={selectedPart.hidden ? '显示当前元件' : '隐藏当前元件'}
                            aria-pressed={!selectedPart.hidden}
                            className={`w-7 h-7 rounded border inline-flex items-center justify-center shrink-0 ${
                              selectedPart.hidden
                                ? 'bg-[#e8e7df] border-[#c5c3b6] text-[#8a8f96] hover:bg-[#dcdad0]'
                                : 'bg-white border-[#c5c3b6] hover:bg-[#faf8ee] text-[#374151]'
                            }`}
                          >
                            {selectedPart.hidden ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                          </button>
                          <button type="button" onClick={() => {
                            const mesh = selectedMeshRef.current;
                            if (!mesh || mesh.userData.id !== selectedPart.id) return;
                            const bottom = new THREE.Box3().setFromObject(mesh, true).min.y;
                            if (Number.isFinite(bottom)) updateSelectedPart({ z: Number((selectedPart.z - bottom).toFixed(6)) });
                          }} title="落到工作平面 (Z 贴底)" className="w-7 h-7 rounded bg-white border border-[#c5c3b6] hover:bg-[#faf8ee] inline-flex items-center justify-center shrink-0">
                            <ArrowDownToLine className="w-3.5 h-3.5" />
                          </button>
                          <button type="button" onClick={() => duplicateObject(selectedPart.id)} title="复制当前元件"
                            className="w-7 h-7 rounded bg-white border border-[#c5c3b6] hover:bg-[#faf8ee] inline-flex items-center justify-center shrink-0">
                            <Copy className="w-3.5 h-3.5" />
                          </button>
                          <button type="button" onClick={() => updateSelectedPart({ rx: 0, ry: 0, rz: 0 })} title="旋转角度归零"
                            className="w-7 h-7 rounded bg-white border border-[#c5c3b6] hover:bg-[#faf8ee] inline-flex items-center justify-center shrink-0">
                            <RotateCcw className="w-3.5 h-3.5" />
                          </button>
                          <button type="button" onClick={removeSelected} title="删除当前元件"
                            className="w-7 h-7 rounded bg-rose-50 hover:bg-rose-100 text-rose-600 border border-rose-300 inline-flex items-center justify-center shrink-0">
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        <p className="text-[11px] font-mono text-[#0f766e] bg-white border border-[#d4d2c5] rounded px-2 py-1 break-all">
                          {selectedPart.call}
                        </p>

                        <button
                          type="button"
                          onClick={() => openDraft(selectedPart.file, selectedPart.label, selectedPart.source, selectedPart.hole, selectedPart)}
                          className="w-full py-1.5 rounded border border-[#c59600] bg-[#f9d72c] hover:bg-[#f2ca16] text-xs font-bold text-[#2a1f00] inline-flex items-center justify-center gap-1.5 shadow-sm"
                        >
                          <Code2 className="w-4 h-4" /> 编辑代码与参数
                        </button>

                        <div className="grid grid-cols-2 gap-1 p-0.5 rounded bg-[#e6e5dc] border border-[#cbc9bc]">
                          <button type="button" onClick={() => updateSelectedPart({ hole: false })}
                            className={`py-1 rounded text-xs font-semibold inline-flex items-center justify-center gap-1 ${
                              selectedPart.hole ? 'text-[#5a626a]' : 'bg-white text-[#7a4f00] shadow-sm'
                            }`}>
                            <Box className="w-3.5 h-3.5" /> 实心
                          </button>
                          <button type="button" onClick={() => updateSelectedPart({ hole: true })}
                            className={`py-1 rounded text-xs font-semibold inline-flex items-center justify-center gap-1 ${
                              selectedPart.hole ? 'bg-white text-rose-600 shadow-sm' : 'text-[#5a626a]'
                            }`}>
                            <Scissors className="w-3.5 h-3.5" /> 挖孔
                          </button>
                        </div>

                        <div className="grid grid-cols-3 gap-1.5">
                          <Field label="X" axis={0} value={selectedPart.x} onChange={(x) => updateSelectedPart({ x })} />
                          <Field label="Y" axis={1} value={selectedPart.y} onChange={(y) => updateSelectedPart({ y })} />
                          <Field label="Z" axis={2} value={selectedPart.z} onChange={(z) => updateSelectedPart({ z })} />
                        </div>

                        <div className="grid grid-cols-3 gap-1.5">
                          <Field label="转 X°" axis={0} step={15} value={selectedPart.rx ?? 0} onChange={(rx) => updateSelectedPart({ rx })} />
                          <Field label="转 Y°" axis={1} step={15} value={selectedPart.ry ?? 0} onChange={(ry) => updateSelectedPart({ ry })} />
                          <Field label="转 Z°" axis={2} step={15} value={selectedPart.rz ?? 0} onChange={(rz) => updateSelectedPart({ rz })} />
                        </div>

                        <div className="rounded border border-[#cbc9bc] bg-white p-2 space-y-1.5" data-testid="cad-align-card">
                          <div className="text-[11px] font-semibold text-[#1f2428]">对齐</div>
                          <div className="grid grid-cols-2 gap-1">
                            <button type="button" onClick={() => alignSelected('origin')} className="py-1 px-2 rounded bg-[#fafaf6] hover:bg-[#fff8dc] border border-[#c5c3b6] text-[11px]">XY 居中原点</button>
                            <button type="button" onClick={() => alignSelected('ground')} className="py-1 px-2 rounded bg-[#fafaf6] hover:bg-[#fff8dc] border border-[#c5c3b6] text-[11px]">落到工作平面</button>
                          </div>
                          <select value={alignTargetId} onChange={(e) => setAlignTargetId(e.target.value)} className="w-full rounded bg-[#fafaf6] border border-[#c5c3b6] text-[11px] px-2 py-1">
                            <option value="">选择对齐目标…</option>
                            {placements.filter((p) => p.id !== selectedPart.id).map((p) => (<option key={p.id} value={p.id}>{p.label}</option>))}
                          </select>
                          <div className="grid grid-cols-4 gap-1">
                            {(['x', 'y', 'z', 'xyz'] as const).map((k) => (
                              <button key={k} type="button" onClick={() => alignSelected(k)} className="py-1 rounded bg-[#fafaf6] hover:bg-[#fff8dc] border border-[#c5c3b6] text-[11px]">{k === 'xyz' ? '全部' : k.toUpperCase()}</button>
                            ))}
                          </div>
                        </div>

                        <div className="rounded border border-[#cbc9bc] bg-white p-2 space-y-2">
                          <div className="text-[11px] font-semibold text-[#1f2428] inline-flex items-center gap-1.5">
                            <FlipHorizontal2 className="w-3.5 h-3.5 text-[#2563eb]" /> 对称镜像与阵列建模
                          </div>
                          <div className="grid grid-cols-2 gap-1">
                            <button type="button" data-testid="cad-mirror-x" onClick={() => handleMirrorSelected('x')} className="py-1 px-2 rounded bg-[#fafaf6] hover:bg-[#fff8dc] border border-[#c5c3b6] text-[11px] font-medium">X 对称镜像</button>
                            <button type="button" data-testid="cad-mirror-y" onClick={() => handleMirrorSelected('y')} className="py-1 px-2 rounded bg-[#fafaf6] hover:bg-[#fff8dc] border border-[#c5c3b6] text-[11px] font-medium">Y 对称镜像</button>
                          </div>
                          <div className="pt-1 border-t border-[#e0ded2] space-y-1.5">
                            <div className="grid grid-cols-4 gap-1 text-[10px] text-[#5a626a]">
                              <label className="space-y-0.5"><span>Nx</span><input type="number" min={1} max={8} value={arrayCountX} onChange={(e) => setArrayCountX(Math.max(1, Math.min(8, Number(e.target.value) || 1)))} className="w-full rounded bg-[#fafaf6] border border-[#c5c3b6] px-1 py-0.5 font-mono" /></label>
                              <label className="space-y-0.5"><span>Ny</span><input type="number" min={1} max={8} value={arrayCountY} onChange={(e) => setArrayCountY(Math.max(1, Math.min(8, Number(e.target.value) || 1)))} className="w-full rounded bg-[#fafaf6] border border-[#c5c3b6] px-1 py-0.5 font-mono" /></label>
                              <label className="space-y-0.5"><span>ΔX</span><input type="number" step={2} value={arrayStepX} onChange={(e) => setArrayStepX(Number(e.target.value) || 0)} className="w-full rounded bg-[#fafaf6] border border-[#c5c3b6] px-1 py-0.5 font-mono" /></label>
                              <label className="space-y-0.5"><span>ΔY</span><input type="number" step={2} value={arrayStepY} onChange={(e) => setArrayStepY(Number(e.target.value) || 0)} className="w-full rounded bg-[#fafaf6] border border-[#c5c3b6] px-1 py-0.5 font-mono" /></label>
                            </div>
                            <button type="button" data-testid="cad-linear-array-btn" onClick={handleLinearArraySelected} className="w-full py-1 rounded border border-emerald-400 bg-emerald-50 hover:bg-emerald-100 text-[11px] font-semibold text-emerald-800">
                              生成线性矩阵阵列 ({arrayCountX}×{arrayCountY})
                            </button>
                          </div>
                          <div className="pt-1 border-t border-[#e0ded2] space-y-1.5">
                            <div className="grid grid-cols-2 gap-1.5 text-[10px] text-[#5a626a]">
                              <label className="space-y-0.5"><span>圆周等分数 N</span><input type="number" min={2} max={24} value={polarCount} onChange={(e) => setPolarCount(Math.max(2, Math.min(24, Number(e.target.value) || 2)))} className="w-full rounded bg-[#fafaf6] border border-[#c5c3b6] px-1.5 py-0.5 font-mono" /></label>
                              <label className="space-y-0.5"><span>阵列半径 R(mm)</span><input type="number" min={4} step={2} value={polarRadius} onChange={(e) => setPolarRadius(Math.max(4, Number(e.target.value) || 24))} className="w-full rounded bg-[#fafaf6] border border-[#c5c3b6] px-1.5 py-0.5 font-mono" /></label>
                            </div>
                            <button type="button" data-testid="cad-circular-array-btn" onClick={handleCircularArraySelected} className="w-full py-1 rounded border border-blue-300 bg-[#eef5ff] hover:bg-blue-100 text-[11px] font-semibold text-[#1e40af]">
                              生成 360° 圆周极轴阵列
                            </button>
                          </div>
                        </div>

                        {!selectedPart.hole && (
                          <div>
                            <div className="text-[11px] font-medium text-[#5a626a] mb-1">外观颜色</div>
                            <div className="flex flex-wrap gap-1.5">
                              {SHAPE_COLORS.map((color) => (
                                <button
                                  key={color}
                                  type="button"
                                  onClick={() => updateSelectedPart({ color })}
                                  className={`w-6 h-6 rounded-full border-2 transition-transform hover:scale-110 ${
                                    (selectedPart.color ?? '#f59f00') === color ? 'border-[#1f2428] scale-110' : 'border-transparent'
                                  }`}
                                  style={{ background: color }}
                                />
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    ) : null}
                  </div>
                </div>

              <div className="mt-3 pt-2 shrink-0 border-t border-[#d4d2c5] flex items-center justify-between text-[10px] text-[#646b73]">
                <span className="inline-flex items-center gap-1 font-mono">
                  <Sparkles className="w-3 h-3 text-[#b47800]" />
                  {hostStatus?.engineReady ? hostStatus.engineVersion : `OpenSCAD ${OPENSCAD_WEB_BUILD}`}
                </span>
                <span>{hostStatus?.engineReady ? 'Native Manifold' : 'WASM'}</span>
              </div>
            </div>
          </aside>
          </>
        )}
      </div>

      {/* Classic OpenSCAD Bottom Status Bar */}
      <footer role="status" className="h-6 shrink-0 border-t border-[#c5c3b6] bg-[#e6e5dc] px-2.5 flex items-center gap-3 text-[11px] text-[#2c3137]">
        <span className="shrink-0 font-semibold font-mono" title={currentFilePath || '尚未保存到磁盘路径'}>
          {openedFile || `${title || '未命名'}.scadz`}{dirty ? ' *' : ''}
        </span>
        {dirty && lastAutosaveAt && (
          <span className="shrink-0 text-[10px] px-1.5 py-0.2 rounded bg-[#fff3c4] text-[#7a5200] border border-[#e3c878] font-mono" title="已自动写入临时备份文件；保存时仍写入原用户文件">
            临时备份 {lastAutosaveAt}
          </span>
        )}
        <span className="text-[#9e9c8f]">|</span>
        <span className="min-w-0 flex-1 truncate">{rendering ? 'OpenSCAD 正在编译渲染…' : status}</span>
        <span className="shrink-0 font-mono text-[#5a626a]">{orthographic ? '正交' : '透视'}</span>
        <span className="shrink-0 font-mono text-[#5a626a]">{script?.trim() ? 'SCAD 脚本' : `${placements.length} 零件`}</span>
        <button
          type="button"
          data-testid="cad-footer-about-btn"
          onClick={() => setShowAboutModal(true)}
          className="shrink-0 font-mono text-[#5a626a] hover:text-[#7c4d00] hover:underline"
          title="查看关于 AISCAD · 墨刻具身工场 · 张工的车库 出品 · MOOC2.AI"
        >
          AISCAD {hostStatus?.version || APP_VERSION} · MOOC2.AI
        </button>
      </footer>

      {objectMenu && menuLabel !== undefined && (
        <div
          ref={objectMenuRef}
          role="menu"
          aria-label={`${menuLabel} 对象操作`}
          className="fixed z-[90] w-44 max-h-[calc(100dvh-8px)] overflow-auto rounded border border-[#b5b3a6] bg-[#fafaf6] p-1 text-xs text-[#1f2428] shadow-xl"
          style={{ left: `clamp(4px, ${objectMenu.x}px, 100vw - 180px)`, top: `clamp(4px, ${objectMenu.y}px, 100dvh - 164px)` }}
          onContextMenu={(event) => event.preventDefault()}
          onKeyDown={(event) => {
            if (event.key === 'Escape' || event.key === 'Tab') {
              if (event.key === 'Escape') event.preventDefault();
              event.stopPropagation();
              setObjectMenu(null);
            } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
              event.preventDefault();
              const items = Array.from(event.currentTarget.querySelectorAll('button'));
              const step = event.key === 'ArrowDown' ? 1 : -1;
              items[(items.indexOf(document.activeElement as HTMLButtonElement) + step + items.length) % items.length]?.focus();
            }
          }}
        >
          <div className="truncate px-2 py-1 font-semibold text-[#646b73]" aria-hidden="true">{menuLabel}</div>
          {[
            { label: '打开编辑器', icon: Code2, action: () => { setSelectedId(objectMenu.id); if (menuPart) editPartRef.current(objectMenu.id); } },
            { label: menuPart?.hidden ? '显示对象' : '隐藏对象', icon: menuPart?.hidden ? Eye : EyeOff, action: () => toggleObjectVisibility(objectMenu.id) },
            { label: '复制对象', icon: Copy, action: () => duplicateObject(objectMenu.id) },
            { label: '删除对象', icon: Trash2, action: () => removeObjectById(objectMenu.id) },
          ].map(({ label, icon: Icon, action }) => (
            <button key={label} type="button" role="menuitem" tabIndex={-1}
              className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left hover:bg-[#fff3c4] focus:bg-[#fff3c4] focus:outline-none"
              onClick={() => { setObjectMenu(null); action(); }}>
              <Icon className="h-3.5 w-3.5 shrink-0" />{label}
            </button>
          ))}
        </div>
      )}

      {draft && (
        <Suspense fallback={null}>
          <LazyPartDialog
            draft={draft}
            extraFiles={customParts}
            canUpdateSelected={Boolean(selectedPart)}
            editorDark={editorDark}
            onToggleEditorDark={() => setEditorDark((v) => !v)}
            onChange={setDraft}
            onCancel={() => setDraft(null)}
            onCommit={commitDraft}
          />
        </Suspense>
      )}

      {showAiGenerator && (
        <Suspense fallback={null}>
          <LazyCadAiGeneratorModal
            open={showAiGenerator}
            initialMode={aiInitialMode}
            initialPrompt={aiInitialPrompt}
            currentCode={source}
            compileError={lastCompileError}
            onClose={() => setShowAiGenerator(false)}
            onApplyMasterScript={handleApplyAiMasterScript}
            onOpenAsPart={handleOpenAiGeneratedPart}
          />
        </Suspense>
      )}

      {showAboutModal && (
        <Suspense fallback={null}>
          <LazyAboutAiscadModal
            open={showAboutModal}
            hostStatus={hostStatus}
            onClose={() => setShowAboutModal(false)}
            onFeaturesChanged={(nextFeatures) => {
              setHostStatus((prev) => (prev ? { ...prev, features: nextFeatures } : prev));
            }}
          />
        </Suspense>
      )}

      {showCheatSheet && (
        <Suspense fallback={null}>
          <LazyOpenScadCheatSheetModal
            open={showCheatSheet}
            onClose={() => setShowCheatSheet(false)}
            onInsertSnippet={(snippet) => {
              importScadSourceAsComponent(snippet, 'snippet_part.scad');
            }}
          />
        </Suspense>
      )}

      {converterModal.open && (
        <Suspense fallback={null}>
          <LazyScadConverterModal
            open={converterModal.open}
            initialScadSource={converterModal.source}
            initialFileName={converterModal.fileName}
            meshReadyTick={partMeshTick}
            onApplyConvertedDesign={(convertedDesign, summaryText) => {
              applyConvertedDisassemblableDesign(
                convertedDesign,
                summaryText,
                converterModal.fileName
              );
            }}
            onExportScadzFile={(convertedDesign) => {
              applyConvertedDisassemblableDesign(
                convertedDesign,
                `已同步 ${convertedDesign.placements.length} 个拆装对象，正在导出 .scadz…`,
                converterModal.fileName
              );
              void saveScadzProject(true);
            }}
            onPickAnotherScadFile={() => {
              void openScadConverterWindow(true);
            }}
            onClose={() => setConverterModal((prev) => ({ ...prev, open: false }))}
          />
        </Suspense>
      )}

      {teachingWindow && (() => {
        const idx = transmissionExamples.findIndex((t) => t.id === teachingWindow.id);
        const total = transmissionExamples.length;
        return (
          <Suspense fallback={null}>
            <LazyTeachingLessonWindow
              title={teachingWindow.title}
              lessonUrl={teachingWindow.lessonUrl}
              lessonIndex={idx >= 0 ? idx : undefined}
              totalLessons={idx >= 0 ? total : undefined}
              onPrevLesson={
                idx >= 0
                  ? () => loadCadExample(transmissionExamples[(idx - 1 + total) % total])
                  : undefined
              }
              onNextLesson={
                idx >= 0
                  ? () => loadCadExample(transmissionExamples[(idx + 1) % total])
                  : undefined
              }
              onClose={() => setTeachingWindow(null)}
            />
          </Suspense>
        );
      })()}

      {showPolyforkModal && (
        <Suspense fallback={null}>
          <LazyPolyforkBrowserModal
            open={showPolyforkModal}
            initialClass={polyforkClass}
            existingParts={availablePresets}
            onClose={() => setShowPolyforkModal(false)}
            onSelectConvertedPart={(part, isNewlyConverted) => {
              const importedPart = isNewlyConverted ? persistPolyforkPart(part) : part;
              if (isNewlyConverted) {
                setCustomParts((prev) => [
                  { file: importedPart.file, source: importedPart.source },
                  ...prev.filter((item) => item.file !== part.file),
                ]);
              }
              setShowPolyforkModal(false);
              openPresetTool(importedPart);
              if (isNewlyConverted && part.summary) setStatus(part.summary);
            }}
          />
        </Suspense>
      )}
    </div>
  );
};

const sharedPartMaterialPool = new Map<string, THREE.MeshStandardMaterial>();
const sharedPartEdgeMaterialPool = new Map<number, THREE.LineBasicMaterial>();

function getSharedPartMaterial(baseColor: string, isHole: boolean): THREE.MeshStandardMaterial {
  const key = isHole ? '__hole__' : baseColor.toLowerCase();
  let mat = sharedPartMaterialPool.get(key);
  if (!mat) {
    mat = new THREE.MeshStandardMaterial({
      color: isHole ? 0x9aa4b2 : baseColor,
      roughness: 0.4,
      metalness: 0.06,
      transparent: isHole,
      opacity: isHole ? 0.42 : 1,
      depthWrite: !isHole,
    });
    mat.userData.__sharedPool = true;
    sharedPartMaterialPool.set(key, mat);
  }
  return mat;
}

function getSharedPartEdgeMaterial(hexColor: number): THREE.LineBasicMaterial {
  let mat = sharedPartEdgeMaterialPool.get(hexColor);
  if (!mat) {
    mat = new THREE.LineBasicMaterial({ color: hexColor });
    mat.userData.__sharedPool = true;
    sharedPartEdgeMaterialPool.set(hexColor, mat);
  }
  return mat;
}

function disposeCadMesh(object: THREE.Object3D) {
  object.traverse(node => {
    const { geometry, material } = node as THREE.Mesh;
    if (geometry && !geometry.userData?.__sharedPool) {
      geometry.dispose();
    }
    if (Array.isArray(material)) {
      material.forEach(item => {
        if (item && !item.userData?.__sharedPool) item.dispose();
      });
    } else if (material && !material.userData?.__sharedPool) {
      material.dispose();
    }
  });
}

function setWorkplanePose(mesh: THREE.Mesh, pose: ScadPlacement) {
  mesh.position.set(pose.x, pose.z, pose.y);
  mesh.rotation.copy(workplaneRotation(pose));
}

function buildPartMesh(
  part: ScadPlacement,
  selected: boolean,
  cachedStl: ArrayBuffer
): THREE.Mesh {
  const geometry = getSharedPartGeometry(cachedStl);

  const baseColor = part.color || '#f59f00';
  const material = getSharedPartMaterial(baseColor, Boolean(part.hole));
  const mesh = new THREE.Mesh(geometry, material);
  setWorkplanePose(mesh, part);
  mesh.userData.id = part.id;
  mesh.userData.faceMateReady = true;
  if ((selected || part.hole) && canBuildSafeEdges(geometry)) {
    const edges = new THREE.LineSegments(
      getSharedPartEdgesGeometry(geometry),
      getSharedPartEdgeMaterial(selected ? 0x1c7ed6 : 0xe11d48)
    );
    mesh.add(edges);
  }
  return mesh;
}
