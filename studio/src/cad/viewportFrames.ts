import type { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

export function createViewportFrames(controls: OrbitControls, draw: () => void) {
  let pendingFrame = 0;
  let dirtyWhileHidden = false;
  const isHidden = () => typeof document !== 'undefined' && document.hidden;

  const invalidate = () => {
    if (isHidden()) {
      dirtyWhileHidden = true;
      return;
    }
    if (pendingFrame) return;
    pendingFrame = requestAnimationFrame(() => {
      pendingFrame = 0;
      if (isHidden()) {
        dirtyWhileHidden = true;
        return;
      }
      // A change during update queues the next damping frame. When the
      // camera settles, nothing queues another draw until the scene changes.
      if (controls.enabled) controls.update();
      draw();
    });
  };

  const onVisibilityChange = () => {
    if (!isHidden() && dirtyWhileHidden) {
      dirtyWhileHidden = false;
      invalidate();
    }
  };

  controls.addEventListener('change', invalidate);
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', onVisibilityChange);
  }
  return {
    invalidate,
    dispose() {
      controls.removeEventListener('change', invalidate);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibilityChange);
      }
      cancelAnimationFrame(pendingFrame);
    },
  };
}
