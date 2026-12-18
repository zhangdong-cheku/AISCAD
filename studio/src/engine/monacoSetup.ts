import type { Monaco } from '@monaco-editor/react';

let configured = false;

/** OpenSCAD highlighting and the studio editor themes used by the 3D mechanical workbench. */
export function configureMonacoWorkspace(monaco: Monaco): void {
  if (configured) return;
  configured = true;

  monaco.editor.defineTheme('openscad-classic', {
    base: 'vs',
    inherit: true,
    rules: [
      { token: 'comment', foreground: '007020', fontStyle: 'italic' },
      { token: 'keyword', foreground: '000099', fontStyle: 'bold' },
      { token: 'type.identifier', foreground: '0055aa' },
      { token: 'variable.predefined', foreground: '7a3e9d', fontStyle: 'bold' },
      { token: 'number', foreground: 'b45309' },
      { token: 'string', foreground: 'a31515' },
    ],
    colors: {
      'editor.background': '#fffff8',
      'editor.foreground': '#1f2328',
      'editorLineNumber.foreground': '#8c959f',
      'editorLineNumber.activeForeground': '#8a5a00',
      'editor.lineHighlightBackground': '#f6f2d8',
      'editor.selectionBackground': '#cfe4fc',
      'editorIndentGuide.background1': '#e5e2ce',
      'editorGutter.background': '#f4f2e6',
    },
  });

  monaco.editor.defineTheme('openwokwi-light', {
    base: 'vs',
    inherit: true,
    rules: [
      { token: 'comment', foreground: '5a7a5a', fontStyle: 'italic' },
      { token: 'keyword', foreground: '0044aa', fontStyle: 'bold' },
      { token: 'type.identifier', foreground: '0b6e4f', fontStyle: 'bold' },
      { token: 'variable.predefined', foreground: '8b2fc9' },
      { token: 'number', foreground: 'b45309' },
      { token: 'string', foreground: '9f1239' },
    ],
    colors: {
      'editor.background': '#fffff8',
      'editor.foreground': '#1b1f23',
      'editorLineNumber.foreground': '#8c8a7a',
      'editorLineNumber.activeForeground': '#b45309',
      'editor.lineHighlightBackground': '#f8f5dc',
      'editor.selectionBackground': '#ffe999',
      'editorIndentGuide.background1': '#e7e5d8',
      'editorGutter.background': '#f4f3ea',
    },
  });

  monaco.editor.defineTheme('openwokwi-dark', {
    base: 'vs-dark',
    inherit: true,
    rules: [
      { token: 'comment', foreground: '64748b', fontStyle: 'italic' },
      { token: 'keyword', foreground: '38bdf8', fontStyle: 'bold' },
      { token: 'type.identifier', foreground: '2dd4bf' },
      { token: 'variable.predefined', foreground: 'c084fc' },
      { token: 'number', foreground: 'fb923c' },
      { token: 'string', foreground: '34d399' },
    ],
    colors: {
      'editor.background': '#0f172a',
      'editor.foreground': '#e2e8f0',
      'editorLineNumber.foreground': '#475569',
      'editorLineNumber.activeForeground': '#38bdf8',
      'editor.lineHighlightBackground': '#1e293b',
      'editorGutter.background': '#0f172a',
    },
  });

  monaco.languages.register({ id: 'openscad', extensions: ['.scad'] });
  monaco.languages.setMonarchTokensProvider('openscad', {
    keywords: [
      'module', 'function', 'if', 'else', 'for', 'intersection_for', 'let', 'assign', 'each',
      'true', 'false', 'undef', 'use', 'include',
    ],
    builtins: [
      'union', 'difference', 'intersection', 'hull', 'minkowski', 'translate', 'rotate', 'scale',
      'resize', 'mirror', 'multmatrix', 'color', 'offset', 'cube', 'sphere', 'cylinder',
      'polyhedron', 'square', 'circle', 'polygon', 'text', 'linear_extrude', 'rotate_extrude',
      'projection', 'surface', 'children', 'echo', 'assert', 'max', 'min', 'sin', 'cos', 'tan',
      'abs', 'sqrt', 'pow',
    ],
    tokenizer: {
      root: [
        [/\/\/.*/, 'comment'],
        [/\/\*/, 'comment', '@comment'],
        [/use\s*<[^>]*>/, 'keyword'],
        [/include\s*<[^>]*>/, 'keyword'],
        [/\$[a-zA-Z_]\w*/, 'variable.predefined'],
        [/[a-zA-Z_]\w*/, { cases: { '@keywords': 'keyword', '@builtins': 'type.identifier', '@default': 'identifier' } }],
        [/-?\d+(?:\.\d+)?/, 'number'],
        [/"(?:[^"\\]|\\.)*"/, 'string'],
        [/[{}()[\]]/, '@brackets'],
        [/[;,.=+\-*/<>!]/, 'delimiter'],
      ],
      comment: [
        [/[^/*]+/, 'comment'],
        [/\*\//, 'comment', '@pop'],
        [/[/*]/, 'comment'],
      ],
    },
  });

  monaco.languages.registerCompletionItemProvider('openscad', {
    provideCompletionItems: (
      model: { getWordUntilPosition: (pos: { lineNumber: number; column: number }) => { startColumn: number; endColumn: number } },
      position: { lineNumber: number; column: number }
    ) => {
      const word = model.getWordUntilPosition(position);
      const range = {
        startLineNumber: position.lineNumber,
        endLineNumber: position.lineNumber,
        startColumn: word.startColumn,
        endColumn: word.endColumn,
      };
      const kind = monaco.languages.CompletionItemKind;
      const snippet = monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet;
      return {
        suggestions: [
          { label: 'module', kind: kind.Snippet, insertText: 'module ${1:part_name}(w=${2:30}, d=${3:20}, h=${4:12}) {\n  ${0:cube([w, d, h], center=true);}\n}', insertTextRules: snippet, documentation: '定义参数化 OpenSCAD 模块', range },
          { label: 'difference', kind: kind.Function, insertText: 'difference() {\n  ${1:cube([30, 20, 12], center=true);}\n  ${0:cylinder(h=20, r=3, center=true, \\$fn=32);}\n}', insertTextRules: snippet, documentation: '布尔差集', range },
          { label: 'union', kind: kind.Function, insertText: 'union() {\n  ${0}\n}', insertTextRules: snippet, documentation: '布尔并集', range },
          { label: 'hull', kind: kind.Function, insertText: 'hull() {\n  ${0}\n}', insertTextRules: snippet, documentation: '凸包', range },
          { label: 'translate', kind: kind.Function, insertText: 'translate([${1:0}, ${2:0}, ${3:0}]) ', insertTextRules: snippet, documentation: '平移，单位毫米', range },
          { label: 'rotate', kind: kind.Function, insertText: 'rotate([${1:0}, ${2:0}, ${3:0}]) ', insertTextRules: snippet, documentation: '旋转，单位度', range },
          { label: 'cube', kind: kind.Function, insertText: 'cube([${1:30}, ${2:20}, ${3:12}], center=${4:true});', insertTextRules: snippet, documentation: '长方体', range },
          { label: 'cylinder', kind: kind.Function, insertText: 'cylinder(h=${1:16}, r=${2:6}, center=${3:true}, \\$fn=${4:36});', insertTextRules: snippet, documentation: '圆柱', range },
          { label: 'sphere', kind: kind.Function, insertText: 'sphere(r=${1:10}, \\$fn=${2:36});', insertTextRules: snippet, documentation: '球体', range },
          { label: 'linear_extrude', kind: kind.Function, insertText: 'linear_extrude(height=${1:10}, center=${2:false}) {\n  ${0:square([20, 12], center=true);}\n}', insertTextRules: snippet, documentation: '2D 图形线性拉伸为 3D', range },
          { label: 'rotate_extrude', kind: kind.Function, insertText: 'rotate_extrude(\\$fn=${1:48}) {\n  translate([${2:16}, 0, 0]) ${0:circle(r=4);}\n}', insertTextRules: snippet, documentation: '2D 图形旋转成型', range },
          { label: 'intersection', kind: kind.Function, insertText: 'intersection() {\n  ${0}\n}', insertTextRules: snippet, documentation: '布尔交集', range },
          { label: 'minkowski', kind: kind.Function, insertText: 'minkowski() {\n  ${1:cube([20, 14, 8], center=true);}\n  ${0:sphere(r=1.5, \\$fn=24);}\n}', insertTextRules: snippet, documentation: '闵可夫斯基和（圆角）', range },
          { label: 'for', kind: kind.Snippet, insertText: 'for (${1:i} = [${2:0} : ${3:5}]) {\n  ${0}\n}', insertTextRules: snippet, documentation: 'OpenSCAD 循环阵列', range },
          { label: 'projection', kind: kind.Function, insertText: 'projection(cut=${1:false}) {\n  ${0}\n}', insertTextRules: snippet, documentation: '3D 投影为 2D (SVG/DXF)', range },
          { label: 'text', kind: kind.Function, insertText: 'linear_extrude(${1:2}) text("${2:OpenSCAD}", size=${3:10}, halign="center");', insertTextRules: snippet, documentation: '3D 文字', range },
          { label: 'customizer', kind: kind.Snippet, insertText: '/* [${1:尺寸参数}] */\n${2:width} = ${3:40}; // [${4:10}:${5:1}:${6:120}]\n', insertTextRules: snippet, documentation: 'OpenSCAD 参数定制器滑块', range },
          { label: 'BOSL2', kind: kind.Module, insertText: 'include <BOSL2/std.scad>\n${0}', insertTextRules: snippet, documentation: '引入内置 BOSL2 标准库', range },
        ],
      };
    },
  });
}
