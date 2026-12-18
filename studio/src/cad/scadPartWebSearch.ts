/**
 * Frontend client for the C# desktop federated Domestic Encyclopedia & Search Engine service
 * (`/api/ai/part-search` & `/api/ai/part-search/config`), with graceful fallback when running pure WASM.
 */

export interface PartWebSearchSnippet {
  sourceId: string;
  sourceName: string;
  title: string;
  url: string;
  summary: string;
  score: number;
}

export interface ExtractedWebMechParam {
  key: string;
  label: string;
  valueText: string;
  valueMm: number;
  source: string;
}

export interface PartWebSearchProviderStatus {
  id: string;
  name: string;
  host: string;
  enabled: boolean;
  configured: boolean;
  state: 'ready' | 'cooldown' | 'disabled' | 'unconfigured' | string;
  cooldownSeconds: number;
  totalRequests: number;
  totalHits: number;
  lastStatus: string;
}

export interface PartWebSearchConfig {
  enableOnlineSearch: boolean;
  enableBaiduBaike: boolean;
  enableZhWikipedia: boolean;
  enableBingCn: boolean;
  enableSoBaike: boolean;
  hasBochaApiKey: boolean;
  bochaApiKeyMasked: string;
  searxngBaseUrl: string;
  customSearchApiUrl: string;
  hasCustomSearchApiKey: boolean;
  timeoutMs: number;
  cacheTtlHours: number;
  minHostIntervalMs: number;
}

export interface PartWebSearchConfigResponse {
  ok: boolean;
  config: PartWebSearchConfig;
  cacheEntries: number;
  providers: PartWebSearchProviderStatus[];
}

export interface PartWebSearchResult {
  ok: boolean;
  onlineDisabled?: boolean;
  query: string;
  expandedQuery: string;
  fromCache: boolean;
  elapsedMs: number;
  snippets: PartWebSearchSnippet[];
  extractedParams: ExtractedWebMechParam[];
  standards: string[];
  promptSummary: string;
  providerNotes: string[];
  error?: string;
}

export async function searchPartSpecsOnline(
  query: string,
  options?: { forceRefresh?: boolean; signal?: AbortSignal; fetchImpl?: typeof fetch }
): Promise<PartWebSearchResult | null> {
  const q = (query || '').trim();
  if (!q) return null;
  const f = options?.fetchImpl || globalThis.fetch;
  try {
    const resp = await f('/api/ai/part-search', {
      method: 'POST',
      signal: options?.signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        query: q,
        forceRefresh: Boolean(options?.forceRefresh),
      }),
    });
    if (!resp.ok) return null;
    const data = (await resp.json()) as PartWebSearchResult;
    return data && typeof data.ok === 'boolean' ? data : null;
  } catch {
    return null;
  }
}

export async function getPartWebSearchConfig(): Promise<PartWebSearchConfigResponse | null> {
  try {
    const resp = await fetch('/api/ai/part-search/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });
    if (!resp.ok) return null;
    return (await resp.json()) as PartWebSearchConfigResponse;
  } catch {
    return null;
  }
}

export async function updatePartWebSearchConfig(
  patch: Record<string, unknown>
): Promise<PartWebSearchConfigResponse | null> {
  try {
    const resp = await fetch('/api/ai/part-search/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    if (!resp.ok) return null;
    return (await resp.json()) as PartWebSearchConfigResponse;
  } catch {
    return null;
  }
}
