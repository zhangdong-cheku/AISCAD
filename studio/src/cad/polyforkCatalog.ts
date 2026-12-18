import type { PolyforkClassId } from './scadLibrary';

export interface PolyforkCatalogItem {
  id: string;
  title: string;
  zhLabel: string;
  class: PolyforkClassId;
  kit: string | null;
  triangles: number;
  remixable: boolean;
  hasRig: boolean;
  sizeM: { x: number; y: number; z: number };
  glb: string;
  page: string;
}

export interface PolyforkCatalogPayload {
  generatedAt: string;
  total: number;
  classCounts: Record<string, number>;
  kits: Array<{ id: string; title: string; status: string; parts: number }>;
  assets: PolyforkCatalogItem[];
}

const CLASSES = new Set(['prop', 'building', 'vehicle', 'character', 'animal', 'ultra', 'attachment', 'terrain', 'hand']);
const COLUMNS = ['id', 'title', 'class', 'kit', 'triangles', 'sizeM', 'remixable', 'hasRig'];

/** The compact offline format stores facts only; all remote URLs are derived from a validated ID. */
export function decodePolyforkCatalog(raw: unknown): PolyforkCatalogPayload {
  if (!raw || typeof raw !== 'object') throw new Error('Polyfork 目录格式错误');
  const payload = raw as Record<string, unknown>;
  if (!Array.isArray(payload.assets)) throw new Error('Polyfork 目录缺少资产列表');
  if (payload.schemaVersion != null && payload.schemaVersion !== 1 && payload.schemaVersion !== 2) throw new Error('不支持的 Polyfork 目录版本');
  if (payload.schemaVersion === 2 && JSON.stringify(payload.columns) !== JSON.stringify(COLUMNS)) throw new Error('Polyfork 目录字段顺序错误');
  const seen = new Set<string>();
  const classCounts: Record<string, number> = {};
  const assets = payload.assets.map((value: unknown) => {
    if (!value || typeof value !== 'object') throw new Error('Polyfork 资产行格式错误');
    const row = Array.isArray(value)
      ? Object.fromEntries(COLUMNS.map((key, i) => [key, value[i]]))
      : value as Record<string, unknown>;
    const id = String(row.id ?? '');
    const cls = String(row.class ?? '');
    if (!/^[a-z0-9][a-z0-9_-]*$/i.test(id) || seen.has(id) || !CLASSES.has(cls)) throw new Error('Polyfork 目录包含无效或重复资产');
    if (typeof row.title !== 'string' || !Number.isFinite(row.triangles) || Number(row.triangles) < 0) throw new Error('Polyfork 资产元数据无效');
    seen.add(id);
    classCounts[cls] = (classCounts[cls] || 0) + 1;
    const size = Array.isArray(row.sizeM)
      ? { x: row.sizeM[0], y: row.sizeM[1], z: row.sizeM[2] }
      : row.sizeM as { x: number; y: number; z: number };
    if (!size || ![size.x, size.y, size.z].every((n) => Number.isFinite(n) && n >= 0)) throw new Error('Polyfork 资产尺寸无效');
    return {
      id, title: row.title, zhLabel: typeof row.zhLabel === 'string' ? row.zhLabel : row.title,
      class: cls as PolyforkClassId, kit: typeof row.kit === 'string' ? row.kit : null,
      triangles: Number(row.triangles), remixable: Boolean(row.remixable), hasRig: Boolean(row.hasRig), sizeM: size,
      glb: `https://polyfork.dev/cdn/${id}.glb`, page: `https://polyfork.dev/asset/${id}`,
    };
  });
  if (payload.total !== assets.length) throw new Error('Polyfork 目录数量与清单不一致');
  const kits = Array.isArray(payload.kits) ? payload.kits.filter((k) => k && typeof k.id === 'string'
    && /^[a-z0-9][a-z0-9_-]*$/i.test(k.id) && typeof k.title === 'string'
    && typeof k.status === 'string' && Number.isFinite(k.parts) && k.parts >= 0) : [];
  return { generatedAt: String(payload.generatedAt || ''), total: assets.length, classCounts, kits, assets };
}
