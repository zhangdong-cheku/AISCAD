/**
 * Lazy-loaded AI Semantic Assembly Decomposer for OpenSCAD <-> .scadz Conversion.
 * Extracted from scadScadzConverter.ts so algorithmic CAD/SCADZ parsing stays lean.
 */

import {
  createEmptyCadDesign,
  type CadExtraPartFile,
  type CadProjectDesign,
  type ScadPlacement,
} from './model';
import { SCAD_COMPONENT_HEADER } from './scadSyntax';
import type { ScadAiConfig } from './scadAiService';
import { renderWithNativeEngine } from './desktopHost';
import {
  DISASSEMBLY_PALETTE,
  ROUNDTRIP_PART_MARKER,
  applyExplosionOffset,
  convertDesignToStandaloneScad,
  decomposeScadToDisassemblableDesign,
  deterministicShortHash,
  fmtNum,
  sanitizeIdent,
  toPartSummary,
  type ScadDecompositionResult,
  type ScadExplosionMode,
} from './scadScadzConverter';

interface AiUpstreamFailure extends Error {
  httpStatus?: number;
  isContextOverflow?: boolean;
  reportedCtxSize?: number;
}

function estimateAiScadTokens(text: string): number {
  if (!text) return 0;
  let cjk = 0;
  let punct = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code >= 0x2e80) cjk++;
    else if (
      (code >= 33 && code <= 47) ||
      (code >= 58 && code <= 64) ||
      (code >= 91 && code <= 96) ||
      (code >= 123 && code <= 126)
    ) {
      punct++;
    }
  }
  const rest = Math.max(0, text.length - cjk - punct);
  const structured = Math.ceil(cjk * 1.15 + punct * 0.92 + rest * 0.38) + 28;
  return Math.max(structured, Math.ceil(text.length * 0.68) + 28);
}

function splitInlinedDependenciesForAi(rawScad: string): {
  inlinedPrefix: string;
  mainBody: string;
} {
  const normalized = rawScad.replace(/\r\n/g, '\n');
  const inlinedBlocks: string[] = [];
  const strippedInlined = normalized.replace(
    /\/\/ \[inlined (?:use|include) <[^\n>]+>\]\n[\s\S]*?\/\/ \[end inlined (?:use|include)\]/g,
    (block) => {
      inlinedBlocks.push(block.trim());
      return '';
    }
  );
  const cleanedLines = strippedInlined
    .split('\n')
    .filter((line) => {
      const t = line.trim();
      if (t.startsWith(ROUNDTRIP_PART_MARKER)) return false;
      if (/^\/\/\s*={12,}\s*$/.test(t)) return false;
      return true;
    });
  const mainBody = cleanedLines
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return {
    inlinedPrefix: inlinedBlocks.join('\n\n'),
    mainBody: mainBody || normalized.trim(),
  };
}

function parseAiUpstreamError(status: number, rawBody: string): AiUpstreamFailure {
  let detail = '';
  let errType = '';
  let errCode = '';
  let reportedCtx: number | undefined;
  try {
    const parsed = JSON.parse(rawBody) as {
      error?:
        | string
        | {
            message?: string;
            type?: string;
            code?: string | number;
            n_ctx?: number;
          };
      message?: string;
    };
    if (typeof parsed.error === 'string') {
      detail = parsed.error;
    } else if (parsed.error && typeof parsed.error === 'object') {
      detail = parsed.error.message || '';
      errType = parsed.error.type || '';
      errCode = parsed.error.code !== undefined ? String(parsed.error.code) : '';
      if (typeof parsed.error.n_ctx === 'number' && parsed.error.n_ctx >= 512) {
        reportedCtx = parsed.error.n_ctx;
      }
    } else if (typeof parsed.message === 'string') {
      detail = parsed.message;
    }
  } catch {
    detail = rawBody.trim().slice(0, 220);
  }
  if (!reportedCtx && detail) {
    const ctxMatch = /available context size\s*\((\d+)\s*tokens?\)/i.exec(detail);
    if (ctxMatch) reportedCtx = Number(ctxMatch[1]);
  }
  const combined = `${errType} ${errCode} ${detail}`.toLowerCase();
  const isOverflow =
    status === 400 &&
    (combined.includes('exceed_context_size') ||
      combined.includes('context_length') ||
      combined.includes('context size') ||
      combined.includes('maximum context') ||
      combined.includes('too many tokens') ||
      combined.includes('max_tokens') ||
      (combined.includes('token') && combined.includes('exceed')));
  const err = new Error(
    detail
      ? `AI 拆装转化请求失败 (HTTP ${status})：${detail}`
      : `AI 拆装转化请求失败 (HTTP ${status})`
  ) as AiUpstreamFailure;
  err.httpStatus = status;
  err.isContextOverflow = isOverflow;
  err.reportedCtxSize = reportedCtx;
  return err;
}

async function streamAiChatCompletion(params: {
  fetchFn: typeof fetch;
  useRemote: boolean;
  cfg: ScadAiConfig;
  localModelId: string;
  messages: Array<{ role: 'system' | 'user'; content: string }>;
  activeCtxSize: number;
  desiredMaxTokens: number;
  useThinking: boolean;
  signal?: AbortSignal;
  onThinkingDelta?: (delta: string, full: string) => void;
  onDelta?: (chunk: string) => void;
}): Promise<{ contentAcc: string; reasoningAcc: string }> {
  const {
    fetchFn,
    useRemote,
    cfg,
    localModelId,
    messages,
    activeCtxSize,
    desiredMaxTokens,
    useThinking,
    signal,
    onThinkingDelta,
    onDelta,
  } = params;

  const promptTokens = messages.reduce((sum, m) => sum + estimateAiScadTokens(m.content), 32);
  const availableForGen = activeCtxSize - promptTokens - 128;
  if (availableForGen < 192) {
    const preErr = new Error('当前脚本体积超出单次完整重写上下文窗口') as AiUpstreamFailure;
    preErr.httpStatus = 400;
    preErr.isContextOverflow = true;
    preErr.reportedCtxSize = activeCtxSize;
    throw preErr;
  }

  const effectiveThinking = useThinking && availableForGen >= 960;
  const maxTokens = Math.max(256, Math.min(desiredMaxTokens, availableForGen));

  const doFetch = (minimalRemotePayload = false) =>
    useRemote
      ? fetchFn('/api/ai/remote-chat', {
          method: 'POST',
          signal,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            apiUrl: cfg.remoteApiUrl,
            apiKey: cfg.remoteApiKey || '',
            payload: minimalRemotePayload
              ? {
                  model: cfg.remoteModelName || 'deepseek-chat',
                  messages,
                  stream: true,
                }
              : {
                  model: cfg.remoteModelName || 'deepseek-chat',
                  messages,
                  temperature: 0.2,
                  max_tokens: Math.min(maxTokens, 4096),
                  stream: true,
                },
          }),
        })
      : fetchFn('/api/ai/chat', {
          method: 'POST',
          signal,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model: localModelId,
            messages,
            seed: 42,
            temperature: effectiveThinking ? 0.25 : 0.15,
            top_p: 0.9,
            min_p: 0.06,
            top_k: 25,
            repeat_penalty: 1.05,
            max_tokens: maxTokens,
            stream: true,
            chat_template_kwargs: {
              enable_thinking: effectiveThinking,
            },
          }),
        });

  let resp = await doFetch(false);
  if (!resp.ok && useRemote && resp.status === 400) {
    const firstErrText = await resp.text().catch(() => '');
    const parsedErr = parseAiUpstreamError(resp.status, firstErrText);
    if (parsedErr.isContextOverflow) throw parsedErr;
    // Some OpenAI-compatible reasoning models reject `temperature` or `max_tokens`; retry minimal payload
    resp = await doFetch(true);
  }

  if (!resp.ok || !resp.body) {
    const errText = await resp.text().catch(() => '');
    throw parseAiUpstreamError(resp.status, errText);
  }

  const reader = resp.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let sseBuf = '';
  let rawNonSseBuf = '';
  let contentAcc = '';
  let reasoningAcc = '';

  const consumeSseLine = (rawLine: string) => {
    const line = rawLine.trim();
    if (!line.startsWith('data:')) return;
    const payload = line.slice(5).trim();
    if (!payload || payload === '[DONE]') return;
    try {
      const parsed = JSON.parse(payload) as {
        error?: string | { message?: string };
        choices?: Array<{
          delta?: { content?: string; reasoning_content?: string };
          message?: { content?: string; reasoning_content?: string };
        }>;
      };
      if (parsed.error) {
        const msg =
          typeof parsed.error === 'string'
            ? parsed.error
            : parsed.error.message || 'AI 推理流返回异常';
        throw new Error(msg);
      }
      const choice = parsed.choices?.[0];
      const rChunk = choice?.delta?.reasoning_content || choice?.message?.reasoning_content || '';
      const cChunk = choice?.delta?.content || choice?.message?.content || '';
      if (rChunk) {
        reasoningAcc += rChunk;
        onThinkingDelta?.(rChunk, reasoningAcc);
      }
      if (cChunk) {
        contentAcc += cChunk;
        onDelta?.(cChunk);
      }
    } catch (e) {
      if (!(e instanceof SyntaxError)) throw e;
    }
  };

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    const chunkText = decoder.decode(value, { stream: true });
    sseBuf += chunkText;
    if (rawNonSseBuf.length < 65536) rawNonSseBuf += chunkText;
    let nlIdx: number;
    while ((nlIdx = sseBuf.indexOf('\n')) >= 0) {
      const line = sseBuf.slice(0, nlIdx);
      sseBuf = sseBuf.slice(nlIdx + 1);
      consumeSseLine(line);
    }
  }
  if (sseBuf.trim()) {
    consumeSseLine(sseBuf);
  }

  // Fallback in case an OpenAI-compatible proxy returned a non-SSE single JSON response
  if (!contentAcc && rawNonSseBuf.trim().startsWith('{')) {
    try {
      const single = JSON.parse(rawNonSseBuf.trim()) as {
        choices?: Array<{ message?: { content?: string; reasoning_content?: string } }>;
      };
      const msg = single.choices?.[0]?.message;
      if (msg?.reasoning_content) {
        reasoningAcc = msg.reasoning_content;
        onThinkingDelta?.(reasoningAcc, reasoningAcc);
      }
      if (msg?.content) {
        contentAcc = msg.content;
        onDelta?.(contentAcc);
      }
    } catch {
      /* ignore */
    }
  }

  return { contentAcc, reasoningAcc };
}

interface AiStructuralGroupSpec {
  sources: number[];
  label?: string;
  color?: string;
  explodeVec?: [number, number, number];
}

function parseAiStructuralPlanJson(rawText: string): AiStructuralGroupSpec[] | null {
  const trimmed = rawText.trim();
  if (!trimmed) return null;

  const candidates: string[] = [];
  const fenceMatch = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
  if (fenceMatch?.[1]) candidates.push(fenceMatch[1].trim());
  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    candidates.push(trimmed.slice(firstBrace, lastBrace + 1));
  }
  const firstBracket = trimmed.indexOf('[');
  const lastBracket = trimmed.lastIndexOf(']');
  if (firstBracket >= 0 && lastBracket > firstBracket) {
    candidates.push(trimmed.slice(firstBracket, lastBracket + 1));
  }

  for (const rawJson of candidates) {
    const cleaned = rawJson
      .replace(/^\s*\/\/.*$/gm, '')
      .replace(/,\s*([}\]])/g, '$1');
    try {
      const parsed = JSON.parse(cleaned) as
        | { parts?: unknown[]; groups?: unknown[] }
        | unknown[];
      const list = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed.parts)
          ? parsed.parts
          : Array.isArray(parsed.groups)
            ? parsed.groups
            : null;
      if (!list || list.length === 0) continue;

      const specs: AiStructuralGroupSpec[] = [];
      for (const item of list) {
        if (!item || typeof item !== 'object') continue;
        const rec = item as Record<string, unknown>;
        const rawSources = Array.isArray(rec.sources)
          ? rec.sources
          : Array.isArray(rec.ids)
            ? rec.ids
            : typeof rec.id === 'number'
              ? [rec.id]
              : typeof rec.source === 'number'
                ? [rec.source]
                : [];
        const nums = rawSources
          .map((v) => (typeof v === 'number' ? Math.round(v) : Number(String(v).replace(/^#/, ''))))
          .filter((n) => Number.isInteger(n) && n >= 1);
        if (nums.length === 0) continue;

        const label = typeof rec.label === 'string' && rec.label.trim()
          ? rec.label.trim().slice(0, 48)
          : typeof rec.name === 'string' && rec.name.trim()
            ? rec.name.trim().slice(0, 48)
            : undefined;
        const color =
          typeof rec.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(rec.color.trim())
            ? rec.color.trim().toLowerCase()
            : undefined;

        let explodeVec: [number, number, number] | undefined;
        const rawVec = rec.explodeVec ?? rec.explode;
        if (Array.isArray(rawVec) && rawVec.length >= 3) {
          const vx = Number(rawVec[0]);
          const vy = Number(rawVec[1]);
          const vz = Number(rawVec[2]);
          const len = Math.hypot(vx, vy, vz);
          if (Number.isFinite(len) && len > 1e-4) {
            explodeVec = [
              Math.round((vx / len) * 1000) / 1000,
              Math.round((vy / len) * 1000) / 1000,
              Math.round((vz / len) * 1000) / 1000,
            ];
          }
        }
        specs.push({ sources: nums, label, color, explodeVec });
      }
      if (specs.length > 0) return specs;
    } catch {
      /* try next candidate */
    }
  }
  return null;
}

function wrapStandaloneScadIntoPartModule(standaloneScad: string, modName: string): string {
  const markerIdx = standaloneScad.lastIndexOf('// ---- 可拆装多对象总装场景');
  if (markerIdx < 0) {
    const indented = standaloneScad
      .trim()
      .split('\n')
      .map((l) => `  ${l}`)
      .join('\n');
    return `${SCAD_COMPONENT_HEADER}\nmodule ${modName}() {\n${indented}\n}\n`;
  }
  const defsPart = standaloneScad
    .slice(0, markerIdx)
    .replace(/^\/\/ ============================================================[\s\S]*?\/\/ ============================================================\s*/m, '')
    .trim();
  const assemblyPart = standaloneScad
    .slice(markerIdx)
    .replace(/^\/\/ ---- 可拆装多对象总装场景[^\n]*\n/, '')
    .trim();
  const indentedBody = assemblyPart
    .split('\n')
    .map((l) => `  ${l}`)
    .join('\n');
  return [SCAD_COMPONENT_HEADER, defsPart, `module ${modName}() {\n${indentedBody}\n}`]
    .filter(Boolean)
    .join('\n\n')
    .trim() + '\n';
}

function buildDesignFromAiStructuralPlan(
  candidateRes: ScadDecompositionResult,
  specs: AiStructuralGroupSpec[] | null,
  options: {
    title?: string;
    fileName?: string;
    explosionMode?: ScadExplosionMode;
    explosionDistanceMm?: number;
  }
): { refactoredScad: string; result: ScadDecompositionResult } {
  const origBase = candidateRes.basePlacements;
  const origParts = candidateRes.design.parts;
  const stem =
    (options.title && options.title.trim()) ||
    (options.fileName || candidateRes.design.title || 'AI拆装设计')
      .replace(/\.scadz?$/i, '')
      .trim() ||
    'AI拆装设计';
  const safePrefix = sanitizeIdent(stem, 'ai_assy').slice(0, 20);
  const stamp = deterministicShortHash(
    `${stem}:${origBase.map((p) => p.id).join(',')}:${JSON.stringify(specs || [])}`
  );

  const claimed = new Set<number>();
  const resolvedGroups: AiStructuralGroupSpec[] = [];

  if (specs && specs.length > 0) {
    for (const sp of specs) {
      const valid = sp.sources.filter(
        (idx1) => idx1 >= 1 && idx1 <= origBase.length && !claimed.has(idx1)
      );
      if (valid.length === 0) continue;
      // Keep detachable negative hole cutters isolated from positive solid merges unless all are holes
      const hasHole = valid.some((i) => origBase[i - 1].hole);
      const hasSolid = valid.some((i) => !origBase[i - 1].hole);
      if (hasHole && hasSolid) {
        const solidsOnly = valid.filter((i) => !origBase[i - 1].hole);
        if (solidsOnly.length > 0) {
          solidsOnly.forEach((i) => claimed.add(i));
          resolvedGroups.push({ ...sp, sources: solidsOnly });
        }
      } else {
        valid.forEach((i) => claimed.add(i));
        resolvedGroups.push({ ...sp, sources: valid });
      }
    }
  }

  // Preserve 100% of any unclaimed original sub-components so zero geometry is ever dropped
  for (let i = 1; i <= origBase.length; i++) {
    if (!claimed.has(i)) {
      resolvedGroups.push({ sources: [i] });
    }
  }

  const nextBasePlacements: ScadPlacement[] = [];
  const nextPartsMap = new Map<string, string>();
  for (const ep of origParts) nextPartsMap.set(ep.file, ep.source);

  const usedLabels = new Map<string, number>();
  const uniqueLabel = (raw: string): string => {
    const base = raw.trim() || '机械拆装部件';
    const count = (usedLabels.get(base) ?? 0) + 1;
    usedLabels.set(base, count);
    return count === 1 ? base : `${base} #${count}`;
  };

  resolvedGroups.forEach((grp, gIdx) => {
    if (grp.sources.length === 1) {
      const srcPl = origBase[grp.sources[0] - 1];
      const nextColor = srcPl.hole
        ? '#e11d48'
        : grp.color || srcPl.color || DISASSEMBLY_PALETTE[gIdx % DISASSEMBLY_PALETTE.length];
      const mergedPl: ScadPlacement = {
        ...srcPl,
        label: uniqueLabel(grp.label || srcPl.label),
        color: nextColor,
        ...(grp.explodeVec
          ? { explodeVec: grp.explodeVec }
          : srcPl.explodeVec
            ? { explodeVec: srcPl.explodeVec }
            : {}),
      };
      nextBasePlacements.push(mergedPl);
      nextPartsMap.set(mergedPl.file, mergedPl.source);
      return;
    }

    const members = grp.sources.map((i) => origBase[i - 1]);
    const allHoles = members.every((m) => m.hole);
    const ax = Math.round((members.reduce((s, m) => s + m.x, 0) / members.length) * 1000) / 1000;
    const ay = Math.round((members.reduce((s, m) => s + m.y, 0) / members.length) * 1000) / 1000;
    const az = Math.round((members.reduce((s, m) => s + m.z, 0) / members.length) * 1000) / 1000;

    const shiftedMembers: ScadPlacement[] = members.map((m) => ({
      ...m,
      hole: allHoles ? false : m.hole,
      x: Math.round((m.x - ax) * 1000) / 1000,
      y: Math.round((m.y - ay) * 1000) / 1000,
      z: Math.round((m.z - az) * 1000) / 1000,
    }));

    const subDesign: CadProjectDesign = {
      ...createEmptyCadDesign(`${stem}_sub_${gIdx + 1}`),
      placements: shiftedMembers,
      parts: origParts,
      script: null,
    };
    const subStandalone = convertDesignToStandaloneScad(subDesign, {
      includeRoundtripMarkers: false,
    });
    const modName = `${safePrefix}_aigrp_${gIdx + 1}_${stamp}`;
    const modFile = `${modName}.scad`;
    const partSource = wrapStandaloneScadIntoPartModule(subStandalone, modName);
    const label = uniqueLabel(grp.label || `${members[0].label}组件`);
    const assignedColor = allHoles
      ? '#e11d48'
      : grp.color || members[0].color || DISASSEMBLY_PALETTE[gIdx % DISASSEMBLY_PALETTE.length];

    nextPartsMap.set(modFile, partSource);
    nextBasePlacements.push({
      id: `p_ai_${stamp}_${gIdx + 1}`,
      file: modFile,
      label,
      source: partSource,
      call: `${modName}();`,
      x: ax,
      y: ay,
      z: az,
      rx: 0,
      ry: 0,
      rz: 0,
      color: assignedColor,
      hole: allHoles,
      ...(grp.explodeVec ? { explodeVec: grp.explodeVec } : {}),
    });
  });

  const explodedPlacements = applyExplosionOffset(
    nextBasePlacements,
    options.explosionMode ?? 'assembled',
    options.explosionDistanceMm ?? 0
  );
  const partsList: CadExtraPartFile[] = Array.from(nextPartsMap, ([file, source]) => ({
    file,
    source,
  }));
  const finalDesign: CadProjectDesign = {
    ...createEmptyCadDesign(stem),
    placements: explodedPlacements,
    parts: partsList,
    script: null,
  };
  const baseDesign: CadProjectDesign = {
    ...finalDesign,
    placements: nextBasePlacements,
  };
  const refactoredScad = convertDesignToStandaloneScad(baseDesign, {
    includeRoundtripMarkers: true,
  });

  return {
    refactoredScad,
    result: {
      design: finalDesign,
      basePlacements: nextBasePlacements,
      strategyUsed: 'ai_semantic_split',
      summary: `AI 智能语义拆解完成：共组织 ${explodedPlacements.length} 个独立可拆装部件`,
      partSummaries: explodedPlacements.map(toPartSummary),
    },
  };
}

/**
 * Requirement 3 (AI Mode): Uses the built-in Nanbeige4.3-3B Deep-Thinking engine (or configured
 * OpenAI-compatible coding model) to semantically refactor an OpenSCAD script or multi-part project
 * into multiple named, disassemblable sub-parts, automatically fitting within the active LLM
 * context window so large projects never fail with HTTP 400 (`exceed_context_size_error`).
 */
export async function decomposeScadWithAiImpl(
  scadSource: string,
  options: {
    fileName?: string;
    title?: string;
    customHint?: string;
    explosionMode?: ScadExplosionMode;
    explosionDistanceMm?: number;
    config?: ScadAiConfig;
    signal?: AbortSignal;
    onStatus?: (status: string) => void;
    onThinkingDelta?: (delta: string, full: string) => void;
    onDelta?: (chunk: string) => void;
    fetchImpl?: typeof fetch;
  } = {}
): Promise<{
  refactoredScad: string;
  result: ScadDecompositionResult;
  thinkingText: string;
  compilerVerified: boolean;
}> {
  const [
    {
      NANBEIGE_ENGINE_INFO,
      defaultScadAiConfig,
      extractScadCode,
      getNanbeigeEngineStatus,
      loadScadAiConfig,
      resolveEffectiveThinking,
      startNanbeigeServer,
      stripThinkBlocks,
    },
    { sanitizeAndNormalizeScadCode },
  ] = await Promise.all([import('./scadAiService'), import('./scadAiValidator')]);
  const cfg = options.config ?? loadScadAiConfig() ?? defaultScadAiConfig();
  const fetchFn = options.fetchImpl ?? globalThis.fetch;
  const useRemote =
    cfg.llmBackend === 'remote_openai' && Boolean(cfg.remoteApiUrl && cfg.remoteApiUrl.trim());

  let status = await getNanbeigeEngineStatus({ autoDownloadIfMissing: false });
  if (!useRemote) {
    if (!status.hostAvailable) {
      throw new Error('当前未连接桌面端本地 AI 服务，请在 AISCAD.exe 中运行或在 AI 设置中配置外部接口。');
    }
    if (!status.modelReady) {
      throw new Error('本地 Nanbeige4.3-3B 模型权重尚未就绪，请先在 AI 建模面板完成模型加载，或使用「算法几何转化」。');
    }
    if (status.serverState !== 'running') {
      options.onStatus?.('正在启动本地 Nanbeige4.3-3B 深度思考引擎…');
      const started = await startNanbeigeServer();
      if (!started.ok || started.serverState !== 'running') {
        throw new Error(started.error || started.serverError || '无法启动本地推理服务');
      }
      status = started;
    }
  }

  let activeCtxSize = useRemote
    ? 16384
    : Math.max(2048, status.turbo?.ctxSize || status.hardware?.recommendedCtxSize || 4096);
  const useThinking = !useRemote && resolveEffectiveThinking(cfg, status.hardware);
  const { inlinedPrefix, mainBody } = splitInlinedDependenciesForAi(scadSource);

  // Pre-analyze AST structure so large multi-module projects can be semantically grouped/named losslessly
  const preSmart = decomposeScadToDisassemblableDesign(scadSource, {
    fileName: options.fileName,
    title: options.title,
    granularity: 'smart',
    holeMode: 'baked_in_parts',
    explosionMode: 'assembled',
    explosionDistanceMm: 0,
  });
  const preFine =
    preSmart.basePlacements.length < 3 || Boolean(options.customHint?.trim())
      ? decomposeScadToDisassemblableDesign(scadSource, {
          fileName: options.fileName,
          title: options.title,
          granularity: 'fine',
          holeMode: 'baked_in_parts',
          explosionMode: 'assembled',
          explosionDistanceMm: 0,
        })
      : preSmart;
  const candidatePool =
    preFine.basePlacements.length > preSmart.basePlacements.length &&
    preFine.basePlacements.length <= 48 &&
    (preSmart.basePlacements.length < 3 || Boolean(options.customHint?.trim()))
      ? preFine
      : preSmart;

  const hasHeavyPolyhedron = /\bpolyhedron\s*\([\s\S]{1000,}/i.test(mainBody);
  const mainBodyTokens = estimateAiScadTokens(mainBody);
  const fullRewriteNeededBudget =
    480 + mainBodyTokens + Math.max(640, Math.ceil(mainBodyTokens * 1.25) + 420);
  const canUseFullCodeRewrite =
    !hasHeavyPolyhedron &&
    mainBodyTokens <= (useRemote ? 3000 : 1600) &&
    fullRewriteNeededBudget <= activeCtxSize - 160;

  const userHint = options.customHint?.trim()
    ? `\n【用户指定的拆装拆分要求】\n${options.customHint.trim()}\n`
    : '';

  if (canUseFullCodeRewrite) {
    const systemPrompt = [
      '你是一名精通机械拆装结构重构的 OpenSCAD 参数化 CAD 架构师。',
      '你的任务是将用户给出的单个 OpenSCAD 脚本重构拆分为 **2~8 个具有明确机械语义的独立子零件 `module`**，并在脚本末尾按原装配坐标用 `translate([x, y, z]) color("#RRGGBB") part_xxx();` 组合还原完整装配体，以便每个子零件都能独立拆装移动。',
      '严格遵循以下铁律（思考阶段简明规划拆分部件清单与各自基准坐标，控制在 200 字以内后立即输出代码）：',
      '1. 保留原脚本顶部的全部尺寸参数变量（单位 mm），不改变原模型总外形尺寸与孔位精度。',
      '2. 每个独立子零件封装为一个无耦合的 `module part_<语义英文名>()`，并在其上方写一行清晰的中文注释（如 `// 前端安装法兰端盖`）；属于该子零件自身的螺孔/卡槽直接在该子零件 `module` 内部用 `difference()` 挖好。',
      '3. 脚本最底部不要套一层总 module，而是直接在顶层逐行调用各子零件，每行上方带中文部件名注释，格式示例：',
      '   `// 底座壳体`',
      '   `translate([0, 0, 0]) color("#1c7ed6") part_base_body();`',
      '   `// 顶盖板`',
      '   `translate([0, 0, 24]) color("#fab005") part_top_cover();`',
      '4. 严禁引用不存在的外部库，每条原语语句末尾加分号 `;`，直径一律显式用 `d =`。',
      '5. 最终回答只输出唯一一个完整的 ```openscad ... ``` 代码块，不写代码块以外的任何解释文字。',
    ].join('\n');

    const userPrompt = `请将以下 OpenSCAD 模型代码按真实机械结构智能拆分为多个可独立拆装的子零件 module 并在顶层按装配位调用：${userHint}\n\`\`\`openscad\n${mainBody}\n\`\`\``;

    options.onStatus?.(
      useRemote
        ? `正在调用外部大模型 (${cfg.remoteModelName || 'OpenAI兼容'}) 分析机械拆装结构…`
        : `正在使用本地 Nanbeige4.3-3B ${useThinking ? '深度思考' : '快速'}拆解可拆装部件…`
    );

    try {
      const { contentAcc, reasoningAcc } = await streamAiChatCompletion({
        fetchFn,
        useRemote,
        cfg,
        localModelId: NANBEIGE_ENGINE_INFO.id,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
        activeCtxSize,
        desiredMaxTokens: useRemote ? 4096 : 4608,
        useThinking,
        signal: options.signal,
        onThinkingDelta: options.onThinkingDelta,
        onDelta: options.onDelta,
      });

      const { cleanText, extractedThinking } = stripThinkBlocks(contentAcc);
      const fullThinking = [reasoningAcc.trim(), extractedThinking.trim()]
        .filter(Boolean)
        .join('\n\n');
      const extracted = extractScadCode(cleanText || contentAcc, 'scene');
      if (!extracted.trim()) {
        throw new Error('AI 未返回有效的 OpenSCAD 多部件代码块');
      }

      const combinedExtracted = inlinedPrefix
        ? `${inlinedPrefix}\n\n${extracted}`
        : extracted;
      const normalizedScad = sanitizeAndNormalizeScadCode(combinedExtracted, 'scene');
      let compilerVerified = false;
      options.onStatus?.('正在通过 OpenSCAD Manifold 引擎校验 AI 拆分后的三维实体…');
      const nativeCheck = await renderWithNativeEngine(normalizedScad, []);
      if (nativeCheck && nativeCheck.ok && nativeCheck.stl && nativeCheck.stl.byteLength > 84) {
        compilerVerified = true;
      } else if (nativeCheck && !nativeCheck.ok && !nativeCheck.busy) {
        throw new Error(`AI 拆分代码未通过 OpenSCAD 编译校验：${(nativeCheck.log || '').slice(0, 220)}`);
      }

      const decomposed = decomposeScadToDisassemblableDesign(normalizedScad, {
        fileName: options.fileName,
        title: options.title,
        granularity: 'smart',
        holeMode: 'baked_in_parts',
        explosionMode: options.explosionMode ?? 'assembled',
        explosionDistanceMm: options.explosionDistanceMm ?? 0,
      });

      return {
        refactoredScad: normalizedScad,
        result: {
          ...decomposed,
          strategyUsed: 'ai_semantic_split',
          summary: `AI 智能语义拆解完成：共生成 ${decomposed.design.placements.length} 个独立可拆装零件${
            compilerVerified ? '（Manifold 编译校验通过）' : ''
          }`,
        },
        thinkingText: fullThinking,
        compilerVerified,
      };
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') throw err;
      const upErr = err as AiUpstreamFailure;
      if (upErr.reportedCtxSize && upErr.reportedCtxSize >= 512) {
        activeCtxSize = upErr.reportedCtxSize;
      }
      // Fall back to lossless structural semantic planning if context overflowed or multi-part candidates exist
      if (!upErr.isContextOverflow && candidatePool.basePlacements.length < 2) {
        throw err;
      }
    }
  }

  // Mode B: Compact Structural Semantic Decomposition for multi-module & large projects.
  // Summarizes module signatures & extracted 3D sub-components within <= 42% of activeCtxSize
  // so projects of any size (10KB ~ 500KB+) never trigger HTTP 400 and retain 100% Manifold geometry.
  const structSystemPrompt = [
    '你是一名精通机械总装与爆炸图拆装规划的 CAD 架构师。',
    '用户提供了一个多模块/大型 OpenSCAD 工程及其已提取的几何候选子构件清单（编号 1..N）。',
    '请结合机械功能语义与用户要求，规划合理的独立可拆装部件分组、清晰的中文工程部件名、区分度高的十六进制颜色 `#RRGGBB` 以及三维拆装爆炸方向向量 `[vx, vy, vz]`。',
    '严格遵循：',
    '1. 思考控制在 150 字以内，随后只输出唯一一个 ```json ... ``` 代码块。',
    '2. JSON 格式示例：',
    '```json',
    '{"parts":[{"sources":[1,2],"label":"底部安装机座","color":"#1c7ed6","explodeVec":[0,0,-1]},{"sources":[3],"label":"输出传动齿轮","color":"#fab005","explodeVec":[0,0,1]}]}',
    '```',
    '3. `sources` 为候选构件编号数组（1..N），每个编号只出现一次且覆盖全部构件；若无需合并则每个部件对应单个编号如 `[1]`。',
  ].join('\n');

  const maxPromptTokenBudget = Math.max(
    480,
    Math.min(1450, Math.floor(activeCtxSize * 0.44) - estimateAiScadTokens(structSystemPrompt))
  );
  const candidateLines: string[] = [];
  for (let i = 0; i < candidatePool.basePlacements.length; i++) {
    const pl = candidatePool.basePlacements[i];
    const callShort = pl.call.replace(/\s+/g, ' ').slice(0, 42);
    const line = `${i + 1}. "${pl.label.slice(0, 28)}" | call=${callShort} | pos=[${fmtNum(pl.x)},${fmtNum(pl.y)},${fmtNum(pl.z)}]${pl.hole ? ' | 减料孔' : ''}`;
    if (
      estimateAiScadTokens(candidateLines.join('\n') + '\n' + line) >
      maxPromptTokenBudget - 220
    ) {
      candidateLines.push(`...（其余 ${candidatePool.basePlacements.length - i} 个子构件保持原独立部件）`);
      break;
    }
    candidateLines.push(line);
  }

  const modNames = Array.from(
    mainBody.matchAll(/(?:^|\n)\s*module\s+([A-Za-z_]\w*)\s*\(([^)\n]{0,48})\)/g),
    (m) => `${m[1]}(${m[2].trim()})`
  ).slice(0, 14);
  const modSummary = modNames.length > 0 ? `\n模块签名：${modNames.join(', ')}` : '';

  const structUserPrompt = [
    `项目：${options.fileName || options.title || candidatePool.design.title || 'model.scad'}（共 ${candidatePool.basePlacements.length} 个几何候选构件）${modSummary}`,
    userHint.trim(),
    '候选几何构件清单：',
    candidateLines.join('\n'),
    '请按机械拆装关系输出 ```json 拆装部件方案：',
  ]
    .filter(Boolean)
    .join('\n');

  options.onStatus?.(
    useRemote
      ? `正在调用外部大模型 (${cfg.remoteModelName || 'OpenAI兼容'}) 进行项目级拆装结构规划…`
      : `正在使用本地 Nanbeige4.3-3B 对全部 ${candidatePool.basePlacements.length} 个构件进行语义拆装规划…`
  );

  const { contentAcc: structContent, reasoningAcc: structReasoning } =
    await streamAiChatCompletion({
      fetchFn,
      useRemote,
      cfg,
      localModelId: NANBEIGE_ENGINE_INFO.id,
      messages: [
        { role: 'system', content: structSystemPrompt },
        { role: 'user', content: structUserPrompt },
      ],
      activeCtxSize,
      desiredMaxTokens: Math.min(1536, Math.max(384, Math.floor(activeCtxSize * 0.38))),
      useThinking: useThinking && activeCtxSize >= 4096,
      signal: options.signal,
      onThinkingDelta: options.onThinkingDelta,
      onDelta: options.onDelta,
    });

  const { cleanText: structClean, extractedThinking: structThink } =
    stripThinkBlocks(structContent);
  const fullStructThinking = [structReasoning.trim(), structThink.trim()]
    .filter(Boolean)
    .join('\n\n');
  const parsedSpecs = parseAiStructuralPlanJson(structClean || structContent);

  const planned = buildDesignFromAiStructuralPlan(candidatePool, parsedSpecs, {
    title: options.title,
    fileName: options.fileName,
    explosionMode: options.explosionMode,
    explosionDistanceMm: options.explosionDistanceMm,
  });

  let compilerVerified = false;
  options.onStatus?.('正在通过 OpenSCAD Manifold 引擎校验 AI 拆装工程几何完整性…');
  const nativeCheck = await renderWithNativeEngine(planned.refactoredScad, []);
  if (nativeCheck && nativeCheck.ok && nativeCheck.stl && nativeCheck.stl.byteLength > 84) {
    compilerVerified = true;
  }

  return {
    refactoredScad: planned.refactoredScad,
    result: {
      ...planned.result,
      summary: `AI 智能语义拆解完成：共生成 ${planned.result.design.placements.length} 个独立可拆装零件${
        compilerVerified ? '（Manifold 编译校验通过）' : ''
      }`,
    },
    thinkingText: fullStructThinking,
    compilerVerified,
  };
}
