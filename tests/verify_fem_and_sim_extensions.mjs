// Comprehensive verification for:
// 1. Mechanical Finite Element Strength Simulation (forces, pressure, torque, 3D point load,
//    roller/symmetry supports, gravity/centrifugal/thermal body loads, principal/shear/von Mises stress, safety factor)
// 2. Mechanical Motion Simulation Enhancements (external forces & torques, waveforms, 3D springs, per-part materials, custom gravity)
// 3. Extensible SCADZ v1 Multi-Physics Archive Schema (materials, simulations suite, extensions, sim/* archive files, graceful fallback)

import { build } from '../studio/node_modules/esbuild/lib/main.js';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { api as workerApi, simulate } from './physics_worker.mjs';

const pack = await build({
  stdin: {
    contents: `
      export * from './femCase';
      export * from './femSolver';
      export * from './femViewportOverlay';
      export * from './simCase';
      export * from './simActuatorParts';
      export * from './simulationSuite';
      export * from './model';
      export * from './scadzProject';
      export * as THREE from 'three';
    `,
    resolveDir: 'studio/src/cad',
  },
  bundle: true,
  platform: 'node',
  format: 'cjs',
  write: false,
});

const mod = {};
new Function('module', 'require', pack.outputFiles[0].text)(mod, createRequire(import.meta.url));
const {
  solveFem,
  readFemCase,
  buildFemViewportOverlayGroup,
  readSimCase,
  extractActuatorAnchors,
  evaluateExternalForceFactor,
  ENGINEERING_MATERIALS,
  buildScadzArchive,
  parseScadzArchive,
  convertDesignToStandaloneScad,
  THREE,
} = mod.exports;

function boxPositions(wx, wy, wz, cx = 0, cy = 0, cz = 0) {
  const g = new THREE.BoxGeometry(wx, wy, wz);
  g.translate(cx, cy, cz);
  const nonIdx = g.toNonIndexed();
  g.dispose();
  const arr = Float32Array.from(nonIdx.getAttribute('position').array);
  nonIdx.dispose();
  return arr;
}

// ---------------------------------------------------------------------------
// 1. Exact Analytical Patch Test: Uniaxial Compression with 3 Roller Planes
// ---------------------------------------------------------------------------
{
  const pos = boxPositions(20, 10, 10, 10, 5, 5); // [0..20] x [0..10] x [0..10]
  const res = solveFem({
    positions: pos,
    fixedFace: 'x-',
    supports: [
      { kind: 'face', face: 'x-', dof: 'roller' },
      { kind: 'face', face: 'y-', dof: 'roller' },
      { kind: 'face', face: 'z-', dof: 'roller' },
    ],
    loads: [{ kind: 'pressure', face: 'x+', force: [0, 0, 0], pressure: 10 }], // 10 MPa inward -> -1000 N in X
    youngModulus: 200000,
    poissonRatio: 0.3,
    yieldStrength: 235,
    density: 7.85,
    resolution: 8,
  });

  // Reaction along +X must equal +1000 N, Y and Z reactions must be 0
  assert.ok(Math.abs(res.reaction[0] - 1000) < 1e-3, `Expected Rx=1000, got ${res.reaction[0]}`);
  assert.ok(Math.abs(res.reaction[1]) < 1e-4 && Math.abs(res.reaction[2]) < 1e-4, 'Zero lateral reactions on rollers');

  // Exact uniform stress tensor: sigma_xx = -10 MPa -> von Mises = 10 MPa, sigma_1 = 0, sigma_3 = -10, tau_max = 5
  assert.ok(Math.abs(res.maxStress - 10) < 1e-3, `Expected von Mises 10 MPa, got ${res.maxStress}`);
  assert.ok(Math.abs(res.minPrincipalStress + 10) < 1e-3, `Expected sigma_3 = -10 MPa, got ${res.minPrincipalStress}`);
  assert.ok(Math.abs(res.maxPrincipalStress) < 1e-3, `Expected sigma_1 = 0 MPa, got ${res.maxPrincipalStress}`);
  assert.ok(Math.abs(res.maxShearStress - 5) < 1e-3, `Expected tau_max = 5 MPa, got ${res.maxShearStress}`);
  assert.ok(Math.abs(res.minSafetyFactor - 23.5) < 1e-2, `Expected SF = 23.5, got ${res.minSafetyFactor}`);
  assert.equal(res.yieldedElementCount, 0);
  assert.ok(Math.abs(res.massGrams - 15.7) < 1e-2, `Expected mass 15.7 g, got ${res.massGrams}`);

  // Check axial contraction (-0.001 mm at x=20) and Poisson lateral expansion (+0.00015 mm at y=10, z=10)
  let minUx = 0,
    maxUy = 0,
    maxUz = 0;
  for (let i = 0; i < res.nodeCount; i++) {
    minUx = Math.min(minUx, res.nodeDisplacements[3 * i]);
    maxUy = Math.max(maxUy, res.nodeDisplacements[3 * i + 1]);
    maxUz = Math.max(maxUz, res.nodeDisplacements[3 * i + 2]);
  }
  assert.ok(Math.abs(minUx + 0.001) < 1e-6, `Expected ux = -0.001 mm, got ${minUx}`);
  assert.ok(Math.abs(maxUy - 0.00015) < 1e-6, `Expected Poisson uy = +0.00015 mm, got ${maxUy}`);
  assert.ok(Math.abs(maxUz - 0.00015) < 1e-6, `Expected Poisson uz = +0.00015 mm, got ${maxUz}`);
}

// ---------------------------------------------------------------------------
// 2. Pure Torsion Torque Equilibrium, 3D Point Load, Thermal & Gravity Loads
// ---------------------------------------------------------------------------
{
  const shaft = boxPositions(40, 12, 12);
  const torsion = solveFem({
    positions: shaft,
    fixedFace: 'x-',
    loads: [{ kind: 'torque', face: 'x+', force: [0, 0, 0], torqueNm: [1.2, 0, 0] }],
    youngModulus: 69000,
    poissonRatio: 0.33,
    yieldStrength: 276,
    resolution: 12,
  });
  // Net force must be zero, net reaction moment around X must equal -1200 N·mm (-1.2 N·m)
  assert.ok(Math.hypot(...torsion.reaction) < 1e-3, `Torsion net force must be ~0, got ${torsion.reaction}`);
  assert.ok(
    Math.abs(torsion.reactionMoment[0] + 1200) < 1e-1,
    `Expected Mx = -1200 N·mm, got ${torsion.reactionMoment[0]}`
  );
  assert.ok(torsion.maxShearStress > 1, 'Torsion produces shear stress');

  // 3D Point Load on cantilever top surface + 3D Viewport Overlay builder check
  const pointRes = solveFem({
    positions: shaft,
    fixedFace: 'x-',
    loads: [{ kind: 'point', face: 'z+', point: [18, 0, 6], radius: 5, force: [0, 0, -240] }],
    youngModulus: 69000,
    poissonRatio: 0.33,
    yieldStrength: 15, // Peak bending stress ~31 MPa > 15 MPa -> detects yield!
    resolution: 12,
  });
  assert.ok(Math.abs(pointRes.reaction[2] - 240) < 1e-3, `Point load Rz=240, got ${pointRes.reaction[2]}`);
  assert.ok(pointRes.minSafetyFactor < 1.0 && pointRes.yieldedElementCount > 0, 'Detects yielded elements when SF < 1');

  const overlay = buildFemViewportOverlayGroup({
    result: pointRes,
    metric: 'safety',
    deformationScale: 10,
    showWireframe: true,
    supports: [{ kind: 'face', face: 'x-', dof: 'fixed' }],
    loads: [{ kind: 'point', face: 'z+', point: [18, 0, 6], force: [0, 0, -90] }],
  });
  assert.ok(overlay.children.length >= 3, '3D FEM viewport overlay builds mesh, wireframe, support & arrow');

  // Constrained Uniaxial Thermal Expansion Stress: sigma_xx = -E * alpha * dT = -200000 * 1.2e-5 * 50 = -120 MPa
  const bar = boxPositions(20, 10, 10, 10, 5, 5);
  const thermal = solveFem({
    positions: bar,
    fixedFace: 'x-',
    supports: [
      { kind: 'face', face: 'x-', dof: 'roller' },
      { kind: 'face', face: 'x+', dof: 'roller' },
      { kind: 'face', face: 'y-', dof: 'roller' },
      { kind: 'face', face: 'z-', dof: 'roller' },
    ],
    loads: [],
    bodyLoad: { deltaTempC: 50 },
    youngModulus: 200000,
    poissonRatio: 0.3,
    thermalExpansion: 1.2e-5,
    resolution: 8,
  });
  assert.ok(
    Math.abs(thermal.maxStress - 120) < 1e-2,
    `Expected constrained thermal stress 120 MPa, got ${thermal.maxStress}`
  );

  // Self-weight Gravity Body Load: 60x10x10 mm = 6000 mm³, rho=7.85 g/cm³ -> m=0.0471 kg -> 10G = -4.62051 N
  const gravBeam = boxPositions(60, 10, 10);
  const gravRes = solveFem({
    positions: gravBeam,
    fixedFace: 'x-',
    loads: [],
    bodyLoad: { gravity: [0, 0, -98.1] },
    youngModulus: 200000,
    poissonRatio: 0.3,
    density: 7.85,
    resolution: 12,
  });
  assert.ok(
    Math.abs(gravRes.reaction[2] - 4.62051) < 1e-2,
    `Expected gravity reaction 4.6205 N, got ${gravRes.reaction[2]}`
  );
}

// ---------------------------------------------------------------------------
// 3. Mechanical Physics Simulation: External Forces, Torques, Springs & Materials
// ---------------------------------------------------------------------------
{
  assert.equal(evaluateExternalForceFactor({ id: 'f', partId: 'p', enabled: true, force: [1, 0, 0], waveform: 'ramp', startSec: 1, durationSec: 2 }, 2), 0.5);
  assert.equal(evaluateExternalForceFactor({ id: 'f', partId: 'p', enabled: true, force: [1, 0, 0], waveform: 'pulse', startSec: 1, durationSec: 0.5 }, 1.8), 0);

  const makePart = (id, x, y, z) => ({
    id,
    file: 'solid_box.scad',
    label: id,
    source: 'module solid_box(w=20,d=20,h=20){cube([w,d,h],center=true);}',
    call: 'solid_box(w=20,d=20,h=20);',
    x,
    y,
    z,
    rx: 0,
    ry: 0,
    rz: 0,
    hole: false,
  });
  const boxGeom = workerApi.prepareGeometryForSim(new workerApi.THREE.BoxGeometry(20, 20, 20));

  // 3a. Compare PLA (1.25 g/cm³) vs Steel (7.85 g/cm³) under identical +4 N external force in zero-G
  const pPla = makePart('b_pla', 0, -40, 20);
  const pSteel = makePart('b_steel', 0, 40, 20);
  const simForceMat = await simulate(
    [pPla, pSteel],
    new Map([
      ['b_pla', boxGeom],
      ['b_steel', boxGeom],
    ]),
    {
      ...workerApi.createDefaultSimCase(),
      autoConnect: false,
      gravityEnabled: false,
      groundEnabled: false,
      ungroundedIds: ['b_pla', 'b_steel'],
      partMaterials: {
        b_pla: { preset: 'polymer', densityGcm3: 1.25, friction: 0.4, restitution: 0.1 },
        b_steel: { preset: 'steel', densityGcm3: 7.85, friction: 0.5, restitution: 0.1 },
      },
      forces: [
        { id: 'f_pla', partId: 'b_pla', enabled: true, force: [4, 0, 0], waveform: 'constant' },
        { id: 'f_steel', partId: 'b_steel', enabled: true, force: [4, 0, 0], waveform: 'constant' },
      ],
    }
  );
  const fFrame = simForceMat.step(30); // 0.5 sec
  simForceMat.dispose();
  const idxPla = simForceMat.ready.nodeOrder.indexOf('b_pla');
  const idxSteel = simForceMat.ready.nodeOrder.indexOf('b_steel');
  const dxPla = fFrame.poses[idxPla * 7];
  const dxSteel = fFrame.poses[idxSteel * 7];
  assert.ok(dxPla > 15 && dxSteel > 2, `Both blocks accelerate in +X: pla=${dxPla}, steel=${dxSteel}`);
  const accelRatio = dxPla / dxSteel;
  assert.ok(
    accelRatio > 5.2 && accelRatio < 7.2,
    `PLA should accelerate ~6.28x faster than Steel, got ratio=${accelRatio}`
  );
  assert.equal(fFrame.activeForces?.length, 2, 'Reports live activeForces telemetry');
  assert.ok((fFrame.kinematics?.kineticEnergyJ ?? 0) > 0, 'Reports live kinetic energy');

  // 3b. 3D Linear Spring restoring stretched block toward fixed anchor
  const anchor = makePart('anchor', 0, 0, 20);
  const bob = makePart('bob', 60, 0, 20); // initial distance 60 mm, restLength = 25 mm -> pulled toward -X!
  const simSpring = await simulate(
    [anchor, bob],
    new Map([
      ['anchor', boxGeom],
      ['bob', boxGeom],
    ]),
    {
      ...workerApi.createDefaultSimCase(),
      autoConnect: false,
      gravityEnabled: false,
      groundEnabled: false,
      groundedIds: ['anchor'],
      ungroundedIds: ['bob'],
      springs: [
        {
          id: 'sp1',
          enabled: true,
          partA: 'anchor',
          partB: 'bob',
          stiffnessNmm: 0.4,
          dampingNsM: 1.5,
          restLengthMm: 35,
          mode: 'both',
        },
      ],
    }
  );
  const spFrame1 = simSpring.step(1);
  assert.ok(Math.abs(spFrame1.springs?.[0]?.forceN ?? 0) > 0.1, 'Reports live spring force telemetry during transient');
  const spFrame = simSpring.step(35);
  simSpring.dispose();
  const idxBob = simSpring.ready.nodeOrder.indexOf('bob');
  assert.ok(
    Math.abs(spFrame.poses[idxBob * 7] - 35) < 0.5,
    `Damped spring settles bob from x=60 to restLength=35 mm, got ${spFrame.poses[idxBob * 7]}`
  );

  // 3c. MuJoCo backend external force & spring verification
  const mjSim = await simulate(
    [anchor, bob],
    new Map([
      ['anchor', boxGeom],
      ['bob', boxGeom],
    ]),
    {
      ...workerApi.createDefaultSimCase(),
      engine: 'mujoco',
      autoConnect: false,
      gravityEnabled: false,
      groundEnabled: false,
      groundedIds: ['anchor'],
      ungroundedIds: ['bob'],
      forces: [{ id: 'f_mj', partId: 'bob', enabled: true, force: [0, 6, 0], waveform: 'constant' }],
      springs: [
        {
          id: 'sp_mj',
          enabled: true,
          partA: 'anchor',
          partB: 'bob',
          stiffnessNmm: 0.3,
          restLengthMm: 30,
          mode: 'both',
        },
      ],
    }
  );
  const mjFrame = mjSim.step(20);
  mjSim.dispose();
  const mjIdxBob = mjSim.ready.nodeOrder.indexOf('bob');
  // Note: CAD +Y maps to Three.js +Z (index + 2), while spring pulls X (index + 0) from 60 toward 30
  assert.ok(mjFrame.poses[mjIdxBob * 7] < 55, `MuJoCo spring pulls X from 60, got ${mjFrame.poses[mjIdxBob * 7]}`);
  assert.ok(mjFrame.poses[mjIdxBob * 7 + 2] > 10, `MuJoCo external +Fy force accelerates CAD +Y (Three +Z), got ${mjFrame.poses[mjIdxBob * 7 + 2]}`);
}

// ---------------------------------------------------------------------------
// 4. Extensible SCADZ v1 Multi-Physics Archive Round-Trip & Graceful Fallback
// ---------------------------------------------------------------------------
{
  const src = '// @scadz-component\n\nmodule arm_block(w=40,d=12,h=10){cube([w,d,h],center=true);}\n';
  const richDesign = {
    title: '多物理场扩展仿真验证',
    shapes: [],
    script: null,
    placements: [
      {
        id: 'arm_1',
        file: 'arm_block.scad',
        label: '悬臂梁',
        source: src,
        call: 'arm_block(w=40,d=12,h=10);',
        x: 0,
        y: 0,
        z: 5,
        rx: 0,
        ry: 0,
        rz: 0,
        color: '#3b82f6',
        hole: false,
        materialId: 'custom_ti',
        extensions: { surfaceFinishRaUm: 1.6 },
      },
    ],
    parts: [{ file: 'arm_block.scad', source: src }],
    materials: {
      custom_ti: {
        ...ENGINEERING_MATERIALS.titanium_tc4,
        id: 'custom_ti',
        extensions: { heatTreatment: 'STA' },
      },
    },
    simCase: readSimCase({
      gravityEnabled: true,
      gravity: [0, 0, -3.71],
      groundEnabled: true,
      groundedIds: [],
      ungroundedIds: ['arm_1'],
      forces: [
        {
          id: 'f1',
          partId: 'arm_1',
          enabled: true,
          space: 'local',
          force: [0, 0, -25],
          torque: [0, 0, 0.4],
          localPointMm: [15, 0, 5],
          waveform: 'sine',
          freqHz: 2.5,
        },
      ],
      springs: [
        {
          id: 's1',
          enabled: true,
          partA: '__ground__',
          partB: 'arm_1',
          stiffnessNmm: 1.2,
          dampingNsM: 0.3,
          restLengthMm: 20,
          mode: 'tension_only',
        },
      ],
      partMaterials: {
        arm_1: { preset: 'titanium_tc4', densityGcm3: 4.43, friction: 0.42, restitution: 0.2 },
      },
      probes: [{ id: 'p1', kind: 'body_kinematics', partId: 'arm_1' }],
      solver: { substepHz: 240, solverIterations: 24, integrator: 'auto' },
      extensions: { customContactModel: 'hertz-mindlin' },
    }),
    femCase: readFemCase({
      targetPartId: 'arm_1',
      fixedFace: 'x-',
      supports: [
        { kind: 'face', face: 'x-', dof: 'fixed', region: [0, 1, 0, 0.5] },
        { kind: 'point', point: [-20, 0, 8], radius: 3, dof: 'roller', face: 'x-' },
      ],
      loads: [
        { id: 'l1', kind: 'force', face: 'x+', force: [0, 0, -150], projectToExposed: true },
        { id: 'l2', kind: 'torque', face: 'x+', force: [0, 0, 0], torqueNm: [0.5, 0, 0] },
      ],
      bodyLoad: { gravity: [0, 0, -9.81], deltaTempC: 30 },
      materialPreset: 'titanium_tc4',
      youngModulus: 110000,
      poissonRatio: 0.34,
      yieldStrength: 880,
      density: 4.43,
      thermalExpansion: 0.86e-5,
      safetyFactorTarget: 2.0,
      resolution: 24,
      extensions: { elementFormulation: 'H8-gauss8' },
    }),
    simulations: {
      schemaVersion: 1,
      units: { length: 'mm', force: 'N', stress: 'MPa', temperature: 'C' },
      activeStudyId: 'st_thermal',
      studies: [
        {
          id: 'st_thermal',
          name: '稳态热散热分析',
          domain: 'thermal_steady',
          engine: 'ext_thermal_v1',
          enabled: true,
          targetIds: ['arm_1'],
          coordinateSystem: 'cad_z_up',
          boundaryConditions: [{ kind: 'convection', face: 'z+', h: 15, ambientC: 22 }],
          loads: [{ kind: 'heat_flux', watts: 12 }],
          parameters: { emissivity: 0.85 },
          artifactPaths: ['sim/thermal_profile.json'],
          extensions: { radiation: true },
        },
        {
          id: 'st_vendor',
          name: '自定义声振分析',
          domain: 'vendor:zdtools/vibro_acoustic',
          parameters: { maxFreqHz: 4000 },
        },
      ],
      couplings: [
        {
          id: 'c1',
          fromStudyId: 'st_thermal',
          toStudyId: 'st_vendor',
          kind: 'thermal_stress',
          enabled: true,
        },
      ],
      extensions: { workflowTag: 'multi-physics-qa' },
    },
    extensions: { projectOwner: 'OpenSCAD2027-QA' },
  };

  const simPayload = new TextEncoder().encode(JSON.stringify({ nodes: [22.0, 48.5, 63.2] }));
  const mainSource = convertDesignToStandaloneScad(richDesign, { includeRoundtripMarkers: true });
  const archiveBytes = buildScadzArchive(richDesign, {
    mainSource,
    extensions: { exporterBuild: '2026.12' },
    simFiles: [{ path: 'sim/thermal_profile.json', data: simPayload }],
  });

  const parsed = await parseScadzArchive(archiveBytes, richDesign.title);
  assert.equal(parsed.sourceKind, 'scadz');
  assert.ok(parsed.meta.capabilities?.includes('fem.strength'));
  assert.ok(parsed.meta.capabilities?.includes('sim.suite'));
  assert.equal(parsed.meta.extensions?.exporterBuild, '2026.12');
  assert.equal(parsed.simFiles?.length, 1);
  assert.equal(parsed.simFiles[0].path, 'sim/thermal_profile.json');
  assert.equal(new TextDecoder().decode(parsed.simFiles[0].data), '{"nodes":[22,48.5,63.2]}');

  const d = parsed.design;
  assert.equal(d.placements[0].materialId, 'custom_ti');
  assert.equal(d.placements[0].extensions?.surfaceFinishRaUm, 1.6);
  assert.equal(d.materials?.custom_ti.yieldStrengthMpa, 880);
  assert.equal(d.simCase?.forces?.[0].waveform, 'sine');
  assert.deepEqual(d.simCase?.gravity, [0, 0, -3.71]);
  assert.equal(d.simCase?.springs?.[0].mode, 'tension_only');
  assert.equal(d.femCase?.resolution, 24);
  assert.equal(d.femCase?.yieldStrength, 880);
  assert.equal(d.femCase?.supports?.length, 2);
  assert.equal(d.femCase?.loads.length, 2);
  assert.equal(d.simulations?.studies.length, 2);
  assert.equal(d.simulations?.studies[1].domain, 'vendor:zdtools/vibro_acoustic');
  assert.equal(d.simulations?.couplings?.length, 1);
  assert.equal(d.extensions?.projectOwner, 'OpenSCAD2027-QA');
}

// ---------------------------------------------------------------------------
// 5. v0.3.0 Industrial Coaxial Actuators (CYC70/CYC52/STS3215), 3D Pinch Grippers & Camera Follow
// ---------------------------------------------------------------------------
{
  const cyc70Anchors = extractActuatorAnchors({
    id: 'j1_cyc',
    file: 'sim_joint_cyc70.scad',
    label: 'J1 CYC70',
    call: 'sim_joint_cyc70();',
    source: '',
    x: 10,
    y: -20,
    z: 30,
    rx: 0,
    ry: 0,
    rz: 0,
    color: '#1e293b',
  });
  assert.ok(cyc70Anchors, 'Extracts CYC70 industrial joint anchors');
  // Zero-offset coaxial check: X_three = 10, Z_three = -20 (exact 0.0mm lateral offset!)
  assert.ok(Math.abs(cyc70Anchors.pivotWorld.x - 10) < 1e-6 && Math.abs(cyc70Anchors.pivotWorld.z + 20) < 1e-6);
  assert.equal(cyc70Anchors.defaultConfig.kind, 'servo');
  assert.equal(cyc70Anchors.defaultConfig.stallTorqueKgCm, 65);

  const stsAnchors = extractActuatorAnchors({
    id: 'id2_sts',
    file: 'sim_servo_sts3215.scad',
    label: 'STS3215',
    call: 'sim_servo_sts3215();',
    source: '',
    x: 0,
    y: 0,
    z: 0,
    rx: 0,
    ry: 0,
    rz: 0,
    color: '#0f172a',
  });
  assert.ok(stsAnchors && Math.abs(stsAnchors.pivotWorld.x - 10.3) < 1e-5);
  assert.equal(stsAnchors.defaultConfig.stallTorqueKgCm, 30);

  const sc3 = readSimCase({
    grippers: [
      {
        toolId: 'gripper_frame',
        mode: 'pinch',
        jawIds: ['jaw_l', 'jaw_r'],
        gapMm: 64,
        toleranceMm: 48,
        targets: [{ partId: 'rod_target', goalId: 'goal_tray' }],
      },
    ],
    camera: { followPartId: 'agv_chassis', azimuthDeg: 38, elevationDeg: 28, distanceScale: 1.05 },
  });
  assert.equal(sc3.grippers[0].mode, 'pinch');
  assert.deepEqual(sc3.grippers[0].jawIds, ['jaw_l', 'jaw_r']);
  assert.equal(sc3.grippers[0].gapMm, 64);
  assert.equal(sc3.camera.followPartId, 'agv_chassis');
}

console.log('PASS: FEM strength patch tests, v0.3.0 industrial coaxial actuators & 3D pinch grippers, and extensible SCADZ multi-physics round-trip');
