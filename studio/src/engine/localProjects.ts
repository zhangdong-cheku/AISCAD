import {
  type CadExtraPartFile,
  type CadProjectDesign,
  type CadShape,
  type ScadPlacement,
  createEmptyCadDesign,
  normalizeCadDesign,
} from '../cad/model';
import { browserStorage, markDamagedStorage, writeStoredJson } from './browserStorage';

export const CAD_STORAGE_KEY = 'tinker-cad-design-v1';

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function hasStrings(value: Record<string, unknown>, keys: string[]): boolean {
  return keys.every((key) => typeof value[key] === 'string');
}

function hasFiniteNumbers(value: Record<string, unknown>, keys: string[]): boolean {
  return keys.every((key) => typeof value[key] === 'number' && Number.isFinite(value[key]));
}

function isStoredCadShape(value: unknown): value is CadShape {
  return isRecord(value) &&
    hasStrings(value, ['id', 'kind', 'name', 'color']) &&
    typeof value.id === 'string' && value.id.trim().length > 0 &&
    ['box', 'sphere', 'cylinder', 'cone', 'torus', 'pyramid'].includes(value.kind as string) &&
    typeof value.hole === 'boolean' &&
    hasFiniteNumbers(value, ['x', 'y', 'z', 'rx', 'ry', 'rz', 'w', 'd', 'h', 'r', 'r2']);
}

function isStoredScadPlacement(value: unknown): value is ScadPlacement {
  return isRecord(value) &&
    hasStrings(value, ['id', 'file', 'label', 'source', 'call']) &&
    typeof value.id === 'string' && value.id.trim().length > 0 &&
    typeof value.file === 'string' && value.file.trim().length > 0 &&
    typeof value.hole === 'boolean' && hasFiniteNumbers(value, ['x', 'y', 'z']) &&
    ['rx', 'ry', 'rz'].every((key) => value[key] === undefined ||
      (typeof value[key] === 'number' && Number.isFinite(value[key]))) &&
    (value.color === undefined || typeof value.color === 'string') &&
    (value.hidden === undefined || typeof value.hidden === 'boolean') &&
    (value.materialId === undefined || typeof value.materialId === 'string') &&
    (value.extensions === undefined || isRecord(value.extensions));
}

export function normalizeStoredCadDesign(raw: unknown, title: string): CadProjectDesign {
  const cad = normalizeCadDesign(raw, title);
  return {
    ...cad,
    shapes: cad.shapes.filter(isStoredCadShape),
    placements: cad.placements.filter(isStoredScadPlacement),
    parts: cad.parts.filter((value: unknown): value is CadExtraPartFile =>
      isRecord(value) && typeof value.file === 'string' && value.file.trim().length > 0 &&
      typeof value.source === 'string'),
  };
}

function hasStorage(): boolean {
  try { return Boolean(browserStorage()); } catch { return false; }
}

export function loadStoredCadDesign(fallbackTitle = '未命名 3D 设计'): CadProjectDesign {
  try {
    if (!hasStorage()) return createEmptyCadDesign(fallbackTitle);
    const raw = localStorage.getItem(CAD_STORAGE_KEY);
    if (!raw) return createEmptyCadDesign(fallbackTitle);
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed) || (!Array.isArray(parsed.placements) && !Array.isArray(parsed.shapes))) {
      markDamagedStorage(CAD_STORAGE_KEY);
      return createEmptyCadDesign(fallbackTitle);
    }
    return normalizeStoredCadDesign(parsed, fallbackTitle);
  } catch {
    markDamagedStorage(CAD_STORAGE_KEY);
    return createEmptyCadDesign(fallbackTitle);
  }
}

export function saveStoredCadDesign(design: CadProjectDesign): void {
  writeStoredJson(CAD_STORAGE_KEY, design);
}

export async function saveBlobToLocalFile(
  blob: Blob,
  suggestedName: string,
  description: string,
  mimeType: string,
  extensions: string[]
): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  const pickerHost = window as unknown as {
    showSaveFilePicker?: (opts: {
      suggestedName: string;
      types: Array<{ description: string; accept: Record<string, string[]> }>;
    }) => Promise<{
      createWritable: () => Promise<{
        write: (data: Blob) => Promise<void>;
        close: () => Promise<void>;
      }>;
    }>;
  };
  if (typeof pickerHost.showSaveFilePicker === 'function') {
    try {
      const handle = await pickerHost.showSaveFilePicker({
        suggestedName,
        types: [{ description, accept: { [mimeType]: extensions } }],
      });
      const writable = await handle.createWritable();
      await writable.write(blob);
      await writable.close();
      return true;
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return false;
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = suggestedName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 30000);
  return true;
}
