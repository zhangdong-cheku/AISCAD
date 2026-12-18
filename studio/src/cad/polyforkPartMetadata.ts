import type { ScadPartFile } from './scadLibrary';
import { POLYFORK_LIBRARY_CLASSES } from './cadCatalog';

const prefix = '// @polyfork-cad ';

/** Store library metadata alongside SCAD so saved projects retain classification and credit. */
export function persistPolyforkPart(part: ScadPartFile): ScadPartFile {
  const { source, ...metadata } = part;
  const clean = source.startsWith(prefix) ? source.slice(source.indexOf('\n') + 1) : source;
  return { ...part, source: `${prefix}${JSON.stringify(metadata)}\n${clean}` };
}

export function restorePolyforkPart(file: { file: string; source: string }): ScadPartFile | null {
  if (!file.source.startsWith(prefix)) return null;
  try {
    const meta = JSON.parse(file.source.split('\n', 1)[0].slice(prefix.length));
    if (meta.file !== file.file || !/^pf_[a-zA-Z0-9_]+\.scad$/.test(file.file)
      || typeof meta.label !== 'string' || !POLYFORK_LIBRARY_CLASSES.some(c => c.id !== 'all' && c.id === meta.polyforkClass)) return null;
    const restored: ScadPartFile = { file: file.file, source: file.source, label: meta.label,
      libraryPack: 'polyfork', polyforkClass: meta.polyforkClass };
    for (const field of ['summary', 'credit', 'dimsHint', 'polyforkKit'] as const) {
      if (meta[field] !== undefined) {
        if (typeof meta[field] !== 'string') return null;
        restored[field] = meta[field];
      }
    }
    for (const field of ['triangles', 'defaultZ'] as const) {
      if (meta[field] !== undefined) {
        if (!Number.isFinite(meta[field]) || (field === 'triangles' && meta[field] < 0)) return null;
        restored[field] = meta[field];
      }
    }
    if (meta.category !== undefined) {
      if (!['mcu', 'actuator', 'sensor', 'mech', 'struct', 'hole', 'drive', 'hardware', 'imported', 'enclosure', 'wiring', 'interface'].includes(meta.category)) return null;
      restored.category = meta.category;
    }
    if (meta.icon !== undefined) {
      if (!['cpu', 'servo', 'sensor', 'rounded-box', 'plate', 'bracket', 'tube', 'standoff', 'washer', 'foot', 'hole-cylinder', 'slot', 'gear', 'bearing', 'fastener', 'code'].includes(meta.icon)) return null;
      restored.icon = meta.icon;
    }
    if (meta.hole !== undefined) {
      if (typeof meta.hole !== 'boolean') return null;
      restored.hole = meta.hole;
    }
    return restored;
  } catch { return null; }
}
