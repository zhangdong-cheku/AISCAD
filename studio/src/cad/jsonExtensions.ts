const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export function sanitizeJsonValue(value: unknown, depth: number): unknown {
  if (value === null || typeof value === 'boolean') return value;
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined;
  if (typeof value === 'string') return value.length <= 32768 ? value : value.slice(0, 32768);
  if (depth <= 0) return undefined;
  if (Array.isArray(value)) {
    const out: unknown[] = [];
    for (const item of value.slice(0, 256)) {
      const cleaned = sanitizeJsonValue(item, depth - 1);
      if (cleaned !== undefined) out.push(cleaned);
    }
    return out;
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    let count = 0;
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (!k || k.length > 120 || FORBIDDEN_KEYS.has(k)) continue;
      const cleaned = sanitizeJsonValue(v, depth - 1);
      if (cleaned !== undefined) {
        out[k] = cleaned;
        if (++count >= 128) break;
      }
    }
    return out;
  }
  return undefined;
}

export function readExtensionsObject(
  raw: unknown,
  maxDepth = 6
): Record<string, unknown> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const cleaned = sanitizeJsonValue(raw, maxDepth) as Record<string, unknown> | undefined;
  return cleaned && Object.keys(cleaned).length > 0 ? cleaned : undefined;
}

export function readRecordArray(
  raw: unknown,
  maxItems = 128,
  maxDepth = 5
): Array<Record<string, unknown>> | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: Array<Record<string, unknown>> = [];
  for (const item of raw.slice(0, maxItems)) {
    const rec = readExtensionsObject(item, maxDepth);
    if (rec) out.push(rec);
  }
  return out.length > 0 ? out : undefined;
}
