import { extractWokwiZipArchive, type ExtractedZipFile } from '../engine/wokwiInterop';
import { getPublicBase } from '../engine/publicBase';
import { mcadFiles } from './scadLibrary';
import type { ScadFile } from './openscadEngine';

interface LibraryFile { path: string; source: string }

let boslSources: Promise<Map<string, string>> | undefined;
function loadBoslSources() {
  boslSources ??= (async () => {
    const response = await fetch(`${getPublicBase()}openscad/libraries/BOSL2.zip`);
    if (!response.ok) throw new Error('无法加载内置 BOSL2 库');
    const files = await extractWokwiZipArchive(new Uint8Array(await response.arrayBuffer()), {
      maxBytes: 6 * 1024 * 1024, maxEntries: 256,
    });
    return new Map(files.map(file => [file.rawPath ?? file.name, file.content]));
  })().catch(error => { boslSources = undefined; throw error; });
  return boslSources;
}

function references(source: string): string[] {
  const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
  return [...code.matchAll(/\b(?:include|use)\s*<\s*([^>]+)>/g)].map(match => match[1].trim());
}

export async function loadScadLibraryFiles(sources: Iterable<string>): Promise<LibraryFile[]> {
  const list = [...sources];
  const output = await mcadFiles(list);
  const queue = list.flatMap(references).map(path => path.match(/(?:^|\/)BOSL2\/.+$/)?.[0].replace(/^\//, ''))
    .filter((path): path is string => !!path);
  if (!queue.length) return output;
  queue.push('BOSL2/std.scad');
  const available = await loadBoslSources();
  const seen = new Set<string>();
  for (const path of queue) {
    if (seen.has(path)) continue;
    seen.add(path);
    const source = available.get(path);
    if (source === undefined) continue;
    output.push({ path, source }, { path: 'parts/' + path, source });
    const folder = path.slice(0, path.lastIndexOf('/') + 1);
    for (const ref of references(source)) queue.push(ref.startsWith('BOSL2/') ? ref : folder + ref);
  }
  const license = available.get('BOSL2/LICENSE');
  if (license) output.push({ path: 'BOSL2/LICENSE', source: license });
  return output;
}

const maximumImportBytes = 2 * 1024 * 1024;

export async function readScadLibraryZip(file: File): Promise<ScadFile[]> {
  if (file.size > maximumImportBytes) throw new Error('库 ZIP 须小于 2 MB');
  const entries = await extractWokwiZipArchive(new Uint8Array(await file.arrayBuffer()), {
    maxBytes: maximumImportBytes, maxEntries: 400,
  });
  const relevant = entries.filter(entry => /\.scad$/i.test(entry.name) || /^(?:license|copying)(?:\.[\w-]+)?$/i.test(entry.name));
  if (!relevant.some(entry => /\.scad$/i.test(entry.name))) throw new Error('ZIP 中未找到 OpenSCAD 源文件');
  const filePath = (entry: ExtractedZipFile) => entry.rawPath ?? entry.name;
  const shared = filePath(relevant[0]).split('/')[0];
  const commonFolder = relevant.every(entry => filePath(entry).startsWith(shared + '/'));
  const archiveName = file.name.replace(/\.zip$/i, '').replace(/[^\p{L}\p{N}_.-]+/gu, '_');
  const root = (commonFolder ? shared : archiveName).replace(/-(?:master|main|[a-f0-9]{7,40})$/i, '');
  if (!root || /^(?:\.{1,2}|parts|cad|bosl2|mcad)$/i.test(root)) {
    throw new Error('请选择使用独立库名的 ZIP。BOSL2 与 MCAD 已内置。');
  }
  const seen = new Set<string>();
  return relevant.map(entry => {
    const path = commonFolder ? filePath(entry).slice(shared.length + 1) : filePath(entry);
    const file = root + '/' + path;
    if (/[<>]/.test(file)) throw new Error('库文件名不能包含 < 或 >');
    if (seen.has(file.toLowerCase())) throw new Error('库 ZIP 含重复路径 ' + file);
    seen.add(file.toLowerCase());
    return { file, source: entry.content };
  });
}

