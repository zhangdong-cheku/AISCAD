import React, { useMemo } from 'react';
import { RefreshCw, SlidersHorizontal } from 'lucide-react';
import type { CustomizerParam } from './openScadCustomizer';

export const OpenScadCustomizerPanel: React.FC<{
  params: CustomizerParam[];
  autoPreview: boolean;
  onToggleAutoPreview: (next: boolean) => void;
  onChangeParam: (param: CustomizerParam, value: string | number | boolean) => void;
  onRenderNow: () => void;
  rendering: boolean;
}> = ({
  params,
  autoPreview,
  onToggleAutoPreview,
  onChangeParam,
  onRenderNow,
  rendering,
}) => {
  const groups = useMemo(() => {
    const map = new Map<string, CustomizerParam[]>();
    for (const p of params) {
      const list = map.get(p.group) ?? [];
      list.push(p);
      map.set(p.group, list);
    }
    return [...map.entries()];
  }, [params]);

  return (
    <div className="space-y-3 text-xs text-[#1f2428]">
      <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-[#d5d3c6]">
        <span className="inline-flex items-center gap-1.5 font-bold text-[#1f2428]">
          <SlidersHorizontal className="w-3.5 h-3.5 text-[#b47800]" />
          OpenSCAD 参数定制器
          <span className="px-1.5 py-0.2 rounded bg-[#e8e7df] border border-[#cbc9bc] text-[10px] font-mono text-[#5a626a]">
            {params.length}
          </span>
        </span>
        <button
          type="button"
          onClick={onRenderNow}
          disabled={rendering}
          title="按当前参数立即渲染 (F5)"
          className="px-2 py-0.5 rounded border border-[#c5a028] bg-[#fff5cc] hover:bg-[#ffe999] text-[#6b4700] font-semibold inline-flex items-center gap-1 disabled:opacity-50"
        >
          <RefreshCw className={`w-3 h-3 ${rendering ? 'animate-spin' : ''}`} />
          预览
        </button>
      </div>

      <label className="flex items-center justify-between gap-2 rounded border border-[#d5d3c6] bg-white px-2.5 py-1.5 cursor-pointer">
        <span className="text-[11px] font-medium text-[#374151]">调整参数后自动预览</span>
        <input
          type="checkbox"
          checked={autoPreview}
          onChange={(e) => onToggleAutoPreview(e.target.checked)}
          className="accent-[#c98a00]"
        />
      </label>

      {params.length === 0 ? (
        <div className="rounded border border-dashed border-[#c5c3b6] bg-white p-3.5 text-[11px] text-[#5a626a] space-y-2 leading-relaxed">
          <div className="font-semibold text-[#1f2428]">未检测到顶层可定制参数</div>
          <p>在左侧 OpenSCAD 脚本顶部声明变量即可自动生成滑块与下拉框，完全兼容官方 OpenSCAD Customizer 语法：</p>
          <pre className="rounded bg-[#fafaf5] border border-[#e0ded2] p-2 font-mono text-[10px] text-[#1f2428] overflow-x-auto">
{`/* [尺寸参数] */
width = 40; // [10:2:120]
holes = true;
shape = "hex"; // ["hex","round"]`}
          </pre>
        </div>
      ) : (
        <div className="space-y-2.5">
          {groups.map(([groupName, groupParams]) => (
            <details
              key={groupName}
              open
              className="rounded border border-[#cbc9bc] bg-white overflow-hidden"
            >
              <summary className="cursor-pointer select-none px-2.5 py-1.5 bg-[#f0efe7] border-b border-[#e0ded2] font-bold text-[11px] text-[#2c3137]">
                {groupName}
              </summary>
              <div className="p-2.5 space-y-2.5">
                {groupParams.map((param) => (
                  <div key={`${param.name}:${param.lineIndex}`} className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-semibold text-[11px] text-[#1f2428]">
                        {param.name}
                      </span>
                      {param.kind === 'range' && (
                        <span className="text-[10px] font-mono text-[#7c5800] bg-[#fff8dc] px-1.5 rounded border border-[#e8d58a]">
                          {String(param.value)}
                        </span>
                      )}
                    </div>
                    {param.description && (
                      <div className="text-[10px] text-[#646b73] leading-snug">
                        {param.description}
                      </div>
                    )}

                    {param.kind === 'range' && (
                      <div className="flex items-center gap-2">
                        <input
                          type="range"
                          min={param.min}
                          max={param.max}
                          step={param.step ?? 1}
                          value={Number(param.value)}
                          onChange={(e) => onChangeParam(param, Number(e.target.value))}
                          className="flex-1 accent-[#c98a00] h-1.5"
                        />
                        <input
                          type="number"
                          min={param.min}
                          max={param.max}
                          step={param.step ?? 1}
                          value={Number(param.value)}
                          onChange={(e) => onChangeParam(param, Number(e.target.value))}
                          className="w-16 rounded border border-[#c5c3b6] bg-[#fafaf6] px-1.5 py-0.5 text-[11px] font-mono text-[#1f2428]"
                        />
                      </div>
                    )}

                    {param.kind === 'number' && (
                      <input
                        type="number"
                        step="any"
                        value={Number(param.value)}
                        onChange={(e) => onChangeParam(param, Number(e.target.value))}
                        className="w-full rounded border border-[#c5c3b6] bg-[#fafaf6] px-2 py-1 text-[11px] font-mono text-[#1f2428] focus:border-[#c98a00] focus:outline-none"
                      />
                    )}

                    {param.kind === 'boolean' && (
                      <label className="inline-flex items-center gap-2 cursor-pointer text-[11px]">
                        <input
                          type="checkbox"
                          checked={Boolean(param.value)}
                          onChange={(e) => onChangeParam(param, e.target.checked)}
                          className="accent-[#c98a00]"
                        />
                        <span>{param.value ? 'true (启用)' : 'false (关闭)'}</span>
                      </label>
                    )}

                    {param.kind === 'string' && (
                      <input
                        type="text"
                        value={String(param.value)}
                        onChange={(e) => onChangeParam(param, e.target.value)}
                        className="w-full rounded border border-[#c5c3b6] bg-[#fafaf6] px-2 py-1 text-[11px] font-mono text-[#1f2428] focus:border-[#c98a00] focus:outline-none"
                      />
                    )}

                    {param.kind === 'select' && param.options && (
                      <select
                        value={String(param.value)}
                        onChange={(e) =>
                          onChangeParam(
                            param,
                            param.isStringValue ? e.target.value : Number(e.target.value)
                          )
                        }
                        className="w-full rounded border border-[#c5c3b6] bg-[#fafaf6] px-2 py-1 text-[11px] text-[#1f2428] focus:border-[#c98a00] focus:outline-none"
                      >
                        {param.options.map((opt) => (
                          <option key={opt.value} value={opt.value}>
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
        </div>
      )}
    </div>
  );
};
