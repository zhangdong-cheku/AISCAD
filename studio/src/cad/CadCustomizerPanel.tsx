import React, { useMemo, useState } from 'react';
import { BookmarkPlus, Play, RotateCcw, SlidersHorizontal, Trash2 } from 'lucide-react';
import { type CustomizerParam } from './scadCustomizer';
import { type ScadzCustomizerPreset } from './scadzProject';

interface CadCustomizerPanelProps {
  params: CustomizerParam[];
  presets: ScadzCustomizerPreset[];
  autoPreview: boolean;
  onToggleAutoPreview: (v: boolean) => void;
  onChangeParam: (name: string, value: string | number | boolean) => void;
  onSavePreset: (name: string) => void;
  onApplyPreset: (preset: ScadzCustomizerPreset) => void;
  onDeletePreset: (name: string) => void;
  onRenderNow: () => void;
}

export const CadCustomizerPanel: React.FC<CadCustomizerPanelProps> = ({
  params,
  presets,
  autoPreview,
  onToggleAutoPreview,
  onChangeParam,
  onSavePreset,
  onApplyPreset,
  onDeletePreset,
  onRenderNow,
}) => {
  const [presetName, setPresetName] = useState('');
  const [selectedPreset, setSelectedPreset] = useState('');

  const grouped = useMemo(() => {
    const map = new Map<string, CustomizerParam[]>();
    for (const p of params) {
      const list = map.get(p.group) ?? [];
      list.push(p);
      map.set(p.group, list);
    }
    return [...map.entries()];
  }, [params]);

  return (
    <div className="space-y-2.5 text-xs text-scad-ink">
      <div className="flex items-center justify-between gap-1 pb-1 border-b border-scad-border">
        <span className="inline-flex items-center gap-1.5 font-bold text-scad-ink">
          <SlidersHorizontal className="w-3.5 h-3.5 text-amber-700" />
          参数定制器 (Customizer)
        </span>
        <label className="inline-flex items-center gap-1 text-[11px] text-scad-muted cursor-pointer select-none">
          <input
            type="checkbox"
            checked={autoPreview}
            onChange={(e) => onToggleAutoPreview(e.target.checked)}
            className="accent-amber-600"
          />
          自动预览
        </label>
      </div>

      {/* Presets bar (just like OpenSCAD Customizer presets) */}
      <div className="rounded border border-scad-border bg-scad-panel-alt p-2 space-y-1.5">
        <div className="text-[10.5px] font-semibold text-scad-muted">参数预设（随 .scadz 工程保存）</div>
        <div className="flex items-center gap-1">
          <select
            value={selectedPreset}
            onChange={(e) => {
              const name = e.target.value;
              setSelectedPreset(name);
              const found = presets.find((p) => p.name === name);
              if (found) onApplyPreset(found);
            }}
            className="flex-1 min-w-0 rounded border border-scad-border bg-white px-1.5 py-1 text-[11px] text-scad-ink focus:border-amber-600 focus:outline-none"
          >
            <option value="">选择预设 ({presets.length})…</option>
            {presets.map((p) => (
              <option key={p.name} value={p.name}>
                {p.name}
              </option>
            ))}
          </select>
          {selectedPreset && (
            <button
              type="button"
              onClick={() => {
                onDeletePreset(selectedPreset);
                setSelectedPreset('');
              }}
              title="删除此预设"
              className="p-1 rounded border border-scad-border bg-white hover:bg-rose-50 text-rose-600"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
        <div className="flex items-center gap-1">
          <input
            type="text"
            value={presetName}
            onChange={(e) => setPresetName(e.target.value)}
            placeholder="新预设名称…"
            className="flex-1 min-w-0 rounded border border-scad-border bg-white px-2 py-1 text-[11px] text-scad-ink focus:border-amber-600 focus:outline-none"
          />
          <button
            type="button"
            disabled={!presetName.trim() || params.length === 0}
            onClick={() => {
              const clean = presetName.trim();
              if (!clean) return;
              onSavePreset(clean);
              setSelectedPreset(clean);
              setPresetName('');
            }}
            className="px-2 py-1 rounded border border-scad-border bg-white hover:bg-amber-50 text-[11px] font-semibold text-scad-ink disabled:opacity-40 inline-flex items-center gap-1"
          >
            <BookmarkPlus className="w-3 h-3 text-amber-700" />
            保存
          </button>
        </div>
      </div>

      {params.length === 0 ? (
        <div className="rounded border border-dashed border-scad-border bg-scad-panel-alt p-3 text-[11px] text-scad-muted space-y-1.5">
          <div className="font-semibold text-scad-ink">未检测到顶层可定制变量</div>
          <p className="leading-relaxed">
            在左侧 OpenSCAD 脚本顶部声明变量即可自动生成滑块与下拉框，完全兼容 OpenSCAD Customizer 语法：
          </p>
          <pre className="rounded bg-white border border-scad-border p-1.5 font-mono text-[10px] text-slate-700 overflow-x-auto">{`/* [基本尺寸] */
width = 40; // [10:1:120]
height = 18; // [5:0.5:80]
has_hole = true;`}</pre>
        </div>
      ) : (
        <div className="space-y-2">
          {grouped.map(([group, items]) => (
            <details
              key={group}
              open
              className="rounded border border-scad-border bg-white overflow-hidden"
            >
              <summary className="cursor-pointer select-none px-2.5 py-1.5 bg-scad-panel-alt border-b border-scad-border text-[11px] font-bold text-scad-ink">
                {group} <span className="font-mono font-normal text-scad-muted">({items.length})</span>
              </summary>
              <div className="p-2.5 space-y-2.5">
                {items.map((param) => (
                  <div key={param.name} className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <label className="font-mono text-[11px] font-semibold text-scad-ink truncate" title={param.description || param.name}>
                        {param.name}
                      </label>
                      {param.type === 'slider' && (
                        <input
                          type="number"
                          value={Number(param.value)}
                          min={param.min}
                          max={param.max}
                          step={param.step ?? 1}
                          onChange={(e) => {
                            const v = Number(e.target.value);
                            if (Number.isFinite(v)) onChangeParam(param.name, v);
                          }}
                          className="w-20 rounded border border-scad-border bg-scad-panel-alt px-1.5 py-0.5 text-right font-mono text-[11px] text-scad-ink focus:border-amber-600 focus:outline-none"
                        />
                      )}
                    </div>
                    {param.description && (
                      <div className="text-[10px] text-scad-muted leading-tight">{param.description}</div>
                    )}
                    {param.type === 'slider' && (
                      <input
                        type="range"
                        min={param.min ?? 0}
                        max={param.max ?? 100}
                        step={param.step ?? 1}
                        value={Number(param.value)}
                        onChange={(e) => onChangeParam(param.name, Number(e.target.value))}
                        className="w-full accent-amber-600 h-1.5 cursor-pointer"
                      />
                    )}
                    {param.type === 'number' && (
                      <input
                        type="number"
                        step="any"
                        value={Number(param.value)}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          if (Number.isFinite(v)) onChangeParam(param.name, v);
                        }}
                        className="w-full rounded border border-scad-border bg-scad-panel-alt px-2 py-1 font-mono text-[11px] text-scad-ink focus:border-amber-600 focus:outline-none"
                      />
                    )}
                    {param.type === 'boolean' && (
                      <label className="inline-flex items-center gap-2 cursor-pointer text-[11px] text-scad-ink">
                        <input
                          type="checkbox"
                          checked={Boolean(param.value)}
                          onChange={(e) => onChangeParam(param.name, e.target.checked)}
                          className="accent-amber-600"
                        />
                        <span>{param.value ? 'true (启用)' : 'false (关闭)'}</span>
                      </label>
                    )}
                    {param.type === 'string' && (
                      <input
                        type="text"
                        value={String(param.value)}
                        onChange={(e) => onChangeParam(param.name, e.target.value)}
                        className="w-full rounded border border-scad-border bg-scad-panel-alt px-2 py-1 font-mono text-[11px] text-scad-ink focus:border-amber-600 focus:outline-none"
                      />
                    )}
                    {param.type === 'select' && (
                      <select
                        value={String(param.value)}
                        onChange={(e) => {
                          const found = param.options?.find((o) => String(o.value) === e.target.value);
                          onChangeParam(param.name, found ? found.value : e.target.value);
                        }}
                        className="w-full rounded border border-scad-border bg-scad-panel-alt px-2 py-1 text-[11px] text-scad-ink focus:border-amber-600 focus:outline-none"
                      >
                        {(param.options ?? []).map((opt) => (
                          <option key={String(opt.value)} value={String(opt.value)}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                ))}
              </div>
            </details>
          ))}

          <div className="flex gap-1.5">
            <button
              type="button"
              onClick={onRenderNow}
              className="flex-1 py-1.5 rounded border border-amber-600/50 bg-amber-500 hover:bg-amber-600 text-white font-semibold inline-flex items-center justify-center gap-1 shadow-sm"
            >
              <Play className="w-3 h-3" /> 立即预览 (F5)
            </button>
            <button
              type="button"
              onClick={() => {
                if (presets[0]) onApplyPreset(presets[0]);
              }}
              disabled={presets.length === 0}
              title="应用第一个预设"
              className="px-2 py-1.5 rounded border border-scad-border bg-white hover:bg-scad-panel-alt text-scad-ink disabled:opacity-40"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
