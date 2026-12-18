import React, { useEffect, useState } from 'react';
import { BookOpen, ChevronLeft, ChevronRight, Maximize2, Minimize2, X } from 'lucide-react';
import { getPublicBase } from '../engine/publicBase';

export interface TeachingLessonWindowProps {
  title: string;
  lessonUrl: string;
  lessonIndex?: number;
  totalLessons?: number;
  onPrevLesson?: () => void;
  onNextLesson?: () => void;
  onClose: () => void;
}

export const TeachingLessonWindow: React.FC<TeachingLessonWindowProps> = ({
  title,
  lessonUrl,
  lessonIndex,
  totalLessons,
  onPrevLesson,
  onNextLesson,
  onClose,
}) => {
  const [minimized, setMinimized] = useState(false);
  const [pos, setPos] = useState<{ x: number; y: number }>(() => {
    const w = typeof window !== 'undefined' ? window.innerWidth : 1280;
    return { x: Math.max(24, w - 490), y: 78 };
  });
  const [size, setSize] = useState<{ w: number; h: number }>({ w: 456, h: 560 });
  const [dragging, setDragging] = useState<'move' | 'resize' | null>(null);

  useEffect(() => {
    setMinimized(false);
  }, [lessonUrl]);

  const resolvedSrc = lessonUrl.startsWith('/')
    ? `${getPublicBase()}${lessonUrl.replace(/^\/+/, '')}`
    : lessonUrl;

  const startMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button')) return;
    e.preventDefault();
    const sx = e.clientX;
    const sy = e.clientY;
    const ox = pos.x;
    const oy = pos.y;
    setDragging('move');

    const onMove = (ev: PointerEvent) => {
      const maxX = Math.max(40, window.innerWidth - 160);
      const maxY = Math.max(40, window.innerHeight - 80);
      setPos({
        x: Math.max(8, Math.min(maxX, Math.round(ox + (ev.clientX - sx)))),
        y: Math.max(32, Math.min(maxY, Math.round(oy + (ev.clientY - sy)))),
      });
    };
    const onUp = () => {
      setDragging(null);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const startResize = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const sx = e.clientX;
    const sy = e.clientY;
    const ow = size.w;
    const oh = size.h;
    setDragging('resize');

    const onMove = (ev: PointerEvent) => {
      setSize({
        w: Math.max(340, Math.min(window.innerWidth - 40, Math.round(ow + (ev.clientX - sx)))),
        h: Math.max(300, Math.min(window.innerHeight - 60, Math.round(oh + (ev.clientY - sy)))),
      });
    };
    const onUp = () => {
      setDragging(null);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  if (minimized) {
    return (
      <div className="fixed right-4 bottom-10 z-[85] flex items-center gap-1.5 rounded-lg border border-[#c59600] bg-[#fff5cc] px-3 py-1.5 text-xs font-semibold text-[#5a3d00] shadow-xl">
        <BookOpen className="w-3.5 h-3.5 text-[#b47800]" />
        <button type="button" onClick={() => setMinimized(false)} className="hover:underline">
          实物动画教学：{title}
        </button>
        <button
          type="button"
          onClick={() => setMinimized(false)}
          title="展开教学窗口"
          className="p-0.5 rounded hover:bg-[#ffe899]"
        >
          <Maximize2 className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={onClose}
          title="关闭教学窗口"
          className="p-0.5 rounded hover:bg-[#ffe899]"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    );
  }

  return (
    <>
      {dragging && (
        <div className={`fixed inset-0 z-[130] ${dragging === 'resize' ? 'cursor-nwse-resize' : 'cursor-move'}`} />
      )}
      <div
        role="dialog"
        aria-label={`实物动画教学：${title}`}
        data-testid="cad-teaching-lesson-window"
        style={{ left: pos.x, top: pos.y, width: size.w, height: size.h }}
        className="fixed z-[85] flex flex-col rounded-lg border border-[#a9a798] bg-[#f7f6f0] shadow-2xl overflow-hidden"
      >
        {/* Draggable Window Titlebar */}
        <div
          onPointerDown={startMove}
          className="h-8 shrink-0 px-2.5 bg-[#e6e5dc] border-b border-[#c5c3b6] flex items-center justify-between gap-2 cursor-move select-none"
        >
          <div className="min-w-0 flex items-center gap-1.5 text-xs font-bold text-[#1f2428]">
            <BookOpen className="w-3.5 h-3.5 text-[#b47800] shrink-0" />
            <span className="truncate">实物动画教学 · {title}</span>
            {lessonIndex !== undefined && totalLessons !== undefined && (
              <span className="text-[10px] font-mono text-[#646b73] shrink-0">
                ({lessonIndex + 1}/{totalLessons})
              </span>
            )}
          </div>
          <div className="flex items-center gap-1 shrink-0">
            {onPrevLesson && (
              <button
                type="button"
                onClick={onPrevLesson}
                title="上一讲（同步切换 3D 模型与教学动画）"
                className="h-6 px-1.5 rounded border border-[#c5c3b6] bg-white hover:bg-[#fff5cc] text-[#1f2428] inline-flex items-center text-[11px]"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
            )}
            {onNextLesson && (
              <button
                type="button"
                onClick={onNextLesson}
                title="下一讲（同步切换 3D 模型与教学动画）"
                className="h-6 px-1.5 rounded border border-[#c5c3b6] bg-white hover:bg-[#fff5cc] text-[#1f2428] inline-flex items-center text-[11px]"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={() => setMinimized(true)}
              title="最小化教学窗口"
              className="w-6 h-6 rounded hover:bg-[#d8d6ca] text-[#4b5563] inline-flex items-center justify-center"
            >
              <Minimize2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onClose}
              title="关闭教学窗口"
              className="w-6 h-6 rounded hover:bg-rose-100 hover:text-rose-700 text-[#4b5563] inline-flex items-center justify-center"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Embedded Standalone Lesson HTML Page */}
        <div className="relative flex-1 min-h-0 bg-[#f7f6f0]">
          <iframe
            key={resolvedSrc}
            src={resolvedSrc}
            title={`实物动画教学：${title}`}
            className="w-full h-full border-0 block"
          />
          {dragging && <div className="absolute inset-0 bg-transparent" />}
        </div>

        {/* Bottom-right corner resize handle */}
        <div
          onPointerDown={startResize}
          title="拖动右下角调整教学窗口大小"
          className="absolute right-0 bottom-0 w-4 h-4 cursor-nwse-resize flex items-end justify-end p-0.5 text-[#8c8a7a] hover:text-[#b47800]"
        >
          <svg width="10" height="10" viewBox="0 0 10 10" className="pointer-events-none">
            <path d="M2 9 L9 2 M5 9 L9 5 M8 9 L9 8" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
          </svg>
        </div>
      </div>
    </>
  );
};
