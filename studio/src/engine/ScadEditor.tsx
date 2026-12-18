import React, { useMemo } from 'react';
import Editor, { type EditorProps, loader } from '@monaco-editor/react';
import * as monaco from 'monaco-editor/esm/vs/editor/editor.api.js';
import 'monaco-editor/esm/vs/editor/contrib/suggest/browser/suggestController';
import 'monaco-editor/esm/vs/editor/contrib/find/browser/findController';
import 'monaco-editor/esm/vs/editor/contrib/comment/browser/comment';
import editorWorker from 'monaco-editor/esm/vs/editor/editor.worker?worker';

self.MonacoEnvironment = { getWorker: () => new editorWorker() };
loader.config({ monaco });

const MEDIUM_FILE_CHARS = 300_000; // ~300 KB
const LARGE_FILE_CHARS = 2_000_000; // 2 MB threshold per 0.2 release spec

const SafeScadEditor: React.FC<EditorProps> = (props) => {
  const charCount = typeof props.value === 'string' ? props.value.length : 0;
  const isVeryLarge = charCount >= LARGE_FILE_CHARS;
  const isMediumLarge = charCount >= MEDIUM_FILE_CHARS;

  const mergedOptions = useMemo<EditorProps['options']>(() => {
    const base = props.options || {};
    if (!isMediumLarge) return base;
    return {
      ...base,
      largeFileOptimizations: true,
      minimap: { enabled: false },
      folding: false,
      links: false,
      colorDecorators: false,
      occurrencesHighlight: 'off',
      selectionHighlight: false,
      renderWhitespace: 'none',
      wordBasedSuggestions: 'off',
      quickSuggestions: isVeryLarge ? false : base.quickSuggestions,
      parameterHints: isVeryLarge ? { enabled: false } : base.parameterHints,
      hover: isVeryLarge ? { enabled: false } : base.hover,
    };
  }, [props.options, isMediumLarge, isVeryLarge]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', width: '100%', height: '100%' }}>
      {isVeryLarge && (
        <div
          style={{
            padding: '3px 10px',
            fontSize: '11px',
            background: '#fff3cd',
            color: '#664d03',
            borderBottom: '1px solid #e6dbb9',
            flexShrink: 0,
          }}
        >
          超大文件极速保护模式（{(charCount / (1024 * 1024)).toFixed(1)} MB）：已自动关闭语义高亮、代码折叠与小地图以防止编辑器卡顿。
        </div>
      )}
      <div style={{ flex: 1, minHeight: 0 }}>
        <Editor
          {...props}
          language={isVeryLarge ? 'plaintext' : props.language}
          options={mergedOptions}
        />
      </div>
    </div>
  );
};

export default SafeScadEditor;
