using System;
using System.Diagnostics;
using System.Runtime.InteropServices;

namespace OpenScadGreen
{
    /// <summary>
    /// Win32 Job Object sandbox for child processes (OpenSCAD Manifold engine, llama-server, fallback browser).
    /// Guarantees:
    /// 1. KILL_ON_JOB_CLOSE: zero orphan processes if host crashes or is terminated.
    /// 2. Per-render PROCESS_MEMORY ceiling: prevents runaway CSG (e.g. high-$fn minkowski) from exhausting RAM and freezing the OS.
    /// 3. Kernel-accurate PeakProcessMemoryUsed telemetry.
    /// </summary>
    internal sealed class ProcessJobGuard : IDisposable
    {
        private const int JobObjectExtendedLimitInformation = 9;
        private const uint JOB_OBJECT_LIMIT_PROCESS_MEMORY = 0x00000100;
        private const uint JOB_OBJECT_LIMIT_JOB_MEMORY = 0x00000200;
        private const uint JOB_OBJECT_LIMIT_BREAKAWAY_OK = 0x00000800;
        private const uint JOB_OBJECT_LIMIT_SILENT_BREAKAWAY_OK = 0x00001000;
        private const uint JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE = 0x00002000;

        [StructLayout(LayoutKind.Sequential)]
        private struct JOBOBJECT_BASIC_LIMIT_INFORMATION
        {
            public long PerProcessUserTimeLimit;
            public long PerJobUserTimeLimit;
            public uint LimitFlags;
            public UIntPtr MinimumWorkingSetSize;
            public UIntPtr MaximumWorkingSetSize;
            public uint ActiveProcessLimit;
            public UIntPtr Affinity;
            public uint PriorityClass;
            public uint SchedulingClass;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct IO_COUNTERS
        {
            public ulong ReadOperationCount;
            public ulong WriteOperationCount;
            public ulong OtherOperationCount;
            public ulong ReadTransferCount;
            public ulong WriteTransferCount;
            public ulong OtherTransferCount;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct JOBOBJECT_EXTENDED_LIMIT_INFORMATION
        {
            public JOBOBJECT_BASIC_LIMIT_INFORMATION BasicLimitInformation;
            public IO_COUNTERS IoInfo;
            public UIntPtr ProcessMemoryLimit;
            public UIntPtr JobMemoryLimit;
            public UIntPtr PeakProcessMemoryUsed;
            public UIntPtr PeakJobMemoryUsed;
        }

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        private static extern IntPtr CreateJobObject(IntPtr lpJobAttributes, string lpName);

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern bool SetInformationJobObject(
            IntPtr hJob,
            int JobObjectInfoClass,
            ref JOBOBJECT_EXTENDED_LIMIT_INFORMATION lpJobObjectInfo,
            int cbJobObjectInfoLength);

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern bool QueryInformationJobObject(
            IntPtr hJob,
            int JobObjectInfoClass,
            out JOBOBJECT_EXTENDED_LIMIT_INFORMATION lpJobObjectInfo,
            int cbJobObjectInfoLength,
            out int lpReturnLength);

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern bool AssignProcessToJobObject(IntPtr hJob, IntPtr hProcess);

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern bool TerminateJobObject(IntPtr hJob, uint uExitCode);

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern bool CloseHandle(IntPtr hObject);

        private static readonly object GlobalLock = new object();
        private static IntPtr _lifetimeJob = IntPtr.Zero;
        private static bool _lifetimeJobInitialized;

        private IntPtr _jobHandle;
        private readonly long _memoryLimitBytes;

        private ProcessJobGuard(IntPtr handle, long memoryLimitBytes)
        {
            _jobHandle = handle;
            _memoryLimitBytes = memoryLimitBytes;
        }

        public long MemoryLimitBytes
        {
            get { return _memoryLimitBytes; }
        }

        /// <summary>
        /// Attaches any child process (e.g. llama-server or fallback app-mode browser) to a host-lifetime job
        /// so that killing AISCAD.exe in Task Manager automatically terminates the child process.
        /// Gracefully no-ops on Windows 7 if the host is already inside a non-nested job.
        /// </summary>
        public static bool AttachToHostLifetimeJob(Process process)
        {
            if (process == null) return false;
            try
            {
                IntPtr job = EnsureLifetimeJob();
                if (job == IntPtr.Zero) return false;
                return AssignProcessToJobObject(job, process.Handle);
            }
            catch
            {
                return false;
            }
        }

        private static IntPtr EnsureLifetimeJob()
        {
            lock (GlobalLock)
            {
                if (_lifetimeJobInitialized) return _lifetimeJob;
                _lifetimeJobInitialized = true;
                try
                {
                    IntPtr h = CreateJobObject(IntPtr.Zero, null);
                    if (h == IntPtr.Zero) return IntPtr.Zero;
                    JOBOBJECT_EXTENDED_LIMIT_INFORMATION info = new JOBOBJECT_EXTENDED_LIMIT_INFORMATION();
                    info.BasicLimitInformation.LimitFlags =
                        JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE |
                        JOB_OBJECT_LIMIT_BREAKAWAY_OK |
                        JOB_OBJECT_LIMIT_SILENT_BREAKAWAY_OK;
                    int size = Marshal.SizeOf(typeof(JOBOBJECT_EXTENDED_LIMIT_INFORMATION));
                    if (!SetInformationJobObject(h, JobObjectExtendedLimitInformation, ref info, size))
                    {
                        CloseHandle(h);
                        return IntPtr.Zero;
                    }
                    _lifetimeJob = h;
                }
                catch
                {
                    _lifetimeJob = IntPtr.Zero;
                }
                return _lifetimeJob;
            }
        }

        /// <summary>
        /// Creates a dedicated sandboxed Job Object for a single OpenSCAD render invocation with a hard
        /// per-process committed memory ceiling and KILL_ON_JOB_CLOSE.
        /// </summary>
        public static ProcessJobGuard CreateMemoryBounded(long maxMemoryBytes)
        {
            try
            {
                IntPtr h = CreateJobObject(IntPtr.Zero, null);
                if (h == IntPtr.Zero) return null;

                JOBOBJECT_EXTENDED_LIMIT_INFORMATION info = new JOBOBJECT_EXTENDED_LIMIT_INFORMATION();
                uint flags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
                if (maxMemoryBytes > 64L * 1024L * 1024L)
                {
                    // On 32-bit process cap to 1.8 GB so UIntPtr never overflows
                    long safeCap = IntPtr.Size == 4
                        ? Math.Min(maxMemoryBytes, 1800L * 1024L * 1024L)
                        : maxMemoryBytes;
                    flags |= JOB_OBJECT_LIMIT_PROCESS_MEMORY | JOB_OBJECT_LIMIT_JOB_MEMORY;
                    info.ProcessMemoryLimit = new UIntPtr((ulong)safeCap);
                    info.JobMemoryLimit = new UIntPtr((ulong)Math.Min(safeCap + 256L * 1024L * 1024L, safeCap * 2));
                }
                info.BasicLimitInformation.LimitFlags = flags;

                int size = Marshal.SizeOf(typeof(JOBOBJECT_EXTENDED_LIMIT_INFORMATION));
                if (!SetInformationJobObject(h, JobObjectExtendedLimitInformation, ref info, size))
                {
                    CloseHandle(h);
                    return null;
                }
                return new ProcessJobGuard(h, maxMemoryBytes);
            }
            catch
            {
                return null;
            }
        }

        public bool TryAttach(Process process)
        {
            if (_jobHandle == IntPtr.Zero || process == null) return false;
            try
            {
                return AssignProcessToJobObject(_jobHandle, process.Handle);
            }
            catch
            {
                return false;
            }
        }

        public long ReadPeakMemoryMB()
        {
            if (_jobHandle == IntPtr.Zero) return 0;
            try
            {
                JOBOBJECT_EXTENDED_LIMIT_INFORMATION info;
                int retLen;
                int size = Marshal.SizeOf(typeof(JOBOBJECT_EXTENDED_LIMIT_INFORMATION));
                if (QueryInformationJobObject(_jobHandle, JobObjectExtendedLimitInformation, out info, size, out retLen))
                {
                    ulong peakJob = info.PeakJobMemoryUsed.ToUInt64();
                    ulong peakProc = info.PeakProcessMemoryUsed.ToUInt64();
                    ulong best = peakJob > peakProc ? peakJob : peakProc;
                    return (long)(best / (1024UL * 1024UL));
                }
            }
            catch { }
            return 0;
        }

        public bool HitMemoryCeiling()
        {
            if (_memoryLimitBytes <= 0) return false;
            long peakMB = ReadPeakMemoryMB();
            long limitMB = _memoryLimitBytes / (1024L * 1024L);
            return peakMB > 0 && limitMB > 0 && peakMB >= (limitMB - 32);
        }

        public void TerminateAll(uint exitCode = 1)
        {
            if (_jobHandle == IntPtr.Zero) return;
            try { TerminateJobObject(_jobHandle, exitCode); } catch { }
        }

        public void Dispose()
        {
            IntPtr h = _jobHandle;
            _jobHandle = IntPtr.Zero;
            if (h != IntPtr.Zero)
            {
                try { CloseHandle(h); } catch { }
            }
        }
    }
}
