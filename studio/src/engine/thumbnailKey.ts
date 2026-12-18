// Bump when the camera, artwork or rendering pipeline changes.
export const THUMBNAIL_VERSION = { circuit: 5, cad: 4, part: 4 } as const;
export function thumbnailKey(kind: 'circuit' | 'cad' | 'part', input: unknown): string {
  const source = JSON.stringify([THUMBNAIL_VERSION[kind], kind, input]);
  let a = 2166136261, b = 0x9e3779b9;
  for (let i = 0; i < source.length; i++) {
    a = Math.imul(a ^ source.charCodeAt(i), 16777619);
    b = Math.imul(b ^ source.charCodeAt(i), 2246822519);
  }
  return `${kind}-${(a >>> 0).toString(16)}${(b >>> 0).toString(16)}`;
}
