
const commentsOrString = /"(?:\\[\s\S]|[^"\\])*"|\/\*[\s\S]*?\*\/|\/\/[^\r\n]*/g;
const tokens = /"(?:\\[\s\S]|[^"\\])*"|\b(?:include|use)\s*<[^>\r\n]+>|[$A-Za-z_][$\w]*|[()[\]{},]/g;
const identifier = /^[$A-Za-z_][$\w]*$/;

// Shared by the converter, archive writer and per-part preview renderer.
export const SCAD_COMPONENT_HEADER = '// @scadz-component';

export function stripScadComments(source: string): string {
  return source.replace(commentsOrString, token => token[0] === '"' ? token : ' ');
}

export function splitScadArguments(source: string): string[] {
  const clean = stripScadComments(source);
  let depth = 0;
  let start = 0;
  const chunks: string[] = [];
  for (const token of clean.matchAll(tokens)) {
    if ('([{'.includes(token[0])) depth++;
    if (')]}'.includes(token[0])) depth--;
    if (token[0] === ',' && depth === 0) {
      chunks.push(clean.slice(start, token.index).trim());
      start = token.index + 1;
    }
  }
  chunks.push(clean.slice(start).trim());
  return chunks.filter(Boolean);
}

export interface ScadModuleSignature {
  name: string;
  params: Array<{ name: string; defaultValue?: string }>;
}

export function listScadModules(source: string): ScadModuleSignature[] {
  const clean = stripScadComments(source);
  const found: ScadModuleSignature[] = [];
  const parts = [...clean.matchAll(tokens)];
  let depth = 0;
  for (let i = 0; i < parts.length; i++) {
    const token = parts[i][0];
    if (depth === 0 && token === 'module' && identifier.test(parts[i + 1]?.[0] ?? '') && parts[i + 2]?.[0] === '(') {
      const start = parts[i + 2].index + 1;
      let end = i + 3;
      let parens = 1;
      for (; end < parts.length; end++) {
        if (parts[end][0] === '(') parens++;
        if (parts[end][0] === ')' && --parens === 0) break;
      }
      if (end === parts.length) break;
      const params = splitScadArguments(clean.slice(start, parts[end].index)).flatMap(chunk => {
        const match = /^([$A-Za-z_][$\w]*)(?:\s*=\s*([\s\S]+))?$/.exec(chunk);
        return match ? [{ name: match[1], defaultValue: match[2]?.trim() }] : [];
      });
      found.push({ name: parts[i + 1][0], params });
      i = end;
    } else if ('([{'.includes(token)) {
      depth++;
    } else if (')]}'.includes(token)) {
      depth--;
    }
  }
  return found;
}

