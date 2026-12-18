using System;
using System.Runtime.InteropServices;

namespace OpenScadGreen
{
    internal struct MemorySnapshot
    {
        public long TotalRamMB;
        public long AvailRamMB;
        public int MemoryLoadPercent;
        public bool IsEightGigOrLess;
    }

    /// <summary>
    /// Coordinates memory budgets across OpenSCAD Manifold renders, WebView2 mesh transfers,
    /// and local llama-server AI weights so 8 GB RAM machines stay responsive without paging storms.
    /// </summary>
    internal static class MemoryGovernor
    {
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

        private static readonly object Sync = new object();
        private static Func<bool> _tryEvictIdleAiCallback;

        public static void RegisterAiController(Func<bool> isRunning, Action stopServer)
        {
            lock (Sync)
            {
                _tryEvictIdleAiCallback = delegate
                {
                    if (isRunning != null && !isRunning()) return false;
                    if (stopServer != null) stopServer();
                    return true;
                };
            }
        }

        public static void RegisterAtomicAiEvictor(Func<bool> tryEvictIdleAi)
        {
            lock (Sync)
            {
                _tryEvictIdleAiCallback = tryEvictIdleAi;
            }
        }

        public static MemorySnapshot GetSnapshot()
        {
            MemorySnapshot snap = new MemorySnapshot();
            snap.TotalRamMB = 8192;
            snap.AvailRamMB = 4096;
            snap.MemoryLoadPercent = 50;
            try
            {
                MEMORYSTATUSEX mem = new MEMORYSTATUSEX();
                if (GlobalMemoryStatusEx(mem) && mem.ullTotalPhys > 0)
                {
                    snap.TotalRamMB = (long)(mem.ullTotalPhys / (1024UL * 1024UL));
                    snap.AvailRamMB = (long)(mem.ullAvailPhys / (1024UL * 1024UL));
                    snap.MemoryLoadPercent = (int)mem.dwMemoryLoad;
                }
            }
            catch { }
            snap.IsEightGigOrLess = snap.TotalRamMB <= 8600;
            return snap;
        }

        /// <summary>
        /// Section 3.3: On <= 8 GB RAM machines, native engine concurrency is strictly capped at 1.
        /// </summary>
        public static int GetMaxEngineConcurrency()
        {
            MemorySnapshot snap = GetSnapshot();
            if (!Environment.Is64BitProcess || Environment.ProcessorCount <= 4 || snap.IsEightGigOrLess)
                return 1;
            if (snap.TotalRamMB >= 24000 && Environment.ProcessorCount >= 12)
                return 3;
            return 2;
        }

        /// <summary>
        /// Unified mesh output ceiling (bytes) replacing the mismatched 64 MB JSON vs 120 MB engine caps.
        /// Tiered by host RAM: 64 MB (<= 6 GB), 160 MB (8-12 GB), 400 MB (>= 16 GB).
        /// </summary>
        public static long GetMaxMeshBytes()
        {
            MemorySnapshot snap = GetSnapshot();
            if (!Environment.Is64BitProcess || snap.TotalRamMB <= 6200)
                return 64L * 1024L * 1024L;
            if (snap.TotalRamMB <= 12800)
                return 160L * 1024L * 1024L;
            return 400L * 1024L * 1024L;
        }

        /// <summary>
        /// Computes a safe per-process memory cap for an OpenSCAD Manifold worker subprocess.
        /// </summary>
        public static long GetRenderProcessMemoryLimitBytes()
        {
            MemorySnapshot snap = GetSnapshot();
            long limitMB;
            if (snap.IsEightGigOrLess)
            {
                limitMB = Math.Min(3072L, Math.Max(1280L, snap.AvailRamMB - 512L));
            }
            else if (snap.TotalRamMB <= 16800)
            {
                limitMB = Math.Min(6144L, Math.Max(2048L, snap.AvailRamMB - 900L));
            }
            else
            {
                limitMB = Math.Min(12288L, Math.Max(3072L, snap.TotalRamMB / 2));
            }
            return limitMB * 1024L * 1024L;
        }

        /// <summary>
        /// Mutual exclusion between Local 3B AI (~3.3 GB) and Geometry Rendering on 8 GB hosts or low-memory conditions.
        /// </summary>
        public static string PrepareForGeometryRender(bool heavyComplexityEstimate)
        {
            Func<bool> tryEvict;
            lock (Sync)
            {
                tryEvict = _tryEvictIdleAiCallback;
            }
            if (tryEvict == null) return "";

            MemorySnapshot snap = GetSnapshot();
            bool shouldEvictAi =
                snap.AvailRamMB < 1500 ||
                (snap.IsEightGigOrLess && heavyComplexityEstimate) ||
                (heavyComplexityEstimate && snap.AvailRamMB < 3800);

            if (!shouldEvictAi) return "";

            try
            {
                if (!tryEvict()) return "";
                return string.Format(
                    "[内存调度] 当前可用内存 {0} MB（总内存 {1} MB），已自动卸载空闲本地 AI 模型以保障三维布尔渲染顺畅。",
                    snap.AvailRamMB, snap.TotalRamMB);
            }
            catch
            {
                return "";
            }
        }

        /// <summary>
        /// Guards manual/auto startup of local 3B GGUF server so 8 GB or Win7 machines never enter swap deadlock.
        /// </summary>
        public static bool CanStartLocalAi(long modelBytes, out string reason)
        {
            reason = "";
            if (AppInfo.SafeModeActive)
            {
                reason = "当前处于安全模式，已禁用本地大模型加载。可在正常重启或配置远程兼容 AI 接口后使用。";
                return false;
            }

            OsProbeResult os = AppInfo.ProbeOs();
            if (!os.LocalAiCompatible)
            {
                reason = os.LocalAiReason;
                return false;
            }

            MemorySnapshot snap = GetSnapshot();
            long modelMB = Math.Max(1500L, modelBytes / (1024L * 1024L));
            long safetyReserveMB = snap.IsEightGigOrLess ? 950L : 1300L;
            long requiredAvailMB = modelMB + safetyReserveMB;

            if (snap.TotalRamMB < 5500)
            {
                reason = string.Format(
                    "系统总内存仅 {0} MB，无法流畅装入 {1} MB 本地模型；建议在 AI 设置中切换为远程兼容接口。",
                    snap.TotalRamMB, modelMB);
                return false;
            }

            if (snap.AvailRamMB < requiredAvailMB)
            {
                reason = string.Format(
                    "当前可用物理内存不足（剩余 {0} MB，安全装入模型至少需 {1} MB）。为防止系统卡顿换页已拦截启动，请先关闭其他占内存程序或改用远程 AI 接口。",
                    snap.AvailRamMB, requiredAvailMB);
                return false;
            }

            return true;
        }

        public static int GetAiIdleUnloadMinutes()
        {
            MemorySnapshot snap = GetSnapshot();
            return snap.TotalRamMB <= 12800 ? 5 : 15;
        }
    }
}
