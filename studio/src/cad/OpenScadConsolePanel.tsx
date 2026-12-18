import React, { useEffect, useRef } from 'react';
import { Sparkles, Terminal, Trash2, X } from 'lucide-react';

export interface ConsoleEntry {
  time: string;
  level: 'info' | 'warn' | 'error';
  text: string;
}

function extractLineReference(text: string): { line: number; file?: string } | null {
  const m =
    /\bfile\s+"([^"]+)",\s*line\s+(\d+)\b/i.exec(text) ||
    /\bline\s+(\d+)\b/i.exec(text) ||
    /第\s*(\d+)\s*行/.exec(text);
  if (!m) return null;
  if (m.length >= 3 && m[2]) {
    const line = Number(m[2]);
    return Number.isFinite(line) && line >= 1 ? { line, file: m[1] } : null;
  }
  const line = Number(m[1]);
  return Number.isFinite(line) && line >= 1 ? { line } : null;
}

export const OpenScadConsolePanel: React.FC<{
  logs: ConsoleEntry[];
  hasError: boolean;
  height?: number | string;
  onClear: () => void;
  onAiFix: () => void;
  onClose: () => void;
  onJumpToLine?: (line: number, file?: string) => void;
}> = ({ logs, hasError, height = 140, onClear, onAiFix, onClose, onJumpToLine }) => {
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [logs]);

  return (
    <div style={{ height }} className="shrink-0 bg-[#f7f6f0] flex flex-col">
      <div className="h-7 shrink-0 px-2.5 bg-[#e9e8e0] border-b border-[#d4d2c5] flex items-center justify-between text-[11px]">
        <span className="inline-flex items-center gap-1.5 font-bold text-[#2b3036]">
          <Terminal className="w-3.5 h-3.5 text-[#a16c00]" />
          控制台 (Console)
          <span className="text-[10px] font-mono text-[#646b73]">({logs.length})</span>
        </span>
        <div className="inline-flex items-center gap-1.5">
          {hasError && (
            <button
              type="button"
              onClick={onAiFix}
              className="px-2 py-0.5 rounded border border-rose-400 bg-rose-50 hover:bg-rose-100 text-rose-700 font-semibold inline-flex items-center gap-1"
            >
              <Sparkles className="w-3 h-3" /> AI 修复报错
            </button>
          )}
          <button
            type="button"
            onClick={onClear}
            title="清空控制台"
            className="px-1.5 py-0.5 rounded border border-[#c5c3b6] bg-white hover:bg-[#f2f1ea] text-[#4b5563] inline-flex items-center gap-1"
          >
            <Trash2 className="w-3 h-3" /> 清空
          </button>
          <button
            type="button"
            onClick={onClose}
            title="隐藏控制台"
            className="p-0.5 rounded hover:bg-[#dad8cc] text-[#4b5563]"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
      <div
        ref={scrollRef}
        className="flex-1 min-h-0 overflow-y-auto px-2.5 py-1.5 font-mono text-[11px] bg-[#fffffa] space-y-0.5 select-text"
      >
        {logs.length === 0 ? (
          <div className="text-[#8a887a]">控制台为空。按 F5 预览模型或使用 echo() 输出调试信息；报错行可点击直达源码位置。</div>
        ) : (
          logs.map((entry, idx) => {
            const ref = onJumpToLine ? extractLineReference(entry.text) : null;
            return (
              <div
                key={`${entry.time}-${idx}`}
                className={`whitespace-pre-wrap break-all leading-relaxed ${
                  entry.level === 'error'
                    ? 'text-rose-700 bg-rose-50/70 px-1 rounded'
                    : entry.level === 'warn'
                      ? 'text-amber-800 bg-amber-50/70 px-1 rounded'
                      : 'text-[#24292f]'
                }`}
              >
                <span className="text-[#8c8a7a] mr-1.5">[{entry.time}]</span>
                <span>{entry.text}</span>
                {ref && onJumpToLine && (
                  <button
                    type="button"
                    onClick={() => onJumpToLine(ref.line, ref.file)}
                    className="ml-2 rounded border border-current/30 bg-white/80 px-1.5 py-0 text-[10px] font-sans font-semibold underline hover:bg-amber-100"
                    title={`跳转到第 ${ref.line} 行`}
                  >
                    跳转第 {ref.line} 行
                  </button>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
