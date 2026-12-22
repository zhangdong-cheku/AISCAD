using System;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;

namespace OpenScadGreen
{
    internal static class PortablePaths
    {
        public static string ExePath { get; private set; }
        public static string AppRoot { get; private set; }
        public static string StudioDistDir { get; private set; }
        public static string ExternalRuntimeDir { get; private set; }
        public static string WebView2Dir { get; private set; }
        public static string WebView2FixedRuntimeDir { get; private set; }
        public static string EngineDir { get; private set; }
        public static string EngineCom { get; private set; }
        public static string EngineGui { get; private set; }
        public static string SystemOpenScadCom { get; private set; }
        public static bool UsingWin7FallbackEngine { get; private set; }
        public static string LibrariesDir { get; private set; }
        public static string ExamplesDir { get; private set; }
        public static string WebView2LoaderPath { get; private set; }
        public static string DataDir { get; private set; }
        public static string VolatileDataDir { get; private set; }
        public static string AsciiSafeTempRoot { get; private set; }
        public static bool IsCloudSyncedRoot { get; private set; }
        public static string PreviewDir { get; private set; }
        public static string AutosaveDir { get; private set; }
        public static string BackupsDir { get; private set; }
        public static string BlobCacheDir { get; private set; }
        public static string WebView2UserDataDir { get; private set; }
        public static string AiRuntimeDir { get; private set; }
        public static string ModelsDir { get; private set; }
        public static string ExternalModelsDir { get; private set; }
        public static string ThirdPartyNoticesPath { get; private set; }
        public static string LicensesDir { get; private set; }

        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        private struct NETRESOURCE
        {
            public int dwScope;
            public int dwType;
            public int dwDisplayType;
            public int dwUsage;
            public string lpLocalName;
            public string lpRemoteName;
            public string lpComment;
            public string lpProvider;
        }

        [DllImport("mpr.dll", CharSet = CharSet.Unicode)]
        private static extern int WNetGetConnection(string localName, StringBuilder remoteName, ref int length);

        [DllImport("mpr.dll", CharSet = CharSet.Unicode)]
        private static extern int WNetAddConnection2(ref NETRESOURCE netResource, string password, string username, int flags);

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        private static extern uint GetShortPathName(string lpszLongPath, StringBuilder lpszShortPath, uint cchBuffer);

        private static readonly object JunctionLock = new object();

        static PortablePaths()
        {
            string loc = Assembly.GetExecutingAssembly().Location;
            if (string.IsNullOrEmpty(loc))
            {
                string candidate = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "AISCAD.exe");
                loc = File.Exists(candidate)
                    ? candidate
                    : Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "OpenSCADGreen.exe");
            }
            ExePath = TryResolveUncToMappedDrive(Path.GetFullPath(loc));

            string start = Path.GetDirectoryName(ExePath) ?? AppDomain.CurrentDomain.BaseDirectory;
            AppRoot = FindRoot(start) ?? start;
            StudioDistDir = Path.Combine(AppRoot, "studio", "dist");
            ExternalRuntimeDir = ResolveExternalRuntimeDir(AppRoot);
            string localRuntimeRoot = Path.Combine(AppRoot, "runtime");
            string extRuntimeRoot = !string.IsNullOrEmpty(ExternalRuntimeDir) ? ExternalRuntimeDir : localRuntimeRoot;
            WebView2Dir = Directory.Exists(Path.Combine(localRuntimeRoot, "webview2"))
                ? Path.Combine(localRuntimeRoot, "webview2")
                : Path.Combine(extRuntimeRoot, "webview2");
            AsciiSafeTempRoot = ResolveAsciiSafeTempRoot();

            // Check optional Win7-dedicated native directories if running on Windows 7/8/8.1 (strictly native C/C++ binaries, never WebAssembly for 3B AI)
            Version osVer = Environment.OSVersion.Version;
            string win7AiDir = FirstExistingFileParent(
                Path.Combine(localRuntimeRoot, "ai-win7", "llama-server.exe"),
                Path.Combine(extRuntimeRoot, "ai-win7", "llama-server.exe"));
            string standardAiDir = FirstExistingFileParent(
                Path.Combine(localRuntimeRoot, "ai", "llama-server.exe"),
                Path.Combine(extRuntimeRoot, "ai", "llama-server.exe")) ?? Path.Combine(localRuntimeRoot, "ai");
            AiRuntimeDir = (osVer.Major < 10 && !string.IsNullOrEmpty(win7AiDir))
                ? win7AiDir
                : standardAiDir;

            SystemOpenScadCom = ResolveSystemOpenScadCom();
            string systemOpenScadDir = !string.IsNullOrEmpty(SystemOpenScadCom)
                ? Path.GetDirectoryName(SystemOpenScadCom)
                : "";

            string win7EngineDir = FirstExistingFileParent(
                Path.Combine(localRuntimeRoot, "OpenSCAD-win7", "openscad.com"),
                Path.Combine(extRuntimeRoot, "OpenSCAD-win7", "openscad.com"));
            string standardEngineDir = FirstExistingFileParent(
                Path.Combine(localRuntimeRoot, "OpenSCAD", "openscad.com"),
                Path.Combine(extRuntimeRoot, "OpenSCAD", "openscad.com"),
                !string.IsNullOrEmpty(SystemOpenScadCom) ? SystemOpenScadCom : "") ?? Path.Combine(localRuntimeRoot, "OpenSCAD");
            if (osVer.Major < 10 && !string.IsNullOrEmpty(win7EngineDir))
            {
                EngineDir = win7EngineDir;
                UsingWin7FallbackEngine = true;
            }
            else
            {
                EngineDir = standardEngineDir;
                UsingWin7FallbackEngine = false;
            }
            // MinGW64 openscad.com std::filesystem throws Illegal byte sequence if its own directory contains non-ASCII characters (e.g. Chinese Desktop/folder).
            if (Directory.Exists(EngineDir) && !IsAsciiPath(EngineDir))
            {
                EngineDir = EnsureAsciiDirectoryAlias(EngineDir, "eng");
                standardEngineDir = EngineDir;
            }
            EngineCom = Path.Combine(EngineDir, "openscad.com");
            EngineGui = Path.Combine(EngineDir, "openscad.exe");
            LibrariesDir = FirstExistingDir(
                Path.Combine(EngineDir, "libraries"),
                Path.Combine(standardEngineDir, "libraries"),
                !string.IsNullOrEmpty(extRuntimeRoot) ? Path.Combine(extRuntimeRoot, "OpenSCAD", "libraries") : "",
                !string.IsNullOrEmpty(systemOpenScadDir) ? Path.Combine(systemOpenScadDir, "libraries") : "") ?? Path.Combine(standardEngineDir, "libraries");
            ExamplesDir = FirstExistingDir(
                Path.Combine(EngineDir, "examples"),
                Path.Combine(standardEngineDir, "examples"),
                !string.IsNullOrEmpty(extRuntimeRoot) ? Path.Combine(extRuntimeRoot, "OpenSCAD", "examples") : "",
                !string.IsNullOrEmpty(systemOpenScadDir) ? Path.Combine(systemOpenScadDir, "examples") : "") ?? Path.Combine(standardEngineDir, "examples");

            ThirdPartyNoticesPath = Path.Combine(AppRoot, "THIRD_PARTY_NOTICES.txt");
            LicensesDir = Path.Combine(AppRoot, "licenses");

            string arch = IntPtr.Size == 8 ? "x64" : "x86";
            string loaderCandidate1 = Path.Combine(localRuntimeRoot, "webview2", arch, "WebView2Loader.dll");
            string loaderCandidateExt = Path.Combine(extRuntimeRoot, "webview2", arch, "WebView2Loader.dll");
            string loaderCandidate2 = Path.Combine(AppRoot, "WebView2Loader.dll");
            WebView2LoaderPath = File.Exists(loaderCandidate1)
                ? loaderCandidate1
                : (File.Exists(loaderCandidateExt) ? loaderCandidateExt : loaderCandidate2);

            // Detect bundled Fixed Version WebView2 runtime (e.g. Chromium/WebView2 109.0.1518.140 for Windows 7 SP1)
            WebView2FixedRuntimeDir = ResolveFixedWebView2Dir(AppRoot, extRuntimeRoot);

            DataDir = Path.Combine(AppRoot, "data");
            bool usingLocalFallback = false;
            try
            {
                Directory.CreateDirectory(DataDir);
                string probe = Path.Combine(DataDir, ".aiscad_write_probe");
                File.WriteAllText(probe, "1");
                File.Delete(probe);
            }
            catch
            {
                // Fallback to LocalAppData\AISCAD if running from read-only media (with migration from legacy OpenSCADGreen)
                usingLocalFallback = true;
                string localApp = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
                DataDir = Path.Combine(localApp, "AISCAD");
                Directory.CreateDirectory(DataDir);
                TryMigrateLegacyLocalAppData(Path.Combine(localApp, "OpenSCADGreen"), DataDir);
            }

            int rootHash = StringComparer.OrdinalIgnoreCase.GetHashCode(AppRoot) & 0x7FFFFFFF;
            string localBase = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            if (string.IsNullOrEmpty(localBase)) localBase = Path.GetTempPath();

            IsCloudSyncedRoot = DetectCloudSyncedPath(AppRoot) &&
                !string.Equals(Environment.GetEnvironmentVariable("AISCAD_PORTABLE_DATA"), "1", StringComparison.Ordinal);

            if (usingLocalFallback)
            {
                VolatileDataDir = DataDir;
            }
            else if (IsCloudSyncedRoot)
            {
                try
                {
                    VolatileDataDir = Path.Combine(localBase, "AISCAD", "volatile_" + rootHash.ToString("x8"));
                    Directory.CreateDirectory(VolatileDataDir);
                }
                catch
                {
                    VolatileDataDir = DataDir;
                }
            }
            else
            {
                VolatileDataDir = DataDir;
            }

            PreviewDir = Path.Combine(VolatileDataDir, "preview");
            AutosaveDir = Path.Combine(VolatileDataDir, "autosave");
            BackupsDir = Path.Combine(VolatileDataDir, "backups");
            ModelsDir = Path.Combine(DataDir, "models");
            ExternalModelsDir = ResolveExternalModelsDir(AppRoot);
            BlobCacheDir = Path.Combine(AsciiSafeTempRoot, "aiscad-blobs");

            // Keep WebView2 Chromium profile in local non-synced storage so OneDrive / USB / SMB file locks never freeze or white-screen the UI
            try
            {
                WebView2UserDataDir = Path.Combine(localBase, "AISCAD", "wv2_" + rootHash.ToString("x8"));
                Directory.CreateDirectory(WebView2UserDataDir);
            }
            catch
            {
                WebView2UserDataDir = Path.Combine(VolatileDataDir, "webview2");
            }
        }

        public static bool IsAsciiPath(string path)
        {
            if (string.IsNullOrEmpty(path)) return true;
            for (int i = 0; i < path.Length; i++)
            {
                if (path[i] > 127) return false;
            }
            return true;
        }

        private static string ResolveAsciiSafeTempRoot()
        {
            string sysTemp = Path.GetTempPath();
            if (IsAsciiPath(sysTemp))
            {
                try
                {
                    string p = Path.Combine(sysTemp, "aiscad-rt");
                    Directory.CreateDirectory(p);
                    return p;
                }
                catch { }
            }

            string[] fallbacks = new[]
            {
                Environment.GetEnvironmentVariable("PUBLIC"),
                Environment.GetEnvironmentVariable("ProgramData"),
                Environment.GetEnvironmentVariable("SystemDrive")
            };
            foreach (string fb in fallbacks)
            {
                if (string.IsNullOrEmpty(fb) || !IsAsciiPath(fb)) continue;
                try
                {
                    string candidate = Path.Combine(fb.TrimEnd('\\') + "\\", "AISCAD_Temp");
                    Directory.CreateDirectory(candidate);
                    string probe = Path.Combine(candidate, ".w_" + Guid.NewGuid().ToString("N"));
                    File.WriteAllText(probe, "1");
                    File.Delete(probe);
                    return candidate;
                }
                catch { }
            }
            return sysTemp;
        }

        public static string EnsureAsciiDirectoryAlias(string realDir, string tag)
        {
            if (string.IsNullOrEmpty(realDir) || IsAsciiPath(realDir))
                return realDir;
            try
            {
                string full = Path.GetFullPath(realDir);
                if (IsAsciiPath(full)) return full;

                // 1. Fast path: Windows 8.3 short path when enabled on the volume
                StringBuilder sb = new StringBuilder(1024);
                uint len = GetShortPathName(full, sb, (uint)sb.Capacity);
                if (len > 0 && len < sb.Capacity)
                {
                    string shortPath = sb.ToString();
                    if (IsAsciiPath(shortPath) && Directory.Exists(shortPath))
                        return shortPath;
                }

                // 2. Universal non-admin fallback: NTFS directory junction inside AsciiSafeTempRoot
                lock (JunctionLock)
                {
                    int h1 = StringComparer.OrdinalIgnoreCase.GetHashCode(full) & 0x7FFFFFFF;
                    int h2 = full.Length;
                    string aliasDir = Path.Combine(AsciiSafeTempRoot, string.Format("j_{0}_{1:x8}_{2}", tag ?? "dir", h1, h2));
                    string targetMarker = aliasDir + ".target";
                    if (Directory.Exists(aliasDir) && File.Exists(targetMarker))
                    {
                        try
                        {
                            string prev = File.ReadAllText(targetMarker, Encoding.UTF8).Trim();
                            if (string.Equals(prev, full, StringComparison.OrdinalIgnoreCase))
                                return aliasDir;
                        }
                        catch { }
                    }
                    try
                    {
                        if (Directory.Exists(aliasDir))
                        {
                            // rmdir on a junction removes ONLY the reparse point, never target contents
                            using (System.Diagnostics.Process pRm = System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo("cmd.exe", "/d /c rmdir \"" + aliasDir + "\"")
                            {
                                CreateNoWindow = true,
                                UseShellExecute = false
                            }))
                            {
                                if (pRm != null) pRm.WaitForExit(3000);
                            }
                        }
                    }
                    catch { }

                    Directory.CreateDirectory(AsciiSafeTempRoot);
                    using (System.Diagnostics.Process pMk = System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(
                        "cmd.exe",
                        "/d /c mklink /J \"" + aliasDir + "\" \"" + full.TrimEnd('\\') + "\"")
                    {
                        CreateNoWindow = true,
                        UseShellExecute = false,
                        RedirectStandardOutput = true,
                        RedirectStandardError = true
                    }))
                    {
                        if (pMk != null) pMk.WaitForExit(4000);
                    }
                    if (Directory.Exists(aliasDir))
                    {
                        try { File.WriteAllText(targetMarker, full, Encoding.UTF8); } catch { }
                        return aliasDir;
                    }
                }
            }
            catch { }
            return realDir;
        }

        private static bool DetectCloudSyncedPath(string path)
        {
            if (string.IsNullOrEmpty(path)) return false;
            try
            {
                string full = Path.GetFullPath(path).TrimEnd('\\') + "\\";
                string[] envVars = new[] { "OneDrive", "OneDriveConsumer", "OneDriveCommercial" };
                foreach (string ev in envVars)
                {
                    string val = Environment.GetEnvironmentVariable(ev);
                    if (!string.IsNullOrEmpty(val))
                    {
                        string norm = Path.GetFullPath(val).TrimEnd('\\') + "\\";
                        if (full.StartsWith(norm, StringComparison.OrdinalIgnoreCase))
                            return true;
                    }
                }
                if (full.IndexOf("\\OneDrive\\", StringComparison.OrdinalIgnoreCase) >= 0 ||
                    full.IndexOf("\\OneDrive - ", StringComparison.OrdinalIgnoreCase) >= 0)
                {
                    return true;
                }
            }
            catch { }
            return false;
        }

        private static string FirstExistingFileParent(params string[] fileCandidates)
        {
            if (fileCandidates == null) return null;
            foreach (string f in fileCandidates)
            {
                if (string.IsNullOrEmpty(f)) continue;
                try
                {
                    if (File.Exists(f))
                        return Path.GetDirectoryName(Path.GetFullPath(f));
                }
                catch { }
            }
            return null;
        }

        private static string FirstExistingDir(params string[] dirCandidates)
        {
            if (dirCandidates == null) return null;
            foreach (string d in dirCandidates)
            {
                if (string.IsNullOrEmpty(d)) continue;
                try
                {
                    if (Directory.Exists(d))
                        return Path.GetFullPath(d);
                }
                catch { }
            }
            return null;
        }

        private static string ResolveExternalRuntimeDir(string appRoot)
        {
            try
            {
                string envDir = Environment.GetEnvironmentVariable("AISCAD_RUNTIME_DIR");
                if (!string.IsNullOrEmpty(envDir) && Directory.Exists(envDir))
                    return Path.GetFullPath(envDir);

                string lockFile = Path.Combine(appRoot, "runtime.lock.json");
                if (File.Exists(lockFile))
                {
                    try
                    {
                        string lockText = File.ReadAllText(lockFile, Encoding.UTF8);
                        System.Text.RegularExpressions.Match m = System.Text.RegularExpressions.Regex.Match(
                            lockText,
                            "\"runtimeJunctionTarget\"\\s*:\\s*\"([^\"]+)\"");
                        if (m.Success)
                        {
                            string unescaped = m.Groups[1].Value.Replace("\\\\", "\\");
                            if (!string.IsNullOrEmpty(unescaped) && Directory.Exists(unescaped))
                                return Path.GetFullPath(unescaped);
                        }
                    }
                    catch { }
                }

                DirectoryInfo cur = new DirectoryInfo(appRoot);
                for (int i = 0; i < 6 && cur != null; i++)
                {
                    string candidate = Path.Combine(cur.FullName, "aiscad-work", "runtime");
                    if (Directory.Exists(candidate))
                        return candidate;
                    cur = cur.Parent;
                }
            }
            catch { }
            return "";
        }

        private static string ResolveSystemOpenScadCom()
        {
            try
            {
                string envOscad = Environment.GetEnvironmentVariable("OPENSCAD_BINARY");
                if (!string.IsNullOrEmpty(envOscad) && File.Exists(envOscad))
                {
                    string dir = Path.GetDirectoryName(Path.GetFullPath(envOscad));
                    string com = Path.Combine(dir, "openscad.com");
                    return File.Exists(com) ? com : Path.GetFullPath(envOscad);
                }

                string pf64 = Environment.GetEnvironmentVariable("ProgramW6432") ?? Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles);
                string pf86 = Environment.GetEnvironmentVariable("ProgramFiles(x86)") ?? "";
                string localPrograms = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData) ?? "", "Programs");
                string[] bases = new[] { pf64, Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), pf86, localPrograms };
                string[] folderNames = new[] { "OpenSCAD (Nightly)", "OpenSCAD" };
                foreach (string b in bases)
                {
                    if (string.IsNullOrEmpty(b)) continue;
                    foreach (string fn in folderNames)
                    {
                        string com = Path.Combine(b, fn, "openscad.com");
                        if (File.Exists(com)) return com;
                    }
                }

                using (Microsoft.Win32.RegistryKey k = Microsoft.Win32.Registry.LocalMachine.OpenSubKey(@"Software\Classes\OpenSCAD_File\shell\open\command", false))
                {
                    if (k != null)
                    {
                        string cmd = Convert.ToString(k.GetValue("")) ?? "";
                        int q1 = cmd.IndexOf('"');
                        int q2 = q1 >= 0 ? cmd.IndexOf('"', q1 + 1) : -1;
                        string exeCandidate = (q1 >= 0 && q2 > q1) ? cmd.Substring(q1 + 1, q2 - q1 - 1) : cmd.Split(' ')[0];
                        if (!string.IsNullOrEmpty(exeCandidate) && File.Exists(exeCandidate))
                        {
                            string dir = Path.GetDirectoryName(Path.GetFullPath(exeCandidate));
                            string com = Path.Combine(dir, "openscad.com");
                            if (File.Exists(com)) return com;
                        }
                    }
                }
            }
            catch { }
            return "";
        }

        private static string ResolveExternalModelsDir(string appRoot)
        {
            try
            {
                string envDir = Environment.GetEnvironmentVariable("AISCAD_MODELS_DIR");
                if (!string.IsNullOrEmpty(envDir) && Directory.Exists(envDir))
                    return Path.GetFullPath(envDir);

                DirectoryInfo cur = new DirectoryInfo(appRoot);
                for (int i = 0; i < 6 && cur != null; i++)
                {
                    string candidate = Path.Combine(cur.FullName, "aiscad-work", "models");
                    if (Directory.Exists(candidate))
                        return candidate;
                    cur = cur.Parent;
                }
            }
            catch { }
            return "";
        }

        private static string ResolveFixedWebView2Dir(string appRoot, string extRuntimeRoot)
        {
            try
            {
                string envDir = Environment.GetEnvironmentVariable("AISCAD_WEBVIEW2_DIR");
                if (!string.IsNullOrEmpty(envDir) && File.Exists(Path.Combine(envDir, "msedgewebview2.exe")))
                    return Path.GetFullPath(envDir);

                string[] candidates = new[]
                {
                    Path.Combine(appRoot, "runtime", "webview2", "fixed109"),
                    Path.Combine(appRoot, "runtime", "webview2", "fixed"),
                    !string.IsNullOrEmpty(extRuntimeRoot) ? Path.Combine(extRuntimeRoot, "webview2", "fixed109") : "",
                    !string.IsNullOrEmpty(extRuntimeRoot) ? Path.Combine(extRuntimeRoot, "webview2", "fixed") : ""
                };
                foreach (string c in candidates)
                {
                    if (!string.IsNullOrEmpty(c) && File.Exists(Path.Combine(c, "msedgewebview2.exe")))
                        return c;
                }
            }
            catch { }
            return null;
        }

        private static void TryMigrateLegacyLocalAppData(string legacyDir, string newDir)
        {
            try
            {
                if (!Directory.Exists(legacyDir)) return;
                string[] filesToMigrate = new[] { "settings.json", "ai-nanbeige.json", "part-web-search.json" };
                foreach (string f in filesToMigrate)
                {
                    string src = Path.Combine(legacyDir, f);
                    string dst = Path.Combine(newDir, f);
                    if (File.Exists(src) && !File.Exists(dst))
                        File.Copy(src, dst, false);
                }
                string oldAuto = Path.Combine(legacyDir, "autosave");
                string newAuto = Path.Combine(newDir, "autosave");
                if (Directory.Exists(oldAuto) && !Directory.Exists(newAuto))
                {
                    Directory.CreateDirectory(newAuto);
                    foreach (string src in Directory.GetFiles(oldAuto))
                    {
                        string dst = Path.Combine(newAuto, Path.GetFileName(src));
                        if (!File.Exists(dst)) File.Copy(src, dst, false);
                    }
                }
            }
            catch { }
        }

        public static bool EngineFileExists
        {
            get { return File.Exists(EngineCom); }
        }

        public static bool EngineReady
        {
            get { return EngineFileExists && AppInfo.ProbeOs().NativeEngineCompatible; }
        }

        public static bool StudioReady
        {
            get { return File.Exists(Path.Combine(StudioDistDir, "index.html")); }
        }

        public static string EngineMissingMessage
        {
            get
            {
                if (EngineFileExists && !AppInfo.ProbeOs().NativeEngineCompatible)
                {
                    return AppInfo.ProbeOs().NativeEngineReason;
                }
                return "没有找到原生建模引擎 openscad.com。" + Environment.NewLine +
                       "AISCAD 便携版需保持完整目录结构，请把整个文件夹一起复制（或在工作台内使用内置 WASM 引擎）：" + Environment.NewLine +
                       EngineCom;
            }
        }

        private static string TryResolveUncToMappedDrive(string fullPath)
        {
            try
            {
                if (string.IsNullOrEmpty(fullPath) || !fullPath.StartsWith(@"\\", StringComparison.Ordinal))
                    return fullPath;

                for (char c = 'Z'; c >= 'D'; c--)
                {
                    string drive = c + ":";
                    int len = 512;
                    StringBuilder sb = new StringBuilder(len);
                    if (WNetGetConnection(drive, sb, ref len) == 0)
                    {
                        string remote = sb.ToString().TrimEnd('\\');
                        if (!string.IsNullOrEmpty(remote) && fullPath.StartsWith(remote, StringComparison.OrdinalIgnoreCase))
                        {
                            string rest = fullPath.Substring(remote.Length).TrimStart('\\');
                            string candidate = string.IsNullOrEmpty(rest) ? (drive + "\\") : Path.Combine(drive + "\\", rest);
                            if (File.Exists(candidate) || Directory.Exists(candidate))
                                return candidate;
                        }
                    }
                }

                string trimmed = fullPath.Substring(2);
                int firstSlash = trimmed.IndexOf('\\');
                if (firstSlash > 0)
                {
                    int secondSlash = trimmed.IndexOf('\\', firstSlash + 1);
                    string shareRoot = secondSlash > 0
                        ? @"\\" + trimmed.Substring(0, secondSlash)
                        : @"\\" + trimmed;
                    string remainder = secondSlash > 0 ? trimmed.Substring(secondSlash + 1) : "";

                    for (char c = 'Z'; c >= 'M'; c--)
                    {
                        string drive = c + ":";
                        if (Directory.Exists(drive + "\\")) continue;
                        NETRESOURCE nr = new NETRESOURCE
                        {
                            dwType = 1,
                            lpLocalName = drive,
                            lpRemoteName = shareRoot
                        };
                        if (WNetAddConnection2(ref nr, null, null, 0) == 0)
                        {
                            string mapped = string.IsNullOrEmpty(remainder) ? (drive + "\\") : Path.Combine(drive + "\\", remainder);
                            if (File.Exists(mapped) || Directory.Exists(mapped))
                                return mapped;
                        }
                    }
                }
            }
            catch { }
            return fullPath;
        }

        private static string FindRoot(string start)
        {
            DirectoryInfo dir = new DirectoryInfo(start);
            for (int i = 0; i < 8 && dir != null; i++)
            {
                if (File.Exists(Path.Combine(dir.FullName, "runtime", "OpenSCAD", "openscad.com")) ||
                    File.Exists(Path.Combine(dir.FullName, "studio", "dist", "index.html")))
                {
                    return dir.FullName;
                }
                dir = dir.Parent;
            }
            return null;
        }
    }
}
