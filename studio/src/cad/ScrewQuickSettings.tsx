import React from 'react';
import type { SimMotorConfig } from './simCase';
import type { SimControlPanelProps } from './SimControlPanel';

type Props=Pick<SimControlPanelProps,'simCase'|'onUpdateSimCase'|'onUpdateActuatorLive'|'runState'>;

export function ScrewQuickSettings({simCase:sim,onUpdateSimCase:update,onUpdateActuatorLive:live,runState}:Props){
  const motor=sim.actuators.input;
  const {axialLoad:load,inspection}=sim;
  if(!load || !inspection || motor?.kind!=='motor') return null;
  const ball=inspection.covers.includes('bs_nut');
  if(!ball && !inspection.covers.includes('rs_nut')) return null;

  const onTimeline=!!sim.timeline?.enabled && sim.timeline.tracks.some(t=>t.actuatorId==='input' && t.keyframes.length>0);
  const selected=(rpm:number)=>!onTimeline && motor.controlMode==='sine' && motor.targetRpm===rpm &&
    Math.abs(motor.sineFreqHz-rpm/60*(ball ? .1 : .16))<1e-7;

  function setSpeed(rpm:number,reset=false){
    if(motor?.kind!=='motor' || !load || !inspection) return;
    // Adjust the electrical command period to keep the requested
    // number of shaft turns per half-cycle constant. Never set nut pose.
    const config:SimMotorConfig={...motor,controlMode:'sine',
      targetRpm:rpm,sineFreqHz:rpm/60*(ball ? .1 : .16),
      ...(reset && {reversed:false,stallTorqueNm:ball ? .016 : .035,idleBehavior:'brake'})};
    update(prev=>({...prev,actuators:{...prev.actuators,input:config},
      ...(reset && {axialLoad:{...load,newtons:1.2},inspection:{...inspection,enabled:true},timeScale:1})}));
    live('input',config);
  }
  const choice=(active:boolean)=>'rounded border py-1 text-[11px] tabular-nums '+
    (active?'border-teal-700 bg-teal-700 text-white':'border-[#a7bbc5] text-[#213b4a] bg-white hover:border-teal-600');
  return <fieldset data-testid="screw-controls" disabled={runState==='compiling'}
    className="space-y-1.5 rounded border border-[#c5d4db] bg-white p-2 text-[11px] text-[#213b4a]">
    <div className="flex items-center justify-between">
      <strong className="text-[12px]">往返试验 · 导程 {ball?'5':'6.4'} mm</strong>
      <button disabled={onTimeline} className="text-blue-700 hover:underline disabled:text-[#62737d]" onClick={()=>setSpeed(60,true)}>恢复推荐</button>
    </div>
    {onTimeline && <p>时间轴正在控制输入转速。关闭时间轴后可换挡。</p>}
    {!motor.enabled && <p>电机已断电，请在高级设置中通电。</p>}
    <div className="grid grid-cols-[4em_1fr_1fr_1fr] items-center gap-1">
      <span>峰值转速</span>
      {[40,60,80].map(v=><button key={v} disabled={onTimeline} aria-pressed={selected(v)}
        className={choice(selected(v))} onClick={()=>setSpeed(v)}>{v} rpm</button>)}
      <span>轴向阻力</span>
      {[.4,1.2,2.4].map(v=><button key={v} aria-pressed={load.newtons===v} className={choice(load.newtons===v)}
        onClick={()=>update(prev=>({...prev,axialLoad:{...load,newtons:v}}))}>{v} N</button>)}
    </div>
    <label className="inline-flex items-center gap-1.5">
      <input type="checkbox" checked={inspection.enabled} onChange={e=>{
        const enabled=e.currentTarget.checked;
        update(prev=>({...prev,inspection:{...inspection,enabled}}));
      }}/>仿真时透视螺母，观察{ball?'红色滚珠回流':'红色滚柱自转与公转'}
    </label>
  </fieldset>;
}
