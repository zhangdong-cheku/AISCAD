// Round-trip the editable lesson files. --export emits standalone classroom copies.
import {build} from '../studio/node_modules/esbuild/lib/main.js';
import {createRequire} from 'node:module';
import {writeFileSync,mkdirSync,readFileSync,existsSync} from 'node:fs';
import assert from 'node:assert/strict';

const pack=await build({stdin:{contents:`
  export * from './robotKit';
  export * from './cadExamples';
  export * from './transmissionCadExamples';
  export * from './scadzProject';
  export * from './simCase';
`,resolveDir:'studio/src/cad'},bundle:true,platform:'node',format:'cjs',write:false});
const api={};
new Function('module','require',pack.outputFiles[0].text)(api,createRequire(import.meta.url));
const {robotDesign,robotBuildStage,robotLesson,migrateRobot,projectMainSource,buildScadzArchive,
  parseScadzArchive,ROBOT_CAD_EXAMPLES,TRANSMISSION_CAD_EXAMPLES}=api.exports;
assert.equal(ROBOT_CAD_EXAMPLES.length,2);
assert.equal(TRANSMISSION_CAD_EXAMPLES.length,20);
const output=process.argv.includes('--export');
for(const n of [1,2]){
  for(let stage=1;stage<=5;stage++){
    const design=robotDesign(n,stage);
    assert.equal(robotBuildStage(design.placements),stage);
    assert.equal(robotLesson(design),n);
    assert.equal(design.placements.length,[5,6,8,11,12][stage-1]);
    const ids=new Set(design.placements.map(p=>p.id));
    for(const j of [...design.simCase.joints,...design.simCase.transmissions])
      assert(ids.has(j.partA)&&ids.has(j.partB));
    for(const [a,b] of design.simCase.disabledCollisionPairs)assert(ids.has(a)&&ids.has(b));
  }
  const legacy='搬运机器人课堂/'+(n===1?'三轴搬运机器人':'连续搬运两块')+'.scadz';
  if(existsSync(legacy)){
    const old=(await parseScadzArchive(new Uint8Array(readFileSync(legacy)))).design;
    const design=migrateRobot(old);
    assert.equal(robotBuildStage(design.placements),5);
    assert.equal(robotLesson(design),n);
    assert.equal(design.simCase.robotProgram,undefined);
  }
}
for(const group of [ROBOT_CAD_EXAMPLES,TRANSMISSION_CAD_EXAMPLES]){
  const folder='物理仿真示例/'+(group===ROBOT_CAD_EXAMPLES?'机器人示例2讲':'传动示例20讲');
  const writeGroup=output || (process.argv.includes('--export-transmission') && group===TRANSMISSION_CAD_EXAMPLES);
  if(writeGroup)mkdirSync(folder,{recursive:true});
  for(const tpl of group){
    const design=tpl.design;
    const mainSource=projectMainSource(design);
    assert(!/use <parts\/|use <lib\//.test(mainSource),tpl.title);
    const data=buildScadzArchive(design,{mainSource});
    const loaded=(await parseScadzArchive(data)).design;
    assert.equal(loaded.placements.length,design.placements.length);
    assert.equal(loaded.simCase.robotProgram,undefined);
    if(group===TRANSMISSION_CAD_EXAMPLES){
      assert.equal(loaded.simCase.engine,'mujoco');
      assert.equal(loaded.simCase.transmissions.length,0);
    }
    for(const k of ['engine','axialLoad','inspection','concaveIds','transmissions','actuators','joints','timeline','grippers','disabledCollisionPairs'])
      assert.deepEqual(JSON.parse(JSON.stringify(loaded.simCase[k]??[])),JSON.parse(JSON.stringify(design.simCase[k]??[])),tpl.title+' / '+k);
    const writeScrew=process.argv.includes('--export-screws') && /^rt-1[12]-/.test(tpl.id);
    if(writeGroup || writeScrew)writeFileSync(folder+'/'+tpl.title.replace(/[\\/:*?"<>|]/g,'_')+'.scadz',data);
  }
}
if(process.argv.includes('--export-detached')){
  const design=structuredClone(TRANSMISSION_CAD_EXAMPLES[0].design);
  design.title='01 直齿轮脱开对照';
  for (const part of design.placements){
    if(['gear','gear_mark','shaft_2'].includes(part.id)) part.x+=10;
  }
  const bytes=buildScadzArchive(design,{mainSource:projectMainSource(design)});
  const copy=(await parseScadzArchive(bytes)).design;
  assert.equal(copy.placements.find(p=>p.id==='gear').x,28);
  writeFileSync('物理仿真示例/01 直齿轮脱开对照.scadz',bytes);
}
console.log('PASS 22 SCADZ round-trips, two assembly sequences and legacy conversion');
