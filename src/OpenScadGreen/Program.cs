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

            // Parse global GUI/CLI flags (`--safe-mode`, `--devtools`, `--disable-gpu`, `-v`)
            List<string> remainingArgs = new List<string>();
            if (args != null)
            {
                foreach (string a in args)
                {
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
                    else if (string.Equals(a, "-v", StringComparison.OrdinalIgnoreCase))
                    {
                        remainingArgs.Add("--version");
                    }
                    else
                    {
                        remainingArgs.Add(a);
                    }
                }
            }

            if (remainingArgs.Count > 0 && remainingArgs[0].StartsWith("--", StringComparison.Ordinal))
            {
                if (remainingArgs[0].Equals("--native", StringComparison.OrdinalIgnoreCase))
                {
                    QueueStartupFileAssociationRefresh();
                    List<string> nativeRest = remainingArgs.Count > 1
                        ? remainingArgs.GetRange(1, remainingArgs.Count - 1)
                        : new List<string>();
                    string nativeFile = ResolveInitialCadFilePath(nativeRest);
                    StartBackgroundTempCleanup();
                    Application.Run(new MainForm(nativeFile));
                    return 0;
                }
                return Cli.Run(remainingArgs.ToArray());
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

            string initialFile = ResolveInitialCadFilePath(remainingArgs) ?? "";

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
        }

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

    internal static class Cli
    {
        [DllImport("kernel32.dll")]
        private static extern bool AttachConsole(int processId);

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
                try { Console.OutputEncoding = new UTF8Encoding(false); } catch { }
            }
            else
            {
                try
                {
                    UTF8Encoding utf8 = new UTF8Encoding(false);
                    Stream outStream = Console.OpenStandardOutput();
                    if (outStream != null && outStream != Stream.Null)
                        Console.SetOut(new StreamWriter(outStream, utf8) { AutoFlush = true });
                    Stream errStream = Console.OpenStandardError();
                    if (errStream != null && errStream != Stream.Null)
                        Console.SetError(new StreamWriter(errStream, utf8) { AutoFlush = true });
                }
                catch { }
            }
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
                    case "--help": return Help();
                    case "--version": return ShowVersion();
                    case "--render": return Render(args);
                    case "--scad-to-scadz": return ScadToScadzCli(args);
                    case "--scadz-to-scad": return ScadzToScadCli(args);
                    case "--selftest": return SelfTest(args);
                    case "--selftest-webview": return SelfTestWebView();
                    case "--ai-bench": return AiBench(args);
                    case "--associate": return Associate();
                    case "--shortcut": return Shortcut();
                    default: return Help();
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
            Console.WriteLine(AppInfo.DisplayName + " " + AppInfo.Version + " — " + AppInfo.Publisher + " · " + AppInfo.WebsiteLabel);
            Console.WriteLine("标准版支持 Win10 1809+ / Win11 x64；Win7 SP1 兼容模式自动启用内置 WASM 引擎");
            Console.WriteLine("  AISCAD.exe                                启动 " + AppInfo.DisplayName + " 工作台");
            Console.WriteLine("  AISCAD.exe 项目.scadz                     直接打开单文件装配项目");
            Console.WriteLine("  AISCAD.exe 模型.scad                      打开 .scad 并自动转化为可拆装多对象");
            Console.WriteLine("  AISCAD.exe --safe-mode                    安全模式启动（关闭 AI/仿真与 GPU 加速）");
            Console.WriteLine("  AISCAD.exe --native [项目.scadz]          极速轻量 WinForms 兼容模式");
            Console.WriteLine("  AISCAD.exe --version                      查看版本、出品方、环境与硬件诊断信息");
            Console.WriteLine("  AISCAD.exe cli -o 输出.stl [-D k=v] 输入.scad  兼容 OpenSCAD 原生命令行参数透传");
            Console.WriteLine("  AISCAD.exe --scad-to-scadz 输入.scad [输出.scadz]   将 .scad 转为多对象 .scadz 项目");
            Console.WriteLine("  AISCAD.exe --scadz-to-scad 输入.scadz [输出.scad]   将 .scadz 项目导出为独立单文件 .scad");
            Console.WriteLine("  AISCAD.exe --associate                    注册 .scadz / .scad 文件关联");
            Console.WriteLine("  AISCAD.exe --shortcut                     创建桌面快捷方式");
            Console.WriteLine("  AISCAD.exe --render 输入.scad 输出.(stl|glb|3mf|off|svg|dxf)");
            Console.WriteLine("  AISCAD.exe --selftest [输出.png]          运行引擎与格式自检");
            Console.WriteLine("  AISCAD.exe --ai-bench [输出.json]         运行离线 AI 推理与编译实测基准");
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
            bool ok = SystemIntegration.EnsureScadzAssociation(out msg);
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
