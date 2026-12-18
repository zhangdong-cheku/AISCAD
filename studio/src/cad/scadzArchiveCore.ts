import { buildWokwiZipArchive, extractWokwiZipArchive, type ZipEntryInput } from '../engine/wokwiInterop';
import { normalizeStoredCadDesign } from '../engine/localProjects';
import { type CadProjectDesign, createEmptyCadDesign } from './model';
import { readExtensionsObject } from './jsonExtensions';
import type { ScadzSimArchiveFile } from './simulationSuite';
import { APP_VERSION } from './appVersion';

export const SCADZ_FORMAT_ID = 'openscad-green-scadz';
export const SCADZ_FORMAT_VERSION = 1;

export interface ScadzCustomizerPreset {
  name: string;
  values: Record<string, string | number | boolean>;
}

export interface ScadzManifest {
  format: string;
  version: number;
  title: string;
  savedAt: string;
  colorScheme?: string;
  projection?: 'perspective' | 'orthographic';
  customizerPresets?: ScadzCustomizerPreset[];
  generator?: string;
  /** Optional declared capabilities (e.g. `["assembly", "sim.rigid", "fem.strength", "sim.suite"]`). */
  capabilities?: string[];
  /** Preserved vendor / custom manifest extensions. */
  extensions?: Record<string, unknown>;
}

export interface ScadzBuildOptions {
  mainSource?: string;
  previewStl?: ArrayBuffer | null;
  colorScheme?: string;
  projection?: 'perspective' | 'orthographic';
  customizerPresets?: ScadzCustomizerPreset[];
  capabilities?: string[];
  extensions?: Record<string, unknown>;
  /** Optional auxiliary simulation files stored under `sim/` inside the `.scadz` archive. */
  simFiles?: ScadzSimArchiveFile[];
}

export interface ParsedScadzProject {
  design: CadProjectDesign;
  meta: ScadzManifest;
  previewStl: ArrayBuffer | null;
  /** Auxiliary simulation files found under `sim/` inside the `.scadz` archive. */
  simFiles?: ScadzSimArchiveFile[];
  sourceKind: 'scadz' | 'scad' | 'json';
}

/**
 * Packs the entire project (design JSON, main.scad, custom parts, optional preview STL,
 * and UI/customizer metadata) into a single `.scadz` archive file.
 */
export function buildScadzArchive(
  design: CadProjectDesign,
  options: ScadzBuildOptions = {}
): Uint8Array {
  const autoCaps: string[] = [];
  if (design.placements.length > 0) autoCaps.push('assembly');
  if (design.simCase) {
    autoCaps.push('sim.rigid');
    if (design.simCase.forces?.length) autoCaps.push('sim.forces');
    if (design.simCase.springs?.length) autoCaps.push('sim.springs');
  }
  if (design.femCase) autoCaps.push('fem.strength');
  if (design.simulations?.studies.length) autoCaps.push('sim.suite');
  if (design.materials && Object.keys(design.materials).length > 0) autoCaps.push('materials');
  const mergedCaps = options.capabilities?.length
    ? [...new Set(options.capabilities.filter((c) => typeof c === 'string' && c.trim()))]
    : undefined;
  const manifestExtensions = readExtensionsObject(options.extensions, 5);

  const manifest: ScadzManifest = {
    format: SCADZ_FORMAT_ID,
    version: SCADZ_FORMAT_VERSION,
    generator: `AISCAD ${APP_VERSION}`,
    title: design.title || '未命名设计',
    savedAt: new Date().toISOString(),
    ...(options.colorScheme ? { colorScheme: options.colorScheme } : {}),
    ...(options.projection ? { projection: options.projection } : {}),
    ...(options.customizerPresets?.length ? { customizerPresets: options.customizerPresets } : {}),
    ...(mergedCaps?.length ? { capabilities: mergedCaps } : autoCaps.length > 1 ? { capabilities: autoCaps } : {}),
    ...(manifestExtensions ? { extensions: manifestExtensions } : {}),
  };

  const mainScadSource = options.mainSource ?? design.script ?? '';
  const entries: ZipEntryInput[] = [
    { name: 'manifest.json', data: `${JSON.stringify(manifest, null, 2)}\n` },
    { name: 'design.json', data: `${JSON.stringify(design, null, 2)}\n` },
    {
      name: 'main.scad',
      data: mainScadSource.endsWith('\n') ? mainScadSource : `${mainScadSource}\n`,
    },
  ];

  const seenParts = new Set<string>();
  const addPart = (file: string, source: string) => {
    const clean = file.replace(/^\/+/, '').replace(/\\/g, '/');
    if (!clean || seenParts.has(clean.toLowerCase())) return;
    seenParts.add(clean.toLowerCase());
    entries.push({
      name: `parts/${clean}`,
      data: source.endsWith('\n') ? source : `${source}\n`,
    });
  };

  for (const part of design.parts) addPart(part.file, part.source);
  for (const placed of design.placements) addPart(placed.file, placed.source);

  if (options.simFiles?.length) {
    const seenSim = new Set<string>();
    for (const sf of options.simFiles) {
      const clean = sf.path.replace(/^\/+/, '').replace(/\\/g, '/').trim();
      if (
        !clean.toLowerCase().startsWith('sim/') ||
        clean.length <= 4 ||
        clean.includes('..') ||
        seenSim.has(clean.toLowerCase())
      ) {
        continue;
      }
      seenSim.add(clean.toLowerCase());
      entries.push({
        name: clean,
        data: sf.data,
      });
    }
  }

  if (options.previewStl && options.previewStl.byteLength >= 84) {
    entries.push({
      name: 'preview/preview.stl',
      data: new Uint8Array(options.previewStl),
    });
  }

  return buildWokwiZipArchive(entries);
}

function isZipSignature(bytes: Uint8Array): boolean {
  return bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
}

/**
 * Unpacks a single `.scadz` project file (and gracefully accepts `.scad` or legacy `.cad.json`).
 */
export async function parseScadzArchive(
  bytes: Uint8Array,
  fallbackTitle = '未命名设计'
): Promise<ParsedScadzProject> {
  const stem =
    fallbackTitle
      .replace(/\.scadz$/i, '')
      .replace(/\.cad\.json$/i, '')
      .replace(/\.json$/i, '')
      .replace(/\.scad$/i, '') || '未命名设计';

  if (isZipSignature(bytes)) {
    const entries = await extractWokwiZipArchive(bytes, {
      maxBytes: 32 * 1024 * 1024,
      maxEntries: 512,
    });
    const byName = new Map<string, (typeof entries)[number]>();
    for (const entry of entries) {
      const key = (entry.rawPath ?? entry.name).replace(/^\/+/, '').replace(/\\/g, '/').toLowerCase();
      byName.set(key, entry);
    }

    let meta: ScadzManifest = {
      format: SCADZ_FORMAT_ID,
      version: SCADZ_FORMAT_VERSION,
      title: stem,
      savedAt: new Date().toISOString(),
    };
    const manifestEntry = byName.get('manifest.json');
    if (manifestEntry?.content) {
      try {
        const parsed = JSON.parse(manifestEntry.content) as Partial<ScadzManifest>;
        const caps = Array.isArray(parsed.capabilities)
          ? parsed.capabilities.filter((c): c is string => typeof c === 'string' && c.trim().length > 0)
          : undefined;
        const ext = readExtensionsObject(parsed.extensions, 5);
        meta = {
          ...meta,
          ...parsed,
          title: typeof parsed.title === 'string' && parsed.title.trim() ? parsed.title : stem,
          ...(caps?.length ? { capabilities: caps } : { capabilities: undefined }),
          ...(ext ? { extensions: ext } : { extensions: undefined }),
        };
        if (!meta.capabilities) delete meta.capabilities;
        if (!meta.extensions) delete meta.extensions;
      } catch {
        // Keep default metadata
      }
    }

    let previewStl: ArrayBuffer | null = null;
    const previewEntry = byName.get('preview/preview.stl') ?? byName.get('preview.stl');
    if (previewEntry?.rawBytes && previewEntry.rawBytes.byteLength >= 84) {
      const raw = previewEntry.rawBytes;
      previewStl = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer;
    }

    const simFiles: ScadzSimArchiveFile[] = [];
    for (const entry of entries) {
      const rawPath = (entry.rawPath ?? entry.name).replace(/^\/+/, '').replace(/\\/g, '/');
      if (rawPath.toLowerCase().startsWith('sim/') && rawPath.length > 4 && !rawPath.endsWith('/')) {
        const bytesData = entry.rawBytes ?? new TextEncoder().encode(entry.content ?? '');
        simFiles.push({ path: rawPath, data: new Uint8Array(bytesData) });
      }
    }

    const designEntry = byName.get('design.json');
    if (designEntry?.content) {
      const parsed: unknown = JSON.parse(designEntry.content);
      const design = normalizeStoredCadDesign(parsed, meta.title || stem);
      return {
        design,
        meta,
        previewStl,
        ...(simFiles.length ? { simFiles } : {}),
        sourceKind: 'scadz',
      };
    }

    const mainEntry =
      byName.get('main.scad')?.content ??
      entries.find((e) => /\.scad$/i.test(e.name) && !(e.rawPath ?? e.name).toLowerCase().startsWith('parts/'))?.content ??
      entries.find((e) => /\.scad$/i.test(e.name))?.content;

    if (typeof mainEntry === 'string') {
      const parts = entries
        .filter((e) => (e.rawPath ?? e.name).toLowerCase().startsWith('parts/') && /\.scad$/i.test(e.name))
        .map((e) => ({
          file: (e.rawPath ?? e.name).replace(/^parts\//i, ''),
          source: e.content,
        }));
      const design: CadProjectDesign = {
        ...createEmptyCadDesign(meta.title || stem),
        parts,
        script: mainEntry.endsWith('\n') ? mainEntry : `${mainEntry}\n`,
      };
      return { design, meta, previewStl, sourceKind: 'scadz' };
    }

    throw new Error('该 .scadz 文件中未找到有效的工程数据 (design.json / main.scad)。');
  }

  const text = new TextDecoder('utf-8').decode(bytes);
  const trimmed = text.trim();
  if (trimmed.startsWith('{')) {
    try {
      const parsed: unknown = JSON.parse(trimmed);
      const rec = parsed as { shapes?: unknown; placements?: unknown; script?: unknown } | null;
      if (rec && typeof rec === 'object' && (Array.isArray(rec.shapes) || Array.isArray(rec.placements) || typeof rec.script === 'string')) {
        const design = normalizeStoredCadDesign(parsed, stem);
        return {
          design,
          meta: {
            format: SCADZ_FORMAT_ID,
            version: SCADZ_FORMAT_VERSION,
            title: design.title || stem,
            savedAt: new Date().toISOString(),
          },
          previewStl: null,
          sourceKind: 'json',
        };
      }
    } catch {
      // Fall through to .scad
    }
  }

  const normalized = text.endsWith('\n') ? text : `${text}\n`;
  return {
    design: {
      ...createEmptyCadDesign(stem),
      script: normalized,
    },
    meta: {
      format: SCADZ_FORMAT_ID,
      version: SCADZ_FORMAT_VERSION,
      title: stem,
      savedAt: new Date().toISOString(),
    },
    previewStl: null,
    sourceKind: 'scad',
  };
}
