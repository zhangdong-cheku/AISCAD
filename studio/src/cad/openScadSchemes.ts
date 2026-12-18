/**
 * Official OpenSCAD viewport color schemes (Cornfield is OpenSCAD's signature default).
 */

export interface OpenScadColorScheme {
  id: string;
  label: string;
  background: number;
  backgroundCss: string;
  solidColor: number;
  solidHex: string;
  edgeColor: number;
  gridMajor: number;
  gridMinor: number;
  borderColor: number;
  crosshairColor: number;
  isDark: boolean;
}

export const OPENSCAD_COLOR_SCHEMES: OpenScadColorScheme[] = [
  {
    id: 'cornfield',
    label: 'Cornfield (OpenSCAD 经典)',
    background: 0xffffe5,
    backgroundCss: '#ffffe5',
    solidColor: 0xf9d72c,
    solidHex: '#f9d72c',
    edgeColor: 0x6b5c14,
    gridMajor: 0x9fa38b,
    gridMinor: 0xdcdcc2,
    borderColor: 0x7d9a38,
    crosshairColor: 0x800000,
    isDark: false,
  },
  {
    id: 'tomorrow',
    label: 'Tomorrow (明亮白)',
    background: 0xffffff,
    backgroundCss: '#ffffff',
    solidColor: 0xf5cc38,
    solidHex: '#f5cc38',
    edgeColor: 0x4d4d4c,
    gridMajor: 0xb0b8c4,
    gridMinor: 0xe3e7ee,
    borderColor: 0x4271ae,
    crosshairColor: 0xc82829,
    isDark: false,
  },
  {
    id: 'metallic',
    label: 'Metallic (金属蓝)',
    background: 0xaaaaff,
    backgroundCss: '#aaaaff',
    solidColor: 0xddddff,
    solidHex: '#ddddff',
    edgeColor: 0x3b4880,
    gridMajor: 0x6e73b8,
    gridMinor: 0x9095dc,
    borderColor: 0x334499,
    crosshairColor: 0x550055,
    isDark: false,
  },
  {
    id: 'sunset',
    label: 'Sunset (落日暖)',
    background: 0xaa4444,
    backgroundCss: '#aa4444',
    solidColor: 0xffaa99,
    solidHex: '#ffaa99',
    edgeColor: 0x5e1c1c,
    gridMajor: 0xd17c7c,
    gridMinor: 0xbd5d5d,
    borderColor: 0xffd0c0,
    crosshairColor: 0xffeeaa,
    isDark: true,
  },
  {
    id: 'tomorrow-night',
    label: 'Tomorrow Night (暗夜)',
    background: 0x1d1f21,
    backgroundCss: '#1d1f21',
    solidColor: 0xf0c674,
    solidHex: '#f0c674',
    edgeColor: 0x969896,
    gridMajor: 0x4a4e54,
    gridMinor: 0x2c2f33,
    borderColor: 0x81a2be,
    crosshairColor: 0xcc6666,
    isDark: true,
  },
  {
    id: 'deep-ocean',
    label: 'DeepOcean (深海蓝)',
    background: 0x000a24,
    backgroundCss: '#000a24',
    solidColor: 0x5ec7ff,
    solidHex: '#5ec7ff',
    edgeColor: 0x93d7ff,
    gridMajor: 0x1f3a66,
    gridMinor: 0x0f2040,
    borderColor: 0x38bdf8,
    crosshairColor: 0xffd166,
    isDark: true,
  },
  {
    id: 'starnight',
    label: 'Starnight (星空黑)',
    background: 0x000000,
    backgroundCss: '#000000',
    solidColor: 0xffd24c,
    solidHex: '#ffd24c',
    edgeColor: 0x9a8430,
    gridMajor: 0x444444,
    gridMinor: 0x222222,
    borderColor: 0x60a5fa,
    crosshairColor: 0xf87171,
    isDark: true,
  },
];

export function getOpenScadScheme(id: string | undefined): OpenScadColorScheme {
  return OPENSCAD_COLOR_SCHEMES.find((s) => s.id === id) ?? OPENSCAD_COLOR_SCHEMES[0];
}
