export function matchesLibraryQuery(query: string, fields: Array<string | undefined>): boolean {
  const normalize = (value: string) => value.normalize('NFKC').toLowerCase().replace(/[_-]+/g, ' ');
  const text = normalize(fields.filter(Boolean).join(' '));
  return normalize(query).trim().split(/\s+/).filter(Boolean).every((word) => text.includes(word));
}
