import React, { useState } from 'react';
import {
  AlertTriangle,
  Anchor,
  Cog,
  Link2,
  Loader2,
  Pause,
  Pin,
  Play,
  RotateCcw,
  SkipForward,
  X,
  Zap,
} from 'lucide-react';
import type { ScadPlacement } from './model';
import type { CadPose } from './faceMate';
import { isDualRoleActuatorPlacement } from './simActuatorParts';
import type {
  SimActuatorConfig,
  SimCase,
  SimMotorConfig,
  SimMotorControlMode,
  SimServoConfig,
} from './simCase';
import type { SimAssemblyGraph } from './simGraphBuilder';
import { stages } from './robotKit';
import { ScrewQuickSettings } from './ScrewQuickSettings';
import { SimConstraintSettings } from './SimConstraintSettings';
import { SimForceSpringSettings, type SimForcePickRequest } from './SimForceSpringSettings';
import { SimToolSettings } from './SimToolSettings';
import type {
  SimActuatorTelemetry,
  SimGripTelemetry,
  SimJointReading,
  SimKinematicsTelemetry,
  SimSpringTelemetry,
} from './simProtocol';
import {
  FALLBACK_SIM_TELEMETRY_STORE,
  useExternalStore,
  type ExternalStore,
  type SimLiveTelemetrySnapshot,
} from './viewportLiveStores';

export type SimRunState = 'stopped' | 'compiling' | 'playing' | 'paused' | 'error';

export interface SimControlPanelProps {
  lesson?: { stage: number; number: 1 | 2; onBuild: (stage: number) => void };
  onOpenLesson?: () => void;
  onSelectLibrary: () => void;
  telemetryStore?: ExternalStore<SimLiveTelemetrySnapshot>;
  grips?: SimGripTelemetry[];
  runState: SimRunState;
  simTimeSec?: number;
  simCase: SimCase;
  placements: readonly ScadPlacement[];
  selectedPartId: string | null;
  graph: SimAssemblyGraph | null;
  engine: string;
  readings?: readonly SimJointReading[];
  springTelemetry?: readonly SimSpringTelemetry[];
  kinematics?: SimKinematicsTelemetry | null;
  contacts?: readonly string[];
  forcePickRequest?: SimForcePickRequest | null;
  onRequestForcePick?: (req: SimForcePickRequest | null) => void;
  onOpenFemWithForces?: () => void;
  onLockJoint: (id: string, locked: boolean) => void;
  telemetry?: readonly SimActuatorTelemetry[];
  errorMessage: string | null;
  jointToolOpen: boolean;
  timelineOpen: boolean;
  onStartOrResume: () => void;
  onPause: () => void;
  onStepOnce: () => void;
  onStopAndReset: () => void;
  onBakeCurrentPoses: () => void;
  onUpdateSimCase: (updater: (prev: SimCase) => SimCase) => void;
  onUpdateActuatorLive: (actuatorId: string, config: SimActuatorConfig) => void;
  onToggleJointTool: () => void;
  onToggleTimeline: () => void;
  onQuickInsertActuator: (
    file: 'kit_gearmotor.scad' | 'sim_electric_motor.scad' | 'sim_servo_actuator.scad'
  ) => void;
  onSelectPart: (id: string | null) => void;
  onManipulatePartPose: (partId: string, patch: Partial<CadPose>) => void;
  getLivePartPose?: (partId: string) => CadPose | null;
  onClose: () => void;
}

export const SimControlPanel: React.FC<SimControlPanelProps> = React.memo(({
  runState,
  telemetryStore,
  simTimeSec: propSimTimeSec,
  simCase,
  placements,
  selectedPartId,
  graph,
  telemetry: propTelemetry,
  engine,
  readings: propReadings,
  springTelemetry: propSpringTelemetry,
  kinematics: propKinematics,
  contacts: propContacts,
  forcePickRequest = null,
  onRequestForcePick,
  onOpenFemWithForces,
  onLockJoint,
  errorMessage,
  jointToolOpen,
  timelineOpen,
  onStartOrResume,
  onPause,
  onStepOnce,
  onStopAndReset,
  onBakeCurrentPoses,
  onUpdateSimCase,
  onUpdateActuatorLive,
  onToggleJointTool,
  onToggleTimeline,
  onQuickInsertActuator,
  lesson,
  onOpenLesson,
  onSelectLibrary,
  grips: propGrips,
  onSelectPart,
  onManipulatePartPose,
  getLivePartPose,
  onClose,
}) => {
  const liveSnap = useExternalStore(telemetryStore ?? FALLBACK_SIM_TELEMETRY_STORE);
  const simTimeSec = telemetryStore ? liveSnap.simTimeSec : (propSimTimeSec ?? 0);
  const telemetry = telemetryStore ? liveSnap.telemetry : (propTelemetry ?? []);
  const readings = telemetryStore ? liveSnap.readings : (propReadings ?? []);
  const springTelemetry = telemetryStore ? liveSnap.springTelemetry : (propSpringTelemetry ?? []);
  const kinematics = telemetryStore ? liveSnap.kinematics : (propKinematics ?? null);
  const contacts = telemetryStore ? liveSnap.contacts : (propContacts ?? []);
  const grips = telemetryStore ? liveSnap.grips : (propGrips ?? []);
  const dynamics = simCase.engine === 'mujoco';
  const formatReading = (n: number, decimals = 1) =>
    (Math.abs(n) < 0.5 * 10 ** -decimals ? 0 : n).toFixed(decimals);
  const [advanced, setAdvanced] = useState(false);

  const telemetryMap = new Map(telemetry.map((t) => [t.actuatorId, t]));
  const solidPlacements = placements.filter((p) => !p.hole);
  const hasActuatorPart = solidPlacements.some((p) => isDualRoleActuatorPlacement(p));
  const selectedPart = solidPlacements.find((p) => p.id === selectedPartId) ?? null;

  const isRunningOrPaused = runState === 'playing' || runState === 'paused';
  const locked = isRunningOrPaused || runState === 'compiling';
  const stateLabel = {
    stopped: '就绪',
    compiling: '准备中',
    playing: '运行中',
    paused: '已暂停',
    error: '失败',
  }[runState];
  const stalledCount = telemetry.filter((t) => t.stalled).length;
  const isGuidedBench = Boolean(dynamics || lesson);
  const connectorCount = simCase.joints.length + simCase.transmissions.length;

  const partGroundMode = (partId: string): 'auto' | 'fixed' | 'free' => {
    if (simCase.ungroundedIds.includes(partId)) return 'free';
    if (simCase.groundedIds.includes(partId)) return 'fixed';
    return 'auto';
  };

  const setPartGroundMode = (partId: string, mode: 'auto' | 'fixed' | 'free') => {
    onUpdateSimCase((prev) => ({
      ...prev,
      groundedIds:
        mode === 'fixed'
          ? [...new Set([...prev.groundedIds, partId])]
          : prev.groundedIds.filter((id) => id !== partId),
      ungroundedIds:
        mode === 'free'
          ? [...new Set([...prev.ungroundedIds, partId])]
          : prev.ungroundedIds.filter((id) => id !== partId),
    }));
  };

  const renderActuators = () => {
    if (!graph?.actuators.length) {
      return solidPlacements.length > 0 && !isGuidedBench && !hasActuatorPart && graph !== null ? (
        <p className="text-[11px] text-slate-600">无需驱动器也可直接测试重力、碰撞和连杆。</p>
      ) : null;
    }

    return (
      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-[11px] font-bold text-[#374151]">
          <span className="inline-flex items-center gap-1">
            <Cog className="w-3.5 h-3.5 text-emerald-600" />
            驱动器控制 ({graph.actuators.length})
          </span>
        </div>

        {graph.actuators.map((act) => {
          const tele = telemetryMap.get(act.placementId);
          const stalled = Boolean(tele?.stalled);
          const cfg = simCase.actuators[act.placementId] ?? act.config;

          const applyCfg = (next: SimActuatorConfig) => {
            onUpdateSimCase((prev) => ({
              ...prev,
              actuators: { ...prev.actuators, [act.placementId]: next },
            }));
            onUpdateActuatorLive(act.placementId, next);
          };

          if (cfg.kind === 'motor') {
            const mCfg = cfg as SimMotorConfig;
            return (
              <div
                key={act.placementId}
                className={`rounded border p-2 space-y-1.5 ${
                  stalled ? 'border-rose-500 bg-rose-50/70' : 'border-[#cbc9bc] bg-[#fafaf6]'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <button
                    type="button"
                    onClick={() => onSelectPart(act.placementId)}
                    className="font-bold text-left text-[#1f2428] hover:text-emerald-700 truncate"
                  >
                    ⚡ {act.label}
                  </button>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {stalled && (
                      <span className="px-1.5 py-0.5 rounded bg-rose-600 text-white text-[9.5px] font-bold">
                        堵转
                      </span>
                    )}
                    <select
                      aria-label={`${act.label} 模式`}
                      value={mCfg.controlMode}
                      onChange={(e) =>
                        applyCfg({ ...mCfg, controlMode: e.target.value as SimMotorControlMode })
                      }
                      className="rounded border border-[#c5c3b6] bg-white px-1 py-0.5 text-[10px]"
                    >
                      <option value="constant">恒速</option>
                      <option value="sine">往复</option>
                      <option value="step_angle">步进</option>
                    </select>
                    <label className="inline-flex items-center gap-1 text-[10px] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={mCfg.enabled}
                        onChange={(e) => applyCfg({ ...mCfg, enabled: e.target.checked })}
                      />
                      通电
                    </label>
                  </div>
                </div>

                {mCfg.controlMode === 'step_angle' ? (
                  <div className="space-y-1 text-[10.5px]">
                    <div className="flex justify-between items-center gap-1">
                      <label>
                        步距角 °{' '}
                        <input
                          type="number"
                          min={1.8}
                          max={360}
                          step={1.8}
                          value={mCfg.stepDeg}
                          className="w-14 rounded border border-[#c5c3b6] bg-white px-1 py-0.5 font-mono"
                          onChange={(e) =>
                            applyCfg({
                              ...mCfg,
                              stepDeg: Math.max(1.8, Math.min(360, Number(e.target.value) || 1.8)),
                            })
                          }
                        />
                      </label>
                      <label>
                        周期 s{' '}
                        <input
                          type="number"
                          min={0.1}
                          max={10}
                          step={0.1}
                          value={mCfg.stepPeriodSec}
                          className="w-12 rounded border border-[#c5c3b6] bg-white px-1 py-0.5 font-mono"
                          onChange={(e) =>
                            applyCfg({
                              ...mCfg,
                              stepPeriodSec: Math.max(0.1, Math.min(10, Number(e.target.value) || 0.1)),
                            })
                          }
                        />
                      </label>
                      <button
                        type="button"
                        className="border border-[#c5c3b6] bg-white rounded px-1.5 py-0.5"
                        onClick={() => applyCfg({ ...mCfg, reversed: !mCfg.reversed })}
                      >
                        {mCfg.reversed ? '反转' : '正转'}
                      </button>
                    </div>
                    <div className="text-[10px] text-[#5a626a] font-mono">
                      等效 {(mCfg.stepDeg / mCfg.stepPeriodSec / 6).toFixed(1)} RPM
                      {tele ? ` · 实测 ${tele.currentAngleDeg.toFixed(1)}°` : ''}
                    </div>
                  </div>
                ) : (
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[10px] font-mono">
                      <span>
                        {mCfg.controlMode === 'sine' ? '峰值' : '目标'}{' '}
                        <b>{mCfg.reversed ? -mCfg.targetRpm : mCfg.targetRpm}</b> RPM
                      </span>
                      {tele && (
                        <span className="text-emerald-700">
                          实测 {formatReading(tele.currentRpm)} RPM
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="range"
                        min={-600}
                        max={600}
                        step={10}
                        value={mCfg.targetRpm}
                        onChange={(e) => applyCfg({ ...mCfg, targetRpm: Number(e.target.value) })}
                        className="flex-1 accent-emerald-600"
                      />
                      <button
                        type="button"
                        onClick={() => applyCfg({ ...mCfg, reversed: !mCfg.reversed })}
                        className={`px-1.5 py-0.5 rounded border text-[10px] font-semibold ${
                          mCfg.reversed
                            ? 'bg-amber-100 border-amber-400 text-amber-900'
                            : 'bg-white border-[#c5c3b6] text-[#374151]'
                        }`}
                      >
                        {mCfg.reversed ? '反转' : '正转'}
                      </button>
                    </div>
                  </div>
                )}

                <div className="flex items-center justify-between gap-2 pt-0.5 text-[10px] text-[#5a626a]">
                  <label className="inline-flex items-center gap-1">
                    限扭
                    <input
                      type="number"
                      min={0.01}
                      max={12}
                      step={0.01}
                      value={mCfg.stallTorqueNm}
                      onChange={(e) =>
                        applyCfg({
                          ...mCfg,
                          stallTorqueNm: Math.min(12, Math.max(0.01, Number(e.target.value) || 0.01)),
                        })
                      }
                      className="w-14 rounded border border-[#c5c3b6] bg-white px-1 py-0.5 font-mono text-[#1f2428]"
                    />
                    N·m
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      applyCfg({
                        ...mCfg,
                        idleBehavior: mCfg.idleBehavior === 'brake' ? 'coast' : 'brake',
                      })
                    }
                    className="underline hover:text-[#1f2428]"
                  >
                    {mCfg.idleBehavior === 'brake' ? '阻尼制动' : '自由惯性滑行'}
                  </button>
                </div>
              </div>
            );
          }

          const sCfg = cfg as SimServoConfig;
          return (
            <div
              key={act.placementId}
              className={`rounded border p-2 space-y-1.5 ${
                stalled ? 'border-rose-500 bg-rose-50/70' : 'border-[#cbc9bc] bg-[#fafaf6]'
              }`}
            >
              <div className="flex items-center justify-between gap-1">
                <button
                  type="button"
                  onClick={() => onSelectPart(act.placementId)}
                  className="font-bold text-left text-[#1f2428] hover:text-sky-700 truncate"
                >
                  🎯 {act.label}
                </button>
                <div className="flex items-center gap-1 shrink-0">
                  {stalled && (
                    <span className="px-1.5 py-0.5 rounded bg-rose-600 text-white text-[9.5px] font-bold">
                      过载
                    </span>
                  )}
                  <select
                    value={sCfg.servoMode}
                    onChange={(e) =>
                      applyCfg({
                        ...sCfg,
                        servoMode: e.target.value as SimServoConfig['servoMode'],
                      })
                    }
                    className="rounded border border-[#c5c3b6] bg-white px-1 py-0.5 text-[10px]"
                  >
                    <option value="position">0~180° 伺服</option>
                    <option value="continuous_360">360° 连续转</option>
                  </select>
                </div>
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between text-[10px] font-mono">
                  <span>
                    {sCfg.servoMode === 'position'
                      ? `目标 ${sCfg.targetDeg}°`
                      : `调速脉冲 ${sCfg.targetDeg}° (90°停)`}
                  </span>
                  {tele && <span className="text-sky-700">当前 {formatReading(tele.currentAngleDeg)}°</span>}
                </div>
                <input
                  type="range"
                  min={sCfg.servoMode === 'position' ? sCfg.minDeg : 0}
                  max={sCfg.servoMode === 'position' ? sCfg.maxDeg : 180}
                  step={1}
                  value={sCfg.targetDeg}
                  onChange={(e) =>
                    applyCfg({
                      ...sCfg,
                      waveType: 'manual',
                      targetDeg: Number(e.target.value),
                    })
                  }
                  className="w-full accent-sky-600"
                />
                {sCfg.servoMode === 'position' && (
                  <div className="flex items-center justify-between gap-1 text-[10px]">
                    <div className="flex gap-1">
                      {[0, 45, 90, 135, 180].map((degVal) => (
                        <button
                          key={degVal}
                          type="button"
                          onClick={() =>
                            applyCfg({
                              ...sCfg,
                              waveType: 'manual',
                              targetDeg: Math.max(sCfg.minDeg, Math.min(sCfg.maxDeg, degVal)),
                            })
                          }
                          className={`px-1.5 py-0.5 rounded border font-mono ${
                            Math.round(sCfg.targetDeg) === degVal && sCfg.waveType === 'manual'
                              ? 'bg-sky-600 border-sky-700 text-white font-bold'
                              : 'bg-white border-[#d4d2c5] hover:bg-[#fff8dc]'
                          }`}
                        >
                          {degVal}°
                        </button>
                      ))}
                    </div>
                    <label className="inline-flex items-center gap-1 cursor-pointer text-[#374151]">
                      <input
                        type="checkbox"
                        checked={sCfg.waveType === 'sweep'}
                        onChange={(e) =>
                          applyCfg({ ...sCfg, waveType: e.target.checked ? 'sweep' : 'manual' })
                        }
                      />
                      往复
                    </label>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    );
  };

  return (
    <section
      aria-label="机械物理运动仿真控制台"
      data-testid="sim-control-panel"
      className="mb-3 rounded border border-emerald-500 bg-white p-2.5 space-y-2.5 text-xs text-[#1f2428] shadow-sm"
    >
      <div className="sim-transport">
        <div className="flex items-center justify-between gap-1">
          <span className="font-bold text-emerald-900 inline-flex items-center gap-1.5">
            <Zap className="w-3.5 h-3.5 text-emerald-600" />
            运动仿真
          </span>
          <div className="flex items-center gap-1.5">
            <span className="px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-200 font-mono text-[10px] text-emerald-800">
              {stateLabel} · {simTimeSec.toFixed(3)} s
            </span>
            <button
              type="button"
              onClick={onClose}
              className="p-0.5 rounded hover:bg-[#e8e7df] text-[#5a626a]"
              title="退出物理仿真面板并恢复建模位置"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <div className="flex items-center gap-1">
          {runState === 'playing' ? (
            <button
              type="button"
              data-testid="sim-pause-btn"
              onClick={onPause}
              className="flex-1 py-1.5 px-2 rounded bg-amber-500 hover:bg-amber-600 text-white font-bold inline-flex items-center justify-center gap-1 shadow-sm"
            >
              <Pause className="w-3.5 h-3.5" /> 暂停
            </button>
          ) : (
            <button
              type="button"
              data-testid="sim-play-btn"
              disabled={runState === 'compiling' || solidPlacements.length === 0}
              onClick={onStartOrResume}
              className="flex-1 py-1.5 px-2 rounded bg-emerald-600 hover:bg-emerald-700 text-white font-bold inline-flex items-center justify-center gap-1 shadow-sm disabled:opacity-40"
            >
              {runState === 'compiling' ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" /> 构建中…
                </>
              ) : (
                <>
                  <Play className="w-3.5 h-3.5" />{' '}
                  {runState === 'paused' ? '继续' : runState === 'error' ? '重试' : '开始仿真'}
                </>
              )}
            </button>
          )}

          <button
            type="button"
            disabled={!isRunningOrPaused}
            data-testid="sim-step-btn"
            onClick={onStepOnce}
            title="单步推演一帧 (1/60s)"
            className="h-7 px-2 rounded border border-[#c5c3b6] bg-[#fafaf6] hover:bg-[#fff8dc] inline-flex items-center justify-center disabled:opacity-40"
          >
            <SkipForward className="w-3.5 h-3.5 mr-1 text-[#374151]" /> 单步
          </button>

          <button
            type="button"
            data-testid="sim-reset-btn"
            disabled={runState === 'stopped'}
            onClick={onStopAndReset}
            title="停止仿真并恢复建模位置"
            className="h-7 px-2 rounded border border-[#c5c3b6] bg-[#fafaf6] hover:bg-rose-50 text-[#374151] font-semibold inline-flex items-center gap-1 disabled:opacity-40"
          >
            <RotateCcw className="w-3.5 h-3.5 text-rose-600" />{' '}
            {runState === 'compiling' ? '取消' : '复位'}
          </button>
        </div>
      </div>

      {isRunningOrPaused && (
        <div className="flex items-center justify-between gap-2 rounded bg-[#fff8dc] border border-[#dfc56b] px-2 py-1 text-[11px]">
          <span className="text-[#6b4700]">复位可还原原始位置</span>
          <button
            type="button"
            onClick={onBakeCurrentPoses}
            className="px-2 py-0.5 rounded bg-[#c98a00] hover:bg-[#a97200] text-white font-semibold shrink-0"
          >
            应用当前姿态
          </button>
        </div>
      )}

      {isRunningOrPaused && kinematics && (kinematics.kineticEnergyJ > 0 || kinematics.maxSpeedMmS > 0) && (
        <div
          data-testid="sim-kinematics-bar"
          className="flex items-center justify-between gap-2 rounded bg-[#f0fdf4] border border-emerald-200 px-2 py-1 text-[10.5px] font-mono text-emerald-900"
        >
          <span>系统动能 {kinematics.kineticEnergyJ.toFixed(4)} J</span>
          <span>峰值速度 {kinematics.maxSpeedMmS.toFixed(1)} mm/s</span>
        </div>
      )}

      {stalledCount > 0 && (
        <div
          role="alert"
          className="flex items-center gap-1.5 rounded border border-rose-300 bg-rose-50 px-2 py-1.5 text-[11px] font-semibold text-rose-800"
        >
          <AlertTriangle className="w-3.5 h-3.5 text-rose-600 shrink-0" />
          <span>检测到 {stalledCount} 台驱动器堵转，请检查锁止、行程或负载。</span>
        </div>
      )}

      {dynamics &&
        !simCase.axialLoad &&
        placements.some((p) => p.id === 'bs_screw' || p.id === 'rs_screw') && (
          <p className="rounded border border-amber-300 bg-amber-50 p-2 text-[11px]">
            这个项目未配置新版滚道。请从「示例 → 传动示例」载入第 11 或 12 讲。
          </p>
        )}

      {dynamics && simCase.axialLoad && (
        <ScrewQuickSettings
          simCase={simCase}
          runState={runState}
          onUpdateSimCase={onUpdateSimCase}
          onUpdateActuatorLive={onUpdateActuatorLive}
        />
      )}

      {dynamics && (
        <section
          data-testid="transmission-dynamics"
          className="rounded border border-teal-200 bg-teal-50 p-2 text-teal-950 space-y-1.5"
        >
          <div className="flex items-center justify-between">
            <strong>{engine || 'MuJoCo'} · 刚体动力学</strong>
            <span className="text-[11px]">
              {simCase.transmissions.length
                ? '传动约束'
                : simCase.joints.some((j) => j.tendon)
                  ? '受拉腱绳'
                  : '关节与接触'}
            </span>
          </div>
          {simCase.transmissions.length > 0 && (
            <p className="text-[11px] text-amber-800">
              本项目含传动比约束，零件分开后仍可能联动。要测试脱开，请从「示例」重新载入新版传动台架。
            </p>
          )}
          {!isRunningOrPaused ? (
            <p className="text-[11px] leading-relaxed">
              开始后可锁止关节，观察负载对电机转速和扭矩的影响。调整装配前请先复位。
            </p>
          ) : (
            <>
              {telemetry.map((a) => (
                <div
                  key={a.actuatorId}
                  data-testid="input-meter"
                  className="flex justify-between gap-1 font-mono tabular-nums"
                >
                  <span>输入 {formatReading(a.currentRpm)} rpm</span>
                  {simCase.axialLoad && <span>{formatReading(a.currentAngleDeg / 360, 2)} 圈</span>}
                  <span>{formatReading((a.torqueNm ?? 0) * 1000, 2)} mN·m</span>
                </div>
              ))}
              <details className="text-[11px]" data-testid="contact-pairs">
                <summary className="cursor-pointer">
                  近 0.2 秒采样到 {contacts.length} 对受力接触
                </summary>
                <div className="max-h-24 overflow-auto">
                  {contacts.map((pair) => (
                    <div key={pair}>{pair}</div>
                  ))}
                  <p>仅统计碰撞接触。铰链、固连和腱绳的约束力另由引擎求解。</p>
                </div>
              </details>
              <div className="max-h-44 overflow-y-auto rounded border border-teal-100 bg-white divide-y divide-teal-100">
                {readings.map((r) => (
                  <div key={r.id} className="flex items-center gap-1 p-1.5">
                    <div className="flex-1 min-w-0 text-[11px]">
                      <div className="truncate font-semibold" title={r.label}>
                        {r.label}
                      </div>
                      <div className="tabular-nums text-[#354856]">
                        {formatReading(r.position, 2)}
                        {r.linear ? ' mm' : '°'} · {formatReading(r.speed)} {r.linear ? 'mm/s' : 'rpm'}
                      </div>
                    </div>
                    <button
                      type="button"
                      aria-pressed={r.locked}
                      aria-label={(r.locked ? '释放' : '锁止') + r.label}
                      className={
                        'rounded px-2 py-1 text-[11px] border ' +
                        (r.locked
                          ? 'border-amber-600 bg-amber-100 text-[#713400] font-semibold'
                          : 'border-teal-300 hover:bg-teal-50')
                      }
                      onClick={() => onLockJoint(r.id, !r.locked)}
                    >
                      {r.locked ? '释放' : '锁止'}
                    </button>
                  </div>
                ))}
              </div>
              <p className="text-[10px] text-teal-800">关节读数相对各自支座，复位后解除全部锁止。</p>
            </>
          )}
        </section>
      )}

      {errorMessage && (
        <div
          role="alert"
          className="rounded border border-rose-300 bg-rose-50 px-2 py-1.5 text-[11px] text-rose-800"
        >
          仿真内核提示：{errorMessage}
        </div>
      )}

      <div className="space-y-2">
        <div className="flex flex-wrap gap-1.5">
          {!locked && (
            <button
              type="button"
              data-testid="sim-open-library"
              onClick={onSelectLibrary}
              className="flex-1 rounded bg-sky-50 border border-sky-300 py-1.5 px-2 text-sky-900 font-semibold"
            >
              ＋ 仿真元件库
            </button>
          )}
          {!locked && !isGuidedBench && (
            <button
              type="button"
              onClick={onToggleJointTool}
              aria-pressed={jointToolOpen}
              className={`rounded border py-1.5 px-2 font-semibold inline-flex items-center justify-center gap-1 ${
                jointToolOpen
                  ? 'bg-indigo-600 border-indigo-700 text-white'
                  : 'bg-[#f5f3ff] border-indigo-300 text-indigo-900 hover:bg-indigo-100'
              }`}
            >
              <Link2 className="w-3.5 h-3.5" /> 运动副{connectorCount ? ` (${connectorCount})` : ''}
            </button>
          )}
          <button
            type="button"
            data-testid="sim-timeline"
            onClick={onToggleTimeline}
            aria-expanded={timelineOpen}
            className={`flex-1 rounded border py-1.5 px-2 font-semibold ${
              timelineOpen
                ? 'bg-amber-600 border-amber-700 text-white'
                : 'bg-amber-50 border-amber-300 text-amber-900'
            }`}
          >
            {timelineOpen ? '收起时间轴' : '时间轴'}{' '}
            {simCase.timeline?.enabled ? `${simCase.timeline.durationSec} s` : ''}
          </button>
          {onOpenLesson && (
            <button
              type="button"
              className="border border-blue-200 bg-blue-50/50 rounded px-2 py-1.5 text-blue-800 font-medium"
              onClick={onOpenLesson}
            >
              看讲义
            </button>
          )}
        </div>

        {lesson && (
          <section
            data-testid="assembly-guide"
            className="rounded border border-teal-200 bg-teal-50 p-2 space-y-2 text-teal-950"
          >
            <div className="flex items-center justify-between">
              <strong>
                第 {lesson.number} 讲 · {lesson.number === 1 ? '单块搬运' : '连续分拣'}
              </strong>
              <span>
                {placements.length} 件 · {simCase.joints.filter((j) => j.kind === 'slider').length}{' '}
                滑动副
              </span>
            </div>
            {!locked && (
              <>
                <div className="flex gap-1">
                  {['工作台', '机架', '滑台', '电机', '吸头'].map((name, i) => (
                    <span
                      key={name}
                      className={
                        'flex-1 rounded py-1 text-center text-[11px] ' +
                        (i < lesson.stage ? 'bg-teal-700 text-white' : 'bg-white text-slate-500')
                      }
                    >
                      {name}
                    </span>
                  ))}
                </div>
                <p>
                  {lesson.stage === stages.length
                    ? lesson.number === 1
                      ? '启动仿真，将橙块送入对角绿框。'
                      : '观察空载回程，再把紫块送入另一绿框。'
                    : stages[lesson.stage - 1][1]}
                </p>
                <div className="flex gap-1.5">
                  {lesson.stage > 1 && (
                    <button
                      type="button"
                      data-testid="assembly-prev"
                      className="flex-1 rounded border border-teal-400 bg-white py-1.5"
                      title="按示例重设运动副和时间轴，可撤销"
                      onClick={() =>
                        lesson.onBuild(lesson.stage === stages.length ? 1 : lesson.stage - 1)
                      }
                    >
                      {lesson.stage === stages.length ? '分步搭建' : '上一步'}
                    </button>
                  )}
                  {lesson.stage < stages.length && (
                    <button
                      type="button"
                      data-testid="assembly-next"
                      className="flex-1 rounded bg-teal-700 text-white py-1.5"
                      onClick={() => lesson.onBuild(lesson.stage + 1)}
                    >
                      {stages[lesson.stage][0]} →
                    </button>
                  )}
                </div>
              </>
            )}
          </section>
        )}

        {grips.map((g) => {
          const goals =
            simCase.grippers?.find((a) => a.toolId === g.toolId)?.targets.filter((t) => t.goalId)
              .length ?? 0;
          const [x, z, y] = g.tipMm;
          return (
            <div key={g.toolId} data-testid="grip-status" className="rounded border border-teal-200 p-2 space-y-1">
              <div className="flex justify-between">
                <strong className="text-teal-800">
                  {g.heldId
                    ? '吸住' + placements.find((p) => p.id === g.heldId)?.label
                    : g.powered
                      ? '已通电 · 未吸住'
                      : '吸头已断电'}
                </strong>
                {goals > 0 && (
                  <b>
                    已放稳 {g.delivered.length} / {goals}
                  </b>
                )}
              </div>
              <div className="font-mono">
                X {x.toFixed(1)}　Y {y.toFixed(1)}　Z {z.toFixed(1)} mm
              </div>
              {simCase.timeline?.enabled && (
                <progress
                  className="w-full h-1.5 accent-teal-600"
                  value={simTimeSec}
                  max={simCase.timeline.durationSec}
                />
              )}
            </div>
          );
        })}

        {!locked && !isGuidedBench && !hasActuatorPart && !graph?.actuators.length && (
          <div className="flex gap-1.5 items-center">
            <button
              type="button"
              className="flex-1 rounded bg-emerald-50 border border-emerald-200 px-2 py-1.5 text-emerald-900 font-medium"
              onClick={() => onQuickInsertActuator('kit_gearmotor.scad')}
            >
              ＋ 减速电机
            </button>
            <button
              type="button"
              className="flex-1 rounded bg-sky-50 border border-sky-200 px-2 py-1.5 text-sky-900 font-medium"
              onClick={() => onQuickInsertActuator('sim_servo_actuator.scad')}
            >
              ＋ 舵机
            </button>
          </div>
        )}

        {/* Show actuator controls right on the main panel for custom assemblies */}
        {!isGuidedBench && renderActuators()}

        {!isGuidedBench && (
          <SimForceSpringSettings
            parts={placements}
            selectedPartId={selectedPartId}
            sim={simCase}
            locked={locked}
            springTelemetry={springTelemetry}
            forcePickRequest={forcePickRequest}
            onRequestForcePick={onRequestForcePick}
            onOpenFemWithForces={onOpenFemWithForces}
            update={onUpdateSimCase}
          />
        )}

        <button
          type="button"
          data-testid="sim-advanced"
          aria-expanded={advanced}
          onClick={() => setAdvanced(!advanced)}
          className="w-full rounded border py-1.5 bg-[#f3f6fa] text-[#214964] font-semibold"
        >
          {advanced ? '收起高级设置' : '高级设置'}
        </button>
      </div>

      {advanced && (
        <div className="space-y-2">
          {isGuidedBench && renderActuators()}

          {isGuidedBench && (
            <SimForceSpringSettings
              parts={placements}
              selectedPartId={selectedPartId}
              sim={simCase}
              locked={locked}
              springTelemetry={springTelemetry}
              forcePickRequest={forcePickRequest}
              onRequestForcePick={onRequestForcePick}
              onOpenFemWithForces={onOpenFemWithForces}
              update={onUpdateSimCase}
            />
          )}

          {isGuidedBench && !locked && (
            <button
              type="button"
              onClick={onToggleJointTool}
              className={`w-full py-1.5 px-2 rounded border text-[11px] font-semibold inline-flex items-center justify-center gap-1 ${
                jointToolOpen
                  ? 'bg-indigo-600 border-indigo-700 text-white'
                  : 'bg-[#f5f3ff] border-indigo-300 text-indigo-900 hover:bg-indigo-100'
              }`}
            >
              <Link2 className="w-3.5 h-3.5" /> 运动副连接器 ({connectorCount})
            </button>
          )}

          <SimConstraintSettings
            parts={placements}
            sim={simCase}
            locked={locked}
            update={onUpdateSimCase}
          />
          {!dynamics && (
            <SimToolSettings
              parts={placements}
              sim={simCase}
              locked={locked}
              update={onUpdateSimCase}
            />
          )}

          <details className="sim-options">
            <summary>
              环境设置{' '}
              <span>
                {simCase.gravityEnabled ? '重力开' : '重力关'} · {simCase.timeScale}×
              </span>
            </summary>
            {locked && <p>复位后可更改连接和机架。</p>}
            <div className="rounded border border-[#dedcd0] bg-[#fafaf6] p-2 grid grid-cols-2 gap-1.5 text-[11px]">
              <label className="inline-flex items-center gap-1.5 cursor-pointer font-medium">
                <input
                  type="checkbox"
                  checked={simCase.gravityEnabled}
                  onChange={(e) =>
                    onUpdateSimCase((prev) => ({ ...prev, gravityEnabled: e.target.checked }))
                  }
                />
                重力场
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer font-medium">
                <input
                  type="checkbox"
                  checked={simCase.groundEnabled}
                  onChange={(e) =>
                    onUpdateSimCase((prev) => ({ ...prev, groundEnabled: e.target.checked }))
                  }
                />
                物理地面
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer font-medium">
                <input
                  type="checkbox"
                  disabled={locked}
                  checked={simCase.autoConnect}
                  onChange={(e) =>
                    onUpdateSimCase((prev) => ({ ...prev, autoConnect: e.target.checked }))
                  }
                />
                自动连接轴孔
              </label>
              <label className="inline-flex items-center justify-between gap-1">
                <span>倍速</span>
                <select
                  value={String(simCase.timeScale)}
                  onChange={(e) =>
                    onUpdateSimCase((prev) => ({
                      ...prev,
                      timeScale: Number(e.target.value) || 1,
                    }))
                  }
                  className="rounded border border-[#c5c3b6] bg-white px-1 py-0.5 font-mono text-[10px]"
                >
                  <option value="0.5">0.5×</option>
                  <option value="1">1.0×</option>
                  <option value="2">2.0×</option>
                </select>
              </label>
              <label className="col-span-2 flex items-center justify-between gap-1 pt-0.5 border-t border-[#e5e3d8]">
                <span>重力环境</span>
                <select
                  aria-label="重力环境预设"
                  value={
                    !simCase.gravity
                      ? 'earth'
                      : Math.abs(simCase.gravity[2] + 1.62) < 0.05
                        ? 'moon'
                        : Math.abs(simCase.gravity[2] + 3.71) < 0.05
                          ? 'mars'
                          : simCase.gravity[0] !== 0
                            ? 'slope15'
                            : 'earth'
                  }
                  onChange={(e) => {
                    const p = e.target.value;
                    onUpdateSimCase((prev) => {
                      const next = { ...prev, gravityEnabled: true };
                      if (p === 'earth') delete next.gravity;
                      else if (p === 'moon') next.gravity = [0, 0, -1.62];
                      else if (p === 'mars') next.gravity = [0, 0, -3.71];
                      else if (p === 'slope15') next.gravity = [2.54, 0, -9.48];
                      return next;
                    });
                  }}
                  className="rounded border border-[#c5c3b6] bg-white px-1 py-0.5 text-[10px]"
                >
                  <option value="earth">地球标准 (9.81 m/s²)</option>
                  <option value="moon">月球低重 (1.62 m/s²)</option>
                  <option value="mars">火星重力 (3.71 m/s²)</option>
                  <option value="slope15">15° 斜坡等效重力</option>
                </select>
              </label>
            </div>
          </details>

          <details className="sim-options">
            <summary>
              零件位置与机架 <span>{selectedPart?.label || '选择零件'}</span>
            </summary>
            {solidPlacements.length > 0 && (
              <div
                data-testid="sim-part-pose-card"
                className="rounded border border-sky-300 bg-sky-50/75 p-2 space-y-2 text-[11px]"
              >
                <div className="flex items-center justify-between gap-1.5">
                  <span className="font-bold text-sky-900 shrink-0">
                    <Pin className="w-3 h-3 inline mr-1 text-sky-600" />
                    目标零件
                  </span>
                  <select
                    aria-label="选择要调整位置和角度的零件"
                    value={selectedPart?.id ?? ''}
                    onChange={(e) => onSelectPart(e.target.value || null)}
                    className="flex-1 min-w-0 rounded border border-sky-300 bg-white px-1.5 py-0.5 text-[11px] font-semibold text-[#1f2428]"
                  >
                    <option value="">点击 3D 零件或在此选择…</option>
                    {solidPlacements.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.label}
                      </option>
                    ))}
                  </select>
                </div>

                {dynamics && locked ? (
                  <p>当前由 MuJoCo 求解姿态，请复位后调整位置。</p>
                ) : !selectedPart ? (
                  <div className="text-[10.5px] text-sky-800">
                    选择零件后可调整位置或锁定为固定机架。
                  </div>
                ) : (
                  (() => {
                    const live = (isRunningOrPaused && getLivePartPose?.(selectedPart.id)) || {
                      x: selectedPart.x,
                      y: selectedPart.y,
                      z: selectedPart.z,
                      rx: selectedPart.rx ?? 0,
                      ry: selectedPart.ry ?? 0,
                      rz: selectedPart.rz ?? 0,
                    };
                    const fmt = (n: number) => Number(n.toFixed(2));
                    return (
                      <div className="space-y-1.5">
                        <div className="grid grid-cols-3 gap-1">
                          {(
                            [
                              ['X mm', 'x'],
                              ['Y mm', 'y'],
                              ['Z mm', 'z'],
                            ] as const
                          ).map(([lbl, key]) => (
                            <label key={key} className="block">
                              <span className="text-[10px] font-mono text-[#374151]">{lbl}</span>
                              <input
                                type="number"
                                step={1}
                                value={fmt(live[key])}
                                onChange={(e) => {
                                  const v = Number(e.target.value);
                                  if (Number.isFinite(v)) {
                                    onManipulatePartPose(selectedPart.id, { [key]: v });
                                  }
                                }}
                                className="w-full rounded border border-[#c5c3b6] bg-white px-1.5 py-0.5 font-mono text-[11px]"
                              />
                            </label>
                          ))}
                        </div>
                        <div className="grid grid-cols-3 gap-1">
                          {(
                            [
                              ['转 X°', 'rx'],
                              ['转 Y°', 'ry'],
                              ['转 Z°', 'rz'],
                            ] as const
                          ).map(([lbl, key]) => (
                            <label key={key} className="block">
                              <span className="text-[10px] font-mono text-[#374151]">{lbl}</span>
                              <input
                                type="number"
                                step={15}
                                value={fmt(live[key])}
                                onChange={(e) => {
                                  const v = Number(e.target.value);
                                  if (Number.isFinite(v)) {
                                    onManipulatePartPose(selectedPart.id, { [key]: v });
                                  }
                                }}
                                className="w-full rounded border border-[#c5c3b6] bg-white px-1.5 py-0.5 font-mono text-[11px]"
                              />
                            </label>
                          ))}
                        </div>
                        <div className="flex items-center justify-between gap-1.5 pt-1 border-t border-sky-200/80">
                          <span>机架状态</span>
                          <select
                            disabled={locked}
                            value={partGroundMode(selectedPart.id)}
                            onChange={(e) =>
                              setPartGroundMode(
                                selectedPart.id,
                                e.target.value as 'auto' | 'fixed' | 'free'
                              )
                            }
                            className="rounded border border-[#c5c3b6] bg-white px-1.5 py-0.5 text-[11px]"
                          >
                            <option value="auto">自动判定</option>
                            <option value="fixed">固定机架</option>
                            <option value="free">自由刚体</option>
                          </select>
                        </div>
                      </div>
                    );
                  })()
                )}
              </div>
            )}
          </details>

          {simCase.groundedIds.length > 0 && (
            <div className="pt-1 border-t border-[#e0ded2] flex flex-wrap items-center gap-1 text-[10px]">
              <span className="text-[#5a626a] inline-flex items-center gap-0.5">
                <Anchor className="w-3 h-3 text-sky-600" /> 固定机架：
              </span>
              {simCase.groundedIds.map((gid) => {
                const p = placements.find((item) => item.id === gid);
                if (!p) return null;
                return (
                  <span
                    key={gid}
                    className="inline-flex items-center gap-1 rounded bg-sky-50 border border-sky-200 px-1.5 py-0.5 text-sky-900"
                  >
                    {p.label}
                    <button
                      type="button"
                      disabled={locked}
                      onClick={() => setPartGroundMode(gid, 'auto')}
                      className="text-rose-600 hover:text-rose-800"
                      title="取消固定机架"
                    >
                      ×
                    </button>
                  </span>
                );
              })}
            </div>
          )}
        </div>
      )}
    </section>
  );
});
