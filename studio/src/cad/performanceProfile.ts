// Hints are coarse and sometimes unavailable in WebView2. Keep a balanced default.
export function performanceProfile(cores = 4, memoryGB?: number, software = false) {
  const low = software || cores <= 4 || (memoryGB != null && memoryGB <= 4);
  const high = !low && cores >= 12 && (memoryGB == null || memoryGB >= 8);
  return {
    low,
    maxDpr: low ? 1 : high ? 2 : 1.5,
    maxPixels: low ? 1_500_000 : high ? 8_000_000 : 4_000_000,
    cacheMB: low ? 20 : high ? 80 : 48,
    frameRate: low ? 30 : 60,
    telemetryMs: low ? 160 : 100,
    /** Viewport triangle ceiling before automatic stride LOD decimation engages */
    maxDisplayTriangles: low ? 1_200_000 : high ? 3_600_000 : 2_400_000,
    /** Maximum triangles allowed for synchronous/overlay EdgesGeometry wireframe */
    maxEdgeTriangles: low ? 50_000 : 120_000,
  };
}

const nav = typeof navigator === 'undefined' ? undefined : (navigator as Navigator & { deviceMemory?: number });
export const deviceProfile = performanceProfile(nav?.hardwareConcurrency, nav?.deviceMemory);

export function viewportProfile(gl: WebGLRenderingContext | WebGL2RenderingContext) {
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  const gpu = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : '';
  const software = /swiftshader|llvmpipe|basic render|virtualbox|vmware|warp\b/i.test(gpu);
  return performanceProfile(nav?.hardwareConcurrency, nav?.deviceMemory, software);
}

export interface ScadComplexityEstimate {
  level: 'L1' | 'L2' | 'L3' | 'L4';
  hasMinkowski: boolean;
  maxFn: number;
  estimatedScore: number;
  warning: string;
}

/**
 * Fast static heuristic prior to launching OpenSCAD so L3/L4 extreme scripts warn the user immediately
 * and remind them that 1-click Cancel and Job Object memory protection are active.
 */
export function estimateScadComplexity(code: string): ScadComplexityEstimate {
  if (!code) {
    return { level: 'L1', hasMinkowski: false, maxFn: 0, estimatedScore: 0, warning: '' };
  }
  const sample = code.length > 250_000 ? code.slice(0, 250_000) : code;
  let maxFn = 0;
  const fnRe = /\$fn\s*=\s*(\d+)/g;
  let m: RegExpExecArray | null;
  while ((m = fnRe.exec(sample)) !== null) {
    const v = Number(m[1]);
    if (v > maxFn) maxFn = v;
  }

  const hasMinkowski = /\bminkowski\s*\(/.test(sample);
  let loopMultiplier = 1;
  const rangeRe = /\bfor\s*\([^)]*\[\s*(-?\d+)\s*:\s*(?:(-?\d+)\s*:\s*)?(-?\d+)\s*\]/g;
  while ((m = rangeRe.exec(sample)) !== null) {
    const start = Number(m[1]);
    const step = m[2] !== undefined ? Math.max(1, Math.abs(Number(m[2]))) : 1;
    const end = Number(m[3]);
    const iters = Math.max(1, Math.floor(Math.abs(end - start) / step) + 1);
    loopMultiplier = Math.min(1_000_000, loopMultiplier * iters);
  }

  const effFn = maxFn || 24;
  const score =
    loopMultiplier * (effFn * effFn * 0.4) * (hasMinkowski ? Math.max(12, effFn * 0.8) : 1) +
    code.length * 0.15;

  if ((hasMinkowski && effFn >= 56) || loopMultiplier >= 2500 || score >= 4_500_000 || code.length >= 2_000_000) {
    return {
      level: 'L4',
      hasMinkowski,
      maxFn,
      estimatedScore: score,
      warning: hasMinkowski
        ? `检测到高细分 minkowski() 运算 ($fn=${effFn})，内存与耗时可能急剧增长。已启用进程内存上限保护，您可随时点“取消渲染”中止。`
        : `检测到超大规模循环或复杂脚本（预估实例规模 ${loopMultiplier}），视口将自动启用网格预算降级，渲染期间可随时点“取消渲染”。`,
    };
  }
  if (hasMinkowski || loopMultiplier >= 400 || score >= 600_000) {
    return {
      level: 'L3',
      hasMinkowski,
      maxFn,
      estimatedScore: score,
      warning: '当前模型规模较大，若面数超过视口边线阈值将自动隐藏边线以保障帧率流畅。',
    };
  }
  if (loopMultiplier >= 60 || score >= 100_000) {
    return { level: 'L2', hasMinkowski, maxFn, estimatedScore: score, warning: '' };
  }
  return { level: 'L1', hasMinkowski, maxFn, estimatedScore: score, warning: '' };
}
