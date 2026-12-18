using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Web.Script.Serialization;

namespace OpenScadGreen
{
    internal sealed class PartSearchConfig
    {
        public bool EnableOnlineSearch = true;
        public bool EnableBaiduBaike = true;
        public bool EnableZhWikipedia = true;
        public bool EnableBingCn = true;
        public bool EnableSoBaike = true;
        public string BochaApiKey = "";
        public string SearxngBaseUrl = "";
        public string CustomSearchApiUrl = "";
        public string CustomSearchApiKey = "";
        public int TimeoutMs = 4500;
        public int CacheTtlHours = 168; // 7 days
        public int MinHostIntervalMs = 1300;
    }

    internal sealed class PartSearchSnippet
    {
        public string SourceId = "";
        public string SourceName = "";
        public string Title = "";
        public string Url = "";
        public string Summary = "";
        public double Score;
    }

    internal sealed class ExtractedMechParam
    {
        public string Key = "";
        public string Label = "";
        public string ValueText = "";
        public double ValueMm;
        public string Source = "";
    }

    internal sealed class HostCircuitState
    {
        public readonly object Gate = new object();
        public DateTime LastRequestUtc = DateTime.MinValue;
        public DateTime CooldownUntilUtc = DateTime.MinValue;
        public int ConsecutiveFailures;
        public int TotalRequests;
        public int TotalHits;
        public string LastStatus = "ready";
    }

    /// <summary>
    /// Federated Domestic Encyclopedia &amp; Web Search Engine for Mechanical Part Parameter Discovery.
    /// Uses strictly compliant rate-limiting, persistent LRU disk caching, per-host polite pacing,
    /// Retry-After compliance, circuit-breaker failover, and official API integrations to prevent rate-blocks.
    /// Never attempts to bypass CAPTCHAs, access controls, or anti-bot challenges.
    /// </summary>
    internal sealed class PartWebSearchService
    {
        private const string HonestUserAgent = "OpenSCADGreen/2027.1 (Parametric CAD Reference Assistant; +https://openscad.org)";
        private const int MaxCacheEntries = 400;

        private readonly object _configLock = new object();
        private readonly object _cacheLock = new object();
        private readonly object _hostLock = new object();
        private readonly Random _jitterRng = new Random();
        private PartSearchConfig _config;
        private Dictionary<string, Dictionary<string, object>> _cache;
        private readonly Dictionary<string, HostCircuitState> _hosts =
            new Dictionary<string, HostCircuitState>(StringComparer.OrdinalIgnoreCase);

        public PartWebSearchService()
        {
            EnsureTls();
            _config = LoadConfig();
            _cache = LoadCache();
        }

        private static void EnsureTls()
        {
            try
            {
                ServicePointManager.SecurityProtocol |= (SecurityProtocolType)3072 | (SecurityProtocolType)768;
            }
            catch { }
        }

        private static string ConfigPath
        {
            get { return Path.Combine(PortablePaths.DataDir, "part-search-config.json"); }
        }

        private static string CachePath
        {
            get { return Path.Combine(PortablePaths.VolatileDataDir, "part-search-cache.json"); }
        }

        public Dictionary<string, object> GetConfigAndHealthPayload()
        {
            PartSearchConfig cfg;
            lock (_configLock) { cfg = CloneConfig(_config); }

            List<object> providers = new List<object>();
            providers.Add(BuildProviderStatus("baike_baidu", "百度百科开放词条接口", cfg.EnableBaiduBaike, "baike.baidu.com", true));
            providers.Add(BuildProviderStatus("bing_cn", "必应国内版标准检索 (RSS)", cfg.EnableBingCn, "cn.bing.com", true));
            providers.Add(BuildProviderStatus("wiki_zh", "中文维基百科 MediaWiki API", cfg.EnableZhWikipedia, "zh.wikipedia.org", true));
            providers.Add(BuildProviderStatus("baike_so", "360百科公开词条检索", cfg.EnableSoBaike, "baike.so.com", true));
            providers.Add(BuildProviderStatus("bocha_api", "博查 AI 官方搜索 API", !string.IsNullOrEmpty(cfg.BochaApiKey), "api.bochaai.com", !string.IsNullOrEmpty(cfg.BochaApiKey)));
            providers.Add(BuildProviderStatus("searxng", "SearXNG 聚合元搜索 JSON API", !string.IsNullOrEmpty(cfg.SearxngBaseUrl), ExtractHost(cfg.SearxngBaseUrl, "searxng"), !string.IsNullOrEmpty(cfg.SearxngBaseUrl)));
            providers.Add(BuildProviderStatus("custom_api", "自定义必应/千帆搜索 API", !string.IsNullOrEmpty(cfg.CustomSearchApiUrl), ExtractHost(cfg.CustomSearchApiUrl, "custom-api"), !string.IsNullOrEmpty(cfg.CustomSearchApiUrl)));

            int cacheCount;
            lock (_cacheLock) { cacheCount = _cache != null ? _cache.Count : 0; }

            return new Dictionary<string, object>
            {
                { "ok", true },
                { "config", new Dictionary<string, object>
                    {
                        { "enableOnlineSearch", cfg.EnableOnlineSearch },
                        { "enableBaiduBaike", cfg.EnableBaiduBaike },
                        { "enableZhWikipedia", cfg.EnableZhWikipedia },
                        { "enableBingCn", cfg.EnableBingCn },
                        { "enableSoBaike", cfg.EnableSoBaike },
                        { "hasBochaApiKey", !string.IsNullOrEmpty(cfg.BochaApiKey) },
                        { "bochaApiKeyMasked", MaskSecret(cfg.BochaApiKey) },
                        { "searxngBaseUrl", cfg.SearxngBaseUrl ?? "" },
                        { "customSearchApiUrl", cfg.CustomSearchApiUrl ?? "" },
                        { "hasCustomSearchApiKey", !string.IsNullOrEmpty(cfg.CustomSearchApiKey) },
                        { "timeoutMs", cfg.TimeoutMs },
                        { "cacheTtlHours", cfg.CacheTtlHours },
                        { "minHostIntervalMs", cfg.MinHostIntervalMs }
                    }
                },
                { "cacheEntries", cacheCount },
                { "providers", providers }
            };
        }

        public Dictionary<string, object> UpdateConfig(Dictionary<string, object> patch)
        {
            if (patch != null)
            {
                lock (_configLock)
                {
                    object v;
                    if (patch.TryGetValue("enableOnlineSearch", out v) && v != null) _config.EnableOnlineSearch = Convert.ToBoolean(v);
                    if (patch.TryGetValue("enableBaiduBaike", out v) && v != null) _config.EnableBaiduBaike = Convert.ToBoolean(v);
                    if (patch.TryGetValue("enableZhWikipedia", out v) && v != null) _config.EnableZhWikipedia = Convert.ToBoolean(v);
                    if (patch.TryGetValue("enableBingCn", out v) && v != null) _config.EnableBingCn = Convert.ToBoolean(v);
                    if (patch.TryGetValue("enableSoBaike", out v) && v != null) _config.EnableSoBaike = Convert.ToBoolean(v);
                    if (patch.TryGetValue("bochaApiKey", out v) && v != null)
                    {
                        string s = Convert.ToString(v).Trim();
                        if (!s.Contains("***")) _config.BochaApiKey = s;
                    }
                    if (patch.TryGetValue("searxngBaseUrl", out v) && v != null) _config.SearxngBaseUrl = Convert.ToString(v).Trim();
                    if (patch.TryGetValue("customSearchApiUrl", out v) && v != null) _config.CustomSearchApiUrl = Convert.ToString(v).Trim();
                    if (patch.TryGetValue("customSearchApiKey", out v) && v != null)
                    {
                        string s = Convert.ToString(v).Trim();
                        if (!s.Contains("***")) _config.CustomSearchApiKey = s;
                    }
                    if (patch.TryGetValue("timeoutMs", out v) && v != null)
                    {
                        int tm;
                        if (int.TryParse(Convert.ToString(v), out tm)) _config.TimeoutMs = Math.Max(1500, Math.Min(15000, tm));
                    }
                    if (patch.TryGetValue("minHostIntervalMs", out v) && v != null)
                    {
                        int mi;
                        if (int.TryParse(Convert.ToString(v), out mi)) _config.MinHostIntervalMs = Math.Max(500, Math.Min(10000, mi));
                    }
                    if (patch.TryGetValue("clearCache", out v) && v != null && Convert.ToBoolean(v))
                    {
                        lock (_cacheLock)
                        {
                            _cache.Clear();
                            SaveCacheLocked();
                        }
                    }
                    SaveConfigLocked();
                }
            }
            return GetConfigAndHealthPayload();
        }

        public Dictionary<string, object> SearchPartSpecs(string rawQuery, bool forceRefresh)
        {
            Stopwatch sw = Stopwatch.StartNew();
            string cleanedCore = ExtractCorePartSubject(rawQuery);
            if (string.IsNullOrEmpty(cleanedCore))
            {
                return new Dictionary<string, object>
                {
                    { "ok", false },
                    { "error", "请输入要查询的零件名称或型号，例如：DN25平焊法兰、608ZZ轴承、水培定植篮、10mm石英比色皿。" }
                };
            }

            PartSearchConfig cfg;
            lock (_configLock) { cfg = CloneConfig(_config); }

            string expandedQuery = BuildMechanicalExpandedQuery(cleanedCore);
            string cacheKey = ComputeCacheKey(cleanedCore);

            if (!forceRefresh)
            {
                Dictionary<string, object> cachedHit = TryGetCachedResult(cacheKey, cfg.CacheTtlHours);
                if (cachedHit != null)
                {
                    Dictionary<string, object> clone = new Dictionary<string, object>(cachedHit);
                    clone["fromCache"] = true;
                    clone["elapsedMs"] = sw.ElapsedMilliseconds;
                    return clone;
                }
            }

            if (!cfg.EnableOnlineSearch)
            {
                return new Dictionary<string, object>
                {
                    { "ok", true },
                    { "onlineDisabled", true },
                    { "query", cleanedCore },
                    { "expandedQuery", expandedQuery },
                    { "fromCache", false },
                    { "elapsedMs", sw.ElapsedMilliseconds },
                    { "snippets", new object[0] },
                    { "extractedParams", new object[0] },
                    { "standards", new string[0] },
                    { "promptSummary", "" },
                    { "providerNotes", new string[] { "在线联网检索已关闭，仅使用内置 5400+ 离线零件知识库。" } }
                };
            }

            List<PartSearchSnippet> collected = new List<PartSearchSnippet>();
            List<string> providerNotes = new List<string>();
            object collectLock = new object();

            List<Action> tasks = new List<Action>();

            if (!string.IsNullOrEmpty(cfg.BochaApiKey))
            {
                tasks.Add(delegate
                {
                    RunProviderSafe("bocha_api", "博查AI搜索", "api.bochaai.com", cfg, collectLock, collected, providerNotes,
                        delegate { return FetchBochaSearch(expandedQuery, cfg); });
                });
            }

            if (!string.IsNullOrEmpty(cfg.SearxngBaseUrl))
            {
                string host = ExtractHost(cfg.SearxngBaseUrl, "searxng");
                tasks.Add(delegate
                {
                    RunProviderSafe("searxng", "SearXNG元搜索", host, cfg, collectLock, collected, providerNotes,
                        delegate { return FetchSearxngJson(expandedQuery, cfg); });
                });
            }

            if (!string.IsNullOrEmpty(cfg.CustomSearchApiUrl))
            {
                string host = ExtractHost(cfg.CustomSearchApiUrl, "custom-api");
                tasks.Add(delegate
                {
                    RunProviderSafe("custom_api", "自定义搜索API", host, cfg, collectLock, collected, providerNotes,
                        delegate { return FetchCustomSearchApi(expandedQuery, cfg); });
                });
            }

            if (cfg.EnableBaiduBaike)
            {
                tasks.Add(delegate
                {
                    RunProviderSafe("baike_baidu", "百度百科", "baike.baidu.com", cfg, collectLock, collected, providerNotes,
                        delegate { return FetchBaiduBaikeCard(cleanedCore, cfg); });
                });
            }

            if (cfg.EnableBingCn)
            {
                tasks.Add(delegate
                {
                    RunProviderSafe("bing_cn", "必应国内搜索", "cn.bing.com", cfg, collectLock, collected, providerNotes,
                        delegate { return FetchBingCnRss(expandedQuery, cfg); });
                });
            }

            if (cfg.EnableZhWikipedia)
            {
                tasks.Add(delegate
                {
                    RunProviderSafe("wiki_zh", "中文维基百科", "zh.wikipedia.org", cfg, collectLock, collected, providerNotes,
                        delegate { return FetchZhWikipediaApi(cleanedCore, cfg); });
                });
            }

            if (cfg.EnableSoBaike)
            {
                tasks.Add(delegate
                {
                    RunProviderSafe("baike_so", "360百科", "baike.so.com", cfg, collectLock, collected, providerNotes,
                        delegate { return FetchSoBaikeSummary(cleanedCore, cfg); });
                });
            }

            if (tasks.Count > 0)
            {
                using (ManualResetEvent allDone = new ManualResetEvent(false))
                {
                    int remaining = tasks.Count;
                    foreach (Action job in tasks)
                    {
                        Action localJob = job;
                        ThreadPool.QueueUserWorkItem(delegate
                        {
                            try { localJob(); }
                            catch { }
                            finally
                            {
                                if (Interlocked.Decrement(ref remaining) == 0)
                                {
                                    try { allDone.Set(); } catch { }
                                }
                            }
                        });
                    }
                    allDone.WaitOne(cfg.TimeoutMs + 1200);
                }
            }

            List<PartSearchSnippet> fused;
            string[] notesArr;
            lock (collectLock)
            {
                fused = FuseAndDeduplicateSnippets(collected, cleanedCore, 6);
                notesArr = providerNotes.ToArray();
            }

            List<ExtractedMechParam> extractedParams;
            List<string> standards;
            ExtractMechanicalParametersAndStandards(fused, cleanedCore, out extractedParams, out standards);

            List<object> snippetObjs = new List<object>();
            foreach (PartSearchSnippet sn in fused)
            {
                snippetObjs.Add(new Dictionary<string, object>
                {
                    { "sourceId", sn.SourceId },
                    { "sourceName", sn.SourceName },
                    { "title", sn.Title },
                    { "url", sn.Url },
                    { "summary", sn.Summary },
                    { "score", Math.Round(sn.Score, 2) }
                });
            }

            List<object> paramObjs = new List<object>();
            foreach (ExtractedMechParam ep in extractedParams)
            {
                paramObjs.Add(new Dictionary<string, object>
                {
                    { "key", ep.Key },
                    { "label", ep.Label },
                    { "valueText", ep.ValueText },
                    { "valueMm", ep.ValueMm },
                    { "source", ep.Source }
                });
            }

            string promptSummary = BuildPromptInjectionSummary(cleanedCore, fused, extractedParams, standards);
            sw.Stop();

            Dictionary<string, object> result = new Dictionary<string, object>
            {
                { "ok", true },
                { "query", cleanedCore },
                { "expandedQuery", expandedQuery },
                { "fromCache", false },
                { "elapsedMs", sw.ElapsedMilliseconds },
                { "snippets", snippetObjs.ToArray() },
                { "extractedParams", paramObjs.ToArray() },
                { "standards", standards.ToArray() },
                { "promptSummary", promptSummary },
                { "providerNotes", notesArr }
            };

            if (fused.Count > 0)
            {
                StoreCachedResult(cacheKey, result);
            }

            return result;
        }

        private void RunProviderSafe(
            string sourceId,
            string sourceName,
            string host,
            PartSearchConfig cfg,
            object collectLock,
            List<PartSearchSnippet> collected,
            List<string> notes,
            Func<List<PartSearchSnippet>> fetcher)
        {
            HostCircuitState state = GetHostState(host);
            DateTime now = DateTime.UtcNow;

            if (now < state.CooldownUntilUtc)
            {
                int secLeft = Math.Max(1, (int)(state.CooldownUntilUtc - now).TotalSeconds);
                lock (collectLock)
                {
                    notes.Add(sourceName + ": 处于防限流保护冷却期 (" + secLeft + "s)，已自动切源");
                }
                return;
            }

            // Polite per-host serialized pacing with small random jitter so we never burst a website
            bool entered = false;
            try
            {
                entered = Monitor.TryEnter(state.Gate, Math.Max(600, cfg.TimeoutMs / 2));
                if (!entered)
                {
                    lock (collectLock) { notes.Add(sourceName + ": 并发礼貌排队让行"); }
                    return;
                }

                double elapsedSinceLast = (DateTime.UtcNow - state.LastRequestUtc).TotalMilliseconds;
                int jitter;
                lock (_jitterRng) { jitter = _jitterRng.Next(120, 360); }
                int requiredWait = cfg.MinHostIntervalMs + jitter - (int)elapsedSinceLast;
                if (requiredWait > 0 && requiredWait < 2200)
                {
                    Thread.Sleep(requiredWait);
                }

                state.LastRequestUtc = DateTime.UtcNow;
                state.TotalRequests++;

                List<PartSearchSnippet> items = fetcher();
                if (items != null && items.Count > 0)
                {
                    state.ConsecutiveFailures = 0;
                    state.TotalHits += items.Count;
                    state.LastStatus = "ok (" + items.Count + ")";
                    lock (collectLock)
                    {
                        collected.AddRange(items);
                        notes.Add(sourceName + ": 命中 " + items.Count + " 条参考资料");
                    }
                }
                else
                {
                    state.LastStatus = "empty";
                }
            }
            catch (WebException wex)
            {
                HandleWebExceptionForCircuit(state, sourceName, wex, collectLock, notes);
            }
            catch (Exception ex)
            {
                state.ConsecutiveFailures++;
                if (state.ConsecutiveFailures >= 3)
                {
                    state.CooldownUntilUtc = DateTime.UtcNow.AddSeconds(180);
                }
                state.LastStatus = "error: " + ex.Message;
                lock (collectLock)
                {
                    notes.Add(sourceName + ": " + ex.Message);
                }
            }
            finally
            {
                if (entered) Monitor.Exit(state.Gate);
            }
        }

        private static void HandleWebExceptionForCircuit(
            HostCircuitState state,
            string sourceName,
            WebException wex,
            object collectLock,
            List<string> notes)
        {
            state.ConsecutiveFailures++;
            HttpWebResponse resp = wex.Response as HttpWebResponse;
            int code = resp != null ? (int)resp.StatusCode : 0;
            int cooldownSec = Math.Min(900, 60 * (1 << Math.Min(4, state.ConsecutiveFailures)));

            if (resp != null)
            {
                string retryAfter = resp.Headers["Retry-After"];
                int parsedRetry;
                if (!string.IsNullOrEmpty(retryAfter) && int.TryParse(retryAfter.Trim(), out parsedRetry))
                {
                    cooldownSec = Math.Max(cooldownSec, Math.Min(1800, parsedRetry));
                }
            }

            if (code == 429 || code == 403 || code == 503)
            {
                state.CooldownUntilUtc = DateTime.UtcNow.AddSeconds(cooldownSec);
                state.LastStatus = "rate-protected HTTP " + code;
                lock (collectLock)
                {
                    notes.Add(sourceName + ": 返回 HTTP " + code + "，断路器已自动开启 " + cooldownSec + "s 礼貌冷却");
                }
            }
            else
            {
                if (state.ConsecutiveFailures >= 2)
                {
                    state.CooldownUntilUtc = DateTime.UtcNow.AddSeconds(120);
                }
                state.LastStatus = "network-unavailable";
                lock (collectLock)
                {
                    notes.Add(sourceName + ": 网络超时或不可达，已自动降级");
                }
            }
        }

        private HttpWebRequest CreateCompliantGetRequest(string url, int timeoutMs, string accept)
        {
            HttpWebRequest req = (HttpWebRequest)WebRequest.Create(url);
            req.Method = "GET";
            req.UserAgent = HonestUserAgent;
            req.Accept = string.IsNullOrEmpty(accept) ? "application/json, text/xml, text/html;q=0.8" : accept;
            req.Headers["Accept-Language"] = "zh-CN,zh;q=0.9,en;q=0.6";
            req.AutomaticDecompression = DecompressionMethods.GZip | DecompressionMethods.Deflate;
            req.Timeout = timeoutMs;
            req.ReadWriteTimeout = timeoutMs;
            req.KeepAlive = true;
            req.AllowAutoRedirect = true;
            req.MaximumAutomaticRedirections = 3;
            return req;
        }

        private static bool LooksLikeAntiBotGate(HttpWebResponse resp, string body)
        {
            if (resp == null) return false;
            string finalHost = resp.ResponseUri != null ? resp.ResponseUri.Host.ToLowerInvariant() : "";
            string finalUrl = resp.ResponseUri != null ? resp.ResponseUri.AbsoluteUri.ToLowerInvariant() : "";
            if (finalHost.Contains("wappass.baidu.com") || finalUrl.Contains("captcha") || finalUrl.Contains("sec_verify"))
                return true;
            if (string.IsNullOrEmpty(body)) return false;
            if (body.Length < 2800 && (body.IndexOf("百度安全验证", StringComparison.OrdinalIgnoreCase) >= 0 ||
                body.IndexOf("请完成安全验证", StringComparison.OrdinalIgnoreCase) >= 0 ||
                body.IndexOf("g-recaptcha", StringComparison.OrdinalIgnoreCase) >= 0 ||
                body.IndexOf("cf-turnstile", StringComparison.OrdinalIgnoreCase) >= 0))
            {
                return true;
            }
            return false;
        }

        private string ReadResponseText(HttpWebRequest req, HostCircuitState hostState)
        {
            using (HttpWebResponse resp = (HttpWebResponse)req.GetResponse())
            using (Stream s = resp.GetResponseStream())
            using (StreamReader sr = new StreamReader(s, Encoding.UTF8))
            {
                char[] buf = new char[65536];
                StringBuilder sb = new StringBuilder();
                int total = 0;
                int n;
                while ((n = sr.Read(buf, 0, buf.Length)) > 0)
                {
                    sb.Append(buf, 0, n);
                    total += n;
                    if (total >= 262144) break; // Cap read at 256 KB
                }
                string text = sb.ToString();
                if (LooksLikeAntiBotGate(resp, text))
                {
                    // Strictly respect anti-bot/verification gates: trip cooldown immediately, never attempt bypass
                    if (hostState != null)
                    {
                        hostState.CooldownUntilUtc = DateTime.UtcNow.AddMinutes(10);
                        hostState.LastStatus = "verification-gate-cooldown";
                    }
                    throw new InvalidOperationException("目标站点返回安全验证页，已遵循合规策略停止请求该源并自动切源");
                }
                return text;
            }
        }

        private List<PartSearchSnippet> FetchBaiduBaikeCard(string coreSubject, PartSearchConfig cfg)
        {
            List<PartSearchSnippet> list = new List<PartSearchSnippet>();
            HostCircuitState hs = GetHostState("baike.baidu.com");

            // Extract concise noun candidates (e.g. "DN25平焊法兰" -> try "DN25平焊法兰", "平焊法兰", "法兰")
            List<string> candidates = BuildLemmaCandidates(coreSubject);
            JavaScriptSerializer js = new JavaScriptSerializer();

            foreach (string lemma in candidates)
            {
                string url = "https://baike.baidu.com/api/openapi/BaikeLemmaCardApi?scope=103&format=json&appid=379020&bk_key="
                    + Uri.EscapeDataString(lemma) + "&bk_length=700";
                HttpWebRequest req = CreateCompliantGetRequest(url, cfg.TimeoutMs, "application/json");
                string raw = ReadResponseText(req, hs);
                if (string.IsNullOrEmpty(raw) || raw.Trim() == "{}") continue;

                Dictionary<string, object> obj = js.DeserializeObject(raw) as Dictionary<string, object>;
                if (obj == null) continue;

                string abstractText = StripHtml(GetDictStr(obj, "abstract"));
                string title = StripHtml(GetDictStr(obj, "title"));
                string itemUrl = GetDictStr(obj, "url");
                if (string.IsNullOrEmpty(itemUrl))
                    itemUrl = "https://baike.baidu.com/item/" + Uri.EscapeDataString(lemma);

                // Also extract structured card key-value attributes (e.g. 标准编号、公称通径、外径、材质)
                StringBuilder cardAttrs = new StringBuilder();
                object cardObj;
                if (obj.TryGetValue("card", out cardObj) && cardObj is object[])
                {
                    foreach (object cItem in (object[])cardObj)
                    {
                        Dictionary<string, object> cd = cItem as Dictionary<string, object>;
                        if (cd == null) continue;
                        string kName = StripHtml(GetDictStr(cd, "name"));
                        string valStr = "";
                        object vArr;
                        if (cd.TryGetValue("value", out vArr) && vArr is object[])
                        {
                            List<string> parts = new List<string>();
                            foreach (object vp in (object[])vArr)
                            {
                                string sv = StripHtml(Convert.ToString(vp));
                                if (!string.IsNullOrEmpty(sv)) parts.Add(sv);
                            }
                            valStr = string.Join("、", parts.ToArray());
                        }
                        if (!string.IsNullOrEmpty(kName) && !string.IsNullOrEmpty(valStr))
                        {
                            if (cardAttrs.Length > 0) cardAttrs.Append("；");
                            cardAttrs.Append(kName).Append("：").Append(valStr);
                        }
                    }
                }

                string combined = abstractText;
                if (cardAttrs.Length > 0)
                {
                    combined = string.IsNullOrEmpty(combined)
                        ? cardAttrs.ToString()
                        : (combined + " 【百科属性】" + cardAttrs.ToString());
                }

                if (!string.IsNullOrEmpty(combined))
                {
                    list.Add(new PartSearchSnippet
                    {
                        SourceId = "baike_baidu",
                        SourceName = "百度百科",
                        Title = string.IsNullOrEmpty(title) ? lemma : title,
                        Url = itemUrl,
                        Summary = TruncateClean(combined, 420),
                        Score = 1.25
                    });
                    break;
                }
            }
            return list;
        }

        private List<PartSearchSnippet> FetchZhWikipediaApi(string coreSubject, PartSearchConfig cfg)
        {
            List<PartSearchSnippet> list = new List<PartSearchSnippet>();
            HostCircuitState hs = GetHostState("zh.wikipedia.org");
            JavaScriptSerializer js = new JavaScriptSerializer();

            string searchUrl = "https://zh.wikipedia.org/w/api.php?action=query&list=search&srsearch="
                + Uri.EscapeDataString(coreSubject) + "&utf8=1&format=json&srlimit=2";
            HttpWebRequest req = CreateCompliantGetRequest(searchUrl, cfg.TimeoutMs, "application/json");
            string raw = ReadResponseText(req, hs);
            Dictionary<string, object> root = js.DeserializeObject(raw) as Dictionary<string, object>;
            if (root == null) return list;

            object queryObj;
            if (!root.TryGetValue("query", out queryObj)) return list;
            Dictionary<string, object> qDict = queryObj as Dictionary<string, object>;
            if (qDict == null) return list;

            object searchArrObj;
            if (!qDict.TryGetValue("search", out searchArrObj) || !(searchArrObj is object[])) return list;

            foreach (object item in (object[])searchArrObj)
            {
                Dictionary<string, object> d = item as Dictionary<string, object>;
                if (d == null) continue;
                string title = GetDictStr(d, "title");
                string snippet = StripHtml(GetDictStr(d, "snippet"));
                if (string.IsNullOrEmpty(title) || string.IsNullOrEmpty(snippet)) continue;

                list.Add(new PartSearchSnippet
                {
                    SourceId = "wiki_zh",
                    SourceName = "中文维基百科",
                    Title = title,
                    Url = "https://zh.wikipedia.org/wiki/" + Uri.EscapeDataString(title),
                    Summary = TruncateClean(snippet, 360),
                    Score = 1.05
                });
            }
            return list;
        }

        private List<PartSearchSnippet> FetchBingCnRss(string expandedQuery, PartSearchConfig cfg)
        {
            List<PartSearchSnippet> list = new List<PartSearchSnippet>();
            HostCircuitState hs = GetHostState("cn.bing.com");
            string url = "https://cn.bing.com/search?q=" + Uri.EscapeDataString(expandedQuery) + "&format=rss&mkt=zh-CN";
            HttpWebRequest req = CreateCompliantGetRequest(url, cfg.TimeoutMs, "application/rss+xml, text/xml, application/xml");
            string xml = ReadResponseText(req, hs);
            if (string.IsNullOrEmpty(xml)) return list;

            MatchCollection items = Regex.Matches(xml, @"<item>([\s\S]*?)</item>", RegexOptions.IgnoreCase);
            int rank = 0;
            foreach (Match m in items)
            {
                if (rank >= 4) break;
                string block = m.Groups[1].Value;
                string title = StripHtml(ExtractXmlTag(block, "title"));
                string link = ExtractXmlTag(block, "link").Trim();
                string desc = StripHtml(ExtractXmlTag(block, "description"));
                if (string.IsNullOrEmpty(title) || string.IsNullOrEmpty(desc)) continue;

                list.Add(new PartSearchSnippet
                {
                    SourceId = "bing_cn",
                    SourceName = "必应国内搜索",
                    Title = TruncateClean(title, 90),
                    Url = link,
                    Summary = TruncateClean(desc, 360),
                    Score = Math.Max(0.7, 1.15 - rank * 0.1)
                });
                rank++;
            }
            return list;
        }

        private List<PartSearchSnippet> FetchSoBaikeSummary(string coreSubject, PartSearchConfig cfg)
        {
            List<PartSearchSnippet> list = new List<PartSearchSnippet>();
            HostCircuitState hs = GetHostState("baike.so.com");
            List<string> candidates = BuildLemmaCandidates(coreSubject);

            foreach (string lemma in candidates)
            {
                string url = "https://baike.so.com/doc/search?word=" + Uri.EscapeDataString(lemma);
                HttpWebRequest req = CreateCompliantGetRequest(url, cfg.TimeoutMs, "text/html,application/xhtml+xml");
                string html = ReadResponseText(req, hs);
                if (string.IsNullOrEmpty(html)) continue;

                string title = "";
                Match tm = Regex.Match(html, @"<title[^>]*>([\s\S]*?)</title>", RegexOptions.IgnoreCase);
                if (tm.Success)
                {
                    title = StripHtml(tm.Groups[1].Value).Replace("_360百科", "").Trim();
                }

                string desc = "";
                Match dm = Regex.Match(html, "<meta[^>]+name\\s*=\\s*[\"\']?description[\"\']?[^>]+content\\s*=\\s*[\"\']([^\"\']+)[\"\']", RegexOptions.IgnoreCase);
                if (!dm.Success)
                {
                    dm = Regex.Match(html, "<meta[^>]+content\\s*=\\s*[\"\']([^\"\']+)[\"\'][^>]+name\\s*=\\s*[\"\']?description[\"\']?", RegexOptions.IgnoreCase);
                }
                if (dm.Success)
                {
                    desc = StripHtml(dm.Groups[1].Value);
                }

                if (!string.IsNullOrEmpty(desc) && desc.Length >= 16 && IsRelevantToSubject(title + " " + desc, lemma))
                {
                    list.Add(new PartSearchSnippet
                    {
                        SourceId = "baike_so",
                        SourceName = "360百科",
                        Title = string.IsNullOrEmpty(title) ? lemma : TruncateClean(title, 64),
                        Url = url,
                        Summary = TruncateClean(desc, 400),
                        Score = 1.18
                    });
                    break;
                }
            }
            return list;
        }

        private List<PartSearchSnippet> FetchBochaSearch(string expandedQuery, PartSearchConfig cfg)
        {
            List<PartSearchSnippet> list = new List<PartSearchSnippet>();
            HostCircuitState hs = GetHostState("api.bochaai.com");
            JavaScriptSerializer js = new JavaScriptSerializer();

            HttpWebRequest req = (HttpWebRequest)WebRequest.Create("https://api.bochaai.com/v1/web-search");
            req.Method = "POST";
            req.UserAgent = HonestUserAgent;
            req.ContentType = "application/json; charset=utf-8";
            req.Accept = "application/json";
            req.Headers["Authorization"] = "Bearer " + cfg.BochaApiKey;
            req.AutomaticDecompression = DecompressionMethods.GZip | DecompressionMethods.Deflate;
            req.Timeout = cfg.TimeoutMs;
            req.ReadWriteTimeout = cfg.TimeoutMs;

            byte[] payload = Encoding.UTF8.GetBytes(js.Serialize(new Dictionary<string, object>
            {
                { "query", expandedQuery },
                { "summary", true },
                { "count", 5 }
            }));
            req.ContentLength = payload.Length;
            using (Stream rs = req.GetRequestStream())
            {
                rs.Write(payload, 0, payload.Length);
            }

            string raw = ReadResponseText(req, hs);
            Dictionary<string, object> root = js.DeserializeObject(raw) as Dictionary<string, object>;
            if (root == null) return list;

            Dictionary<string, object> dataDict = root.ContainsKey("data") ? root["data"] as Dictionary<string, object> : root;
            if (dataDict == null) return list;
            Dictionary<string, object> webPages = dataDict.ContainsKey("webPages") ? dataDict["webPages"] as Dictionary<string, object> : dataDict;
            object valObj;
            if (webPages != null && webPages.TryGetValue("value", out valObj) && valObj is object[])
            {
                int idx = 0;
                foreach (object item in (object[])valObj)
                {
                    Dictionary<string, object> d = item as Dictionary<string, object>;
                    if (d == null) continue;
                    string title = StripHtml(GetDictStr(d, "name"));
                    string summary = StripHtml(GetDictStr(d, "summary"));
                    if (string.IsNullOrEmpty(summary)) summary = StripHtml(GetDictStr(d, "snippet"));
                    string url = GetDictStr(d, "url");
                    if (string.IsNullOrEmpty(title) || string.IsNullOrEmpty(summary)) continue;
                    list.Add(new PartSearchSnippet
                    {
                        SourceId = "bocha_api",
                        SourceName = "博查AI搜索",
                        Title = TruncateClean(title, 90),
                        Url = url,
                        Summary = TruncateClean(summary, 420),
                        Score = 1.4 - idx * 0.08
                    });
                    idx++;
                    if (idx >= 4) break;
                }
            }
            return list;
        }

        private List<PartSearchSnippet> FetchSearxngJson(string expandedQuery, PartSearchConfig cfg)
        {
            List<PartSearchSnippet> list = new List<PartSearchSnippet>();
            string baseUrl = cfg.SearxngBaseUrl.TrimEnd('/');
            string host = ExtractHost(baseUrl, "searxng");
            HostCircuitState hs = GetHostState(host);

            string url = baseUrl + "/search?q=" + Uri.EscapeDataString(expandedQuery) + "&format=json&language=zh-CN";
            HttpWebRequest req = CreateCompliantGetRequest(url, cfg.TimeoutMs, "application/json");
            string raw = ReadResponseText(req, hs);
            JavaScriptSerializer js = new JavaScriptSerializer();
            Dictionary<string, object> root = js.DeserializeObject(raw) as Dictionary<string, object>;
            if (root == null) return list;

            object resObj;
            if (root.TryGetValue("results", out resObj) && resObj is object[])
            {
                int idx = 0;
                foreach (object item in (object[])resObj)
                {
                    Dictionary<string, object> d = item as Dictionary<string, object>;
                    if (d == null) continue;
                    string title = StripHtml(GetDictStr(d, "title"));
                    string content = StripHtml(GetDictStr(d, "content"));
                    string link = GetDictStr(d, "url");
                    if (string.IsNullOrEmpty(title) || string.IsNullOrEmpty(content)) continue;
                    list.Add(new PartSearchSnippet
                    {
                        SourceId = "searxng",
                        SourceName = "SearXNG聚合",
                        Title = TruncateClean(title, 90),
                        Url = link,
                        Summary = TruncateClean(content, 400),
                        Score = 1.3 - idx * 0.08
                    });
                    idx++;
                    if (idx >= 4) break;
                }
            }
            return list;
        }

        private List<PartSearchSnippet> FetchCustomSearchApi(string expandedQuery, PartSearchConfig cfg)
        {
            List<PartSearchSnippet> list = new List<PartSearchSnippet>();
            string baseUrl = cfg.CustomSearchApiUrl.Trim();
            string host = ExtractHost(baseUrl, "custom-api");
            HostCircuitState hs = GetHostState(host);

            string url = baseUrl.Contains("?")
                ? (baseUrl + "&q=" + Uri.EscapeDataString(expandedQuery))
                : (baseUrl + "?q=" + Uri.EscapeDataString(expandedQuery));
            HttpWebRequest req = CreateCompliantGetRequest(url, cfg.TimeoutMs, "application/json");
            if (!string.IsNullOrEmpty(cfg.CustomSearchApiKey))
            {
                req.Headers["Ocp-Apim-Subscription-Key"] = cfg.CustomSearchApiKey;
                req.Headers["Authorization"] = "Bearer " + cfg.CustomSearchApiKey;
            }
            string raw = ReadResponseText(req, hs);
            JavaScriptSerializer js = new JavaScriptSerializer();
            Dictionary<string, object> root = js.DeserializeObject(raw) as Dictionary<string, object>;
            if (root == null) return list;

            // Support Bing Web Search v7 `webPages.value` or generic `results`
            Dictionary<string, object> wp = root.ContainsKey("webPages") ? root["webPages"] as Dictionary<string, object> : null;
            object arrObj = null;
            if (wp != null) wp.TryGetValue("value", out arrObj);
            if (arrObj == null) root.TryGetValue("results", out arrObj);

            if (arrObj is object[])
            {
                int idx = 0;
                foreach (object item in (object[])arrObj)
                {
                    Dictionary<string, object> d = item as Dictionary<string, object>;
                    if (d == null) continue;
                    string title = StripHtml(GetDictStr(d, "name"));
                    if (string.IsNullOrEmpty(title)) title = StripHtml(GetDictStr(d, "title"));
                    string snippet = StripHtml(GetDictStr(d, "snippet"));
                    if (string.IsNullOrEmpty(snippet)) snippet = StripHtml(GetDictStr(d, "content"));
                    string link = GetDictStr(d, "url");
                    if (string.IsNullOrEmpty(title) || string.IsNullOrEmpty(snippet)) continue;
                    list.Add(new PartSearchSnippet
                    {
                        SourceId = "custom_api",
                        SourceName = "官方搜索API",
                        Title = TruncateClean(title, 90),
                        Url = link,
                        Summary = TruncateClean(snippet, 400),
                        Score = 1.35 - idx * 0.08
                    });
                    idx++;
                    if (idx >= 4) break;
                }
            }
            return list;
        }

        private static readonly Regex NonEngineeringNoisePattern = new Regex(
            @"(?:故宫博物院|山水画|游春图|展子虔|绢本|即梦AI|可灵AI|Seedance|视频生成|图片生成|汉语词语|词语释义|父母生成|小学生一看就懂|等于多少厘米|小豆子|绿豆|ISBN\s*[:：]?\s*978|撰写的专业著作|数字后面的单位是英寸)",
            RegexOptions.IgnoreCase | RegexOptions.Compiled);

        private static readonly HashSet<string> TooGenericSingleLemmas = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
        {
            "电机", "马达", "生成", "设计", "制作", "建模", "模型", "零件", "标准", "尺寸", "规格", "参数", "结构"
        };

        private static bool IsRelevantToSubject(string text, string subject)
        {
            if (string.IsNullOrEmpty(text) || string.IsNullOrEmpty(subject)) return false;
            if (NonEngineeringNoisePattern.IsMatch(text)) return false;

            string hay = text.ToLowerInvariant();
            string sub = subject.ToLowerInvariant();
            if (sub.Length >= 3 && hay.Contains(sub)) return true;

            // Strip pure measurement units (e.g. "10mm", "50cm", "25毫米") so a page about "10mm=1cm" never matches "10mm石英比色皿"
            string subWithoutUnits = Regex.Replace(sub, @"\b\d+(?:\.\d+)?\s*(?:mm|cm|m|in|inch|毫米|厘米|寸|号|#)\b", " ");

            // 1. Check true alphanumeric engineering model codes (must contain letters+digits like 608zz, 42byg, nema17, dn25, kf25, sg90, mg996r, or 3+ digit bearing/motor series like 608, 775)
            bool hasModelCodeInQuery = false;
            bool matchedModelCode = false;
            foreach (Match am in Regex.Matches(subWithoutUnits, @"(?:[a-z]{1,6}\d{1,4}[a-z0-9]*|\d{2,4}[a-z]{1,4}[a-z0-9]*|\b(?:60\d|62\d|68\d|69\d|600\d|620\d|550|775|795|895|995)\b)"))
            {
                string code = am.Value.Trim();
                if (code.Length < 3) continue;
                hasModelCodeInQuery = true;
                if (hay.Contains(code))
                {
                    matchedModelCode = true;
                    break;
                }
            }

            // 2. Match meaningful >=2-char Chinese mechanical noun bigrams (excluding action/unit filler words)
            string cleanCjkSub = Regex.Replace(subWithoutUnits, @"(?:生成|设计|制作|建模|创建|绘制|毫米|厘米|直径|外径|内径|尺寸|规格|参数|标准)", " ");
            bool hasCjkNounInQuery = false;
            bool matchedCjkNoun = false;
            foreach (Match cm in Regex.Matches(cleanCjkSub, @"[\u4e00-\u9fa5]{2,}"))
            {
                string run = cm.Value;
                hasCjkNounInQuery = true;
                if (hay.Contains(run))
                {
                    matchedCjkNoun = true;
                    break;
                }
                for (int i = 0; i + 1 < run.Length; i++)
                {
                    string bg = run.Substring(i, 2);
                    if (bg == "一个" || bg == "一块" || bg == "一套") continue;
                    if (hay.Contains(bg))
                    {
                        matchedCjkNoun = true;
                        break;
                    }
                }
                if (matchedCjkNoun) break;
            }

            if (hasCjkNounInQuery && matchedCjkNoun) return true;
            if (hasModelCodeInQuery && matchedModelCode && !hasCjkNounInQuery) return true;
            if (matchedModelCode && Regex.IsMatch(hay, @"(?:轴承|电机|法兰|齿轮|螺母|螺栓|螺钉|舵机|导轨|丝杠|联轴器|比色皿|定植篮|mm|毫米)")) return true;
            return false;
        }

        private static List<PartSearchSnippet> FuseAndDeduplicateSnippets(
            List<PartSearchSnippet> raw,
            string subject,
            int limit)
        {
            Dictionary<string, PartSearchSnippet> dedup = new Dictionary<string, PartSearchSnippet>(StringComparer.OrdinalIgnoreCase);
            Match codeMatch = Regex.Match(subject ?? "", @"(?:[A-Za-z]{1,6}\d{1,4}[A-Za-z0-9]*|\d{2,4}[A-Za-z]{1,4}[A-Za-z0-9]*|\b(?:60\d|62\d|775|895)\b)");
            string primaryCode = codeMatch.Success ? codeMatch.Value : "";

            foreach (PartSearchSnippet item in raw)
            {
                if (item == null || string.IsNullOrEmpty(item.Summary)) continue;
                if (!IsRelevantToSubject(item.Title + " " + item.Summary, subject)) continue;
                string key = !string.IsNullOrEmpty(item.Url) ? item.Url : (item.SourceId + ":" + item.Title);
                double bonus = 0;
                if (Regex.IsMatch(item.Summary, @"\d+(?:\.\d+)?\s*(?:mm|毫米|cm|厘米|[×xX*]\s*\d+)"))
                    bonus += 0.45;
                if (Regex.IsMatch(item.Summary, @"(?:外径|内径|孔径|厚度|孔距|螺距|模数|止口|轴径|GB/T|ISO|DIN)"))
                    bonus += 0.35;
                if (!string.IsNullOrEmpty(subject) && item.Title.IndexOf(subject, StringComparison.OrdinalIgnoreCase) >= 0)
                    bonus += 0.45;
                if (!string.IsNullOrEmpty(primaryCode) && (item.Title + " " + item.Summary).IndexOf(primaryCode, StringComparison.OrdinalIgnoreCase) >= 0)
                    bonus += 0.55;

                PartSearchSnippet existing;
                if (dedup.TryGetValue(key, out existing))
                {
                    existing.Score = Math.Max(existing.Score, item.Score + bonus) + 0.15;
                }
                else
                {
                    item.Score += bonus;
                    dedup[key] = item;
                }
            }

            List<PartSearchSnippet> sorted = new List<PartSearchSnippet>(dedup.Values);
            sorted.Sort(delegate(PartSearchSnippet a, PartSearchSnippet b)
            {
                return b.Score.CompareTo(a.Score);
            });
            if (sorted.Count > limit) sorted.RemoveRange(limit, sorted.Count - limit);
            return sorted;
        }

        private static void ExtractMechanicalParametersAndStandards(
            List<PartSearchSnippet> snippets,
            string subject,
            out List<ExtractedMechParam> parameters,
            out List<string> standards)
        {
            parameters = new List<ExtractedMechParam>();
            standards = new List<string>();
            HashSet<string> seenStd = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            HashSet<string> seenParamKey = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            bool isFlangeQuery = !string.IsNullOrEmpty(subject) && subject.IndexOf("法兰", StringComparison.OrdinalIgnoreCase) >= 0;

            foreach (PartSearchSnippet sn in snippets)
            {
                string text = sn.Title + " " + sn.Summary;

                // Extract Standard designations (GB/T, ISO, DIN, JB/T, HG/T)
                foreach (Match sm in Regex.Matches(text, @"\b(?:GB/T|GB|ISO|DIN|JB/T|HG/T|NY/T)\s*\d+(?:[.-]\d+)?\b", RegexOptions.IgnoreCase))
                {
                    string std = Regex.Replace(sm.Value.ToUpperInvariant(), @"\s+", " ");
                    if (seenStd.Add(std)) standards.Add(std);
                }

                // Extract 3D envelope L x W x H
                Match boxMatch = Regex.Match(text, @"(\d+(?:\.\d+)?)\s*[×xX*]\s*(\d+(?:\.\d+)?)\s*[×xX*]\s*(\d+(?:\.\d+)?)\s*(mm|毫米|cm|厘米)?", RegexOptions.IgnoreCase);
                if (boxMatch.Success && seenParamKey.Add("envelope_3d"))
                {
                    double mul = IsCmUnit(boxMatch.Groups[4].Value) ? 10.0 : 1.0;
                    double l = ParseDoubleSafe(boxMatch.Groups[1].Value) * mul;
                    double w = ParseDoubleSafe(boxMatch.Groups[2].Value) * mul;
                    double h = ParseDoubleSafe(boxMatch.Groups[3].Value) * mul;
                    if (l > 0.5 && w > 0.5 && h > 0.2 && l <= 5000)
                    {
                        parameters.Add(new ExtractedMechParam
                        {
                            Key = "envelope_3d",
                            Label = "长×宽×高包络",
                            ValueText = FormatMm(l) + "×" + FormatMm(w) + "×" + FormatMm(h) + " mm",
                            ValueMm = l,
                            Source = sn.SourceName
                        });
                    }
                }

                // Named mechanical dimension patterns (avoid extracting pipe OD as flange OD!)
                if (isFlangeQuery)
                {
                    ExtractNamedMm(text, sn.SourceName, "outer_d", "法兰外径", @"(?:法兰外径|法兰盘外径|外径D)\s*[:：=约为ΦφØø]*\s*(\d+(?:\.\d+)?)\s*(mm|毫米|cm|厘米)?(?!\s*[~～\-—至]\s*\d)", seenParamKey, parameters);
                    ExtractNamedMm(text, sn.SourceName, "pipe_od", "适配管外径", @"(?:钢管外径|管道外径|管外径|接管外径)\s*[:：=约为ΦφØø]*\s*(\d+(?:\.\d+)?)\s*(mm|毫米|cm|厘米)?(?!\s*[~～\-—至]\s*\d)", seenParamKey, parameters);
                }
                else
                {
                    ExtractNamedMm(text, sn.SourceName, "outer_d", "外径/直径", @"(?:外径|公称外径|大径|盘径|口径|OD)\s*(?:（[A-Za-z]）|\([A-Za-z]\))?\s*[DΦφØø:：=约为]*\s*(\d+(?:\.\d+)?)\s*(mm|毫米|cm|厘米)?(?!\s*[~～\-—至以下]+\s*\d)", seenParamKey, parameters);
                }
                ExtractNamedMm(text, sn.SourceName, "inner_d", "内径/孔径", @"(?:内径|孔径|轴径|通孔|内孔|ID)\s*(?:（[A-Za-z]）|\([A-Za-z]\))?\s*[dΦφØø:：=约为]*\s*(\d+(?:\.\d+)?)\s*(mm|毫米|cm|厘米)?(?!\s*[~～\-—至以下]+\s*\d)", seenParamKey, parameters);
                ExtractNamedMm(text, sn.SourceName, "thickness", "厚度/宽度", @"(?:壁厚|板厚|厚度|宽度|盘厚)\s*(?:（[A-Za-z]）|\([A-Za-z]\))?\s*[tBC:：=约为]*\s*(\d+(?:\.\d+)?)\s*(mm|毫米|cm|厘米)?(?!\s*[~～\-—至以下]+\s*\d)", seenParamKey, parameters);
                ExtractNamedMm(text, sn.SourceName, "height", "高度/总长", @"(?:总高|高度|中心高|机身长|总长)\s*[HL:：=约为]*\s*(\d+(?:\.\d+)?)\s*(mm|毫米|cm|厘米)?(?!\s*[~～\-—至以下]+\s*\d)", seenParamKey, parameters);
                ExtractNamedMm(text, sn.SourceName, "hole_pitch", "孔距/分度圆", @"(?:孔距|中心距|螺栓孔中心圆|分度圆|PCD)\s*[K:：=约为]*\s*(\d+(?:\.\d+)?)\s*(mm|毫米|cm|厘米)?(?!\s*[~～\-—至以下]+\s*\d)", seenParamKey, parameters);
                ExtractNamedMm(text, sn.SourceName, "gear_mod", "齿轮模数", @"模数\s*m?\s*[:：=为]?\s*(\d+(?:\.\d+)?)", seenParamKey, parameters);

                Match threadMatch = Regex.Match(text, @"\b(M(?:1\.6|2|2\.5|3|4|5|6|8|10|12|14|16|18|20|24|30)(?:[×xX]\d+(?:\.\d+)?)?)\b");
                if (threadMatch.Success && seenParamKey.Add("thread_spec"))
                {
                    parameters.Add(new ExtractedMechParam
                    {
                        Key = "thread_spec",
                        Label = "公制螺纹规格",
                        ValueText = threadMatch.Groups[1].Value.ToUpperInvariant(),
                        ValueMm = 0,
                        Source = sn.SourceName
                    });
                }
            }

            // Geometric sanity check: drop outer_d or inner_d if outer_d <= inner_d
            ExtractedMechParam odP = parameters.Find(delegate(ExtractedMechParam p) { return p.Key == "outer_d"; });
            ExtractedMechParam idP = parameters.Find(delegate(ExtractedMechParam p) { return p.Key == "inner_d"; });
            if (odP != null && idP != null && odP.ValueMm <= idP.ValueMm)
            {
                parameters.Remove(idP);
            }
        }

        private static void ExtractNamedMm(
            string text,
            string sourceName,
            string key,
            string label,
            string pattern,
            HashSet<string> seenKeys,
            List<ExtractedMechParam> list)
        {
            if (seenKeys.Contains(key)) return;
            Match m = Regex.Match(text, pattern, RegexOptions.IgnoreCase);
            if (!m.Success) return;
            double v = ParseDoubleSafe(m.Groups[1].Value);
            if (m.Groups.Count > 2 && IsCmUnit(m.Groups[2].Value)) v *= 10.0;
            if (v <= 0.1 || v > 5000) return;
            seenKeys.Add(key);
            list.Add(new ExtractedMechParam
            {
                Key = key,
                Label = label,
                ValueText = key == "gear_mod" ? ("m=" + FormatMm(v)) : (FormatMm(v) + " mm"),
                ValueMm = v,
                Source = sourceName
            });
        }

        private static string BuildPromptInjectionSummary(
            string query,
            List<PartSearchSnippet> snippets,
            List<ExtractedMechParam> extracted,
            List<string> standards)
        {
            if (snippets.Count == 0 && extracted.Count == 0) return "";
            StringBuilder sb = new StringBuilder();
            sb.Append("【联网百科与搜索引擎实测检索参考（目标零件：").Append(query).Append("）】\n");
            if (standards.Count > 0)
            {
                sb.Append("- 匹配技术标准：").Append(string.Join(" / ", standards.ToArray())).Append("\n");
            }
            if (extracted.Count > 0)
            {
                List<string> kv = new List<string>();
                foreach (ExtractedMechParam p in extracted)
                {
                    kv.Add(p.Label + "=" + p.ValueText);
                }
                sb.Append("- 百科抽取的参考尺寸参数：").Append(string.Join("，", kv.ToArray())).Append("（若用户在规格书中明确指定了具体数字，以用户数字为准；未指定项采用此百科标准参数）\n");
            }
            int maxSnip = Math.Min(2, snippets.Count);
            for (int i = 0; i < maxSnip; i++)
            {
                PartSearchSnippet s = snippets[i];
                sb.Append("- [").Append(s.SourceName).Append(" · ").Append(s.Title).Append("] ")
                  .Append(TruncateClean(s.Summary, 220)).Append("\n");
            }
            return sb.ToString().Trim();
        }

        public static string ExtractCorePartSubject(string rawInput)
        {
            if (string.IsNullOrEmpty(rawInput)) return "";
            Match mdName = Regex.Match(rawInput, @"零件名称\**\s*[:：]\s*([^\r\n]+)");
            if (mdName.Success)
            {
                string val = mdName.Groups[1].Value.Trim();
                val = Regex.Replace(val, @"^\[.*?\]$|^（.*?）$|^\(.*?\)$", "").Trim();
                if (!string.IsNullOrEmpty(val) && !val.StartsWith("请填写", StringComparison.Ordinal) && !val.StartsWith("[必填", StringComparison.Ordinal))
                    return TruncateClean(val, 48);
            }

            string[] lines = rawInput.Trim().Split(new[] { '\r', '\n' }, StringSplitOptions.RemoveEmptyEntries);
            string firstLine = "";
            foreach (string ln in lines)
            {
                string trimmedLn = Regex.Replace(ln, @"^[#*\-\s]+", "").Trim();
                if (!string.IsNullOrEmpty(trimmedLn))
                {
                    firstLine = trimmedLn;
                    break;
                }
            }
            if (string.IsNullOrEmpty(firstLine)) return "";

            // Strip conversational verbs even without "一个" (e.g. "生成42byg 电机", "帮我画DN25法兰")
            firstLine = Regex.Replace(
                firstLine,
                @"^(?:请帮我|帮我|麻烦|请|帮|设计|生成|制作|创建|绘制|画|建模|构建|输出|写|做|来|要)+(?:一个|一块|一套|一对|两个|个|件|款)?\s*",
                "",
                RegexOptions.IgnoreCase);
            int stopIdx = firstLine.IndexOfAny(new[] { '，', ',', '。', '；', ';' });
            if (stopIdx > 2) firstLine = firstLine.Substring(0, stopIdx);
            firstLine = Regex.Replace(
                firstLine,
                @"(?:的)?(?:3d模型|三维模型|scad代码|openscad代码|参数化代码|模型|代码)\s*$",
                "",
                RegexOptions.IgnoreCase);
            return TruncateClean(firstLine.Trim(), 48);
        }

        private static string BuildMechanicalExpandedQuery(string coreSubject)
        {
            string enriched = coreSubject;
            if (Regex.IsMatch(enriched, @"\b(?:20|28|35|42|57|60|86)byg[h]?\d*\b", RegexOptions.IgnoreCase) &&
                enriched.IndexOf("步进", StringComparison.OrdinalIgnoreCase) < 0)
            {
                enriched = enriched + " 步进电机 安装孔距";
            }
            else if (Regex.IsMatch(enriched, @"\b6[02789]\d{1,2}(?:zz|-?2rs)?\b", RegexOptions.IgnoreCase) &&
                     enriched.IndexOf("内径", StringComparison.OrdinalIgnoreCase) < 0)
            {
                enriched = enriched + " 轴承 内径 外径 厚度";
            }
            else if (enriched.IndexOf("法兰", StringComparison.OrdinalIgnoreCase) >= 0)
            {
                enriched = enriched + " GB/T 9119 法兰外径 螺栓孔中心圆";
            }
            else if (enriched.IndexOf("比色皿", StringComparison.OrdinalIgnoreCase) >= 0)
            {
                enriched = enriched + " 外形尺寸 光程 12.5 45";
            }

            if (Regex.IsMatch(enriched, @"尺寸|规格|参数|标准"))
                return enriched + " mm";
            return enriched + " 外形尺寸 标准参数 mm";
        }

        private static List<string> BuildLemmaCandidates(string subject)
        {
            List<string> list = new List<string>();
            if (string.IsNullOrEmpty(subject)) return list;
            string clean = Regex.Replace(subject, @"（[\s\S]*?）|\([\s\S]*?\)", " ").Trim();
            string compactNoSpace = Regex.Replace(clean, @"\s+", "");
            if (!string.IsNullOrEmpty(compactNoSpace) && !TooGenericSingleLemmas.Contains(compactNoSpace))
                list.Add(compactNoSpace);
            if (!string.IsNullOrEmpty(clean) && !list.Contains(clean) && !TooGenericSingleLemmas.Contains(clean))
                list.Add(clean);

            // Domain-specific compound lemma enrichment (e.g. "42byg电机" -> "42步进电机", "步进电机")
            if (Regex.IsMatch(clean, @"42byg", RegexOptions.IgnoreCase))
            {
                if (!list.Contains("42步进电机")) list.Add("42步进电机");
                if (!list.Contains("步进电机")) list.Add("步进电机");
            }
            else if (Regex.IsMatch(clean, @"57byg", RegexOptions.IgnoreCase))
            {
                if (!list.Contains("57步进电机")) list.Add("57步进电机");
                if (!list.Contains("步进电机")) list.Add("步进电机");
            }

            // Extract pure Chinese mechanical noun phrases (never falling back to overly broad 2-char "电机" / "生成")
            MatchCollection cjkMatches = Regex.Matches(clean, @"[\u4e00-\u9fa5]{2,}");
            if (cjkMatches.Count > 0)
            {
                StringBuilder allCjk = new StringBuilder();
                foreach (Match m in cjkMatches)
                {
                    if (m.Value != "毫米" && m.Value != "直径" && m.Value != "尺寸" && m.Value != "生成" && m.Value != "设计")
                        allCjk.Append(m.Value);
                }
                string joined = allCjk.ToString();
                if (joined.Length >= 2 && !TooGenericSingleLemmas.Contains(joined) && !list.Contains(joined))
                    list.Add(joined);

                string trimmedSuffix = Regex.Replace(joined, @"(?:支架|固定座|安装座|测量座|实验架|收纳架|保护壳|外壳)$", "");
                if (trimmedSuffix.Length >= 2 && !TooGenericSingleLemmas.Contains(trimmedSuffix) && !list.Contains(trimmedSuffix))
                    list.Add(trimmedSuffix);
                if (trimmedSuffix.Length >= 4)
                {
                    string tail3 = trimmedSuffix.Substring(trimmedSuffix.Length - 3);
                    string tail2 = trimmedSuffix.Substring(trimmedSuffix.Length - 2);
                    if (!TooGenericSingleLemmas.Contains(tail3) && !list.Contains(tail3)) list.Add(tail3);
                    if (!TooGenericSingleLemmas.Contains(tail2) && !list.Contains(tail2)) list.Add(tail2);
                }
            }
            return list;
        }

        private HostCircuitState GetHostState(string host)
        {
            string key = string.IsNullOrEmpty(host) ? "default" : host.ToLowerInvariant();
            lock (_hostLock)
            {
                HostCircuitState st;
                if (!_hosts.TryGetValue(key, out st))
                {
                    st = new HostCircuitState();
                    _hosts[key] = st;
                }
                return st;
            }
        }

        private Dictionary<string, object> BuildProviderStatus(string id, string name, bool enabled, string host, bool configured)
        {
            HostCircuitState st = GetHostState(host);
            bool cooling = DateTime.UtcNow < st.CooldownUntilUtc;
            int cooldownRemaining = cooling ? Math.Max(1, (int)(st.CooldownUntilUtc - DateTime.UtcNow).TotalSeconds) : 0;
            return new Dictionary<string, object>
            {
                { "id", id },
                { "name", name },
                { "host", host },
                { "enabled", enabled },
                { "configured", configured },
                { "state", !configured ? "unconfigured" : !enabled ? "disabled" : cooling ? "cooldown" : "ready" },
                { "cooldownSeconds", cooldownRemaining },
                { "totalRequests", st.TotalRequests },
                { "totalHits", st.TotalHits },
                { "lastStatus", st.LastStatus }
            };
        }

        private static string ComputeCacheKey(string subject)
        {
            string norm = "v2:" + Regex.Replace((subject ?? "").Trim().ToLowerInvariant(), @"\s+", " ");
            using (SHA256 sha = SHA256.Create())
            {
                byte[] hash = sha.ComputeHash(Encoding.UTF8.GetBytes(norm));
                StringBuilder sb = new StringBuilder(32);
                for (int i = 0; i < 16; i++) sb.Append(hash[i].ToString("x2"));
                return sb.ToString();
            }
        }

        private Dictionary<string, object> TryGetCachedResult(string key, int ttlHours)
        {
            lock (_cacheLock)
            {
                Dictionary<string, object> entry;
                if (_cache == null || !_cache.TryGetValue(key, out entry) || entry == null) return null;
                object tsObj;
                if (entry.TryGetValue("cachedAtUtcTicks", out tsObj) && tsObj != null)
                {
                    long ticks;
                    if (long.TryParse(Convert.ToString(tsObj), out ticks))
                    {
                        DateTime cachedAt = new DateTime(ticks, DateTimeKind.Utc);
                        if ((DateTime.UtcNow - cachedAt).TotalHours > Math.Max(1, ttlHours))
                        {
                            _cache.Remove(key);
                            return null;
                        }
                    }
                }
                object payloadObj;
                return entry.TryGetValue("payload", out payloadObj) ? payloadObj as Dictionary<string, object> : null;
            }
        }

        private void StoreCachedResult(string key, Dictionary<string, object> payload)
        {
            lock (_cacheLock)
            {
                if (_cache == null) _cache = new Dictionary<string, Dictionary<string, object>>();
                if (_cache.Count >= MaxCacheEntries && !_cache.ContainsKey(key))
                {
                    // Evict oldest cached item
                    string oldestKey = null;
                    long oldestTicks = long.MaxValue;
                    foreach (KeyValuePair<string, Dictionary<string, object>> kv in _cache)
                    {
                        long t = 0;
                        object tv;
                        if (kv.Value != null && kv.Value.TryGetValue("cachedAtUtcTicks", out tv) && tv != null)
                            long.TryParse(Convert.ToString(tv), out t);
                        if (t < oldestTicks)
                        {
                            oldestTicks = t;
                            oldestKey = kv.Key;
                        }
                    }
                    if (oldestKey != null) _cache.Remove(oldestKey);
                }

                _cache[key] = new Dictionary<string, object>
                {
                    { "cachedAtUtcTicks", DateTime.UtcNow.Ticks },
                    { "payload", payload }
                };
                SaveCacheLocked();
            }
        }

        private PartSearchConfig LoadConfig()
        {
            PartSearchConfig cfg = new PartSearchConfig();
            try
            {
                if (File.Exists(ConfigPath))
                {
                    JavaScriptSerializer js = new JavaScriptSerializer();
                    Dictionary<string, object> d = js.DeserializeObject(File.ReadAllText(ConfigPath, Encoding.UTF8)) as Dictionary<string, object>;
                    if (d != null)
                    {
                        object v;
                        if (d.TryGetValue("EnableOnlineSearch", out v) && v != null) cfg.EnableOnlineSearch = Convert.ToBoolean(v);
                        if (d.TryGetValue("EnableBaiduBaike", out v) && v != null) cfg.EnableBaiduBaike = Convert.ToBoolean(v);
                        if (d.TryGetValue("EnableZhWikipedia", out v) && v != null) cfg.EnableZhWikipedia = Convert.ToBoolean(v);
                        if (d.TryGetValue("EnableBingCn", out v) && v != null) cfg.EnableBingCn = Convert.ToBoolean(v);
                        if (d.TryGetValue("EnableSoBaike", out v) && v != null) cfg.EnableSoBaike = Convert.ToBoolean(v);
                        if (d.TryGetValue("BochaApiKey", out v) && v != null) cfg.BochaApiKey = Convert.ToString(v);
                        if (d.TryGetValue("SearxngBaseUrl", out v) && v != null) cfg.SearxngBaseUrl = Convert.ToString(v);
                        if (d.TryGetValue("CustomSearchApiUrl", out v) && v != null) cfg.CustomSearchApiUrl = Convert.ToString(v);
                        if (d.TryGetValue("CustomSearchApiKey", out v) && v != null) cfg.CustomSearchApiKey = Convert.ToString(v);
                        if (d.TryGetValue("TimeoutMs", out v) && v != null) int.TryParse(Convert.ToString(v), out cfg.TimeoutMs);
                        if (d.TryGetValue("CacheTtlHours", out v) && v != null) int.TryParse(Convert.ToString(v), out cfg.CacheTtlHours);
                        if (d.TryGetValue("MinHostIntervalMs", out v) && v != null) int.TryParse(Convert.ToString(v), out cfg.MinHostIntervalMs);
                    }
                }
            }
            catch { }
            return cfg;
        }

        private void SaveConfigLocked()
        {
            try
            {
                JavaScriptSerializer js = new JavaScriptSerializer();
                string json = js.Serialize(new Dictionary<string, object>
                {
                    { "EnableOnlineSearch", _config.EnableOnlineSearch },
                    { "EnableBaiduBaike", _config.EnableBaiduBaike },
                    { "EnableZhWikipedia", _config.EnableZhWikipedia },
                    { "EnableBingCn", _config.EnableBingCn },
                    { "EnableSoBaike", _config.EnableSoBaike },
                    { "BochaApiKey", _config.BochaApiKey ?? "" },
                    { "SearxngBaseUrl", _config.SearxngBaseUrl ?? "" },
                    { "CustomSearchApiUrl", _config.CustomSearchApiUrl ?? "" },
                    { "CustomSearchApiKey", _config.CustomSearchApiKey ?? "" },
                    { "TimeoutMs", _config.TimeoutMs },
                    { "CacheTtlHours", _config.CacheTtlHours },
                    { "MinHostIntervalMs", _config.MinHostIntervalMs }
                });
                Directory.CreateDirectory(PortablePaths.DataDir);
                SafeFile.WriteAllText(ConfigPath, json, new UTF8Encoding(false));
            }
            catch { }
        }

        private Dictionary<string, Dictionary<string, object>> LoadCache()
        {
            Dictionary<string, Dictionary<string, object>> map = new Dictionary<string, Dictionary<string, object>>();
            try
            {
                if (File.Exists(CachePath))
                {
                    JavaScriptSerializer js = new JavaScriptSerializer();
                    js.MaxJsonLength = 16 * 1024 * 1024;
                    Dictionary<string, object> raw = js.DeserializeObject(File.ReadAllText(CachePath, Encoding.UTF8)) as Dictionary<string, object>;
                    if (raw != null)
                    {
                        foreach (KeyValuePair<string, object> kv in raw)
                        {
                            Dictionary<string, object> val = kv.Value as Dictionary<string, object>;
                            if (val != null) map[kv.Key] = val;
                        }
                    }
                }
            }
            catch { }
            return map;
        }

        private void SaveCacheLocked()
        {
            try
            {
                JavaScriptSerializer js = new JavaScriptSerializer();
                js.MaxJsonLength = 16 * 1024 * 1024;
                Directory.CreateDirectory(PortablePaths.DataDir);
                string tmp = CachePath + ".tmp";
                File.WriteAllText(tmp, js.Serialize(_cache), new UTF8Encoding(false));
                if (File.Exists(CachePath)) File.Delete(CachePath);
                File.Move(tmp, CachePath);
            }
            catch { }
        }

        private static PartSearchConfig CloneConfig(PartSearchConfig c)
        {
            return new PartSearchConfig
            {
                EnableOnlineSearch = c.EnableOnlineSearch,
                EnableBaiduBaike = c.EnableBaiduBaike,
                EnableZhWikipedia = c.EnableZhWikipedia,
                EnableBingCn = c.EnableBingCn,
                EnableSoBaike = c.EnableSoBaike,
                BochaApiKey = c.BochaApiKey,
                SearxngBaseUrl = c.SearxngBaseUrl,
                CustomSearchApiUrl = c.CustomSearchApiUrl,
                CustomSearchApiKey = c.CustomSearchApiKey,
                TimeoutMs = c.TimeoutMs,
                CacheTtlHours = c.CacheTtlHours,
                MinHostIntervalMs = c.MinHostIntervalMs
            };
        }

        private static string ExtractHost(string url, string fallback)
        {
            if (string.IsNullOrEmpty(url)) return fallback;
            try
            {
                Uri u = new Uri(url);
                return string.IsNullOrEmpty(u.Host) ? fallback : u.Host;
            }
            catch
            {
                return fallback;
            }
        }

        private static string MaskSecret(string s)
        {
            if (string.IsNullOrEmpty(s)) return "";
            if (s.Length <= 8) return "****";
            return s.Substring(0, 4) + "****" + s.Substring(s.Length - 4);
        }

        private static string GetDictStr(Dictionary<string, object> d, string key)
        {
            object v;
            return d != null && d.TryGetValue(key, out v) && v != null ? Convert.ToString(v) : "";
        }

        private static string ExtractXmlTag(string xml, string tagName)
        {
            Match m = Regex.Match(xml, "<" + tagName + "[^>]*>([\\s\\S]*?)</" + tagName + ">", RegexOptions.IgnoreCase);
            if (!m.Success) return "";
            string inner = m.Groups[1].Value.Trim();
            if (inner.StartsWith("<![CDATA[", StringComparison.Ordinal) && inner.EndsWith("]]>", StringComparison.Ordinal))
            {
                inner = inner.Substring(9, inner.Length - 12);
            }
            return inner;
        }

        private static string StripHtml(string raw)
        {
            if (string.IsNullOrEmpty(raw)) return "";
            string s = Regex.Replace(raw, @"<[^>]+>", " ");
            s = s.Replace("&quot;", "\"").Replace("&amp;", "&").Replace("&lt;", "<").Replace("&gt;", ">").Replace("&nbsp;", " ").Replace("&#39;", "'");
            return Regex.Replace(s, @"\s+", " ").Trim();
        }

        private static string TruncateClean(string s, int maxChars)
        {
            if (string.IsNullOrEmpty(s)) return "";
            string clean = Regex.Replace(s, @"\s+", " ").Trim();
            return clean.Length <= maxChars ? clean : (clean.Substring(0, maxChars).TrimEnd() + "…");
        }

        private static bool IsCmUnit(string u)
        {
            return !string.IsNullOrEmpty(u) && (u.Equals("cm", StringComparison.OrdinalIgnoreCase) || u == "厘米");
        }

        private static double ParseDoubleSafe(string s)
        {
            double v;
            if (double.TryParse(s, NumberStyles.Float, CultureInfo.InvariantCulture, out v)) return v;
            return 0;
        }

        private static string FormatMm(double v)
        {
            return Math.Round(v, 2).ToString(CultureInfo.InvariantCulture);
        }
    }
}
