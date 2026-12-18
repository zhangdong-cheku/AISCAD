import React,{useState} from 'react';
import type { ScadPlacement } from './model';
import type { SimCase, SimTransmissionDef } from './simCase';

/** Manual assemblies and lesson templates use the same editable settings. */
export function SimConstraintSettings({parts,sim,locked,update}:{
  parts:readonly ScadPlacement[];sim:SimCase;locked:boolean;
  update:(fn:(prev:SimCase)=>SimCase)=>void;
}){
  const [first,setFirst]=useState('');
  const label=(id:string)=>parts.find(p=>p.id===id)?.label??id;
  const pairs=sim.disabledCollisionPairs??[];
  const edit=(id:string,patch:Partial<SimTransmissionDef>)=>update(prev=>({...prev,
    transmissions:prev.transmissions.map(t=>t.id===id?{...t,...patch}:t)}));
  const options=parts.filter(p=>!p.hole);
  const loads=sim.joints.filter(j=>j.kind==='hinge' && !j.link && !j.planar && j.damping!==undefined);
  return <>
    {sim.engine==='mujoco' && loads.length>0 && <details className="border rounded p-2 bg-white">
      <summary className="cursor-pointer font-semibold">轴端阻尼 · {loads.length}</summary>
      <p className="my-1 leading-relaxed">单位为 mN·m·s/rad。数值越大，同转速下的阻力矩越大。</p>
      <fieldset disabled={locked} className="space-y-1 disabled:opacity-60">
        {loads.map(j=><label key={j.id} className="flex items-center justify-between gap-1">
          {label(j.partB)}
          <input type="number" min={0} max={100000} step={0.01} value={Number((j.damping!*1000).toFixed(6))}
            className="w-20 border px-1" onChange={e=>{
              const damping=Math.min(100,Math.max(0,Number(e.target.value)/1000));
              if (Number.isFinite(damping)) update(prev=>({...prev,
                joints:prev.joints.map(k=>k.id===j.id?{...k,damping}:k)}));
            }}/>
        </label>)}
      </fieldset>
    </details>}
    {sim.transmissions.length>0 && <details className="border rounded p-2 bg-white">
      <summary className="cursor-pointer font-semibold">{sim.engine==='mujoco'?'传动约束':'传动比与跟随方式'} · {sim.transmissions.length}</summary>
      <p className="my-1 leading-relaxed">{sim.engine==='mujoco'?'负值表示反向。转角和位移相对各自的支座测量，负载可传回输入端。':'负值表示反向。位置跟随由输入轴转角控制输出运动副，单向驱动，输出负载不会反推输入轴。'}</p>
      <fieldset disabled={locked} className="space-y-1 disabled:opacity-60">
        {sim.transmissions.map(t=>{
          const linear=t.kind==='rack_pinion'||t.kind==='lead_screw';
          const scale=linear?2*Math.PI:1;
          const value=Number((t.ratio*scale).toFixed(7));
          const hasGuide=sim.joints.some(j=>j.partB===t.partB&&j.kind===(linear?'slider':'hinge'));
          return <div className="p-1.5 rounded border bg-[#f7faf9]" key={t.id}>
            <b>{label(t.partA)} {sim.engine==='mujoco'?'↔':'→'} {label(t.partB)}</b>
            {t.mix && <div>输出 = 输入 × {value} + {label(t.mix.part)} × {Number(t.mix.ratio.toFixed(5))}</div>}
            <div className="flex justify-between items-center gap-1 mt-1">
              <label>{linear?'mm/转':'转速比'} <input type="number" step="any" className="w-20 border px-1" key={value} defaultValue={value}
                onBlur={e=>{
                  const ratio=Number(e.target.value)/scale;
                  if(Number.isFinite(ratio)&&Math.abs(ratio)>=1e-6&&Math.abs(ratio)<=500){
                    if(Number(e.target.value)!==value)edit(t.id,{ratio});
                  }else e.target.value=String(value);
                }} onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur()}}/></label>
              {sim.engine==='mujoco' ? <span>{t.tensionOnly?'只承受拉力':t.mix?'多轴耦合':'双向传力'}</span> : <label title={hasGuide?'输出件须装在铰链或滑轨上':'请先为输出件添加铰链或滑轨'}>
                <input type="checkbox" checked={!!t.drive} disabled={!hasGuide&&!t.drive}
                  onChange={e=>edit(t.id,{drive:e.target.checked?{mode:'servo'}:undefined})}/> 位置跟随
              </label>}
            </div>
          </div>
        })}
      </fieldset>
    </details>}
    <details className="border rounded p-2 bg-white">
      <summary className="cursor-pointer font-semibold">排除碰撞 · {pairs.length} 对</summary>
      <p className="my-1 leading-relaxed">用于凸包封闭导轨、轴孔等情况。设置会同时影响与零件固连的刚体。</p>
      <fieldset disabled={locked} className="space-y-1 disabled:opacity-60">
        <div className="grid grid-cols-2 gap-1">
          <select value={first} aria-label="碰撞零件 A" onChange={e=>setFirst(e.target.value)}>
            <option value="">选择零件 A</option>{options.map(p=><option key={p.id} value={p.id}>{p.label}</option>)}
          </select>
          <select value="" aria-label="碰撞零件 B" disabled={!options.some(p=>p.id===first)} onChange={e=>{
            const b=e.target.value;
            update(prev=>({...prev,disabledCollisionPairs:[...(prev.disabledCollisionPairs??[]),[first,b]]}));
            setFirst('');
          }}>
            <option value="" disabled>排除与 B 的碰撞</option>
            {options.filter(p=>p.id!==first && !pairs.some(pair=>pair.includes(first)&&pair.includes(p.id)))
              .map(p=><option key={p.id} value={p.id}>{p.label}</option>)}
          </select>
        </div>
        <div className="max-h-36 overflow-auto">
          {pairs.map(([a,b],i)=><div key={i} className="flex justify-between gap-1 p-1">
            <span>{label(a)} ↔ {label(b)}</span>
            <button type="button" title="恢复碰撞" className="text-rose-700" onClick={()=>update(prev=>({...prev,
              disabledCollisionPairs:prev.disabledCollisionPairs?.filter((_,n)=>n!==i)}))}>×</button>
          </div>)}
        </div>
      </fieldset>
    </details>
  </>
}
