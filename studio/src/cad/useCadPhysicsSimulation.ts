import { deviceProfile, viewportProfile } from './performanceProfile';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
import type { CadProjectDesign, ScadPlacement } from './model';
import { cadRotationAngles, workplaneRotation, type CadPose } from './faceMate';
import {
  getCachedPartStl,
  renderPartPreviewStl,
  type ScadFile,
  type SimPartBuildRole,
} from './openscadEngine';
import { isDualRoleActuatorPlacement } from './simActuatorParts';
import {
  createDefaultSimCase,
  type SimActuatorConfig,
  type SimCase,
  type SimJointDef,
  type SimTimelineDef,
  type SimTransmissionDef,
} from './simCase';
import type {
  SimAssemblyGraph,
  SimPreparedGeometry,
} from './simGraphBuilder';

type SimGraphBuilderModule = typeof import('./simGraphBuilder');
let cachedSimGraphBuilder: SimGraphBuilderModule | null = null;
async function loadSimGraphBuilder(): Promise<SimGraphBuilderModule> {
  if (!cachedSimGraphBuilder) {
    cachedSimGraphBuilder = await import('./simGraphBuilder');
  }
  return cachedSimGraphBuilder;
}
import type {
  SimActiveForceTelemetry,
  SimActuatorTelemetry,
  SimGripTelemetry,
  SimJointReading,
  SimKinematicsTelemetry,
  SimSpringTelemetry,
  SimWorkerCommand,
  SimWorkerEvent,
} from './simProtocol';
import type { SimRunState } from './SimControlPanel';
import {
  buildSimJointOverlayGroup,
  createInitialSimJointDraft,
  type SimJointDraft,
} from './SimJointTool';
import {
  createExternalStore,
  INITIAL_SIM_LIVE_TELEMETRY,
  type SimLiveTelemetrySnapshot,
} from './viewportLiveStores';

/** Exact workplane STL transform matching `CadStudio.tsx`. */
function parseStlToWorkplaneGeometry(stl: ArrayBuffer): THREE.BufferGeometry {
  const geometry = new STLLoader().parse(stl);
  geometry.rotateX(-Math.PI / 2);
  geometry.scale(1, 1, -1);
  const pos = geometry.getAttribute('position');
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
  geometry.computeVertexNormals();
  return geometry;
}

function disposeObject3D(obj: THREE.Object3D): void {
  obj.traverse((node) => {
    const mesh = node as THREE.Mesh;
    // Never dispose ArrowHelper's module-singleton _lineGeometry / _coneGeometry in Three.js r186
    const isArrowSharedPart =
      node instanceof THREE.ArrowHelper || node.parent instanceof THREE.ArrowHelper;
    if (!isArrowSharedPart) {
      mesh.geometry?.dispose();
    }
    if (Array.isArray(mesh.material)) mesh.material.forEach((m) => m.dispose());
    else mesh.material?.dispose();
  });
}

export interface UseCadPhysicsSimulationParams {
  showSim: boolean;
  design: CadProjectDesign;
  placements: readonly ScadPlacement[];
  customParts: readonly ScadFile[];
  sceneRef: React.MutableRefObject<THREE.Scene | null>;
  cameraRef?: React.MutableRefObject<THREE.PerspectiveCamera | null>;
  controlsRef?: React.MutableRefObject<{ target: THREE.Vector3; update: () => void } | null>;
  proxyRef: React.MutableRefObject<THREE.Group | null>;
  solidRef: React.MutableRefObject<THREE.Mesh | null>;
  rendererRef: React.MutableRefObject<THREE.WebGLRenderer | null>;
  invalidateViewportRef: React.MutableRefObject<(() => void) | null>;
  partMeshTick: number;
  onSaveSimCase: (next: SimCase) => void;
  onBakePlacements: (baked: ScadPlacement[]) => void;
  onStatus: (text: string) => void;
  onConsole: (text: string, level?: 'info' | 'warn' | 'error') => void;
}

export function useCadPhysicsSimulation({
  showSim,
  design,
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
  onSaveSimCase,
  onBakePlacements,
  onStatus,
  onConsole,
}: UseCadPhysicsSimulationParams) {
  const simCase = useMemo(() => design.simCase ?? createDefaultSimCase(), [design.simCase]);
  const simCaseRef = useRef(simCase);
  simCaseRef.current = simCase;
  const placementsLiveRef = useRef(placements);
  placementsLiveRef.current = placements;

  const [runState, setRunState] = useState<SimRunState>('stopped');
  const runStateRef = useRef<SimRunState>('stopped');
  runStateRef.current = runState;

  const telemetryStoreRef = useRef(
    createExternalStore<SimLiveTelemetrySnapshot>(INITIAL_SIM_LIVE_TELEMETRY)
  );
  const telemetryStore = telemetryStoreRef.current;
  const [stalledKey, setStalledKey] = useState('');
  const [graph, setGraph] = useState<SimAssemblyGraph | null>(null);
  const [engine, setEngine] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [jointDraft, setJointDraft] = useState<SimJointDraft | null>(null);
  const [timelineOpen, setTimelineOpen] = useState(false);

  const workerRef = useRef<Worker | null>(null);
  const nodeOrderRef = useRef<string[]>([]);
  const simRenderGroupRef = useRef<THREE.Group | null>(null);
  const simMeshesMapRef = useRef<Map<string, THREE.Mesh>>(new Map());
  const gizmoOverlayRef = useRef<THREE.Group | null>(null);
  const lastUiTelemetryAtRef = useRef(0);
  const activelyDraggedPartIdRef = useRef<string | null>(null);
  const lastPreparedGeomMapRef = useRef<Map<string, SimPreparedGeometry>>(new Map());
  const activeGraphTopologyKeyRef = useRef<string>('');
  const topologyCommitTimerRef = useRef<number | null>(null);
  const preparedGeomCacheRef = useRef(
    new WeakMap<ArrayBuffer, { threeGeom: THREE.BufferGeometry; simGeom: SimPreparedGeometry }>()
  );
  const generation = useRef(0);
  const buildTimer = useRef<number | null>(null);

  const lockJoint = useCallback((id: string, locked: boolean) => {
    workerRef.current?.postMessage({ type: 'lock_joint', id, locked } satisfies SimWorkerCommand);
  }, []);

  useEffect(() => {
    if (runState !== 'playing' && runState !== 'paused') return;
    for (const id of simCase.inspection?.covers ?? []) {
      const mesh = simMeshesMapRef.current.get(id);
      if (!mesh || !(mesh.material instanceof THREE.MeshStandardMaterial)) continue;
      const transparent = !!simCase.inspection?.enabled;
      Object.assign(mesh.material, {
        transparent,
        opacity: transparent ? 0.13 : 1,
        depthWrite: !transparent,
      });
      mesh.material.needsUpdate = true;
      mesh.children.forEach((child) => {
        if (child instanceof THREE.LineSegments) child.visible = !transparent;
      });
    }
    invalidateViewportRef.current?.();
  }, [simCase.inspection, runState, invalidateViewportRef]);

  const clearBuildTimer = useCallback(() => {
    if (buildTimer.current !== null) window.clearTimeout(buildTimer.current);
    buildTimer.current = null;
  }, []);

  const changeState = useCallback((state: SimRunState) => {
    runStateRef.current = state;
    setRunState(state);
  }, []);

  const updateSimCase = useCallback(
    (updater: (prev: SimCase) => SimCase) => {
      const next = updater(simCaseRef.current);
      simCaseRef.current = next;
      onSaveSimCase(next);
    },
    [onSaveSimCase]
  );

  const getOrPrepareStl = useCallback((stl: ArrayBuffer, sg: SimGraphBuilderModule) => {
    const hit = preparedGeomCacheRef.current.get(stl);
    if (hit) return hit;
    const threeGeom = parseStlToWorkplaneGeometry(stl);
    const simGeom = sg.prepareGeometryForSim(threeGeom);
    const entry = { threeGeom, simGeom };
    preparedGeomCacheRef.current.set(stl, entry);
    return entry;
  }, []);

  // Only re-scan 3D meshes in preview graph when topology-relevant fields change (not slider tweaks!)
  const previewTopologyKey = useMemo(
    () =>
      JSON.stringify([
        simCase.engine,
        simCase.autoConnect,
        simCase.concaveMode,
        simCase.groundedIds,
        simCase.ungroundedIds,
        simCase.concaveIds,
        simCase.joints,
        simCase.transmissions,
        simCase.disabledCollisionPairs,
        simCase.axialLoad?.joint,
      ]),
    [
      simCase.engine,
      simCase.autoConnect,
      simCase.concaveMode,
      simCase.groundedIds,
      simCase.ungroundedIds,
      simCase.concaveIds,
      simCase.joints,
      simCase.transmissions,
      simCase.disabledCollisionPairs,
      simCase.axialLoad?.joint,
    ]
  );

  useEffect(() => {
    if (!showSim || runState !== 'stopped') return;
    let cancelled = false;
    const buildPreview = async () => {
      const sg = await loadSimGraphBuilder();
      if (cancelled) return;
      const geomMap = new Map<string, SimPreparedGeometry>();
      const extras = [...customParts];
      const pendingTasks = new Map<string, Promise<ArrayBuffer | null>>();

      const fetchRoleStl = (source: string, call: string, role: SimPartBuildRole) => {
        const cached = getCachedPartStl(source, call, extras, role);
        if (cached) return Promise.resolve(cached);
        const key = `${role}\0${call}\0${source}`;
        let p = pendingTasks.get(key);
        if (!p) {
          p = renderPartPreviewStl(source, call, extras, role, false)
            .then((r) => r.stl)
            .catch(() => null);
          pendingTasks.set(key, p);
        }
        return p;
      };

      await Promise.all(
        placements.map(async (p) => {
          if (p.hole) return;
          if (isDualRoleActuatorPlacement(p)) {
            const [stStl, roStl] = await Promise.all([
              fetchRoleStl(p.source, p.call, 'stator'),
              fetchRoleStl(p.source, p.call, 'rotor'),
            ]);
            if (cancelled) return;
            if (stStl && roStl) {
              geomMap.set(`${p.id}::stator`, getOrPrepareStl(stStl, sg).simGeom);
              geomMap.set(`${p.id}::rotor`, getOrPrepareStl(roStl, sg).simGeom);
              return;
            }
          }
          const cached = getCachedPartStl(p.source, p.call, extras, 'all');
          if (cached) {
            geomMap.set(p.id, getOrPrepareStl(cached, sg).simGeom);
          }
        })
      );
      if (cancelled) return;
      setGraph(sg.buildSimAssemblyGraph(placements, geomMap, simCaseRef.current));
    };
    void buildPreview().catch((err) => {
      if (!cancelled) setErrorMessage(err instanceof Error ? err.message : String(err));
    });
    return () => {
      cancelled = true;
    };
  }, [showSim, runState, placements, customParts, previewTopologyKey, partMeshTick, getOrPrepareStl]);

  const clearSimRenderGroup = useCallback(() => {
    const scene = sceneRef.current;
    if (simRenderGroupRef.current && scene) {
      scene.remove(simRenderGroupRef.current);
      disposeObject3D(simRenderGroupRef.current);
    }
    simRenderGroupRef.current = null;
    simMeshesMapRef.current.clear();
    if (proxyRef.current) proxyRef.current.visible = true;
    invalidateViewportRef.current?.();
  }, [sceneRef, proxyRef, invalidateViewportRef]);

  const terminateWorker = useCallback(() => {
    workerRef.current?.terminate();
    workerRef.current = null;
  }, []);

  const releaseRun = useCallback(
    (forceKillWorker = false) => {
      ++generation.current;
      clearBuildTimer();
      if (topologyCommitTimerRef.current !== null) window.clearTimeout(topologyCommitTimerRef.current);
      topologyCommitTimerRef.current = null;
      if (forceKillWorker || runStateRef.current === 'compiling') {
        terminateWorker();
      } else if (workerRef.current) {
        workerRef.current.postMessage({ type: 'dispose' } satisfies SimWorkerCommand);
      }
      lastPreparedGeomMapRef.current.clear();
      activelyDraggedPartIdRef.current = null;
      nodeOrderRef.current = [];
      clearSimRenderGroup();
    },
    [clearBuildTimer, clearSimRenderGroup, terminateWorker]
  );

  const stopAndReset = useCallback(() => {
    releaseRun(false);
    changeState('stopped');
    telemetryStore.set(INITIAL_SIM_LIVE_TELEMETRY);
    setStalledKey('');
    setEngine('');
    setErrorMessage(null);
  }, [releaseRun, changeState, telemetryStore]);

  useEffect(() => {
    if (!showSim) {
      if (runStateRef.current !== 'stopped') stopAndReset();
      terminateWorker();
      setTimelineOpen(false);
      setJointDraft(null);
      setGraph(null);
    }
  }, [showSim, stopAndReset, terminateWorker]);

  useEffect(() => () => releaseRun(true), [releaseRun]);

  // A changed design invalidates the worker's collider and node order.
  useEffect(() => {
    if (runStateRef.current !== 'stopped') stopAndReset();
  }, [placements, customParts, design.script, stopAndReset]);

  const startOrResume = useCallback(async () => {
    if (runStateRef.current === 'paused' && workerRef.current) {
      changeState('playing');
      workerRef.current.postMessage({ type: 'play' } satisfies SimWorkerCommand);
      return;
    }
    if (runStateRef.current === 'compiling' || runStateRef.current === 'playing') return;

    const scene = sceneRef.current;
    if (!scene || !placements.some((p) => !p.hole)) return;
    const session = ++generation.current;
    const profile = rendererRef.current
      ? viewportProfile(rendererRef.current.getContext())
      : deviceProfile;
    const fail = (msg: string) => {
      if (session !== generation.current) return;
      releaseRun(true);
      changeState('error');
      setErrorMessage(msg);
      onConsole(`仿真失败：${msg}`, 'error');
    };
    setErrorMessage(null);
    changeState('compiling');
    setJointDraft(null);

    try {
      const sg = await loadSimGraphBuilder();
      const extras = [...customParts];
      const geomMap = new Map<string, SimPreparedGeometry>();
      const threeGeomsMap = new Map<string, THREE.BufferGeometry>();

      // Deduplicate identical part+role builds and execute concurrently
      const uniqueJobs = new Map<string, Promise<ArrayBuffer>>();
      const getStlForRole = (source: string, call: string, role: SimPartBuildRole): Promise<ArrayBuffer> => {
        const cached = getCachedPartStl(source, call, extras, role);
        if (cached) return Promise.resolve(cached);
        const key = `${role}\0${call}\0${source}`;
        let job = uniqueJobs.get(key);
        if (!job) {
          job = renderPartPreviewStl(source, call, extras, role, false).then((r) => r.stl);
          uniqueJobs.set(key, job);
        }
        return job;
      };

      const compiledParts = await Promise.all(
        placements
          .filter((p) => !p.hole)
          .map(async (p) => {
            if (isDualRoleActuatorPlacement(p)) {
              const [stStl, roStl] = await Promise.all([
                getStlForRole(p.source, p.call, 'stator'),
                getStlForRole(p.source, p.call, 'rotor'),
              ]);
              return { id: p.id, dual: true as const, stStl, roStl };
            }
            const stl = await getStlForRole(p.source, p.call, 'all');
            return { id: p.id, dual: false as const, stl };
          })
      );
      if (session !== generation.current) return;

      for (const item of compiledParts) {
        if (item.dual) {
          const stPrep = getOrPrepareStl(item.stStl, sg);
          const roPrep = getOrPrepareStl(item.roStl, sg);
          geomMap.set(`${item.id}::stator`, stPrep.simGeom);
          geomMap.set(`${item.id}::rotor`, roPrep.simGeom);
          threeGeomsMap.set(`${item.id}::stator`, stPrep.threeGeom);
          threeGeomsMap.set(`${item.id}::rotor`, roPrep.threeGeom);
        } else {
          const prep = getOrPrepareStl(item.stl, sg);
          geomMap.set(item.id, prep.simGeom);
          threeGeomsMap.set(item.id, prep.threeGeom);
        }
      }

      const activeCase = simCaseRef.current;
      lastPreparedGeomMapRef.current = geomMap;
      const builtGraph = sg.buildSimAssemblyGraph(placements, geomMap, activeCase);
      activeGraphTopologyKeyRef.current = JSON.stringify([
        builtGraph.joints.map((j) => [j.id, j.nodeA, j.nodeB]),
        builtGraph.transmissions.map((t) => [t.id, t.ratio]),
        builtGraph.clusters.map((c) => [c.clusterId, c.grounded, c.members.map((m) => m.nodeId)]),
      ]);
      setGraph(builtGraph);

      clearSimRenderGroup();
      const simGroup = new THREE.Group();
      simGroup.name = '__oscad_sim_dynamic_bodies';
      simRenderGroupRef.current = simGroup;
      const sharedGeometries = new Map<THREE.BufferGeometry, THREE.BufferGeometry>();
      const meshMap = new Map<string, THREE.Mesh>();
      const partById = new Map(placements.map((p) => [p.id, p]));

      for (const node of builtGraph.nodes) {
        const srcGeom = threeGeomsMap.get(node.nodeId);
        if (!srcGeom) continue;
        const part = partById.get(node.placementId);
        const baseColor = part?.color || '#f59f00';
        const mat = new THREE.MeshStandardMaterial({
          color: node.role === 'rotor' ? '#e2e8f0' : baseColor,
          roughness: node.role === 'rotor' ? 0.28 : 0.42,
          metalness: node.role === 'rotor' ? 0.45 : 0.08,
        });
        const geom = sharedGeometries.get(srcGeom) ?? srcGeom.clone();
        sharedGeometries.set(srcGeom, geom);
        const mesh = new THREE.Mesh(geom, mat);
        mesh.position.set(...node.worldPosMm);
        mesh.quaternion.set(...node.worldQuat);
        mesh.castShadow = mesh.receiveShadow = !profile.low;
        mesh.userData.id = node.placementId;
        mesh.userData.simNodeId = node.nodeId;

        if (node.sphereRadius) {
          const band = new THREE.Mesh(
            new THREE.TorusGeometry(node.sphereRadius, 0.048, 6, 32),
            new THREE.MeshBasicMaterial({ color: 0xfff7cc })
          );
          mesh.add(band);
        }
        if (!node.sphereRadius && !profile.low && geom.getAttribute('position').count < 60000) {
          const edges = new THREE.LineSegments(
            new THREE.EdgesGeometry(mesh.geometry, 28),
            new THREE.LineBasicMaterial({
              color: node.role === 'rotor' ? 0x0ea5e9 : 0x334155,
              transparent: true,
              opacity: 0.35,
            })
          );
          mesh.add(edges);
        }
        simGroup.add(mesh);
        meshMap.set(node.nodeId, mesh);
      }

      if (proxyRef.current) proxyRef.current.visible = false;
      if (solidRef.current) solidRef.current.visible = false;
      const cords: THREE.Line[] = [];
      const springLines: THREE.Line[] = [];
      const forceArrowPool: THREE.ArrowHelper[] = [];
      const spA = new THREE.Vector3();
      const spB = new THREE.Vector3();
      const spDir = new THREE.Vector3();
      const spAxis = new THREE.Vector3();
      const spRef = new THREE.Vector3();
      const spU = new THREE.Vector3();
      const spV = new THREE.Vector3();
      const spPt = new THREE.Vector3();
      const tmpForceDir = new THREE.Vector3();
      const tmpForceOrigin = new THREE.Vector3();
      const forceArrowsGroup = new THREE.Group();
      forceArrowsGroup.name = '__oscad_sim_live_forces';
      simGroup.add(forceArrowsGroup);
      scene.add(simGroup);
      simMeshesMapRef.current = meshMap;
      invalidateViewportRef.current?.();

      // Reuse warm worker when available so WASM engines don't recompile on every reset+play
      const worker =
        workerRef.current ??
        new Worker(new URL('./sim.worker.ts', import.meta.url), {
          type: 'module',
        });
      workerRef.current = worker;
      buildTimer.current = window.setTimeout(
        () => fail('碰撞体构建超时，请简化网格或改用凸包。'),
        120000
      );

      let followPrevPos: THREE.Vector3 | null = null;
      const applyInitialCameraView = () => {
        const camCfg = activeCase.camera;
        const cam = cameraRef?.current;
        const ctrl = controlsRef?.current;
        if (!camCfg || !cam || !ctrl) return;
        if (
          camCfg.azimuthDeg === undefined &&
          camCfg.elevationDeg === undefined &&
          camCfg.distanceScale === undefined
        ) {
          return;
        }
        const offset = cam.position.clone().sub(ctrl.target);
        const curRadius = Math.max(40, offset.length());
        const radius = curRadius * (camCfg.distanceScale ?? 1.0);
        const curEl = Math.asin(THREE.MathUtils.clamp(offset.y / curRadius, -0.98, 0.98));
        const curAz = Math.atan2(offset.x, offset.z);
        const el =
          camCfg.elevationDeg !== undefined ? THREE.MathUtils.degToRad(camCfg.elevationDeg) : curEl;
        const az =
          camCfg.azimuthDeg !== undefined ? THREE.MathUtils.degToRad(camCfg.azimuthDeg) : curAz;
        cam.position.set(
          ctrl.target.x + radius * Math.cos(el) * Math.sin(az),
          ctrl.target.y + radius * Math.sin(el),
          ctrl.target.z + radius * Math.cos(el) * Math.cos(az)
        );
        ctrl.update();
      };

      worker.onmessage = (ev: MessageEvent<SimWorkerEvent>) => {
        if (session !== generation.current || worker !== workerRef.current) return;
        const msg = ev.data;
        if (msg.type === 'ready') {
          nodeOrderRef.current = msg.nodeOrder;
          setEngine(msg.engine ?? 'Rapier3D');
          clearBuildTimer();
          applyInitialCameraView();
          changeState(msg.playing ? 'playing' : 'paused');
          onStatus(`物理仿真已启动：${builtGraph.summaryText} (构建耗时 ${msg.buildMs} ms)`);
          onConsole(
            msg.engine
              ? `${msg.engine} 物理世界已就绪，${builtGraph.summaryText}，${msg.colliderStats.convex} 个碰撞凸包。`
              : `Rapier3D 物理世界已就绪：${builtGraph.summaryText}，静态 TriMesh=${msg.colliderStats.trimesh}，动态凸包=${msg.colliderStats.convex}，V-HACD=${msg.colliderStats.vhacd}。`,
            'info'
          );
          return;
        }

        if (msg.type === 'frame') {
          msg.cables?.forEach((path, i) => {
            if (!cords[i]) {
              const geo = new THREE.BufferGeometry();
              geo.setAttribute('position', new THREE.Float32BufferAttribute(path, 3));
              cords[i] = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: 0xfb923c }));
              cords[i].frustumCulled = false;
              simGroup.add(cords[i]);
            }
            const pos = cords[i].geometry.getAttribute('position');
            pos.array.set(path);
            pos.needsUpdate = true;
          });
          msg.springs?.forEach((sp, i) => {
            spA.set(sp.aThreeMm[0], sp.aThreeMm[1], sp.aThreeMm[2]);
            spB.set(sp.bThreeMm[0], sp.bThreeMm[1], sp.bThreeMm[2]);
            spDir.subVectors(spB, spA);
            const len = spDir.length();
            const turns = 10;
            const samples = 44;
            if (len > 1e-4) spAxis.copy(spDir).divideScalar(len);
            else spAxis.set(0, 1, 0);
            if (Math.abs(spAxis.y) < 0.9) spRef.set(0, 1, 0);
            else spRef.set(1, 0, 0);
            spU.crossVectors(spAxis, spRef).normalize();
            spV.crossVectors(spAxis, spU).normalize();
            const radius = Math.min(4.5, Math.max(1.5, len * 0.08));
            const hex = sp.forceN > 0.05 ? 0xe11d48 : sp.forceN < -0.05 ? 0x2563eb : 0x6366f1;
            if (!springLines[i]) {
              const pts = new Float32Array((samples + 1) * 3);
              const geo = new THREE.BufferGeometry();
              geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
              springLines[i] = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: hex }));
              springLines[i].frustumCulled = false;
              simGroup.add(springLines[i]);
            }
            const pos = springLines[i].geometry.getAttribute('position');
            const outArr = pos.array as Float32Array;
            for (let s = 0; s <= samples; s++) {
              const t = s / samples;
              spPt.lerpVectors(spA, spB, t);
              if (s > 2 && s < samples - 2) {
                const ang = t * turns * Math.PI * 2;
                spPt.addScaledVector(spU, Math.cos(ang) * radius).addScaledVector(spV, Math.sin(ang) * radius);
              }
              outArr[s * 3] = spPt.x;
              outArr[s * 3 + 1] = spPt.y;
              outArr[s * 3 + 2] = spPt.z;
            }
            pos.needsUpdate = true;
            (springLines[i].material as THREE.LineBasicMaterial).color.setHex(hex);
          });
          for (let i = msg.springs?.length ?? 0; i < springLines.length; i++) {
            springLines[i].visible = false;
          }
          for (let i = 0; i < (msg.springs?.length ?? 0); i++) {
            if (springLines[i]) springLines[i].visible = true;
          }

          let activeArrowCount = 0;
          (msg.activeForces ?? []).forEach((af: SimActiveForceTelemetry) => {
            tmpForceDir.set(af.forceThreeN[0], af.forceThreeN[1], af.forceThreeN[2]);
            const fMag = tmpForceDir.length();
            if (fMag > 1e-4) {
              const len = Math.min(48, Math.max(12, 10 + Math.log10(1 + fMag) * 14));
              tmpForceDir.divideScalar(fMag);
              const headLen = Math.min(10, len * 0.32);
              const headWid = Math.min(6, len * 0.2);
              let arrow = forceArrowPool[activeArrowCount];
              if (!arrow) {
                tmpForceOrigin.set(af.anchorThreeMm[0], af.anchorThreeMm[1], af.anchorThreeMm[2]);
                arrow = new THREE.ArrowHelper(tmpForceDir, tmpForceOrigin, len, 0xea580c, headLen, headWid);
                forceArrowPool.push(arrow);
                forceArrowsGroup.add(arrow);
              } else {
                arrow.position.set(af.anchorThreeMm[0], af.anchorThreeMm[1], af.anchorThreeMm[2]);
                arrow.setDirection(tmpForceDir);
                arrow.setLength(len, headLen, headWid);
                arrow.visible = true;
              }
              activeArrowCount++;
            }
          });
          for (let k = activeArrowCount; k < forceArrowPool.length; k++) {
            forceArrowPool[k].visible = false;
          }
          const order = nodeOrderRef.current;
          const poses = msg.poses;
          const meshes = simMeshesMapRef.current;
          const draggedId = activelyDraggedPartIdRef.current;
          for (let i = 0; i < order.length; i++) {
            const nid = order[i];
            if (
              draggedId &&
              (nid === draggedId || nid === `${draggedId}::stator` || nid === `${draggedId}::rotor`)
            ) {
              continue;
            }
            const m = meshes.get(nid);
            if (!m) continue;
            const b = i * 7;
            m.position.set(poses[b], poses[b + 1], poses[b + 2]);
            m.quaternion.set(poses[b + 3], poses[b + 4], poses[b + 5], poses[b + 6]);
          }
          const followId = activeCase.camera?.followPartId;
          if (followId && cameraRef?.current && controlsRef?.current) {
            const fm = meshes.get(followId) ?? meshes.get(`${followId}::stator`);
            if (fm) {
              if (followPrevPos) {
                const dx = fm.position.x - followPrevPos.x;
                const dz = fm.position.z - followPrevPos.z;
                if (Math.abs(dx) < 200 && Math.abs(dz) < 200) {
                  controlsRef.current.target.x += dx;
                  controlsRef.current.target.z += dz;
                  cameraRef.current.position.x += dx;
                  cameraRef.current.position.z += dz;
                  controlsRef.current.update();
                }
              }
              followPrevPos = fm.position.clone();
            }
          }
          invalidateViewportRef.current?.();

          const now = performance.now();
          if (!msg.playing || now - lastUiTelemetryAtRef.current >= profile.telemetryMs) {
            lastUiTelemetryAtRef.current = now;
            telemetryStore.set({
              simTimeSec: msg.simTimeSec,
              telemetry: msg.actuators,
              readings: msg.readings ?? [],
              springTelemetry: msg.springs ?? [],
              kinematics: msg.kinematics ?? null,
              contacts: msg.contacts ?? [],
              grips: msg.grips,
            });
            const nextStalled = msg.actuators.some((t) => t.stalled)
              ? msg.actuators
                  .filter((t) => t.stalled)
                  .map((t) => t.actuatorId)
                  .join(',')
              : '';
            setStalledKey((prev) => (prev === nextStalled ? prev : nextStalled));
          }
          return;
        }

        if (msg.type === 'error') fail(msg.message);
      };
      worker.onerror = (err) => fail(err.message || '仿真线程异常');
      worker.onmessageerror = () => fail('仿真数据传输失败');

      worker.postMessage({
        type: 'init',
        clusters: builtGraph.clusters,
        joints: builtGraph.joints,
        transmissions: builtGraph.transmissions,
        settings: {
          frameRate: profile.frameRate,
          gravityEnabled: activeCase.gravityEnabled,
          gravity: activeCase.gravity,
          groundEnabled: activeCase.groundEnabled,
          groundFriction: activeCase.groundFriction,
          axialLoad: activeCase.axialLoad,
          timeScale: activeCase.timeScale,
          engine: activeCase.engine,
          concaveMode: activeCase.concaveMode,
          grippers: activeCase.grippers,
          forces: activeCase.forces,
          springs: activeCase.springs,
          partMaterials: activeCase.partMaterials,
          solver: activeCase.solver,
        },
        timeline: activeCase.timeline,
        autoPlay: true,
      } satisfies SimWorkerCommand);
    } catch (err) {
      fail(err instanceof Error ? err.message : String(err));
    }
  }, [
    releaseRun,
    clearBuildTimer,
    changeState,
    rendererRef,
    customParts,
    placements,
    sceneRef,
    proxyRef,
    solidRef,
    invalidateViewportRef,
    getOrPrepareStl,
    clearSimRenderGroup,
    onStatus,
    onConsole,
  ]);

  const pause = useCallback(() => {
    if (!workerRef.current || runStateRef.current !== 'playing') return;
    workerRef.current.postMessage({ type: 'pause' } satisfies SimWorkerCommand);
    changeState('paused');
  }, [changeState]);

  const stepOnce = useCallback(() => {
    if (!workerRef.current) return;
    workerRef.current.postMessage({ type: 'step_once' } satisfies SimWorkerCommand);
    changeState('paused');
  }, [changeState]);

  useEffect(() => {
    if (!workerRef.current || (runState !== 'playing' && runState !== 'paused')) return;
    workerRef.current.postMessage({
      type: 'update_settings',
      settings: {
        gravityEnabled: simCase.gravityEnabled,
        gravity: simCase.gravity,
        groundEnabled: simCase.groundEnabled,
        groundFriction: simCase.groundFriction,
        axialLoad: simCase.axialLoad,
        timeScale: simCase.timeScale,
        forces: simCase.forces,
        springs: simCase.springs,
      },
    } satisfies SimWorkerCommand);
  }, [
    runState,
    simCase.gravityEnabled,
    simCase.gravity,
    simCase.groundEnabled,
    simCase.groundFriction,
    simCase.axialLoad,
    simCase.timeScale,
    simCase.forces,
    simCase.springs,
  ]);

  const updateActuatorLive = useCallback((actuatorId: string, config: SimActuatorConfig) => {
    if (workerRef.current && (runStateRef.current === 'playing' || runStateRef.current === 'paused')) {
      workerRef.current.postMessage({
        type: 'update_actuator',
        actuatorId,
        config,
      } satisfies SimWorkerCommand);
    }
  }, []);

  const updateTimelineLive = useCallback(
    (nextTimeline: SimTimelineDef, seekTimeSec?: number) => {
      updateSimCase((prev) => ({ ...prev, timeline: nextTimeline }));
      if (workerRef.current && (runStateRef.current === 'playing' || runStateRef.current === 'paused')) {
        workerRef.current.postMessage({
          type: 'update_timeline',
          timeline: nextTimeline,
          seekTimeSec,
        } satisfies SimWorkerCommand);
      }
    },
    [updateSimCase]
  );

  const bakeCurrentPoses = useCallback(() => {
    const meshes = simMeshesMapRef.current;
    if (meshes.size === 0) return;
    const clean = (v: number) => Number(v.toFixed(4));
    const baked = placements.map((part) => {
      if (part.hole) return part;
      const mesh = meshes.get(part.id) ?? meshes.get(`${part.id}::stator`);
      if (!mesh) return part;
      const angles = cadRotationAngles(mesh.quaternion);
      return {
        ...part,
        x: clean(mesh.position.x),
        y: clean(mesh.position.z),
        z: clean(mesh.position.y),
        rx: clean(angles.rx),
        ry: clean(angles.ry),
        rz: clean(angles.rz),
      };
    });
    stopAndReset();
    onBakePlacements(baked);
    onStatus('已将仿真时刻姿态烘焙保存为建模基准坐标（可按 Ctrl+Z 撤销）。');
  }, [placements, stopAndReset, onBakePlacements, onStatus]);

  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;
    if (gizmoOverlayRef.current) {
      scene.remove(gizmoOverlayRef.current);
      disposeObject3D(gizmoOverlayRef.current);
      gizmoOverlayRef.current = null;
    }
    const curTelemetry = telemetryStore.getSnapshot().telemetry;
    const anyStalled = Boolean(stalledKey) || curTelemetry.some((t) => t.stalled);
    if (!showSim || (runState !== 'stopped' && !jointDraft && !anyStalled)) {
      invalidateViewportRef.current?.();
      return;
    }
    const overlay = buildSimJointOverlayGroup({
      graph: runState === 'stopped' || anyStalled ? graph : null,
      draft: jointDraft,
      telemetry: curTelemetry,
    });
    scene.add(overlay);
    gizmoOverlayRef.current = overlay;
    invalidateViewportRef.current?.();

    return () => {
      if (gizmoOverlayRef.current && sceneRef.current) {
        sceneRef.current.remove(gizmoOverlayRef.current);
        disposeObject3D(gizmoOverlayRef.current);
        gizmoOverlayRef.current = null;
      }
    };
  }, [showSim, runState, graph, jointDraft, stalledKey, telemetryStore, sceneRef, invalidateViewportRef]);

  const toggleJointTool = useCallback(() => {
    if (runStateRef.current !== 'stopped') stopAndReset();
    setJointDraft((prev) => (prev ? null : createInitialSimJointDraft('hinge')));
  }, [stopAndReset]);

  const addJoint = useCallback(
    (joint: SimJointDef, optionalSnapPose?: { partId: string; pose: CadPose }) => {
      if (optionalSnapPose) {
        const nextPlacements = placements.map((p) =>
          p.id === optionalSnapPose.partId ? { ...p, ...optionalSnapPose.pose } : p
        );
        onBakePlacements(nextPlacements);
      }
      updateSimCase((prev) => ({ ...prev, joints: [...prev.joints, joint] }));
      onStatus(`已添加运动副：${joint.label || joint.kind}`);
    },
    [placements, onBakePlacements, updateSimCase, onStatus]
  );

  const addTransmission = useCallback(
    (tr: SimTransmissionDef, extraGuideJoint?: SimJointDef) => {
      updateSimCase((prev) => ({
        ...prev,
        transmissions: [...prev.transmissions, tr],
        joints: extraGuideJoint ? [...prev.joints, extraGuideJoint] : prev.joints,
      }));
      onStatus(`已添加传动耦合：${tr.label || tr.kind} (比=${tr.ratio})`);
    },
    [updateSimCase, onStatus]
  );

  const removeJoint = useCallback(
    (id: string) => {
      updateSimCase((prev) => ({ ...prev, joints: prev.joints.filter((j) => j.id !== id) }));
    },
    [updateSimCase]
  );

  const removeTransmission = useCallback(
    (id: string) => {
      updateSimCase((prev) => ({
        ...prev,
        transmissions: prev.transmissions.filter((t) => t.id !== id),
      }));
    },
    [updateSimCase]
  );

  const getSelectedSimMesh = useCallback((selectedId: string | null): THREE.Mesh | null => {
    if (!selectedId || simCaseRef.current.engine === 'mujoco') return null;
    const meshes = simMeshesMapRef.current;
    return meshes.get(selectedId) ?? meshes.get(`${selectedId}::stator`) ?? null;
  }, []);

  const getLivePartPose = useCallback((placementId: string): CadPose | null => {
    const meshes = simMeshesMapRef.current;
    const mesh = meshes.get(placementId) ?? meshes.get(`${placementId}::stator`);
    if (!mesh) return null;
    const clean = (v: number) => Number(v.toFixed(4));
    const angles = cadRotationAngles(mesh.quaternion);
    return {
      x: clean(mesh.position.x),
      y: clean(mesh.position.z),
      z: clean(mesh.position.y),
      rx: clean(angles.rx),
      ry: clean(angles.ry),
      rz: clean(angles.rz),
    };
  }, []);

  const manipulatePartPose = useCallback(
    (
      placementId: string,
      patch: Partial<CadPose>,
      options?: { dragging?: boolean; commitTopology?: boolean; alsoUpdatePlacements?: boolean }
    ) => {
      if (simCaseRef.current.engine === 'mujoco') {
        onStatus('传动台架的姿态由运动副约束。请复位后调整装配，或在运行时锁止关节。');
        return;
      }
      const currentPart = placementsLiveRef.current.find((p) => p.id === placementId);
      if (!currentPart) return;
      const liveBase = getLivePartPose(placementId) ?? {
        x: currentPart.x,
        y: currentPart.y,
        z: currentPart.z,
        rx: currentPart.rx ?? 0,
        ry: currentPart.ry ?? 0,
        rz: currentPart.rz ?? 0,
      };
      const merged: CadPose = {
        x: patch.x ?? liveBase.x,
        y: patch.y ?? liveBase.y,
        z: patch.z ?? liveBase.z,
        rx: patch.rx ?? liveBase.rx,
        ry: patch.ry ?? liveBase.ry,
        rz: patch.rz ?? liveBase.rz,
      };

      if (options?.alsoUpdatePlacements) {
        onBakePlacements(
          placementsLiveRef.current.map((p) => (p.id === placementId ? { ...p, ...merged } : p))
        );
      }

      if (runStateRef.current !== 'playing' && runStateRef.current !== 'paused') return;

      const dragging = Boolean(options?.dragging);
      activelyDraggedPartIdRef.current = dragging ? placementId : null;

      const worldPosMm: [number, number, number] = [merged.x, merged.z, merged.y];
      const q = new THREE.Quaternion().setFromEuler(workplaneRotation(merged));
      const worldQuat: [number, number, number, number] = [q.x, q.y, q.z, q.w];

      const meshes = simMeshesMapRef.current;
      const mainMesh = meshes.get(placementId) ?? meshes.get(`${placementId}::stator`);
      if (mainMesh) {
        const oldPos = mainMesh.position.clone();
        const oldQuatInv = mainMesh.quaternion.clone().invert();
        mainMesh.position.set(...worldPosMm);
        mainMesh.quaternion.set(...worldQuat);
        const rotorMesh = meshes.get(`${placementId}::rotor`);
        if (rotorMesh) {
          const deltaQ = q.clone().multiply(oldQuatInv);
          const relOffset = rotorMesh.position.clone().sub(oldPos).applyQuaternion(deltaQ);
          rotorMesh.position.copy(mainMesh.position).add(relOffset);
          rotorMesh.quaternion.premultiply(deltaQ);
        }
        invalidateViewportRef.current?.();
      }

      workerRef.current?.postMessage({
        type: 'set_part_pose',
        placementId,
        worldPosMm,
        worldQuat,
        dragging,
      } satisfies SimWorkerCommand);

      if (!dragging && options?.commitTopology && lastPreparedGeomMapRef.current.size > 0) {
        if (topologyCommitTimerRef.current !== null) {
          window.clearTimeout(topologyCommitTimerRef.current);
        }
        topologyCommitTimerRef.current = window.setTimeout(() => {
          topologyCommitTimerRef.current = null;
          if (runStateRef.current !== 'playing' && runStateRef.current !== 'paused') return;
          const clean = (v: number) => Number(v.toFixed(4));
          const livePlacements = placementsLiveRef.current.map((p) => {
            if (p.id === placementId) return { ...p, ...merged };
            const m = meshes.get(p.id) ?? meshes.get(`${p.id}::stator`);
            if (!m) return p;
            const ang = cadRotationAngles(m.quaternion);
            return {
              ...p,
              x: clean(m.position.x),
              y: clean(m.position.z),
              z: clean(m.position.y),
              rx: clean(ang.rx),
              ry: clean(ang.ry),
              rz: clean(ang.rz),
            };
          });
          if (!cachedSimGraphBuilder) return;
          const nextGraph = cachedSimGraphBuilder.buildSimAssemblyGraph(
            livePlacements,
            lastPreparedGeomMapRef.current,
            simCaseRef.current
          );
          const nextTopoKey = JSON.stringify([
            nextGraph.joints.map((j) => [j.id, j.nodeA, j.nodeB]),
            nextGraph.transmissions.map((t) => [t.id, t.ratio]),
            nextGraph.clusters.map((c) => [c.clusterId, c.grounded, c.members.map((m) => m.nodeId)]),
          ]);
          setGraph(nextGraph);
          if (nextTopoKey !== activeGraphTopologyKeyRef.current && workerRef.current) {
            activeGraphTopologyKeyRef.current = nextTopoKey;
            const activeCase = simCaseRef.current;
            workerRef.current.postMessage({
              type: 'init',
              clusters: nextGraph.clusters,
              joints: nextGraph.joints,
              transmissions: nextGraph.transmissions,
              settings: {
                frameRate: rendererRef.current
                  ? viewportProfile(rendererRef.current.getContext()).frameRate
                  : deviceProfile.frameRate,
                gravityEnabled: activeCase.gravityEnabled,
                gravity: activeCase.gravity,
                groundEnabled: activeCase.groundEnabled,
                groundFriction: activeCase.groundFriction,
                timeScale: activeCase.timeScale,
                engine: activeCase.engine,
                concaveMode: activeCase.concaveMode,
                grippers: activeCase.grippers,
                forces: activeCase.forces,
                springs: activeCase.springs,
                partMaterials: activeCase.partMaterials,
                solver: activeCase.solver,
              },
              timeline: activeCase.timeline,
              autoPlay: runStateRef.current === 'playing',
            } satisfies SimWorkerCommand);
            onStatus(`已根据最新位姿更新啮合与力传递拓扑：${nextGraph.summaryText}`);
          }
        }, 180);
      }
    },
    [getLivePartPose, invalidateViewportRef, onBakePlacements, onStatus, rendererRef]
  );

  return {
    simCase,
    runState,
    telemetryStore,
    graph,
    engine,
    lockJoint,
    errorMessage,
    jointDraft,
    setJointDraft,
    timelineOpen,
    setTimelineOpen,
    startOrResume,
    pause,
    stepOnce,
    stopAndReset,
    bakeCurrentPoses,
    updateSimCase,
    updateActuatorLive,
    updateTimelineLive,
    toggleJointTool,
    addJoint,
    addTransmission,
    removeJoint,
    removeTransmission,
    simRenderGroupRef,
    getSelectedSimMesh,
    getLivePartPose,
    manipulatePartPose,
    isSimActive: runState === 'playing' || runState === 'paused',
  };
}
