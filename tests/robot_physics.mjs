// node tests/robot_physics.mjs [--trace]
// Export each CAD part through OpenSCAD, then exercise the same body graph and
// Rapier worker used by the modelling UI. No robot-specific motion code is loaded.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { api, simulate } from './physics_worker.mjs';

const openscad = process.env.OPENSCAD || (process.platform === 'win32'
  ? fileURLToPath(new URL('../runtime/OpenSCAD/openscad.com', import.meta.url)) : 'openscad');
const tmp = mkdtempSync(join(tmpdir(), 'cad-robot-'));
const meshCache = new Map();
function exportMesh(part, role) {
  const source = '$sim_part="' + role + '";\n' + part.source + '\n' + part.call;
  if (meshCache.has(source)) return meshCache.get(source);
  const input = join(tmp,'part.scad'), output = join(tmp,'part.stl');
  writeFileSync(input, source);
  execFileSync(openscad, ['--backend', 'Manifold', '--export-format', 'binstl', '-o', output, input], {windowsHide:true, stdio:'pipe'});
  const mesh = new api.STLLoader().parse(new Uint8Array(readFileSync(output)).buffer);
  // Match the UI's workplane orientation and reflected triangle winding.
  mesh.rotateX(-Math.PI/2).scale(1,1,-1);
  const vertices = mesh.getAttribute('position').array;
  for (let i=0; i<vertices.length; i+=9) {
    for (let j=i+3; j<i+6; j++) [vertices[j],vertices[j+3]] = [vertices[j+3],vertices[j]];
  }
  const geometry = api.prepareGeometryForSim(mesh);
  mesh.dispose();
  assert.ok(geometry.indices.length > 0, 'Invalid mesh ' + part.file);
  meshCache.set(source, geometry);
  return geometry;
}
function prepare(placements) {
  const geometry = new Map();
  for (const part of placements) {
    if (api.isDualRoleActuatorPlacement(part)) {
      for (const role of ['stator','rotor']) geometry.set(part.id+'::'+role, exportMesh(part, role));
    } else geometry.set(part.id, exportMesh(part, 'all'));
  }
  return geometry;
}

const round = xyz => xyz.slice(0,3).map(v => +v.toFixed(2));
function near(actual, expected, tolerance, detail) {
  assert.ok(Math.abs(actual-expected) < tolerance, detail + ' expected ' + expected + ', got ' + actual);
}
async function lessonRun(lesson, magnet = true) {
  const { placements, simCase } = api.robotDesign(lesson);
  assert.equal(simCase.robotProgram, undefined);
  const {toolId, targets} = simCase.grippers[0];
  assert.equal(targets.length, lesson);
  if (!magnet) simCase.timeline.tracks = simCase.timeline.tracks.filter(t => t.actuatorId !== toolId);
  const w = await simulate(placements, prepare(placements), simCase);
  assert.equal(w.graph.actuators.length, 3);
  assert.equal(w.graph.transmissions.length, 3);
  const lifted = new Set(), crossed = new Set(), released = new Set();
  let last, grip;
  const n = Math.round(simCase.timeline.durationSec*60);
  for (let t=1; t<=n; t++) {
    const f = w.step();
    grip = f.grips[0];
    if (process.argv.includes('--trace') && (t%15===0 || grip.heldId!==last)) {
      console.log(f.simTimeSec.toFixed(2), round(grip.tipMm), grip.heldId??'-', ...targets.map(t=>round(w.pose(t.partId))), f.actuators.map(a=>a.currentAngleDeg));
    }
    if (grip.heldId) {
      const [x,height] = w.pose(grip.heldId);
      if (height > 60) lifted.add(grip.heldId);
      if (height > 60 && Math.abs(x) < 5) crossed.add(grip.heldId);
    }
    if (last && !grip.heldId) released.add(last);
    last = grip.heldId;
  }
  console.log('Lesson',lesson,'magnet',magnet,'delivered',grip.delivered,'tip',round(grip.tipMm),'payloads',...targets.map(t=>round(w.pose(t.partId))));
  const expected = new Set(magnet ? targets.map(t => t.partId) : []);
  assert.deepEqual(lifted, expected, 'Pickup failed');
  assert.deepEqual(crossed, expected, 'Payload did not travel with tool');
  assert.deepEqual(released, expected, 'Release failed');
  assert.deepEqual(new Set(grip.delivered), expected, 'Incorrect delivery');
  assert.equal(grip.heldId, undefined);
  const cargo = placements.filter(p=>p.file.startsWith('kit_cube'));
  assert.equal(cargo.length, 2);
  for (const part of cargo) {
    const target = targets.find(t => t.partId === part.id);
    const goal = target && magnet ? w.pose(target.goalId) : [part.x,0,part.y];
    const [x,height,z] = w.pose(part.id);
    near(x, goal[0], 2, part.id+' X');
    near(z, goal[2], 2, part.id+' Y');
    near(height, api.SIDE/2, 1, part.id+' Z');
  }
  near(grip.tipMm[0], api.DEST_X, 1, 'Tool X');
  near(grip.tipMm[1], api.HOME, 1, 'Tool Z');
  near(grip.tipMm[2], lesson===1 ? api.ROW : -api.ROW, 1, 'Tool Y');
  w.dispose();
}
try {
  await lessonRun(1);
  await lessonRun(2);
  await lessonRun(1, false);
} finally {
  rmSync(tmp, {recursive:true, force:true});
}
