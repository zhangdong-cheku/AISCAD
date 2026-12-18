import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import os from 'node:os';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { api, simulate } from './physics_worker.mjs';

// Use the real catalog, OpenSCAD modules and Rapier worker. No hand-drawn
// geometry, mock physics, or browser is needed to run the integration test.
const qa = process.env.AISCAD_QA_DIR
  ? resolve(process.env.AISCAD_QA_DIR, 'sim-motors')
  : mkdtempSync(join(os.tmpdir(), 'aiscad-sim-motors-'));
const openscad = process.env.OPENSCAD || resolve('runtime/OpenSCAD/openscad.com');
mkdirSync(resolve(qa, 'parts/lib'), { recursive: true });
const files = new Map(api.builtinPartFiles().map(p => [p.path, p.source]));
writeFileSync(resolve(qa, 'parts/lib/sim_actuators.scad'), files.get('parts/lib/sim_actuators.scad'));

const search = query => api.filterCadLibrary(api.PRESET_SCAD_PARTS, 'simulation', query, 'default', { pack: 'native' });
const list = search('');
assert.equal(list.length, new Set(list.map(p => p.file)).size);
assert(list.some(p => p.file === 'kit_gearmotor.scad' && api.cadPartCategory(p) === p.category));
assert(list.some(p => p.file === 'kit_gearbox.scad' && api.cadPartCategory(p) === 'robot_drive'));
assert(list.some(p => p.file === 'sim_electric_motor.scad' && api.cadPartCategory(p) === 'actuator'));
assert(search('TT马达').some(p => p.file === 'sim_motor_tt.scad'));
assert(search('42byg').some(p => p.file === 'sim_motor_42byg.scad'));

const placements = [];
const geometries = new Map();
const near = (value, expected, eps = 0.001) =>
  assert(Math.abs(value - expected) <= eps, `expected ${expected} ± ${eps}, got ${value}`);

function compile(part, role) {
  const base = resolve(qa, part.id + '-' + role);
  const mode = role === 'all' ? '' : `$sim_part="${role}";\n`;
  writeFileSync(base + '.scad', `use <parts/${part.file}>\n${mode}${part.call}\n`);
  const result = spawnSync(openscad,
    ['--backend=Manifold', '--export-format', 'binstl', '-o', base + '.stl', base + '.scad'],
    { windowsHide: true, encoding: 'utf8' });
  if (result.error) throw result.error;
  assert.equal(result.status, 0, result.stderr);
  assert.doesNotMatch(result.stderr, /WARNING:|ERROR:/);
  const data = readFileSync(base + '.stl');
  const mesh = new api.STLLoader().parse(data.buffer.slice(data.byteOffset, data.byteOffset + data.length));
  const geom = api.prepareGeometryForSim(mesh.rotateX(-Math.PI / 2).scale(1, 1, -1));
  assert(geom.volumeMm3 > 0 && geom.indices.length > 0, base);
  return geom;
}

for (const [id, radius, length] of [
  ['sim_motor_995', 4, 25],
  ['sim_motor_775', 2.5, 17],
  ['sim_motor_tt', 2.7, 12],
  ['sim_motor_42byg', 2.5, 24],
  ['sim_motor_57byg', 3.175, 21],
  ['sim_servo_mg995', 4.2, 6.2],
]) {
  const entry = list.find(p => p.file === id + '.scad');
  assert.equal(api.cadPartCategory(entry), 'simulation');
  assert.equal(files.get('parts/' + entry.file), entry.source);
  writeFileSync(resolve(qa, 'parts', entry.file), entry.source);
  const module = api.parseModule(entry.source);
  assert.equal(module.name, id);
  const call = api.buildCall(module.name, module.params);
  const p = { ...entry, call, id, x: placements.length * 200, y: 0, z: entry.defaultZ, rx: 0, ry: 0, rz: 0 };
  assert(api.isDualRoleActuatorPlacement(p));
  assert(!api.isDualRoleActuatorPlacement({ ...p, hole: true }));
  const a = api.extractActuatorAnchors(p);
  const axis = a.shaftSegments[0];
  near(axis.radiusMm, radius);
  near(axis.lengthMm, length);
  near(axis.end.distanceTo(axis.start), length);
  const stator = compile(p, 'stator');
  const rotor = compile(p, 'rotor');
  const all = compile(p, 'all');
  near(stator.localBoxMm.min.y, -entry.defaultZ);
  assert(all.volumeMm3 > stator.volumeMm3);
  assert(rotor.volumeMm3 < stator.volumeMm3);
  assert.equal(api.extractActuatorAnchors({ ...p, call: id + '();' }).presetLabel, a.presetLabel);
  if (a.actuatorKind === 'motor') {
    near(rotor.localBoxMm.max.z, axis.end.z);
    assert.equal(a.shaftSegments.length, id === 'sim_motor_tt' ? 2 : 1);
    if (id === 'sim_motor_tt') {
      near(rotor.localBoxMm.min.z, a.shaftSegments[1].end.z);
      const single = api.extractActuatorAnchors({ ...p, call: id + '(double_shaft=0);' });
      assert.equal(single.shaftSegments.length, 1);
    } else {
      near(stator.localBoxMm.max.x, a.statorHalfSizeMm.x);
      near(-stator.localBoxMm.min.z, axis.start.z);
    }
    const rotated = api.extractActuatorAnchors({ ...p, call: id + '(shaft_len=31);', rx: 90 });
    near(rotated.axisWorld.y, 1);
    near(rotated.shaftSegments[0].lengthMm, 31);
    assert.equal(a.defaultConfig.controlMode, id.endsWith('byg') ? 'step_angle' : 'constant');
    if (id.endsWith('byg')) near(a.defaultConfig.stepDeg, 1.8);
    const preset = id.slice('sim_motor_'.length).toUpperCase();
    const generic = api.extractActuatorAnchors({ ...p, file: 'sim_electric_motor.scad',
      call: `sim_electric_motor(motor_preset="${preset}", shaft_len=${length});` });
    assert.equal(generic.presetLabel, a.presetLabel);
    near(generic.shaftSegments[0].end.distanceTo(axis.end), 0);
  } else {
    assert.equal(a.hornPins.length, 3);
    near(rotor.localBoxMm.max.y + p.z, a.hornTopCenter.y);
    near(a.defaultConfig.stallTorqueKgCm, 10);
    const turn = api.extractActuatorAnchors({ ...p, call: id + '(initial_deg=90);' });
    near(turn.hornPins[0].position.x, turn.pivotWorld.x);
    assert(turn.hornPins[0].position.z > turn.pivotWorld.z);
    for (const [style, count] of [['disc', 12], ['cross', 10], ['u_bracket', 3]]) {
      const changed = { ...p, id: style, call: id + '(horn_style="' + style + '", initial_deg=90);' };
      const anchors = api.extractActuatorAnchors(changed);
      assert.equal(anchors.hornPins.length, count);
      const top = compile(changed, 'rotor').localBoxMm.max.y;
      near(top + p.z, anchors.hornTopCenter.y);
      if (style === 'u_bracket') {
        near(anchors.hornPins[0].position.x, anchors.pivotWorld.x);
        near(anchors.hornPins[1].holeRadiusMm, 1.6);
      }
    }
  }
  geometries.set(id + '::stator', stator);
  geometries.set(id + '::rotor', rotor);
  placements.push(p);
}

// Mount the standard simulation wheel on the TT D-shaft and check the
// automatic weld using the real bore mesh, with clearance over the floor.
const tt = placements.find(p => p.id === 'sim_motor_tt');
tt.z = 34;
const wheel = list.find(p => p.file === 'sim_robot_wheel.scad');
writeFileSync(resolve(qa, 'parts', wheel.file), wheel.source);
const placedWheel = { ...wheel, id: 'wheel', call: 'sim_robot_wheel();', x: tt.x + 11.5, y: 25.6, z: tt.z };
geometries.set('wheel', compile(placedWheel, 'all'));
placements.push(placedWheel);
const settings = api.createDefaultSimCase();
const sim = await simulate(placements, geometries, settings);
const { graph, send } = sim;
assert(graph.autoWelds.some(w => w.fromNodeId === tt.id + '::rotor' && w.toNodeId === 'wheel'));
assert.equal(graph.actuators.length, 6);
assert.equal(graph.clusters.length, 12);
assert.equal(graph.clusters.filter(c => c.grounded).length, 6);
assert.equal(graph.joints.filter(j => j.kind === 'actuator_revolute').length, 6);
const servo = graph.actuators.find(a => a.config.kind === 'servo');
send({ type: 'update_actuator', actuatorId: servo.placementId, config: { ...servo.config, targetDeg: 130 } });
const frame = sim.step(60);
near(frame.simTimeSec, 1);
assert.equal(frame.actuators.length, 6);
const wheelPose = sim.pose('wheel');
near(wheelPose[0], placedWheel.x, 0.1);
near(wheelPose[1], placedWheel.z, 0.1);
near(wheelPose[5], sim.pose(tt.id + '::rotor')[5]);
assert(Math.abs(wheelPose[5]) > 0.2);
for (const a of frame.actuators) {
  console.log(a.actuatorId, a.currentAngleDeg + '°', a.currentRpm + ' rpm');
  assert(!a.stalled);
  if (a.kind === 'servo') near(a.currentAngleDeg, 130, 2);
  else if (a.actuatorId.endsWith('byg')) near(a.currentAngleDeg, 16.2, 2);
  else near(a.currentRpm, a.targetRpm, 2);
}
sim.dispose();
console.log('6 simulation inserts, 22 OpenSCAD builds, TT wheel coupling, 6 driven Rapier joints OK');
