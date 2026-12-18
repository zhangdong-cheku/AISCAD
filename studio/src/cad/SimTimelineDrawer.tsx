import React, { useState } from 'react';
import { Clock, Plus, Trash2, X } from 'lucide-react';
import type {
  SimActuatorConfig,
  SimTimelineDef,
  SimTimelineTrack,
} from './simCase';
import {
  FALLBACK_SIM_TELEMETRY_STORE,
  useExternalStore,
  type ExternalStore,
  type SimLiveTelemetrySnapshot,
} from './viewportLiveStores';

export interface SimTimelineActuatorInfo {
  id: string;
  label: string;
  config: SimActuatorConfig | { kind: 'magnet' };
}

export interface SimTimelineDrawerProps {
  timeline: SimTimelineDef;
  actuators: readonly SimTimelineActuatorInfo[];
  simTimeSec?: number;
  telemetryStore?: ExternalStore<SimLiveTelemetrySnapshot>;
  onChangeTimeline: (next: SimTimelineDef, seekTimeSec?: number) => void;
  onClose: () => void;
}

export const SimTimelineDrawer: React.FC<SimTimelineDrawerProps> = React.memo(({
  timeline,
  actuators,
  simTimeSec: propSimTimeSec,
  telemetryStore,
  onChangeTimeline,
  onClose,
}) => {
  const liveSimTimeSec = useExternalStore(
    telemetryStore ?? FALLBACK_SIM_TELEMETRY_STORE,
    (s) => s.simTimeSec
  );
  const simTimeSec = telemetryStore ? liveSimTimeSec : (propSimTimeSec ?? 0);
  const [newKfTime, setNewKfTime] = useState<Record<string, string>>({});
  const [newKfVal, setNewKfVal] = useState<Record<string, string>>({});

  const duration = Math.max(0.5, timeline.durationSec);
  const playheadSec = timeline.loop ? simTimeSec % duration : Math.min(simTimeSec, duration);
  const progressPct = Math.min(100, Math.max(0, (playheadSec / duration) * 100));

  const updateTrack = (actuatorId: string, updater: (prev: SimTimelineTrack) => SimTimelineTrack) => {
    const existing = timeline.tracks.find((t) => t.actuatorId === actuatorId) ?? {
      actuatorId,
      keyframes: [],
    };
    const updated = updater(existing);
    const others = timeline.tracks.filter((t) => t.actuatorId !== actuatorId);
    const nextTracks = updated.keyframes.length > 0 ? [...others, updated] : others;
    onChangeTimeline({
      ...timeline,
      enabled: updated.keyframes.length > 0 || timeline.enabled,
      tracks: nextTracks,
    });
  };

  return (
    <div
      data-testid="sim-timeline-drawer"
      className="shrink-0 max-h-[28vh] overflow-auto border-t border-[#b5b3a6] bg-[#f7f6f0] px-3 py-2 text-xs text-[#1f2428] space-y-2"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-bold text-[#7a4f00] inline-flex items-center gap-1">
            <Clock className="w-3.5 h-3.5 text-amber-600" />
            时序关键帧
          </span>
          <label className="inline-flex items-center gap-1 cursor-pointer bg-white border border-[#cbc9bc] rounded px-2 py-0.5 font-semibold">
            <input
              type="checkbox"
              checked={timeline.enabled}
              onChange={(e) => onChangeTimeline({ ...timeline, enabled: e.target.checked })}
            />
            启用时序驱动
          </label>
          <label className="inline-flex items-center gap-1">
            <span>时长</span>
            <input
              type="number"
              min={0.5}
              max={120}
              step={0.5}
              value={timeline.durationSec}
              onChange={(e) =>
                onChangeTimeline({
                  ...timeline,
                  durationSec: Math.max(0.5, Number(e.target.value) || 4),
                })
              }
              className="w-14 rounded border border-[#c5c3b6] bg-white px-1.5 py-0.5 font-mono"
            />
            <span>s</span>
          </label>
          <label className="inline-flex items-center gap-1 cursor-pointer">
            <input
              type="checkbox"
              checked={timeline.loop}
              onChange={(e) => onChangeTimeline({ ...timeline, loop: e.target.checked })}
            />
            循环
          </label>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="p-1 rounded hover:bg-[#e8e7df] text-[#5a626a]"
          title="收起时间轴"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="flex items-center gap-2">
        <span className="font-mono text-[11px] text-[#5a626a] w-20 shrink-0">
          {playheadSec.toFixed(2)}s / {duration.toFixed(1)}s
        </span>
        <div
          role="progressbar"
          aria-valuenow={Number(playheadSec.toFixed(2))}
          aria-valuemin={0}
          aria-valuemax={duration}
          onClick={(e) => {
            const box = e.currentTarget.getBoundingClientRect();
            const ratio = Math.max(0, Math.min(1, (e.clientX - box.left) / Math.max(1, box.width)));
            const picked = (ratio * duration).toFixed(1);
            const next: Record<string, string> = {};
            for (const act of actuators) next[act.id] = picked;
            setNewKfTime(next);
          }}
          title="点击进度条可快速填入关键帧时间"
          className="relative flex-1 h-2.5 rounded-full bg-[#e6e5dc] border border-[#cbc9bc] overflow-hidden cursor-pointer"
        >
          <div
            className="h-full bg-amber-500 transition-[width] duration-75"
            style={{ width: `${progressPct}%` }}
          />
        </div>
      </div>

      {actuators.length === 0 ? (
        <div className="text-[11px] text-[#7a786b] py-1">
          场景中尚无驱动器，从仿真元件库插入电机或舵机即可编排关键帧。
        </div>
      ) : (
        <div className="max-h-36 overflow-y-auto space-y-1.5 pr-1">
          {actuators.map((act) => {
            const track = timeline.tracks.find((t) => t.actuatorId === act.id);
            const kfs = track?.keyframes ?? [];
            const magnet = act.config.kind === 'magnet';
            const unit = magnet ? '开关' : act.config.kind === 'servo' ? '°' : 'RPM';
            const defaultVal =
              act.config.kind === 'servo'
                ? act.config.targetDeg
                : act.config.kind === 'motor'
                  ? act.config.targetRpm
                  : 0;
            const timeInput = newKfTime[act.id] ?? playheadSec.toFixed(1);
            const valInput = newKfVal[act.id] ?? String(defaultVal);

            return (
              <div
                key={act.id}
                className="flex flex-wrap items-center gap-1.5 rounded border border-[#d4d2c5] bg-white px-2 py-1 text-[11px]"
              >
                <span className="font-semibold text-[#1f2428] w-32 truncate" title={act.label}>
                  {act.label}
                </span>

                <div className="flex-1 flex flex-wrap items-center gap-1 min-w-[160px]">
                  {kfs.length === 0 && (
                    <span className="text-[#9ca3af] text-[10px]">无关键帧（保持设定值）</span>
                  )}
                  {kfs.map((kf, idx) => (
                    <span
                      key={`${kf.timeSec}_${idx}`}
                      className="inline-flex items-center gap-1 rounded bg-[#fff8dc] border border-[#dfc56b] px-1.5 py-0.5 font-mono text-[10px]"
                    >
                      <span>
                        {kf.timeSec}s →{' '}
                        <b>{magnet ? (kf.value >= 0.5 ? '通电' : '断电') : kf.value + unit}</b>
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          updateTrack(act.id, (prev) => ({
                            ...prev,
                            keyframes: prev.keyframes.filter((_, i) => i !== idx),
                          }))
                        }
                        className="text-rose-600 hover:text-rose-800"
                        title="删除关键帧"
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>

                <div className="inline-flex items-center gap-1 shrink-0">
                  <input
                    type="number"
                    min={0}
                    max={duration}
                    step={0.2}
                    value={timeInput}
                    onChange={(e) => setNewKfTime((p) => ({ ...p, [act.id]: e.target.value }))}
                    className="w-12 rounded border border-[#c5c3b6] px-1 py-0.5 font-mono text-[10px]"
                    title="关键帧时间 (秒)"
                  />
                  <span>s</span>
                  <input
                    type="number"
                    min={magnet ? 0 : undefined}
                    max={magnet ? 1 : undefined}
                    step={magnet ? 1 : act.config.kind === 'servo' ? 5 : 10}
                    value={valInput}
                    onChange={(e) => setNewKfVal((p) => ({ ...p, [act.id]: e.target.value }))}
                    className="w-14 rounded border border-[#c5c3b6] px-1 py-0.5 font-mono text-[10px]"
                    title={`目标值 (${unit})`}
                  />
                  <span>{unit}</span>
                  <button
                    type="button"
                    onClick={() => {
                      const t = Math.max(0, Math.min(duration, Number(timeInput) || 0));
                      const v = magnet ? Number(Number(valInput) >= 0.5) : Number(valInput) || 0;
                      updateTrack(act.id, (prev) => {
                        const filtered = prev.keyframes.filter(
                          (k) => Math.abs(k.timeSec - t) > 0.02
                        );
                        return {
                          ...prev,
                          keyframes: [...filtered, { timeSec: Number(t.toFixed(2)), value: v }].sort(
                            (a, b) => a.timeSec - b.timeSec
                          ),
                        };
                      });
                    }}
                    className="px-1.5 py-0.5 rounded bg-amber-500 hover:bg-amber-600 text-white font-semibold inline-flex items-center gap-0.5"
                    title="添加或更新关键帧"
                  >
                    <Plus className="w-3 h-3" /> 帧
                  </button>
                  {kfs.length > 0 && (
                    <button
                      type="button"
                      onClick={() => updateTrack(act.id, (prev) => ({ ...prev, keyframes: [] }))}
                      className="p-0.5 rounded hover:bg-rose-100 text-rose-600"
                      title="清空该轴关键帧"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
});
