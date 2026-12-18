// Run the production simulation worker in-process, with deterministic 1/60 s ticks.
import { build } from '../studio/node_modules/esbuild/lib/main.js';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const pack = await build({
  stdin: {
    contents: `
      export * from './simCase';
      export * from './simGraphBuilder';
      export * from './simActuatorParts';
      export * from './scadLibrary';
      export * from './cadCatalog';
      export * from './robotKit';
      export * as THREE from 'three';
      export { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
      import './sim.worker';
    `,
    resolveDir: fileURLToPath(new URL('../studio/src/cad/', import.meta.url)),
  },
  bundle: true, platform: 'node', format: 'cjs', write: false, external:['@mujoco/mujoco'],
});
// Rapier uses self.performance.now() inside its WASM integration loop.
const worker = { performance }, bundle = {};
const require = createRequire(new URL('../studio/package.json', import.meta.url));
new Function('module', 'require', 'self', pack.outputFiles[0].text)(bundle, id=>id==='@mujoco/mujoco'?require(id).default:require(id), worker);
export const api = bundle.exports;

export async function simulate(placements, geometry, simCase) {
  const settings = api.readSimCase(JSON.parse(JSON.stringify(simCase)));
  const graph = api.buildSimAssemblyGraph(placements, geometry, settings);
  const { clusters, joints, transmissions } = graph;
  const send = data => worker.onmessage({ data });
  let frame;
  const ready = await new Promise((resolve, reject) => {
    worker.postMessage = event => {
      if (event.type === 'error') reject(new Error(event.message));
      if (event.type === 'ready') resolve(event);
      if (event.type === 'frame') frame = event;
    };
    send({ type:'init', clusters, joints, transmissions, settings, timeline:settings.timeline, autoPlay:false });
  });
  return {
    graph, ready, send,
    pose(id) {
      const index = ready.nodeOrder.indexOf(id);
      assert.notEqual(index, -1, 'Missing physics body ' + id);
      return Array.from(frame.poses.subarray(index * 7, index * 7 + 7));
    },
    step(count = 1) {
      for (let i = 0; i < count; i++) send({type:'step_once'});
      assert.ok(frame.poses.every(Number.isFinite), 'Nonfinite pose at ' + frame.simTimeSec);
      return frame;
    },
    dispose() { send({type:'dispose'}); },
  };
}
