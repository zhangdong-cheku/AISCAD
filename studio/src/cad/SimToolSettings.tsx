import React from 'react';
import type { ScadPlacement } from './model';
import type { SimCase, SimGripperDef } from './simCase';

export function SimToolSettings({parts,sim,locked,update}:{
  parts:readonly ScadPlacement[];sim:SimCase;locked:boolean;
  update:(fn:(prev:SimCase)=>SimCase)=>void;
}){
  const tools=sim.grippers??[];
  const choices=parts.filter(p=>!p.hole && !(p.id in sim.actuators));
  const edit=(idx:number,patch:Partial<SimGripperDef>)=>update(prev=>({...prev,
    grippers:prev.grippers?.map((g,i)=>i===idx?{...g,...patch}:g)}));
  const options=(exclude:string[])=>choices.filter(p=>!exclude.includes(p.id))
    .map(p=><option value={p.id} key={p.id}>{p.label}</option>);
  return <details className="border rounded p-2 bg-white space-y-2">
    <summary className="cursor-pointer font-semibold">电磁吸附工具 · {tools.length}</summary>
    <p>以零件下表面为吸附端，时间轴中设 1 通电、0 断电。货物需为可动零件，目标框可选。</p>
    <fieldset disabled={locked} className="space-y-2 disabled:opacity-60">
      {tools.map((g,i)=><div key={g.toolId} className="bg-slate-50 p-2 rounded border space-y-2">
        <div className="flex justify-between"><b>{parts.find(p=>p.id===g.toolId)?.label??'吸头缺失'}</b>
          <button type="button" className="text-rose-700" onClick={()=>update(prev=>({...prev,
            grippers:prev.grippers?.filter(a=>a.toolId!==g.toolId),
            timeline:prev.timeline&&{...prev.timeline,tracks:prev.timeline.tracks.filter(t=>t.actuatorId!==g.toolId)}}))}>移除工具</button></div>
        <div className="flex gap-1">
          <label>间隙 mm <input className="border w-12" type="number" min="0" max="20" step=".5" value={g.gapMm}
            onChange={e=>edit(i,{gapMm:Math.min(20,Math.max(0,Number(e.target.value)))})}/></label>
          <label>偏差 mm <input className="border w-12" type="number" min=".1" max="100" step=".5" value={g.toleranceMm}
            onChange={e=>edit(i,{toleranceMm:Math.min(100,Math.max(.1,Number(e.target.value)))})}/></label>
        </div>
        {g.targets.map(t=><div key={t.partId} className="flex gap-1 items-center">
          <span className="truncate flex-1">{parts.find(p=>p.id===t.partId)?.label??'货物缺失'}</span> →
          <select className="border w-24" aria-label="放置目标" value={t.goalId??''}
            onChange={e=>edit(i,{targets:g.targets.map(a=>a===t?{...a,goalId:e.target.value||undefined}:a)})}>
            <option value="">不检查落点</option>{options([g.toolId,t.partId])}
          </select>
          <button type="button" title="移除货物" onClick={()=>edit(i,{targets:g.targets.filter(a=>a!==t)})}>×</button>
        </div>)}
        <select className="border w-full" aria-label="添加可吸附的货物" value="" onChange={e=>edit(i,{targets:[...g.targets,{partId:e.target.value}]})}>
          <option value="" disabled>＋ 选择可吸附的货物</option>
          {options([g.toolId,...g.targets.map(t=>t.partId),...sim.groundedIds])}
        </select>
      </div>)}
      <select className="border w-full" value="" aria-label="添加电磁吸头" onChange={e=>{
        const toolId=e.target.value;
        update(prev=>({...prev,grippers:[...prev.grippers??[],{toolId,gapMm:2,toleranceMm:5,targets:[]}]}));
      }}>
        <option value="" disabled>＋ 选择实体作为吸头</option>{options(tools.map(a=>a.toolId))}
      </select>
    </fieldset>
  </details>
}
