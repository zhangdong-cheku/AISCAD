/** OpenSCAD constants used for static assembly dispatch. Unknown expressions stay in the source. */
export interface ScadConstEnv {
  nums: Map<string, number>;
  strs: Map<string, string>;
  bools: Map<string, boolean>;
  vecs: Map<string, number[]>;
  definedNames: Set<string>;
  undefNames?: Set<string>;
}

export function createDefaultConstEnv(): ScadConstEnv {
  return {
    nums: new Map([['$preview', 0]]),
    strs: new Map(),
    bools: new Map([['$preview', false]]),
    vecs: new Map(),
    definedNames: new Set(['$preview']),
  };
}

export function cloneConstEnv(env: ScadConstEnv): ScadConstEnv {
  return {
    nums: new Map(env.nums),
    strs: new Map(env.strs),
    bools: new Map(env.bools),
    vecs: new Map(env.vecs),
    definedNames: new Set(env.definedNames),
    undefNames: new Set(env.undefNames),
  };
}

// null means unknown at conversion time. OpenSCAD's explicit undef is distinct.
const UNDEF = Symbol('undef');
type Value = number | boolean | string | number[] | typeof UNDEF | null;
type Constants = {
  nums: ReadonlyMap<string, number>;
  vecs?: ReadonlyMap<string, number[]>;
  bools?: ReadonlyMap<string, boolean>;
  strs?: ReadonlyMap<string, string>;
  definedNames?: ReadonlySet<string>;
  undefNames?: ReadonlySet<string>;
};

function truth(v: Value): boolean | null {
  if (v === null) return null;
  if (Array.isArray(v)) return v.length > 0;
  return v !== UNDEF && Boolean(v);
}

const radians = Math.PI / 180;
const math = new Map<string, (...args: number[]) => number>([
  ['min', Math.min], ['max', Math.max], ['abs', Math.abs],
  ['round', x => Math.sign(x) * Math.round(Math.abs(x))],
  ['floor', Math.floor], ['ceil', Math.ceil], ['sqrt', Math.sqrt], ['pow', Math.pow],
  ['sin', x => Math.sin(x * radians)], ['cos', x => Math.cos(x * radians)],
  ['tan', x => Math.tan(x * radians)], ['asin', x => Math.asin(x) / radians],
  ['acos', x => Math.acos(x) / radians], ['atan', x => Math.atan(x) / radians],
  ['atan2', (y, x) => Math.atan2(y, x) / radians],
]);

function call(name: string, args: Value[]): Value {
  if (name === 'is_undef' && args.length === 1) return args[0] === null ? null : args[0] === UNDEF;
  if (name === 'len' && args.length === 1 && Array.isArray(args[0])) return args[0].length;
  const fn = math.get(name);
  if (!fn || !args.every((x): x is number => typeof x === 'number')) return null;
  if (name === 'min' || name === 'max' ? !args.length : args.length !== fn.length) return null;
  const n = fn(...args);
  return Number.isFinite(n) ? n : null;
}

const precedence = new Map([
  ['||', 1], ['&&', 2], ['==', 3], ['!=', 3],
  ['<', 4], ['<=', 4], ['>', 4], ['>=', 4],
  ['+', 5], ['-', 5], ['*', 6], ['/', 6], ['%', 6], ['^', 8],
]);

function binary(op: string, a: Value, b: Value): Value {
  if (op === '||') return truth(a) || truth(b) ? true : a === null || b === null ? null : false;
  if (op === '&&') return truth(a) === false || truth(b) === false ? false : a === null || b === null ? null : true;
  if (a === null || b === null) return null;
  if (op === '==' || op === '!=') {
    const same = Array.isArray(a) && Array.isArray(b)
      ? a.length === b.length && a.every((v, i) => v === b[i])
      : a === b;
    return op === '==' ? same : !same;
  }
  if (typeof a !== 'number' || typeof b !== 'number') return null;
  let n: number;
  switch (op) {
    case '<': return a < b;
    case '<=': return a <= b;
    case '>': return a > b;
    case '>=': return a >= b;
    case '+': n = a + b; break;
    case '-': n = a - b; break;
    case '*': n = a * b; break;
    case '/': n = a / b; break;
    case '%': n = a % b; break;
    case '^': n = a ** b; break;
    default: return null;
  }
  return Number.isFinite(n) ? n : null;
}

/** Small, bounded expression parser. Never execute imported source as JavaScript. */
function evaluate(expr: string, env: Constants): Value {
  if (!expr || expr.length > 8192) return null;
  const token = /\s+|\/\/[^\n\r]*|\/\*[\s\S]*?\*\/|"(?:[^"\\]|\\.)*"|[$A-Za-z_][$\w]*|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?|==|!=|<=|>=|&&|\|\||[+\-*/%^<>()\[\],!?:]/y;
  const tokens: string[] = [];
  while (token.lastIndex < expr.length) {
    const t = token.exec(expr)?.[0];
    if (!t || tokens.length > 1024) return null;
    if (!/^(?:\s|\/\/|\/\*)/.test(t)) tokens.push(t);
  }
  let i = 0;
  let depth = 0;
  function take(t: string): boolean {
    if (tokens[i] !== t) return false;
    i++;
    return true;
  }
  function expect(t: string): void {
    if (!take(t)) throw new Error('Unsupported expression');
  }
  function list(end: string): Value[] {
    const values: Value[] = [];
    if (!take(end)) {
      do {
        values.push(parse());
        if (values.length > 64) throw new Error('Large list');
      } while (take(',') && tokens[i] !== end);
      expect(end);
    }
    return values;
  }
  function primary(): Value {
    const t = tokens[i++];
    if (!t) throw new Error('Missing operand');
    if (t === '(') {
      const v = parse();
      expect(')');
      return v;
    }
    if (t === '[') {
      const values = list(']');
      return values.every((v): v is number => typeof v === 'number') ? values : null;
    }
    if (t === '!' || t === '-' || t === '+') {
      const v = parse(7);
      if (t === '!') return v === null ? null : !truth(v);
      return typeof v === 'number' ? (t === '-' ? -v : v) : null;
    }
    if (t.startsWith('"')) return JSON.parse(t);
    if (/^[\d.]/.test(t)) return Number.isFinite(+t) ? +t : null;
    if (!/^[$A-Za-z_]/.test(t)) throw new Error('Unexpected token');
    if (t === 'true' || t === 'false') return t === 'true';
    if (t === 'undef') return UNDEF;
    if (t === 'PI') return Math.PI;
    if (take('(')) {
      // A missing ordinary identifier is undefined in a library entry guard.
      // A declared, unevaluated assignment or runtime special variable stays unknown.
      const start = i;
      const arg = tokens[start];
      const values = list(')');
      if (t === 'is_undef' && i === start + 2 && values[0] === null &&
          /^[A-Za-z_]\w*$/.test(arg) && env.definedNames && !env.definedNames.has(arg)) return true;
      return call(t, values);
    }
    if (env.undefNames?.has(t)) return UNDEF;
    return env.bools?.get(t) ?? env.strs?.get(t) ?? env.nums.get(t) ?? env.vecs?.get(t) ?? null;
  }
  function parse(min = 0): Value {
    if (++depth > 64) throw new Error('Expression too deep');
    let v = primary();
    while (take('[')) {
      const index = parse();
      expect(']');
      v = Array.isArray(v) && typeof index === 'number' && Number.isInteger(index)
        ? v[index] ?? null : null;
    }
    while ((precedence.get(tokens[i]) ?? -1) >= min) {
      const op = tokens[i++];
      const rhs = parse(precedence.get(op)! + (op === '^' ? 0 : 1));
      v = binary(op, v, rhs);
    }
    if (!min && take('?')) {
      const yes = parse();
      expect(':');
      const no = parse();
      v = v === null ? null : truth(v) ? yes : no;
    }
    depth--;
    return v;
  }
  try {
    const value = parse();
    return i === tokens.length ? value : null;
  } catch {
    return null;
  }
}

export function evalScadNumericExpr(
  expr: string,
  env: ReadonlyMap<string, number>,
  vecs?: ReadonlyMap<string, number[]>
): number | null {
  const v = evaluate(expr, { nums: env, vecs });
  return typeof v === 'number' || typeof v === 'boolean' ? Number(v) : null;
}

export function evalScadBoolCondition(expr: string, env: ScadConstEnv): boolean | null {
  return truth(evaluate(expr, env));
}

export function recordConstAssignment(
  name: string,
  rhs: string,
  env: ScadConstEnv,
  outerEnv: ScadConstEnv = env
): void {
  const v = evaluate(rhs, outerEnv);
  env.strs.delete(name);
  env.bools.delete(name);
  env.nums.delete(name);
  env.vecs.delete(name);
  env.definedNames.add(name);
  if (v === UNDEF) (env.undefNames ??= new Set()).add(name);
  else env.undefNames?.delete(name);
  if (typeof v === 'string') env.strs.set(name, v);
  if (typeof v === 'boolean') env.bools.set(name, v);
  if (typeof v === 'number' || typeof v === 'boolean') env.nums.set(name, Number(v));
  if (Array.isArray(v)) env.vecs.set(name, v);
}
