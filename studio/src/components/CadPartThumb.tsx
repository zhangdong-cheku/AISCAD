import React, { useEffect, useMemo, useRef, useState } from 'react';
import { renderPartThumb } from './renderPartThumb';
import type { ScadPartFile } from '../cad/scadLibrary';
import { useThumbnailLookup } from './useThumbnail';

const primitiveDrawings: Record<string, React.ReactNode> = {
  'solid_sphere.scad': <><circle cx="20" cy="20" r="13" /><ellipse cx="20" cy="20" rx="6" ry="13" /><path d="M7 20c0 6 26 6 26 0" /></>,
  'solid_cylinder.scad': <><ellipse cx="20" cy="11" rx="11" ry="4" /><path d="M9 11v17a11 4 0 0 0 22 0V11" /></>,
  'solid_cone.scad': <><ellipse cx="20" cy="29" rx="13" ry="5" /><path d="M7 29 20 6 33 29" /></>,
  'solid_torus.scad': <><ellipse cx="20" cy="21" rx="16" ry="10" /><ellipse cx="20" cy="19" rx="7" ry="4" /></>,
  'solid_pyramid.scad': <path d="m20 5 15 22-15 8-15-8z M20 5v30" />,
};

function PartDrawing({ part }: { part: ScadPartFile }) {
  let detail: React.ReactNode;
  switch (part.icon) {
    case 'gear':
      detail = /rack/.test(part.file) ? <path d="M4 25h32v8H4z M5 25l2-6h4l2 6m2 0 2-6h4l2 6m2 0 2-6h4l2 6" />
        : <><path d="M17 4h6l1 4 3 1 4-2 4 4-2 4 1 3 4 1v5l-4 1-1 3 2 4-4 4-4-2-3 1-1 4h-6l-1-4-3-1-4 2-4-4 2-4-1-3-4-1v-5l4-1 1-3-2-4 4-4 4 2 3-1z" /><circle cx="20" cy="21.5" r="6" /></>;
      break;
    case 'bearing':
      detail = <><circle cx="20" cy="20" r="15" /><circle cx="20" cy="20" r="6" /><path d="M20 9h.01m0 22h.01M9 20h.01m22 0h.01M12 12h.01m16 0h.01M12 28h.01m16 0h.01" strokeWidth="3" /></>;
      break;
    case 'fastener':
      detail = /bolt|screw/.test(part.file) && !part.hole ? <path d="M7 17l4-5h6v16h-6l-4-5z M17 17h16v6H17m3 0 3-6m1 6 3-6m1 6 3-6" />
        : <><path d="M11 7h18l8 13-8 13H11L3 20z" /><circle cx="20" cy="20" r="7" /></>;
      break;
    case 'cpu':
      detail = <path d="M5 9h30v22H5z M13 14h12v12H13z M8 9V6m5 3V6m5 3V6m5 3V6m5 3V6m5 3V6M8 31v3m5-3v3m5-3v3m5-3v3m5-3v3m5-3v3 M30 16h2m-2 4h2m-2 4h2" />;
      break;
    case 'servo':
      detail = <><path d="M7 11h26v18H7z M7 16H3v8h4m26-8h4v8h-4M12 29v4h16v-4" /><circle cx="24" cy="20" r="5.5" /><path d="M14 20h4m11 0h2" /></>;
      break;
    case 'sensor':
      detail = <><rect x="4" y="11" width="32" height="18" rx="3" /><circle cx="12" cy="20" r="4" /><circle cx="28" cy="20" r="4" /><path d="M17 29v4m3-4v4m3-4v4" /></>;
      break;
    case 'rounded-box':
      detail = <><rect x="5" y="8" width="30" height="23" rx="5" /><path d="M6 24h28m-22-9h16" /></>;
      break;
    case 'plate':
      detail = <><path d="M4 12h32v16H4z M4 28v4h32v-4" /><circle cx="10" cy="17" r="1.5" /><circle cx="30" cy="17" r="1.5" /><circle cx="10" cy="23" r="1.5" /><circle cx="30" cy="23" r="1.5" /></>;
      break;
    case 'bracket':
      detail = <path d="M7 6h8v18h18v9H7z M11 13v4m0 3v3m9 5h4m3 0h2" />;
      break;
    case 'tube':
      detail = <><ellipse cx="20" cy="10" rx="12" ry="5" /><ellipse cx="20" cy="10" rx="7" ry="2.3" /><path d="M8 10v19a12 5 0 0 0 24 0V10" /></>;
      break;
    case 'standoff':
      detail = <><path d="m10 12 5-6h10l5 6-5 6H15z M10 12v16l5 6h10l5-6V12M15 18v16m10-16v16" /><ellipse cx="20" cy="12" rx="3.5" ry="2.2" /></>;
      break;
    case 'washer':
      detail = <><ellipse cx="20" cy="18" rx="15" ry="10" /><ellipse cx="20" cy="18" rx="6" ry="4" /><path d="M5 18v4a15 10 0 0 0 30 0v-4" /></>;
      break;
    case 'foot':
      detail = <path d="m6 30 4-15h20l4 15z M15 15V8h10v7M9 24h22M8 27h24" />;
      break;
    case 'hole-cylinder':
      detail = <><circle cx="20" cy="20" r="13" strokeDasharray="3 2" /><path d="M5 20h6m18 0h6M20 5v6m0 18v6m-3-15h6m-3-3v6" /></>;
      break;
    case 'slot':
      detail = <><rect x="4" y="13" width="32" height="14" rx="7" strokeDasharray="3 2" /><path d="M11 16v8m18-8v8M8 20h24" /></>;
      break;
    default:
      detail = primitiveDrawings[part.file] ?? <path d="m20 6 14 8v13l-14 8-14-8V14z M6 14l14 8 14-8m-14 8v13" />;
  }
  return <svg aria-hidden="true" width="54" height="54" viewBox="0 0 40 40" className={part.hole ? 'text-rose-300' : 'text-sky-300'}
    fill="none" stroke="currentColor" strokeWidth="1.45" strokeLinecap="round" strokeLinejoin="round">{detail}</svg>;
}

export function CadPartThumb({ part }: { part: ScadPartFile }) {
  const input = useMemo(() => [part.file, part.source], [part.file, part.source]);
  const { status, entry } = useThumbnailLookup('part', input);
  const [loaded, setLoaded] = useState('');
  const [imgFailed, setImgFailed] = useState(false);
  const hostRef = useRef<HTMLSpanElement>(null);
  const [visible, setVisible] = useState(false);
  const [live, setLive] = useState<string | null>(null);
  useEffect(() => {
    setImgFailed(false);
  }, [entry?.url]);
  useEffect(() => {
    const el = hostRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') { setVisible(true); return; }
    const io = new IntersectionObserver((items) => { if (items.some((i) => i.isIntersecting)) { setVisible(true); io.disconnect(); } });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  useEffect(() => {
    setLive(null);
    const needsFallback = status === 'missing' || (status === 'ready' && imgFailed);
    if (!needsFallback || !visible) return;
    let cancelled = false;
    void renderPartThumb({ file: part.file, source: part.source, hole: part.hole }).then((url) => { if (!cancelled) setLive(url); });
    return () => { cancelled = true; };
  }, [status, imgFailed, visible, part.file, part.source, part.hole]);
  return <span ref={hostRef} className="relative w-full h-20 rounded-lg overflow-hidden flex items-center justify-center bg-slate-800/40"
    data-testid={`cad-part-thumb-${part.file}`} data-render-mode={(entry && !imgFailed && loaded === entry.url) || live ? 'mesh' : 'icon'}>
    <PartDrawing part={part} />
    {(!entry || imgFailed) && live && <img src={live} alt="" className="absolute inset-0 w-full h-full object-contain" style={{ background: '#e7eef5' }} />}
    {entry && !imgFailed && <img src={entry.url} alt="" loading="lazy" decoding="async" onLoad={() => setLoaded(entry.url)} onError={() => { setLoaded(''); setImgFailed(true); }}
      className="absolute inset-0 w-full h-full object-contain" style={{ background: '#e7eef5', opacity: loaded === entry.url ? 1 : 0 }} />}
  </span>;
}
