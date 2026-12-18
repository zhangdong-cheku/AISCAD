import { CAD_MEASUREMENTS, cadCoordinates, measurementResult, type CadMeasurement, type SurfacePick } from './cadInspection';

export interface MeasurementDraft {
  kind: CadMeasurement;
  snap: boolean;
  picks: SurfacePick[];
}

export function CadMeasurementPanel({ draft, onChange, onClose }: {
  draft: MeasurementDraft;
  onChange: (draft: MeasurementDraft) => void;
  onClose: () => void;
}) {
  const { kind, snap, picks } = draft;
  const { count, hint } = CAD_MEASUREMENTS[kind];
  const result = measurementResult(kind, picks);
  return <section aria-label="测量工具" className="mb-3 rounded-xl border border-amber-500/50 bg-slate-950 p-3 space-y-2 text-xs text-slate-100">
    <h2 className="font-semibold text-amber-300">测量工具</h2>
    <label className="block">测量类型
      <select className="mt-1 block w-full rounded border border-slate-700 bg-slate-900 px-2 py-1" value={kind} onChange={(event) => {
        const next = event.target.value as CadMeasurement;
        onChange({ kind: next, picks: [], snap: next !== 'planes' });
      }}>
        {Object.entries(CAD_MEASUREMENTS).map(([value, tool]) => <option key={value} value={value}>{tool.label}</option>)}
      </select>
    </label>
    {kind !== 'planes' && <label className="flex items-center gap-2"><input type="checkbox" checked={snap}
      onChange={(event) => onChange({ ...draft, snap: event.target.checked })} />
      {kind === 'circle' ? '吸附网格顶点' : '吸附顶点、边中点和边线'}
    </label>}
    <p className="text-slate-400">{hint}</p>
    <ol className="space-y-1 text-[11px] text-slate-300">{picks.map(({ point }, index) =>
      <li key={index}>{index + 1}. {cadCoordinates(point)} mm</li>)}</ol>
    <output aria-live="polite" data-testid="cad-measurement-result" className="block rounded-lg bg-slate-900 p-2 text-amber-200">
      {result ?? `已选 ${picks.length} / ${count} 点`}
    </output>
    <div className="flex gap-2">
      <button type="button" disabled={!picks.length} onClick={() => onChange({ ...draft, picks: [] })}
        className="rounded-lg border border-slate-700 px-2 py-1.5 disabled:opacity-40">清除测点</button>
      <button type="button" onClick={onClose} className="rounded-lg border border-slate-700 px-2 py-1.5">结束测量</button>
    </div>
  </section>;
}
