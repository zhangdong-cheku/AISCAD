import React, { useState } from 'react';
import { Crosshair, Plus, Trash2, Wind, Zap } from 'lucide-react';
import type { ScadPlacement } from './model';
import type {
  SimCase,
  SimExternalForce,
  SimForceWaveform,
  SimPartMaterial,
  SimSpringDef,
  SimSpringMode,
} from './simCase';
import type { SimSpringTelemetry } from './simProtocol';
import { ENGINEERING_MATERIALS } from './simulationSuite';

export interface SimForcePickRequest {
  forceId: string;
}

export interface SimForceSpringSettingsProps {
  parts: readonly ScadPlacement[];
  selectedPartId: string | null;
  sim: SimCase;
  locked: boolean;
  springTelemetry?: readonly SimSpringTelemetry[];
  forcePickRequest?: SimForcePickRequest | null;
  onRequestForcePick?: (req: SimForcePickRequest | null) => void;
  onOpenFemWithForces?: () => void;
  update: (updater: (prev: SimCase) => SimCase) => void;
}

let uidSeq = 1;
function nextUid(prefix: string) {
  return `${prefix}_${Date.now().toString(36)}_${uidSeq++}`;
}

export const SimForceSpringSettings: React.FC<SimForceSpringSettingsProps> = ({
  parts,
  selectedPartId,
  sim,
  locked,
  springTelemetry = [],
  forcePickRequest = null,
  onRequestForcePick,
  onOpenFemWithForces,
  update,
}) => {
  const solidParts = parts.filter((p) => !p.hole);
  const forces = sim.forces ?? [];
  const springs = sim.springs ?? [];
  const partMaterials = sim.partMaterials ?? {};
  const [matTargetId, setMatTargetId] = useState<string>('');

  const activeMatPartId =
    (matTargetId && solidParts.some((p) => p.id === matTargetId) ? matTargetId : null) ??
    (selectedPartId && solidParts.some((p) => p.id === selectedPartId) ? selectedPartId : null) ??
    solidParts[0]?.id ??
    '';

  const springTeleMap = new Map(springTelemetry.map((s) => [s.id, s]));

  const addForce = () => {
    const target =
      (selectedPartId && solidParts.find((p) => p.id === selectedPartId)) || solidParts[0];
    if (!target) return;
    const item: SimExternalForce = {
      id: nextUid('force'),
      label: `外力 ${forces.length + 1}`,
      partId: target.id,
      enabled: true,
      space: 'world',
      force: [0, 0, -5],
      waveform: 'constant',
    };
    update((prev) => ({ ...prev, forces: [...(prev.forces ?? []), item] }));
  };

  const patchForce = (id: string, patch: Partial<SimExternalForce>) => {
    update((prev) => ({
      ...prev,
      forces: (prev.forces ?? []).map((f) => (f.id === id ? { ...f, ...patch } : f)),
    }));
  };

  const removeForce = (id: string) => {
    if (forcePickRequest?.forceId === id) onRequestForcePick?.(null);
    update((prev) => {
      const next = (prev.forces ?? []).filter((f) => f.id !== id);
      const copy = { ...prev };
      if (next.length) copy.forces = next;
      else delete copy.forces;
      return copy;
    });
  };

  const addSpring = () => {
    if (solidParts.length === 0) return;
    const partB =
      (selectedPartId && solidParts.find((p) => p.id === selectedPartId)) ||
      solidParts[solidParts.length - 1];
    const other = solidParts.find((p) => p.id !== partB.id);
    const partA = other ? other.id : '__ground__';
    const item: SimSpringDef = {
      id: nextUid('spring'),
      label: `弹簧 ${springs.length + 1}`,
      enabled: true,
      partA,
      partB: partB.id,
      stiffnessNmm: 0.5,
      dampingNsM: 0.4,
      preloadN: 0,
      mode: 'both',
    };
    update((prev) => ({ ...prev, springs: [...(prev.springs ?? []), item] }));
  };

  const patchSpring = (id: string, patch: Partial<SimSpringDef>) => {
    update((prev) => ({
      ...prev,
      springs: (prev.springs ?? []).map((s) => (s.id === id ? { ...s, ...patch } : s)),
    }));
  };

  const removeSpring = (id: string) => {
    update((prev) => {
      const next = (prev.springs ?? []).filter((s) => s.id !== id);
      const copy = { ...prev };
      if (next.length) copy.springs = next;
      else delete copy.springs;
      return copy;
    });
  };

  const applyPartMaterial = (partId: string, patch: Partial<SimPartMaterial> | null) => {
    if (!partId) return;
    update((prev) => {
      const nextMap = { ...(prev.partMaterials ?? {}) };
      if (patch === null) {
        delete nextMap[partId];
      } else {
        const cur = nextMap[partId] ?? {
          preset: 'polymer',
          densityGcm3: 1.25,
          friction: 0.45,
          restitution: 0.08,
        };
        nextMap[partId] = { ...cur, ...patch };
      }
      const copy = { ...prev };
      if (Object.keys(nextMap).length) copy.partMaterials = nextMap;
      else delete copy.partMaterials;
      return copy;
    });
  };

  if (solidParts.length === 0) return null;

  const curMat = activeMatPartId ? partMaterials[activeMatPartId] : undefined;

  return (
    <div className="space-y-2">
      {/* Applied External Forces & Torques (Live editable even while running!) */}
      <div
        data-testid="sim-external-forces"
        className="rounded border border-orange-300 bg-orange-50/50 p-2 space-y-1.5"
      >
        <div className="flex items-center justify-between gap-1">
          <span className="font-bold text-[#9a3412] inline-flex items-center gap-1 text-[11px]">
            <Wind className="w-3.5 h-3.5 text-orange-600" />
            施加外力与力矩 ({forces.length})
          </span>
          <div className="flex items-center gap-1">
            {forces.length > 0 && onOpenFemWithForces && (
              <button
                type="button"
                onClick={onOpenFemWithForces}
                className="rounded border border-teal-300 bg-teal-50 hover:bg-teal-100 px-1.5 py-0.5 text-[10px] font-semibold text-teal-900 inline-flex items-center gap-0.5"
                title="打开机械有限元强度面板并校核当前外力下的应力与安全系数"
              >
                <Zap className="w-2.5 h-2.5" /> 强度校核
              </button>
            )}
            <button
              type="button"
              data-testid="sim-add-force-btn"
              onClick={addForce}
              className="rounded border border-orange-400 bg-white hover:bg-orange-100 px-1.5 py-0.5 text-[10.5px] font-semibold text-[#9a3412] inline-flex items-center gap-0.5"
            >
              <Plus className="w-3 h-3" /> 施加力
            </button>
          </div>
        </div>

        {forces.length === 0 ? null : (
          <div className="space-y-1.5 max-h-64 overflow-y-auto">
            {forces.map((f, idx) => {
              const picking = forcePickRequest?.forceId === f.id;
              const torque = f.torque ?? [0, 0, 0];
              const hasTorque = torque.some((v) => v !== 0);
              return (
                <div
                  key={f.id}
                  className="rounded border border-orange-200 bg-white p-1.5 space-y-1.5 text-[10.5px]"
                >
                  <div className="flex items-center justify-between gap-1">
                    <label className="inline-flex items-center gap-1 font-bold text-[#9a3412] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={f.enabled}
                        onChange={(e) => patchForce(f.id, { enabled: e.target.checked })}
                      />
                      <span>F{idx + 1}</span>
                    </label>
                    <select
                      aria-label={`施力目标零件 ${idx + 1}`}
                      value={f.partId}
                      onChange={(e) =>
                        patchForce(f.id, { partId: e.target.value, localPointMm: undefined })
                      }
                      className="flex-1 min-w-0 rounded border border-[#c5c3b6] bg-[#fafaf6] px-1 py-0.5 font-semibold"
                    >
                      {solidParts.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.label}
                        </option>
                      ))}
                    </select>
                    {onRequestForcePick && (
                      <button
                        type="button"
                        onClick={() =>
                          onRequestForcePick(picking ? null : { forceId: f.id })
                        }
                        className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold inline-flex items-center gap-0.5 ${
                          picking
                            ? 'bg-orange-600 border-orange-700 text-white'
                            : 'bg-[#fafaf6] border-[#c5c3b6] hover:bg-[#fff8dc]'
                        }`}
                        title="在 3D 视口中点击零件表面设置施力点与法向推力"
                      >
                        <Crosshair className="w-2.5 h-2.5" />
                        {picking ? '点模型…' : '3D拾取'}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => removeForce(f.id)}
                      className="text-rose-600 hover:text-rose-800 p-0.5"
                      title="移除此载荷"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>

                  <div className="grid grid-cols-3 gap-1">
                    {(['Fx (N)', 'Fy (N)', 'Fz (N)'] as const).map((lbl, axis) => (
                      <label key={lbl} className="block">
                        <span className="text-[9.5px] font-mono text-[#5a626a]">{lbl}</span>
                        <input
                          type="number"
                          step="any"
                          value={f.force[axis]}
                          onChange={(e) => {
                            const v = Number(e.target.value);
                            if (Number.isFinite(v)) {
                              const next: [number, number, number] = [...f.force];
                              next[axis] = v;
                              patchForce(f.id, { force: next });
                            }
                          }}
                          className="w-full rounded border border-[#c5c3b6] bg-white px-1 py-0.5 font-mono"
                        />
                      </label>
                    ))}
                  </div>

                  <div className="grid grid-cols-2 gap-1">
                    <select
                      aria-label={`力坐标系 ${idx + 1}`}
                      value={f.space ?? 'world'}
                      onChange={(e) =>
                        patchForce(f.id, { space: e.target.value as 'world' | 'local' })
                      }
                      className="rounded border border-[#c5c3b6] bg-[#fafaf6] px-1 py-0.5"
                    >
                      <option value="world">全局坐标 (CAD XYZ)</option>
                      <option value="local">随体局部坐标</option>
                    </select>
                    <select
                      aria-label={`力波形 ${idx + 1}`}
                      value={f.waveform ?? 'constant'}
                      onChange={(e) =>
                        patchForce(f.id, { waveform: e.target.value as SimForceWaveform })
                      }
                      className="rounded border border-[#c5c3b6] bg-[#fafaf6] px-1 py-0.5"
                    >
                      <option value="constant">恒定持续力</option>
                      <option value="sine">正弦交变激振</option>
                      <option value="pulse">脉冲冲击载荷</option>
                      <option value="ramp">斜坡递增载荷</option>
                    </select>
                  </div>

                  {f.waveform === 'sine' && (
                    <div className="grid grid-cols-2 gap-1">
                      <label className="flex items-center justify-between gap-1">
                        <span>频率 Hz</span>
                        <input
                          type="number"
                          min={0.05}
                          max={50}
                          step={0.1}
                          value={f.freqHz ?? 1}
                          onChange={(e) =>
                            patchForce(f.id, { freqHz: Number(e.target.value) || 1 })
                          }
                          className="w-16 rounded border border-[#c5c3b6] px-1 py-0.5 font-mono"
                        />
                      </label>
                      <label className="flex items-center justify-between gap-1">
                        <span>相位 °</span>
                        <input
                          type="number"
                          step={15}
                          value={f.phaseDeg ?? 0}
                          onChange={(e) =>
                            patchForce(f.id, { phaseDeg: Number(e.target.value) || 0 })
                          }
                          className="w-16 rounded border border-[#c5c3b6] px-1 py-0.5 font-mono"
                        />
                      </label>
                    </div>
                  )}

                  {(f.waveform === 'pulse' || f.waveform === 'ramp') && (
                    <div className="grid grid-cols-2 gap-1">
                      <label className="flex items-center justify-between gap-1">
                        <span>起始 s</span>
                        <input
                          type="number"
                          min={0}
                          step={0.1}
                          value={f.startSec ?? 0}
                          onChange={(e) =>
                            patchForce(f.id, { startSec: Math.max(0, Number(e.target.value) || 0) })
                          }
                          className="w-16 rounded border border-[#c5c3b6] px-1 py-0.5 font-mono"
                        />
                      </label>
                      <label className="flex items-center justify-between gap-1">
                        <span>{f.waveform === 'pulse' ? '脉宽 s' : '爬升 s'}</span>
                        <input
                          type="number"
                          min={0.02}
                          step={0.1}
                          value={f.durationSec ?? 0.5}
                          onChange={(e) =>
                            patchForce(f.id, {
                              durationSec: Math.max(0.02, Number(e.target.value) || 0.5),
                            })
                          }
                          className="w-16 rounded border border-[#c5c3b6] px-1 py-0.5 font-mono"
                        />
                      </label>
                    </div>
                  )}

                  <details className="text-[10px]">
                    <summary className="cursor-pointer text-[#5a626a] font-medium">
                      附加力矩 (N·m) 与局部施力点偏移
                      {hasTorque || f.localPointMm ? ' · 已启用' : ''}
                    </summary>
                    <div className="pt-1 space-y-1">
                      <div className="grid grid-cols-3 gap-1">
                        {(['Tx N·m', 'Ty N·m', 'Tz N·m'] as const).map((lbl, axis) => (
                          <label key={lbl} className="block">
                            <span className="text-[9.5px] font-mono text-[#5a626a]">{lbl}</span>
                            <input
                              type="number"
                              step={0.05}
                              value={torque[axis]}
                              onChange={(e) => {
                                const v = Number(e.target.value);
                                if (Number.isFinite(v)) {
                                  const nextT: [number, number, number] = [...torque];
                                  nextT[axis] = v;
                                  patchForce(f.id, {
                                    torque: nextT.some((n) => n !== 0) ? nextT : undefined,
                                  });
                                }
                              }}
                              className="w-full rounded border border-[#c5c3b6] bg-white px-1 py-0.5 font-mono"
                            />
                          </label>
                        ))}
                      </div>
                      {f.localPointMm && (
                        <div className="flex items-center justify-between text-[9.5px] text-[#5a626a]">
                          <span>
                            局部作用点: ({f.localPointMm.map((n) => n.toFixed(1)).join(', ')}) mm
                          </span>
                          <button
                            type="button"
                            className="underline text-rose-700"
                            onClick={() => patchForce(f.id, { localPointMm: undefined })}
                          >
                            回质心
                          </button>
                        </div>
                      )}
                    </div>
                  </details>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* 3D Linear Spring-Dampers */}
      <details
        data-testid="sim-springs-section"
        open={springs.length > 0}
        className="rounded border border-indigo-200 bg-indigo-50/40 p-2 text-[11px]"
      >
        <summary className="cursor-pointer font-semibold text-indigo-950 flex items-center justify-between">
          <span>弹簧与阻尼连接 ({springs.length})</span>
        </summary>
        <div className="pt-1.5 space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-[10px] text-slate-600">连接两零件或机架的线性胡克弹簧</span>
            <button
              type="button"
              data-testid="sim-add-spring-btn"
              onClick={addSpring}
              className="rounded border border-indigo-400 bg-white hover:bg-indigo-100 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-900 inline-flex items-center gap-0.5"
            >
              <Plus className="w-3 h-3" /> 添加弹簧
            </button>
          </div>
          {springs.map((sp, idx) => {
            const tele = springTeleMap.get(sp.id);
            return (
              <div
                key={sp.id}
                className="rounded border border-indigo-200 bg-white p-1.5 space-y-1 text-[10.5px]"
              >
                <div className="flex items-center justify-between gap-1">
                  <label className="inline-flex items-center gap-1 font-bold text-indigo-900">
                    <input
                      type="checkbox"
                      checked={sp.enabled}
                      onChange={(e) => patchSpring(sp.id, { enabled: e.target.checked })}
                    />
                    <span>S{idx + 1}</span>
                  </label>
                  {tele && (
                    <span className="font-mono text-[10px] text-indigo-700">
                      {tele.lengthMm.toFixed(1)} mm · {tele.forceN >= 0 ? '拉' : '压'}{' '}
                      {Math.abs(tele.forceN).toFixed(2)} N
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => removeSpring(sp.id)}
                    className="text-rose-600 hover:text-rose-800 p-0.5"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-1">
                  <select
                    value={sp.partA}
                    onChange={(e) => patchSpring(sp.id, { partA: e.target.value })}
                    className="rounded border border-[#c5c3b6] bg-[#fafaf6] px-1 py-0.5"
                  >
                    <option value="__ground__">世界固定点 (原点)</option>
                    {solidParts
                      .filter((p) => p.id !== sp.partB)
                      .map((p) => (
                        <option key={p.id} value={p.id}>
                          A: {p.label}
                        </option>
                      ))}
                  </select>
                  <select
                    value={sp.partB}
                    onChange={(e) => patchSpring(sp.id, { partB: e.target.value })}
                    className="rounded border border-[#c5c3b6] bg-[#fafaf6] px-1 py-0.5"
                  >
                    {solidParts
                      .filter((p) => p.id !== sp.partA)
                      .map((p) => (
                        <option key={p.id} value={p.id}>
                          B: {p.label}
                        </option>
                      ))}
                  </select>
                </div>
                <div className="grid grid-cols-3 gap-1">
                  <label>
                    <span className="text-[9.5px] text-[#5a626a]">刚度 N/mm</span>
                    <input
                      type="number"
                      min={0.001}
                      step={0.1}
                      value={sp.stiffnessNmm}
                      onChange={(e) =>
                        patchSpring(sp.id, {
                          stiffnessNmm: Math.max(0.001, Number(e.target.value) || 0.1),
                        })
                      }
                      className="w-full rounded border border-[#c5c3b6] px-1 py-0.5 font-mono"
                    />
                  </label>
                  <label>
                    <span className="text-[9.5px] text-[#5a626a]">阻尼 N·s/m</span>
                    <input
                      type="number"
                      min={0}
                      step={0.1}
                      value={sp.dampingNsM ?? 0.4}
                      onChange={(e) =>
                        patchSpring(sp.id, {
                          dampingNsM: Math.max(0, Number(e.target.value) || 0),
                        })
                      }
                      className="w-full rounded border border-[#c5c3b6] px-1 py-0.5 font-mono"
                    />
                  </label>
                  <label>
                    <span className="text-[9.5px] text-[#5a626a]">预紧力 N</span>
                    <input
                      type="number"
                      step={0.5}
                      value={sp.preloadN ?? 0}
                      onChange={(e) =>
                        patchSpring(sp.id, { preloadN: Number(e.target.value) || 0 })
                      }
                      className="w-full rounded border border-[#c5c3b6] px-1 py-0.5 font-mono"
                    />
                  </label>
                </div>
                <div className="grid grid-cols-2 gap-1">
                  <select
                    value={sp.mode ?? 'both'}
                    onChange={(e) =>
                      patchSpring(sp.id, { mode: e.target.value as SimSpringMode })
                    }
                    className="rounded border border-[#c5c3b6] bg-[#fafaf6] px-1 py-0.5"
                  >
                    <option value="both">拉压双向弹簧</option>
                    <option value="tension_only">仅受拉 (皮筋/拉索)</option>
                    <option value="compression_only">仅受压 (缓冲垫)</option>
                  </select>
                  <input
                    type="number"
                    min={0.5}
                    step={1}
                    placeholder="原长 mm (自动)"
                    value={sp.restLengthMm ?? ''}
                    onChange={(e) => {
                      const raw = e.target.value.trim();
                      patchSpring(sp.id, {
                        restLengthMm: raw ? Math.max(0.5, Number(raw) || 10) : undefined,
                      });
                    }}
                    className="rounded border border-[#c5c3b6] px-1 py-0.5 font-mono"
                  />
                </div>
              </div>
            );
          })}
        </div>
      </details>

      {/* Per-Part Physical Material (Density, Friction, Restitution) */}
      <details className="rounded border border-[#d9ded6] bg-[#fafbf8] p-2 text-[11px]">
        <summary className="cursor-pointer font-semibold text-[#31483e]">
          零件物理材质（密度/摩擦/弹性）
          {Object.keys(partMaterials).length > 0 ? ` · ${Object.keys(partMaterials).length} 件自定义` : ''}
        </summary>
        <fieldset disabled={locked} className="pt-1.5 space-y-1.5 disabled:opacity-60">
          {locked && <p className="text-[10px] text-amber-800">复位后可修改刚体质量密度与接触摩擦。</p>}
          <div className="grid grid-cols-2 gap-1">
            <select
              aria-label="材质目标零件"
              value={activeMatPartId}
              onChange={(e) => setMatTargetId(e.target.value)}
              className="rounded border border-[#c5c3b6] bg-white px-1 py-0.5 font-semibold"
            >
              {solidParts.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
            <select
              aria-label="零件物理材料预设"
              value={curMat?.preset ?? 'polymer'}
              onChange={(e) => {
                const key = e.target.value;
                if (key === 'default_pla') {
                  applyPartMaterial(activeMatPartId, null);
                  return;
                }
                const m = ENGINEERING_MATERIALS[key];
                if (m) {
                  applyPartMaterial(activeMatPartId, {
                    preset: key,
                    densityGcm3: m.densityGcm3 ?? 1.25,
                    friction: m.friction ?? 0.45,
                    restitution: m.restitution ?? 0.1,
                  });
                } else {
                  applyPartMaterial(activeMatPartId, { preset: 'custom' });
                }
              }}
              className="rounded border border-[#c5c3b6] bg-white px-1 py-0.5"
            >
              <option value="default_pla">默认 PLA (1.25 g/cm³)</option>
              {Object.entries(ENGINEERING_MATERIALS).map(([k, m]) => (
                <option key={k} value={k}>
                  {m.name.split(' (')[0]} ({m.densityGcm3} g/cm³)
                </option>
              ))}
              <option value="custom">自定义密度/摩擦</option>
            </select>
          </div>
          {curMat && (
            <div className="grid grid-cols-3 gap-1 text-[10px]">
              <label>
                <span>密度 g/cm³</span>
                <input
                  type="number"
                  min={0.05}
                  max={25}
                  step={0.05}
                  value={curMat.densityGcm3}
                  onChange={(e) =>
                    applyPartMaterial(activeMatPartId, {
                      preset: 'custom',
                      densityGcm3: Math.max(0.05, Number(e.target.value) || 1.25),
                    })
                  }
                  className="w-full rounded border border-[#c5c3b6] bg-white px-1 py-0.5 font-mono"
                />
              </label>
              <label>
                <span>摩擦系数 μ</span>
                <input
                  type="number"
                  min={0}
                  max={5}
                  step={0.05}
                  value={curMat.friction}
                  onChange={(e) =>
                    applyPartMaterial(activeMatPartId, {
                      preset: 'custom',
                      friction: Math.max(0, Number(e.target.value) || 0),
                    })
                  }
                  className="w-full rounded border border-[#c5c3b6] bg-white px-1 py-0.5 font-mono"
                />
              </label>
              <label>
                <span>恢复系数 e</span>
                <input
                  type="number"
                  min={0}
                  max={1}
                  step={0.05}
                  value={curMat.restitution}
                  onChange={(e) =>
                    applyPartMaterial(activeMatPartId, {
                      preset: 'custom',
                      restitution: Math.min(1, Math.max(0, Number(e.target.value) || 0)),
                    })
                  }
                  className="w-full rounded border border-[#c5c3b6] bg-white px-1 py-0.5 font-mono"
                />
              </label>
            </div>
          )}
        </fieldset>
      </details>
    </div>
  );
};
