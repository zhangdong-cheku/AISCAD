using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.IO.Pipes;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;

namespace OpenScadGreen
{
    internal static class Program
    {
        [DllImport("user32.dll")]
        private static extern bool SetProcessDPIAware();

        private static Mutex _folderMutex;
        private static bool _ownsFolderMutex;
        private static volatile bool _handoffStop;
        public static bool IsSecondaryInstanceInSameFolder
        {
            get { return _folderMutex != null && !_ownsFolderMutex; }
        }

        private static string HandoffPipeName
        {
            get
            {
                int hash = StringComparer.OrdinalIgnoreCase.GetHashCode(PortablePaths.AppRoot) & 0x7FFFFFFF;
                return "AISCAD_Handoff_" + hash.ToString("x8");
            }
        }

        private static string SentinelPath
        {
            get { return Path.Combine(PortablePaths.VolatileDataDir, "startup.sentinel"); }
        }

        [STAThread]
        private static int Main(string[] args)
        {
            try { SetProcessDPIAware(); } catch { }
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Application.SetUnhandledExceptionMode(UnhandledExceptionMode.CatchException);
            Application.ThreadException += delegate(object s, ThreadExceptionEventArgs e) { Report(e.Exception); };
            AppDomain.CurrentDomain.UnhandledException += delegate(object s, UnhandledExceptionEventArgs e)
            {
                Exception ex = e.ExceptionObject as Exception;
                if (ex != null) LogCrashOnly(ex);
            };
            TaskScheduler.UnobservedTaskException += delegate(object s, UnobservedTaskExceptionEventArgs e)
            {
                try { e.SetObserved(); } catch { }
                if (e.Exception != null) LogCrashOnly(e.Exception);
            };

            // OpenSCAD CLI passthrough subcommand (`AISCAD.exe cli -o out.stl -D a=1 in.scad`)
            if (args != null && args.Length > 0 && string.Equals(args[0], "cli", StringComparison.OrdinalIgnoreCase))
            {
                string[] sub = new string[args.Length - 1];
                Array.Copy(args, 1, sub, 0, sub.Length);
                return Cli.RunOpenScadPassthrough(sub);
            }

            // Parse global GUI/CLI flags (`--safe-mode`, `--devtools`, `--disable-gpu`) while preserving all OpenSCAD CLI flags
            List<string> remainingArgs = new List<string>();
            bool afterDoubleDash = false;
            if (args != null)
            {
                foreach (string a in args)
                {
                    if (afterDoubleDash)
                    {
                        remainingArgs.Add(a);
                        continue;
                    }
                    if (a == "--")
                    {
                        afterDoubleDash = true;
                        remainingArgs.Add(a);
                        continue;
                    }
                    if (string.Equals(a, "--safe-mode", StringComparison.OrdinalIgnoreCase))
                    {
                        AppInfo.SafeModeActive = true;
                        AppInfo.SafeModeReason = "命令行 --safe-mode 指定";
                    }
                    else if (string.Equals(a, "--devtools", StringComparison.OrdinalIgnoreCase))
                    {
                        AppInfo.DevToolsEnabled = true;
                    }
                    else if (string.Equals(a, "--disable-gpu", StringComparison.OrdinalIgnoreCase))
                    {
                        Environment.SetEnvironmentVariable("AISCAD_DISABLE_GPU", "1");
                    }
                    else
                    {
                        remainingArgs.Add(a);
                    }
                }
            }

            // Check native lightweight WinForms mode (`--native [file]`)
            if (remainingArgs.Count > 0 && remainingArgs[0].Equals("--native", StringComparison.OrdinalIgnoreCase))
            {
#if AISCAD_CONSOLE
                return LaunchDetachedGuiExe(args);
#else
                QueueStartupFileAssociationRefresh();
                List<string> nativeRest = remainingArgs.Count > 1
                    ? remainingArgs.GetRange(1, remainingArgs.Count - 1)
                    : new List<string>();
                string nativeFile = ResolveInitialCadFilePath(nativeRest);
                StartBackgroundTempCleanup();
                Application.Run(new MainForm(nativeFile));
                return 0;
#endif
            }

            // Route AISCAD maintenance commands & full OpenSCAD CLI options before initializing any GUI window
            int cliExitCode;
            GuiLaunchCliOverrides guiOverrides;
            if (Cli.TryDispatchHeadlessCli(remainingArgs, out cliExitCode, out guiOverrides))
            {
                return cliExitCode;
            }

#if AISCAD_CONSOLE
            // Console companion (`AISCAD.com`) invoked with GUI arguments (`AISCAD` or `AISCAD model.scad`):
            // launch the GUI subsystem executable `AISCAD.exe` detached so the shell prompt is not blocked.
            return LaunchDetachedGuiExe(args);
#else
            if (guiOverrides != null && guiOverrides.ResetWindowSettings)
            {
                AppSettings defaults = new AppSettings();
                AppSettings.Shared.WindowX = defaults.WindowX;
                AppSettings.Shared.WindowY = defaults.WindowY;
                AppSettings.Shared.WindowW = defaults.WindowW;
                AppSettings.Shared.WindowH = defaults.WindowH;
                AppSettings.Shared.Maximized = defaults.Maximized;
                AppSettings.Shared.Orthographic = defaults.Orthographic;
                AppSettings.Shared.Save();
            }
            if (guiOverrides != null && guiOverrides.Orthographic.HasValue)
            {
                AppSettings.Shared.Orthographic = guiOverrides.Orthographic.Value;
            }

            // Shift key held during launch enters Safe Mode
            try
            {
                if (!AppInfo.SafeModeActive && (Control.ModifierKeys & Keys.Shift) == Keys.Shift)
                {
                    AppInfo.SafeModeActive = true;
                    AppInfo.SafeModeReason = "启动时按住 Shift 键";
                }
            }
            catch { }

            // Automatic crash-loop Safe Mode guard (2 consecutive incomplete startups)
            CheckAndRecordStartupSentinel();

            // Named mutex per portable AppRoot so simultaneous instances do not clobber autosave.scadz
            AcquirePortableInstanceMutex();

            // Background stale temp directory cleanup & disk space check
            StartBackgroundTempCleanup();
            WarnIfCriticallyLowDiskSpace();

            // Automatically bind .scadz and .scad file associations on every GUI startup off the UI thread
            QueueStartupFileAssociationRefresh();

            string initialFile = (guiOverrides != null && !string.IsNullOrEmpty(guiOverrides.InitialFilePath))
                ? guiOverrides.InitialFilePath
                : (ResolveInitialCadFilePath(remainingArgs) ?? "");
            string initialScadOverrideSource = (guiOverrides != null) ? guiOverrides.BuildOverriddenScadPrefix() : "";
            string initialColorScheme = (guiOverrides != null) ? (guiOverrides.ColorScheme ?? "") : "";
            string initialProjection = (guiOverrides != null && guiOverrides.Orthographic.HasValue)
                ? (guiOverrides.Orthographic.Value ? "ortho" : "perspective")
                : "";

            // Single-instance file handoff: when user double-clicks a .scadz/.scad while an instance in this folder is already running,
            // forward the file path over local Named Pipe and exit immediately instead of spawning a duplicate 450 MB WebView2 host.
            if (IsSecondaryInstanceInSameFolder && !string.IsNullOrEmpty(initialFile))
            {
                if (TryForwardFileToPrimaryInstance(initialFile))
                {
                    MarkStartupHealthy();
                    ReleasePortableInstanceMutex();
                    return 0;
                }
            }

            if (!PortablePaths.StudioReady)
            {
                Application.Run(new MainForm(initialFile));
                MarkStartupHealthy();
                ReleasePortableInstanceMutex();
                return 0;
            }

            StudioHostForm hostForm = null;
            using (StudioServer server = new StudioServer(
                PortablePaths.StudioDistDir,
                initialFile,
                delegate(string filter) { return hostForm != null ? hostForm.ShowNativeOpenDialog(filter) : new DialogResultPayload { Cancelled = true }; },
                delegate(string suggested, string filter, string path, byte[] data) { return hostForm != null ? hostForm.ShowNativeSaveDialog(suggested, filter, path, data) : new DialogResultPayload { Cancelled = true }; },
                delegate
                {
                    if (hostForm != null && !hostForm.IsDisposed)
                    {
                        try { hostForm.BeginInvoke(new Action(hostForm.Close)); } catch { }
                    }
                },
                delegate(string fileName, bool dirty)
                {
                    if (hostForm != null && !hostForm.IsDisposed)
                    {
                        hostForm.UpdateWindowTitle(fileName, dirty);
                    }
                },
                delegate(string title, string filter)
                {
                    return hostForm != null && !hostForm.IsDisposed
                        ? hostForm.ShowNativePathPickerDialog(title, filter)
                        : "";
                }))
            {
                if (!string.IsNullOrEmpty(initialScadOverrideSource) ||
                    !string.IsNullOrEmpty(initialColorScheme) ||
                    !string.IsNullOrEmpty(initialProjection))
                {
                    server.SetGuiCliOptions(initialScadOverrideSource, initialColorScheme, initialProjection);
                }
                hostForm = new StudioHostForm(server.Url, initialFile);
                hostForm.BindServer(server);
                if (!IsSecondaryInstanceInSameFolder)
                {
                    StartPrimaryHandoffPipeServer(server, delegate { return hostForm; });
                }
                try
                {
                    Application.Run(hostForm);
                    MarkStartupHealthy();
                }
                finally
                {
                    _handoffStop = true;
                    OpenScadEngine.KillAllActiveProcesses();
                    ReleasePortableInstanceMutex();
                }
            }
            return 0;
#endif
        }

#if AISCAD_CONSOLE
        private static int LaunchDetachedGuiExe(string[] rawArgs)
        {
            try
            {
                string guiExe = Path.Combine(PortablePaths.AppRoot, "AISCAD.exe");
                if (!File.Exists(guiExe))
                    guiExe = Path.ChangeExtension(PortablePaths.ExePath, ".exe");
                List<string> quoted = new List<string>();
                if (rawArgs != null)
                {
                    foreach (string a in rawArgs)
                    {
                        string s = a ?? "";
                        if (s.Length == 0 || s.IndexOfAny(new[] { ' ', '\t', '"' }) >= 0)
                            quoted.Add("\"" + s.Replace("\"", "\\\"") + "\"");
                        else
                            quoted.Add(s);
                    }
                }
                System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(guiExe)
                {
                    UseShellExecute = false,
                    WorkingDirectory = Environment.CurrentDirectory,
                    Arguments = string.Join(" ", quoted.ToArray())
                });
                return 0;
            }
            catch (Exception ex)
            {
                Console.Error.WriteLine(ex.Message);
                return 1;
            }
        }
#endif

        private static void QueueStartupFileAssociationRefresh()
        {
            ThreadPool.QueueUserWorkItem(delegate
            {
                try
                {
                    string assocMsg;
                    SystemIntegration.EnsureScadzAssociation(out assocMsg);
                }
                catch { }
            });
        }

        internal static string ResolveInitialCadFilePath(IList<string> candidateArgs)
        {
            if (candidateArgs == null || candidateArgs.Count == 0) return null;
            for (int i = 0; i < candidateArgs.Count; i++)
            {
                string raw = (candidateArgs[i] ?? "").Trim();
                if (raw.Length == 0 || raw.StartsWith("--", StringComparison.Ordinal))
                    continue;
                raw = raw.Trim('"').Trim();
                if (raw.StartsWith("file://", StringComparison.OrdinalIgnoreCase))
                {
                    try
                    {
                        Uri u = new Uri(raw);
                        if (u.IsFile) raw = u.LocalPath;
                    }
                    catch { }
                }
                try
                {
                    if (File.Exists(raw))
                        return Path.GetFullPath(raw);
                }
                catch { }
            }
            return null;
        }

        private static bool TryForwardFileToPrimaryInstance(string fullPath)
        {
            try
            {
                using (NamedPipeClientStream client = new NamedPipeClientStream(".", HandoffPipeName, PipeDirection.InOut))
                {
                    client.Connect(800);
                    byte[] payload = Encoding.UTF8.GetBytes(fullPath);
                    byte[] lenBytes = BitConverter.GetBytes(payload.Length);
                    client.Write(lenBytes, 0, 4);
                    client.Write(payload, 0, payload.Length);
                    client.Flush();
                    int ack = client.ReadByte();
                    return ack == 1;
                }
            }
            catch
            {
                return false;
            }
        }

        private static void StartPrimaryHandoffPipeServer(StudioServer server, Func<StudioHostForm> getForm)
        {
            _handoffStop = false;
            Action spawnListener = null;
            spawnListener = delegate
            {
                if (_handoffStop) return;
                NamedPipeServerStream pipe = null;
                try
                {
                    pipe = new NamedPipeServerStream(
                        HandoffPipeName,
                        PipeDirection.InOut,
                        4,
                        PipeTransmissionMode.Byte,
                        PipeOptions.Asynchronous);
                    pipe.BeginWaitForConnection(delegate(IAsyncResult ar)
                    {
                        try { pipe.EndWaitForConnection(ar); }
                        catch
                        {
                            try { pipe.Dispose(); } catch { }
                            return;
                        }
                        if (!_handoffStop)
                        {
                            try { spawnListener(); } catch { }
                        }
                        ThreadPool.QueueUserWorkItem(delegate
                        {
                            using (pipe)
                            {
                                try
                                {
                                    byte[] lenBuf = new byte[4];
                                    int r0 = pipe.Read(lenBuf, 0, 4);
                                    if (r0 != 4) return;
                                    int len = BitConverter.ToInt32(lenBuf, 0);
                                    if (len <= 0 || len > 4096) return;
                                    byte[] pathBuf = new byte[len];
                                    int off = 0;
                                    while (off < len)
                                    {
                                        int r = pipe.Read(pathBuf, off, len - off);
                                        if (r <= 0) return;
                                        off += r;
                                    }
                                    string targetPath = Encoding.UTF8.GetString(pathBuf, 0, len);
                                    if (!string.IsNullOrEmpty(targetPath) && File.Exists(targetPath))
                                    {
                                        string full = Path.GetFullPath(targetPath);
                                        server.AuthorizeFile(full, true);
                                        StudioHostForm form = getForm != null ? getForm() : null;
                                        if (form != null && !form.IsDisposed)
                                        {
                                            form.AcceptExternalFileHandoff(full);
                                            pipe.WriteByte(1);
                                            pipe.Flush();
                                        }
                                    }
                                }
                                catch { }
                            }
                        });
                    }, null);
                }
                catch
                {
                    if (pipe != null) { try { pipe.Dispose(); } catch { } }
                }
            };
            spawnListener();
        }

        private static void CheckAndRecordStartupSentinel()
        {
            try
            {
                int prevFails = 0;
                if (File.Exists(SentinelPath))
                {
                    int.TryParse((File.ReadAllText(SentinelPath, Encoding.UTF8) ?? "").Trim(), out prevFails);
                }
                if (prevFails >= 2 && !AppInfo.SafeModeActive)
                {
                    AppInfo.SafeModeActive = true;
                    AppInfo.SafeModeReason = "检测到连续两次启动异常中断，已自动启用安全模式";
                }
                Directory.CreateDirectory(PortablePaths.DataDir);
                File.WriteAllText(SentinelPath, (prevFails + 1).ToString(), Encoding.ASCII);
            }
            catch { }
        }

        public static void MarkStartupHealthy()
        {
            try
            {
                if (File.Exists(SentinelPath))
                    File.Delete(SentinelPath);
            }
            catch { }
        }

        private static void AcquirePortableInstanceMutex()
        {
            try
            {
                int hash = StringComparer.OrdinalIgnoreCase.GetHashCode(PortablePaths.AppRoot) & 0x7FFFFFFF;
                bool createdNew;
                _folderMutex = new Mutex(true, @"Local\AISCAD_Portable_" + hash.ToString("x8"), out createdNew);
                _ownsFolderMutex = createdNew;
            }
            catch
            {
                _folderMutex = null;
                _ownsFolderMutex = false;
            }
        }

        private static void ReleasePortableInstanceMutex()
        {
            try
            {
                if (_folderMutex != null)
                {
                    if (_ownsFolderMutex)
                    {
                        try { _folderMutex.ReleaseMutex(); } catch { }
                    }
                    _folderMutex.Close();
                    _folderMutex = null;
                }
            }
            catch { }
        }

        private static void WarnIfCriticallyLowDiskSpace()
        {
            try
            {
                long freeMB = AppInfo.ProbeOs().DiskFreeMB;
                if (freeMB >= 0 && freeMB < 256)
                {
                    MessageBox.Show(
                        string.Format("当前程序所在磁盘剩余空间仅 {0} MB（建议保留至少 1 GB 临时空间），大模型导出与自动保存可能受限，请及时清理磁盘。", freeMB),
                        AppInfo.DisplayName,
                        MessageBoxButtons.OK,
                        MessageBoxIcon.Warning);
                }
            }
            catch { }
        }

        private static void StartBackgroundTempCleanup()
        {
            ThreadPool.QueueUserWorkItem(delegate
            {
                try
                {
                    DateTime cutoff = DateTime.UtcNow.AddHours(-12);
                    string tempRoot = Path.GetTempPath();
                    string[] dirs = Directory.GetDirectories(tempRoot, "oscad-work-*");
                    foreach (string d in dirs)
                    {
                        try
                        {
                            if (Directory.GetLastWriteTimeUtc(d) < cutoff)
                                Directory.Delete(d, true);
                        }
                        catch { }
                    }
                    string[] patterns = new[] { "oscad-cli-*", "oscad-glb-*", "aiscad-glb-*", "aiscad-legacy-*" };
                    foreach (string pat in patterns)
                    {
                        foreach (string f in Directory.GetFiles(tempRoot, pat))
                        {
                            try
                            {
                                if (File.GetLastWriteTimeUtc(f) < cutoff)
                                    File.Delete(f);
                            }
                            catch { }
                        }
                    }
                    if (Directory.Exists(PortablePaths.BlobCacheDir))
                    {
                        foreach (string f in Directory.GetFiles(PortablePaths.BlobCacheDir, "mesh-*"))
                        {
                            try
                            {
                                if (File.GetLastWriteTimeUtc(f) < cutoff)
                                    File.Delete(f);
                            }
                            catch { }
                        }
                    }
                }
                catch { }
            });
        }

        private static void LogCrashOnly(Exception exception)
        {
            CrashLog.Append(Convert.ToString(exception));
        }

        private static void Report(Exception exception)
        {
            LogCrashOnly(exception);
            if (exception is ObjectDisposedException) return;
            MessageBox.Show(exception.Message, AppInfo.DisplayName, MessageBoxButtons.OK, MessageBoxIcon.Error);
        }
    }

    internal sealed class GuiLaunchCliOverrides
    {
        public string InitialFilePath = "";
        public bool ResetWindowSettings;
        public bool? Orthographic;
        public string ColorScheme = "";
        public readonly List<string> Defines = new List<string>();
        public string ParameterFile = "";
        public string ParameterSet = "";

        public string BuildOverriddenScadPrefix()
        {
            StringBuilder sb = new StringBuilder();
            if (!string.IsNullOrEmpty(ParameterFile) && !string.IsNullOrEmpty(ParameterSet) && File.Exists(ParameterFile))
            {
                try
                {
                    System.Web.Script.Serialization.JavaScriptSerializer js = new System.Web.Script.Serialization.JavaScriptSerializer();
                    Dictionary<string, object> root = js.DeserializeObject(File.ReadAllText(ParameterFile, Encoding.UTF8)) as Dictionary<string, object>;
                    object setsObj;
                    if (root != null && root.TryGetValue("parameterSets", out setsObj))
                    {
                        Dictionary<string, object> sets = setsObj as Dictionary<string, object>;
                        object chosenObj;
                        if (sets != null && sets.TryGetValue(ParameterSet, out chosenObj))
                        {
                            Dictionary<string, object> chosen = chosenObj as Dictionary<string, object>;
                            if (chosen != null)
                            {
                                foreach (KeyValuePair<string, object> kv in chosen)
                                {
                                    if (string.IsNullOrEmpty(kv.Key) || kv.Value == null) continue;
                                    string rawVal = Convert.ToString(kv.Value, System.Globalization.CultureInfo.InvariantCulture) ?? "";
                                    double num;
                                    bool b;
                                    if (double.TryParse(rawVal, System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out num) ||
                                        bool.TryParse(rawVal, out b) ||
                                        (rawVal.StartsWith("[") && rawVal.EndsWith("]")))
                                    {
                                        sb.AppendLine(kv.Key + " = " + rawVal.ToLowerInvariant() + ";");
                                    }
                                    else
                                    {
                                        sb.AppendLine(kv.Key + " = \"" + rawVal.Replace("\\", "\\\\").Replace("\"", "\\\"") + "\";");
                                    }
                                }
                            }
                        }
                    }
                }
                catch { }
            }
            foreach (string def in Defines)
            {
                string trimmed = (def ?? "").Trim();
                if (trimmed.Length == 0) continue;
                if (!trimmed.EndsWith(";", StringComparison.Ordinal)) trimmed += ";";
                sb.AppendLine(trimmed);
            }
            return sb.ToString();
        }
    }

    internal static class Cli
    {
        [DllImport("kernel32.dll")]
        private static extern bool AttachConsole(int processId);

        [DllImport("kernel32.dll")]
        private static extern bool SetConsoleOutputCP(uint wCodePageID);

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern IntPtr GetStdHandle(int nStdHandle);

        private static void EnsureConsoleAttached()
        {
            bool attachedToConsole = false;
            try
            {
                IntPtr stdOut = GetStdHandle(-11); // STD_OUTPUT_HANDLE
                if (stdOut == IntPtr.Zero || stdOut == new IntPtr(-1))
                {
                    attachedToConsole = AttachConsole(-1);
                }
            }
            catch { }

            if (attachedToConsole)
            {
                try { SetConsoleOutputCP(65001); } catch { }
            }
            try
            {
                UTF8Encoding utf8 = new UTF8Encoding(false);
                Stream outStream = Console.OpenStandardOutput();
                if (outStream != null && outStream != Stream.Null)
                    Console.SetOut(new StreamWriter(outStream, utf8) { AutoFlush = true });
                Stream errStream = Console.OpenStandardError();
                if (errStream != null && errStream != Stream.Null)
                    Console.SetError(new StreamWriter(errStream, utf8) { AutoFlush = true });
                if (attachedToConsole)
                {
                    try { Console.OutputEncoding = utf8; } catch { }
                }
            }
            catch { }
        }

        /// <summary>
        /// Inspects command-line tokens and either executes headless CLI mode (returning true + exitCode)
        /// or extracts GUI OpenSCAD options (`-D`, `-p`, `-P`, `--colorscheme`, `--projection`, `--reset-window-settings`, `[file.scad]`)
        /// and returns false so the desktop Studio GUI opens.
        /// </summary>
        public static bool TryDispatchHeadlessCli(
            IList<string> args,
            out int exitCode,
            out GuiLaunchCliOverrides guiOverrides)
        {
            exitCode = 0;
            guiOverrides = new GuiLaunchCliOverrides();
            if (args == null || args.Count == 0)
                return false;

            string first = (args[0] ?? "").Trim();

            // 1. AISCAD-exclusive maintenance commands
            switch (first.ToLowerInvariant())
            {
                case "--scad-to-scadz":
                case "--scadz-to-scad":
                case "--selftest":
                case "--selftest-webview":
                case "--ai-bench":
                case "--associate":
                case "--shortcut":
                    exitCode = Run(ToArray(args));
                    return true;
            }

            // Legacy AISCAD 3-arg `--render <input.scad|.scadz> <output.stl|.glb|.3mf|...>` (when no `-o` is used)
            if (args.Count == 3 &&
                string.Equals(first, "--render", StringComparison.OrdinalIgnoreCase) &&
                !args[1].StartsWith("-", StringComparison.Ordinal) &&
                !args[2].StartsWith("-", StringComparison.Ordinal))
            {
                exitCode = Run(ToArray(args));
                return true;
            }

            // 2. Scan all tokens according to OpenSCAD CLI grammar
            bool wantsHelp = false;
            bool wantsVersion = false;
            bool wantsOpenScadPassthrough = false;
            bool afterDoubleDash = false;
            List<string> positionalFiles = new List<string>();

            for (int i = 0; i < args.Count; i++)
            {
                string a = args[i] ?? "";
                if (afterDoubleDash)
                {
                    positionalFiles.Add(a);
                    continue;
                }
                if (a == "--")
                {
                    afterDoubleDash = true;
                    continue;
                }
                if (a == "-")
                {
                    wantsOpenScadPassthrough = true;
                    positionalFiles.Add("-");
                    continue;
                }

                if (a == "-h" || a == "-?" || a == "/?" || string.Equals(a, "--help", StringComparison.OrdinalIgnoreCase))
                {
                    wantsHelp = true;
                    continue;
                }
                if (a == "-v" || string.Equals(a, "--version", StringComparison.OrdinalIgnoreCase))
                {
                    wantsVersion = true;
                    continue;
                }
                if (string.Equals(a, "--info", StringComparison.OrdinalIgnoreCase) ||
                    string.Equals(a, "--help-export", StringComparison.OrdinalIgnoreCase))
                {
                    wantsOpenScadPassthrough = true;
                    continue;
                }

                // Headless export / dependency / animation / summary options
                if (a == "-o" || a == "--o" || a.StartsWith("-o", StringComparison.Ordinal) || a.StartsWith("--o=", StringComparison.Ordinal) ||
                    a == "-s" || a == "--s" || a.StartsWith("-s", StringComparison.Ordinal) || a.StartsWith("--s=", StringComparison.Ordinal) ||
                    a == "-x" || a == "--x" || a.StartsWith("-x", StringComparison.Ordinal) || a.StartsWith("--x=", StringComparison.Ordinal) ||
                    a == "-d" || a == "--d" || a.StartsWith("-d", StringComparison.Ordinal) || a.StartsWith("--d=", StringComparison.Ordinal) ||
                    a.StartsWith("--export-format", StringComparison.OrdinalIgnoreCase) ||
                    a.StartsWith("--summary", StringComparison.OrdinalIgnoreCase) ||
                    a.StartsWith("--animate", StringComparison.OrdinalIgnoreCase) ||
                    a.StartsWith("--render", StringComparison.OrdinalIgnoreCase) ||
                    a.StartsWith("--preview", StringComparison.OrdinalIgnoreCase) ||
                    a.StartsWith("--csglimit", StringComparison.OrdinalIgnoreCase) ||
                    a.StartsWith("--imgsize", StringComparison.OrdinalIgnoreCase) ||
                    a.StartsWith("--camera", StringComparison.OrdinalIgnoreCase) ||
                    string.Equals(a, "--autocenter", StringComparison.OrdinalIgnoreCase) ||
                    string.Equals(a, "--viewall", StringComparison.OrdinalIgnoreCase))
                {
                    wantsOpenScadPassthrough = true;
                    if (OpenScadEngine.IsOpenScadSingleValueFlag(a) && i + 1 < args.Count) i++;
                    continue;
                }

                // Options valid in BOTH GUI and Headless CLI modes (`-D`, `-p`, `-P`, `--colorscheme`, `--projection`, `--reset-window-settings`, etc.)
                if (string.Equals(a, "--reset-window-settings", StringComparison.OrdinalIgnoreCase))
                {
                    guiOverrides.ResetWindowSettings = true;
                    continue;
                }
                if (a == "-D" || a == "--D")
                {
                    if (i + 1 < args.Count) guiOverrides.Defines.Add(args[++i]);
                    continue;
                }
                if (a.StartsWith("--D=", StringComparison.Ordinal))
                {
                    guiOverrides.Defines.Add(a.Substring(4));
                    continue;
                }
                if (a.StartsWith("-D", StringComparison.Ordinal) && a.Length > 2 && a[1] != '-')
                {
                    guiOverrides.Defines.Add(a.Substring(2));
                    continue;
                }
                if (a == "-p" || a == "--p")
                {
                    if (i + 1 < args.Count) guiOverrides.ParameterFile = args[++i];
                    continue;
                }
                if (a.StartsWith("--p=", StringComparison.Ordinal))
                {
                    guiOverrides.ParameterFile = a.Substring(4);
                    continue;
                }
                if (a.StartsWith("-p", StringComparison.Ordinal) && a.Length > 2 && a[1] != '-')
                {
                    guiOverrides.ParameterFile = a.Substring(2);
                    continue;
                }
                if (a == "-P" || a == "--P")
                {
                    if (i + 1 < args.Count) guiOverrides.ParameterSet = args[++i];
                    continue;
                }
                if (a.StartsWith("--P=", StringComparison.Ordinal))
                {
                    guiOverrides.ParameterSet = a.Substring(4);
                    continue;
                }
                if (a.StartsWith("-P", StringComparison.Ordinal) && a.Length > 2 && a[1] != '-')
                {
                    guiOverrides.ParameterSet = a.Substring(2);
                    continue;
                }
                if (a.StartsWith("--colorscheme", StringComparison.OrdinalIgnoreCase))
                {
                    guiOverrides.ColorScheme = a.IndexOf('=') >= 0
                        ? a.Substring(a.IndexOf('=') + 1)
                        : (i + 1 < args.Count ? args[++i] : "");
                    continue;
                }
                if (a.StartsWith("--projection", StringComparison.OrdinalIgnoreCase))
                {
                    string pv = a.IndexOf('=') >= 0
                        ? a.Substring(a.IndexOf('=') + 1)
                        : (i + 1 < args.Count ? args[++i] : "");
                    if (!string.IsNullOrEmpty(pv))
                        guiOverrides.Orthographic = pv.StartsWith("o", StringComparison.OrdinalIgnoreCase);
                    continue;
                }
                if (a == "-q" || string.Equals(a, "--quiet", StringComparison.OrdinalIgnoreCase) ||
                    string.Equals(a, "--hardwarnings", StringComparison.OrdinalIgnoreCase))
                {
                    continue;
                }
                if (OpenScadEngine.IsOpenScadSingleValueFlag(a))
                {
                    if (i + 1 < args.Count) i++;
                    continue;
                }
                if (a.StartsWith("--enable=", StringComparison.OrdinalIgnoreCase) ||
                    a.StartsWith("--backend=", StringComparison.OrdinalIgnoreCase) ||
                    a.StartsWith("--view=", StringComparison.OrdinalIgnoreCase) ||
                    a.StartsWith("--trace-", StringComparison.OrdinalIgnoreCase) ||
                    a.StartsWith("--check-parameter", StringComparison.OrdinalIgnoreCase) ||
                    a.StartsWith("--debug=", StringComparison.OrdinalIgnoreCase) ||
                    a.StartsWith("-O", StringComparison.Ordinal) ||
                    a.StartsWith("--O=", StringComparison.Ordinal) ||
                    a.StartsWith("-m", StringComparison.Ordinal) ||
                    a.StartsWith("--m=", StringComparison.Ordinal))
                {
                    continue;
                }

                // Unknown `-...` flag: forward to OpenSCAD CLI so standard usage/error exit code is emitted
                if (a.StartsWith("-", StringComparison.Ordinal))
                {
                    wantsOpenScadPassthrough = true;
                    continue;
                }

                positionalFiles.Add(a);
            }

            if (wantsHelp)
            {
                EnsureConsoleAttached();
                exitCode = Help();
                return true;
            }
            if (wantsVersion)
            {
                EnsureConsoleAttached();
                exitCode = ShowVersion();
                return true;
            }
            if (wantsOpenScadPassthrough)
            {
                exitCode = RunOpenScadPassthrough(ToArray(args));
                return true;
            }

            string resolvedGuiFile = Program.ResolveInitialCadFilePath(positionalFiles);
            if (!string.IsNullOrEmpty(resolvedGuiFile))
            {
                guiOverrides.InitialFilePath = resolvedGuiFile;
            }
            else if (positionalFiles.Count > 0)
            {
                // Positional file argument was specified on CLI, e.g. `AISCAD nonexistent.scad` — if accompanied by CLI flags or missing, keep GUI path resolution behavior
            }
            return false;
        }

        private static string[] ToArray(IList<string> list)
        {
            string[] arr = new string[list.Count];
            for (int i = 0; i < list.Count; i++) arr[i] = list[i];
            return arr;
        }

        public static int RunOpenScadPassthrough(string[] rawArgs)
        {
            EnsureConsoleAttached();
            try
            {
                return OpenScadEngine.RunCliPassthrough(rawArgs);
            }
            catch (Exception ex)
            {
                Console.Error.WriteLine(ex.Message);
                return 1;
            }
        }

        public static int Run(string[] args)
        {
            EnsureConsoleAttached();
            try
            {
                string cmd = args[0].ToLowerInvariant();
                switch (cmd)
                {
                    case "-h":
                    case "--help": return Help();
                    case "-v":
                    case "--version": return ShowVersion();
                    case "--render": return Render(args);
                    case "--scad-to-scadz": return ScadToScadzCli(args);
                    case "--scadz-to-scad": return ScadzToScadCli(args);
                    case "--selftest": return SelfTest(args);
                    case "--selftest-webview": return SelfTestWebView();
                    case "--ai-bench": return AiBench(args);
                    case "--associate": return Associate();
                    case "--shortcut": return Shortcut();
                    default: return RunOpenScadPassthrough(args);
                }
            }
            catch (Exception exception)
            {
                Console.Error.WriteLine(exception.Message);
                return 1;
            }
        }

        private static int ShowVersion()
        {
            Console.WriteLine(AppInfo.BuildCliVersionText());
            return 0;
        }

        private static int Help()
        {
            Console.WriteLine("Usage: AISCAD [options] [file.scad | file.scadz | file.csg]");
            Console.WriteLine(AppInfo.DisplayName + " " + AppInfo.Version + " (OpenSCAD CLI 100% 兼容) — " + AppInfo.Publisher + " · " + AppInfo.WebsiteLabel);
            Console.WriteLine("标准版支持 Win10 1809+ / Win11 x64；Win7 SP1 兼容模式自动启用内置 WASM 引擎");
            Console.WriteLine();
            Console.WriteLine("AISCAD 工作台与扩展命令:");
            Console.WriteLine("  AISCAD                                    启动 " + AppInfo.DisplayName + " 三维拆装与物理仿真工作台");
            Console.WriteLine("  AISCAD 项目.scadz                         直接打开单文件多零件项目");
            Console.WriteLine("  AISCAD 模型.scad                          打开 .scad 自动分割导入（若分割失败自动回退整体导入）");
            Console.WriteLine("  AISCAD --safe-mode                        安全模式启动（关闭 AI/仿真与 GPU 加速）");
            Console.WriteLine("  AISCAD --native [项目.scadz|模型.scad]    极速轻量 WinForms 兼容模式");
            Console.WriteLine("  AISCAD --scad-to-scadz 输入.scad [输出.scadz]   将 .scad 转为多对象 .scadz 项目");
            Console.WriteLine("  AISCAD --scadz-to-scad 输入.scadz [输出.scad]   将 .scadz 项目导出为独立单文件 .scad");
            Console.WriteLine("  AISCAD --associate                        注册 .scadz / .scad / .csg 文件关联");
            Console.WriteLine("  AISCAD --shortcut                         创建桌面快捷方式");
            Console.WriteLine("  AISCAD --render 输入.scad 输出.(stl|glb|3mf|off|svg|dxf|png)");
            Console.WriteLine("  AISCAD --selftest [输出.png]              运行几何引擎与格式自检");
            Console.WriteLine("  AISCAD --ai-bench [输出.json]             运行离线 AI 推理与编译实测基准");
            Console.WriteLine();
            Console.WriteLine("OpenSCAD 原生全兼容命令行选项 (可直接省去 cli 子命令，100% 兼容 openscad 调用):");
            Console.WriteLine("  -o [ --o ] arg                    导出目标文件 (stl, off, wrl, amf, 3mf, glb, scadz, csg, dxf, svg, pdf, png, echo, ast, term, nef3, nefdbg, param, pov；支持多次 -o 及 '-' 标准输出)");
            Console.WriteLine("  --export-format arg               指定 -o 导出格式 (如 asciistl, binstl, 3mf, glb, off, wrl, csg, dxf, svg, pdf, png, echo, ast, term, param, pov)");
            Console.WriteLine("  -O [ --O ] arg                    传递导出格式配置 section/key=value (可用 --help-export 查看)");
            Console.WriteLine("  -D [ --D ] arg                    var=val 预定义覆盖 OpenSCAD 变量（可重复）");
            Console.WriteLine("  -p [ --p ] arg                    加载 Customizer 参数 JSON 文件");
            Console.WriteLine("  -P [ --P ] arg                    选择 Customizer 参数预设集名称");
            Console.WriteLine("  --backend arg                     三维布尔后端: 'Manifold' [默认] 或 'CGAL'");
            Console.WriteLine("  --enable arg                      启用实验特性 (all | roof | lazy-union | textmetrics | import-function | object-function | predictible-output | vector-swizzle | ...)");
            Console.WriteLine("  -h [ --help ]                     显示本帮助信息");
            Console.WriteLine("  --help-export                     列出所有 -O 导出参数项");
            Console.WriteLine("  -v [ --version ]                  显示 OpenSCAD / AISCAD 版本与环境信息");
            Console.WriteLine("  --info                            显示几何内核编译与库环境详情");
            Console.WriteLine("  --camera arg                      PNG 导出相机参数 (=tx,ty,tz,rx,ry,rz,dist 或 =ex,ey,ez,cx,cy,cz)");
            Console.WriteLine("  --autocenter                      自动将相机对准模型中心");
            Console.WriteLine("  --viewall                         自动缩放相机完整容纳模型");
            Console.WriteLine("  --imgsize arg                     =width,height 导出 PNG 尺寸");
            Console.WriteLine("  --render [arg]                    导出 PNG 时执行完整布尔几何求值");
            Console.WriteLine("  --preview [=throwntogether]       导出 PNG 时使用预览/ThrownTogether 模式");
            Console.WriteLine("  --animate arg                     导出 N 帧动画序列 ($t)");
            Console.WriteLine("  --animate_sharding arg            <shard>/<num_shards> 分片并行导出动画帧");
            Console.WriteLine("  --view arg                        视图附加项: axes | crosshairs | edges | scales");
            Console.WriteLine("  --projection arg                  (o)rtho 正交 或 (p)erspective 透视投影");
            Console.WriteLine("  --csglimit arg                    =n 限制预览 CSG 元素上限");
            Console.WriteLine("  --summary arg                     输出渲染统计: all | cache | time | camera | geometry | bounding-box | area");
            Console.WriteLine("  --summary-file arg                将渲染统计以 JSON 写出到文件（'-' 为标准输出）");
            Console.WriteLine("  --colorscheme arg                 配色方案 (Cornfield | Metallic | Sunset | Starnight | BeforeDawn | Nature | DeepOcean | Solarized | Monotone | ...)");
            Console.WriteLine("  -d [ --d ] arg                    生成 Makefile 依赖文件");
            Console.WriteLine("  -m [ --m ] arg                    缺失文件时调用的 make 命令");
            Console.WriteLine("  -q [ --quiet ]                    静默模式（仅输出错误）");
            Console.WriteLine("  --hardwarnings                    遇到首个警告即中止并返回非零退出码");
            Console.WriteLine("  --trace-depth arg                 =n 最大调用追踪深度");
            Console.WriteLine("  --trace-usermodule-parameters arg =true/false 追踪输出用户模块参数");
            Console.WriteLine("  --check-parameters arg            =true/false 启用模块/函数参数检查");
            Console.WriteLine("  --check-parameter-ranges arg      =true/false 启用内置模块参数范围检查");
            Console.WriteLine("  --reset-window-settings           重置 GUI 窗口尺寸与位置设置");
            Console.WriteLine("  --debug arg                       调试模块输出 ('all' 或逗号分隔源文件名)");
            return 0;
        }

        private static int ScadToScadzCli(string[] args)
        {
            if (args.Length < 2)
            {
                Console.Error.WriteLine("用法: AISCAD.exe --scad-to-scadz 输入.scad [输出.scadz]");
                return 2;
            }
            string inPath = Path.GetFullPath(args[1]);
            string outPath = args.Length >= 3 && !string.IsNullOrEmpty(args[2])
                ? Path.GetFullPath(args[2])
                : Path.ChangeExtension(inPath, ".scadz");
            ScadzArchive.ConvertScadFileToScadzFile(inPath, outPath);
            Console.WriteLine("OK scad->scadz: " + outPath);
            return 0;
        }

        private static int ScadzToScadCli(string[] args)
        {
            if (args.Length < 2)
            {
                Console.Error.WriteLine("用法: AISCAD.exe --scadz-to-scad 输入.scadz [输出.scad]");
                return 2;
            }
            string inPath = Path.GetFullPath(args[1]);
            string outPath = args.Length >= 3 && !string.IsNullOrEmpty(args[2])
                ? Path.GetFullPath(args[2])
                : Path.ChangeExtension(inPath, ".scad");
            ScadzArchive.ConvertScadzFileToScadFile(inPath, outPath);
            Console.WriteLine("OK scadz->scad: " + outPath);
            return 0;
        }

        private static int AiBench(string[] args)
        {
            string outPath = args.Length >= 2 && !string.IsNullOrEmpty(args[1])
                ? Path.GetFullPath(args[1])
                : Path.Combine(PortablePaths.DataDir, "ai_bench_result.json");
            string prompt = args.Length >= 3 && !string.IsNullOrEmpty(args[2])
                ? args[2]
                : "设计一个带4个M3安装孔和探头圆孔的超声波传感器L型固定支架，单位毫米。";
            Directory.CreateDirectory(Path.GetDirectoryName(outPath));
            using (NanbeigeAiManager mgr = new NanbeigeAiManager())
            {
                Dictionary<string, object> report;
                try { report = mgr.RunAutomatedBenchmark(prompt, 1536); }
                catch (Exception ex)
                {
                    report = new Dictionary<string, object>
                    {
                        { "ok", false }, { "compileVerified", false }, { "error", ex.Message }
                    };
                }
                System.Web.Script.Serialization.JavaScriptSerializer js = new System.Web.Script.Serialization.JavaScriptSerializer();
                string json = js.Serialize(report);
                SafeFile.WriteAllText(outPath, json, new UTF8Encoding(false));
                Console.WriteLine(json);
                object okObj;
                bool ok = report.TryGetValue("ok", out okObj) && okObj != null && Convert.ToBoolean(okObj);
                return ok ? 0 : 1;
            }
        }

        private static int Associate()
        {
            string msg;
            bool ok = SystemIntegration.EnsureScadzAssociation(out msg, true);
            Console.WriteLine(msg);
            return ok ? 0 : 1;
        }

        private static int Shortcut()
        {
            string msg;
            bool ok = SystemIntegration.CreateDesktopShortcut(out msg);
            Console.WriteLine(msg);
            return ok ? 0 : 1;
        }

        private static int Render(string[] args)
        {
            if (args.Length < 3)
            {
                Console.Error.WriteLine("用法: AISCAD.exe --render 输入.scad 输出.(stl|glb|3mf)");
                return 2;
            }

            string input = Path.GetFullPath(args[1]);
            string output = Path.GetFullPath(args[2]);
            string actualScad = input;
            string tempScad = null;
            try
            {
                if (input.EndsWith(".scadz", StringComparison.OrdinalIgnoreCase))
                {
                    string src = SystemIntegration.ReadScadzMainSource(File.ReadAllBytes(input));
                    tempScad = Path.Combine(Path.GetTempPath(), "oscad-cli-" + Guid.NewGuid().ToString("N") + ".scad");
                    File.WriteAllText(tempScad, src, new UTF8Encoding(false));
                    actualScad = tempScad;
                }
                ExportResult result = new OpenScadEngine().ExportSync(actualScad, output, 180000);
                if (!string.IsNullOrEmpty(result.Log))
                    Console.WriteLine(result.Log);
                return result.Ok ? 0 : 1;
            }
            finally
            {
                if (tempScad != null) try { File.Delete(tempScad); } catch { }
            }
        }

        private static int SelfTest(string[] args)
        {
            string pngPath = args.Length >= 2
                ? Path.GetFullPath(args[1])
                : Path.Combine(PortablePaths.DataDir, "selftest.png");
            string prefix = Path.Combine(Path.GetTempPath(), "aiscad-selftest-" + Guid.NewGuid().ToString("N"));
            string scadzPath = prefix + ".scadz";
            string scadPath = prefix + ".scad";
            string stlPath = prefix + ".stl";
            string glbPath = prefix + ".glb";

            try
            {
                string sampleCode =
                    "$fn = 48;\n" +
                    "difference() {\n" +
                    "    cube([30, 20, 12], center = true);\n" +
                    "    cylinder(h = 30, r = 4, center = true);\n" +
                    "}\n";

                byte[] scadzBytes = SystemIntegration.BuildSimpleScadz("selftest", sampleCode);
                SafeFile.WriteAllBytes(scadzPath, scadzBytes);
                string unpacked = SystemIntegration.ReadScadzMainSource(File.ReadAllBytes(scadzPath));
                if (unpacked.IndexOf("difference()", StringComparison.Ordinal) < 0)
                {
                    Console.Error.WriteLine(".scadz 打包解包自检失败");
                    return 1;
                }

                SafeFile.WriteAllText(scadPath, unpacked, new UTF8Encoding(false));
                ExportResult exported = new OpenScadEngine().ExportSync(scadPath, stlPath, 120000);
                if (!exported.Ok)
                {
                    Console.Error.WriteLine(exported.Log);
                    return 1;
                }

                StlMesh mesh = StlMesh.Load(stlPath);
                if (mesh.TriangleCount < 10)
                {
                    Console.Error.WriteLine("三角面过少: " + mesh.TriangleCount);
                    return 1;
                }

                SystemIntegration.ExportStlMeshToGlb(mesh, glbPath);
                if (!File.Exists(glbPath) || new FileInfo(glbPath).Length < 100)
                {
                    Console.Error.WriteLine("GLB 导出自检失败");
                    return 1;
                }

                using (Bitmap bitmap = MeshRasterizer.Render(mesh, new CameraState(0.75f, 0.55f, 1f, 0f, 0f, false), 640, 480))
                {
                    Directory.CreateDirectory(Path.GetDirectoryName(pngPath));
                    bitmap.Save(pngPath, ImageFormat.Png);
                    int colored = CountGoldPixels(bitmap);
                    Console.WriteLine(string.Format(
                        "OK product={0} version={1} runtime=.NET4.0 triangles={2} peakMB={3} size={4} glbBytes={5} scadzBytes={6} pixels={7} png={8}",
                        AppInfo.ProductNameEn, AppInfo.Version, mesh.TriangleCount, exported.PeakMemoryMB, mesh.SizeText, new FileInfo(glbPath).Length, scadzBytes.Length, colored, pngPath));
                    return colored > 500 ? 0 : 1;
                }
            }
            finally
            {
                foreach (string file in new[] { scadzPath, scadPath, stlPath, glbPath })
                    try { File.Delete(file); } catch { }
            }
        }

        private static int SelfTestWebView()
        {
            if (!PortablePaths.StudioReady)
            {
                Console.Error.WriteLine("缺少 studio/dist 前端构建产物");
                return 1;
            }

            string outcome = null;
            string failReason = null;
            string tempUdf = Path.Combine(Path.GetTempPath(), "aiscad-wv2-selftest-" + Guid.NewGuid().ToString("N"));
            try
            {
                using (StudioServer server = new StudioServer(PortablePaths.StudioDistDir, "", null, null))
                using (Form hostWindow = new Form
                {
                    Width = 1280,
                    Height = 800,
                    ShowInTaskbar = false,
                    StartPosition = FormStartPosition.Manual,
                    Location = new Point(-32000, -32000),
                    Opacity = 0
                })
                {
                    Panel panel = new Panel { Dock = DockStyle.Fill };
                    hostWindow.Controls.Add(panel);

                    WebView2NativeHost wv = null;
                    bool probeStarted = false;
                    System.Windows.Forms.Timer pollTimer = new System.Windows.Forms.Timer { Interval = 250 };
                    DateTime deadline = DateTime.UtcNow.AddSeconds(35);

                    wv = new WebView2NativeHost(
                        panel,
                        server,
                        delegate
                        {
                            if (probeStarted) return;
                            probeStarted = true;
                            string probeJs =
                                "(async()=>{" +
                                "  try {" +
                                "    for(let i=0;i<60 && !document.querySelector('[data-testid=\"cad-sim-toggle-btn\"]');i++)" +
                                "      await new Promise(r=>setTimeout(r,150));" +
                                "    const mounted = !!document.querySelector('[data-testid=\"cad-sim-toggle-btn\"]');" +
                                "    const st = await (await fetch('/api/status')).json();" +
                                "    const rd = await (await fetch('/api/openscad/render',{method:'POST',headers:{'Content-Type':'application/json','X-AISCAD-Client':'1'},body:JSON.stringify({code:'cube([10,20,30],center=true);',binaryBlob:true,jobId:'wv2-st'})})).json();" +
                                "    const buf = rd.blobUrl ? await (await fetch(rd.blobUrl)).arrayBuffer() : new ArrayBuffer(0);" +
                                "    window.__AISCAD_ST__ = JSON.stringify({ok:mounted && st.available && st.transport==='inproc-webview2' && rd.ok && buf.byteLength===684, origin:location.origin, transport:st.transport, mounted, blobBytes:buf.byteLength, triangles:rd.triangles});" +
                                "  } catch(e) { window.__AISCAD_ST__ = JSON.stringify({ok:false, error:String(e)}); }" +
                                "})();";
                            wv.ExecuteScript(probeJs, null);
                            pollTimer.Start();
                        },
                        delegate(string err)
                        {
                            failReason = err;
                            try { hostWindow.Close(); } catch { }
                        });

                    pollTimer.Tick += delegate
                    {
                        if (DateTime.UtcNow > deadline)
                        {
                            pollTimer.Stop();
                            failReason = "WebView2 进程内自检超时";
                            try { hostWindow.Close(); } catch { }
                            return;
                        }
                        wv.ExecuteScript("window.__AISCAD_ST__ || ''", delegate(string jsonStr)
                        {
                            if (string.IsNullOrEmpty(jsonStr) || jsonStr == "\"\"" || jsonStr == "null") return;
                            pollTimer.Stop();
                            outcome = jsonStr;
                            try { hostWindow.Close(); } catch { }
                        });
                    };

                    hostWindow.Shown += delegate { wv.Initialize(server.Url, tempUdf); };
                    hostWindow.FormClosing += delegate
                    {
                        pollTimer.Stop();
                        wv.Dispose();
                    };
                    Application.Run(hostWindow);
                }
            }
            finally
            {
                try { if (Directory.Exists(tempUdf)) Directory.Delete(tempUdf, true); } catch { }
            }

            if (!string.IsNullOrEmpty(failReason))
            {
                Console.Error.WriteLine("FAIL " + failReason);
                return 1;
            }
            if (string.IsNullOrEmpty(outcome))
            {
                Console.Error.WriteLine("FAIL 未收到 WebView2 自检结果");
                return 1;
            }

            // ExecuteScript returns a JSON-encoded string literal of window.__AISCAD_ST__
            System.Web.Script.Serialization.JavaScriptSerializer js = new System.Web.Script.Serialization.JavaScriptSerializer();
            string inner = outcome.StartsWith("\"", StringComparison.Ordinal)
                ? (js.DeserializeObject(outcome) as string ?? outcome)
                : outcome;
            Dictionary<string, object> data = js.DeserializeObject(inner) as Dictionary<string, object>;
            bool ok = data != null && data.ContainsKey("ok") && Convert.ToBoolean(data["ok"]);
            if (!ok)
            {
                Console.Error.WriteLine("FAIL " + inner);
                return 1;
            }
            Console.WriteLine(string.Format(
                "OK transport={0} origin={1} mounted={2} triangles={3} blobBytes={4}",
                data["transport"], data["origin"], data["mounted"], data["triangles"], data["blobBytes"]));
            return 0;
        }

        private static int CountGoldPixels(Bitmap bitmap)
        {
            int count = 0;
            for (int y = 0; y < bitmap.Height; y += 2)
            {
                for (int x = 0; x < bitmap.Width; x += 2)
                {
                    Color c = bitmap.GetPixel(x, y);
                    if (c.R > 120 && c.G > 100 && c.R - c.B > 50)
                        count++;
                }
            }
            return count;
        }
    }
}
