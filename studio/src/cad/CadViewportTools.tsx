import { useState } from 'react';

export type ViewAxis = 'x' | 'y' | 'z';
export type CadGuide = { axis: 'x' | 'y'; at: number };
export type CadSection = { axis: ViewAxis; at: number; flip: boolean };
const numberStyle = 'w-20 rounded border border-slate-700 bg-slate-900 px-2 py-1';
const buttonStyle = 'rounded border border-slate-700 px-2 py-1.5 hover:bg-slate-800 disabled:opacity-40';

export function CadViewportTools({ section, onSection, guides, onGuides, onAlign, onMove, canMove, measuredPoint }: {
  section: CadSection | null;
  onSection: (section: CadSection | null) => void;
  guides: CadGuide[];
  onGuides: (guides: CadGuide[]) => void;
  onAlign: (guide: CadGuide) => void;
  onMove: (axis: ViewAxis, delta: number) => void;
  canMove: boolean;
  measuredPoint?: { x: number; y: number };
}) {
  const [guideAxis, setGuideAxis] = useState<CadGuide['axis']>('x');
  const [guideAt, setGuideAt] = useState('0');
  const [moveAxis, setMoveAxis] = useState<ViewAxis>('x');
  const [moveBy, setMoveBy] = useState('10');
  const addGuide = (at: number) => {
    if (!Number.isFinite(at) || guides.length >= 24 || guides.some((guide) => guide.axis === guideAxis && guide.at === at)) return;
    onGuides([...guides, { axis: guideAxis, at }]);
  };
  return <section aria-label="建模辅助" className="mb-3 space-y-3 rounded-xl border border-violet-500/50 bg-slate-950 p-3 text-xs text-slate-200">
    <h2 className="font-semibold text-violet-200">建模辅助</h2>
    <div className="space-y-2">
      <label className="flex items-center gap-2"><input type="checkbox" checked={!!section}
        onChange={(event) => onSection(event.target.checked ? { axis: 'z', at: 5, flip: false } : null)} />剖切视图</label>
      {section && <>
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-1">轴
            <select aria-label="剖切轴" value={section.axis} onChange={(event) => onSection({ ...section, axis: event.target.value as ViewAxis })}
              className="rounded border border-slate-700 bg-slate-900 p-1">
              <option value="x">X</option><option value="y">Y</option><option value="z">Z</option>
            </select>
          </label>
          <label className="flex items-center gap-1">位置
            <input aria-label="剖切位置（mm）" type="number" step="any" defaultValue={section.at}
              onChange={(event) => {
                const at = event.currentTarget.valueAsNumber;
                if (Number.isFinite(at)) onSection({ ...section, at });
              }} className={numberStyle} /> mm
          </label>
        </div>
        <label className="flex items-center gap-2"><input type="checkbox" checked={section.flip}
          onChange={(event) => onSection({ ...section, flip: event.target.checked })} />反转保留侧</label>
        <p className="text-slate-400">剖切用于查看内部。导出使用完整模型。</p>
      </>}
    </div>
    <form className="space-y-2 border-t border-slate-800 pt-2" onSubmit={(event) => {
      event.preventDefault();
      if (guideAt.trim()) addGuide(Number(guideAt));
    }}>
      <h3 className="font-semibold">工作平面辅助线</h3>
      <div className="flex flex-wrap items-center gap-2">
        <select aria-label="辅助线坐标轴" value={guideAxis} onChange={(event) => setGuideAxis(event.target.value as CadGuide['axis'])}
          className="rounded border border-slate-700 bg-slate-900 p-1">
          <option value="x">X 固定</option><option value="y">Y 固定</option>
        </select>
        <input aria-label="辅助线坐标（mm）" type="number" required step="any" value={guideAt}
          onChange={(event) => setGuideAt(event.target.value)} className={numberStyle} />
        <button className={buttonStyle} disabled={guides.length >= 24}>添加</button>
      </div>
      {measuredPoint && <button type="button" className={buttonStyle} onClick={() => addGuide(Number(measuredPoint[guideAxis].toFixed(3)))}>
        从测点添加
      </button>}
      <ul className="space-y-1" data-testid="cad-guides">{guides.map((guide, index) => (
        <li key={`${guide.axis}:${guide.at}`} className="flex flex-wrap items-center gap-1">
          <span className="min-w-16 font-mono">{guide.axis.toUpperCase()} {guide.at} mm</span>
          <button type="button" className={buttonStyle} disabled={!canMove} onClick={() => onAlign(guide)}>对齐零件</button>
          <button type="button" aria-label={`删除辅助线 ${index + 1}`} className={buttonStyle}
            onClick={() => onGuides(guides.filter((_, i) => i !== index))}>删除</button>
        </li>
      ))}</ul>
    </form>
    <form className="space-y-2 border-t border-slate-800 pt-2" onSubmit={(event) => {
      event.preventDefault();
      const delta = Number(moveBy);
      if (canMove && moveBy.trim() && Number.isFinite(delta) && delta !== 0) onMove(moveAxis, delta);
    }}>
      <h3 className="font-semibold">轴向精确移动</h3>
      <div className="flex flex-wrap items-center gap-2">
        <select aria-label="移动轴" value={moveAxis} onChange={(event) => setMoveAxis(event.target.value as ViewAxis)}
          className="rounded border border-slate-700 bg-slate-900 p-1">
          <option value="x">X</option><option value="y">Y</option><option value="z">Z</option>
        </select>
        <input aria-label="位移（mm）" type="number" required step="any" value={moveBy}
          onChange={(event) => setMoveBy(event.target.value)} className={numberStyle} />
        <button className={buttonStyle} disabled={!canMove}>移动零件</button>
      </div>
      <p className="text-slate-400">先选中独立零件，再输入相对于当前位置的位移。</p>
    </form>
  </section>;
}
