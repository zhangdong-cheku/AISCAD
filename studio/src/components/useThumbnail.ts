import { useEffect, useMemo, useState } from 'react';
import { thumbnailKey } from '../engine/thumbnailKey';
import { getPublicBase } from '../engine/publicBase';

export interface ThumbnailEntry { url: string; triangles?: number; meshes?: number }
let manifestPromise: Promise<Record<string, ThumbnailEntry>> | undefined;
function manifest(): Promise<Record<string, ThumbnailEntry>> {
  const base = getPublicBase();
  if (!manifestPromise) manifestPromise = fetch(`${base}thumbnails/manifest.json`)
    .then(async (r): Promise<Record<string, ThumbnailEntry>> => {
      if (!r.ok) return {};
      const raw = (await r.json()) as Record<string, ThumbnailEntry>;
      const out: Record<string, ThumbnailEntry> = {};
      for (const [k, v] of Object.entries(raw)) {
        out[k] = v && typeof v.url === 'string' && v.url.startsWith('/')
          ? { ...v, url: `${base}${v.url.slice(1)}` }
          : v;
      }
      return out;
    }).catch(() => ({}));
  return manifestPromise;
}

export interface ThumbnailLookup {
  status: 'loading' | 'ready' | 'missing';
  entry?: ThumbnailEntry;
}

export function useThumbnailLookup(kind: 'circuit' | 'cad' | 'part', input: unknown): ThumbnailLookup {
  const key = useMemo(() => thumbnailKey(kind, input), [kind, input]);
  const [state, setState] = useState<{ key: string; entry?: ThumbnailEntry } | null>(null);
  useEffect(() => {
    let cancelled = false;
    void manifest().then((items) => {
      if (!cancelled) setState({ key, entry: items[key] });
    });
    return () => { cancelled = true; };
  }, [key]);
  if (!state || state.key !== key) return { status: 'loading' };
  return state.entry ? { status: 'ready', entry: state.entry } : { status: 'missing' };
}

export function useThumbnail(kind: 'circuit' | 'cad' | 'part', input: unknown) {
  return useThumbnailLookup(kind, input).entry;
}
