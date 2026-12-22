import { type CadProjectDesign, designToScad } from './model';
import { SIM_ACTUATOR_LIB_SOURCE } from './simActuatorParts';
import { convertDesignToStandaloneScad } from './scadScadzConverter';
import { SCAD_COMPONENT_HEADER } from './scadSyntax';
import {
  buildScadzArchive,
  parseScadzArchive,
  SCADZ_FORMAT_ID,
  SCADZ_FORMAT_VERSION,
  type ParsedScadzProject,
  type ScadzBuildOptions,
  type ScadzCustomizerPreset,
  type ScadzManifest,
} from './scadzArchiveCore';

export {
  buildScadzArchive,
  parseScadzArchive,
  SCADZ_FORMAT_ID,
  SCADZ_FORMAT_VERSION,
  type ParsedScadzProject,
  type ScadzBuildOptions,
  type ScadzCustomizerPreset,
  type ScadzManifest,
};

// The desktop --render path extracts main.scad alone. Inline the built-in
// simulation modules while keeping the original editable files in parts/.
export function projectMainSource(design: CadProjectDesign): string {
  if (design.script !== null) return design.script;
  // The modal's Save As and autosave paths should carry the same standalone
  // scene and reversible placement markers as the public scadToScadz API.
  if (!design.simCase && design.placements.some((p) => p.source.startsWith(SCAD_COMPONENT_HEADER))) {
    return convertDesignToStandaloneScad(design);
  }
  const source = designToScad(design.shapes, design.placements);
  if (
    !design.simCase ||
    design.shapes.length ||
    !design.placements.length ||
    !design.placements.every((p) => /^(?:kit_|sim_|solid_|rt_)[\w.-]+\.scad$/.test(p.file))
  ) {
    return source;
  }
  const modules = new Map(design.placements.map((p) => [p.file, p.source]));
  const actuatorUse = 'use <lib/sim_actuators.scad>';
  const defs = [...modules.values()].join('\n\n');
  const lib = defs.includes(actuatorUse) ? SIM_ACTUATOR_LIB_SOURCE + '\n' : '';
  return lib + defs.replaceAll(actuatorUse, '') + '\n' + source.replace(/^use <parts\/[^>]+>\s*$/gm, '');
}

export const packScadzProject = (
  design: CadProjectDesign,
  mainScadSource: string,
  meta: Omit<ScadzBuildOptions, 'mainSource'> = {}
) => buildScadzArchive(design, { ...meta, mainSource: mainScadSource });

export const unpackScadzProject = parseScadzArchive;

export {
  applyExplosionOffset,
  buildWholeImportedScadDesign,
  convertDesignToStandaloneScad,
  decomposeScadToDisassemblableDesign,
  decomposeScadWithAi,
  scadToScadz,
  scadzToScad,
  type DecomposedPartSummary,
  type ScadDecompositionResult,
  type ScadDecompositionStrategy,
  type ScadExplosionMode,
  type ScadHoleMode,
  type ScadSplitGranularity,
  type ScadToScadzOptions,
} from './scadScadzConverter';
