/**
 * OpenSCAD Customizer parser and in-place source updater.
 * Supports standard OpenSCAD Customizer annotations:
 *   /* [Group Name] * /
 *   width = 40; // [10:1:120]
 *   mode = "round"; // [round, square, hex]
 *   enabled = true;
 *   title = "Box";
 */

export type CustomizerParamType = 'slider' | 'number' | 'select' | 'boolean' | 'string';

export interface CustomizerSelectOption {
  value: string | number;
  label: string;
}

export interface CustomizerParam {
  name: string;
  group: string;
  description: string;
  type: CustomizerParamType;
  value: string | number | boolean;
  min?: number;
  max?: number;
  step?: number;
  options?: CustomizerSelectOption[];
  lineIndex: number;
}

function parseOptionToken(token: string): CustomizerSelectOption {
  const idx = token.indexOf(':');
  if (idx > 0) {
    const rawVal = token.slice(0, idx).trim();
    const label = token.slice(idx + 1).trim() || rawVal;
    const num = Number(rawVal);
    return {
      value: rawVal !== '' && Number.isFinite(num) ? num : rawVal.replace(/^["']|["']$/g, ''),
      label,
    };
  }
  const clean = token.trim().replace(/^["']|["']$/g, '');
  const num = Number(clean);
  return {
    value: clean !== '' && Number.isFinite(num) ? num : clean,
    label: clean,
  };
}

export function parseOpenScadCustomizer(code: string): CustomizerParam[] {
  const lines = code.split(/\r?\n/);
  const params: CustomizerParam[] = [];
  let currentGroup = '全局参数 (Parameters)';
  let hidden = false;
  let pendingComment = '';
  let braceDepth = 0;

  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i];
    const trimmed = rawLine.trim();

    // Stop scanning top-level customizer variables once module/function definitions begin
    // if braceDepth is 0 and we hit module/function declarations we still track braces so
    // only top-level assignments outside blocks are collected.
    const groupMatch = trimmed.match(/^\/\*\s*\[([^\]]+)\]\s*\*\/$/);
    if (braceDepth === 0 && groupMatch) {
      const grp = groupMatch[1].trim();
      if (/^hidden$/i.test(grp)) {
        hidden = true;
      } else {
        hidden = false;
        currentGroup = grp || '全局参数 (Parameters)';
      }
      pendingComment = '';
      continue;
    }

    if (braceDepth === 0 && trimmed.startsWith('//')) {
      const c = trimmed.replace(/^\/\/\s*/, '').trim();
      pendingComment = pendingComment ? `${pendingComment} ${c}` : c;
      continue;
    }

    if (braceDepth === 0 && !hidden) {
      // Match top-level literal variable assignment: name = literal; // optional annotation
      const assign = trimmed.match(
        /^(\$?[a-zA-Z_]\w*)\s*=\s*([^;]+?)\s*;\s*(?:\/\/\s*(.*))?$/
      );
      if (assign) {
        const name = assign[1];
        const rawVal = assign[2].trim();
        const trailing = (assign[3] || '').trim();

        // Parse literal value (number, boolean, string)
        const isBool = rawVal === 'true' || rawVal === 'false';
        const isStr = /^"(?:[^"\\]|\\.)*"$/.test(rawVal);
        const isNum = /^-?(?:\d+\.?\d*|\.\d+)$/.test(rawVal);

        if (isBool || isStr || isNum) {
          const bracketMatch = trailing.match(/^\[([^\]]+)\]/);
          const desc =
            pendingComment ||
            (bracketMatch ? trailing.slice(bracketMatch[0].length).trim() : trailing);

          if (isBool) {
            params.push({
              name,
              group: currentGroup,
              description: desc,
              type: 'boolean',
              value: rawVal === 'true',
              lineIndex: i,
            });
          } else if (isStr) {
            const strVal = rawVal.slice(1, -1).replace(/\\"/g, '"');
            if (bracketMatch) {
              const opts = bracketMatch[1]
                .split(',')
                .map((s) => s.trim())
                .filter(Boolean)
                .map(parseOptionToken);
              params.push({
                name,
                group: currentGroup,
                description: desc,
                type: opts.length > 0 ? 'select' : 'string',
                value: strVal,
                options: opts,
                lineIndex: i,
              });
            } else {
              params.push({
                name,
                group: currentGroup,
                description: desc,
                type: 'string',
                value: strVal,
                lineIndex: i,
              });
            }
          } else if (isNum) {
            const numVal = Number(rawVal);
            if (bracketMatch) {
              const inner = bracketMatch[1].trim();
              if (inner.includes(',')) {
                const opts = inner
                  .split(',')
                  .map((s) => s.trim())
                  .filter(Boolean)
                  .map(parseOptionToken);
                params.push({
                  name,
                  group: currentGroup,
                  description: desc,
                  type: 'select',
                  value: numVal,
                  options: opts,
                  lineIndex: i,
                });
              } else {
                const parts = inner.split(':').map((p) => Number(p.trim()));
                if (parts.length === 2 && parts.every(Number.isFinite)) {
                  const [min, max] = parts;
                  params.push({
                    name,
                    group: currentGroup,
                    description: desc,
                    type: 'slider',
                    value: numVal,
                    min,
                    max,
                    step: Number.isInteger(min) && Number.isInteger(max) && Number.isInteger(numVal) ? 1 : 0.1,
                    lineIndex: i,
                  });
                } else if (parts.length === 3 && parts.every(Number.isFinite)) {
                  const [min, step, max] = parts;
                  params.push({
                    name,
                    group: currentGroup,
                    description: desc,
                    type: 'slider',
                    value: numVal,
                    min,
                    step: Math.abs(step) || 1,
                    max,
                    lineIndex: i,
                  });
                } else if (parts.length === 1 && Number.isFinite(parts[0]) && parts[0] > 0) {
                  params.push({
                    name,
                    group: currentGroup,
                    description: desc,
                    type: 'slider',
                    value: numVal,
                    min: 0,
                    max: parts[0],
                    step: Number.isInteger(numVal) ? 1 : 0.1,
                    lineIndex: i,
                  });
                } else {
                  params.push({
                    name,
                    group: currentGroup,
                    description: desc,
                    type: 'number',
                    value: numVal,
                    lineIndex: i,
                  });
                }
              }
            } else {
              params.push({
                name,
                group: currentGroup,
                description: desc,
                type: 'number',
                value: numVal,
                lineIndex: i,
              });
            }
          }
          pendingComment = '';
          continue;
        }
      }
    }

    if (trimmed !== '') {
      pendingComment = '';
    }

    // Track brace depth ignoring comments/strings
    const stripped = rawLine.replace(/\/\/.*$/, '').replace(/"(?:[^"\\]|\\.)*"/g, '""');
    for (const ch of stripped) {
      if (ch === '{') braceDepth++;
      else if (ch === '}') braceDepth = Math.max(0, braceDepth - 1);
    }
  }

  return params;
}

/**
 * Updates a single top-level customizer variable in the OpenSCAD source code,
 * preserving indentation, comments, and customizer range annotations.
 */
export function updateOpenScadCustomizerVar(
  code: string,
  name: string,
  value: string | number | boolean
): string {
  const lines = code.split(/\r?\n/);
  const escapedName = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`^(\\s*${escapedName}\\s*=\\s*)([^;]+)(;.*)$`);
  const formatted =
    typeof value === 'boolean'
      ? value
        ? 'true'
        : 'false'
      : typeof value === 'string'
        ? JSON.stringify(value)
        : String(Number.isFinite(value) ? Number(value.toFixed(6)) : 0);

  let braceDepth = 0;
  for (let i = 0; i < lines.length; i++) {
    if (braceDepth === 0) {
      const m = lines[i].match(re);
      if (m) {
        lines[i] = `${m[1]}${formatted}${m[3]}`;
        return lines.join('\n');
      }
    }
    const stripped = lines[i].replace(/\/\/.*$/, '').replace(/"(?:[^"\\]|\\.)*"/g, '""');
    for (const ch of stripped) {
      if (ch === '{') braceDepth++;
      else if (ch === '}') braceDepth = Math.max(0, braceDepth - 1);
    }
  }
  return code;
}
