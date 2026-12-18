export type CustomizerParamKind = 'number' | 'range' | 'boolean' | 'string' | 'select';

export interface CustomizerOption {
  value: string;
  label: string;
}

export interface CustomizerParam {
  name: string;
  group: string;
  description: string;
  kind: CustomizerParamKind;
  value: string | number | boolean;
  rawValue: string;
  lineIndex: number;
  min?: number;
  max?: number;
  step?: number;
  options?: CustomizerOption[];
  isStringValue?: boolean;
}

/**
 * Parses OpenSCAD Customizer top-level parameters following the official OpenSCAD spec:
 * - `/* [Group Name] *\/` creates parameter tabs/groups (`/* [Hidden] *\/` hides subsequent vars)
 * - `// description` immediately before a variable sets its description
 * - `width = 40; // [10:1:100]` -> range slider (min:step:max) or `// [10:100]` (min:max)
 * - `mode = "round"; // ["round", "square"]` or `// [0:Box, 1:Cylinder]` -> dropdown
 * - `flag = true;` -> checkbox
 * - `title = "hello";` -> text input
 * - Plain top-level numbers (`wall = 2.4;`) -> numeric spinbox
 */
export function parseOpenScadCustomizer(source: string): CustomizerParam[] {
  const lines = source.split(/\r?\n/);
  const params: CustomizerParam[] = [];
  let currentGroup = 'Parameters';
  let pendingComment = '';
  let braceDepth = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();

    // Stop at first module/function/control block at top level
    if (braceDepth === 0 && /^(module|function)\s+\w+/.test(trimmed)) {
      break;
    }

    const groupMatch = trimmed.match(/^\/\*\s*\[([^\]]+)\]\s*\*\/$/);
    if (braceDepth === 0 && groupMatch) {
      currentGroup = groupMatch[1].trim() || 'Parameters';
      pendingComment = '';
      continue;
    }

    if (braceDepth === 0 && trimmed.startsWith('//')) {
      const commentBody = trimmed.replace(/^\/\/\s*/, '');
      if (commentBody && !commentBody.startsWith('----')) {
        pendingComment = pendingComment ? `${pendingComment} ${commentBody}` : commentBody;
      }
      continue;
    }

    if (trimmed === '') {
      pendingComment = '';
      continue;
    }

    if (braceDepth === 0 && currentGroup.toLowerCase() !== 'hidden') {
      const assignMatch = line.match(
        /^\s*(\$?[A-Za-z_]\w*)\s*=\s*([^;]+?)\s*;\s*(?:\/\/\s*(.*))?$/
      );
      if (assignMatch) {
        const [, name, rawValRaw, trailingComment = ''] = assignMatch;
        const rawVal = rawValRaw.trim();
        const hint = trailingComment.trim();

        // Skip complex expressions / vectors / function calls except simple literals
        const isBool = rawVal === 'true' || rawVal === 'false';
        const isNumber = /^-?\d+(?:\.\d+)?$/.test(rawVal);
        const isString = /^"(?:[^"\\]|\\.)*"$/.test(rawVal);

        if (isBool || isNumber || isString) {
          let kind: CustomizerParamKind = isBool ? 'boolean' : isString ? 'string' : 'number';
          let value: string | number | boolean = isBool
            ? rawVal === 'true'
            : isString
              ? rawVal.slice(1, -1)
              : Number(rawVal);
          let min: number | undefined;
          let max: number | undefined;
          let step: number | undefined;
          let options: CustomizerOption[] | undefined;

          const bracketMatch = hint.match(/^\[([^\]]+)\]/);
          if (bracketMatch) {
            const inner = bracketMatch[1].trim();
            // Range syntax: [min:max] or [min:step:max]
            const range3 = inner.match(/^(-?\d+(?:\.\d+)?)\s*:\s*(-?\d+(?:\.\d+)?)\s*:\s*(-?\d+(?:\.\d+)?)$/);
            const range2 = inner.match(/^(-?\d+(?:\.\d+)?)\s*:\s*(-?\d+(?:\.\d+)?)$/);
            if (isNumber && range3) {
              kind = 'range';
              min = Number(range3[1]);
              step = Number(range3[2]);
              max = Number(range3[3]);
            } else if (isNumber && range2) {
              kind = 'range';
              min = Number(range2[1]);
              max = Number(range2[2]);
              step = Number.isInteger(min) && Number.isInteger(max) ? 1 : 0.1;
            } else if (inner.includes(',')) {
              const items = inner.split(',').map((s) => s.trim()).filter(Boolean);
              if (items.length >= 2) {
                options = items.map((entry) => {
                  const colonIdx = entry.indexOf(':');
                  if (colonIdx > 0 && !entry.startsWith('"')) {
                    return {
                      value: entry.slice(0, colonIdx).trim(),
                      label: entry.slice(colonIdx + 1).trim(),
                    };
                  }
                  const clean = entry.replace(/^"|"$/g, '');
                  return { value: clean, label: clean };
                });
                kind = 'select';
              }
            }
          }

          params.push({
            name,
            group: currentGroup,
            description: pendingComment || (bracketMatch ? '' : hint),
            kind,
            value,
            rawValue: rawVal,
            lineIndex: i,
            min,
            max,
            step,
            options,
            isStringValue: isString,
          });
          pendingComment = '';
          continue;
        }
      }
    }

    pendingComment = '';
    for (const ch of line) {
      if (ch === '{') braceDepth++;
      else if (ch === '}') braceDepth = Math.max(0, braceDepth - 1);
    }
  }

  return params;
}

/**
 * Updates a single Customizer parameter assignment in the OpenSCAD source, preserving
 * indentation, trailing comments, and range annotations.
 */
export function updateOpenScadCustomizerValue(
  source: string,
  param: CustomizerParam,
  nextValue: string | number | boolean
): string {
  const lines = source.split(/\r?\n/);
  if (param.lineIndex < 0 || param.lineIndex >= lines.length) return source;
  const line = lines[param.lineIndex];

  let formatted: string;
  if (param.kind === 'boolean') {
    formatted = nextValue ? 'true' : 'false';
  } else if (param.isStringValue || param.kind === 'string') {
    const escaped = String(nextValue).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
    formatted = `"${escaped}"`;
  } else {
    const num = Number(nextValue);
    if (!Number.isFinite(num)) return source;
    formatted = String(Number(num.toFixed(6)));
  }

  lines[param.lineIndex] = line.replace(
    /^(\s*\$?[A-Za-z_]\w*\s*=\s*)([^;]+?)(\s*;.*)$/,
    `$1${formatted}$3`
  );
  return lines.join('\n');
}
