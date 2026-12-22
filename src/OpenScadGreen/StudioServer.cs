using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;

namespace OpenScadGreen
{
    internal sealed class DialogResultPayload
    {
        public bool Ok;
        public bool Cancelled;
        public string Path;
        public string FileName;
        public byte[] Bytes;
        public string Error;
    }

    internal sealed class PayloadTooLargeException : Exception
    {
        public PayloadTooLargeException(string message) : base(message) { }
    }

    internal sealed class StudioResponse
    {
        public int StatusCode;
        public string ContentType;
        public string ExtraHeaders;
        public byte[] BodyBytes;
        public string FilePath;

        public static StudioResponse Json(int status, string jsonText, string extraHeaders = null)
        {
            return new StudioResponse
            {
                StatusCode = status,
                ContentType = "application/json; charset=utf-8",
                ExtraHeaders = extraHeaders,
                BodyBytes = Encoding.UTF8.GetBytes(jsonText ?? "")
            };
        }

        public static StudioResponse Text(int status, string contentType, string text, string extraHeaders = null)
        {
            return new StudioResponse
            {
                StatusCode = status,
                ContentType = contentType,
                ExtraHeaders = extraHeaders,
                BodyBytes = Encoding.UTF8.GetBytes(text ?? "")
            };
        }

        public static StudioResponse FileStream(string filePath, string contentType, string extraHeaders = null)
        {
            return new StudioResponse
            {
                StatusCode = 200,
                ContentType = contentType ?? "application/octet-stream",
                ExtraHeaders = extraHeaders,
                FilePath = filePath
            };
        }

        public static StudioResponse Binary(int status, byte[] bytes, string extraHeaders = null)
        {
            return new StudioResponse
            {
                StatusCode = status,
                ContentType = "application/octet-stream",
                ExtraHeaders = extraHeaders,
                BodyBytes = bytes ?? new byte[0]
            };
        }
    }

    /// <summary>
    /// Pure in-process Studio host dispatcher. No HttpListener, no TcpListener, zero open network ports.
    /// WebView2 invokes Dispatch / StreamApi directly in-process via WebResourceRequested and WebMessageReceived.
    /// </summary>
    internal sealed class StudioServer : IDisposable
    {
        private sealed class BlobEntry
        {
            public string Id;
            public string FilePath;
            public string ContentType;
            public long ByteLength;
            public DateTime CreatedUtc;
        }

        public const string VirtualAppHost = "aiscad.local";
        public const string VirtualAppOrigin = "https://aiscad.local";
        public const string VirtualApiHost = "api.aiscad.local";
        public const string VirtualApiOrigin = "https://api.aiscad.local";
        public const string AppUrl = "https://aiscad.local/index.html";

        public const long MaxRequestBodyBytes = 256L * 1024L * 1024L;
        private const int MaxCachedBlobs = 16;
        private const int MaxInFlightRequests = 96;
        // Long-running endpoints (native render/export, AI inference, web part search) get their own budget so they
        // can never consume every slot and starve the cheap control plane (cancel / progress / heartbeat / exit).
        private const int MaxHeavyInFlightRequests = 24;

        private static readonly HashSet<string> AllowedCadExtensions = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
        {
            ".scad", ".scadz", ".csg", ".stl", ".off", ".dxf", ".svg", ".3mf", ".glb", ".png", ".dat", ".json"
        };

        private readonly string _root;
        private string _initialFile;
        private string _cliScadOverridePrefix = "";
        private string _cliColorScheme = "";
        private string _cliProjection = "";
        private readonly OpenScadEngine _engine = new OpenScadEngine();
        private readonly Lazy<NanbeigeAiManager> _aiManager =
            new Lazy<NanbeigeAiManager>(delegate { return new NanbeigeAiManager(); }, LazyThreadSafetyMode.ExecutionAndPublication);
        private readonly Lazy<PartWebSearchService> _partSearch =
            new Lazy<PartWebSearchService>(delegate { return new PartWebSearchService(); }, LazyThreadSafetyMode.ExecutionAndPublication);
        private readonly Func<string, DialogResultPayload> _openDialogHandler;
        private readonly Func<string, string, string, byte[], DialogResultPayload> _saveDialogHandler;
        private readonly Action _exitHandler;
        private readonly Action<string, bool> _titleHandler;
        private readonly Func<string, string, string> _pathPickerHandler;
        private readonly object _autosaveLock = new object();
        private string _lastAutosaveHash = "";
        private string _lastAutosaveMetaJson = "";
        private readonly object _authPathLock = new object();
        private readonly HashSet<string> _authorizedFiles = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        private readonly List<string> _authorizedDirs = new List<string>();
        private readonly object _blobLock = new object();
        private readonly Dictionary<string, BlobEntry> _blobs = new Dictionary<string, BlobEntry>(StringComparer.OrdinalIgnoreCase);
        private readonly List<string> _blobOrder = new List<string>();
        private long _lastHeartbeatTicks = DateTime.UtcNow.Ticks;
        private int _inFlight;
        private int _heavyInFlight;
        private volatile bool _stopped;
        private volatile bool _hasUnsavedChanges;
        private volatile bool _exitConfirmed;
        private volatile bool _suppressAutosaveWrites;

        public string StudioDistRoot { get { return _root; } }
        public string Url { get { return AppUrl; } }
        public bool HasUnsavedChanges { get { return _hasUnsavedChanges; } }
        public bool IsExitConfirmed { get { return _exitConfirmed; } }

        public void UpdateInitialFile(string fullPath)
        {
            if (string.IsNullOrEmpty(fullPath)) return;
            _initialFile = fullPath;
            AuthorizeFile(fullPath, true);
        }

        public void SetGuiCliOptions(string scadOverridePrefix, string colorScheme, string projection)
        {
            _cliScadOverridePrefix = scadOverridePrefix ?? "";
            _cliColorScheme = colorScheme ?? "";
            _cliProjection = projection ?? "";
        }
        private NanbeigeAiManager AiManager { get { return _aiManager.Value; } }
        private PartWebSearchService PartSearch { get { return _partSearch.Value; } }

        private string GetCurrentAiSummaryFast()
        {
            return _aiManager.IsValueCreated
                ? _aiManager.Value.GetStatusSummaryText()
                : NanbeigeAiManager.GetQuickStatusSummaryText();
        }

        private static string AutosaveScadzPath
        {
            get { return Path.Combine(PortablePaths.AutosaveDir, "autosave.scadz"); }
        }

        private static string AutosaveMetaPath
        {
            get { return Path.Combine(PortablePaths.AutosaveDir, "autosave.json"); }
        }

        public StudioServer(
            string root,
            string initialFile,
            Func<string, DialogResultPayload> openDialogHandler,
            Func<string, string, string, byte[], DialogResultPayload> saveDialogHandler,
            Action exitHandler = null,
            Action<string, bool> titleHandler = null,
            Func<string, string, string> pathPickerHandler = null)
        {
            _root = Path.GetFullPath(root);
            _initialFile = initialFile ?? "";
            _openDialogHandler = openDialogHandler;
            _saveDialogHandler = saveDialogHandler;
            _exitHandler = exitHandler;
            _titleHandler = titleHandler;
            _pathPickerHandler = pathPickerHandler;

            InitializeAuthorizedSandbox();

            try { int w, c; ThreadPool.GetMinThreads(out w, out c); if (w < 64) ThreadPool.SetMinThreads(64, c); } catch { }
        }

        public void TouchHeartbeat()
        {
            Interlocked.Exchange(ref _lastHeartbeatTicks, DateTime.UtcNow.Ticks);
        }

        public double GetSecondsSinceLastHeartbeat()
        {
            long ticks = Interlocked.Read(ref _lastHeartbeatTicks);
            return (DateTime.UtcNow - new DateTime(ticks, DateTimeKind.Utc)).TotalSeconds;
        }

        private static string GenerateRandomHex(int byteCount)
        {
            byte[] buf = new byte[byteCount];
            using (RNGCryptoServiceProvider rng = new RNGCryptoServiceProvider())
            {
                rng.GetBytes(buf);
            }
            StringBuilder sb = new StringBuilder(byteCount * 2);
            for (int i = 0; i < buf.Length; i++)
                sb.Append(buf[i].ToString("x2"));
            return sb.ToString();
        }

        private void InitializeAuthorizedSandbox()
        {
            AuthorizeDirectory(PortablePaths.ExamplesDir);
            AuthorizeDirectory(Path.Combine(PortablePaths.AppRoot, "物理仿真示例"));
            AuthorizeDirectory(Path.Combine(PortablePaths.AppRoot, "搬运机器人课堂"));
            try
            {
                if (Directory.Exists(PortablePaths.AppRoot))
                {
                    foreach (string f in Directory.GetFiles(PortablePaths.AppRoot, "*.scadz"))
                        AuthorizeFile(f, false);
                    foreach (string f in Directory.GetFiles(PortablePaths.AppRoot, "*.scad"))
                        AuthorizeFile(f, false);
                }
            }
            catch { }

            if (!string.IsNullOrEmpty(_initialFile) && File.Exists(_initialFile))
            {
                AuthorizeFile(_initialFile, true);
            }
        }

        public void AuthorizeFile(string path, bool includeProjectDir)
        {
            if (string.IsNullOrEmpty(path)) return;
            try
            {
                string full = Path.GetFullPath(path);
                lock (_authPathLock)
                {
                    _authorizedFiles.Add(full);
                    if (includeProjectDir)
                    {
                        string dir = Path.GetDirectoryName(full);
                        if (!string.IsNullOrEmpty(dir))
                            AddAuthorizedDirLocked(dir);
                    }
                }
            }
            catch { }
        }

        private void AuthorizeDirectory(string dir)
        {
            if (string.IsNullOrEmpty(dir)) return;
            try
            {
                if (!Directory.Exists(dir)) return;
                string full = Path.GetFullPath(dir);
                lock (_authPathLock)
                {
                    AddAuthorizedDirLocked(full);
                }
            }
            catch { }
        }

        private void AddAuthorizedDirLocked(string fullDir)
        {
            string norm = fullDir.TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar) + Path.DirectorySeparatorChar;
            foreach (string existing in _authorizedDirs)
            {
                if (string.Equals(existing, norm, StringComparison.OrdinalIgnoreCase))
                    return;
            }
            _authorizedDirs.Add(norm);
        }

        private bool IsAuthorizedToRead(string targetPath)
        {
            if (string.IsNullOrEmpty(targetPath)) return false;
            try
            {
                string full = Path.GetFullPath(targetPath);
                string ext = Path.GetExtension(full);
                lock (_authPathLock)
                {
                    if (_authorizedFiles.Contains(full)) return true;
                    if (!AllowedCadExtensions.Contains(ext)) return false;
                    foreach (string dir in _authorizedDirs)
                    {
                        if (full.StartsWith(dir, StringComparison.OrdinalIgnoreCase))
                            return true;
                    }
                }
            }
            catch { }
            return false;
        }

        private bool IsAuthorizedToOverwrite(string targetPath)
        {
            if (string.IsNullOrEmpty(targetPath)) return false;
            try
            {
                string full = Path.GetFullPath(targetPath);
                lock (_authPathLock)
                {
                    return _authorizedFiles.Contains(full);
                }
            }
            catch
            {
                return false;
            }
        }

        public static bool IsHeavyEndpoint(string path)
        {
            if (string.IsNullOrEmpty(path)) return false;
            return path.Equals("/api/openscad/render", StringComparison.OrdinalIgnoreCase) ||
                   path.Equals("/api/openscad/export", StringComparison.OrdinalIgnoreCase) ||
                   path.Equals("/api/ai/chat", StringComparison.OrdinalIgnoreCase) ||
                   path.Equals("/api/ai/remote-chat", StringComparison.OrdinalIgnoreCase) ||
                   path.Equals("/api/ai/part-search", StringComparison.OrdinalIgnoreCase);
        }

        public static bool IsReadOnlyGetEndpoint(string path)
        {
            if (string.IsNullOrEmpty(path)) return false;
            return path.StartsWith("/api/blob/", StringComparison.OrdinalIgnoreCase) ||
                   path.Equals("/api/status", StringComparison.OrdinalIgnoreCase) ||
                   path.Equals("/api/about/licenses", StringComparison.OrdinalIgnoreCase) ||
                   path.Equals("/api/openscad/examples", StringComparison.OrdinalIgnoreCase) ||
                   path.Equals("/api/ai/telemetry", StringComparison.OrdinalIgnoreCase) ||
                   path.Equals("/api/ai/part-search/config", StringComparison.OrdinalIgnoreCase);
        }

        private static Dictionary<string, string> ParseQueryParams(string rawPath)
        {
            Dictionary<string, string> res = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            if (string.IsNullOrEmpty(rawPath)) return res;
            int q = rawPath.IndexOf('?');
            if (q < 0 || q + 1 >= rawPath.Length) return res;
            string query = rawPath.Substring(q + 1);
            string[] pairs = query.Split('&');
            foreach (string pair in pairs)
            {
                if (string.IsNullOrEmpty(pair)) continue;
                int eq = pair.IndexOf('=');
                string k = eq >= 0 ? pair.Substring(0, eq) : pair;
                string v = eq >= 0 ? pair.Substring(eq + 1) : "";
                try
                {
                    res[Uri.UnescapeDataString(k)] = Uri.UnescapeDataString(v);
                }
                catch
                {
                    res[k] = v;
                }
            }
            return res;
        }

        private static string GetQueryParam(Dictionary<string, string> qs, string key)
        {
            string val;
            return (qs != null && qs.TryGetValue(key, out val) && val != null) ? val : "";
        }

        private static string ComputeSha256Hex(byte[] bytes)
        {
            if (bytes == null) return "";
            using (SHA256 sha = SHA256.Create())
            {
                byte[] hash = sha.ComputeHash(bytes);
                StringBuilder sb = new StringBuilder(hash.Length * 2);
                for (int i = 0; i < hash.Length; i++)
                    sb.Append(hash[i].ToString("x2"));
                return sb.ToString();
            }
        }

        private static string NormalizePath(string rawPath)
        {
            if (string.IsNullOrEmpty(rawPath)) return "/";
            int q = rawPath.IndexOf('?');
            string clean = q >= 0 ? rawPath.Substring(0, q) : rawPath;
            return string.IsNullOrEmpty(clean) ? "/" : clean;
        }

        private static bool IsTrustedOrigin(string origin)
        {
            if (string.IsNullOrEmpty(origin)) return true;
            string trimmed = origin.Trim().TrimEnd('/');
            return string.Equals(trimmed, VirtualAppOrigin, StringComparison.OrdinalIgnoreCase);
        }

        private static StudioResponse BusyResponse()
        {
            return StudioResponse.Json(
                503,
                "{\"ok\":false,\"busy\":true,\"error\":\"本地宿主繁忙，请稍后重试。\"}",
                "Retry-After: 1");
        }

        public StudioResponse ResolveStaticAsset(string rawPath)
        {
            string path = NormalizePath(rawPath);
            if (string.IsNullOrEmpty(path) || path == "/")
                path = "/index.html";
            string relative = Uri.UnescapeDataString(path.TrimStart('/')).Replace('/', Path.DirectorySeparatorChar);
            string full = Path.GetFullPath(Path.Combine(_root, relative));
            if (!full.StartsWith(_root + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase) || !File.Exists(full))
            {
                return StudioResponse.Text(404, "text/plain; charset=utf-8", "未找到文件");
            }
            return StudioResponse.FileStream(full, ContentType(full));
        }

        /// <summary>
        /// Direct in-process request dispatcher invoked by WebView2NativeHost (and IPC test harnesses).
        /// </summary>
        public StudioResponse Dispatch(
            string method,
            string rawPath,
            string origin,
            byte[] bodyBytes,
            long declaredContentLength = -1)
        {
            if (_stopped)
                return StudioResponse.Json(503, "{\"ok\":false,\"error\":\"本地宿主已停止。\"}");

            string path = NormalizePath(rawPath);
            if (!path.StartsWith("/api/", StringComparison.OrdinalIgnoreCase))
            {
                return ResolveStaticAsset(path);
            }

            if (string.Equals(method, "OPTIONS", StringComparison.OrdinalIgnoreCase))
            {
                return StudioResponse.Text(204, "text/plain; charset=utf-8", "");
            }

            if (!IsTrustedOrigin(origin))
            {
                return StudioResponse.Json(403, "{\"ok\":false,\"error\":\"拒绝跨源请求访问本地宿主接口。\"}");
            }

            bool isGet = string.Equals(method, "GET", StringComparison.OrdinalIgnoreCase);
            bool isPost = string.Equals(method, "POST", StringComparison.OrdinalIgnoreCase);
            if (!isPost && !(isGet && IsReadOnlyGetEndpoint(path)))
            {
                return StudioResponse.Json(405, "{\"ok\":false,\"error\":\"此本地宿主接口仅接受受信任的 POST 请求。\"}");
            }
            if (isGet)
            {
                // Guarantee GET requests on dual read/write config endpoints cannot carry mutating payloads
                bodyBytes = null;
            }

            if (declaredContentLength > MaxRequestBodyBytes ||
                (bodyBytes != null && bodyBytes.LongLength > MaxRequestBodyBytes))
            {
                return StudioResponse.Json(413, "{\"ok\":false,\"error\":\"请求体积超过 256 MB 安全上限，已自动拦截以保护宿主内存。\"}");
            }

            // Control-plane fast path: heartbeat never blocks on backpressure slots
            if (path.Equals("/api/watchdog/ping", StringComparison.OrdinalIgnoreCase))
            {
                TouchHeartbeat();
                return StudioResponse.Json(200, "{\"ok\":true}");
            }

            bool heavy = IsHeavyEndpoint(path);
            if (Interlocked.Increment(ref _inFlight) > MaxInFlightRequests)
            {
                Interlocked.Decrement(ref _inFlight);
                return BusyResponse();
            }
            if (heavy && Interlocked.Increment(ref _heavyInFlight) > MaxHeavyInFlightRequests)
            {
                Interlocked.Decrement(ref _heavyInFlight);
                Interlocked.Decrement(ref _inFlight);
                return BusyResponse();
            }

            try
            {
                TouchHeartbeat();
                return HandleApi(path, rawPath, bodyBytes);
            }
            finally
            {
                if (heavy) Interlocked.Decrement(ref _heavyInFlight);
                Interlocked.Decrement(ref _inFlight);
            }
        }

        /// <summary>
        /// In-process streaming SSE endpoint for /api/ai/chat and /api/ai/remote-chat over WebView2 WebMessage.
        /// </summary>
        public void StreamApi(
            string rawPath,
            string origin,
            string requestBodyJson,
            Action<int, string> onStart,
            Action<byte[], int> onChunk,
            CancellationToken cancelToken)
        {
            string path = NormalizePath(rawPath);
            if (!IsTrustedOrigin(origin))
            {
                byte[] err = Encoding.UTF8.GetBytes("{\"ok\":false,\"error\":\"拒绝跨源请求访问本地宿主接口。\"}");
                if (onStart != null) onStart(403, "application/json; charset=utf-8");
                if (onChunk != null) onChunk(err, err.Length);
                return;
            }

            if (Interlocked.Increment(ref _inFlight) > MaxInFlightRequests)
            {
                Interlocked.Decrement(ref _inFlight);
                byte[] err = Encoding.UTF8.GetBytes("{\"ok\":false,\"busy\":true,\"error\":\"本地宿主繁忙，请稍后重试。\"}");
                if (onStart != null) onStart(503, "application/json; charset=utf-8");
                if (onChunk != null) onChunk(err, err.Length);
                return;
            }
            if (Interlocked.Increment(ref _heavyInFlight) > MaxHeavyInFlightRequests)
            {
                Interlocked.Decrement(ref _heavyInFlight);
                Interlocked.Decrement(ref _inFlight);
                byte[] err = Encoding.UTF8.GetBytes("{\"ok\":false,\"busy\":true,\"error\":\"本地宿主繁忙，请稍后重试。\"}");
                if (onStart != null) onStart(503, "application/json; charset=utf-8");
                if (onChunk != null) onChunk(err, err.Length);
                return;
            }

            try
            {
                TouchHeartbeat();
                if (path.Equals("/api/ai/chat", StringComparison.OrdinalIgnoreCase))
                {
                    AiManager.StreamChatCompletion(requestBodyJson ?? "{}", onStart, onChunk, cancelToken);
                    return;
                }
                if (path.Equals("/api/ai/remote-chat", StringComparison.OrdinalIgnoreCase))
                {
                    JavaScriptSerializer json = new JavaScriptSerializer { MaxJsonLength = 64 * 1024 * 1024 };
                    Dictionary<string, object> req = string.IsNullOrEmpty(requestBodyJson)
                        ? new Dictionary<string, object>()
                        : (json.DeserializeObject(requestBodyJson) as Dictionary<string, object> ?? new Dictionary<string, object>());
                    StreamRemoteOpenAiChat(req, json, onStart, onChunk, cancelToken);
                    return;
                }

                byte[] notFound = Encoding.UTF8.GetBytes("{\"ok\":false,\"error\":\"未知流式接口\"}");
                if (onStart != null) onStart(404, "application/json; charset=utf-8");
                if (onChunk != null) onChunk(notFound, notFound.Length);
            }
            finally
            {
                Interlocked.Decrement(ref _heavyInFlight);
                Interlocked.Decrement(ref _inFlight);
            }
        }

        private StudioResponse HandleApi(string path, string rawPath, byte[] bodyBytes)
        {
            JavaScriptSerializer json = new JavaScriptSerializer();
            json.MaxJsonLength = 64 * 1024 * 1024;
            Dictionary<string, string> queryParams = ParseQueryParams(rawPath);
            bool binaryMode = string.Equals(GetQueryParam(queryParams, "mode"), "binary", StringComparison.OrdinalIgnoreCase);

            try
            {
                if (path.StartsWith("/api/blob/", StringComparison.OrdinalIgnoreCase))
                {
                    string blobId = path.Substring("/api/blob/".Length).Trim();
                    return ServeBinaryBlob(blobId);
                }

                if (path.Equals("/api/status", StringComparison.OrdinalIgnoreCase))
                {
                    Program.MarkStartupHealthy();
                    OsProbeResult os = AppInfo.ProbeOs();
                    Dictionary<string, object> status = new Dictionary<string, object>();
                    status["available"] = true;
                    status["transport"] = "inproc-webview2";
                    status["productName"] = AppInfo.DisplayName;
                    status["version"] = AppInfo.Version;
                    status["engineReady"] = PortablePaths.EngineReady;
                    status["engineVersion"] = PortablePaths.EngineReady
                        ? "OpenSCAD 2026.09.29 (Manifold)"
                        : "OpenSCAD 2026.10.25 (WASM 兼容模式)";
                    status["initialFile"] = _initialFile;
                    if (!string.IsNullOrEmpty(_cliScadOverridePrefix))
                        status["cliScadPrefix"] = _cliScadOverridePrefix;
                    if (!string.IsNullOrEmpty(_cliColorScheme))
                        status["cliColorScheme"] = _cliColorScheme;
                    if (!string.IsNullOrEmpty(_cliProjection))
                        status["cliProjection"] = _cliProjection;
                    status["appRoot"] = PortablePaths.AppRoot;
                    status["runtime"] = os.DotNetSummary + (os.IsLegacyWindows ? " · Win7/8 兼容模式" : "");
                    status["safeMode"] = AppInfo.SafeModeActive;
                    status["uiLanguagePref"] = UiText.NormalizePref(AppSettings.Shared.Language);
                    status["effectiveUiLanguage"] = UiText.GetEffectiveLang();
                    status["systemLocale"] = UiText.GetSystemLocale();
                    status["maxMeshBytes"] = MemoryGovernor.GetMaxMeshBytes();
                    status["about"] = AppInfo.BuildAboutPayload(GetCurrentAiSummaryFast());
                    status["features"] = FeatureFlags.GetPayload();
                    return StudioResponse.Json(200, json.Serialize(status));
                }

                if (path.Equals("/api/settings/language", StringComparison.OrdinalIgnoreCase))
                {
                    if (bodyBytes != null && bodyBytes.Length > 0)
                    {
                        string rawLangBody = Encoding.UTF8.GetString(bodyBytes);
                        Dictionary<string, object> langReq = json.DeserializeObject(rawLangBody) as Dictionary<string, object>;
                        object langObj;
                        if (langReq != null && langReq.TryGetValue("language", out langObj) && langObj != null)
                        {
                            AppSettings.Shared.SetLanguage(Convert.ToString(langObj));
                        }
                    }
                    return StudioResponse.Json(200, json.Serialize(new Dictionary<string, object>
                    {
                        { "ok", true },
                        { "uiLanguagePref", UiText.NormalizePref(AppSettings.Shared.Language) },
                        { "effectiveUiLanguage", UiText.GetEffectiveLang() },
                        { "systemLocale", UiText.GetSystemLocale() }
                    }));
                }

                if (path.Equals("/api/about/licenses", StringComparison.OrdinalIgnoreCase))
                {
                    string text = File.Exists(PortablePaths.ThirdPartyNoticesPath)
                        ? File.ReadAllText(PortablePaths.ThirdPartyNoticesPath, Encoding.UTF8)
                        : (AppInfo.EngineAttribution + "\n\n" + AppInfo.Copyright);
                    return StudioResponse.Json(200, json.Serialize(new Dictionary<string, object>
                    {
                        { "ok", true },
                        { "path", PortablePaths.ThirdPartyNoticesPath },
                        { "content", text }
                    }));
                }

                if (path.Equals("/api/openscad/examples", StringComparison.OrdinalIgnoreCase))
                {
                    List<object> groups = new List<object>();
                    if (Directory.Exists(PortablePaths.ExamplesDir))
                    {
                        string[] dirs = Directory.GetDirectories(PortablePaths.ExamplesDir);
                        Array.Sort(dirs, StringComparer.OrdinalIgnoreCase);
                        foreach (string dir in dirs)
                        {
                            string[] scads = Directory.GetFiles(dir, "*.scad");
                            Array.Sort(scads, StringComparer.OrdinalIgnoreCase);
                            if (scads.Length == 0) continue;
                            List<object> files = new List<object>();
                            foreach (string f in scads)
                            {
                                Dictionary<string, object> fi = new Dictionary<string, object>();
                                fi["name"] = Path.GetFileName(f);
                                fi["path"] = f;
                                files.Add(fi);
                            }
                            Dictionary<string, object> grp = new Dictionary<string, object>();
                            grp["group"] = Path.GetFileName(dir);
                            grp["files"] = files;
                            groups.Add(grp);
                        }
                    }
                    Dictionary<string, object> payload = new Dictionary<string, object>();
                    payload["groups"] = groups;
                    return StudioResponse.Json(200, json.Serialize(payload));
                }

                if (binaryMode && path.Equals("/api/file/read", StringComparison.OrdinalIgnoreCase))
                {
                    string target = GetQueryParam(queryParams, "path");
                    if (string.IsNullOrEmpty(target))
                        return StudioResponse.Json(400, "{\"ok\":false,\"error\":\"缺少文件路径\"}");
                    if (!IsAuthorizedToRead(target))
                        return StudioResponse.Json(403, "{\"ok\":false,\"error\":\"安全沙箱拦截：仅允许读取用户主动打开的项目文件或内置示例。\"}");
                    if (!File.Exists(target))
                        return StudioResponse.Json(404, json.Serialize(new Dictionary<string, object> { { "ok", false }, { "error", "找不到文件：" + target } }));
                    string fullTarget = Path.GetFullPath(target);
                    string hdrs = "X-AISCAD-Path: " + Uri.EscapeDataString(fullTarget) +
                                  "\r\nX-AISCAD-FileName: " + Uri.EscapeDataString(Path.GetFileName(fullTarget));
                    if (fullTarget.EndsWith(".scad", StringComparison.OrdinalIgnoreCase) ||
                        fullTarget.EndsWith(".csg", StringComparison.OrdinalIgnoreCase))
                    {
                        string rawScad = File.ReadAllText(fullTarget, Encoding.UTF8);
                        string resolvedScad = ScadzArchive.ResolveScadExternalDependencies(rawScad, fullTarget);
                        return StudioResponse.Binary(200, Encoding.UTF8.GetBytes(resolvedScad), hdrs);
                    }
                    return StudioResponse.FileStream(fullTarget, "application/octet-stream", hdrs);
                }

                if (binaryMode && path.Equals("/api/file/save", StringComparison.OrdinalIgnoreCase))
                {
                    string targetPath = GetQueryParam(queryParams, "path");
                    string suggestedName = GetQueryParam(queryParams, "suggestedName");
                    string filter = GetQueryParam(queryParams, "filter");
                    byte[] data = bodyBytes ?? new byte[0];

                    if (!string.IsNullOrEmpty(targetPath))
                    {
                        string fullSavePath = Path.GetFullPath(targetPath);
                        if (!IsAuthorizedToOverwrite(fullSavePath))
                            return StudioResponse.Json(403, "{\"ok\":false,\"error\":\"未授权直接覆盖未经文件对话框选定的路径。\"}");
                        if (fullSavePath.Length >= 255)
                            return StudioResponse.Json(400, "{\"ok\":false,\"error\":\"保存路径长度超过 255 字符上限，请使用“另存为”选择层级更短的目录。\"}");
                        string dir = Path.GetDirectoryName(fullSavePath);
                        if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);
                        WriteBytesAtomicWithBackup(fullSavePath, data);
                        if (fullSavePath.EndsWith(".scadz", StringComparison.OrdinalIgnoreCase))
                        {
                            _initialFile = fullSavePath;
                            _hasUnsavedChanges = false;
                            if (_titleHandler != null) _titleHandler(Path.GetFileName(fullSavePath), false);
                        }
                        return StudioResponse.Json(200, json.Serialize(new Dictionary<string, object>
                        {
                            { "ok", true },
                            { "path", fullSavePath },
                            { "fileName", Path.GetFileName(fullSavePath) }
                        }));
                    }

                    DialogResultPayload res = _saveDialogHandler != null
                        ? _saveDialogHandler(suggestedName, filter, targetPath, data)
                        : new DialogResultPayload { Ok = false, Error = "当前宿主不支持本地保存对话框" };
                    if (res.Ok && !string.IsNullOrEmpty(res.Path))
                    {
                        AuthorizeFile(res.Path, true);
                        if (res.Path.EndsWith(".scadz", StringComparison.OrdinalIgnoreCase))
                        {
                            _initialFile = res.Path;
                            _hasUnsavedChanges = false;
                        }
                    }
                    return StudioResponse.Json(200, json.Serialize(new Dictionary<string, object>
                    {
                        { "ok", res.Ok },
                        { "cancelled", res.Cancelled },
                        { "path", res.Path ?? "" },
                        { "fileName", res.FileName ?? "" },
                        { "error", res.Error ?? "" }
                    }));
                }

                if (binaryMode && path.Equals("/api/autosave/write", StringComparison.OrdinalIgnoreCase))
                {
                    if (_suppressAutosaveWrites || Program.IsSecondaryInstanceInSameFolder)
                        return StudioResponse.Json(200, "{\"ok\":true,\"skipped\":true}");
                    if (bodyBytes == null || bodyBytes.Length == 0)
                        return StudioResponse.Json(400, "{\"ok\":false,\"error\":\"缺少自动保存数据\"}");

                    string originalPath = GetQueryParam(queryParams, "originalPath");
                    string openedFile = GetQueryParam(queryParams, "openedFile");
                    string title = GetQueryParam(queryParams, "title");
                    string savedAt = GetQueryParam(queryParams, "savedAt");
                    if (string.IsNullOrEmpty(savedAt))
                        savedAt = DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss");

                    return WriteAutosaveDeduped(json, bodyBytes, originalPath, openedFile, title, savedAt);
                }

                if (binaryMode && path.Equals("/api/autosave/read", StringComparison.OrdinalIgnoreCase))
                {
                    byte[] scadzBytes = null;
                    string originalPath = "";
                    string openedFile = "";
                    string title = "";
                    string savedAt = "";

                    lock (_autosaveLock)
                    {
                        if (File.Exists(AutosaveScadzPath))
                        {
                            FileInfo fi = new FileInfo(AutosaveScadzPath);
                            if (fi.Length > 0)
                            {
                                scadzBytes = File.ReadAllBytes(AutosaveScadzPath);
                                savedAt = fi.LastWriteTime.ToString("yyyy-MM-dd HH:mm:ss");
                            }
                        }
                        if (scadzBytes != null && File.Exists(AutosaveMetaPath))
                        {
                            try
                            {
                                string metaText = File.ReadAllText(AutosaveMetaPath, Encoding.UTF8);
                                Dictionary<string, object> meta = json.DeserializeObject(metaText) as Dictionary<string, object>;
                                if (meta != null)
                                {
                                    originalPath = GetStr(meta, "originalPath");
                                    openedFile = GetStr(meta, "openedFile");
                                    title = GetStr(meta, "title");
                                    string metaTime = GetStr(meta, "savedAt");
                                    if (!string.IsNullOrEmpty(metaTime)) savedAt = metaTime;
                                }
                            }
                            catch { }
                        }
                    }

                    if (!string.IsNullOrEmpty(originalPath) && File.Exists(originalPath))
                        AuthorizeFile(originalPath, true);
                    if (scadzBytes == null)
                        return StudioResponse.Text(204, "text/plain; charset=utf-8", "");

                    string metaHeaderJson = json.Serialize(new Dictionary<string, object>
                    {
                        { "originalPath", originalPath },
                        { "openedFile", openedFile },
                        { "title", title },
                        { "savedAt", savedAt },
                        { "tempPath", AutosaveScadzPath }
                    });
                    return StudioResponse.Binary(200, scadzBytes, "X-AISCAD-Meta: " + Uri.EscapeDataString(metaHeaderJson));
                }

                string body = (bodyBytes != null && bodyBytes.Length > 0)
                    ? Encoding.UTF8.GetString(bodyBytes)
                    : "";

                if (path.Equals("/api/ai/chat", StringComparison.OrdinalIgnoreCase))
                {
                    int status = 200;
                    string ct = "text/event-stream; charset=utf-8";
                    using (MemoryStream ms = new MemoryStream())
                    {
                        AiManager.StreamChatCompletion(
                            body,
                            delegate(int s, string c) { status = s; if (!string.IsNullOrEmpty(c)) ct = c; },
                            delegate(byte[] chunk, int len) { ms.Write(chunk, 0, len); },
                            CancellationToken.None);
                        return new StudioResponse { StatusCode = status, ContentType = ct, BodyBytes = ms.ToArray() };
                    }
                }

                Dictionary<string, object> req = string.IsNullOrEmpty(body)
                    ? new Dictionary<string, object>()
                    : (json.DeserializeObject(body) as Dictionary<string, object> ?? new Dictionary<string, object>());

                if (path.Equals("/api/ai/remote-chat", StringComparison.OrdinalIgnoreCase))
                {
                    int status = 200;
                    string ct = "text/event-stream; charset=utf-8";
                    using (MemoryStream ms = new MemoryStream())
                    {
                        StreamRemoteOpenAiChat(
                            req,
                            json,
                            delegate(int s, string c) { status = s; if (!string.IsNullOrEmpty(c)) ct = c; },
                            delegate(byte[] chunk, int len) { ms.Write(chunk, 0, len); },
                            CancellationToken.None);
                        return new StudioResponse { StatusCode = status, ContentType = ct, BodyBytes = ms.ToArray() };
                    }
                }

                if (path.Equals("/api/features/update", StringComparison.OrdinalIgnoreCase))
                {
                    Dictionary<string, object> updated = FeatureFlags.UpdateFlags(req);
                    return StudioResponse.Json(200, json.Serialize(new Dictionary<string, object>
                    {
                        { "ok", true },
                        { "features", updated }
                    }));
                }

                if (path.Equals("/api/system/open-url", StringComparison.OrdinalIgnoreCase))
                {
                    string rawUrl = GetStr(req, "url");
                    string safeUrl;
                    if (!AppInfo.IsWhitelistedExternalUrl(rawUrl, out safeUrl))
                    {
                        return StudioResponse.Json(403, "{\"ok\":false,\"error\":\"仅允许打开白名单认证官方网站 (MOOC2.AI)。\"}");
                    }
                    try { Process.Start(safeUrl); }
                    catch (Exception ex)
                    {
                        return StudioResponse.Json(500, json.Serialize(new Dictionary<string, object> { { "ok", false }, { "error", ex.Message } }));
                    }
                    return StudioResponse.Json(200, json.Serialize(new Dictionary<string, object> { { "ok", true }, { "url", safeUrl } }));
                }

                if (path.Equals("/api/system/open-data-dir", StringComparison.OrdinalIgnoreCase))
                {
                    try
                    {
                        Directory.CreateDirectory(PortablePaths.DataDir);
                        Process.Start("explorer.exe", "\"" + PortablePaths.DataDir + "\"");
                        return StudioResponse.Json(200, json.Serialize(new Dictionary<string, object> { { "ok", true }, { "path", PortablePaths.DataDir } }));
                    }
                    catch (Exception ex)
                    {
                        return StudioResponse.Json(500, json.Serialize(new Dictionary<string, object> { { "ok", false }, { "error", ex.Message } }));
                    }
                }

                if (path.Equals("/api/about/diagnostic", StringComparison.OrdinalIgnoreCase))
                {
                    string frontendNote = GetStr(req, "frontendNote");
                    string report = AppInfo.BuildDiagnosticReport(GetCurrentAiSummaryFast(), frontendNote);
                    object exportObj;
                    bool exportZip = req.TryGetValue("exportZip", out exportObj) && exportObj != null && Convert.ToBoolean(exportObj);
                    string savedZipPath = "";
                    bool cancelled = false;
                    if (exportZip && _saveDialogHandler != null)
                    {
                        byte[] zipBytes = BuildDiagnosticZipBytes(report);
                        string suggested = "AISCAD_诊断包_" + DateTime.Now.ToString("yyyyMMdd_HHmmss") + ".zip";
                        DialogResultPayload saveRes = _saveDialogHandler(
                            suggested,
                            "AISCAD 诊断压缩包 (*.zip)|*.zip|所有文件 (*.*)|*.*",
                            "",
                            zipBytes);
                        cancelled = saveRes.Cancelled;
                        if (saveRes.Ok) savedZipPath = saveRes.Path ?? "";
                    }
                    return StudioResponse.Json(200, json.Serialize(new Dictionary<string, object>
                    {
                        { "ok", true },
                        { "report", report },
                        { "savedPath", savedZipPath },
                        { "cancelled", cancelled }
                    }));
                }

                if (path.Equals("/api/file/read", StringComparison.OrdinalIgnoreCase))
                {
                    string target = GetStr(req, "path");
                    if (string.IsNullOrEmpty(target))
                    {
                        return StudioResponse.Json(400, "{\"ok\":false,\"error\":\"缺少文件路径\"}");
                    }
                    if (!IsAuthorizedToRead(target))
                    {
                        return StudioResponse.Json(403, "{\"ok\":false,\"error\":\"安全沙箱拦截：仅允许读取用户主动打开的项目文件或内置示例。\"}");
                    }
                    if (!File.Exists(target))
                    {
                        return StudioResponse.Json(404, json.Serialize(new Dictionary<string, object> { { "ok", false }, { "error", "找不到文件：" + target } }));
                    }
                    byte[] data;
                    if (target.EndsWith(".scad", StringComparison.OrdinalIgnoreCase) ||
                        target.EndsWith(".csg", StringComparison.OrdinalIgnoreCase))
                    {
                        string rawScad = File.ReadAllText(target, Encoding.UTF8);
                        string resolvedScad = ScadzArchive.ResolveScadExternalDependencies(rawScad, target);
                        data = Encoding.UTF8.GetBytes(resolvedScad);
                    }
                    else
                    {
                        data = File.ReadAllBytes(target);
                    }
                    return StudioResponse.Json(200, json.Serialize(new Dictionary<string, object>
                    {
                        { "ok", true },
                        { "path", Path.GetFullPath(target) },
                        { "fileName", Path.GetFileName(target) },
                        { "base64", Convert.ToBase64String(data) }
                    }));
                }

                if (path.Equals("/api/file/open-dialog", StringComparison.OrdinalIgnoreCase))
                {
                    string filter = GetStr(req, "filter");
                    DialogResultPayload res = _openDialogHandler != null
                        ? _openDialogHandler(filter)
                        : new DialogResultPayload { Ok = false, Error = "当前宿主不支持本地文件对话框" };
                    if (res.Ok && !string.IsNullOrEmpty(res.Path))
                    {
                        AuthorizeFile(res.Path, true);
                        if (res.Path.EndsWith(".scadz", StringComparison.OrdinalIgnoreCase))
                            _initialFile = res.Path;
                    }
                    byte[] dialogBytes = res.Bytes;
                    if (res.Ok && !string.IsNullOrEmpty(res.Path) &&
                        (res.Path.EndsWith(".scad", StringComparison.OrdinalIgnoreCase) ||
                         res.Path.EndsWith(".csg", StringComparison.OrdinalIgnoreCase)) &&
                        dialogBytes != null)
                    {
                        string rawScad = Encoding.UTF8.GetString(dialogBytes);
                        string resolvedScad = ScadzArchive.ResolveScadExternalDependencies(rawScad, res.Path);
                        dialogBytes = Encoding.UTF8.GetBytes(resolvedScad);
                    }
                    return StudioResponse.Json(200, json.Serialize(new Dictionary<string, object>
                    {
                        { "ok", res.Ok },
                        { "cancelled", res.Cancelled },
                        { "path", res.Path ?? "" },
                        { "fileName", res.FileName ?? "" },
                        { "base64", dialogBytes != null ? Convert.ToBase64String(dialogBytes) : "" },
                        { "error", res.Error ?? "" }
                    }));
                }

                if (path.Equals("/api/file/save", StringComparison.OrdinalIgnoreCase))
                {
                    string targetPath = GetStr(req, "path");
                    string suggestedName = GetStr(req, "suggestedName");
                    string filter = GetStr(req, "filter");
                    string b64 = GetStr(req, "base64");
                    byte[] data = Convert.FromBase64String(b64 ?? "");

                    if (!string.IsNullOrEmpty(targetPath))
                    {
                        string fullSavePath = Path.GetFullPath(targetPath);
                        if (!IsAuthorizedToOverwrite(fullSavePath))
                        {
                            return StudioResponse.Json(403, "{\"ok\":false,\"error\":\"未授权直接覆盖未经文件对话框选定的路径。\"}");
                        }
                        if (fullSavePath.Length >= 255)
                        {
                            return StudioResponse.Json(400, "{\"ok\":false,\"error\":\"保存路径长度超过 255 字符上限，请使用“另存为”选择层级更短的目录。\"}");
                        }
                        string dir = Path.GetDirectoryName(fullSavePath);
                        if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);
                        WriteBytesAtomicWithBackup(fullSavePath, data);
                        if (fullSavePath.EndsWith(".scadz", StringComparison.OrdinalIgnoreCase))
                        {
                            _initialFile = fullSavePath;
                            _hasUnsavedChanges = false;
                            if (_titleHandler != null) _titleHandler(Path.GetFileName(fullSavePath), false);
                        }
                        return StudioResponse.Json(200, json.Serialize(new Dictionary<string, object>
                        {
                            { "ok", true },
                            { "path", fullSavePath },
                            { "fileName", Path.GetFileName(fullSavePath) }
                        }));
                    }

                    DialogResultPayload res = _saveDialogHandler != null
                        ? _saveDialogHandler(suggestedName, filter, targetPath, data)
                        : new DialogResultPayload { Ok = false, Error = "当前宿主不支持本地保存对话框" };
                    if (res.Ok && !string.IsNullOrEmpty(res.Path))
                    {
                        AuthorizeFile(res.Path, true);
                        if (res.Path.EndsWith(".scadz", StringComparison.OrdinalIgnoreCase))
                        {
                            _initialFile = res.Path;
                            _hasUnsavedChanges = false;
                        }
                    }
                    return StudioResponse.Json(200, json.Serialize(new Dictionary<string, object>
                    {
                        { "ok", res.Ok },
                        { "cancelled", res.Cancelled },
                        { "path", res.Path ?? "" },
                        { "fileName", res.FileName ?? "" },
                        { "error", res.Error ?? "" }
                    }));
                }

                if (path.Equals("/api/openscad/cancel", StringComparison.OrdinalIgnoreCase))
                {
                    string jobId = GetStr(req, "jobId");
                    int count = _engine.CancelJobs(jobId);
                    return StudioResponse.Json(200, json.Serialize(new Dictionary<string, object>
                    {
                        { "ok", true },
                        { "cancelledCount", count }
                    }));
                }

                if (path.Equals("/api/openscad/progress", StringComparison.OrdinalIgnoreCase))
                {
                    string jobId = GetStr(req, "jobId");
                    RenderJobProgress prog = _engine.GetProgress(jobId);
                    return StudioResponse.Json(200, json.Serialize(new Dictionary<string, object>
                    {
                        { "ok", true },
                        { "found", prog.Found },
                        { "running", prog.Running },
                        { "jobId", prog.JobId },
                        { "elapsedMs", prog.ElapsedMs },
                        { "stage", prog.Stage },
                        { "peakMemoryMB", prog.PeakMemoryMB },
                        { "queued", prog.Queued },
                        { "queuePosition", prog.QueuePosition }
                    }));
                }

                if (path.Equals("/api/openscad/render", StringComparison.OrdinalIgnoreCase) ||
                    path.Equals("/api/openscad/export", StringComparison.OrdinalIgnoreCase))
                {
                    string code = GetStr(req, "code");
                    string jobId = GetStr(req, "jobId");
                    string format = path.EndsWith("/export", StringComparison.OrdinalIgnoreCase) ? GetStr(req, "format") : "stl";
                    if (string.IsNullOrEmpty(format)) format = "stl";
                    format = format.TrimStart('.').ToLowerInvariant();

                    object binaryFlagObj;
                    bool preferBinaryBlob = req.TryGetValue("binaryBlob", out binaryFlagObj) && binaryFlagObj != null && Convert.ToBoolean(binaryFlagObj);

                    List<KeyValuePair<string, string>> extra = ParseExtraFiles(req);
                    object defsRaw;
                    IDictionary<string, object> defines = req.TryGetValue("defines", out defsRaw) ? defsRaw as IDictionary<string, object> : null;

                    Directory.CreateDirectory(PortablePaths.BlobCacheDir);
                    string blobId = GenerateRandomHex(12);
                    string blobFile = Path.Combine(PortablePaths.BlobCacheDir, "mesh-" + blobId + "." + format);

                    uint triangles;
                    string memoryNotice;
                    ExportResult res = _engine.RenderWorkspaceToFile(code, extra, format, blobFile, defines, jobId, out triangles, out memoryNotice);

                    bool hasOutput = res.Ok && File.Exists(blobFile) && new FileInfo(blobFile).Length > 0;
                    long byteLen = hasOutput ? new FileInfo(blobFile).Length : 0;
                    string blobUrl = "";
                    string inlineBase64 = "";

                    if (hasOutput)
                    {
                        RegisterBlob(blobId, blobFile, "application/octet-stream", byteLen);
                        blobUrl = "/api/blob/" + blobId;
                        if (!preferBinaryBlob && byteLen <= 4L * 1024L * 1024L)
                        {
                            inlineBase64 = Convert.ToBase64String(File.ReadAllBytes(blobFile));
                        }
                    }
                    else
                    {
                        TryDeleteFile(blobFile);
                    }

                    string combinedLog = res.Log ?? "";
                    if (!string.IsNullOrEmpty(memoryNotice))
                    {
                        combinedLog = string.IsNullOrEmpty(combinedLog) ? memoryNotice : (memoryNotice + "\n" + combinedLog);
                    }

                    if (res.Busy)
                    {
                        return StudioResponse.Json(
                            503,
                            json.Serialize(new Dictionary<string, object>
                            {
                                { "ok", false },
                                { "busy", true },
                                { "cancelled", false },
                                { "log", combinedLog },
                                { "elapsedMs", res.ElapsedMs }
                            }),
                            "Retry-After: 2");
                    }

                    return StudioResponse.Json(200, json.Serialize(new Dictionary<string, object>
                    {
                        { "ok", hasOutput },
                        { "blobId", hasOutput ? blobId : "" },
                        { "blobUrl", blobUrl },
                        { "byteLength", byteLen },
                        { "triangles", triangles },
                        { "peakMemoryMB", res.PeakMemoryMB },
                        { "cancelled", res.Cancelled },
                        { "hitMemoryLimit", res.HitMemoryLimit },
                        { "base64", inlineBase64 },
                        { "log", combinedLog },
                        { "elapsedMs", res.ElapsedMs }
                    }));
                }

                if (path.Equals("/api/openscad/gui", StringComparison.OrdinalIgnoreCase))
                {
                    if (!FeatureFlags.IsEnabled("legacyOpenScadGui", false))
                    {
                        return StudioResponse.Json(403, json.Serialize(new Dictionary<string, object>
                        {
                            { "ok", false },
                            { "message", "AISCAD 0.2 版已移除原版 OpenSCAD 界面入口，请直接在工作台内建模、拆装与预览。" }
                        }));
                    }
                    string code = GetStr(req, "code");
                    string scadPath = null;
                    if (!string.IsNullOrEmpty(code))
                    {
                        Directory.CreateDirectory(PortablePaths.PreviewDir);
                        scadPath = Path.Combine(PortablePaths.PreviewDir, "studio_bridge.scad");
                        File.WriteAllText(scadPath, code, new UTF8Encoding(false));
                    }
                    OpenScadEngine.LaunchGui(scadPath);
                    return StudioResponse.Json(200, json.Serialize(new Dictionary<string, object>
                    {
                        { "ok", true },
                        { "message", "已启动外部 OpenSCAD 界面" }
                    }));
                }

                if (path.Equals("/api/system/associate", StringComparison.OrdinalIgnoreCase))
                {
                    string msg;
                    bool ok = SystemIntegration.EnsureScadzAssociation(out msg, true);
                    return StudioResponse.Json(200, json.Serialize(new Dictionary<string, object> { { "ok", ok }, { "message", msg } }));
                }

                if (path.Equals("/api/system/shortcut", StringComparison.OrdinalIgnoreCase))
                {
                    string msg;
                    bool ok = SystemIntegration.CreateDesktopShortcut(out msg);
                    return StudioResponse.Json(200, json.Serialize(new Dictionary<string, object> { { "ok", ok }, { "message", msg } }));
                }

                if (path.Equals("/api/autosave/write", StringComparison.OrdinalIgnoreCase))
                {
                    if (_suppressAutosaveWrites || Program.IsSecondaryInstanceInSameFolder)
                    {
                        return StudioResponse.Json(200, "{\"ok\":true,\"skipped\":true}");
                    }
                    string b64 = GetStr(req, "base64");
                    if (string.IsNullOrEmpty(b64))
                    {
                        return StudioResponse.Json(400, "{\"ok\":false,\"error\":\"缺少自动保存数据\"}");
                    }
                    byte[] data = Convert.FromBase64String(b64);
                    string originalPath = GetStr(req, "originalPath");
                    string openedFile = GetStr(req, "openedFile");
                    string title = GetStr(req, "title");
                    string savedAt = GetStr(req, "savedAt");
                    if (string.IsNullOrEmpty(savedAt))
                        savedAt = DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss");

                    return WriteAutosaveDeduped(json, data, originalPath, openedFile, title, savedAt);
                }

                if (path.Equals("/api/autosave/read", StringComparison.OrdinalIgnoreCase))
                {
                    byte[] scadzBytes = null;
                    string originalPath = "";
                    string openedFile = "";
                    string title = "";
                    string savedAt = "";

                    lock (_autosaveLock)
                    {
                        if (File.Exists(AutosaveScadzPath))
                        {
                            FileInfo fi = new FileInfo(AutosaveScadzPath);
                            if (fi.Length > 0)
                            {
                                scadzBytes = File.ReadAllBytes(AutosaveScadzPath);
                                savedAt = fi.LastWriteTime.ToString("yyyy-MM-dd HH:mm:ss");
                            }
                        }
                        if (scadzBytes != null && File.Exists(AutosaveMetaPath))
                        {
                            try
                            {
                                string metaText = File.ReadAllText(AutosaveMetaPath, Encoding.UTF8);
                                Dictionary<string, object> meta = json.DeserializeObject(metaText) as Dictionary<string, object>;
                                if (meta != null)
                                {
                                    originalPath = GetStr(meta, "originalPath");
                                    openedFile = GetStr(meta, "openedFile");
                                    title = GetStr(meta, "title");
                                    string metaTime = GetStr(meta, "savedAt");
                                    if (!string.IsNullOrEmpty(metaTime)) savedAt = metaTime;
                                }
                            }
                            catch { }
                        }
                    }

                    if (!string.IsNullOrEmpty(originalPath) && File.Exists(originalPath))
                    {
                        AuthorizeFile(originalPath, true);
                    }

                    if (scadzBytes == null)
                    {
                        return StudioResponse.Json(200, "{\"ok\":true,\"exists\":false}");
                    }

                    return StudioResponse.Json(200, json.Serialize(new Dictionary<string, object>
                    {
                        { "ok", true },
                        { "exists", true },
                        { "base64", Convert.ToBase64String(scadzBytes) },
                        { "originalPath", originalPath },
                        { "openedFile", openedFile },
                        { "title", title },
                        { "savedAt", savedAt },
                        { "tempPath", AutosaveScadzPath }
                    }));
                }

                if (path.Equals("/api/autosave/clear", StringComparison.OrdinalIgnoreCase))
                {
                    ClearAutosave();
                    return StudioResponse.Json(200, "{\"ok\":true}");
                }

                if (path.Equals("/api/autosave/dirty", StringComparison.OrdinalIgnoreCase))
                {
                    object dirtyRaw;
                    bool dirty = req.TryGetValue("dirty", out dirtyRaw) && dirtyRaw != null && Convert.ToBoolean(dirtyRaw);
                    string fileName = GetStr(req, "fileName");
                    _hasUnsavedChanges = dirty;
                    if (_titleHandler != null)
                    {
                        try { _titleHandler(fileName, dirty); } catch { }
                    }
                    return StudioResponse.Json(200, "{\"ok\":true}");
                }

                if (path.Equals("/api/crash/log", StringComparison.OrdinalIgnoreCase))
                {
                    string msg = GetStr(req, "message");
                    if (!string.IsNullOrEmpty(msg))
                    {
                        CrashLog.AppendFrontend(msg);
                    }
                    return StudioResponse.Json(200, "{\"ok\":true}");
                }

                if (path.Equals("/api/ai/status", StringComparison.OrdinalIgnoreCase))
                {
                    object autoDlObj;
                    if (req.TryGetValue("autoDownloadIfMissing", out autoDlObj) && autoDlObj != null && Convert.ToBoolean(autoDlObj))
                    {
                        AiManager.TriggerAutoDownloadIfMissing();
                    }
                    return StudioResponse.Json(200, json.Serialize(AiManager.GetStatusPayload()));
                }

                if (path.Equals("/api/ai/telemetry", StringComparison.OrdinalIgnoreCase))
                {
                    return StudioResponse.Json(200, json.Serialize(AiManager.GetTelemetryPayload()));
                }

                if (path.Equals("/api/ai/probe", StringComparison.OrdinalIgnoreCase))
                {
                    AiManager.ReprobeHardware();
                    return StudioResponse.Json(200, json.Serialize(AiManager.GetStatusPayload()));
                }

                if (path.Equals("/api/ai/settings", StringComparison.OrdinalIgnoreCase))
                {
                    AiManager.UpdateSettings(req);
                    return StudioResponse.Json(200, json.Serialize(AiManager.GetStatusPayload()));
                }

                if (path.Equals("/api/ai/download/start", StringComparison.OrdinalIgnoreCase))
                {
                    string srcId = GetStr(req, "sourceId");
                    string customUrl = req.ContainsKey("customUrl") ? GetStr(req, "customUrl") : null;
                    AiManager.StartOrResumeDownload(srcId, customUrl);
                    return StudioResponse.Json(200, json.Serialize(AiManager.GetStatusPayload()));
                }

                if (path.Equals("/api/ai/download/pause", StringComparison.OrdinalIgnoreCase))
                {
                    AiManager.PauseDownload();
                    Thread.Sleep(120);
                    return StudioResponse.Json(200, json.Serialize(AiManager.GetStatusPayload()));
                }

                if (path.Equals("/api/ai/download/switch-source", StringComparison.OrdinalIgnoreCase))
                {
                    string srcId = GetStr(req, "sourceId");
                    string customUrl = req.ContainsKey("customUrl") ? GetStr(req, "customUrl") : null;
                    AiManager.SwitchSourceAndResume(srcId, customUrl);
                    return StudioResponse.Json(200, json.Serialize(AiManager.GetStatusPayload()));
                }

                if (path.Equals("/api/ai/model/pick", StringComparison.OrdinalIgnoreCase))
                {
                    if (_pathPickerHandler == null)
                    {
                        return StudioResponse.Json(400, "{\"ok\":false,\"error\":\"当前模式不支持原生文件选择器\"}");
                    }
                    string picked = _pathPickerHandler(
                        "选择本地 Nanbeige4.3-3B GGUF 权重文件",
                        "GGUF 模型权重 (*.gguf)|*.gguf|所有文件 (*.*)|*.*");
                    if (string.IsNullOrEmpty(picked))
                    {
                        Dictionary<string, object> cancelRes = AiManager.GetStatusPayload();
                        cancelRes["cancelled"] = true;
                        return StudioResponse.Json(200, json.Serialize(cancelRes));
                    }
                    string pickErr;
                    if (!AiManager.SetCustomModelFile(picked, out pickErr))
                    {
                        return StudioResponse.Json(400, json.Serialize(new Dictionary<string, object>
                        {
                            { "ok", false },
                            { "error", pickErr }
                        }));
                    }
                    return StudioResponse.Json(200, json.Serialize(AiManager.GetStatusPayload()));
                }

                if (path.Equals("/api/ai/warmup", StringComparison.OrdinalIgnoreCase))
                {
                    string sysPrompt = GetStr(req, "systemPrompt");
                    object waitObj;
                    bool waitSync = req.TryGetValue("wait", out waitObj) && waitObj != null && Convert.ToBoolean(waitObj);
                    Dictionary<string, object> warmRes = AiManager.WarmupSystemPrefixAsync(sysPrompt, waitSync);
                    return StudioResponse.Json(200, json.Serialize(warmRes));
                }

                if (path.Equals("/api/ai/server/start", StringComparison.OrdinalIgnoreCase))
                {
                    string startErr;
                    bool ok = AiManager.EnsureServerRunning(out startErr);
                    Dictionary<string, object> payload = AiManager.GetStatusPayload();
                    payload["ok"] = ok;
                    if (!ok) payload["error"] = startErr;
                    return StudioResponse.Json(ok ? 200 : 503, json.Serialize(payload));
                }

                if (path.Equals("/api/ai/server/stop", StringComparison.OrdinalIgnoreCase))
                {
                    AiManager.StopServer();
                    return StudioResponse.Json(200, json.Serialize(AiManager.GetStatusPayload()));
                }

                if (path.Equals("/api/ai/part-search", StringComparison.OrdinalIgnoreCase))
                {
                    string q = GetStr(req, "query");
                    object frObj;
                    bool forceRefresh = req.TryGetValue("forceRefresh", out frObj) && frObj != null && Convert.ToBoolean(frObj);
                    Dictionary<string, object> searchRes = PartSearch.SearchPartSpecs(q, forceRefresh);
                    return StudioResponse.Json(200, json.Serialize(searchRes));
                }

                if (path.Equals("/api/ai/part-search/config", StringComparison.OrdinalIgnoreCase))
                {
                    Dictionary<string, object> cfgRes = req.Count > 0
                        ? PartSearch.UpdateConfig(req)
                        : PartSearch.GetConfigAndHealthPayload();
                    return StudioResponse.Json(200, json.Serialize(cfgRes));
                }

                if (path.Equals("/api/app/exit", StringComparison.OrdinalIgnoreCase))
                {
                    _exitConfirmed = true;
                    ClearAutosave(true);
                    if (_exitHandler != null)
                    {
                        ThreadPool.QueueUserWorkItem(delegate { try { _exitHandler(); } catch { } });
                    }
                    return StudioResponse.Json(200, "{\"ok\":true}");
                }

                return StudioResponse.Json(404, "{\"ok\":false,\"error\":\"未知接口\"}");
            }
            catch (PayloadTooLargeException pex)
            {
                return StudioResponse.Json(413, json.Serialize(new Dictionary<string, object>
                {
                    { "ok", false },
                    { "error", pex.Message }
                }));
            }
            catch (Exception ex)
            {
                return StudioResponse.Json(500, json.Serialize(new Dictionary<string, object>
                {
                    { "ok", false },
                    { "error", ex.Message }
                }));
            }
        }

        private void RegisterBlob(string id, string filePath, string contentType, long byteLength)
        {
            List<string> filesToRemove = new List<string>();
            lock (_blobLock)
            {
                DateTime now = DateTime.UtcNow;
                for (int i = _blobOrder.Count - 1; i >= 0; i--)
                {
                    string oldId = _blobOrder[i];
                    BlobEntry oldEntry;
                    if (_blobs.TryGetValue(oldId, out oldEntry) && (now - oldEntry.CreatedUtc).TotalMinutes > 20)
                    {
                        filesToRemove.Add(oldEntry.FilePath);
                        _blobs.Remove(oldId);
                        _blobOrder.RemoveAt(i);
                    }
                }
                while (_blobOrder.Count >= MaxCachedBlobs)
                {
                    string oldestId = _blobOrder[0];
                    _blobOrder.RemoveAt(0);
                    BlobEntry oldest;
                    if (_blobs.TryGetValue(oldestId, out oldest))
                    {
                        filesToRemove.Add(oldest.FilePath);
                        _blobs.Remove(oldestId);
                    }
                }
                _blobs[id] = new BlobEntry
                {
                    Id = id,
                    FilePath = filePath,
                    ContentType = contentType,
                    ByteLength = byteLength,
                    CreatedUtc = now
                };
                _blobOrder.Add(id);
            }
            foreach (string f in filesToRemove) TryDeleteFile(f);
        }

        private StudioResponse ServeBinaryBlob(string blobId)
        {
            BlobEntry entry = null;
            lock (_blobLock)
            {
                if (!string.IsNullOrEmpty(blobId))
                    _blobs.TryGetValue(blobId, out entry);
            }
            if (entry == null || !File.Exists(entry.FilePath))
            {
                return StudioResponse.Json(404, "{\"ok\":false,\"error\":\"网格二进制缓存已过期或不存在\"}");
            }
            return StudioResponse.FileStream(entry.FilePath, entry.ContentType ?? "application/octet-stream");
        }

        private void ClearAllBlobs()
        {
            List<string> paths = new List<string>();
            lock (_blobLock)
            {
                foreach (KeyValuePair<string, BlobEntry> kv in _blobs)
                {
                    if (kv.Value != null && !string.IsNullOrEmpty(kv.Value.FilePath))
                        paths.Add(kv.Value.FilePath);
                }
                _blobs.Clear();
                _blobOrder.Clear();
            }
            foreach (string p in paths) TryDeleteFile(p);
        }

        private static byte[] BuildDiagnosticZipBytes(string reportText)
        {
            List<KeyValuePair<string, byte[]>> entries = new List<KeyValuePair<string, byte[]>>();
            entries.Add(new KeyValuePair<string, byte[]>("diagnostic_report.txt", Encoding.UTF8.GetBytes(reportText ?? "")));
            string featPath = Path.Combine(PortablePaths.DataDir, "features.json");
            if (File.Exists(featPath))
            {
                try { entries.Add(new KeyValuePair<string, byte[]>("features.json", File.ReadAllBytes(featPath))); }
                catch { }
            }
            string crashPath = Path.Combine(PortablePaths.DataDir, "crash.log");
            if (File.Exists(crashPath))
            {
                try
                {
                    byte[] raw = File.ReadAllBytes(crashPath);
                    if (raw.Length > 256 * 1024)
                    {
                        byte[] tail = new byte[256 * 1024];
                        Buffer.BlockCopy(raw, raw.Length - tail.Length, tail, 0, tail.Length);
                        raw = tail;
                    }
                    entries.Add(new KeyValuePair<string, byte[]>("crash_tail.log", raw));
                }
                catch { }
            }
            return BuildSimpleZipStore(entries);
        }

        private static byte[] BuildSimpleZipStore(List<KeyValuePair<string, byte[]>> entries)
        {
            uint[] crcTable = new uint[256];
            for (uint i = 0; i < 256; i++)
            {
                uint c = i;
                for (int k = 0; k < 8; k++) c = (c & 1) != 0 ? (0xEDB88320u ^ (c >> 1)) : (c >> 1);
                crcTable[i] = c;
            }

            UTF8Encoding utf8 = new UTF8Encoding(false);
            using (MemoryStream ms = new MemoryStream())
            using (BinaryWriter bw = new BinaryWriter(ms))
            {
                List<uint> offsets = new List<uint>();
                List<uint> crcs = new List<uint>();
                List<byte[]> names = new List<byte[]>();
                foreach (KeyValuePair<string, byte[]> entry in entries)
                {
                    byte[] nb = utf8.GetBytes(entry.Key);
                    byte[] val = entry.Value ?? new byte[0];
                    uint crc = 0xFFFFFFFFu;
                    for (int i = 0; i < val.Length; i++) crc = crcTable[(crc ^ val[i]) & 0xFF] ^ (crc >> 8);
                    crc ^= 0xFFFFFFFFu;
                    offsets.Add((uint)ms.Position);
                    crcs.Add(crc);
                    names.Add(nb);

                    bw.Write((uint)0x04034B50);
                    bw.Write((ushort)20);
                    bw.Write((ushort)0x0800);
                    bw.Write((ushort)0);
                    bw.Write((ushort)0);
                    bw.Write((ushort)0x555E);
                    bw.Write(crc);
                    bw.Write((uint)val.Length);
                    bw.Write((uint)val.Length);
                    bw.Write((ushort)nb.Length);
                    bw.Write((ushort)0);
                    bw.Write(nb);
                    bw.Write(val);
                }
                uint cdStart = (uint)ms.Position;
                for (int i = 0; i < entries.Count; i++)
                {
                    byte[] nb = names[i];
                    byte[] val = entries[i].Value ?? new byte[0];
                    bw.Write((uint)0x02014B50);
                    bw.Write((ushort)20);
                    bw.Write((ushort)20);
                    bw.Write((ushort)0x0800);
                    bw.Write((ushort)0);
                    bw.Write((ushort)0);
                    bw.Write((ushort)0x555E);
                    bw.Write(crcs[i]);
                    bw.Write((uint)val.Length);
                    bw.Write((uint)val.Length);
                    bw.Write((ushort)nb.Length);
                    bw.Write((ushort)0);
                    bw.Write((ushort)0);
                    bw.Write((ushort)0);
                    bw.Write((ushort)0);
                    bw.Write((uint)0);
                    bw.Write(offsets[i]);
                    bw.Write(nb);
                }
                uint cdSize = (uint)ms.Position - cdStart;
                bw.Write((uint)0x06054B50);
                bw.Write((ushort)0);
                bw.Write((ushort)0);
                bw.Write((ushort)entries.Count);
                bw.Write((ushort)entries.Count);
                bw.Write(cdSize);
                bw.Write(cdStart);
                bw.Write((ushort)0);
                bw.Flush();
                return ms.ToArray();
            }
        }

        private static void StreamRemoteOpenAiChat(
            Dictionary<string, object> req,
            JavaScriptSerializer json,
            Action<int, string> onStart,
            Action<byte[], int> onChunk,
            CancellationToken cancelToken)
        {
            string apiUrl = GetStr(req, "apiUrl").Trim();
            string apiKey = GetStr(req, "apiKey").Trim();
            object payloadObj;
            if (string.IsNullOrEmpty(apiUrl) || !req.TryGetValue("payload", out payloadObj) || payloadObj == null)
            {
                byte[] err = Encoding.UTF8.GetBytes("{\"ok\":false,\"error\":\"缺少外部模型接口地址 apiUrl 或请求负载 payload\"}");
                if (onStart != null) onStart(400, "application/json; charset=utf-8");
                if (onChunk != null) onChunk(err, err.Length);
                return;
            }

            string targetUrl = apiUrl.Trim().TrimEnd('/');
            if (!targetUrl.EndsWith("/chat/completions", StringComparison.OrdinalIgnoreCase))
            {
                targetUrl = targetUrl + "/chat/completions";
            }

            try
            {
                ServicePointManager.SecurityProtocol |= (SecurityProtocolType)3072 | (SecurityProtocolType)768;
            }
            catch { }

            HttpWebRequest upstream = (HttpWebRequest)WebRequest.Create(targetUrl);
            upstream.Method = "POST";
            upstream.ContentType = "application/json; charset=utf-8";
            upstream.Accept = "text/event-stream, application/json";
            upstream.AutomaticDecompression = DecompressionMethods.GZip | DecompressionMethods.Deflate;
            upstream.Timeout = 240000;
            upstream.ReadWriteTimeout = 240000;
            if (!string.IsNullOrEmpty(apiKey))
            {
                upstream.Headers["Authorization"] = "Bearer " + apiKey;
            }

            byte[] payloadBytes = Encoding.UTF8.GetBytes(json.Serialize(payloadObj));
            upstream.ContentLength = payloadBytes.Length;

            HttpWebResponse upResp = null;
            bool started = false;
            using (cancelToken.Register(delegate { try { upstream.Abort(); } catch { } }))
            {
                try
                {
                    using (Stream rs = upstream.GetRequestStream())
                    {
                        rs.Write(payloadBytes, 0, payloadBytes.Length);
                    }
                    try
                    {
                        upResp = (HttpWebResponse)upstream.GetResponse();
                    }
                    catch (WebException wex)
                    {
                        upResp = wex.Response as HttpWebResponse;
                        if (upResp == null) throw;
                    }

                    started = true;
                    if (onStart != null)
                        onStart((int)upResp.StatusCode, upResp.ContentType ?? "text/event-stream; charset=utf-8");

                    using (Stream upStream = upResp.GetResponseStream())
                    {
                        byte[] buf = new byte[4096];
                        int read;
                        while (!cancelToken.IsCancellationRequested && (read = upStream.Read(buf, 0, buf.Length)) > 0)
                        {
                            if (onChunk != null) onChunk(buf, read);
                        }
                    }
                }
                catch (Exception ex)
                {
                    try { upstream.Abort(); } catch { }
                    if (!started && !cancelToken.IsCancellationRequested)
                    {
                        byte[] errBytes = Encoding.UTF8.GetBytes(json.Serialize(new Dictionary<string, object>
                        {
                            { "ok", false },
                            { "error", "外部大模型接口请求失败：" + ex.Message }
                        }));
                        if (onStart != null) onStart(502, "application/json; charset=utf-8");
                        if (onChunk != null) onChunk(errBytes, errBytes.Length);
                    }
                }
                finally
                {
                    if (upResp != null)
                    {
                        try { upResp.Close(); } catch { }
                    }
                }
            }
        }

        private static List<KeyValuePair<string, string>> ParseExtraFiles(Dictionary<string, object> req)
        {
            List<KeyValuePair<string, string>> list = new List<KeyValuePair<string, string>>();
            object raw;
            if (!req.TryGetValue("extraFiles", out raw) || raw == null) return list;
            object[] arr = raw as object[];
            if (arr == null) return list;
            foreach (object item in arr)
            {
                Dictionary<string, object> dict = item as Dictionary<string, object>;
                if (dict == null) continue;
                string f = GetStr(dict, "file");
                string s = GetStr(dict, "source");
                if (!string.IsNullOrEmpty(f))
                    list.Add(new KeyValuePair<string, string>(f, s));
            }
            return list;
        }

        private static string GetStr(Dictionary<string, object> dict, string key)
        {
            object val;
            return dict.TryGetValue(key, out val) && val != null ? Convert.ToString(val) : "";
        }

        public static string ContentType(string path)
        {
            string ext = Path.GetExtension(path).ToLowerInvariant();
            switch (ext)
            {
                case ".html": return "text/html; charset=utf-8";
                case ".js":
                case ".mjs": return "text/javascript; charset=utf-8";
                case ".css": return "text/css; charset=utf-8";
                case ".json": return "application/json; charset=utf-8";
                case ".wasm": return "application/wasm";
                case ".svg": return "image/svg+xml";
                case ".png": return "image/png";
                case ".jpg":
                case ".jpeg": return "image/jpeg";
                case ".ico": return "image/x-icon";
                case ".ttf": return "font/ttf";
                case ".woff2": return "font/woff2";
                case ".txt": return "text/plain; charset=utf-8";
                case ".zip": return "application/zip";
                default: return "application/octet-stream";
            }
        }

        private StudioResponse WriteAutosaveDeduped(
            JavaScriptSerializer json,
            byte[] data,
            string originalPath,
            string openedFile,
            string title,
            string savedAt)
        {
            string dataHash = ComputeSha256Hex(data);
            string identityMeta = json.Serialize(new Dictionary<string, object>
            {
                { "originalPath", originalPath ?? "" },
                { "openedFile", openedFile ?? "" },
                { "title", title ?? "" }
            });
            Dictionary<string, object> meta = new Dictionary<string, object>
            {
                { "originalPath", originalPath ?? "" },
                { "openedFile", openedFile ?? "" },
                { "title", title ?? "" },
                { "savedAt", savedAt }
            };
            byte[] metaBytes = Encoding.UTF8.GetBytes(json.Serialize(meta));
            bool unchangedSkipped = false;

            lock (_autosaveLock)
            {
                Directory.CreateDirectory(PortablePaths.AutosaveDir);
                bool sameBytesOnDisk =
                    !string.IsNullOrEmpty(dataHash) &&
                    string.Equals(dataHash, _lastAutosaveHash, StringComparison.Ordinal) &&
                    File.Exists(AutosaveScadzPath);
                if (!sameBytesOnDisk)
                {
                    WriteBytesAtomic(AutosaveScadzPath, data);
                    _lastAutosaveHash = dataHash;
                }
                else
                {
                    unchangedSkipped = true;
                }

                if (!sameBytesOnDisk || !string.Equals(identityMeta, _lastAutosaveMetaJson, StringComparison.Ordinal) || !File.Exists(AutosaveMetaPath))
                {
                    WriteBytesAtomic(AutosaveMetaPath, metaBytes);
                    _lastAutosaveMetaJson = identityMeta;
                }
                _hasUnsavedChanges = true;
            }

            return StudioResponse.Json(200, json.Serialize(new Dictionary<string, object>
            {
                { "ok", true },
                { "unchanged", unchangedSkipped },
                { "tempPath", AutosaveScadzPath },
                { "savedAt", savedAt }
            }));
        }

        public void ClearAutosave(bool suppressFurtherWrites = false)
        {
            lock (_autosaveLock)
            {
                if (suppressFurtherWrites) _suppressAutosaveWrites = true;
                _hasUnsavedChanges = false;
                _lastAutosaveHash = "";
                _lastAutosaveMetaJson = "";
                TryDeleteFile(AutosaveScadzPath);
                TryDeleteFile(AutosaveMetaPath);
                TryDeleteFile(AutosaveScadzPath + ".tmp");
                TryDeleteFile(AutosaveMetaPath + ".tmp");
            }
        }

        /// <summary>
        /// Saves user project files atomically with OneDrive/antivirus sharing-violation retry AND 3-generation .bak rotation in DataDir\backups.
        /// </summary>
        public static void WriteBytesAtomicWithBackup(string targetPath, byte[] data)
        {
            if (File.Exists(targetPath))
            {
                RotateBackupCopy(targetPath);
            }
            WriteBytesAtomic(targetPath, data);
        }

        private static void RotateBackupCopy(string existingTargetPath)
        {
            try
            {
                string backupDir = PortablePaths.BackupsDir;
                Directory.CreateDirectory(backupDir);
                string fileName = Path.GetFileName(existingTargetPath);
                int pathHash = StringComparer.OrdinalIgnoreCase.GetHashCode(Path.GetFullPath(existingTargetPath)) & 0xFFFF;
                string prefix = fileName + "." + pathHash.ToString("x4") + ".";
                string stamp = DateTime.Now.ToString("yyyyMMdd_HHmmss_fff");
                string backupPath = Path.Combine(backupDir, prefix + stamp + ".bak");
                File.Copy(existingTargetPath, backupPath, true);

                string[] existingBackups = Directory.GetFiles(backupDir, prefix + "*.bak");
                if (existingBackups.Length > 3)
                {
                    Array.Sort(existingBackups, StringComparer.OrdinalIgnoreCase);
                    for (int i = 0; i < existingBackups.Length - 3; i++)
                    {
                        TryDeleteFile(existingBackups[i]);
                    }
                }
            }
            catch { }
        }

        private static void WriteBytesAtomic(string targetPath, byte[] data)
        {
            string tmpPath = targetPath + "." + Guid.NewGuid().ToString("N") + ".tmp";
            try
            {
                using (var file = new FileStream(tmpPath, FileMode.CreateNew, FileAccess.Write, FileShare.None))
                {
                    file.Write(data, 0, data.Length);
                    file.Flush(true);
                }

                // Retry atomic replacement up to 5 times to ride through OneDrive / Windows Defender transient file locks
                IOException lastIo = null;
                for (int attempt = 0; attempt < 5; attempt++)
                {
                    try
                    {
                        if (File.Exists(targetPath)) File.Replace(tmpPath, targetPath, null);
                        else File.Move(tmpPath, targetPath);
                        lastIo = null;
                        break;
                    }
                    catch (IOException ioEx)
                    {
                        lastIo = ioEx;
                        Thread.Sleep(60 * (attempt + 1));
                    }
                }
                if (lastIo != null) throw lastIo;
            }
            finally { TryDeleteFile(tmpPath); }
        }

        private static void TryDeleteFile(string path)
        {
            try
            {
                if (File.Exists(path)) File.Delete(path);
            }
            catch { }
        }

        public void ReleaseBackgroundResourcesOnFallback()
        {
            try
            {
                if (_aiManager.IsValueCreated)
                    _aiManager.Value.StopServer();
            }
            catch { }
            ClearAllBlobs();
        }

        public void Dispose()
        {
            _stopped = true;
            try { if (_aiManager.IsValueCreated) _aiManager.Value.Dispose(); } catch { }
            try { OpenScadEngine.KillAllActiveProcesses(); } catch { }
            ClearAllBlobs();
        }
    }
}
