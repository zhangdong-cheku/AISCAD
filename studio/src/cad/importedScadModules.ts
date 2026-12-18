
import { listScadModules, type ScadModuleSignature } from './scadSyntax';
import { buildCall, type ScadParam, type ScadPartFile } from './scadLibrary';

export interface LibraryModule extends ScadModuleSignature { path: string }

const referencePrefix = '// @openscad-library-module ';
const key = (path: string, name: string) => JSON.stringify([path, name]);

export function buildLibraryAdapter(module: LibraryModule, params: ScadParam[] = []) {
  const overrides = params.filter(param => param.value.trim());
  // Placements with the same argument set share the adapter, while the actual
  // values remain in each placement's call. Unset args use the library's defaults.
  const reference = key(module.path, module.name);
  const signature = JSON.stringify([reference, ...overrides.map(param => param.name)]);
  const id = [...signature].reduce((hash, character) =>
    Math.imul(hash ^ character.codePointAt(0)!, 16777619), 2166136261) >>> 0;
  const name = `lib_${module.name.replace(/\$/g, '_')}_${id.toString(36)}`;
  const names = overrides.map(param => param.name);
  const args = names.map(param => `${param}=${param}`).join(', ');
  return {
    file: `${name}.scad`,
    source: `${referencePrefix}${reference}\nuse <${module.path}>\nmodule ${name}(${names.join(', ')}) {\n  ${module.name}(${args});\n}\n`,
    call: buildCall(name, params),
  };
}

export function catalogLibraryParts(parts: Array<{ file: string; source: string }>) {
  const modules = new Map<string, LibraryModule>();
  for (const { file, source } of parts) {
    if (!file.includes('/') || !/\.scad$/i.test(file) || /[<>\r\n]/.test(file)) continue;
    for (const signature of listScadModules(source)) {
      if (!signature.name.startsWith('_')) modules.set(key(file, signature.name), { ...signature, path: file });
    }
  }
  const tools: ScadPartFile[] = [...modules.values()].map(module => ({
    ...buildLibraryAdapter(module), label: module.name, icon: 'code', category: 'imported', summary: module.path,
  }));
  return { modules, tools };
}

export function findLibraryModule(source: string, modules: ReadonlyMap<string, LibraryModule>) {
  const firstLine = source.split(/\r?\n/, 1)[0];
  return firstLine.startsWith(referencePrefix) ? modules.get(firstLine.slice(referencePrefix.length)) : undefined;
}

export function libraryParameters(module: LibraryModule): ScadParam[] {
  return module.params.map(({ name, defaultValue }) => ({
    name, value: '', defaultValue, required: defaultValue === undefined,
  }));
}

