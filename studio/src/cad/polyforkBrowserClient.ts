/** Browser requests are confined to the official origin; credentials never follow redirects. */
export async function fetchPolyfork(path: string, token: string, signal?: AbortSignal): Promise<Response> {
  if (!path.startsWith('/') || path.startsWith('//')) throw new Error('无效 Polyfork 请求路径');
  const url = new URL(path, 'https://polyfork.dev');
  if (url.origin !== 'https://polyfork.dev') throw new Error('无效 Polyfork 来源');
  const headers: Record<string, string> = {};
  if (token.trim()) headers.Authorization = `Bearer ${token.trim().replace(/^Bearer\s+/i, '')}`;
  for (let attempt = 0; ; attempt++) {
    const response = await fetch(url.href, { headers, signal, credentials: 'omit', redirect: 'error' });
    if (response.status !== 429 || attempt >= 3) return response;
    const retry = response.headers.get('Retry-After');
    const seconds = retry && /^\d+(\.\d+)?$/.test(retry) ? Number(retry) : NaN;
    const delay = Number.isFinite(seconds) ? seconds * 1000
      : retry && Number.isFinite(Date.parse(retry)) ? Math.max(0, Date.parse(retry) - Date.now()) : 1000 * 2 ** attempt;
    if (delay > 60000) throw new Error('Polyfork 暂时限流，请稍后重试');
    await new Promise<void>((resolve, reject) => {
      const abort = () => { clearTimeout(timer); reject(new DOMException('已取消', 'AbortError')); };
      const timer = setTimeout(() => { signal?.removeEventListener('abort', abort); resolve(); }, Math.max(250, delay));
      if (signal?.aborted) abort();
      else signal?.addEventListener('abort', abort, { once: true });
    });
  }
}
