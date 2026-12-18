export type OpenScadColorSchemeId =
  | 'cornfield'
  | 'tomorrow'
  | 'metallic'
  | 'sunset'
  | 'tomorrow-night'
  | 'starnight'
  | 'monotone';

export interface OpenScadColorScheme {
  id: OpenScadColorSchemeId;
  label: string;
  background: number;
  backgroundCss: string;
  solidColor: number;
  solidHex: string;
  edgeColor: number;
  gridMajor: number;
  gridMinor: number;
  plateBorder: number;
  isDark: boolean;
}

/**
 * Authentic OpenSCAD built-in viewport color schemes (Cornfield default).
 */
export const OPENSCAD_COLOR_SCHEMES: OpenScadColorScheme[] = [
  {
    id: 'cornfield',
    label: 'Cornfield (经典玉米黄)',
    background: 0xffffe5,
    backgroundCss: '#ffffe5',
    solidColor: 0xf9d72c,
    solidHex: '#f9d72c',
    edgeColor: 0x3b3316,
    gridMajor: 0xb8b89a,
    gridMinor: 0xe3e3c5,
    plateBorder: 0x8f8f6e,
    isDark: false,
  },
  {
    id: 'tomorrow',
    label: 'Tomorrow (清爽白)',
    background: 0xffffff,
    backgroundCss: '#ffffff',
    solidColor: 0xf5d442,
    solidHex: '#f5d442',
    edgeColor: 0x334155,
    gridMajor: 0xb5c0cc,
    gridMinor: 0xe2e8f0,
    plateBorder: 0x64748b,
    isDark: false,
  },
  {
    id: 'metallic',
    label: 'Metallic (金属灰)',
    background: 0xaaaaff,
    backgroundCss: '#aaaaff',
    solidColor: 0xddaa44,
    solidHex: '#ddaa44',
    edgeColor: 0x222244,
    gridMajor: 0x7777bb,
    gridMinor: 0x9999dd,
    plateBorder: 0x444488,
    isDark: false,
  },
  {
    id: 'sunset',
    label: 'Sunset (落日蓝)',
    background: 0xaa4444,
    backgroundCss: '#aa4444',
    solidColor: 0xffaa00,
    solidHex: '#ffaa00',
    edgeColor: 0x381515,
    gridMajor: 0xd98080,
    gridMinor: 0xbe6464,
    plateBorder: 0xf5b8b8,
    isDark: true,
  },
  {
    id: 'tomorrow-night',
    label: 'Tomorrow Night (暗夜)',
    background: 0x1d1f21,
    backgroundCss: '#1d1f21',
    solidColor: 0xf0c674,
    solidHex: '#f0c674',
    edgeColor: 0x0b0c0d,
    gridMajor: 0x4d5259,
    gridMinor: 0x2f3338,
    plateBorder: 0x81a2be,
    isDark: true,
  },
  {
    id: 'starnight',
    label: 'Starnight (星夜深蓝)',
    background: 0x00001a,
    backgroundCss: '#00001a',
    solidColor: 0xffeb55,
    solidHex: '#ffeb55',
    edgeColor: 0x182540,
    gridMajor: 0x364973,
    gridMinor: 0x1a2644,
    plateBorder: 0x5c7ec2,
    isDark: true,
  },
  {
    id: 'monotone',
    label: 'Monotone (单色工程)',
    background: 0xf4f4f4,
    backgroundCss: '#f4f4f4',
    solidColor: 0xd0d5dd,
    solidHex: '#d0d5dd',
    edgeColor: 0x1f2937,
    gridMajor: 0xa3a3a3,
    gridMinor: 0xdadada,
    plateBorder: 0x525252,
    isDark: false,
  },
];

export function getOpenScadColorScheme(id: string): OpenScadColorScheme {
  return (
    OPENSCAD_COLOR_SCHEMES.find((scheme) => scheme.id === id) ?? OPENSCAD_COLOR_SCHEMES[0]
  );
}
