export function getPublicBase(): string {
  const cfg = (globalThis as unknown as { __ASPNET_APP_CONFIG__?: { appBase?: string } }).__ASPNET_APP_CONFIG__;
  const raw =
    cfg?.appBase ||
    (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL ||
    '/';
  return raw.endsWith('/') ? raw : `${raw}/`;
}
