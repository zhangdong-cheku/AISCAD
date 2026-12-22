using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Web.Script.Serialization;
using Microsoft.Win32;

[assembly: AssemblyTitle("AISCAD")]
[assembly: AssemblyDescription("AISCAD — 用代码设计可以动起来的机器 (墨刻具身工场 · 张工的车库 出品 · MOOC2.AI)")]
[assembly: AssemblyCompany("墨刻具身工场 · 张工的车库")]
[assembly: AssemblyProduct("AISCAD")]
[assembly: AssemblyCopyright("Copyright (c) 2026 墨刻具身工场 (MOOC2.AI)")]

namespace OpenScadGreen
{
    internal static partial class AppInfo
    {
        public const string ProductNameZh = "AISCAD";
        public const string ProductNameEn = "AISCAD";
        public const string DisplayName = "AISCAD";
        public const string Tagline = "用代码设计可以动起来的机器";
        public const string Publisher = "墨刻具身工场 · 张工的车库 出品";
        public const string PublisherOrg = "墨刻具身工场";
        public const string PublisherStudio = "张工的车库";
        public const string WebsiteLabel = "MOOC2.AI";
        public const string WebsiteUrl = "https://mooc2.ai";
        public const string LegacyLineage = "原 OpenSCAD 绿色版 2.0 的后继产品";
        public const string Copyright = "© 2026 墨刻具身工场 · 张工的车库 (MOOC2.AI)。本软件包含遵循各自开源许可的第三方组件。";
        public const string EngineAttribution = "基于开源 OpenSCAD 几何引擎（Manifold 后端，遵循 GPL-2.0+ 许可，非官方背书分发）";
        public const string PhysicsSummary = "MuJoCo 4.1.0 · Rapier 0.21";

        private static string _cachedBuildId;
        private static string _cachedCommit;
        private static OsProbeResult _cachedOs;

        public static bool SafeModeActive { get; set; }
        public static string SafeModeReason { get; set; }
        public static bool DevToolsEnabled { get; set; }

        public static string BuildId
        {
            get
            {
                if (_cachedBuildId == null) LoadBuildMeta();
                return _cachedBuildId;
            }
        }

        public static string GitCommit
        {
            get
            {
                if (_cachedCommit == null) LoadBuildMeta();
                return _cachedCommit;
            }
        }

        private static void LoadBuildMeta()
        {
            _cachedBuildId = !string.IsNullOrEmpty(EmbeddedBuildId)
                ? EmbeddedBuildId
                : (DateTime.Now.ToString("yyyyMMdd") + ".1");
            _cachedCommit = !string.IsNullOrEmpty(EmbeddedCommit)
                ? EmbeddedCommit
                : "local";
            try
            {
                if (string.IsNullOrEmpty(EmbeddedBuildId) && File.Exists(PortablePaths.ExePath))
                {
                    DateTime wt = File.GetLastWriteTime(PortablePaths.ExePath);
                    _cachedBuildId = wt.ToString("yyyyMMdd.HHmm");
                }
                string metaText = null;
                Stream resStream = Assembly.GetExecutingAssembly().GetManifestResourceStream("build_meta.json");
                if (resStream != null)
                {
                    using (resStream)
                    using (StreamReader sr = new StreamReader(resStream, Encoding.UTF8))
                    {
                        metaText = sr.ReadToEnd();
                    }
                }
                else
                {
                    string metaPath = Path.Combine(PortablePaths.AppRoot, "data", "build_meta.json");
                    if (File.Exists(metaPath))
                        metaText = File.ReadAllText(metaPath, Encoding.UTF8);
                }
                if (!string.IsNullOrEmpty(metaText))
                {
                    JavaScriptSerializer js = new JavaScriptSerializer();
                    Dictionary<string, object> d = js.DeserializeObject(metaText) as Dictionary<string, object>;
                    if (d != null)
                    {
                        object v;
                        if (d.TryGetValue("buildId", out v) && v != null && !string.IsNullOrEmpty(Convert.ToString(v)))
                            _cachedBuildId = Convert.ToString(v);
                        if (d.TryGetValue("commit", out v) && v != null && !string.IsNullOrEmpty(Convert.ToString(v)))
                            _cachedCommit = Convert.ToString(v);
                    }
                }
            }
            catch { }
        }

        public static OsProbeResult ProbeOs()
        {
            if (_cachedOs != null)
            {
                _cachedOs.DiskFreeMB = OsCompatibility.DetectFreeDiskMB(PortablePaths.VolatileDataDir);
                return _cachedOs;
            }
            _cachedOs = OsCompatibility.Probe();
            return _cachedOs;
        }

        public static bool IsWhitelistedExternalUrl(string rawUrl, out string normalizedUrl)
        {
            normalizedUrl = "";
            if (string.IsNullOrEmpty(rawUrl)) return false;
            string trimmed = rawUrl.Trim();
            if (trimmed.Equals("mooc2.ai", StringComparison.OrdinalIgnoreCase) ||
                trimmed.Equals("www.mooc2.ai", StringComparison.OrdinalIgnoreCase))
            {
                trimmed = "https://" + trimmed.ToLowerInvariant();
            }
            Uri uri;
            if (!Uri.TryCreate(trimmed, UriKind.Absolute, out uri)) return false;
            if (!string.Equals(uri.Scheme, "https", StringComparison.OrdinalIgnoreCase)) return false;
            string host = (uri.Host ?? "").ToLowerInvariant();
            if (host == "mooc2.ai" || host == "www.mooc2.ai")
            {
                normalizedUrl = uri.AbsoluteUri;
                return true;
            }
            return false;
        }

        public static Dictionary<string, object> BuildAboutPayload(string aiSummary)
        {
            OsProbeResult os = ProbeOs();
            MemorySnapshot mem = MemoryGovernor.GetSnapshot();
            Dictionary<string, object> about = new Dictionary<string, object>();
            about["productName"] = DisplayName;
            about["productNameZh"] = ProductNameZh;
            about["productNameEn"] = ProductNameEn;
            about["version"] = Version;
            about["fileVersion"] = FileVersion;
            about["buildId"] = BuildId;
            about["commit"] = GitCommit;
            about["tagline"] = Tagline;
            about["publisher"] = Publisher;
            about["publisherOrg"] = PublisherOrg;
            about["publisherStudio"] = PublisherStudio;
            about["websiteLabel"] = WebsiteLabel;
            about["websiteUrl"] = WebsiteUrl;
            about["legacyLineage"] = LegacyLineage;
            about["copyright"] = Copyright;
            about["osSummary"] = os.OsSummary;
            about["dotnetSummary"] = os.DotNetSummary;
            about["isWin7Or8CompatMode"] = os.IsLegacyWindows;
            about["nativeEngineFilePresent"] = PortablePaths.EngineFileExists;
            about["nativeEngineCompatible"] = os.NativeEngineCompatible;
            about["nativeEngineReason"] = os.NativeEngineReason;
            about["localAiCompatible"] = os.LocalAiCompatible;
            about["localAiReason"] = os.LocalAiReason;
            about["fixedWebView2Dir"] = PortablePaths.WebView2FixedRuntimeDir ?? "";
            about["missingWin7Updates"] = os.MissingWin7Updates;
            about["totalRamMB"] = mem.TotalRamMB;
            about["availRamMB"] = mem.AvailRamMB;
            about["cpuThreads"] = Environment.ProcessorCount;
            about["isLowMemoryHost"] = mem.IsEightGigOrLess;
            about["maxMeshBytes"] = MemoryGovernor.GetMaxMeshBytes();
            about["engineVersion"] = os.NativeEngineCompatible && PortablePaths.EngineFileExists
                ? "OpenSCAD 2026.09.29 (Manifold 原生进程)"
                : "OpenSCAD 2026.10.25 (WebAssembly 内置引擎)";
            about["engineAttribution"] = EngineAttribution;
            about["physicsSummary"] = PhysicsSummary;
            about["aiSummary"] = string.IsNullOrEmpty(aiSummary) ? "本地模型按需加载 / 支持远程兼容接口" : aiSummary;
            about["safeMode"] = SafeModeActive;
            about["safeModeReason"] = SafeModeReason ?? "";
            about["thirdPartyNoticesExists"] = File.Exists(PortablePaths.ThirdPartyNoticesPath);
            about["dataDir"] = PortablePaths.DataDir;
            about["diskFreeMB"] = os.DiskFreeMB;
            return about;
        }

        public static string BuildCliVersionText()
        {
            OsProbeResult os = ProbeOs();
            MemorySnapshot mem = MemoryGovernor.GetSnapshot();
            StringBuilder sb = new StringBuilder();
            sb.AppendLine("OpenSCAD version 2026.09.29");
            sb.AppendLine(string.Format("{0}  {1} (build {2}, commit {3})", DisplayName, Version, BuildId, GitCommit));
            sb.AppendLine(Tagline);
            sb.AppendLine(string.Format("{0} · {1} ({2})", Publisher, WebsiteLabel, WebsiteUrl));
            sb.AppendLine(LegacyLineage);
            sb.AppendLine();
            sb.AppendLine("运行环境 : " + os.OsSummary + " · " + os.DotNetSummary + (os.IsLegacyWindows ? " [Win7/8 兼容模式]" : ""));
            sb.AppendLine(string.Format("硬件资源 : {0} MB 总内存 ({1} MB 可用) · {2} 逻辑线程 · 磁盘剩余 {3} MB",
                mem.TotalRamMB, mem.AvailRamMB, Environment.ProcessorCount, os.DiskFreeMB));
            sb.AppendLine("建模引擎 : " + (os.NativeEngineCompatible && PortablePaths.EngineFileExists
                ? "OpenSCAD 2026.09.29 (Manifold 原生进程)"
                : "OpenSCAD WebAssembly 内置引擎 (" + os.NativeEngineReason + ")"));
            sb.AppendLine("引擎说明 : " + EngineAttribution);
            sb.AppendLine("物理引擎 : " + PhysicsSummary);
            sb.AppendLine("AI 引擎  : " + (os.LocalAiCompatible
                ? "原生 C++ 独立推理进程 (llama-server.exe · Vulkan/CPU 原生加速 · 非 WebAssembly)"
                : os.LocalAiReason));
            sb.AppendLine("安全模式 : " + (SafeModeActive ? ("已开启 (" + (SafeModeReason ?? "手动") + ")") : "正常模式"));
            sb.AppendLine(Copyright);
            return sb.ToString().TrimEnd();
        }

        public static string BuildDiagnosticReport(string aiSummary, string frontendNote)
        {
            StringBuilder sb = new StringBuilder();
            sb.AppendLine("=== AISCAD 诊断报告 ===");
            sb.AppendLine("时间: " + DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss"));
            sb.AppendLine(BuildCliVersionText());
            sb.AppendLine();
            sb.AppendLine("程序路径: " + PortablePaths.ExePath);
            sb.AppendLine("根目录  : " + PortablePaths.AppRoot);
            sb.AppendLine("数据目录: " + PortablePaths.DataDir + (PortablePaths.IsCloudSyncedRoot ? " (云同步保护: 临时写入已分流至 " + PortablePaths.VolatileDataDir + ")" : ""));
            sb.AppendLine("WebView2: " + PortablePaths.WebView2UserDataDir);
            if (!string.IsNullOrEmpty(PortablePaths.WebView2FixedRuntimeDir))
                sb.AppendLine("FixedWV2: " + PortablePaths.WebView2FixedRuntimeDir);
            if (!string.IsNullOrEmpty(aiSummary))
                sb.AppendLine("AI 状态 : " + aiSummary);
            if (!string.IsNullOrEmpty(frontendNote))
                sb.AppendLine("前端状态: " + frontendNote);

            string crashPath = CrashLog.LogPath;
            if (File.Exists(crashPath))
            {
                try
                {
                    string[] lines = File.ReadAllLines(crashPath, Encoding.UTF8);
                    int start = Math.Max(0, lines.Length - 25);
                    sb.AppendLine();
                    sb.AppendLine("--- 最近异常日志 (末尾 25 行) ---");
                    for (int i = start; i < lines.Length; i++)
                        sb.AppendLine(lines[i]);
                }
                catch { }
            }
            return sb.ToString();
        }
    }

    internal sealed class OsProbeResult
    {
        public int Major;
        public int Minor;
        public int Build;
        public bool Is64BitOs;
        public bool IsLegacyWindows; // Win7 / Win8 / Win8.1 or Win10 < 1607
        public string OsSummary = "";
        public string DotNetSummary = "";
        public bool NativeEngineCompatible = true;
        public string NativeEngineReason = "正常";
        public bool LocalAiCompatible = true;
        public string LocalAiReason = "正常";
        public long DiskFreeMB = -1;
        public List<string> MissingWin7Updates = new List<string>();
    }

    internal static class OsCompatibility
    {
        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        private struct OSVERSIONINFOEXW
        {
            public int dwOSVersionInfoSize;
            public int dwMajorVersion;
            public int dwMinorVersion;
            public int dwBuildNumber;
            public int dwPlatformId;
            [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)]
            public string szCSDVersion;
            public ushort wServicePackMajor;
            public ushort wServicePackMinor;
            public ushort wSuiteMask;
            public byte wProductType;
            public byte wReserved;
        }

        [DllImport("ntdll.dll", ExactSpelling = true)]
        private static extern int RtlGetVersion(ref OSVERSIONINFOEXW versionInfo);

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        private static extern IntPtr GetModuleHandle(string lpModuleName);

        [DllImport("kernel32.dll", CharSet = CharSet.Ansi, SetLastError = true, ExactSpelling = true)]
        private static extern IntPtr GetProcAddress(IntPtr hModule, string procName);

        public static OsProbeResult Probe()
        {
            OsProbeResult res = new OsProbeResult();
            res.Is64BitOs = Environment.Is64BitOperatingSystem;
            try
            {
                OSVERSIONINFOEXW info = new OSVERSIONINFOEXW();
                info.dwOSVersionInfoSize = Marshal.SizeOf(typeof(OSVERSIONINFOEXW));
                if (RtlGetVersion(ref info) == 0 && info.dwMajorVersion > 0)
                {
                    res.Major = info.dwMajorVersion;
                    res.Minor = info.dwMinorVersion;
                    res.Build = info.dwBuildNumber;
                }
                else
                {
                    Version v = Environment.OSVersion.Version;
                    res.Major = v.Major;
                    res.Minor = v.Minor;
                    res.Build = v.Build;
                }
            }
            catch
            {
                Version v = Environment.OSVersion.Version;
                res.Major = v.Major;
                res.Minor = v.Minor;
                res.Build = v.Build;
            }

            string arch = res.Is64BitOs ? "x64" : "x86";
            string winName;
            if (res.Major >= 10 && res.Build >= 22000) winName = "Windows 11";
            else if (res.Major >= 10) winName = "Windows 10";
            else if (res.Major == 6 && res.Minor == 3) winName = "Windows 8.1";
            else if (res.Major == 6 && res.Minor == 2) winName = "Windows 8";
            else if (res.Major == 6 && res.Minor == 1) winName = "Windows 7 SP1";
            else winName = string.Format("Windows {0}.{1}", res.Major, res.Minor);

            res.OsSummary = string.Format("{0} (Build {1}, {2})", winName, res.Build, arch);
            res.IsLegacyWindows = (res.Major < 10) || (res.Major == 10 && res.Build < 14393);
            res.DotNetSummary = DetectDotNetRelease();
            res.DiskFreeMB = DetectFreeDiskMB(PortablePaths.DataDir);

            // Check actual kernel32 / user32 API availability required by bundled Win10+ binaries
            IntPtr k32 = GetModuleHandle("kernel32.dll");
            IntPtr u32 = GetModuleHandle("user32.dll");
            bool hasSetThreadDesc = k32 != IntPtr.Zero && GetProcAddress(k32, "SetThreadDescription") != IntPtr.Zero;
            bool hasGetDpiForWindow = u32 != IntPtr.Zero && GetProcAddress(u32, "GetDpiForWindow") != IntPtr.Zero;
            bool hasCreateFile2 = k32 != IntPtr.Zero && GetProcAddress(k32, "CreateFile2") != IntPtr.Zero;
            bool hasMapViewFromApp = k32 != IntPtr.Zero && GetProcAddress(k32, "MapViewOfFileFromApp") != IntPtr.Zero;
            bool hasAddDllDir = k32 != IntPtr.Zero && GetProcAddress(k32, "AddDllDirectory") != IntPtr.Zero;

            if (res.Major == 6 && res.Minor == 1)
            {
                if (!hasAddDllDir)
                    res.MissingWin7Updates.Add("KB2533623 (安全 DLL 加载补丁)");
                string sysDir = Environment.GetFolderPath(Environment.SpecialFolder.System);
                if (!string.IsNullOrEmpty(sysDir) && !File.Exists(Path.Combine(sysDir, "ucrtbase.dll")))
                    res.MissingWin7Updates.Add("KB2999226 (Universal C Runtime / UCRT)");
            }

            // If a dedicated Win7-compatible OpenSCAD engine exists in runtime\OpenSCAD-win7\openscad.com, PortablePaths selects it!
            if (PortablePaths.UsingWin7FallbackEngine)
            {
                res.NativeEngineCompatible = true;
                res.NativeEngineReason = "已启用 Win7 专用原生引擎目录";
            }
            else if (!PortablePaths.EngineFileExists)
            {
                res.NativeEngineCompatible = false;
                res.NativeEngineReason = "未安装原生引擎，自动使用内置 WASM 引擎";
            }
            else if (!res.Is64BitOs)
            {
                res.NativeEngineCompatible = false;
                res.NativeEngineReason = "32 位系统自动切换内置 WASM 引擎";
            }
            else if (!hasSetThreadDesc || !hasGetDpiForWindow)
            {
                // Confirm whether bundled openscad.exe actually statically imports SetThreadDescription / GetDpiForWindow
                if (BinaryContainsAsciiImport(PortablePaths.EngineGui, "SetThreadDescription") ||
                    BinaryContainsAsciiImport(PortablePaths.EngineGui, "GetDpiForWindow"))
                {
                    res.NativeEngineCompatible = false;
                    res.NativeEngineReason = "当前系统缺少 Win10 1607+ API，已自动切换内置 WASM 建模引擎避免报错";
                }
            }

            // Offline 3B AI strictly uses native C/C++ llama-server.exe (never WebAssembly)
            string llamaExe = Path.Combine(PortablePaths.AiRuntimeDir, "llama-server.exe");
            string llamaImpl = Path.Combine(PortablePaths.AiRuntimeDir, "llama-server-impl.dll");
            if (!File.Exists(llamaExe))
            {
                string altDir = Path.Combine(PortablePaths.DataDir, "ai-runtime");
                string altExe = Path.Combine(altDir, "llama-server.exe");
                if (File.Exists(altExe))
                {
                    llamaExe = altExe;
                    llamaImpl = Path.Combine(altDir, "llama-server-impl.dll");
                }
            }

            if (!res.Is64BitOs)
            {
                res.LocalAiCompatible = false;
                res.LocalAiReason = "离线 3B AI 采用 64 位原生 C++ 引擎（禁用 WebAssembly），32 位系统请使用远程 AI 接口";
            }
            else if (!File.Exists(llamaExe))
            {
                if (!hasCreateFile2 || !hasMapViewFromApp)
                {
                    res.LocalAiCompatible = false;
                    res.LocalAiReason = "离线 3B AI 采用原生 C++ 进程（不使用 WebAssembly）；Win7/8 请放置 runtime\\ai-win7 原生编译版或使用远程 AI 接口";
                }
                else
                {
                    res.LocalAiCompatible = true;
                    res.LocalAiReason = "原生 C++ 离线推理引擎（llama-server.exe，非 WebAssembly，首次使用可自动部署原生运行时）";
                }
            }
            else if (!hasCreateFile2 || !hasMapViewFromApp)
            {
                string checkTarget = File.Exists(llamaImpl) ? llamaImpl : llamaExe;
                if (BinaryContainsAsciiImport(checkTarget, "MapViewOfFileFromApp") ||
                    BinaryContainsAsciiImport(checkTarget, "CreateFile2"))
                {
                    res.LocalAiCompatible = false;
                    res.LocalAiReason = "离线 3B AI 严格采用原生 C++ 进程（禁用 WebAssembly）；当前 llama-server 依赖 Win8+ API，Win7 可放入 runtime\\ai-win7 原生版或使用远程 AI 接口";
                }
            }

            return res;
        }

        private static bool BinaryContainsAsciiImport(string path, string symbol)
        {
            try
            {
                if (string.IsNullOrEmpty(path) || !File.Exists(path)) return false;
                byte[] needle = Encoding.ASCII.GetBytes(symbol);
                // Read up to last/first sections safely in streaming chunks without allocating 200 MB at once
                using (FileStream fs = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite))
                {
                    byte[] buf = new byte[1024 * 1024 + 64];
                    long pos = 0;
                    while (pos < fs.Length)
                    {
                        fs.Position = pos;
                        int read = fs.Read(buf, 0, buf.Length);
                        if (read <= 0) break;
                        if (IndexOfBytes(buf, read, needle) >= 0) return true;
                        if (read < buf.Length) break;
                        pos += 1024 * 1024;
                    }
                }
            }
            catch { }
            return false;
        }

        private static int IndexOfBytes(byte[] haystack, int hayLen, byte[] needle)
        {
            int limit = hayLen - needle.Length;
            for (int i = 0; i <= limit; i++)
            {
                if (haystack[i] != needle[0]) continue;
                bool match = true;
                for (int j = 1; j < needle.Length; j++)
                {
                    if (haystack[i + j] != needle[j]) { match = false; break; }
                }
                if (match) return i;
            }
            return -1;
        }

        private static string DetectDotNetRelease()
        {
            try
            {
                using (RegistryKey ndp = Registry.LocalMachine.OpenSubKey(@"SOFTWARE\Microsoft\NET Framework Setup\NDP\v4\Full"))
                {
                    if (ndp != null)
                    {
                        object relObj = ndp.GetValue("Release");
                        if (relObj != null)
                        {
                            int rel = Convert.ToInt32(relObj);
                            if (rel >= 533320) return ".NET Framework 4.8.1";
                            if (rel >= 528040) return ".NET Framework 4.8";
                            if (rel >= 461808) return ".NET Framework 4.7.2";
                            if (rel >= 461308) return ".NET Framework 4.7.1";
                            if (rel >= 460798) return ".NET Framework 4.7";
                            if (rel >= 394802) return ".NET Framework 4.6.2";
                            if (rel >= 378389) return ".NET Framework 4.5+";
                        }
                    }
                }
            }
            catch { }
            return ".NET CLR " + Environment.Version;
        }

        public static long DetectFreeDiskMB(string path)
        {
            try
            {
                string root = Path.GetPathRoot(Path.GetFullPath(path));
                if (string.IsNullOrEmpty(root)) return -1;
                DriveInfo di = new DriveInfo(root);
                if (di.IsReady) return di.AvailableFreeSpace / (1024L * 1024L);
            }
            catch { }
            return -1;
        }
    }

    internal static class FeatureFlags
    {
        private static readonly object Sync = new object();
        private static Dictionary<string, object> _cached;

        public static Dictionary<string, object> GetPayload()
        {
            lock (Sync)
            {
                if (_cached != null) return new Dictionary<string, object>(_cached);
                _cached = BuildDefaultPayload();
                string path = Path.Combine(PortablePaths.DataDir, "features.json");
                if (!File.Exists(path))
                {
                    // Persist default features.json if writable so admins/teachers can inspect or toggle labs
                    try
                    {
                        Directory.CreateDirectory(PortablePaths.DataDir);
                        JavaScriptSerializer js = new JavaScriptSerializer();
                        File.WriteAllText(path, FormatSimpleJson(js.Serialize(_cached)), new UTF8Encoding(false));
                    }
                    catch { }
                }
                else
                {
                    try
                    {
                        JavaScriptSerializer js = new JavaScriptSerializer();
                        Dictionary<string, object> loaded = js.DeserializeObject(File.ReadAllText(path, Encoding.UTF8)) as Dictionary<string, object>;
                        if (loaded != null)
                        {
                            foreach (KeyValuePair<string, object> kv in loaded)
                                _cached[kv.Key] = kv.Value;
                        }
                    }
                    catch { }
                }

                if (AppInfo.SafeModeActive)
                {
                    _cached["safeMode"] = true;
                    _cached["localAi"] = false;
                    _cached["physicsSim"] = false;
                }
                return new Dictionary<string, object>(_cached);
            }
        }

        public static bool IsEnabled(string key, bool defaultValue)
        {
            Dictionary<string, object> d = GetPayload();
            object val;
            if (!d.TryGetValue(key, out val) || val == null) return defaultValue;
            try { return Convert.ToBoolean(val); }
            catch { return defaultValue; }
        }

        public static Dictionary<string, object> UpdateFlags(Dictionary<string, object> patch)
        {
            lock (Sync)
            {
                Dictionary<string, object> current = GetPayload();
                if (patch != null)
                {
                    foreach (KeyValuePair<string, object> kv in patch)
                    {
                        if (string.IsNullOrEmpty(kv.Key)) continue;
                        current[kv.Key] = kv.Value;
                    }
                }
                _cached = current;
                try
                {
                    string path = Path.Combine(PortablePaths.DataDir, "features.json");
                    Directory.CreateDirectory(PortablePaths.DataDir);
                    JavaScriptSerializer js = new JavaScriptSerializer();
                    File.WriteAllText(path, FormatSimpleJson(js.Serialize(_cached)), new UTF8Encoding(false));
                }
                catch { }
                return new Dictionary<string, object>(_cached);
            }
        }

        private static Dictionary<string, object> BuildDefaultPayload()
        {
            OsProbeResult os = AppInfo.ProbeOs();
            Dictionary<string, object> d = new Dictionary<string, object>();
            d["channel"] = "beta"; // stable | beta | labs
            // GA features
            d["editor"] = true;
            d["customizer"] = true;
            d["scadzAssembly"] = true;
            d["scadConverter"] = true;
            d["autosave"] = true;
            d["partsLibrary"] = true;
            // Beta features (enabled in 0.2 with Beta indicator)
            d["physicsSim"] = !AppInfo.SafeModeActive;
            d["mujocoTransmission"] = !AppInfo.SafeModeActive;
            d["curriculum"] = true;
            d["localAi"] = os.LocalAiCompatible && !AppInfo.SafeModeActive;
            d["remoteAi"] = true;
            // Labs features (accessible with clear experimental/educational disclaimers; toggleable)
            d["labsEnabled"] = true;
            d["fem"] = true;
            d["partWebSearch"] = true;
            d["wokwi"] = false;
            d["glbToScad"] = true;
            // Cut features in 0.2
            d["legacyOpenScadGui"] = false;
            d["devtools"] = AppInfo.DevToolsEnabled;
            return d;
        }

        private static string FormatSimpleJson(string raw)
        {
            return raw;
        }
    }
}
