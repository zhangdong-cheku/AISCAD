using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;

namespace OpenScadGreen
{
    internal sealed class AiTurboPlan
    {
        public string TierCode = "cpu-turbo";
        public string TierBadge = "CPU 多核极速加速";
        public string SpecMode = "none"; // dflash2 | ngram | none
        public string SpecLabel = "标准解码";
        public string DraftModelPath = "";
        public int DraftMaxTokens = 7;
        public int GpuLayers;
        public int DraftGpuLayers;
        public int CtxSize = 8192;
        public int DecodeThreads = 4;
        public int BatchThreads = 4;
        public int BatchSize = 512;
        public int UbatchSize = 256;
        public bool FlashAttn = true;
        public string KvCacheType = "q8_0";
        public int CacheReuseTokens = 64;
        public int ReasoningBudget = 960;
        public string SlotSavePath = "";
        public bool IsSharedStorage;
        public List<string> OptimizationTags = new List<string>();
        public List<string> ServerArgs = new List<string>();

        public string BuildActiveSummary()
        {
            string accel = GpuLayers >= 99
                ? "GPU 全量卸载"
                : (GpuLayers > 0 ? ("GPU+CPU 混合(-ngl " + GpuLayers + ")") : "CPU 多核极速");
            return string.Format(
                "{0} · {1} · -t {2}/-tb {3} · -c {4} · KV {5}",
                accel,
                SpecLabel,
                DecodeThreads,
                BatchThreads,
                CtxSize,
                KvCacheType);
        }
    }

    internal sealed class AiLiveInferenceMetrics
    {
        public bool Active;
        public long StartTickMs;
        public long FirstTokenTickMs;
        public long LastTokenTickMs;
        public int ChunkEvents;
        public int EstimatedTokens;
        public int GeneratedChars;
        public double ServerPromptPerSec;
        public double LastMeasuredPromptPerSec;
        public double ServerPredictedPerSec;
        public double InstantTokPerSec;
        public double AvgTokPerSec;
        public double PeakTokPerSec;
        public double CharsPerSec;
        public int DraftProposed;
        public int DraftAccepted;
        public int PromptTokens;
        public int CachedTokens;
        public int PredictedTokens;
    }

    internal sealed class AiTurboAccelerator
    {
        public const string CanonicalDraftFileName = "Nanbeige4.3-3B-Dflash2-Q4_K_M.gguf";
        public const long ExpectedDraftBytes = 513918176L;
        public const long MinValidDraftBytes = 400000000L;

        public static readonly AiMirrorSource[] DraftWeightSources = new[]
        {
            new AiMirrorSource
            {
                Id = "modelscope",
                Name = "魔搭社区 ModelScope（DFlash2 加速权重）",
                Region = "CN",
                Url = "https://modelscope.cn/models/Nanbeige/Nanbeige4.3-3B-Dflash2-GGUF/resolve/master/Nanbeige4.3-3B-Dflash2-Q4_K_M.gguf"
            },
            new AiMirrorSource
            {
                Id = "hf-mirror",
                Name = "HF-Mirror（DFlash2 国内镜像）",
                Region = "CN",
                Url = "https://hf-mirror.com/Nanbeige/Nanbeige4.3-3B-Dflash2-GGUF/resolve/main/Nanbeige4.3-3B-Dflash2-Q4_K_M.gguf"
            },
            new AiMirrorSource
            {
                Id = "huggingface",
                Name = "Hugging Face（DFlash2 官方源）",
                Region = "GLOBAL",
                Url = "https://huggingface.co/Nanbeige/Nanbeige4.3-3B-Dflash2-GGUF/resolve/main/Nanbeige4.3-3B-Dflash2-Q4_K_M.gguf"
            }
        };

        [StructLayout(LayoutKind.Sequential)]
        private struct FILETIME
        {
            public uint dwLowDateTime;
            public uint dwHighDateTime;
        }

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

        [StructLayout(LayoutKind.Sequential)]
        private struct NvmlUtilization
        {
            public uint gpu;
            public uint memory;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct NvmlMemory
        {
            public ulong total;
            public ulong free;
            public ulong used;
        }

        [DllImport("kernel32.dll", SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool GetSystemTimes(out FILETIME lpIdleTime, out FILETIME lpKernelTime, out FILETIME lpUserTime);

        [DllImport("kernel32.dll", CharSet = CharSet.Auto, SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool GlobalMemoryStatusEx([In, Out] MEMORYSTATUSEX lpBuffer);

        [DllImport("nvml.dll", EntryPoint = "nvmlInit_v2", CallingConvention = CallingConvention.Cdecl)]
        private static extern int NvmlInit();

        [DllImport("nvml.dll", EntryPoint = "nvmlDeviceGetHandleByIndex_v2", CallingConvention = CallingConvention.Cdecl)]
        private static extern int NvmlDeviceGetHandleByIndex(uint index, out IntPtr device);

        [DllImport("nvml.dll", EntryPoint = "nvmlDeviceGetUtilizationRates", CallingConvention = CallingConvention.Cdecl)]
        private static extern int NvmlDeviceGetUtilizationRates(IntPtr device, out NvmlUtilization utilization);

        [DllImport("nvml.dll", EntryPoint = "nvmlDeviceGetMemoryInfo", CallingConvention = CallingConvention.Cdecl)]
        private static extern int NvmlDeviceGetMemoryInfo(IntPtr device, out NvmlMemory memory);

        [DllImport("nvml.dll", EntryPoint = "nvmlDeviceGetTemperature", CallingConvention = CallingConvention.Cdecl)]
        private static extern int NvmlDeviceGetTemperature(IntPtr device, int sensorType, out uint temp);

        private readonly object _telemetryLock = new object();
        private ulong _prevSysIdle;
        private ulong _prevSysTotal;
        private double _cachedSysCpuPct;

        private int _prevProcPid;
        private TimeSpan _prevProcCpuTime;
        private long _prevProcSampleMs;
        private double _cachedProcCpuPct;
        private double _cachedProcRamMB;

        private long _lastHardwareSampleMs;
        private long _cachedRamUsedMB;
        private long _cachedRamTotalMB;
        private int _cachedRamPct;

        private bool _nvmlProbed;
        private bool _nvmlAvailable;
        private IntPtr _nvmlDevice = IntPtr.Zero;
        private int _cachedGpuUtilPct;
        private long _cachedGpuVramUsedMB;
        private long _cachedGpuVramTotalMB;
        private int _cachedGpuTempC;

        private readonly Stopwatch _clock = Stopwatch.StartNew();
        private readonly AiLiveInferenceMetrics _live = new AiLiveInferenceMetrics();
        private long _windowChars;
        private long _windowTokens;
        private long _windowStartMs;

        public AiTurboAccelerator()
        {
            InitCpuBaseline();
            InitNvmlOnce();
        }

        private static ulong FileTimeToUInt64(FILETIME ft)
        {
            return (((ulong)ft.dwHighDateTime) << 32) | ft.dwLowDateTime;
        }

        private void InitCpuBaseline()
        {
            try
            {
                FILETIME idle, kernel, user;
                if (GetSystemTimes(out idle, out kernel, out user))
                {
                    _prevSysIdle = FileTimeToUInt64(idle);
                    _prevSysTotal = FileTimeToUInt64(kernel) + FileTimeToUInt64(user);
                }
            }
            catch { }
        }

        private void InitNvmlOnce()
        {
            if (_nvmlProbed) return;
            _nvmlProbed = true;
            try
            {
                string nvmlPath = Path.Combine(Environment.SystemDirectory, "nvml.dll");
                if (!File.Exists(nvmlPath)) return;
                if (NvmlInit() == 0)
                {
                    IntPtr dev;
                    if (NvmlDeviceGetHandleByIndex(0, out dev) == 0 && dev != IntPtr.Zero)
                    {
                        _nvmlDevice = dev;
                        _nvmlAvailable = true;
                    }
                }
            }
            catch
            {
                _nvmlAvailable = false;
            }
        }

        public static bool IsValidDraftGguf(string path)
        {
            try
            {
                if (string.IsNullOrEmpty(path) || !File.Exists(path)) return false;
                FileInfo fi = new FileInfo(path);
                if (fi.Length < MinValidDraftBytes) return false;
                using (FileStream fs = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite))
                {
                    byte[] magic = new byte[4];
                    if (fs.Read(magic, 0, 4) != 4) return false;
                    return magic[0] == 0x47 && magic[1] == 0x47 && magic[2] == 0x55 && magic[3] == 0x46;
                }
            }
            catch
            {
                return false;
            }
        }

        public static int ComputeReasoningBudget(int ngl, int ctx, bool hasAvx2)
        {
            int budget = ngl >= 99
                ? (ctx >= 16384 ? 1280 : 1024)
                : (ngl > 0 ? 896 : (hasAvx2 ? 960 : 0));
            return budget <= 0 ? 0 : Math.Min(budget, Math.Max(384, ctx / 3));
        }

        public double GetLastPromptTokPerSec()
        {
            lock (_telemetryLock)
            {
                return _live.LastMeasuredPromptPerSec;
            }
        }

        public static AiTurboPlan BuildOptimalPlan(
            AiHardwareProfile hw,
            AiPersistentSettings cfg,
            int ngl,
            int ctx,
            int decodeThreads,
            int port,
            string mainModelPath,
            string draftModelPath,
            bool isSharedStorage,
            string forcedSpecMode)
        {
            AiTurboPlan plan = new AiTurboPlan();
            plan.GpuLayers = ngl;
            plan.CtxSize = ctx;
            plan.DecodeThreads = Math.Max(1, decodeThreads);
            plan.IsSharedStorage = isSharedStorage;

            // Batch/prefill threads benefit from SMT hyperthreads; on non-AVX2 virtualized CPUs cap to 8 P-cores to prevent Hyper-V NEM barrier contention
            if (ngl <= 0 && !hw.HasAvx2)
            {
                plan.DecodeThreads = Math.Min(plan.DecodeThreads, 8);
                plan.BatchThreads = Math.Max(plan.DecodeThreads, Math.Min(hw.LogicalCores, 8));
            }
            else
            {
                plan.BatchThreads = ngl >= 99
                    ? Math.Max(plan.DecodeThreads, Math.Min(hw.LogicalCores, 12))
                    : Math.Max(plan.DecodeThreads, Math.Min(hw.LogicalCores, 20));
            }

            plan.BatchSize = ngl >= 99 ? 2048 : (ngl > 0 ? 1024 : (hw.HasAvx2 ? 1024 : 512));
            plan.UbatchSize = ngl >= 99 ? 1024 : (ngl > 0 ? 512 : (hw.HasAvx2 ? 512 : 256));
            bool limited = hw.AvailRamMB < 4096 || hw.TotalRamMB < 6000 || hw.LogicalCores <= 4;
            if (ngl == 0 && hw.LogicalCores <= 8 && (cfg == null || cfg.TuningMode != "custom"))
            {
                // Leave one logical core for the CAD viewport.
                int available = Math.Max(1, hw.LogicalCores - 1);
                plan.DecodeThreads = Math.Min(plan.DecodeThreads, available);
                plan.BatchThreads = Math.Min(plan.BatchThreads, available);
            }
            if (limited || ctx <= 4096)
            {
                plan.BatchSize = Math.Min(256, plan.BatchSize);
                plan.UbatchSize = Math.Min(128, plan.UbatchSize);
            }
            plan.FlashAttn = ngl > 0 || hw.HasAvx2;
            // Vulkan FlashAttention coopmat shaders achieve ~1000 tok/s prefill (46ms TTFT) with f16 KV on GPU; q8_0 is optimal on CPU/hybrid
            plan.KvCacheType = (ngl >= 99 && hw.GpuVramMB >= 7500) ? "f16" : "q8_0";

            plan.ReasoningBudget = ComputeReasoningBudget(ngl, ctx, hw.HasAvx2);
            try
            {
                string rawSlotsDir = Path.Combine(PortablePaths.VolatileDataDir, "kv-slots");
                Directory.CreateDirectory(rawSlotsDir);
                plan.SlotSavePath = PortablePaths.EnsureAsciiDirectoryAlias(rawSlotsDir, "kvslots");
            }
            catch
            {
                plan.SlotSavePath = "";
            }

            bool draftReady = IsValidDraftGguf(draftModelPath);
            string requestedSpec = string.IsNullOrEmpty(forcedSpecMode)
                ? (cfg != null && !string.IsNullOrEmpty(cfg.SpeculativeMode) ? cfg.SpeculativeMode : "auto")
                : forcedSpecMode;

            if (string.Equals(requestedSpec, "none", StringComparison.OrdinalIgnoreCase))
            {
                plan.SpecMode = "none";
                plan.SpecLabel = ngl >= 99 ? "全显存直通极速解码" : "直通解码";
            }
            else if (string.Equals(requestedSpec, "dflash2", StringComparison.OrdinalIgnoreCase) && draftReady)
            {
                plan.SpecMode = "dflash2";
                plan.DraftModelPath = draftModelPath;
                plan.DraftGpuLayers = ngl >= 99 ? 99 : (ngl > 0 && hw.GpuVramMB >= 4800 ? 99 : 0);
                plan.SpecLabel = "DFlash2 块扩散投机(7-tok)";
            }
            else if (string.Equals(requestedSpec, "ngram", StringComparison.OrdinalIgnoreCase))
            {
                plan.SpecMode = "ngram";
                plan.SpecLabel = "N-Gram 零开销代码投机";
            }
            else
            {
                // Empirical benchmark-calibrated AUTO policy:
                // 1) CUDA GPU -> DFlash2 (fuses conv on GPU)
                // 2) Vulkan GPU -> Full-VRAM Direct (-ngl 99 -fa on f16 KV = ~90-126 tok/s)
                // 3) AVX2 Multi-Core CPU -> DFlash2 (+42% measured decode speedup: 12.6 vs 8.9 tok/s)
                // 4) Non-AVX2 virtualized CPU -> Direct no-spin multi-core decode (compute-bound even at batch=1, so speculative batches cost extra FLOPs)
                if (ngl >= 99)
                {
                    if (hw.HasCudaBackendDll && hw.GpuVramMB >= 7500 && draftReady)
                    {
                        plan.SpecMode = "dflash2";
                        plan.DraftModelPath = draftModelPath;
                        plan.DraftGpuLayers = 99;
                        plan.SpecLabel = "DFlash2 块扩散投机(7-tok)";
                    }
                    else
                    {
                        plan.SpecMode = "none";
                        plan.SpecLabel = "Vulkan 全层显存直通极速";
                    }
                }
                else if (ngl == 0 && hw.HasAvx2 && hw.PhysicalCores >= 4 && hw.AvailRamMB >= 5000 && ctx > 4096 && draftReady)
                {
                    plan.SpecMode = "dflash2";
                    plan.DraftModelPath = draftModelPath;
                    plan.DraftGpuLayers = 0;
                    plan.DraftMaxTokens = 5;
                    plan.SpecLabel = "DFlash2 块扩散投机(5-tok)";
                }
                else
                {
                    plan.SpecMode = "none";
                    plan.SpecLabel = "多核零自旋直通极速";
                }
            }

            if (ngl >= 99)
            {
                plan.TierCode = "gpu-ultra";
                plan.TierBadge = plan.SpecMode == "dflash2"
                    ? "GPU 全量 + DFlash2 极速引擎"
                    : "GPU 全量极速引擎";
                plan.OptimizationTags.Add(hw.AccelLabel);
                plan.OptimizationTags.Add("-ngl 99 全层显存驻留");
            }
            else if (ngl > 0)
            {
                plan.TierCode = "gpu-hybrid-turbo";
                plan.TierBadge = "GPU+CPU 混合卸载极速引擎";
                plan.OptimizationTags.Add("混合显存卸载 (-ngl " + ngl + ")");
            }
            else
            {
                plan.TierCode = hw.HasAvx2 ? "cpu-avx2-turbo" : "cpu-compat-turbo";
                plan.TierBadge = hw.HasAvx2
                    ? ("CPU AVX2 多核极速 (" + plan.SpecLabel + ")")
                    : ("CPU 多核自适应极速 (" + plan.SpecLabel + ")");
                plan.OptimizationTags.Add(hw.HasAvx2 ? "AVX2+FMA 256-bit 向量矩阵" : "x64 多核并行计算");
            }

            plan.OptimizationTags.Add(plan.SpecLabel);
            plan.OptimizationTags.Add("单槽位独占 KV (-np 1)");
            plan.OptimizationTags.Add("前缀 KV 复用 (--cache-reuse 64)");
            bool normalPriority = ngl == 0 || limited;
            plan.OptimizationTags.Add(normalPriority ? "普通优先级，保留界面响应" : "高优先级计算线程池 (--prio 2)");

            List<string> args = plan.ServerArgs;
            args.Add("-m");
            args.Add(QuoteArg(mainModelPath));
            args.Add("--host");
            args.Add("127.0.0.1");
            args.Add("--port");
            args.Add(port.ToString());
            args.Add("--jinja");
            args.Add("-np");
            args.Add("1");
            args.Add("--cache-reuse");
            args.Add(plan.CacheReuseTokens.ToString());
            if (!string.IsNullOrEmpty(plan.SlotSavePath))
            {
                args.Add("--slot-save-path");
                args.Add(QuoteArg(plan.SlotSavePath));
            }
            args.Add("-c");
            args.Add(plan.CtxSize.ToString());
            args.Add("-ngl");
            args.Add(plan.GpuLayers.ToString());
            if (plan.GpuLayers <= 0)
            {
                // Critical when ggml-vulkan.dll is present: force pure CPU backend without PCIe/Vulkan split context
                args.Add("--device");
                args.Add("none");
            }
            args.Add("-t");
            args.Add(plan.DecodeThreads.ToString());
            args.Add("-tb");
            args.Add(plan.BatchThreads.ToString());
            args.Add("--prio");
            args.Add(normalPriority ? "0" : "2");
            args.Add("--prio-batch");
            args.Add(normalPriority ? "0" : "2");
            if (plan.GpuLayers <= 0 && (!hw.HasAvx2 || isSharedStorage))
            {
                // Disable busy-spin polling in virtualized / NEM environments to eliminate hypervisor PLE VMEXIT storms
                args.Add("--poll");
                args.Add("0");
                args.Add("--poll-batch");
                args.Add("0");
            }
            args.Add("-b");
            args.Add(plan.BatchSize.ToString());
            args.Add("-ub");
            args.Add(plan.UbatchSize.ToString());

            if (plan.ReasoningBudget <= 0)
            {
                args.Add("--reasoning");
                args.Add("off");
                args.Add("--reasoning-budget");
                args.Add("0");
            }
            else
            {
                args.Add("--reasoning-budget");
                args.Add(plan.ReasoningBudget.ToString());
                args.Add("--reasoning-budget-message");
                args.Add(QuoteArg(" 思考预算已达上限，立即结束思考并输出完整可编译的 OpenSCAD 代码块。"));
            }

            if (plan.SpecMode == "dflash2" && !string.IsNullOrEmpty(plan.DraftModelPath))
            {
                args.Add("-md");
                args.Add(QuoteArg(plan.DraftModelPath));
                args.Add("--spec-type");
                args.Add("draft-dflash2");
                args.Add("--spec-draft-n-max");
                args.Add(plan.DraftMaxTokens.ToString());
                args.Add("-ngld");
                args.Add(plan.DraftGpuLayers.ToString());
                if (plan.DraftGpuLayers <= 0)
                {
                    args.Add("-devd");
                    args.Add("none");
                }
            }
            else if (plan.SpecMode == "ngram")
            {
                args.Add("--spec-type");
                args.Add("ngram-simple");
                args.Add("--spec-ngram-simple-size-n");
                args.Add("8");
                args.Add("--spec-ngram-simple-size-m");
                args.Add("24");
            }

            if (isSharedStorage)
            {
                args.Add("--load-mode");
                args.Add("none");
            }

            args.Add("-fa");
            args.Add(plan.FlashAttn ? "on" : "off");

            if (plan.KvCacheType == "q8_0")
            {
                args.Add("-ctk");
                args.Add("q8_0");
                args.Add("-ctv");
                args.Add("q8_0");
            }

            return plan;
        }

        private static string QuoteArg(string arg)
        {
            if (string.IsNullOrEmpty(arg)) return "\"\"";
            return "\"" + arg.Replace("\"", "\\\"") + "\"";
        }

        public void NotifyInferenceStarted()
        {
            lock (_telemetryLock)
            {
                long now = _clock.ElapsedMilliseconds;
                _live.Active = true;
                _live.StartTickMs = now;
                _live.FirstTokenTickMs = 0;
                _live.LastTokenTickMs = now;
                _live.ChunkEvents = 0;
                _live.EstimatedTokens = 0;
                _live.GeneratedChars = 0;
                _live.ServerPromptPerSec = 0;
                _live.ServerPredictedPerSec = 0;
                _live.InstantTokPerSec = 0;
                _live.AvgTokPerSec = 0;
                _live.PeakTokPerSec = 0;
                _live.CharsPerSec = 0;
                _live.DraftProposed = 0;
                _live.DraftAccepted = 0;
                _live.PromptTokens = 0;
                _live.CachedTokens = 0;
                _live.PredictedTokens = 0;
                _windowChars = 0;
                _windowTokens = 0;
                _windowStartMs = now;
            }
        }

        public void NotifyStreamDelta(
            int charCount,
            int approxTokens,
            double serverPredPerSec,
            double serverPromptPerSec,
            int draftN,
            int draftAccepted,
            int promptTokens = 0,
            int cachedTokens = -1,
            int predictedTokens = 0)
        {
            lock (_telemetryLock)
            {
                long now = _clock.ElapsedMilliseconds;
                if (charCount > 0 || approxTokens > 0)
                {
                    if (_live.FirstTokenTickMs == 0)
                    {
                        _live.FirstTokenTickMs = now;
                        _windowStartMs = now;
                    }
                    _live.LastTokenTickMs = now;
                    _live.ChunkEvents++;
                    _live.GeneratedChars += Math.Max(0, charCount);
                    _live.EstimatedTokens += Math.Max(1, approxTokens);
                    _windowChars += Math.Max(0, charCount);
                    _windowTokens += Math.Max(1, approxTokens);

                    long decodeMs = Math.Max(1L, now - _live.FirstTokenTickMs);
                    if (_live.EstimatedTokens > 1 && decodeMs >= 60)
                    {
                        _live.AvgTokPerSec = Math.Round((_live.EstimatedTokens * 1000.0) / decodeMs, 1);
                        _live.CharsPerSec = Math.Round((_live.GeneratedChars * 1000.0) / decodeMs, 1);
                    }

                    long winMs = now - _windowStartMs;
                    if (winMs >= 450)
                    {
                        double inst = (_windowTokens * 1000.0) / winMs;
                        _live.InstantTokPerSec = _live.InstantTokPerSec <= 0.1
                            ? Math.Round(inst, 1)
                            : Math.Round(_live.InstantTokPerSec * 0.35 + inst * 0.65, 1);
                        if (_live.InstantTokPerSec > _live.PeakTokPerSec)
                            _live.PeakTokPerSec = _live.InstantTokPerSec;
                        _windowTokens = 0;
                        _windowChars = 0;
                        _windowStartMs = now;
                    }
                    else if (_live.InstantTokPerSec <= 0.1 && _live.AvgTokPerSec > 0)
                    {
                        _live.InstantTokPerSec = _live.AvgTokPerSec;
                    }
                }

                if (serverPredPerSec > 0.05)
                {
                    _live.ServerPredictedPerSec = Math.Round(serverPredPerSec, 1);
                    _live.AvgTokPerSec = _live.ServerPredictedPerSec;
                    _live.InstantTokPerSec = _live.ServerPredictedPerSec;
                    if (_live.ServerPredictedPerSec > _live.PeakTokPerSec)
                        _live.PeakTokPerSec = _live.ServerPredictedPerSec;
                }
                if (serverPromptPerSec > 0.05)
                {
                    _live.ServerPromptPerSec = Math.Round(serverPromptPerSec, 1);
                    _live.LastMeasuredPromptPerSec = _live.ServerPromptPerSec;
                }
                if (draftN > 0)
                {
                    _live.DraftProposed = draftN;
                    _live.DraftAccepted = Math.Max(0, draftAccepted);
                }
                if (promptTokens > 0)
                {
                    _live.PromptTokens = promptTokens;
                }
                if (cachedTokens >= 0)
                {
                    _live.CachedTokens = cachedTokens;
                }
                if (predictedTokens > 0)
                {
                    _live.PredictedTokens = predictedTokens;
                }
            }
        }

        public void NotifyInferenceFinished()
        {
            lock (_telemetryLock)
            {
                long now = _clock.ElapsedMilliseconds;
                _live.Active = false;
                if (_live.FirstTokenTickMs > 0 && _live.ServerPredictedPerSec <= 0.05)
                {
                    long decodeMs = Math.Max(1L, (_live.LastTokenTickMs > _live.FirstTokenTickMs ? _live.LastTokenTickMs : now) - _live.FirstTokenTickMs);
                    _live.AvgTokPerSec = Math.Round((_live.EstimatedTokens * 1000.0) / decodeMs, 1);
                    _live.CharsPerSec = Math.Round((_live.GeneratedChars * 1000.0) / decodeMs, 1);
                }
            }
        }

        public Dictionary<string, object> SampleTelemetry(Process serverProc, AiHardwareProfile hw, AiTurboPlan activePlan)
        {
            lock (_telemetryLock)
            {
                long now = _clock.ElapsedMilliseconds;
                if (now - _lastHardwareSampleMs >= 350)
                {
                    _lastHardwareSampleMs = now;
                    SampleSystemCpuAndRam();
                    SampleServerProcess(serverProc, now);
                    SampleNvmlGpu(hw);
                }

                long elapsedMs = _live.StartTickMs > 0
                    ? ((_live.Active ? now : (_live.LastTokenTickMs > 0 ? _live.LastTokenTickMs : now)) - _live.StartTickMs)
                    : 0;
                long ttftMs = (_live.FirstTokenTickMs > 0 && _live.StartTickMs > 0)
                    ? Math.Max(1L, _live.FirstTokenTickMs - _live.StartTickMs)
                    : 0;
                double acceptPct = _live.DraftProposed > 0
                    ? Math.Round((_live.DraftAccepted * 100.0) / _live.DraftProposed, 1)
                    : 0.0;

                return new Dictionary<string, object>
                {
                    { "ok", true },
                    { "timestampMs", now },
                    { "systemCpuPercent", Math.Round(_cachedSysCpuPct, 1) },
                    { "aiCpuPercent", Math.Round(_cachedProcCpuPct, 1) },
                    { "aiRamMB", Math.Round(_cachedProcRamMB, 0) },
                    { "ramUsedMB", _cachedRamUsedMB },
                    { "ramTotalMB", _cachedRamTotalMB },
                    { "ramPercent", _cachedRamPct },
                    { "gpuTelemetryAvailable", _nvmlAvailable },
                    { "gpuName", hw != null ? (hw.GpuName ?? "") : "" },
                    { "gpuUtilPercent", _cachedGpuUtilPct },
                    { "gpuVramUsedMB", _cachedGpuVramUsedMB },
                    { "gpuVramTotalMB", _cachedGpuVramTotalMB > 0 ? _cachedGpuVramTotalMB : (hw != null ? hw.GpuVramMB : 0) },
                    { "gpuTempC", _cachedGpuTempC },
                    { "inference", new Dictionary<string, object>
                        {
                            { "active", _live.Active },
                            { "instantTokPerSec", _live.InstantTokPerSec },
                            { "avgTokPerSec", _live.AvgTokPerSec },
                            { "peakTokPerSec", _live.PeakTokPerSec },
                            { "promptTokPerSec", _live.ServerPromptPerSec },
                            { "lastPromptTokPerSec", _live.LastMeasuredPromptPerSec },
                            { "promptTokens", _live.PromptTokens },
                            { "cachedTokens", _live.CachedTokens },
                            { "predictedTokens", _live.PredictedTokens > 0 ? _live.PredictedTokens : _live.EstimatedTokens },
                            { "charsPerSec", _live.CharsPerSec },
                            { "generatedTokens", _live.EstimatedTokens },
                            { "generatedChars", _live.GeneratedChars },
                            { "ttftMs", ttftMs },
                            { "elapsedMs", Math.Max(0L, elapsedMs) },
                            { "draftProposed", _live.DraftProposed },
                            { "draftAccepted", _live.DraftAccepted },
                            { "draftAcceptPercent", acceptPct }
                        }
                    },
                    { "turbo", new Dictionary<string, object>
                        {
                            { "tierCode", activePlan != null ? activePlan.TierCode : "" },
                            { "tierBadge", activePlan != null ? activePlan.TierBadge : (hw != null ? hw.AccelLabel : "") },
                            { "specMode", activePlan != null ? activePlan.SpecMode : "auto" },
                            { "specLabel", activePlan != null ? activePlan.SpecLabel : "自适应投机加速" },
                            { "tags", activePlan != null ? activePlan.OptimizationTags.ToArray() : new string[0] }
                        }
                    }
                };
            }
        }

        private void SampleSystemCpuAndRam()
        {
            try
            {
                FILETIME idleFt, kernelFt, userFt;
                if (GetSystemTimes(out idleFt, out kernelFt, out userFt))
                {
                    ulong idle = FileTimeToUInt64(idleFt);
                    ulong total = FileTimeToUInt64(kernelFt) + FileTimeToUInt64(userFt);
                    ulong totalDelta = total - _prevSysTotal;
                    ulong idleDelta = idle - _prevSysIdle;
                    _prevSysTotal = total;
                    _prevSysIdle = idle;
                    if (totalDelta > 0)
                    {
                        double busy = totalDelta > idleDelta ? (totalDelta - idleDelta) : 0;
                        double pct = (busy * 100.0) / totalDelta;
                        _cachedSysCpuPct = Math.Max(0.0, Math.Min(100.0, pct));
                    }
                }
            }
            catch { }

            try
            {
                MEMORYSTATUSEX mem = new MEMORYSTATUSEX();
                if (GlobalMemoryStatusEx(mem) && mem.ullTotalPhys > 0)
                {
                    _cachedRamTotalMB = (long)(mem.ullTotalPhys / (1024UL * 1024UL));
                    long availMB = (long)(mem.ullAvailPhys / (1024UL * 1024UL));
                    _cachedRamUsedMB = Math.Max(0L, _cachedRamTotalMB - availMB);
                    _cachedRamPct = (int)Math.Max(0, Math.Min(100, (int)mem.dwMemoryLoad));
                }
            }
            catch { }
        }

        private void SampleServerProcess(Process proc, long nowMs)
        {
            try
            {
                if (proc == null || proc.HasExited)
                {
                    _cachedProcCpuPct = 0;
                    _cachedProcRamMB = 0;
                    _prevProcPid = 0;
                    return;
                }

                proc.Refresh();
                _cachedProcRamMB = proc.WorkingSet64 / (1024.0 * 1024.0);
                TimeSpan cpuTime = proc.TotalProcessorTime;
                int pid = proc.Id;

                if (_prevProcPid == pid && nowMs > _prevProcSampleMs)
                {
                    double cpuDeltaMs = (cpuTime - _prevProcCpuTime).TotalMilliseconds;
                    double wallDeltaMs = (nowMs - _prevProcSampleMs) * Math.Max(1, Environment.ProcessorCount);
                    if (wallDeltaMs > 0)
                    {
                        double pct = (cpuDeltaMs * 100.0) / wallDeltaMs;
                        _cachedProcCpuPct = Math.Max(0.0, Math.Min(100.0, pct));
                    }
                }
                else
                {
                    _cachedProcCpuPct = 0;
                }

                _prevProcPid = pid;
                _prevProcCpuTime = cpuTime;
                _prevProcSampleMs = nowMs;
            }
            catch
            {
                _cachedProcCpuPct = 0;
                _cachedProcRamMB = 0;
            }
        }

        private void SampleNvmlGpu(AiHardwareProfile hw)
        {
            if (!_nvmlAvailable || _nvmlDevice == IntPtr.Zero) return;
            try
            {
                NvmlUtilization util;
                if (NvmlDeviceGetUtilizationRates(_nvmlDevice, out util) == 0)
                {
                    _cachedGpuUtilPct = (int)Math.Min(100u, util.gpu);
                }
                NvmlMemory mem;
                if (NvmlDeviceGetMemoryInfo(_nvmlDevice, out mem) == 0 && mem.total > 0)
                {
                    _cachedGpuVramUsedMB = (long)(mem.used / (1024UL * 1024UL));
                    _cachedGpuVramTotalMB = (long)(mem.total / (1024UL * 1024UL));
                }
                uint temp;
                if (NvmlDeviceGetTemperature(_nvmlDevice, 0, out temp) == 0)
                {
                    _cachedGpuTempC = (int)temp;
                }
            }
            catch { }
        }
    }
}
