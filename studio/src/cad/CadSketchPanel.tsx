import { useState } from 'react';
import { ArrowUpDown, Circle, Square, X } from 'lucide-react';
import { type readSketchPlacement, type SketchShape, sketchDimension } from './sketchModel';

export type CadSketchTool = 'select' | SketchShape | 'pull';

const control = 'rounded-lg border border-slate-700 bg-slate-900 px-2 py-1.5 hover:bg-slate-800 disabled:opacity-40 aria-pressed:border-sky-400 aria-pressed:text-sky-300';

export function CadSketchPanel({ tool, onTool, onClose, selection, onUpdate, grid, onGrid, feedback }: {
  tool: CadSketchTool;
  onTool: (tool: CadSketchTool) => void;
  onClose: () => void;
  selection: { label: string; sketch: NonNullable<ReturnType<typeof readSketchPlacement>> } | null;
  onUpdate: (key: 'h' | 'wall', value: number) => void;
  grid: boolean;
  onGrid: (grid: boolean) => void;
  feedback: string;
}) {
  const [height, setHeight] = useState('');
  const [offset, setOffset] = useState('');
  const sketch = selection?.sketch;
  const help = tool === 'rectangle' ? '在工作平面点选两个对角。' : tool === 'circle' ? '在工作平面点选圆心，再点选圆周。' : tool === 'pull'
    ? '点击草图实体顶面，移动鼠标调整高度，再点击确认。' : '选择绘图工具，或点击已有草图实体调整尺寸。';
  const offsetMax = sketch ? sketchDimension(Math.min(sketch.w, sketch.d) / 2 - .001) : 0;
  return <section aria-label="草图建模" className="mb-3 space-y-2.5 rounded-xl border border-sky-500/50 bg-slate-950 p-3 text-xs text-slate-200">
    <div className="flex items-center justify-between">
      <h2 className="font-semibold text-sky-200">草图建模</h2>
      <button type="button" aria-label="关闭草图建模" onClick={onClose} className="rounded p-1 hover:bg-slate-800"><X className="size-3.5" /></button>
    </div>
    <div className="grid grid-cols-3 gap-1">
      {([{ id: 'rectangle', title: '矩形', Icon: Square }, { id: 'circle', title: '圆形', Icon: Circle },
        { id: 'pull', title: '推／拉', Icon: ArrowUpDown }] as const).map(({ id, title, Icon }) =>
        <button key={id} type="button" className={`${control} flex flex-col items-center gap-1`} aria-pressed={tool === id}
          onClick={() => onTool(tool === id ? 'select' : id)}><Icon className="size-3.5" />{title}</button>)}
    </div>
    <label className="flex items-center gap-2"><input type="checkbox" checked={grid} onChange={event => onGrid(event.target.checked)} />1 mm 网格吸附</label>
    <p className="text-slate-400">{help}</p>
    {feedback && <p className="font-mono text-sky-300" role="status">{feedback}</p>}
    {sketch && <div className="space-y-2 border-t border-slate-800 pt-2">
      <p>{selection.label} <span className="font-mono text-slate-400">{sketch.shape === 'circle' ? `⌀ ${sketch.w}` : `${sketch.w} × ${sketch.d}`} × {sketch.h} mm</span></p>
      <form className="flex flex-wrap items-center gap-1.5" onSubmit={event => {
        event.preventDefault();
        onUpdate('h', Number(height));
        setHeight('');
      }}>
        <label htmlFor="cad-sketch-height">设定高度</label>
        <input id="cad-sketch-height" className={`${control} w-16`} type="number" required min="0.1" max="1000" step="any"
          value={height} placeholder={String(sketch.h)} onChange={event => setHeight(event.target.value)} />
        <span>mm</span><button className={control}>应用</button>
      </form>
      <form className="flex flex-wrap items-center gap-1.5" onSubmit={event => {
        event.preventDefault();
        onUpdate('wall', Number(offset));
        setOffset('');
      }}>
        <label htmlFor="cad-sketch-offset">轮廓内偏移</label>
        <input id="cad-sketch-offset" className={`${control} w-16`} type="number" required min="0" max={offsetMax} step="any"
          value={offset} placeholder={String(sketch.wall)} onChange={event => setOffset(event.target.value)} />
        <span>mm</span><button className={control}>偏移</button>
      </form>
      <p className="text-slate-400">偏移量为边框厚度。输入 0 恢复实心。</p>
    </div>}
  </section>;
}
