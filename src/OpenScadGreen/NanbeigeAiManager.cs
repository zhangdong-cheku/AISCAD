using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Net;
using System.Net.Sockets;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using Microsoft.Win32;

namespace OpenScadGreen
{
    internal sealed class AiMirrorSource
    {
        public string Id;
        public string Name;
        public string Url;
        public string Region;
    }

    internal sealed class AiHardwareProfile
    {
        public string CpuName = "";
        public int PhysicalCores = 2;
        public int LogicalCores = 2;
        public bool HasAvx2;
        public long TotalRamMB;
        public long AvailRamMB;
        public string GpuName = "";
        public long GpuVramMB;
        public bool HasVulkanRuntime;
        public bool HasVulkanBackendDll;
        public bool HasCudaBackendDll;

        // Recommended optimal inference parameters
        public string AccelMode = "cpu"; // gpu-full | gpu-hybrid | cpu
        public string AccelLabel = "CPU 多核推理";
        public int RecommendedGpuLayers;
        public int RecommendedCtxSize = 8192;
        public int RecommendedThreads = 4;
        public int RecommendedBatchSize = 512;
        public int RecommendedUbatchSize = 256;
        public bool RecommendedFlashAttn = true;
        public string RecommendedKvCacheType = "q8_0";
        public bool RecommendedThinking;
        public int RecommendedReasoningBudget = 640;
        public string RecommendationSummary = "";
    }

    internal sealed class AiPersistentSettings
    {
        public string CustomModelPath = "";
        public string PreferredSourceId = "auto";
        public string CustomSourceUrl = "";
        public string TuningMode = "auto"; // auto | custom
        public string SpeculativeMode = "auto"; // auto | dflash2 | ngram | none
        public int CustomGpuLayers = -1;
        public int CustomCtxSize = 0;
        public int CustomThreads = 0;
    }

    internal sealed class NanbeigeAiManager : IDisposable
    {
        public const string CanonicalModelFileName = "Nanbeige4.3-3B-Q4_K_M.gguf";
        public const long ExpectedModelBytes = 2793675360L;
        private const long MinValidGgufBytes = 2300000000L;
        private const string LlamaReleaseTag = "b13171";

        public static readonly AiMirrorSource[] WeightSources = new[]
        {
            new AiMirrorSource
            {
                Id = "modelscope",
                Name = "魔搭社区 ModelScope（国内高速直连）",
                Region = "CN",
                Url = "https://modelscope.cn/models/Nanbeige/Nanbeige4.3-3B-GGUF/resolve/master/Nanbeige4.3-3B-Q4_K_M.gguf"
            },
            new AiMirrorSource
            {
                Id = "hf-mirror",
                Name = "HF-Mirror（国内镜像源）",
                Region = "CN",
                Url = "https://hf-mirror.com/Nanbeige/Nanbeige4.3-3B-GGUF/resolve/main/Nanbeige4.3-3B-Q4_K_M.gguf"
            },
            new AiMirrorSource
            {
                Id = "huggingface",
                Name = "Hugging Face（国际官方源）",
                Region = "GLOBAL",
                Url = "https://huggingface.co/Nanbeige/Nanbeige4.3-3B-GGUF/resolve/main/Nanbeige4.3-3B-Q4_K_M.gguf"
            }
        };

        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Auto)]
        private class MEMORYSTATUSEX
        {
            public uint dwLength = (uint)Marshal.SizeOf(typeof(MEMORYSTATUSEX));
            public uint dwMemoryLoad;
            public ulong ullTotalPhys;
            public ulong ullAvailPhys;
            public ulong ullTotalPageFile;
            public ulong ullAvailPageFile;
            public ulong ullTotalVirtual;
            public ulong ullAvailVirtual;
            public ulong ullAvailExtendedVirtual;
        }

        [DllImport("kernel32.dll", CharSet = CharSet.Auto, SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool GlobalMemoryStatusEx([In, Out] MEMORYSTATUSEX lpBuffer);

        [DllImport("kernel32.dll")]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool IsProcessorFeaturePresent(uint processorFeature);

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern bool GetLogicalProcessorInformation(IntPtr buffer, ref uint returnLength);

        private readonly object _stateLock = new object();
        private readonly object _procLock = new object();
        private AiHardwareProfile _hardware;
        private AiPersistentSettings _settings;

        // Download state
        private volatile string _dlState = "idle"; // idle | downloading | paused | completed | error
        private volatile string _dlStage = "";     // runtime | model
        private long _dlBytes;
        private long _dlTotalBytes = ExpectedModelBytes;
        private double _dlSpeedBps;
        private volatile string _dlActiveSourceId = "";
        private volatile string _dlActiveSourceName = "";
        private volatile string _dlError = "";
        private volatile bool _dlCancelRequested;
        private volatile bool _dlPauseRequested;
        private volatile bool _userManuallyPaused;
        private Thread _dlThread;
        private HttpWebRequest _activeHttpReq;

        // llama-server process state
        private Process _serverProcess;
        private int _serverPort;
        private volatile string _serverApiKey = "";
        private volatile string _serverState = "stopped"; // stopped | starting | running | error
        private volatile string _serverError = "";
        private volatile string _activeRunSummary = "";
        private readonly StringBuilder _serverLog = new StringBuilder();
        private readonly AiTurboAccelerator _turbo = new AiTurboAccelerator();
        private AiTurboPlan _activePlan;
        private DateTime _lastActivityUtc = DateTime.UtcNow;
        private int _activeInferences;
        private int _warmupInFlight;
        private volatile string _warmedPrefixKey = "";
        private System.Threading.Timer _idleUnloadTimer;

        public NanbeigeAiManager()
        {
            EnableTls12();
            _settings = LoadSettings();
            _hardware = ProbeHardware();
            RefreshCachedPartialProgress();
            MemoryGovernor.RegisterAtomicAiEvictor(TryStopServerIfIdle);
            _idleUnloadTimer = new System.Threading.Timer(OnIdleTimerTick, null, 60000, 60000);
        }

        public bool TryStopServerIfIdle()
        {
            lock (_procLock)
            {
                if (!IsServerProcessAlive()) return false;
                if (Interlocked.CompareExchange(ref _activeInferences, 0, 0) > 0) return false;
                StopServerLocked();
                return true;
            }
        }

        private static string GenerateServerApiKey()
        {
            byte[] buf = new byte[24];
            using (RNGCryptoServiceProvider rng = new RNGCryptoServiceProvider())
            {
                rng.GetBytes(buf);
            }
            StringBuilder sb = new StringBuilder(48);
            for (int i = 0; i < buf.Length; i++)
                sb.Append(buf[i].ToString("x2"));
            return sb.ToString();
        }

        public static string GetQuickStatusSummaryText()
        {
            OsProbeResult os = AppInfo.ProbeOs();
            if (!os.LocalAiCompatible)
                return os.LocalAiReason;
            string[] candidates = new[]
            {
                BundledModelPath,
                Path.Combine(PortablePaths.ModelsDir, CanonicalModelFileName),
                string.IsNullOrEmpty(PortablePaths.ExternalModelsDir)
                    ? ""
                    : Path.Combine(PortablePaths.ExternalModelsDir, CanonicalModelFileName)
            };
            foreach (string c in candidates)
            {
                try
                {
                    if (!string.IsNullOrEmpty(c) && File.Exists(c) && new FileInfo(c).Length > 100 * 1024 * 1024)
                        return "Nanbeige4.3-3B 原生 C++ 离线引擎已就绪（llama-server.exe 独立进程，非 WebAssembly，按需加载）";
                }
                catch { }
            }
            return "原生 C++ 离线引擎就绪（llama-server.exe，非 WebAssembly；本地 3B 权重未安装，可按需下载或用远程接口）";
        }

        private void TouchActivity()
        {
            _lastActivityUtc = DateTime.UtcNow;
        }

        private void OnIdleTimerTick(object state)
        {
            try
            {
                if (Interlocked.CompareExchange(ref _activeInferences, 0, 0) > 0)
                {
                    TouchActivity();
                    return;
                }
                if (!IsServerProcessAlive()) return;
                int maxIdleMin = MemoryGovernor.GetAiIdleUnloadMinutes();
                if ((DateTime.UtcNow - _lastActivityUtc).TotalMinutes >= maxIdleMin)
                {
                    StopServer();
                }
            }
            catch { }
        }

        public string GetStatusSummaryText()
        {
            if (!AppInfo.ProbeOs().LocalAiCompatible)
                return AppInfo.ProbeOs().LocalAiReason;
            if (IsServerProcessAlive() && !string.IsNullOrEmpty(_activeRunSummary))
                return "Nanbeige4.3-3B 原生 C++ 进程运行中 (" + _activeRunSummary + ")";
            if (IsValidGgufFile(ResolveModelPath()))
                return "Nanbeige4.3-3B 原生 C++ 离线引擎已就绪（llama-server.exe 独立进程，非 WebAssembly，按需加载）";
            return "原生 C++ 离线引擎就绪（llama-server.exe，非 WebAssembly；本地 3B 权重未安装，可按需下载或用远程接口）";
        }

        private static void EnableTls12()
        {
            try
            {
                // TLS 1.2 = 3072, TLS 1.1 = 768
                ServicePointManager.SecurityProtocol |= (SecurityProtocolType)3072 | (SecurityProtocolType)768;
            }
            catch { }
            try
            {
                ServicePointManager.DefaultConnectionLimit = Math.Max(ServicePointManager.DefaultConnectionLimit, 16);
            }
            catch { }
        }

        private static string SettingsPath
        {
            get { return Path.Combine(PortablePaths.DataDir, "ai-nanbeige.json"); }
        }

        public string ResolveLlamaServerExe()
        {
            string candidate1 = Path.Combine(PortablePaths.AiRuntimeDir, "llama-server.exe");
            if (File.Exists(candidate1)) return candidate1;

            string candidate2 = Path.Combine(PortablePaths.DataDir, "ai-runtime", "llama-server.exe");
            if (File.Exists(candidate2)) return candidate2;

            // Search one level deeper in case zip extracted into a subfolder
            if (Directory.Exists(PortablePaths.AiRuntimeDir))
            {
                string[] found = Directory.GetFiles(PortablePaths.AiRuntimeDir, "llama-server.exe", SearchOption.AllDirectories);
                if (found.Length > 0) return found[0];
            }
            string dataAi = Path.Combine(PortablePaths.DataDir, "ai-runtime");
            if (Directory.Exists(dataAi))
            {
                string[] found = Directory.GetFiles(dataAi, "llama-server.exe", SearchOption.AllDirectories);
                if (found.Length > 0) return found[0];
            }
            return candidate1;
        }

        public static string BundledModelPath
        {
            get { return Path.Combine(PortablePaths.AiRuntimeDir, "models", CanonicalModelFileName); }
        }

        public static string BundledDraftModelPath
        {
            get { return Path.Combine(PortablePaths.AiRuntimeDir, "models", AiTurboAccelerator.CanonicalDraftFileName); }
        }

        public string ResolveDraftModelPath()
        {
            if (AiTurboAccelerator.IsValidDraftGguf(BundledDraftModelPath))
                return BundledDraftModelPath;

            if (!string.IsNullOrEmpty(PortablePaths.ExternalModelsDir))
            {
                string extDraft = Path.Combine(PortablePaths.ExternalModelsDir, AiTurboAccelerator.CanonicalDraftFileName);
                if (AiTurboAccelerator.IsValidDraftGguf(extDraft))
                    return extDraft;
            }

            string dataDraft = Path.Combine(PortablePaths.ModelsDir, AiTurboAccelerator.CanonicalDraftFileName);
            if (AiTurboAccelerator.IsValidDraftGguf(dataDraft))
                return dataDraft;

            return BundledDraftModelPath;
        }

        public string ResolveModelPath()
        {
            if (!string.IsNullOrEmpty(_settings.CustomModelPath) && IsValidGgufFile(_settings.CustomModelPath))
            {
                return _settings.CustomModelPath;
            }
            if (IsValidGgufFile(BundledModelPath)) return BundledModelPath;

            if (!string.IsNullOrEmpty(PortablePaths.ExternalModelsDir))
            {
                string extModel = Path.Combine(PortablePaths.ExternalModelsDir, CanonicalModelFileName);
                if (IsValidGgufFile(extModel)) return extModel;
            }

            string dataModel = Path.Combine(PortablePaths.ModelsDir, CanonicalModelFileName);
            if (IsValidGgufFile(dataModel)) return dataModel;

            return BundledModelPath;
        }

        private string ResolveWritableTargetModelPath()
        {
            try
            {
                string bundledDir = Path.Combine(PortablePaths.AiRuntimeDir, "models");
                Directory.CreateDirectory(bundledDir);
                string probe = Path.Combine(bundledDir, ".write_test");
                File.WriteAllText(probe, "ok");
                File.Delete(probe);
                return BundledModelPath;
            }
            catch
            {
                Directory.CreateDirectory(PortablePaths.ModelsDir);
                return Path.Combine(PortablePaths.ModelsDir, CanonicalModelFileName);
            }
        }

        public string PartialModelPath
        {
            get
            {
                string bundledPart = BundledModelPath + ".part";
                string dataPart = Path.Combine(PortablePaths.ModelsDir, CanonicalModelFileName + ".part");
                if (File.Exists(bundledPart)) return bundledPart;
                if (File.Exists(dataPart)) return dataPart;
                return bundledPart;
            }
        }

        public static bool IsValidGgufFile(string path)
        {
            try
            {
                if (string.IsNullOrEmpty(path) || !File.Exists(path)) return false;
                FileInfo fi = new FileInfo(path);
                if (fi.Length < MinValidGgufBytes) return false;
                using (FileStream fs = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite))
                {
                    byte[] magic = new byte[4];
                    if (fs.Read(magic, 0, 4) != 4) return false;
                    return magic[0] == 0x47 && magic[1] == 0x47 && magic[2] == 0x55 && magic[3] == 0x46; // "GGUF"
                }
            }
            catch
            {
                return false;
            }
        }

        private void RefreshCachedPartialProgress()
        {
            string modelPath = ResolveModelPath();
            if (IsValidGgufFile(modelPath))
            {
                long len = new FileInfo(modelPath).Length;
                _dlBytes = len;
                _dlTotalBytes = len;
                _dlState = "completed";
                return;
            }
            if (File.Exists(PartialModelPath))
            {
                long partLen = new FileInfo(PartialModelPath).Length;
                if (partLen > 0)
                {
                    _dlBytes = partLen;
                    _dlTotalBytes = Math.Max(ExpectedModelBytes, partLen);
                    _dlState = "paused";
                }
            }
        }

        public AiHardwareProfile ReprobeHardware()
        {
            AiHardwareProfile p = ProbeHardware();
            lock (_stateLock) { _hardware = p; }
            return p;
        }

        private AiHardwareProfile ProbeHardware()
        {
            AiHardwareProfile hw = new AiHardwareProfile();
            hw.LogicalCores = Math.Max(1, Environment.ProcessorCount);
            hw.PhysicalCores = DetectPhysicalCores(hw.LogicalCores);
            try { hw.HasAvx2 = IsProcessorFeaturePresent(40); } catch { hw.HasAvx2 = false; }

            // CPU Name from Registry
            try
            {
                using (RegistryKey rk = Registry.LocalMachine.OpenSubKey(@"HARDWARE\DESCRIPTION\System\CentralProcessor\0"))
                {
                    if (rk != null)
                    {
                        object nameObj = rk.GetValue("ProcessorNameString");
                        if (nameObj != null) hw.CpuName = Convert.ToString(nameObj).Trim();
                    }
                }
            }
            catch { }
            if (string.IsNullOrEmpty(hw.CpuName))
                hw.CpuName = Environment.GetEnvironmentVariable("PROCESSOR_IDENTIFIER") ?? "x64 CPU";

            // System RAM via GlobalMemoryStatusEx
            try
            {
                MEMORYSTATUSEX mem = new MEMORYSTATUSEX();
                if (GlobalMemoryStatusEx(mem))
                {
                    hw.TotalRamMB = (long)(mem.ullTotalPhys / (1024UL * 1024UL));
                    hw.AvailRamMB = (long)(mem.ullAvailPhys / (1024UL * 1024UL));
                }
            }
            catch { }
            if (hw.TotalRamMB <= 0) hw.TotalRamMB = 8192;
            if (hw.AvailRamMB <= 0) hw.AvailRamMB = hw.TotalRamMB / 2;

            // GPU & true 64-bit VRAM detection
            ProbeGpu(hw);

            // Runtime backend DLLs check
            hw.HasVulkanRuntime = File.Exists(Path.Combine(Environment.SystemDirectory, "vulkan-1.dll"));
            string serverExe = ResolveLlamaServerExe();
            string binDir = Path.GetDirectoryName(serverExe) ?? PortablePaths.AiRuntimeDir;
            if (Directory.Exists(binDir))
            {
                hw.HasVulkanBackendDll = File.Exists(Path.Combine(binDir, "ggml-vulkan.dll"));
                try
                {
                    hw.HasCudaBackendDll = Directory.GetFiles(binDir, "ggml-cuda*.dll").Length > 0;
                }
                catch { }
            }

            ComputeOptimalRecommendation(hw);
            return hw;
        }

        private static int DetectPhysicalCores(int fallbackLogical)
        {
            try
            {
                uint returnLength = 0;
                GetLogicalProcessorInformation(IntPtr.Zero, ref returnLength);
                if (returnLength == 0) return Math.Max(1, fallbackLogical / 2);
                IntPtr ptr = Marshal.AllocHGlobal((int)returnLength);
                try
                {
                    if (!GetLogicalProcessorInformation(ptr, ref returnLength))
                        return Math.Max(1, fallbackLogical / 2);
                    int structSize = IntPtr.Size == 8 ? 32 : 24;
                    int count = (int)returnLength / structSize;
                    int cores = 0;
                    for (int i = 0; i < count; i++)
                    {
                        IntPtr item = new IntPtr(ptr.ToInt64() + i * structSize);
                        int relationship = Marshal.ReadInt32(item, IntPtr.Size);
                        if (relationship == 0) // RelationProcessorCore
                            cores++;
                    }
                    return cores > 0 ? cores : Math.Max(1, fallbackLogical / 2);
                }
                finally
                {
                    Marshal.FreeHGlobal(ptr);
                }
            }
            catch
            {
                return Math.Max(1, fallbackLogical / 2);
            }
        }

        private static void ProbeGpu(AiHardwareProfile hw)
        {
            string bestName = "";
            long bestVramMB = 0;

            // 1. Bounded async NVIDIA check via nvidia-smi (if present and not in Safe Mode) for exact dedicated VRAM
            if (!AppInfo.SafeModeActive)
            {
                try
                {
                    ProcessStartInfo psi = new ProcessStartInfo("nvidia-smi", "--query-gpu=name,memory.total --format=csv,noheader,nounits")
                    {
                        UseShellExecute = false,
                        CreateNoWindow = true,
                        RedirectStandardOutput = true,
                        RedirectStandardError = true
                    };
                    using (Process p = Process.Start(psi))
                    {
                        if (p != null)
                        {
                            StringBuilder outBuf = new StringBuilder();
                            object outLock = new object();
                            p.OutputDataReceived += delegate(object s, DataReceivedEventArgs e)
                            {
                                if (e.Data == null) return;
                                lock (outLock) { if (outBuf.Length < 4096) outBuf.AppendLine(e.Data); }
                            };
                            p.ErrorDataReceived += delegate { };
                            p.BeginOutputReadLine();
                            p.BeginErrorReadLine();
                            if (!p.WaitForExit(1500))
                            {
                                try { p.Kill(); } catch { }
                            }
                            else
                            {
                                try { p.WaitForExit(); } catch { }
                                string output;
                                lock (outLock) { output = outBuf.ToString(); }
                                if (!string.IsNullOrEmpty(output))
                                {
                                    string[] lines = output.Split(new[] { '\r', '\n' }, StringSplitOptions.RemoveEmptyEntries);
                                    foreach (string line in lines)
                                    {
                                        string[] parts = line.Split(',');
                                        if (parts.Length >= 2)
                                        {
                                            long mb;
                                            if (long.TryParse(parts[1].Trim(), out mb) && mb > bestVramMB)
                                            {
                                                bestVramMB = mb;
                                                bestName = parts[0].Trim();
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
                catch { }
            }

            // 2. Windows Display Adapter Registry 64-bit HardwareInformation.qwMemorySize (works for NVIDIA, AMD, Intel Arc)
            try
            {
                using (RegistryKey displayClass = Registry.LocalMachine.OpenSubKey(@"SYSTEM\CurrentControlSet\Control\Class\{4d36e968-e325-11ce-bfc1-08002be10318}"))
                {
                    if (displayClass != null)
                    {
                        foreach (string subName in displayClass.GetSubKeyNames())
                        {
                            if (subName.Length != 4 || !char.IsDigit(subName[0])) continue;
                            using (RegistryKey adapter = displayClass.OpenSubKey(subName))
                            {
                                if (adapter == null) continue;
                                string desc = Convert.ToString(adapter.GetValue("DriverDesc") ?? "").Trim();
                                if (string.IsNullOrEmpty(desc) || IsVirtualDisplayAdapter(desc)) continue;

                                long vramBytes = ReadRegistryBytes64(adapter, "HardwareInformation.qwMemorySize");
                                if (vramBytes <= 0)
                                    vramBytes = ReadRegistryBytes64(adapter, "HardwareInformation.MemorySize");
                                long vramMB = vramBytes > 0 ? vramBytes / (1024L * 1024L) : 0;

                                if (vramMB > bestVramMB || (string.IsNullOrEmpty(bestName) && !string.IsNullOrEmpty(desc)))
                                {
                                    if (vramMB > bestVramMB) bestVramMB = vramMB;
                                    bestName = desc;
                                }
                            }
                        }
                    }
                }
            }
            catch { }

            hw.GpuName = bestName;
            hw.GpuVramMB = bestVramMB;
        }

        private static bool IsVirtualDisplayAdapter(string name)
        {
            string lower = name.ToLowerInvariant();
            return lower.Contains("todesk") ||
                   lower.Contains("basic display") ||
                   lower.Contains("basic render") ||
                   lower.Contains("remote") ||
                   lower.Contains("parsec") ||
                   lower.Contains("oray") ||
                   lower.Contains("sunlogin") ||
                   lower.Contains("virtual") ||
                   lower.Contains("vmware") ||
                   lower.Contains("hyper-v");
        }

        private static long ReadRegistryBytes64(RegistryKey key, string valueName)
        {
            try
            {
                object val = key.GetValue(valueName);
                if (val == null) return 0;
                if (val is long) return (long)val;
                if (val is ulong) return (long)(ulong)val;
                if (val is int) return (uint)(int)val;
                byte[] bytes = val as byte[];
                if (bytes != null)
                {
                    if (bytes.Length >= 8) return BitConverter.ToInt64(bytes, 0);
                    if (bytes.Length >= 4) return BitConverter.ToUInt32(bytes, 0);
                }
            }
            catch { }
            return 0;
        }

        private static void ComputeOptimalRecommendation(AiHardwareProfile hw)
        {
            bool canUseGpu = !string.IsNullOrEmpty(hw.GpuName) &&
                             (hw.HasCudaBackendDll || (hw.HasVulkanRuntime && (hw.HasVulkanBackendDll || !File.Exists(Path.Combine(PortablePaths.AiRuntimeDir, "llama-server.exe")))));

            if (canUseGpu && hw.GpuVramMB >= 4500)
            {
                hw.AccelMode = "gpu-full";
                hw.AccelLabel = hw.HasCudaBackendDll ? "CUDA 独显全量加速" : "Vulkan 独显全量加速";
                hw.RecommendedGpuLayers = 99;
                hw.RecommendedThreads = Math.Max(2, Math.Min(hw.PhysicalCores, 8));
                hw.RecommendedFlashAttn = true;
                hw.RecommendedBatchSize = 2048;
                hw.RecommendedUbatchSize = 512;
                hw.RecommendedThinking = true;

                if (hw.GpuVramMB >= 12000)
                {
                    hw.RecommendedCtxSize = 16384;
                    hw.RecommendedKvCacheType = "f16";
                }
                else if (hw.GpuVramMB >= 7500)
                {
                    hw.RecommendedCtxSize = 16384;
                    hw.RecommendedKvCacheType = "f16";
                }
                else
                {
                    hw.RecommendedCtxSize = 12288;
                    hw.RecommendedKvCacheType = "q8_0";
                }
                hw.RecommendedReasoningBudget = AiTurboAccelerator.ComputeReasoningBudget(hw.RecommendedGpuLayers, hw.RecommendedCtxSize, hw.HasAvx2);

                hw.RecommendationSummary = string.Format(
                    "检测到 {0} ({1:0.0} GB 显存) · 自动启用 {2} (-ngl 99 · {3}K 上下文 · KV {4})",
                    hw.GpuName,
                    hw.GpuVramMB / 1024.0,
                    hw.AccelLabel,
                    hw.RecommendedCtxSize / 1024,
                    hw.RecommendedKvCacheType);
                return;
            }

            if (canUseGpu && hw.GpuVramMB >= 2500 && hw.TotalRamMB >= 7500)
            {
                hw.AccelMode = "gpu-hybrid";
                hw.AccelLabel = "GPU + CPU 混合卸载加速";
                hw.RecommendedGpuLayers = 20;
                hw.RecommendedThreads = Math.Max(2, Math.Min(hw.PhysicalCores, 10));
                hw.RecommendedCtxSize = 8192;
                hw.RecommendedFlashAttn = true;
                hw.RecommendedKvCacheType = "q8_0";
                hw.RecommendedBatchSize = 1024;
                hw.RecommendedUbatchSize = 256;
                hw.RecommendedThinking = true;
                hw.RecommendedReasoningBudget = AiTurboAccelerator.ComputeReasoningBudget(hw.RecommendedGpuLayers, hw.RecommendedCtxSize, hw.HasAvx2);
                hw.RecommendationSummary = string.Format(
                    "检测到 {0} ({1:0.0} GB 显存) + {2:0.0} GB 内存 · 自动启用混合层卸载 (-ngl 20 · 8K 上下文 · KV q8_0)",
                    hw.GpuName,
                    hw.GpuVramMB / 1024.0,
                    hw.TotalRamMB / 1024.0);
                return;
            }

            hw.AccelMode = "cpu";
            hw.AccelLabel = hw.HasAvx2 ? "CPU AVX2 多核极速推理" : "CPU 兼容多核推理";
            hw.RecommendedGpuLayers = 0;
            // On hybrid Intel CPUs (>12 physical cores with P+E architecture), keep decode threads on fast P-cores (8) to avoid E-core barrier stalls
            hw.RecommendedThreads = (hw.PhysicalCores > 12 && hw.LogicalCores > hw.PhysicalCores)
                ? 8
                : Math.Max(2, Math.Min(hw.PhysicalCores, 12));
            if (hw.LogicalCores <= 8)
                hw.RecommendedThreads = Math.Min(hw.RecommendedThreads, Math.Max(1, hw.LogicalCores - 1));
            hw.RecommendedFlashAttn = hw.HasAvx2;
            hw.RecommendedKvCacheType = "q8_0";
            hw.RecommendedBatchSize = 512;
            hw.RecommendedUbatchSize = 256;
            hw.RecommendedThinking = hw.HasAvx2;

            if (hw.TotalRamMB >= 15000 && hw.AvailRamMB >= 8000)
                hw.RecommendedCtxSize = 16384;
            else if (hw.TotalRamMB >= 7500 && hw.AvailRamMB >= 3600)
                hw.RecommendedCtxSize = 8192;
            else if (hw.TotalRamMB < 5000 && hw.AvailRamMB < 2400)
            {
                hw.RecommendedCtxSize = 2048;
                hw.RecommendedThinking = false;
            }
            else
                hw.RecommendedCtxSize = 4096;

            hw.RecommendedReasoningBudget = hw.RecommendedThinking
                ? AiTurboAccelerator.ComputeReasoningBudget(hw.RecommendedGpuLayers, hw.RecommendedCtxSize, hw.HasAvx2)
                : 0;

            hw.RecommendationSummary = string.Format(
                "检测到 {0} ({1} 物理核) + {2:0.0} GB 内存 · 自动启用 {3} (-t {4} · {5}K 上下文 · KV q8_0)",
                hw.CpuName,
                hw.PhysicalCores,
                hw.TotalRamMB / 1024.0,
                hw.AccelLabel,
                hw.RecommendedThreads,
                hw.RecommendedCtxSize / 1024);
        }

        public Dictionary<string, object> GetStatusPayload()
        {
            string llamaExe = ResolveLlamaServerExe();
            bool runtimeReady = File.Exists(llamaExe);
            string modelPath = ResolveModelPath();
            bool modelReady = IsValidGgufFile(modelPath);
            bool isBundledModel = modelReady && modelPath.StartsWith(PortablePaths.AiRuntimeDir, StringComparison.OrdinalIgnoreCase);
            string draftPath = ResolveDraftModelPath();
            bool draftReady = AiTurboAccelerator.IsValidDraftGguf(draftPath);

            long downloaded = _dlBytes;
            long total = _dlTotalBytes > 0 ? _dlTotalBytes : ExpectedModelBytes;
            if (modelReady)
            {
                long actual = new FileInfo(modelPath).Length;
                downloaded = actual;
                total = actual;
                if (_dlState != "downloading") _dlState = "completed";
            }
            else if (_dlState != "downloading" && File.Exists(PartialModelPath))
            {
                downloaded = new FileInfo(PartialModelPath).Length;
            }
            else if (!modelReady && !File.Exists(PartialModelPath) && _dlState == "completed")
            {
                _dlState = "idle";
                downloaded = 0;
            }

            bool running = IsServerProcessAlive();
            if (!running && _serverState == "running")
            {
                _serverState = "stopped";
            }

            AiHardwareProfile hw;
            AiPersistentSettings cfgSnap;
            lock (_stateLock)
            {
                hw = _hardware;
                cfgSnap = _settings;
            }

            bool isCustom = string.Equals(cfgSnap.TuningMode, "custom", StringComparison.OrdinalIgnoreCase);
            int previewNgl = (isCustom && cfgSnap.CustomGpuLayers >= 0) ? cfgSnap.CustomGpuLayers : hw.RecommendedGpuLayers;
            int previewCtx = (isCustom && cfgSnap.CustomCtxSize >= 2048) ? cfgSnap.CustomCtxSize : hw.RecommendedCtxSize;
            int previewThr = (isCustom && cfgSnap.CustomThreads >= 1) ? cfgSnap.CustomThreads : hw.RecommendedThreads;
            AiTurboPlan planSnap = (running && _activePlan != null)
                ? _activePlan
                : AiTurboAccelerator.BuildOptimalPlan(
                    hw,
                    cfgSnap,
                    previewNgl,
                    previewCtx,
                    previewThr,
                    _serverPort,
                    modelPath,
                    draftPath,
                    IsNetworkOrSharedPath(modelPath) || IsNetworkOrSharedPath(llamaExe),
                    null);

            List<object> sources = new List<object>();
            foreach (AiMirrorSource src in WeightSources)
            {
                sources.Add(new Dictionary<string, object>
                {
                    { "id", src.Id },
                    { "name", src.Name },
                    { "url", src.Url },
                    { "region", src.Region }
                });
            }

            double pct = total > 0 ? Math.Round(Math.Min(100.0, (downloaded * 100.0) / total), 2) : 0.0;
            long etaSec = (_dlState == "downloading" && _dlSpeedBps > 1024 && total > downloaded)
                ? (long)((total - downloaded) / _dlSpeedBps)
                : 0L;

            return new Dictionary<string, object>
            {
                { "ok", true },
                { "engineName", "Nanbeige4.3-3B (Q4_K_M · 原生 C++ 进程 · Apache 2.0)" },
                { "executionBackend", "native-cpp" },
                { "usesWebAssembly", false },
                { "runtimeReady", runtimeReady },
                { "runtimePath", llamaExe },
                { "modelReady", modelReady },
                { "isBundledModel", isBundledModel },
                { "modelPath", modelPath },
                { "draftModelReady", draftReady },
                { "draftModelPath", draftPath },
                { "partialPath", PartialModelPath },
                { "serverState", _serverState },
                { "serverPort", _serverPort },
                { "serverError", _serverError ?? "" },
                { "activeRunSummary", _activeRunSummary ?? "" },
                { "download", new Dictionary<string, object>
                    {
                        { "state", _dlState },
                        { "stage", _dlStage },
                        { "downloadedBytes", downloaded },
                        { "totalBytes", total },
                        { "percent", pct },
                        { "speedBytesPerSec", Math.Round(_dlSpeedBps, 0) },
                        { "etaSeconds", etaSec },
                        { "activeSourceId", _dlActiveSourceId },
                        { "activeSourceName", _dlActiveSourceName },
                        { "error", _dlError ?? "" },
                        { "canResume", !modelReady && File.Exists(PartialModelPath) && new FileInfo(PartialModelPath).Length > 0 }
                    }
                },
                { "hardware", new Dictionary<string, object>
                    {
                        { "cpuName", hw.CpuName },
                        { "physicalCores", hw.PhysicalCores },
                        { "logicalCores", hw.LogicalCores },
                        { "hasAvx2", hw.HasAvx2 },
                        { "totalRamMB", hw.TotalRamMB },
                        { "availRamMB", hw.AvailRamMB },
                        { "gpuName", hw.GpuName },
                        { "gpuVramMB", hw.GpuVramMB },
                        { "hasVulkan", hw.HasVulkanRuntime },
                        { "accelMode", hw.AccelMode },
                        { "accelLabel", hw.AccelLabel },
                        { "recommendedGpuLayers", hw.RecommendedGpuLayers },
                        { "recommendedCtxSize", hw.RecommendedCtxSize },
                        { "recommendedThreads", hw.RecommendedThreads },
                        { "recommendedKvCacheType", hw.RecommendedKvCacheType },
                        { "recommendedFlashAttn", hw.RecommendedFlashAttn },
                        { "recommendedThinking", hw.RecommendedThinking },
                        { "recommendedReasoningBudget", hw.RecommendedReasoningBudget },
                        { "summary", hw.RecommendationSummary }
                    }
                },
                { "settings", new Dictionary<string, object>
                    {
                        { "preferredSourceId", _settings.PreferredSourceId ?? "auto" },
                        { "customSourceUrl", _settings.CustomSourceUrl ?? "" },
                        { "customModelPath", _settings.CustomModelPath ?? "" },
                        { "tuningMode", _settings.TuningMode ?? "auto" },
                        { "speculativeMode", _settings.SpeculativeMode ?? "auto" },
                        { "customGpuLayers", _settings.CustomGpuLayers },
                        { "customCtxSize", _settings.CustomCtxSize },
                        { "customThreads", _settings.CustomThreads }
                    }
                },
                { "turbo", new Dictionary<string, object>
                    {
                        { "tierCode", planSnap.TierCode },
                        { "ctxSize", planSnap.CtxSize },
                        { "gpuLayers", planSnap.GpuLayers },
                        { "tierBadge", planSnap.TierBadge },
                        { "specMode", planSnap.SpecMode },
                        { "specLabel", planSnap.SpecLabel },
                        { "decodeThreads", planSnap.DecodeThreads },
                        { "batchThreads", planSnap.BatchThreads },
                        { "lastPromptTokPerSec", _turbo.GetLastPromptTokPerSec() },
                        { "prefixWarm", running && !string.IsNullOrEmpty(_warmedPrefixKey) },
                        { "tags", planSnap.OptimizationTags.ToArray() }
                    }
                },
                { "sources", sources }
            };
        }

        public Dictionary<string, object> GetTelemetryPayload()
        {
            AiHardwareProfile hw;
            AiPersistentSettings cfgSnap;
            lock (_stateLock)
            {
                hw = _hardware;
                cfgSnap = _settings;
            }
            AiTurboPlan plan = _activePlan;
            if (plan == null)
            {
                string llamaExe = ResolveLlamaServerExe();
                string modelPath = ResolveModelPath();
                string draftPath = ResolveDraftModelPath();
                bool isCustom = string.Equals(cfgSnap.TuningMode, "custom", StringComparison.OrdinalIgnoreCase);
                int previewNgl = (isCustom && cfgSnap.CustomGpuLayers >= 0) ? cfgSnap.CustomGpuLayers : hw.RecommendedGpuLayers;
                int previewCtx = (isCustom && cfgSnap.CustomCtxSize >= 2048) ? cfgSnap.CustomCtxSize : hw.RecommendedCtxSize;
                int previewThr = (isCustom && cfgSnap.CustomThreads >= 1) ? cfgSnap.CustomThreads : hw.RecommendedThreads;
                plan = AiTurboAccelerator.BuildOptimalPlan(
                    hw,
                    cfgSnap,
                    previewNgl,
                    previewCtx,
                    previewThr,
                    _serverPort,
                    modelPath,
                    draftPath,
                    IsNetworkOrSharedPath(modelPath) || IsNetworkOrSharedPath(llamaExe),
                    null);
            }
            return _turbo.SampleTelemetry(_serverProcess, hw, plan);
        }

        public void UpdateSettings(Dictionary<string, object> req)
        {
            bool needRestartServer = false;
            lock (_stateLock)
            {
                if (req.ContainsKey("preferredSourceId"))
                    _settings.PreferredSourceId = Convert.ToString(req["preferredSourceId"] ?? "auto");
                if (req.ContainsKey("customSourceUrl"))
                    _settings.CustomSourceUrl = Convert.ToString(req["customSourceUrl"] ?? "").Trim();
                if (req.ContainsKey("customModelPath"))
                {
                    string customPath = Convert.ToString(req["customModelPath"] ?? "").Trim();
                    if (string.IsNullOrEmpty(customPath) || IsValidGgufFile(customPath))
                    {
                        if (!string.Equals(_settings.CustomModelPath, customPath, StringComparison.OrdinalIgnoreCase))
                            needRestartServer = true;
                        _settings.CustomModelPath = customPath;
                    }
                }
                if (req.ContainsKey("tuningMode"))
                {
                    string nextTuning = Convert.ToString(req["tuningMode"] ?? "auto");
                    if (!string.Equals(_settings.TuningMode, nextTuning, StringComparison.OrdinalIgnoreCase))
                        needRestartServer = true;
                    _settings.TuningMode = nextTuning;
                }
                if (req.ContainsKey("speculativeMode"))
                {
                    string nextSpec = Convert.ToString(req["speculativeMode"] ?? "auto").Trim().ToLowerInvariant();
                    if (nextSpec != "auto" && nextSpec != "dflash2" && nextSpec != "ngram" && nextSpec != "none")
                        nextSpec = "auto";
                    if (!string.Equals(_settings.SpeculativeMode, nextSpec, StringComparison.OrdinalIgnoreCase))
                        needRestartServer = true;
                    _settings.SpeculativeMode = nextSpec;
                }

                int ngl;
                if (req.ContainsKey("customGpuLayers") && int.TryParse(Convert.ToString(req["customGpuLayers"]), out ngl))
                {
                    if (_settings.CustomGpuLayers != ngl) needRestartServer = true;
                    _settings.CustomGpuLayers = ngl;
                }
                int ctx;
                if (req.ContainsKey("customCtxSize") && int.TryParse(Convert.ToString(req["customCtxSize"]), out ctx))
                {
                    if (_settings.CustomCtxSize != ctx) needRestartServer = true;
                    _settings.CustomCtxSize = ctx;
                }
                int thr;
                if (req.ContainsKey("customThreads") && int.TryParse(Convert.ToString(req["customThreads"]), out thr))
                {
                    if (_settings.CustomThreads != thr) needRestartServer = true;
                    _settings.CustomThreads = thr;
                }

                SaveSettings();
            }
            if (needRestartServer && IsServerProcessAlive())
            {
                StopServer();
            }
        }

        public bool SetCustomModelFile(string filePath, out string error)
        {
            error = "";
            if (string.IsNullOrEmpty(filePath) || !File.Exists(filePath))
            {
                error = "找不到所选的 GGUF 权重文件。";
                return false;
            }
            if (!IsValidGgufFile(filePath))
            {
                error = "所选文件不是有效的 Nanbeige GGUF 权重文件（需为 GGUF 格式且大于 2.2 GB）。";
                return false;
            }
            lock (_stateLock)
            {
                _settings.CustomModelPath = Path.GetFullPath(filePath);
                SaveSettings();
            }
            StopServer();
            RefreshCachedPartialProgress();
            return true;
        }

        public void TriggerAutoDownloadIfMissing()
        {
            // 仅在未识别到有效权重（且未被用户手动暂停）时才自动启动多源断点下载；内置权重存在时绝不联网下载
            if (IsValidGgufFile(ResolveModelPath())) return;
            if (_userManuallyPaused) return;
            if (AppInfo.SafeModeActive || !AppInfo.ProbeOs().LocalAiCompatible) return;
            // On <= 8 GB RAM hosts or low disk space (< 4 GB), do not silently auto-download 2.79 GB weights; let user click manually or use Remote AI
            if (MemoryGovernor.GetSnapshot().IsEightGigOrLess) return;
            if (AppInfo.ProbeOs().DiskFreeMB > 0 && AppInfo.ProbeOs().DiskFreeMB < 4096) return;
            if (_dlState == "downloading" && _dlThread != null && _dlThread.IsAlive) return;
            StartOrResumeDownload(null, null);
        }

        public void StartOrResumeDownload(string sourceId, string customUrl)
        {
            lock (_stateLock)
            {
                // 如果权重已经存在，直接标记就绪，绝不重复下载
                string existingModel = ResolveModelPath();
                if (IsValidGgufFile(existingModel))
                {
                    long len = new FileInfo(existingModel).Length;
                    _dlBytes = len;
                    _dlTotalBytes = len;
                    _dlSpeedBps = 0;
                    _dlState = "completed";
                    return;
                }

                _userManuallyPaused = false;
                if (!string.IsNullOrEmpty(sourceId))
                    _settings.PreferredSourceId = sourceId;
                if (customUrl != null)
                    _settings.CustomSourceUrl = customUrl.Trim();
                SaveSettings();

                if (_dlState == "downloading" && _dlThread != null && _dlThread.IsAlive)
                {
                    return;
                }

                _dlCancelRequested = false;
                _dlPauseRequested = false;
                _dlError = "";
                _dlState = "downloading";
                _dlSpeedBps = 0;

                _dlThread = new Thread(DownloadWorkerLoop);
                _dlThread.IsBackground = true;
                _dlThread.Start();
            }
        }

        public void PauseDownload()
        {
            _userManuallyPaused = true;
            _dlPauseRequested = true;
            _dlCancelRequested = true;
            try
            {
                HttpWebRequest req = _activeHttpReq;
                if (req != null) req.Abort();
            }
            catch { }
        }

        public void SwitchSourceAndResume(string newSourceId, string customUrl)
        {
            PauseDownload();
            Thread existing = _dlThread;
            if (existing != null && existing.IsAlive)
            {
                try { existing.Join(1500); } catch { }
            }
            StartOrResumeDownload(newSourceId, customUrl);
        }

        private List<AiMirrorSource> BuildOrderedWeightSources()
        {
            List<AiMirrorSource> ordered = new List<AiMirrorSource>();
            string pref;
            string customUrl;
            lock (_stateLock)
            {
                pref = _settings.PreferredSourceId ?? "auto";
                customUrl = _settings.CustomSourceUrl ?? "";
            }

            if (pref == "custom" && !string.IsNullOrEmpty(customUrl))
            {
                ordered.Add(new AiMirrorSource
                {
                    Id = "custom",
                    Name = "自定义权重源",
                    Region = "CUSTOM",
                    Url = customUrl
                });
            }

            foreach (AiMirrorSource s in WeightSources)
            {
                if (string.Equals(s.Id, pref, StringComparison.OrdinalIgnoreCase))
                {
                    ordered.Add(s);
                    break;
                }
            }
            foreach (AiMirrorSource s in WeightSources)
            {
                bool exists = false;
                foreach (AiMirrorSource o in ordered)
                {
                    if (o.Id == s.Id) { exists = true; break; }
                }
                if (!exists) ordered.Add(s);
            }
            if (!string.IsNullOrEmpty(customUrl) && pref != "custom")
            {
                ordered.Add(new AiMirrorSource
                {
                    Id = "custom",
                    Name = "自定义备用源",
                    Region = "CUSTOM",
                    Url = customUrl
                });
            }
            return ordered;
        }

        private void DownloadWorkerLoop()
        {
            try
            {
                // Step A: Ensure llama-server.exe runtime exists (auto-download with multi-source resume if missing)
                if (!File.Exists(ResolveLlamaServerExe()))
                {
                    _dlStage = "runtime";
                    EnsureRuntimeDownloaded();
                    if (_dlCancelRequested)
                    {
                        _dlState = _dlPauseRequested ? "paused" : "idle";
                        return;
                    }
                    ReprobeHardware();
                }

                // Step B: Download Nanbeige4.3-3B-Q4_K_M.gguf ONLY if missing, into bundled runtime\ai\models (or fallback data\models)
                if (IsValidGgufFile(ResolveModelPath()))
                {
                    long len = new FileInfo(ResolveModelPath()).Length;
                    _dlBytes = len;
                    _dlTotalBytes = len;
                    _dlSpeedBps = 0;
                    _dlState = "completed";
                    return;
                }

                string finalModelPath = ResolveWritableTargetModelPath();
                string partTarget = PartialModelPath;
                if (!File.Exists(partTarget)) partTarget = finalModelPath + ".part";
                _dlStage = "model";
                Directory.CreateDirectory(Path.GetDirectoryName(finalModelPath));
                List<AiMirrorSource> sources = BuildOrderedWeightSources();
                string lastErr = "";

                for (int round = 0; round < 2 && !_dlCancelRequested; round++)
                {
                    foreach (AiMirrorSource src in sources)
                    {
                        if (_dlCancelRequested) break;
                        _dlActiveSourceId = src.Id;
                        _dlActiveSourceName = src.Name;
                        _dlError = "";

                        string err;
                        bool ok = DownloadFileWithResume(src.Url, partTarget, ExpectedModelBytes, true, out err);
                        if (ok)
                        {
                            if (File.Exists(finalModelPath))
                            {
                                try { File.Delete(finalModelPath); } catch { }
                            }
                            File.Move(partTarget, finalModelPath);
                            if (!IsValidGgufFile(finalModelPath))
                            {
                                _dlError = "下载完成后的 GGUF 文件头校验未通过，请重试。";
                                _dlState = "error";
                                return;
                            }
                            long finalLen = new FileInfo(finalModelPath).Length;
                            _dlBytes = finalLen;
                            _dlTotalBytes = finalLen;
                            _dlSpeedBps = 0;
                            _dlState = "completed";
                            return;
                        }

                        if (_dlCancelRequested)
                        {
                            _dlSpeedBps = 0;
                            _dlState = _dlPauseRequested ? "paused" : "idle";
                            return;
                        }

                        lastErr = "[" + src.Name + "] " + err;
                        _dlError = "源异常，正在断点切换到下一镜像源… " + lastErr;
                        Thread.Sleep(600);
                    }
                }

                _dlSpeedBps = 0;
                if (_dlCancelRequested)
                {
                    _dlState = _dlPauseRequested ? "paused" : "idle";
                    return;
                }
                _dlError = string.IsNullOrEmpty(lastErr) ? "所有下载源均连接失败，请检查网络后点击继续续传。" : lastErr;
                _dlState = "error";
            }
            catch (Exception ex)
            {
                _dlSpeedBps = 0;
                if (_dlCancelRequested)
                {
                    _dlState = _dlPauseRequested ? "paused" : "idle";
                }
                else
                {
                    _dlError = ex.Message;
                    _dlState = "error";
                }
            }
            finally
            {
                _activeHttpReq = null;
            }
        }

        private void EnsureRuntimeDownloaded()
        {
            bool hasVulkan = File.Exists(Path.Combine(Environment.SystemDirectory, "vulkan-1.dll"));
            string zipName = hasVulkan
                ? ("llama-" + LlamaReleaseTag + "-bin-win-vulkan-x64.zip")
                : ("llama-" + LlamaReleaseTag + "-bin-win-cpu-x64.zip");
            string ghUrl = "https://github.com/ggml-org/llama.cpp/releases/download/" + LlamaReleaseTag + "/" + zipName;

            AiMirrorSource[] runtimeMirrors = new[]
            {
                new AiMirrorSource { Id = "ghproxy", Name = "国内 GitHub 镜像 (gh-proxy)", Url = "https://gh-proxy.com/" + ghUrl },
                new AiMirrorSource { Id = "github", Name = "GitHub 官方源", Url = ghUrl },
                new AiMirrorSource { Id = "ghfast", Name = "备用 GitHub 镜像 (ghfast)", Url = "https://ghfast.top/" + ghUrl }
            };

            string targetDir = PortablePaths.AiRuntimeDir;
            try
            {
                Directory.CreateDirectory(targetDir);
                string probeFile = Path.Combine(targetDir, ".write_test");
                File.WriteAllText(probeFile, "ok");
                File.Delete(probeFile);
            }
            catch
            {
                targetDir = Path.Combine(PortablePaths.DataDir, "ai-runtime");
                Directory.CreateDirectory(targetDir);
            }

            string partZip = Path.Combine(targetDir, zipName + ".part");
            string finalZip = Path.Combine(targetDir, zipName);
            string lastErr = "";

            foreach (AiMirrorSource src in runtimeMirrors)
            {
                if (_dlCancelRequested) return;
                _dlActiveSourceId = src.Id;
                _dlActiveSourceName = "推理引擎 " + src.Name;
                string err;
                if (DownloadFileWithResume(src.Url, partZip, 0, false, out err))
                {
                    if (File.Exists(finalZip)) try { File.Delete(finalZip); } catch { }
                    File.Move(partZip, finalZip);
                    ExtractZipCentralDirectory(finalZip, targetDir);
                    try { File.Delete(finalZip); } catch { }
                    return;
                }
                lastErr = err;
            }

            if (!_dlCancelRequested)
                throw new InvalidOperationException("自动下载 llama-server 推理运行时失败：" + lastErr);
        }

        private bool DownloadFileWithResume(string url, string partPath, long knownExpectedBytes, bool verifyGgufMagic, out string error)
        {
            error = "";
            long existingBytes = 0;
            if (File.Exists(partPath))
            {
                existingBytes = new FileInfo(partPath).Length;
                if (verifyGgufMagic && existingBytes >= 4)
                {
                    // Verify existing .part starts with GGUF; if corrupted, reset to 0
                    bool magicOk = false;
                    try
                    {
                        using (FileStream checkFs = new FileStream(partPath, FileMode.Open, FileAccess.Read, FileShare.ReadWrite))
                        {
                            byte[] hdr = new byte[4];
                            if (checkFs.Read(hdr, 0, 4) == 4)
                                magicOk = hdr[0] == 0x47 && hdr[1] == 0x47 && hdr[2] == 0x55 && hdr[3] == 0x46;
                        }
                    }
                    catch { }
                    if (!magicOk)
                    {
                        try { File.Delete(partPath); } catch { }
                        existingBytes = 0;
                    }
                }
            }

            _dlBytes = existingBytes;
            if (knownExpectedBytes > 0)
                _dlTotalBytes = Math.Max(knownExpectedBytes, existingBytes);

            if (knownExpectedBytes > 0 && existingBytes == knownExpectedBytes)
            {
                return true;
            }

            HttpWebResponse resp = null;
            try
            {
                resp = OpenWithRedirectsAndRange(url, existingBytes, out error);
                if (resp == null) return false;

                HttpStatusCode code = resp.StatusCode;
                long totalBytes = knownExpectedBytes;

                if (existingBytes > 0)
                {
                    if (code == HttpStatusCode.OK)
                    {
                        // Server ignored Range header; do NOT append from 0 onto partial file!
                        error = "该镜像源未返回 206 断点响应，已跳过以保护本地续传缓存。";
                        return false;
                    }
                    if (code != HttpStatusCode.PartialContent)
                    {
                        error = "HTTP 状态异常: " + (int)code;
                        return false;
                    }

                    string cr = resp.Headers["Content-Range"] ?? "";
                    // Format: bytes start-end/total
                    long parsedStart;
                    long parsedTotal;
                    if (TryParseContentRange(cr, out parsedStart, out parsedTotal))
                    {
                        if (parsedStart != existingBytes)
                        {
                            error = "Content-Range 断点偏移不匹配 (" + parsedStart + " != " + existingBytes + ")";
                            return false;
                        }
                        if (parsedTotal > 0) totalBytes = parsedTotal;
                    }
                    else if (resp.ContentLength > 0)
                    {
                        totalBytes = existingBytes + resp.ContentLength;
                    }
                }
                else
                {
                    if (code != HttpStatusCode.OK && code != HttpStatusCode.PartialContent)
                    {
                        error = "HTTP 状态异常: " + (int)code;
                        return false;
                    }
                    if (resp.ContentLength > 0)
                    {
                        totalBytes = resp.ContentLength;
                    }
                }

                if (totalBytes > 0) _dlTotalBytes = totalBytes;

                FileMode fileMode = existingBytes > 0 ? FileMode.Append : FileMode.Create;
                using (Stream netStream = resp.GetResponseStream())
                using (FileStream fs = new FileStream(partPath, fileMode, FileAccess.Write, FileShare.Read, 65536))
                {
                    netStream.ReadTimeout = 25000;
                    byte[] buffer = new byte[65536];
                    long currentTotal = existingBytes;
                    long speedWindowBytes = 0;
                    Stopwatch speedWatch = Stopwatch.StartNew();
                    Stopwatch flushWatch = Stopwatch.StartNew();
                    bool checkedHeader = existingBytes >= 4 || !verifyGgufMagic;

                    while (!_dlCancelRequested)
                    {
                        int read = netStream.Read(buffer, 0, buffer.Length);
                        if (read <= 0) break;

                        if (!checkedHeader && currentTotal == 0 && read >= 4)
                        {
                            if (!(buffer[0] == 0x47 && buffer[1] == 0x47 && buffer[2] == 0x55 && buffer[3] == 0x46))
                            {
                                error = "镜像返回内容非 GGUF 模型数据（可能触发网关鉴权或网页拦截）。";
                                return false;
                            }
                            checkedHeader = true;
                        }

                        fs.Write(buffer, 0, read);
                        currentTotal += read;
                        speedWindowBytes += read;
                        _dlBytes = currentTotal;

                        if (speedWatch.ElapsedMilliseconds >= 600)
                        {
                            double sec = speedWatch.ElapsedMilliseconds / 1000.0;
                            double inst = speedWindowBytes / sec;
                            _dlSpeedBps = _dlSpeedBps <= 1 ? inst : (_dlSpeedBps * 0.45 + inst * 0.55);
                            speedWindowBytes = 0;
                            speedWatch.Restart();
                        }

                        if (flushWatch.ElapsedMilliseconds >= 2000)
                        {
                            fs.Flush(true);
                            flushWatch.Restart();
                        }
                    }

                    fs.Flush(true);

                    if (_dlCancelRequested)
                    {
                        return false;
                    }

                    if (totalBytes > 0 && currentTotal < totalBytes)
                    {
                        error = string.Format("连接提前中断（已下载 {0:0.0} MB / {1:0.0} MB）", currentTotal / 1048576.0, totalBytes / 1048576.0);
                        return false;
                    }
                    return true;
                }
            }
            catch (WebException wex)
            {
                HttpWebResponse errResp = wex.Response as HttpWebResponse;
                if (errResp != null && (int)errResp.StatusCode == 416 && knownExpectedBytes > 0 && existingBytes >= knownExpectedBytes)
                {
                    return true;
                }
                error = wex.Message;
                return false;
            }
            catch (Exception ex)
            {
                error = ex.Message;
                return false;
            }
            finally
            {
                if (resp != null)
                {
                    try { resp.Close(); } catch { }
                }
            }
        }

        private HttpWebResponse OpenWithRedirectsAndRange(string initialUrl, long rangeStart, out string error)
        {
            HttpWebResponse resp = OpenWithRedirectsAndRangeCore(initialUrl, rangeStart, false, out error);
            if (resp != null || _dlCancelRequested) return resp;
            // Fallback: bypass dead Windows system proxy (e.g. closed Clash/v2ray local proxy) so domestic mirrors connect directly
            string directErr;
            HttpWebResponse directResp = OpenWithRedirectsAndRangeCore(initialUrl, rangeStart, true, out directErr);
            if (directResp != null)
            {
                error = "";
                return directResp;
            }
            return null;
        }

        private HttpWebResponse OpenWithRedirectsAndRangeCore(string initialUrl, long rangeStart, bool bypassSystemProxy, out string error)
        {
            error = "";
            Uri currentUri = new Uri(initialUrl);
            for (int hop = 0; hop < 10; hop++)
            {
                if (_dlCancelRequested) return null;
                HttpWebRequest req = (HttpWebRequest)WebRequest.Create(currentUri);
                req.Method = "GET";
                req.AllowAutoRedirect = false; // Manual redirect so HTTP 308 & Range headers work on .NET 4.0!
                if (bypassSystemProxy) req.Proxy = null;
                req.UserAgent = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) OpenSCADGreen/2.0";
                req.Timeout = 20000;
                req.ReadWriteTimeout = 25000;
                req.KeepAlive = true;
                if (rangeStart > 0)
                {
                    req.AddRange(rangeStart);
                }
                _activeHttpReq = req;

                HttpWebResponse resp;
                try
                {
                    resp = (HttpWebResponse)req.GetResponse();
                }
                catch (WebException wex)
                {
                    resp = wex.Response as HttpWebResponse;
                    if (resp == null)
                    {
                        error = wex.Message;
                        return null;
                    }
                }

                int status = (int)resp.StatusCode;
                if (status == 301 || status == 302 || status == 303 || status == 307 || status == 308)
                {
                    string loc = resp.Headers["Location"];
                    resp.Close();
                    if (string.IsNullOrEmpty(loc))
                    {
                        error = "重定向缺少 Location 响应头";
                        return null;
                    }
                    currentUri = new Uri(currentUri, loc);
                    continue;
                }

                if (status >= 400)
                {
                    error = "HTTP " + status + " (" + resp.StatusDescription + ")";
                    resp.Close();
                    return null;
                }

                return resp;
            }

            error = "重定向次数过多";
            return null;
        }

        private static bool TryParseContentRange(string header, out long start, out long total)
        {
            start = 0;
            total = 0;
            if (string.IsNullOrEmpty(header)) return false;
            // e.g., "bytes 1048576-2793675359/2793675360"
            string clean = header.Trim();
            if (clean.StartsWith("bytes", StringComparison.OrdinalIgnoreCase))
                clean = clean.Substring(5).Trim();
            int slash = clean.IndexOf('/');
            if (slash < 0) return false;
            string rangePart = clean.Substring(0, slash);
            string totalPart = clean.Substring(slash + 1).Trim();
            int dash = rangePart.IndexOf('-');
            if (dash < 0) return false;
            if (!long.TryParse(rangePart.Substring(0, dash).Trim(), out start)) return false;
            if (totalPart != "*") long.TryParse(totalPart, out total);
            return true;
        }

        // Pure .NET 4.0 streaming ZIP extractor using Central Directory (supports Data Descriptors & Deflate)
        private static void ExtractZipCentralDirectory(string zipPath, string destDir)
        {
            using (FileStream fs = new FileStream(zipPath, FileMode.Open, FileAccess.Read, FileShare.Read))
            using (BinaryReader br = new BinaryReader(fs))
            {
                long searchLen = Math.Min(fs.Length, 65557L);
                fs.Seek(fs.Length - searchLen, SeekOrigin.Begin);
                byte[] tail = br.ReadBytes((int)searchLen);
                int eocdPos = -1;
                for (int i = tail.Length - 22; i >= 0; i--)
                {
                    if (tail[i] == 0x50 && tail[i + 1] == 0x4B && tail[i + 2] == 0x05 && tail[i + 3] == 0x06)
                    {
                        eocdPos = i;
                        break;
                    }
                }
                if (eocdPos < 0) throw new InvalidDataException("无效的 ZIP 压缩包（未找到中央目录）");

                ushort totalEntries = BitConverter.ToUInt16(tail, eocdPos + 10);
                uint cdOffset = BitConverter.ToUInt32(tail, eocdPos + 16);

                fs.Seek(cdOffset, SeekOrigin.Begin);
                List<ZipCdEntry> entries = new List<ZipCdEntry>(totalEntries);
                for (int i = 0; i < totalEntries; i++)
                {
                    if (br.ReadUInt32() != 0x02014B50u) break;
                    br.ReadUInt16(); // version made by
                    br.ReadUInt16(); // version needed
                    br.ReadUInt16(); // flags
                    ushort method = br.ReadUInt16();
                    br.ReadUInt32(); // dos time/date
                    br.ReadUInt32(); // crc32
                    uint compSize = br.ReadUInt32();
                    uint uncompSize = br.ReadUInt32();
                    ushort nameLen = br.ReadUInt16();
                    ushort extraLen = br.ReadUInt16();
                    ushort commentLen = br.ReadUInt16();
                    br.ReadUInt16(); // disk start
                    br.ReadUInt16(); // int attr
                    br.ReadUInt32(); // ext attr
                    uint localOffset = br.ReadUInt32();
                    string name = Encoding.UTF8.GetString(br.ReadBytes(nameLen)).Replace('\\', '/');
                    if (extraLen > 0) fs.Seek(extraLen, SeekOrigin.Current);
                    if (commentLen > 0) fs.Seek(commentLen, SeekOrigin.Current);

                    entries.Add(new ZipCdEntry
                    {
                        Name = name,
                        Method = method,
                        CompSize = compSize,
                        UncompSize = uncompSize,
                        LocalOffset = localOffset
                    });
                }

                string fullDestRoot = Path.GetFullPath(destDir);
                foreach (ZipCdEntry e in entries)
                {
                    if (string.IsNullOrEmpty(e.Name) || e.Name.EndsWith("/")) continue;
                    // Flatten top subfolder if zip puts binaries inside build/bin/
                    string fileNameOnly = Path.GetFileName(e.Name);
                    string outPath = Path.GetFullPath(Path.Combine(fullDestRoot, fileNameOnly));
                    if (!outPath.StartsWith(fullDestRoot, StringComparison.OrdinalIgnoreCase)) continue;

                    fs.Seek(e.LocalOffset, SeekOrigin.Begin);
                    if (br.ReadUInt32() != 0x04034B50u) continue;
                    fs.Seek(22, SeekOrigin.Current);
                    ushort lNameLen = br.ReadUInt16();
                    ushort lExtraLen = br.ReadUInt16();
                    fs.Seek(lNameLen + lExtraLen, SeekOrigin.Current);

                    Directory.CreateDirectory(Path.GetDirectoryName(outPath));
                    if (e.Method == 0)
                    {
                        CopyLimitedStream(fs, outPath, e.CompSize);
                    }
                    else if (e.Method == 8)
                    {
                        byte[] compBytes = br.ReadBytes((int)e.CompSize);
                        using (MemoryStream cms = new MemoryStream(compBytes))
                        using (DeflateStream ds = new DeflateStream(cms, CompressionMode.Decompress))
                        using (FileStream outFs = new FileStream(outPath, FileMode.Create, FileAccess.Write, FileShare.None))
                        {
                            byte[] buf = new byte[32768];
                            int r;
                            while ((r = ds.Read(buf, 0, buf.Length)) > 0)
                                outFs.Write(buf, 0, r);
                        }
                    }
                }
            }
        }

        private static void CopyLimitedStream(Stream input, string outPath, uint byteCount)
        {
            using (FileStream outFs = new FileStream(outPath, FileMode.Create, FileAccess.Write, FileShare.None))
            {
                byte[] buf = new byte[32768];
                uint remaining = byteCount;
                while (remaining > 0)
                {
                    int toRead = (int)Math.Min((uint)buf.Length, remaining);
                    int r = input.Read(buf, 0, toRead);
                    if (r <= 0) break;
                    outFs.Write(buf, 0, r);
                    remaining -= (uint)r;
                }
            }
        }

        private sealed class ZipCdEntry
        {
            public string Name;
            public ushort Method;
            public uint CompSize;
            public uint UncompSize;
            public uint LocalOffset;
        }

        public bool EnsureServerRunning(out string error)
        {
            error = "";
            lock (_procLock)
            {
                if (IsServerProcessAlive() && CheckServerHealth(_serverPort, _serverApiKey))
                {
                    TouchActivity();
                    _serverState = "running";
                    return true;
                }

                StopServerLocked();

                string osMemReject;
                long existingLen = File.Exists(ResolveModelPath()) ? new FileInfo(ResolveModelPath()).Length : ExpectedModelBytes;
                if (!MemoryGovernor.CanStartLocalAi(existingLen, out osMemReject))
                {
                    _serverState = "error";
                    _serverError = osMemReject;
                    error = osMemReject;
                    return false;
                }

                string llamaExe = ResolveLlamaServerExe();
                if (!File.Exists(llamaExe))
                {
                    _serverState = "error";
                    _serverError = "未找到 llama-server.exe 推理引擎，请先点击下载或部署引擎。";
                    error = _serverError;
                    return false;
                }

                string modelPath = ResolveModelPath();
                if (!IsValidGgufFile(modelPath))
                {
                    TriggerAutoDownloadIfMissing();
                    _serverState = "error";
                    _serverError = "未检测到内置权重文件，已自动启动多源断点下载，请等待权重下载完成后自动运行。";
                    error = _serverError;
                    return false;
                }

                AiHardwareProfile hw;
                AiPersistentSettings cfg;
                lock (_stateLock)
                {
                    hw = _hardware;
                    cfg = _settings;
                }

                bool customTuning = string.Equals(cfg.TuningMode, "custom", StringComparison.OrdinalIgnoreCase);
                int ngl = (customTuning && cfg.CustomGpuLayers >= 0) ? cfg.CustomGpuLayers : hw.RecommendedGpuLayers;
                int ctx = (customTuning && cfg.CustomCtxSize >= 2048) ? cfg.CustomCtxSize : hw.RecommendedCtxSize;
                int threads = (customTuning && cfg.CustomThreads >= 1) ? cfg.CustomThreads : hw.RecommendedThreads;
                string draftPath = ResolveDraftModelPath();

                // Pre-select safe memory tier upfront using live AvailRamMB so tight-RAM / 8GB hosts never stall in a 3-round timeout fallback chain
                long liveAvailMB = hw.AvailRamMB;
                try
                {
                    MEMORYSTATUSEX memNow = new MEMORYSTATUSEX();
                    if (GlobalMemoryStatusEx(memNow) && memNow.ullAvailPhys > 0)
                        liveAvailMB = (long)(memNow.ullAvailPhys / (1024UL * 1024UL));
                }
                catch { }

                string initialForcedSpec = null;
                if (!customTuning && ngl == 0)
                {
                    if (liveAvailMB < 3400)
                    {
                        ctx = Math.Min(ctx, liveAvailMB < 2400 ? 2048 : 4096);
                        initialForcedSpec = "none";
                    }
                    else if (liveAvailMB < 4800)
                    {
                        ctx = Math.Min(ctx, 4096);
                        initialForcedSpec = "none";
                    }
                }

                // Avoid retrying an identical plan. Reduce KV memory even on CPU-only hosts.
                bool shared = IsNetworkOrSharedPath(modelPath) || IsNetworkOrSharedPath(llamaExe);
                var first = AiTurboAccelerator.BuildOptimalPlan(hw, cfg, ngl, ctx, threads, 0, modelPath, draftPath, shared, initialForcedSpec);
                bool timedOutFirst;
                if (TryLaunchLlamaProcess(llamaExe, modelPath, draftPath, ngl, ctx, threads, hw, cfg, initialForcedSpec, out error, out timedOutFirst))
                    return true;
                StopServerLocked();
                if (!timedOutFirst && first.SpecMode != "none")
                {
                    bool timedOutSecond;
                    if (TryLaunchLlamaProcess(llamaExe, modelPath, draftPath, ngl, ctx, threads, hw, cfg, "none", out error, out timedOutSecond))
                        return true;
                    StopServerLocked();
                    if (timedOutSecond)
                    {
                        _serverState = "error";
                        _serverError = error;
                        return false;
                    }
                }
                int safeCtx = Math.Min(ctx, (hw.TotalRamMB < 5000 && liveAvailMB < 2400) ? 2048 : 4096);
                int safeThreads = Math.Max(1, Math.Min(8, Math.Min(hw.PhysicalCores, hw.LogicalCores - 1)));
                if (!timedOutFirst && (ngl > 0 || ctx != safeCtx || threads != safeThreads))
                {
                    bool timedOutThird;
                    if (TryLaunchLlamaProcess(llamaExe, modelPath, draftPath, 0, safeCtx, safeThreads, hw, cfg, "none", out error, out timedOutThird))
                        return true;
                    StopServerLocked();
                }

                _serverState = "error";
                _serverError = error;
                return false;
            }
        }

        private bool TryLaunchLlamaProcess(
            string llamaExe,
            string modelPath,
            string draftPath,
            int ngl,
            int ctx,
            int threads,
            AiHardwareProfile hw,
            AiPersistentSettings cfg,
            string forcedSpecMode,
            out string error,
            out bool timedOut)
        {
            error = "";
            timedOut = false;
            for (int bindAttempt = 0; bindAttempt < 3; bindAttempt++)
            {
                bool portCollision;
                if (TryLaunchLlamaProcessOnce(llamaExe, modelPath, draftPath, ngl, ctx, threads, hw, cfg, forcedSpecMode, out error, out timedOut, out portCollision))
                    return true;
                StopServerLocked();
                if (!portCollision)
                    return false;
            }
            return false;
        }

        private bool TryLaunchLlamaProcessOnce(
            string llamaExe,
            string modelPath,
            string draftPath,
            int ngl,
            int ctx,
            int threads,
            AiHardwareProfile hw,
            AiPersistentSettings cfg,
            string forcedSpecMode,
            out string error,
            out bool timedOut,
            out bool portCollision)
        {
            error = "";
            timedOut = false;
            portCollision = false;
            int port = AllocateLoopbackPort();
            string apiKey = GenerateServerApiKey();
            _serverPort = port;
            _serverApiKey = apiKey;
            _serverState = "starting";
            _serverError = "";
            lock (_serverLog) { _serverLog.Length = 0; }

            bool isSharedOrUnc = IsNetworkOrSharedPath(modelPath) || IsNetworkOrSharedPath(llamaExe);
            string safeModelPath = EnsureAsciiFilePath(modelPath, "aimdl");
            string safeDraftPath = string.IsNullOrEmpty(draftPath) ? "" : EnsureAsciiFilePath(draftPath, "aidft");
            string safeLlamaExe = EnsureAsciiFilePath(llamaExe, "aibin");
            AiTurboPlan plan = AiTurboAccelerator.BuildOptimalPlan(
                hw,
                cfg,
                ngl,
                ctx,
                threads,
                port,
                safeModelPath,
                safeDraftPath,
                isSharedOrUnc,
                forcedSpecMode);

            string workDir = isSharedOrUnc ? PortablePaths.AsciiSafeTempRoot : (Path.GetDirectoryName(safeLlamaExe) ?? PortablePaths.AiRuntimeDir);
            ProcessStartInfo psi = new ProcessStartInfo(safeLlamaExe)
            {
                UseShellExecute = false,
                CreateNoWindow = true,
                RedirectStandardOutput = true,
                RedirectStandardError = true,
                StandardOutputEncoding = Encoding.UTF8,
                StandardErrorEncoding = Encoding.UTF8,
                WorkingDirectory = workDir,
                Arguments = string.Join(" ", plan.ServerArgs.ToArray()) + " --api-key " + apiKey
            };

            Process proc = new Process { StartInfo = psi };
            proc.OutputDataReceived += AppendServerLogLine;
            proc.ErrorDataReceived += AppendServerLogLine;

            try
            {
                if (!proc.Start()) throw new InvalidOperationException("进程未启动");
            }
            catch (Exception ex)
            {
                proc.Dispose();
                error = "无法启动 llama-server.exe：" + ex.Message;
                return false;
            }

            ProcessJobGuard.AttachToHostLifetimeJob(proc);
            // Use Normal priority so Windows 11 Thread Director schedules workers on high-clock P-cores instead of throttling to EcoQoS E-cores
            try { proc.PriorityClass = ProcessPriorityClass.Normal; } catch { }
            proc.BeginOutputReadLine();
            proc.BeginErrorReadLine();
            _serverProcess = proc;
            TouchActivity();

            long loadTimeoutMs = isSharedOrUnc ? 150000L : 50000L;
            Stopwatch sw = Stopwatch.StartNew();
            while (sw.ElapsedMilliseconds < loadTimeoutMs)
            {
                if (proc.HasExited)
                {
                    try { proc.WaitForExit(); } catch { }
                    string tailLog;
                    lock (_serverLog) { tailLog = _serverLog.ToString(); }
                    if (tailLog.Length > 600) tailLog = tailLog.Substring(tailLog.Length - 600);
                    string lowLog = tailLog.ToLowerInvariant();
                    if (sw.ElapsedMilliseconds < 5000 &&
                        (lowLog.Contains("address already in use") || lowLog.Contains("bind") || lowLog.Contains("couldn't bind") || lowLog.Contains("failed to listen")))
                    {
                        portCollision = true;
                    }
                    error = "llama-server 启动后意外退出 (exit=" + proc.ExitCode + ") " + tailLog;
                    return false;
                }
                if (CheckServerHealth(port, apiKey))
                {
                    _activePlan = plan;
                    _serverState = "running";
                    _activeRunSummary = plan.BuildActiveSummary();
                    return true;
                }
                Thread.Sleep(250);
            }

            timedOut = true;
            StopServerLocked();
            error = "等待 Nanbeige4.3-3B 模型加载超时，请尝试调小上下文窗口后再试。";
            return false;
        }

        private void AppendServerLogLine(object sender, DataReceivedEventArgs e)
        {
            if (e.Data == null) return;
            lock (_serverLog)
            {
                if (_serverLog.Length > 32768)
                    _serverLog.Remove(0, 16384);
                _serverLog.AppendLine(e.Data);
            }
        }

        private bool IsServerProcessAlive()
        {
            try
            {
                return _serverProcess != null && !_serverProcess.HasExited;
            }
            catch
            {
                return false;
            }
        }

        private static bool CheckServerHealth(int port, string apiKey)
        {
            if (port <= 0) return false;
            try
            {
                HttpWebRequest req = (HttpWebRequest)WebRequest.Create("http://127.0.0.1:" + port + "/health");
                req.Proxy = null;
                req.Method = "GET";
                req.Timeout = 1200;
                if (!string.IsNullOrEmpty(apiKey))
                    req.Headers["Authorization"] = "Bearer " + apiKey;
                using (HttpWebResponse resp = (HttpWebResponse)req.GetResponse())
                {
                    return resp.StatusCode == HttpStatusCode.OK;
                }
            }
            catch
            {
                return false;
            }
        }

        public void StreamChatCompletion(
            string requestBodyJson,
            Action<int, string> onStart,
            Action<byte[], int> onChunk,
            CancellationToken cancelToken)
        {
            string startErr;
            if (!EnsureServerRunning(out startErr))
            {
                JavaScriptSerializer js = new JavaScriptSerializer();
                byte[] errBytes = Encoding.UTF8.GetBytes(js.Serialize(new Dictionary<string, object>
                {
                    { "ok", false },
                    { "error", startErr }
                }));
                if (onStart != null) onStart(503, "application/json; charset=utf-8");
                if (onChunk != null) onChunk(errBytes, errBytes.Length);
                return;
            }

            HttpWebRequest upstream = (HttpWebRequest)WebRequest.Create("http://127.0.0.1:" + _serverPort + "/v1/chat/completions");
            upstream.Proxy = null;
            upstream.Method = "POST";
            upstream.ContentType = "application/json; charset=utf-8";
            upstream.Accept = "text/event-stream, application/json";
            if (!string.IsNullOrEmpty(_serverApiKey))
                upstream.Headers["Authorization"] = "Bearer " + _serverApiKey;
            upstream.Timeout = 300000;
            upstream.ReadWriteTimeout = 300000;

            string bodyToSend = EnsureTimingsFlagInJson(requestBodyJson ?? "{}");
            byte[] payloadBytes = Encoding.UTF8.GetBytes(bodyToSend);
            upstream.ContentLength = payloadBytes.Length;
            TouchActivity();
            Interlocked.Increment(ref _activeInferences);
            _turbo.NotifyInferenceStarted();
            HttpWebResponse upResp = null;
            bool started = false;
            using (cancelToken.Register(delegate { try { upstream.Abort(); } catch { } }))
            {
                try
                {
                    using (Stream reqStream = upstream.GetRequestStream())
                        reqStream.Write(payloadBytes, 0, payloadBytes.Length);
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

                    Decoder decoder = Encoding.UTF8.GetDecoder();
                    char[] chars = new char[4097];
                    StringBuilder sseLineBuf = new StringBuilder();
                    JavaScriptSerializer sseJs = new JavaScriptSerializer();
                    using (Stream upStream = upResp.GetResponseStream())
                    {
                        byte[] buf = new byte[4096];
                        int read;
                        while (!cancelToken.IsCancellationRequested && (read = upStream.Read(buf, 0, buf.Length)) > 0)
                        {
                            if (onChunk != null) onChunk(buf, read);

                            try
                            {
                                sseLineBuf.Append(chars, 0, decoder.GetChars(buf, 0, read, chars, 0));
                                ParseSseBufferForTelemetry(sseLineBuf, sseJs);
                            }
                            catch { }
                        }
                    }
                }
                catch (Exception ex)
                {
                    try { upstream.Abort(); } catch { }
                    if (!started && !cancelToken.IsCancellationRequested)
                    {
                        JavaScriptSerializer js = new JavaScriptSerializer();
                        byte[] errBytes = Encoding.UTF8.GetBytes(js.Serialize(new Dictionary<string, object>
                        {
                            { "ok", false },
                            { "error", "本地推理服务连接中断：" + ex.Message }
                        }));
                        if (onStart != null) onStart(502, "application/json; charset=utf-8");
                        if (onChunk != null) onChunk(errBytes, errBytes.Length);
                    }
                }
                finally
                {
                    Interlocked.Decrement(ref _activeInferences);
                    TouchActivity();
                    _turbo.NotifyInferenceFinished();
                    if (upResp != null)
                    {
                        try { upResp.Close(); } catch { }
                    }
                }
            }
        }

        private static string EnsureTimingsFlagInJson(string rawJson)
        {
            if (string.IsNullOrEmpty(rawJson)) return "{\"timings_per_token\":true}";
            if (rawJson.IndexOf("\"timings_per_token\"", StringComparison.OrdinalIgnoreCase) >= 0)
                return rawJson;
            int openBrace = rawJson.IndexOf('{');
            if (openBrace < 0) return rawJson;
            string rest = rawJson.Substring(openBrace + 1);
            if (rest.TrimStart().StartsWith("}", StringComparison.Ordinal))
                return rawJson.Substring(0, openBrace + 1) + "\"timings_per_token\":true" + rest;
            return rawJson.Substring(0, openBrace + 1) + "\"timings_per_token\":true," + rest;
        }

        private void ParseSseBufferForTelemetry(StringBuilder sb, JavaScriptSerializer js)
        {
            string cur = sb.ToString();
            int lastNl = cur.LastIndexOf('\n');
            if (lastNl < 0) return;

            string complete = cur.Substring(0, lastNl);
            sb.Remove(0, lastNl + 1);

            string[] lines = complete.Split('\n');
            foreach (string rawLine in lines)
            {
                string line = rawLine.Trim();
                if (!line.StartsWith("data:", StringComparison.Ordinal)) continue;
                string data = line.Substring(5).Trim();
                if (string.IsNullOrEmpty(data) || data == "[DONE]") continue;

                Dictionary<string, object> root = js.DeserializeObject(data) as Dictionary<string, object>;
                if (root == null) continue;

                int deltaChars = 0;
                int approxTok = 0;
                object choicesObj;
                if (root.TryGetValue("choices", out choicesObj))
                {
                    object[] choices = choicesObj as object[];
                    if (choices != null && choices.Length > 0)
                    {
                        Dictionary<string, object> c0 = choices[0] as Dictionary<string, object>;
                        if (c0 != null)
                        {
                            object deltaObj;
                            Dictionary<string, object> delta = c0.TryGetValue("delta", out deltaObj) ? deltaObj as Dictionary<string, object> : null;
                            if (delta == null && c0.TryGetValue("message", out deltaObj))
                                delta = deltaObj as Dictionary<string, object>;
                            if (delta != null)
                            {
                                object contentVal;
                                if (delta.TryGetValue("content", out contentVal) && contentVal != null)
                                    deltaChars += Convert.ToString(contentVal).Length;
                                object reasonVal;
                                if (delta.TryGetValue("reasoning_content", out reasonVal) && reasonVal != null)
                                    deltaChars += Convert.ToString(reasonVal).Length;
                                if (deltaChars > 0)
                                    approxTok = Math.Max(1, (int)Math.Round(deltaChars / 2.8));
                            }
                        }
                    }
                }

                double predPerSec = 0;
                double promptPerSec = 0;
                int draftN = 0;
                int draftAcc = 0;
                int promptN = 0;
                int cacheN = -1;
                int predictedN = 0;
                object timingsObj;
                if (root.TryGetValue("timings", out timingsObj))
                {
                    Dictionary<string, object> tm = timingsObj as Dictionary<string, object>;
                    if (tm != null)
                    {
                        object v;
                        if (tm.TryGetValue("predicted_per_second", out v) && v != null)
                            double.TryParse(Convert.ToString(v), out predPerSec);
                        if (tm.TryGetValue("prompt_per_second", out v) && v != null)
                            double.TryParse(Convert.ToString(v), out promptPerSec);
                        if (tm.TryGetValue("draft_n", out v) && v != null)
                            int.TryParse(Convert.ToString(v), out draftN);
                        if (tm.TryGetValue("draft_n_accepted", out v) && v != null)
                            int.TryParse(Convert.ToString(v), out draftAcc);
                        if (tm.TryGetValue("prompt_n", out v) && v != null)
                            int.TryParse(Convert.ToString(v), out promptN);
                        if (tm.TryGetValue("cache_n", out v) && v != null)
                            int.TryParse(Convert.ToString(v), out cacheN);
                        if (tm.TryGetValue("predicted_n", out v) && v != null)
                            int.TryParse(Convert.ToString(v), out predictedN);
                    }
                }

                if (deltaChars > 0 || predPerSec > 0 || promptPerSec > 0 || draftN > 0 || promptN > 0 || cacheN >= 0)
                {
                    _turbo.NotifyStreamDelta(deltaChars, approxTok, predPerSec, promptPerSec, draftN, draftAcc, promptN, cacheN, predictedN);
                }
            }
        }

        public Dictionary<string, object> RunAutomatedBenchmark(string promptText, int maxTokens)
        {
            Stopwatch totalSw = Stopwatch.StartNew();
            string startErr;
            Stopwatch bootSw = Stopwatch.StartNew();
            if (!EnsureServerRunning(out startErr))
            {
                return new Dictionary<string, object>
                {
                    { "ok", false },
                    { "error", startErr }
                };
            }
            bootSw.Stop();

            JavaScriptSerializer js = new JavaScriptSerializer();
            string sysPrompt;
            using (var reader = new StreamReader(typeof(NanbeigeAiManager).Assembly.GetManifestResourceStream("scadInstructions.txt"), Encoding.UTF8))
                sysPrompt = reader.ReadToEnd();
            string[] variants = sysPrompt.Split(new[] { "---BRACKET---" }, StringSplitOptions.None);
            bool bracket = System.Text.RegularExpressions.Regex.IsMatch(promptText, @"(?i)支架|角码|bracket");
            sysPrompt = variants[0].Trim();
            string effectiveUserPrompt = (bracket && variants.Length > 1)
                ? ("[支架参考规范]\n" + variants[1].Trim() + "\n\n[建模需求]\n" + promptText)
                : promptText;

            Dictionary<string, object> reqPayload = new Dictionary<string, object>
            {
                { "model", "Nanbeige4.3-3B-Q4_K_M" },
                { "messages", new object[]
                    {
                        new Dictionary<string, object> { { "role", "system" }, { "content", sysPrompt } },
                        new Dictionary<string, object> { { "role", "user" }, { "content", effectiveUserPrompt } }
                    }
                },
                { "seed", 42 },
                { "temperature", 0.12 },
                { "top_p", 0.9 },
                { "min_p", 0.06 },
                { "repeat_penalty", 1.05 },
                { "max_tokens", maxTokens },
                { "stream", true },
                { "timings_per_token", true },
                { "chat_template_kwargs", new Dictionary<string, object> { { "enable_thinking", false } } }
            };

            HttpWebRequest upstream = (HttpWebRequest)WebRequest.Create("http://127.0.0.1:" + _serverPort + "/v1/chat/completions");
            upstream.Proxy = null;
            upstream.Method = "POST";
            upstream.ContentType = "application/json; charset=utf-8";
            upstream.Accept = "text/event-stream";
            if (!string.IsNullOrEmpty(_serverApiKey))
                upstream.Headers["Authorization"] = "Bearer " + _serverApiKey;
            upstream.Timeout = 240000;
            upstream.ReadWriteTimeout = 240000;

            byte[] bodyBytes = Encoding.UTF8.GetBytes(js.Serialize(reqPayload));
            upstream.ContentLength = bodyBytes.Length;

            TouchActivity();
            Interlocked.Increment(ref _activeInferences);
            _turbo.NotifyInferenceStarted();
            Stopwatch genSw = Stopwatch.StartNew();
            long ttftMs = 0;
            double peakSysCpu = 0;
            double peakAiRamMB = 0;
            int peakGpuPct = 0;
            long peakVramMB = 0;

            StringBuilder fullAnswer = new StringBuilder();
            StringBuilder sseBuf = new StringBuilder();
            Decoder decoder = Encoding.UTF8.GetDecoder();
            char[] chars = new char[4097];

            using (Stream reqStream = upstream.GetRequestStream())
            {
                reqStream.Write(bodyBytes, 0, bodyBytes.Length);
            }

            using (HttpWebResponse resp = (HttpWebResponse)upstream.GetResponse())
            using (Stream rs = resp.GetResponseStream())
            {
                byte[] buf = new byte[4096];
                int r;
                Stopwatch sampleSw = Stopwatch.StartNew();
                while ((r = rs.Read(buf, 0, buf.Length)) > 0)
                {
                    if (ttftMs == 0) ttftMs = genSw.ElapsedMilliseconds;
                    sseBuf.Append(chars, 0, decoder.GetChars(buf, 0, r, chars, 0));

                    // Extract text content + update telemetry
                    string cur = sseBuf.ToString();
                    int nl = cur.LastIndexOf('\n');
                    if (nl >= 0)
                    {
                        string complete = cur.Substring(0, nl);
                        StringBuilder copyForTelem = new StringBuilder(complete + "\n");
                        ParseSseBufferForTelemetry(copyForTelem, js);
                        sseBuf.Remove(0, nl + 1);

                        foreach (string rawLine in complete.Split('\n'))
                        {
                            string line = rawLine.Trim();
                            if (!line.StartsWith("data:", StringComparison.Ordinal)) continue;
                            string d = line.Substring(5).Trim();
                            if (string.IsNullOrEmpty(d) || d == "[DONE]") continue;
                            Dictionary<string, object> obj = js.DeserializeObject(d) as Dictionary<string, object>;
                            if (obj == null) continue;
                            object chObj;
                            if (obj.TryGetValue("choices", out chObj))
                            {
                                object[] arr = chObj as object[];
                                if (arr != null && arr.Length > 0)
                                {
                                    Dictionary<string, object> c0 = arr[0] as Dictionary<string, object>;
                                    if (c0 != null)
                                    {
                                        object dObj;
                                        Dictionary<string, object> dl = c0.TryGetValue("delta", out dObj) ? dObj as Dictionary<string, object> : null;
                                        if (dl != null)
                                        {
                                            object cv;
                                            if (dl.TryGetValue("content", out cv) && cv != null)
                                                fullAnswer.Append(Convert.ToString(cv));
                                        }
                                    }
                                }
                            }
                        }
                    }

                    if (sampleSw.ElapsedMilliseconds >= 350)
                    {
                        sampleSw.Restart();
                        Dictionary<string, object> snap = GetTelemetryPayload();
                        double sc = Convert.ToDouble(snap["systemCpuPercent"]);
                        double ar = Convert.ToDouble(snap["aiRamMB"]);
                        int gu = Convert.ToInt32(snap["gpuUtilPercent"]);
                        long gv = Convert.ToInt64(snap["gpuVramUsedMB"]);
                        if (sc > peakSysCpu) peakSysCpu = sc;
                        if (ar > peakAiRamMB) peakAiRamMB = ar;
                        if (gu > peakGpuPct) peakGpuPct = gu;
                        if (gv > peakVramMB) peakVramMB = gv;
                    }
                }
            }

            genSw.Stop();
            Interlocked.Decrement(ref _activeInferences);
            _turbo.NotifyInferenceFinished();
            Dictionary<string, object> finalTelem = GetTelemetryPayload();
            if (Convert.ToDouble(finalTelem["systemCpuPercent"]) > peakSysCpu) peakSysCpu = Convert.ToDouble(finalTelem["systemCpuPercent"]);
            if (Convert.ToDouble(finalTelem["aiRamMB"]) > peakAiRamMB) peakAiRamMB = Convert.ToDouble(finalTelem["aiRamMB"]);
            if (Convert.ToInt32(finalTelem["gpuUtilPercent"]) > peakGpuPct) peakGpuPct = Convert.ToInt32(finalTelem["gpuUtilPercent"]);
            if (Convert.ToInt64(finalTelem["gpuVramUsedMB"]) > peakVramMB) peakVramMB = Convert.ToInt64(finalTelem["gpuVramUsedMB"]);

            string savedPlanSummary = _activeRunSummary;
            string rawText = fullAnswer.ToString();
            string scadCode = ExtractScadBlockSimple(rawText);
            bool compileOk = false;
            int stlBytes = 0;
            int repairRounds = 0;
            string compileLog = "";
            byte[] outStl = null;
            if (!string.IsNullOrEmpty(scadCode))
            {
                ExportResult exp = new OpenScadEngine().RenderWorkspace(scadCode, new List<KeyValuePair<string, string>>(), "stl", out outStl, null);
                compileLog = exp.Log ?? "";
                compileOk = IsVerifiedSolid(exp, outStl);
                stlBytes = outStl != null ? outStl.Length : 0;

                // Automatic 1-round compiler error feedback self-repair (mirrors frontend generateScadCode)
                if (!compileOk)
                {
                    repairRounds = 1;
                    Dictionary<string, object> fixReq = new Dictionary<string, object>
                    {
                        { "model", "Nanbeige4.3-3B-Q4_K_M" },
                        { "messages", new object[]
                            {
                                new Dictionary<string, object> { { "role", "system" }, { "content", sysPrompt } },
                                new Dictionary<string, object> { { "role", "user" }, { "content", promptText } },
                                new Dictionary<string, object> { { "role", "assistant" }, { "content", "```openscad\n" + scadCode + "\n```" } },
                                new Dictionary<string, object> { { "role", "user" }, { "content", "OpenSCAD 编译报错：\n" + compileLog + "\n请修复上述语法或几何错误，直接输出完整可编译的 ```openscad 代码块。" } }
                            }
                        },
                        { "seed", 43 },
                        { "temperature", 0.15 },
                        { "max_tokens", maxTokens },
                        { "stream", false },
                        { "chat_template_kwargs", new Dictionary<string, object> { { "enable_thinking", false } } }
                    };
                    try
                    {
                        if (!IsServerProcessAlive())
                        {
                            string restartErr;
                            if (!EnsureServerRunning(out restartErr))
                                throw new InvalidOperationException(restartErr ?? "AI 服务未能重新启动");
                        }
                        HttpWebRequest fixUp = (HttpWebRequest)WebRequest.Create("http://127.0.0.1:" + _serverPort + "/v1/chat/completions");
                        fixUp.Proxy = null;
                        fixUp.Method = "POST";
                        if (!string.IsNullOrEmpty(_serverApiKey))
                            fixUp.Headers["Authorization"] = "Bearer " + _serverApiKey;
                        fixUp.ReadWriteTimeout = 300000;
                        fixUp.ContentType = "application/json; charset=utf-8";
                        fixUp.Timeout = 180000;
                        byte[] fixBytes = Encoding.UTF8.GetBytes(js.Serialize(fixReq));
                        fixUp.ContentLength = fixBytes.Length;
                        using (Stream fs = fixUp.GetRequestStream()) { fs.Write(fixBytes, 0, fixBytes.Length); }
                        using (HttpWebResponse fixResp = (HttpWebResponse)fixUp.GetResponse())
                        using (StreamReader sr = new StreamReader(fixResp.GetResponseStream(), Encoding.UTF8))
                        {
                            Dictionary<string, object> fixObj = js.DeserializeObject(sr.ReadToEnd()) as Dictionary<string, object>;
                            if (fixObj != null && fixObj.ContainsKey("choices"))
                            {
                                System.Collections.IList ch = fixObj["choices"] as System.Collections.IList;
                                if (ch != null && ch.Count > 0)
                                {
                                    Dictionary<string, object> c0 = ch[0] as Dictionary<string, object>;
                                    Dictionary<string, object> msg = (c0 != null && c0.ContainsKey("message")) ? c0["message"] as Dictionary<string, object> : null;
                                    if (msg != null && msg.ContainsKey("content"))
                                    {
                                        string fixedCode = ExtractScadBlockSimple(Convert.ToString(msg["content"]));
                                        if (!string.IsNullOrEmpty(fixedCode))
                                        {
                                            scadCode = fixedCode;
                                            ExportResult exp2 = new OpenScadEngine().RenderWorkspace(scadCode, new List<KeyValuePair<string, string>>(), "stl", out outStl, null);
                                            compileLog = exp2.Log ?? "";
                                            compileOk = IsVerifiedSolid(exp2, outStl);
                                            stlBytes = outStl != null ? outStl.Length : 0;
                                        }
                                    }
                                }
                            }
                        }
                    }
                    catch (Exception ex) { compileLog += "\n自动修复失败：" + ex.Message; }
                }
            }
            else compileLog = "未提取到 OpenSCAD 代码";
            totalSw.Stop();

            return new Dictionary<string, object>
            {
                { "ok", compileOk },
                { "prompt", promptText },
                { "code", scadCode },
                { "triangles", compileOk ? BitConverter.ToUInt32(outStl, 80) : 0U },
                { "machineName", Environment.MachineName },
                { "bootMs", bootSw.ElapsedMilliseconds },
                { "ttftMs", ttftMs },
                { "genMs", genSw.ElapsedMilliseconds },
                { "totalMs", totalSw.ElapsedMilliseconds },
                { "activePlan", !string.IsNullOrEmpty(_activeRunSummary) ? _activeRunSummary : savedPlanSummary },
                { "hardware", GetStatusPayload()["hardware"] },
                { "turbo", GetStatusPayload()["turbo"] },
                { "inference", finalTelem["inference"] },
                { "peakResources", new Dictionary<string, object>
                    {
                        { "peakSystemCpuPercent", peakSysCpu },
                        { "peakAiRamMB", peakAiRamMB },
                        { "ramUsedMB", finalTelem["ramUsedMB"] },
                        { "ramTotalMB", finalTelem["ramTotalMB"] },
                        { "peakGpuUtilPercent", peakGpuPct },
                        { "peakGpuVramUsedMB", peakVramMB },
                        { "gpuTelemetryAvailable", finalTelem["gpuTelemetryAvailable"] }
                    }
                },
                { "compileVerified", compileOk },
                { "repairRounds", repairRounds },
                { "compileLog", compileLog },
                { "stlBytes", stlBytes },
                { "codeLength", scadCode.Length }
            };
        }

        internal static bool IsVerifiedSolid(ExportResult result, byte[] stl)
        {
            if (!result.Ok || stl == null || stl.Length <= 84) return false;
            uint facets = BitConverter.ToUInt32(stl, 80);
            return facets > 0 && stl.LongLength == 84L + 50L * facets &&
                   !System.Text.RegularExpressions.Regex.IsMatch(result.Log,
                       @"\b(ERROR:|WARNING:\s*(?:Ignoring unknown|variable .+? not specified as parameter|Can't open|undefined operation|Unable to convert|Object may not be a valid))",
                       System.Text.RegularExpressions.RegexOptions.IgnoreCase);
        }

        private static string ExtractScadBlockSimple(string text)
        {
            if (string.IsNullOrEmpty(text)) return "";
            string clean = text;
            int thinkEnd = clean.LastIndexOf("</think>", StringComparison.OrdinalIgnoreCase);
            if (thinkEnd >= 0)
            {
                clean = clean.Substring(thinkEnd + 8);
            }
            int startFence = clean.IndexOf("```openscad", StringComparison.OrdinalIgnoreCase);
            if (startFence < 0) startFence = clean.IndexOf("```scad", StringComparison.OrdinalIgnoreCase);
            if (startFence < 0) startFence = clean.IndexOf("```", StringComparison.Ordinal);
            string code = clean.Trim();
            if (startFence >= 0)
            {
                int nl = clean.IndexOf('\n', startFence);
                if (nl >= 0)
                {
                    int endFence = clean.IndexOf("```", nl + 1, StringComparison.Ordinal);
                    code = endFence > nl
                        ? clean.Substring(nl + 1, endFence - nl - 1).Trim()
                        : clean.Substring(nl + 1).Trim();
                }
            }
            // Sanitize Python-style # comment lines into // comments
            string[] rawLines = code.Split('\n');
            for (int i = 0; i < rawLines.Length; i++)
            {
                string trimmedLine = rawLines[i].TrimStart();
                if (trimmedLine.StartsWith("#", StringComparison.Ordinal) &&
                    !System.Text.RegularExpressions.Regex.IsMatch(trimmedLine, @"^#\s*(?:cube|cylinder|sphere|translate|rotate|scale|union|difference|hull|[A-Za-z_]\w*\s*\()"))
                {
                    int hashIdx = rawLines[i].IndexOf('#');
                    rawLines[i] = rawLines[i].Substring(0, hashIdx) + "//" + rawLines[i].Substring(hashIdx + 1);
                }
                rawLines[i] = System.Text.RegularExpressions.Regex.Replace(rawLines[i], @"^(\s*)(?:const|var|let|float|double|int)\s+([A-Za-z_]\w*\s*=)", "$1$2");
                rawLines[i] = System.Text.RegularExpressions.Regex.Replace(rawLines[i], @"^(\s*\$fn\s*=\s*\d+(?:\.\d+)?)\s*(\/\/.*)?$", "$1;$2");
                rawLines[i] = System.Text.RegularExpressions.Regex.Replace(rawLines[i], @"^(\s*center\s*=\s*(?:true|false))\s*(\/\/.*)?$", "$1;$2");
            }
            code = string.Join("\n", rawLines);

            System.Text.RegularExpressions.Match modMatch = System.Text.RegularExpressions.Regex.Match(
                code,
                @"(?:^|\n)\s*module\s+([A-Za-z_]\w*)\s*\(");
            if (modMatch.Success)
            {
                string firstMod = modMatch.Groups[1].Value;
                int lastBrace = code.LastIndexOf('}');
                string tail = lastBrace >= 0 ? code.Substring(lastBrace + 1) : "";
                if (!System.Text.RegularExpressions.Regex.IsMatch(tail, @"\b[A-Za-z_]\w*\s*\("))
                {
                    code = code + "\n\n" + firstMod + "();\n";
                }
            }
            return code;
        }

        private static string EnsureAsciiFilePath(string filePath, string tag)
        {
            if (string.IsNullOrEmpty(filePath) || PortablePaths.IsAsciiPath(filePath))
                return filePath;
            try
            {
                string dir = Path.GetDirectoryName(filePath);
                string name = Path.GetFileName(filePath);
                if (string.IsNullOrEmpty(dir) || string.IsNullOrEmpty(name)) return filePath;
                if (!PortablePaths.IsAsciiPath(name)) return filePath;
                string aliasDir = PortablePaths.EnsureAsciiDirectoryAlias(dir, tag);
                string candidate = Path.Combine(aliasDir, name);
                if (File.Exists(candidate)) return candidate;
            }
            catch { }
            return filePath;
        }

        private static string ComputePrefixHash8(string text)
        {
            using (SHA256 sha = SHA256.Create())
            {
                byte[] hash = sha.ComputeHash(Encoding.UTF8.GetBytes(text ?? ""));
                StringBuilder sb = new StringBuilder(8);
                for (int i = 0; i < 4; i++)
                    sb.Append(hash[i].ToString("x2"));
                return sb.ToString();
            }
        }

        private bool TryPostSlotAction(int port, string apiKey, string action, string slotFileName)
        {
            if (port <= 0 || string.IsNullOrEmpty(slotFileName)) return false;
            try
            {
                HttpWebRequest req = (HttpWebRequest)WebRequest.Create("http://127.0.0.1:" + port + "/slots/0?action=" + action);
                req.Proxy = null;
                req.Method = "POST";
                req.ContentType = "application/json; charset=utf-8";
                req.Timeout = 15000;
                req.ReadWriteTimeout = 15000;
                if (!string.IsNullOrEmpty(apiKey))
                    req.Headers["Authorization"] = "Bearer " + apiKey;
                JavaScriptSerializer js = new JavaScriptSerializer();
                byte[] body = Encoding.UTF8.GetBytes(js.Serialize(new Dictionary<string, object> { { "filename", slotFileName } }));
                req.ContentLength = body.Length;
                using (Stream rs = req.GetRequestStream())
                    rs.Write(body, 0, body.Length);
                using (HttpWebResponse resp = (HttpWebResponse)req.GetResponse())
                {
                    return (int)resp.StatusCode >= 200 && (int)resp.StatusCode < 300;
                }
            }
            catch
            {
                return false;
            }
        }

        public Dictionary<string, object> WarmupSystemPrefixAsync(string systemPrompt, bool waitForCompletion = false)
        {
            if (AppInfo.SafeModeActive || !AppInfo.ProbeOs().LocalAiCompatible)
            {
                return new Dictionary<string, object> { { "ok", true }, { "status", "skipped" }, { "reason", "safe-or-incompatible" } };
            }
            string llamaExe = ResolveLlamaServerExe();
            string modelPath = ResolveModelPath();
            if (!File.Exists(llamaExe) || !IsValidGgufFile(modelPath))
            {
                return new Dictionary<string, object> { { "ok", true }, { "status", "skipped" }, { "reason", "model-not-ready" } };
            }
            string memReject;
            if (!MemoryGovernor.CanStartLocalAi(new FileInfo(modelPath).Length, out memReject))
            {
                return new Dictionary<string, object> { { "ok", true }, { "status", "skipped" }, { "reason", "memory-governor" } };
            }

            string effectiveSys = (systemPrompt ?? "").Trim();
            string hash8 = ComputePrefixHash8(effectiveSys + "|" + Path.GetFileName(modelPath));
            string slotFile = "aiscad_sys_" + hash8 + ".bin";

            if (IsServerProcessAlive() && string.Equals(_warmedPrefixKey, _serverPort + ":" + hash8, StringComparison.Ordinal))
            {
                TouchActivity();
                return new Dictionary<string, object>
                {
                    { "ok", true },
                    { "status", "already_warm" },
                    { "serverPort", _serverPort },
                    { "slotFile", slotFile }
                };
            }

            if (Interlocked.CompareExchange(ref _activeInferences, 0, 0) > 0)
            {
                return new Dictionary<string, object> { { "ok", true }, { "status", "busy_inferring" } };
            }
            if (Interlocked.CompareExchange(ref _warmupInFlight, 1, 0) != 0)
            {
                return new Dictionary<string, object> { { "ok", true }, { "status", "warming" } };
            }

            string syncOutcome = "queued";
            WaitCallback worker = delegate
            {
                try
                {
                    string startErr;
                    if (!EnsureServerRunning(out startErr))
                    {
                        syncOutcome = "start_failed";
                        return;
                    }
                    int port = _serverPort;
                    string apiKey = _serverApiKey;
                    AiTurboPlan plan = _activePlan;
                    if (string.Equals(_warmedPrefixKey, port + ":" + hash8, StringComparison.Ordinal))
                    {
                        syncOutcome = "already_warm";
                        return;
                    }
                    if (Interlocked.CompareExchange(ref _activeInferences, 0, 0) > 0)
                    {
                        syncOutcome = "busy_inferring";
                        return;
                    }

                    Interlocked.Increment(ref _activeInferences);
                    try
                    {
                        TouchActivity();
                        string slotDir = plan != null ? plan.SlotSavePath : "";
                        bool restored = false;
                        if (!string.IsNullOrEmpty(slotDir) && File.Exists(Path.Combine(slotDir, slotFile)))
                        {
                            restored = TryPostSlotAction(port, apiKey, "restore", slotFile);
                        }
                        if (restored)
                        {
                            _warmedPrefixKey = port + ":" + hash8;
                            syncOutcome = "restored_slot";
                            return;
                        }

                        if (!string.IsNullOrEmpty(effectiveSys))
                        {
                            JavaScriptSerializer js = new JavaScriptSerializer();
                            Dictionary<string, object> prefillReq = new Dictionary<string, object>
                            {
                                { "model", "Nanbeige4.3-3B-Q4_K_M" },
                                { "messages", new object[]
                                    {
                                        new Dictionary<string, object> { { "role", "system" }, { "content", effectiveSys } },
                                        new Dictionary<string, object> { { "role", "user" }, { "content", "cube(1);" } }
                                    }
                                },
                                { "max_tokens", 1 },
                                { "temperature", 0.0 },
                                { "cache_prompt", true },
                                { "stream", false },
                                { "chat_template_kwargs", new Dictionary<string, object> { { "enable_thinking", false } } }
                            };
                            HttpWebRequest req = (HttpWebRequest)WebRequest.Create("http://127.0.0.1:" + port + "/v1/chat/completions");
                            req.Proxy = null;
                            req.Method = "POST";
                            req.ContentType = "application/json; charset=utf-8";
                            req.Timeout = 45000;
                            req.ReadWriteTimeout = 45000;
                            if (!string.IsNullOrEmpty(apiKey))
                                req.Headers["Authorization"] = "Bearer " + apiKey;
                            byte[] payload = Encoding.UTF8.GetBytes(js.Serialize(prefillReq));
                            req.ContentLength = payload.Length;
                            using (Stream rs = req.GetRequestStream())
                                rs.Write(payload, 0, payload.Length);
                            using (HttpWebResponse resp = (HttpWebResponse)req.GetResponse())
                            using (Stream rStream = resp.GetResponseStream())
                            using (StreamReader sr = new StreamReader(rStream, Encoding.UTF8))
                            {
                                sr.ReadToEnd();
                            }

                            if (!string.IsNullOrEmpty(slotDir))
                            {
                                TryPostSlotAction(port, apiKey, "save", slotFile);
                            }
                            _warmedPrefixKey = port + ":" + hash8;
                            syncOutcome = "prefilled";
                        }
                        else
                        {
                            syncOutcome = "server_ready";
                        }
                    }
                    catch
                    {
                        syncOutcome = "warmup_error";
                    }
                    finally
                    {
                        Interlocked.Decrement(ref _activeInferences);
                        TouchActivity();
                    }
                }
                finally
                {
                    Interlocked.Exchange(ref _warmupInFlight, 0);
                }
            };

            if (waitForCompletion)
            {
                worker(null);
                return new Dictionary<string, object>
                {
                    { "ok", true },
                    { "status", syncOutcome },
                    { "serverPort", _serverPort },
                    { "slotFile", slotFile }
                };
            }

            ThreadPool.QueueUserWorkItem(worker);
            return new Dictionary<string, object>
            {
                { "ok", true },
                { "status", "queued" },
                { "slotFile", slotFile }
            };
        }

        public void StopServer()
        {
            lock (_procLock)
            {
                StopServerLocked();
            }
        }

        private void StopServerLocked()
        {
            Process proc = _serverProcess;
            _serverProcess = null;
            _activePlan = null;
            _serverApiKey = "";
            _warmedPrefixKey = "";
            _serverState = "stopped";
            _activeRunSummary = "";
            if (proc == null) return;
            try { if (!proc.HasExited) proc.Kill(); } catch { }
            try { proc.Dispose(); } catch { }
        }

        private AiPersistentSettings LoadSettings()
        {
            try
            {
                if (File.Exists(SettingsPath))
                {
                    JavaScriptSerializer js = new JavaScriptSerializer();
                    Dictionary<string, object> d = js.DeserializeObject(File.ReadAllText(SettingsPath, Encoding.UTF8)) as Dictionary<string, object>;
                    if (d != null)
                    {
                        AiPersistentSettings s = new AiPersistentSettings();
                        object v;
                        if (d.TryGetValue("CustomModelPath", out v) && v != null) s.CustomModelPath = Convert.ToString(v);
                        if (d.TryGetValue("PreferredSourceId", out v) && v != null) s.PreferredSourceId = Convert.ToString(v);
                        if (d.TryGetValue("CustomSourceUrl", out v) && v != null) s.CustomSourceUrl = Convert.ToString(v);
                        if (d.TryGetValue("TuningMode", out v) && v != null) s.TuningMode = Convert.ToString(v);
                        if (d.TryGetValue("SpeculativeMode", out v) && v != null) s.SpeculativeMode = Convert.ToString(v);
                        if (d.TryGetValue("CustomGpuLayers", out v) && v != null) int.TryParse(Convert.ToString(v), out s.CustomGpuLayers);
                        if (d.TryGetValue("CustomCtxSize", out v) && v != null) int.TryParse(Convert.ToString(v), out s.CustomCtxSize);
                        if (d.TryGetValue("CustomThreads", out v) && v != null) int.TryParse(Convert.ToString(v), out s.CustomThreads);
                        return s;
                    }
                }
            }
            catch { }
            return new AiPersistentSettings();
        }

        private void SaveSettings()
        {
            try
            {
                JavaScriptSerializer js = new JavaScriptSerializer();
                Dictionary<string, object> d = new Dictionary<string, object>
                {
                    { "CustomModelPath", _settings.CustomModelPath ?? "" },
                    { "PreferredSourceId", _settings.PreferredSourceId ?? "auto" },
                    { "CustomSourceUrl", _settings.CustomSourceUrl ?? "" },
                    { "TuningMode", _settings.TuningMode ?? "auto" },
                    { "SpeculativeMode", _settings.SpeculativeMode ?? "auto" },
                    { "CustomGpuLayers", _settings.CustomGpuLayers },
                    { "CustomCtxSize", _settings.CustomCtxSize },
                    { "CustomThreads", _settings.CustomThreads }
                };
                SafeFile.WriteAllText(SettingsPath, js.Serialize(d), Encoding.UTF8);
            }
            catch { }
        }

        private static bool IsNetworkOrSharedPath(string path)
        {
            try
            {
                if (string.IsNullOrEmpty(path)) return false;
                if (path.StartsWith(@"\\")) return true;
                string root = Path.GetPathRoot(Path.GetFullPath(path));
                if (!string.IsNullOrEmpty(root))
                {
                    DriveInfo di = new DriveInfo(root);
                    if (di.DriveType == DriveType.Network) return true;
                }
            }
            catch { }
            return false;
        }

        private static int AllocateLoopbackPort()
        {
            TcpListener listener = new TcpListener(IPAddress.Loopback, 0);
            listener.Start();
            int port = ((IPEndPoint)listener.LocalEndpoint).Port;
            listener.Stop();
            return port;
        }

        private static string QuoteArg(string arg)
        {
            if (string.IsNullOrEmpty(arg)) return "\"\"";
            return "\"" + arg.Replace("\"", "\\\"") + "\"";
        }

        public void Dispose()
        {
            try { if (_idleUnloadTimer != null) _idleUnloadTimer.Dispose(); } catch { }
            PauseDownload();
            StopServer();
        }
    }
}
