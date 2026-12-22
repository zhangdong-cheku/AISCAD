using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;

namespace OpenScadGreen
{
    internal interface IGeometryEngine
    {
        ExportResult ExportSync(string scadFile, string outputFile, int timeoutMs, IDictionary<string, object> defines, string jobId);
        ExportResult RenderWorkspaceToFile(
            string mainCode,
            List<KeyValuePair<string, string>> extraFiles,
            string formatExt,
            string targetOutputPath,
            IDictionary<string, object> defines,
            string jobId,
            out uint triangleCount,
            out string memoryNotice);
        int CancelJobs(string jobId);
        RenderJobProgress GetProgress(string jobId);
    }

    internal sealed class RenderJobProgress
    {
        public bool Found;
        public bool Running;
        public string JobId = "";
        public long ElapsedMs;
        public string Stage = "";
        public long PeakMemoryMB;
        public bool Queued;
        public int QueuePosition;
    }

    internal sealed class ExportResult
    {
        public bool Ok { get; private set; }
        public int ExitCode { get; private set; }
        public string Log { get; private set; }
        public string OutputPath { get; private set; }
        public long ElapsedMs { get; private set; }
        public long PeakMemoryMB { get; private set; }
        public bool Cancelled { get; private set; }
        public bool HitMemoryLimit { get; private set; }
        /// <summary>True when the job was rejected/expired by admission control (host overloaded); safe to retry later.</summary>
        public bool Busy { get; private set; }

        public static ExportResult FailBusy(string log, string outputPath, long elapsedMs = 0)
        {
            ExportResult r = new ExportResult(false, -4, log, outputPath, elapsedMs);
            r.Busy = true;
            return r;
        }

        public ExportResult(
            bool ok,
            int exitCode,
            string log,
            string outputPath,
            long elapsedMs,
            long peakMemoryMB = 0,
            bool cancelled = false,
            bool hitMemoryLimit = false)
        {
            Ok = ok;
            ExitCode = exitCode;
            Log = log ?? "";
            OutputPath = outputPath ?? "";
            ElapsedMs = elapsedMs;
            PeakMemoryMB = peakMemoryMB;
            Cancelled = cancelled;
            HitMemoryLimit = hitMemoryLimit;
        }

        public static ExportResult Fail(string log, string outputPath, bool cancelled = false, bool hitMemoryLimit = false, long elapsedMs = 0, long peakMemoryMB = 0)
        {
            return new ExportResult(false, cancelled ? -3 : -1, log, outputPath, elapsedMs, peakMemoryMB, cancelled, hitMemoryLimit);
        }
    }

    internal sealed class OpenScadEngine : IGeometryEngine
    {
        private sealed class ActiveRenderJob
        {
            public string JobId;
            public Process Process;
            public ProcessJobGuard JobGuard;
            public Stopwatch Watch;
            public volatile string Stage = "正在准备参数化脚本…";
            public volatile bool CancelRequested;
            public volatile bool Queued;
        }

        private static readonly UTF8Encoding Utf8NoBom = new UTF8Encoding(false);
        private const int MaxLogChars = 256 * 1024;
        private static readonly int MaxEngineConcurrency = MemoryGovernor.GetMaxEngineConcurrency();
        private static readonly SemaphoreSlim ConcurrencyGate = new SemaphoreSlim(MaxEngineConcurrency);
        // Admission control: running + queued jobs never exceed this, so a burst of edits/AI retries
        // cannot pile up minutes of stale renders (each pinning a thread-pool thread) behind the gate.
        private static readonly int MaxAdmittedJobs = MaxEngineConcurrency + 4;
        private const int MinProcessTimeoutMs = 15000;
        private static readonly object ActiveLock = new object();
        private static readonly List<ActiveRenderJob> ActiveJobs = new List<ActiveRenderJob>();

        public static void KillAllActiveProcesses()
        {
            List<ActiveRenderJob> snapshot;
            lock (ActiveLock)
            {
                snapshot = new List<ActiveRenderJob>(ActiveJobs);
                ActiveJobs.Clear();
            }
            foreach (ActiveRenderJob job in snapshot)
            {
                job.CancelRequested = true;
                if (job.JobGuard != null) job.JobGuard.TerminateAll();
                TryKillTree(job.Process);
            }
        }

        public int CancelJobs(string jobId)
        {
            List<ActiveRenderJob> targets = new List<ActiveRenderJob>();
            lock (ActiveLock)
            {
                foreach (ActiveRenderJob job in ActiveJobs)
                {
                    if (string.IsNullOrEmpty(jobId) || string.Equals(job.JobId, jobId, StringComparison.OrdinalIgnoreCase))
                    {
                        job.CancelRequested = true;
                        targets.Add(job);
                    }
                }
            }
            foreach (ActiveRenderJob job in targets)
            {
                // Queued jobs have no process yet; the gate wait loop observes CancelRequested.
                if (job.Queued) continue;
                if (job.JobGuard != null) job.JobGuard.TerminateAll();
                TryKillTree(job.Process);
            }
            return targets.Count;
        }

        public RenderJobProgress GetProgress(string jobId)
        {
            ActiveRenderJob target = null;
            int queuePos = 0;
            lock (ActiveLock)
            {
                if (!string.IsNullOrEmpty(jobId))
                {
                    foreach (ActiveRenderJob j in ActiveJobs)
                    {
                        if (string.Equals(j.JobId, jobId, StringComparison.OrdinalIgnoreCase))
                        {
                            target = j;
                            break;
                        }
                    }
                }
                else if (ActiveJobs.Count > 0)
                {
                    target = ActiveJobs[ActiveJobs.Count - 1];
                }
                if (target != null && target.Queued)
                {
                    foreach (ActiveRenderJob j in ActiveJobs)
                    {
                        if (j == target) break;
                        if (j.Queued) queuePos++;
                    }
                    queuePos++;
                }
            }
            if (target == null)
            {
                return new RenderJobProgress { Found = false, Running = false, JobId = jobId ?? "" };
            }
            long peakMB = target.JobGuard != null ? target.JobGuard.ReadPeakMemoryMB() : 0;
            return new RenderJobProgress
            {
                Found = true,
                Running = true,
                JobId = target.JobId ?? "",
                ElapsedMs = target.Watch != null ? target.Watch.ElapsedMilliseconds : 0,
                Stage = target.Queued
                    ? string.Format("排队等待几何引擎（第 {0} 位）…", queuePos)
                    : (target.Stage ?? "正在计算布尔几何…"),
                PeakMemoryMB = peakMB,
                Queued = target.Queued,
                QueuePosition = queuePos
            };
        }

        public ExportResult Export(string scadFile, string outputFile, IDictionary<string, object> defines = null, int timeoutMs = 180000)
        {
            return ExportSync(scadFile, outputFile, timeoutMs, defines, null);
        }

        public ExportResult ExportSync(string scadFile, string outputFile, int timeoutMs, IDictionary<string, object> defines = null, string jobId = null)
        {
            if (!PortablePaths.EngineReady)
                return ExportResult.Fail(PortablePaths.EngineMissingMessage, outputFile);

            string outDir = Path.GetDirectoryName(Path.GetFullPath(outputFile));
            if (!string.IsNullOrEmpty(outDir))
                Directory.CreateDirectory(outDir);

            string target = Path.GetFullPath(outputFile);
            Directory.CreateDirectory(PortablePaths.AsciiSafeTempRoot);
            string staged = Path.Combine(PortablePaths.AsciiSafeTempRoot, "aiscad-" + Guid.NewGuid().ToString("N") + Path.GetExtension(target));
            string engineInputScad = Path.GetFullPath(scadFile);
            if (!PortablePaths.IsAsciiPath(engineInputScad))
            {
                string scadDir = Path.GetDirectoryName(engineInputScad);
                string scadName = Path.GetFileName(engineInputScad);
                if (!string.IsNullOrEmpty(scadDir))
                {
                    string aliasedDir = PortablePaths.EnsureAsciiDirectoryAlias(scadDir, "src");
                    if (PortablePaths.IsAsciiPath(aliasedDir) && PortablePaths.IsAsciiPath(scadName))
                    {
                        engineInputScad = Path.Combine(aliasedDir, scadName);
                    }
                    else
                    {
                        // File name itself has Chinese chars: stage an ASCII entry copy in the aliased directory or temp
                        string resolved = ScadzArchive.ResolveScadExternalDependencies(File.ReadAllText(engineInputScad, Encoding.UTF8), engineInputScad);
                        string tempEntry = Path.Combine(PortablePaths.AsciiSafeTempRoot, "aiscad-in-" + Guid.NewGuid().ToString("N") + ".scad");
                        File.WriteAllText(tempEntry, resolved, Utf8NoBom);
                        try
                        {
                            ExportResult aliasedRes = ExportToNewFile(tempEntry, staged, timeoutMs, defines, jobId);
                            if (aliasedRes.Busy) return ExportResult.FailBusy(aliasedRes.Log, target, aliasedRes.ElapsedMs);
                            if (aliasedRes.Ok) ReplaceFileWithRetry(staged, target);
                            return new ExportResult(aliasedRes.Ok, aliasedRes.ExitCode, aliasedRes.Log, target, aliasedRes.ElapsedMs, aliasedRes.PeakMemoryMB, aliasedRes.Cancelled, aliasedRes.HitMemoryLimit);
                        }
                        finally
                        {
                            try { if (File.Exists(tempEntry)) File.Delete(tempEntry); } catch { }
                            try { if (File.Exists(staged)) File.Delete(staged); } catch { }
                        }
                    }
                }
            }
            try
            {
                ExportResult result = ExportToNewFile(engineInputScad, staged, timeoutMs, defines, jobId);
                if (result.Busy)
                {
                    return ExportResult.FailBusy(result.Log, target, result.ElapsedMs);
                }
                if (result.Ok)
                {
                    ReplaceFileWithRetry(staged, target);
                }
                return new ExportResult(
                    result.Ok,
                    result.ExitCode,
                    result.Log,
                    target,
                    result.ElapsedMs,
                    result.PeakMemoryMB,
                    result.Cancelled,
                    result.HitMemoryLimit);
            }
            catch (IOException ex) { return ExportResult.Fail("导出失败：" + ex.Message, target); }
            catch (UnauthorizedAccessException ex) { return ExportResult.Fail("无法写入导出文件：" + ex.Message, target); }
            finally { try { if (File.Exists(staged)) File.Delete(staged); } catch { } }
        }

        private ExportResult ExportToNewFile(string scadFile, string outputFile, int timeoutMs, IDictionary<string, object> defines, string jobId)
        {
            if (outputFile.EndsWith(".glb", StringComparison.OrdinalIgnoreCase))
            {
                string tmpStl = Path.Combine(PortablePaths.AsciiSafeTempRoot, "aiscad-glb-" + Guid.NewGuid().ToString("N") + ".stl");
                try
                {
                    ExportResult stlRes = ExportSync(scadFile, tmpStl, timeoutMs, defines, jobId);
                    if (stlRes.Busy)
                    {
                        return ExportResult.FailBusy(stlRes.Log, outputFile, stlRes.ElapsedMs);
                    }
                    if (!stlRes.Ok)
                    {
                        return new ExportResult(
                            false,
                            stlRes.ExitCode,
                            stlRes.Log,
                            outputFile,
                            stlRes.ElapsedMs,
                            stlRes.PeakMemoryMB,
                            stlRes.Cancelled,
                            stlRes.HitMemoryLimit);
                    }
                    StlMesh mesh = StlMesh.Load(tmpStl);
                    SystemIntegration.ExportStlMeshToGlb(mesh, outputFile);
                    return new ExportResult(true, 0, stlRes.Log, outputFile, stlRes.ElapsedMs, stlRes.PeakMemoryMB);
                }
                finally
                {
                    try { if (File.Exists(tmpStl)) File.Delete(tmpStl); } catch { }
                }
            }

            List<string> args = new List<string>();
            args.Add("-o");
            args.Add(QuoteArg(outputFile));
            args.Add("--backend=Manifold");
            if (outputFile.EndsWith(".stl", StringComparison.OrdinalIgnoreCase))
            {
                args.Add("--export-format=binstl");
            }
            else if (outputFile.EndsWith(".png", StringComparison.OrdinalIgnoreCase))
            {
                args.Add("--imgsize=1280,800");
                args.Add("--autocenter");
                args.Add("--viewall");
                args.Add("--colorscheme=Cornfield");
            }
            if (defines != null)
            {
                foreach (KeyValuePair<string, object> kv in defines)
                {
                    if (string.IsNullOrEmpty(kv.Key) || kv.Value == null) continue;
                    string expr;
                    if (kv.Value is bool)
                        expr = kv.Key + "=" + (((bool)kv.Value) ? "true" : "false");
                    else if (kv.Value is string)
                        expr = kv.Key + "=\"" + ((string)kv.Value).Replace("\\", "\\\\").Replace("\"", "\\\"") + "\"";
                    else
                        expr = kv.Key + "=" + Convert.ToString(kv.Value, System.Globalization.CultureInfo.InvariantCulture);
                    args.Add("-D");
                    args.Add(QuoteArg(expr));
                }
            }
            args.Add(QuoteArg(scadFile));

            ProcessStartInfo psi = new ProcessStartInfo(PortablePaths.EngineCom)
            {
                UseShellExecute = false,
                CreateNoWindow = true,
                RedirectStandardOutput = true,
                RedirectStandardError = true,
                StandardOutputEncoding = Encoding.UTF8,
                StandardErrorEncoding = Encoding.UTF8,
                WorkingDirectory = Path.GetDirectoryName(scadFile) ?? PortablePaths.EngineDir,
                Arguments = string.Join(" ", args.ToArray())
            };
            psi.EnvironmentVariables["OPENSCADPATH"] = PortablePaths.LibrariesDir;

            int effectiveTimeout = timeoutMs > 0 ? timeoutMs : 180000;
            ActiveRenderJob activeJob = new ActiveRenderJob
            {
                JobId = string.IsNullOrEmpty(jobId) ? Guid.NewGuid().ToString("N") : jobId,
                Watch = Stopwatch.StartNew(),
                Queued = true,
                Stage = "排队等待几何引擎…"
            };
            Stopwatch queueWatch = activeJob.Watch;

            // Admission control: register before waiting so queued jobs are visible to progress
            // and cancellable (previously a cancelled-but-queued job still ran to completion later).
            lock (ActiveLock)
            {
                if (ActiveJobs.Count >= MaxAdmittedJobs)
                {
                    return ExportResult.FailBusy(
                        string.Format("后台建模队列已满（{0} 个任务进行中），请稍后重试。", ActiveJobs.Count),
                        outputFile);
                }
                ActiveJobs.Add(activeJob);
            }

            bool gateHeld = false;
            try
            {
                while (!gateHeld)
                {
                    if (activeJob.CancelRequested)
                        return ExportResult.Fail("已取消当前三维渲染任务。", outputFile, true, false, queueWatch.ElapsedMilliseconds, 0);
                    // Queue wait and render share one deadline so callers never wait queue + full render timeout.
                    if (effectiveTimeout - queueWatch.ElapsedMilliseconds < MinProcessTimeoutMs)
                        return ExportResult.FailBusy("当前后台建模任务繁忙，排队等待超时，已跳过该任务。", outputFile, queueWatch.ElapsedMilliseconds);
                    gateHeld = ConcurrencyGate.Wait(100);
                }
                int processTimeout = (int)Math.Max(MinProcessTimeoutMs, effectiveTimeout - queueWatch.ElapsedMilliseconds);
                activeJob.Queued = false;
                activeJob.Stage = "正在启动 OpenSCAD Manifold 几何引擎…";

                Stopwatch sw = Stopwatch.StartNew();
                activeJob.Watch = sw;
                StringBuilder outBuf = new StringBuilder();
                StringBuilder errBuf = new StringBuilder();
                bool outTruncated = false;
                bool errTruncated = false;

                long memLimitBytes = MemoryGovernor.GetRenderProcessMemoryLimitBytes();
                using (ProcessJobGuard jobGuard = ProcessJobGuard.CreateMemoryBounded(memLimitBytes))
                using (Process process = new Process { StartInfo = psi })
                {
                    activeJob.JobGuard = jobGuard;
                    activeJob.Process = process;
                    process.OutputDataReceived += delegate(object s, DataReceivedEventArgs e)
                    {
                        if (e.Data == null) return;
                        UpdateStageFromLogLine(activeJob, e.Data);
                        lock (outBuf)
                        {
                            if (outBuf.Length < MaxLogChars)
                                outBuf.AppendLine(e.Data);
                            else if (!outTruncated)
                            {
                                outTruncated = true;
                                outBuf.AppendLine("...[输出日志过长，已自动截断以保护内存]...");
                            }
                        }
                    };
                    process.ErrorDataReceived += delegate(object s, DataReceivedEventArgs e)
                    {
                        if (e.Data == null) return;
                        UpdateStageFromLogLine(activeJob, e.Data);
                        lock (errBuf)
                        {
                            if (errBuf.Length < MaxLogChars)
                                errBuf.AppendLine(e.Data);
                            else if (!errTruncated)
                            {
                                errTruncated = true;
                                errBuf.AppendLine("...[错误/警告日志过长，已自动截断以保护内存]...");
                            }
                        }
                    };

                    if (activeJob.CancelRequested)
                        return ExportResult.Fail("已取消当前三维渲染任务。", outputFile, true, false, 0, 0);

                    if (!process.Start())
                        return ExportResult.Fail("无法启动建模引擎。", outputFile);

                    if (jobGuard == null || !jobGuard.TryAttach(process))
                    {
                        ProcessJobGuard.AttachToHostLifetimeJob(process);
                    }

                    // Close the race where a cancel arrived between dequeue and process start
                    // (CancelJobs saw no process to kill yet).
                    if (activeJob.CancelRequested)
                    {
                        if (jobGuard != null) jobGuard.TerminateAll();
                        TryKillTree(process);
                        return ExportResult.Fail("已取消当前三维渲染任务。", outputFile, true, false, sw.ElapsedMilliseconds, 0);
                    }

                    activeJob.Stage = "正在解析参数化脚本与求值 Manifold 网格…";
                    // Keep Normal priority on >=4-thread CPUs so Windows 10/11 Thread Director schedules Manifold
                    // onto full-clock Performance (P) cores instead of parking BelowNormal processes on E-cores.
                    if (Environment.ProcessorCount <= 2)
                    {
                        try { process.PriorityClass = ProcessPriorityClass.BelowNormal; } catch { }
                    }

                    process.BeginOutputReadLine();
                    process.BeginErrorReadLine();

                    bool exited = process.WaitForExit(processTimeout);
                    long peakMB = jobGuard != null ? jobGuard.ReadPeakMemoryMB() : 0;

                    if (!exited)
                    {
                        if (jobGuard != null) jobGuard.TerminateAll();
                        TryKillTree(process);
                        if (activeJob.CancelRequested)
                        {
                            return ExportResult.Fail("已取消当前三维渲染任务。", outputFile, true, false, sw.ElapsedMilliseconds, peakMB);
                        }
                        return new ExportResult(
                            false,
                            -2,
                            "建模超过限时，已自动中止以保护系统响应。可以把模型拆小、避免高细分 minkowski 或降低 $fn 后再试。",
                            outputFile,
                            sw.ElapsedMilliseconds,
                            peakMB);
                    }

                    try { process.WaitForExit(); } catch { }
                    sw.Stop();
                    peakMB = Math.Max(peakMB, jobGuard != null ? jobGuard.ReadPeakMemoryMB() : 0);

                    if (activeJob.CancelRequested)
                    {
                        return ExportResult.Fail("已取消当前三维渲染任务。", outputFile, true, false, sw.ElapsedMilliseconds, peakMB);
                    }

                    string stdout;
                    string stderr;
                    lock (outBuf) { stdout = outBuf.ToString().Trim(); }
                    lock (errBuf) { stderr = errBuf.ToString().Trim(); }
                    string log = string.IsNullOrEmpty(stdout)
                        ? stderr
                        : (string.IsNullOrEmpty(stderr) ? stdout : stdout + Environment.NewLine + stderr);

                    bool hitOom =
                        (jobGuard != null && jobGuard.HitMemoryCeiling()) ||
                        process.ExitCode == unchecked((int)0xC0000017) ||
                        log.IndexOf("bad_alloc", StringComparison.OrdinalIgnoreCase) >= 0 ||
                        log.IndexOf("out of memory", StringComparison.OrdinalIgnoreCase) >= 0;

                    if (hitOom)
                    {
                        long limitMB = memLimitBytes / (1024L * 1024L);
                        string oomMsg = string.Format(
                            "模型布尔运算超出安全内存上限（单次上限 {0} MB，峰值 {1} MB），已自动拦截以防系统换页卡死。建议降低 $fn、简化 minkowski/hull 或拆分零件后重试。",
                            limitMB, Math.Max(peakMB, limitMB));
                        if (!string.IsNullOrEmpty(log)) oomMsg += Environment.NewLine + log;
                        return ExportResult.Fail(oomMsg, outputFile, false, true, sw.ElapsedMilliseconds, peakMB);
                    }

                    bool produced = File.Exists(outputFile) && new FileInfo(outputFile).Length > 0;
                    if (produced && outputFile.EndsWith(".stl", StringComparison.OrdinalIgnoreCase))
                    {
                        using (var reader = new BinaryReader(File.OpenRead(outputFile)))
                        {
                            reader.BaseStream.Position = 80;
                            produced = reader.BaseStream.Length > 84 && reader.BaseStream.Length == 84L + 50L * reader.ReadUInt32();
                        }
                        if (!produced) log += "\n返回的 STL 为空或不完整。";
                    }
                    if (process.ExitCode != 0 || !produced)
                    {
                        return new ExportResult(false, process.ExitCode, log, outputFile, sw.ElapsedMilliseconds, peakMB);
                    }
                    return new ExportResult(true, process.ExitCode, log, outputFile, sw.ElapsedMilliseconds, peakMB);
                }
            }
            finally
            {
                // Released even if job-guard creation or Process.Start throws (previously the gate could leak
                // and permanently wedge all renders after a single native failure).
                if (gateHeld) ConcurrencyGate.Release();
                lock (ActiveLock) { ActiveJobs.Remove(activeJob); }
            }
        }

        /// <summary>
        /// Replace/move with retry to ride through transient OneDrive / Defender sharing violations.
        /// </summary>
        private static void ReplaceFileWithRetry(string source, string target)
        {
            string fullSource = Path.GetFullPath(source);
            string fullTarget = Path.GetFullPath(target);
            bool sameVolume = string.Equals(
                Path.GetPathRoot(fullSource),
                Path.GetPathRoot(fullTarget),
                StringComparison.OrdinalIgnoreCase);

            string stagedOnTargetVol = fullSource;
            if (!sameVolume)
            {
                stagedOnTargetVol = fullTarget + "." + Guid.NewGuid().ToString("N") + ".tmp";
                File.Copy(fullSource, stagedOnTargetVol, true);
            }

            try
            {
                IOException last = null;
                for (int attempt = 0; attempt < 5; attempt++)
                {
                    try
                    {
                        if (File.Exists(fullTarget)) File.Replace(stagedOnTargetVol, fullTarget, null);
                        else File.Move(stagedOnTargetVol, fullTarget);
                        if (!sameVolume)
                        {
                            try { if (File.Exists(fullSource)) File.Delete(fullSource); } catch { }
                        }
                        return;
                    }
                    catch (IOException ex)
                    {
                        last = ex;
                        Thread.Sleep(60 * (attempt + 1));
                    }
                }
                if (last != null) throw last;
            }
            finally
            {
                if (!sameVolume)
                {
                    try { if (File.Exists(stagedOnTargetVol)) File.Delete(stagedOnTargetVol); } catch { }
                }
            }
        }

        private static void UpdateStageFromLogLine(ActiveRenderJob job, string line)
        {
            if (job == null || string.IsNullOrEmpty(line)) return;
            if (line.IndexOf("Compiling", StringComparison.OrdinalIgnoreCase) >= 0)
                job.Stage = "正在编译 CSG 语法树…";
            else if (line.IndexOf("Manifold", StringComparison.OrdinalIgnoreCase) >= 0 || line.IndexOf("Rendering", StringComparison.OrdinalIgnoreCase) >= 0)
                job.Stage = "正在执行 Manifold 多面体布尔求解…";
            else if (line.IndexOf("Export", StringComparison.OrdinalIgnoreCase) >= 0 || line.IndexOf("Top level", StringComparison.OrdinalIgnoreCase) >= 0)
                job.Stage = "正在导出网格数据…";
        }

        private static readonly Regex HeavyFnRegex = new Regex(@"\$fn\s*=\s*([1-9]\d{2,}|9[6-9])", RegexOptions.Compiled);
        private static readonly Regex HeavyLoopRegex = new Regex(@"for\s*\([^)]*:\s*[1-9]\d{2,}\s*\]", RegexOptions.Compiled);

        private static bool IsLikelyHeavyScad(string code)
        {
            if (string.IsNullOrEmpty(code)) return false;
            if (code.Length > 32000) return true;
            if (code.IndexOf("minkowski", StringComparison.OrdinalIgnoreCase) >= 0) return true;
            if (HeavyFnRegex.IsMatch(code)) return true;
            if (HeavyLoopRegex.IsMatch(code)) return true;
            return false;
        }

        /// <summary>
        /// Renders a workspace directly to a disk file without allocating multi-megabyte byte[] or Base64 strings on the .NET heap.
        /// Enforces MemoryGovernor's unified RAM-tiered mesh size ceiling (64 / 160 / 400 MB).
        /// </summary>
        public ExportResult RenderWorkspaceToFile(
            string mainCode,
            List<KeyValuePair<string, string>> extraFiles,
            string formatExt,
            string targetOutputPath,
            IDictionary<string, object> defines,
            string jobId,
            out uint triangleCount,
            out string memoryNotice)
        {
            triangleCount = 0;
            memoryNotice = MemoryGovernor.PrepareForGeometryRender(IsLikelyHeavyScad(mainCode));

            string workDir = Path.Combine(PortablePaths.AsciiSafeTempRoot, "oscad-work-" + Guid.NewGuid().ToString("N"));
            try
            {
                Directory.CreateDirectory(workDir);
                if (extraFiles != null)
                {
                    foreach (KeyValuePair<string, string> kv in extraFiles)
                    {
                        string rel = (kv.Key ?? "").Replace('/', Path.DirectorySeparatorChar).TrimStart(Path.DirectorySeparatorChar);
                        if (string.IsNullOrEmpty(rel) || rel.IndexOf("..", StringComparison.Ordinal) >= 0) continue;
                        string full = Path.GetFullPath(Path.Combine(workDir, rel));
                        if (!full.StartsWith(workDir, StringComparison.OrdinalIgnoreCase)) continue;
                        Directory.CreateDirectory(Path.GetDirectoryName(full));
                        File.WriteAllText(full, kv.Value ?? "", Utf8NoBom);
                    }
                }
                string mainPath = Path.Combine(workDir, "main.scad");
                File.WriteAllText(mainPath, mainCode ?? "", Utf8NoBom);

                string ext = (formatExt ?? "stl").TrimStart('.').ToLowerInvariant();
                string outPath = Path.Combine(workDir, "out." + ext);
                ExportResult res = ExportSync(mainPath, outPath, 150000, defines, jobId);
                if (res.Ok && File.Exists(outPath))
                {
                    long len = new FileInfo(outPath).Length;
                    long maxMeshBytes = MemoryGovernor.GetMaxMeshBytes();
                    if (len > maxMeshBytes)
                    {
                        long maxMB = maxMeshBytes / (1024L * 1024L);
                        long curMB = len / (1024L * 1024L);
                        return ExportResult.Fail(
                            string.Format("生成的模型网格达 {0} MB，超过当前系统内存档位的安全传输上限 ({1} MB)，已自动拦截以防止界面内存溢出。请使用命令行 --render 直接导出或适当降低 $fn。", curMB, maxMB),
                            outPath,
                            false,
                            true,
                            res.ElapsedMs,
                            res.PeakMemoryMB);
                    }

                    if (ext == "stl" && len >= 84)
                    {
                        try
                        {
                            using (BinaryReader br = new BinaryReader(File.OpenRead(outPath)))
                            {
                                br.BaseStream.Position = 80;
                                uint t = br.ReadUInt32();
                                if (84L + 50L * t == len) triangleCount = t;
                            }
                        }
                        catch { }
                    }

                    string dstDir = Path.GetDirectoryName(Path.GetFullPath(targetOutputPath));
                    if (!string.IsNullOrEmpty(dstDir)) Directory.CreateDirectory(dstDir);
                    if (File.Exists(targetOutputPath)) File.Delete(targetOutputPath);
                    ReplaceFileWithRetry(outPath, targetOutputPath);
                }
                return res;
            }
            finally
            {
                try { if (Directory.Exists(workDir)) Directory.Delete(workDir, true); } catch { }
            }
        }

        public ExportResult RenderWorkspace(string mainCode, List<KeyValuePair<string, string>> extraFiles, string formatExt, out byte[] outputBytes, IDictionary<string, object> defines = null)
        {
            outputBytes = null;
            string tmpTarget = Path.Combine(Path.GetTempPath(), "aiscad-legacy-" + Guid.NewGuid().ToString("N") + "." + (formatExt ?? "stl").TrimStart('.'));
            try
            {
                uint tris;
                string notice;
                ExportResult res = RenderWorkspaceToFile(mainCode, extraFiles, formatExt, tmpTarget, defines, null, out tris, out notice);
                if (res.Ok && File.Exists(tmpTarget))
                {
                    outputBytes = File.ReadAllBytes(tmpTarget);
                }
                return res;
            }
            finally
            {
                try { if (File.Exists(tmpTarget)) File.Delete(tmpTarget); } catch { }
            }
        }

        /// <summary>
        /// Full OpenSCAD CLI compatibility passthrough (`AISCAD -o out.stl -D x=1 in.scad`, `AISCAD.exe -o ...`, `AISCAD.exe cli ...`).
        /// Supports all OpenSCAD 2021-2026 flags, stdin (`-`), binary stdout (`-o -`), multiple `-o` targets,
        /// `.scadz` / `.glb` input-output extensions, legacy `-s` / `-x` aliases, Boost `--render` / `--preview`
        /// normalization, and automatic headless PNG rasterizer fallback when OpenGL/Mesa DLLs are absent.
        /// </summary>
        public static int RunCliPassthrough(string[] rawArgs)
        {
            if (!PortablePaths.EngineReady)
            {
                Console.Error.WriteLine(PortablePaths.EngineMissingMessage);
                return 1;
            }

            List<string> normalized = new List<string>();
            List<string> deferredFlags = new List<string>();
            List<KeyValuePair<string, string>> stagedOutputs = new List<KeyValuePair<string, string>>();
            List<KeyValuePair<string, string>> glbOutputs = new List<KeyValuePair<string, string>>();
            List<string> scadzTargets = new List<string>();
            List<string> pngTargets = new List<string>();
            List<string> tempFilesToClean = new List<string>();
            string callerCwd = Environment.CurrentDirectory;

            Func<string, string> stageOutputIfNonAscii = delegate(string rawOutPath)
            {
                if (string.IsNullOrEmpty(rawOutPath) || rawOutPath == "-") return rawOutPath;
                string fullOut = Path.IsPathRooted(rawOutPath)
                    ? Path.GetFullPath(rawOutPath)
                    : Path.GetFullPath(Path.Combine(callerCwd, rawOutPath));
                string parentDir = Path.GetDirectoryName(fullOut);
                if (!string.IsNullOrEmpty(parentDir)) Directory.CreateDirectory(parentDir);
                if (PortablePaths.IsAsciiPath(fullOut))
                    return fullOut;
                Directory.CreateDirectory(PortablePaths.AsciiSafeTempRoot);
                string ext = Path.GetExtension(fullOut);
                if (string.IsNullOrEmpty(ext)) ext = ".out";
                string staged = Path.Combine(PortablePaths.AsciiSafeTempRoot, "aiscad-cli-out-" + Guid.NewGuid().ToString("N") + ext);
                tempFilesToClean.Add(staged);
                stagedOutputs.Add(new KeyValuePair<string, string>(staged, fullOut));
                return staged;
            };

            Func<string, string> stageInputFileIfNonAscii = delegate(string rawInPath)
            {
                if (string.IsNullOrEmpty(rawInPath) || rawInPath == "-") return rawInPath;
                string cand = Path.IsPathRooted(rawInPath)
                    ? rawInPath
                    : Path.Combine(callerCwd, rawInPath);
                if (!File.Exists(cand)) return rawInPath;
                string fullIn = Path.GetFullPath(cand);
                if (PortablePaths.IsAsciiPath(fullIn)) return fullIn;
                Directory.CreateDirectory(PortablePaths.AsciiSafeTempRoot);
                string ext = Path.GetExtension(fullIn);
                string stagedIn = Path.Combine(PortablePaths.AsciiSafeTempRoot, "aiscad-cli-in-" + Guid.NewGuid().ToString("N") + ext);
                File.Copy(fullIn, stagedIn, true);
                tempFilesToClean.Add(stagedIn);
                return stagedIn;
            };

            bool hasBackend = false;
            bool isInfoOrHelpOnly = false;
            bool usesStdin = false;
            bool wantsPngOrOpenGl = false;
            bool hasAnimate = false;
            string explicitExportFormat = "";
            int imgW = 640;
            int imgH = 480;
            bool ortho = false;
            string firstInputScadPath = "";
            bool afterDoubleDash = false;

            try
            {
                if (rawArgs != null)
                {
                    for (int i = 0; i < rawArgs.Length; i++)
                    {
                        string a = rawArgs[i] ?? "";
                        if (afterDoubleDash)
                        {
                            string resolvedPos = PrepareCliPositionalInput(a, tempFilesToClean, ref usesStdin, ref firstInputScadPath);
                            normalized.Add(resolvedPos);
                            continue;
                        }
                        if (a == "--")
                        {
                            afterDoubleDash = true;
                            normalized.Add("--");
                            continue;
                        }
                        if (a == "-")
                        {
                            usesStdin = true;
                            normalized.Add("-");
                            continue;
                        }

                        if (string.Equals(a, "--info", StringComparison.OrdinalIgnoreCase) ||
                            string.Equals(a, "--help-export", StringComparison.OrdinalIgnoreCase) ||
                            string.Equals(a, "-h", StringComparison.Ordinal) ||
                            string.Equals(a, "--help", StringComparison.OrdinalIgnoreCase))
                        {
                            isInfoOrHelpOnly = true;
                            if (string.Equals(a, "--info", StringComparison.OrdinalIgnoreCase))
                                wantsPngOrOpenGl = true;
                            normalized.Add(a);
                            continue;
                        }

                        if (a.StartsWith("--backend", StringComparison.OrdinalIgnoreCase))
                        {
                            hasBackend = true;
                            normalized.Add(a);
                            if (string.Equals(a, "--backend", StringComparison.OrdinalIgnoreCase) && i + 1 < rawArgs.Length)
                                normalized.Add(rawArgs[++i]);
                            continue;
                        }

                        if (a.StartsWith("--export-format", StringComparison.OrdinalIgnoreCase))
                        {
                            string fmtVal = "";
                            if (a.IndexOf('=') >= 0)
                            {
                                fmtVal = a.Substring(a.IndexOf('=') + 1).Trim();
                                explicitExportFormat = fmtVal;
                                if (string.Equals(fmtVal, "glb", StringComparison.OrdinalIgnoreCase))
                                    normalized.Add("--export-format=binstl");
                                else
                                    normalized.Add(a);
                            }
                            else
                            {
                                fmtVal = (i + 1 < rawArgs.Length) ? (rawArgs[++i] ?? "").Trim() : "";
                                explicitExportFormat = fmtVal;
                                normalized.Add("--export-format");
                                normalized.Add(string.Equals(fmtVal, "glb", StringComparison.OrdinalIgnoreCase) ? "binstl" : fmtVal);
                            }
                            if (string.Equals(fmtVal, "png", StringComparison.OrdinalIgnoreCase))
                                wantsPngOrOpenGl = true;
                            continue;
                        }

                        if (a.StartsWith("--imgsize", StringComparison.OrdinalIgnoreCase))
                        {
                            string szVal = a.IndexOf('=') >= 0
                                ? a.Substring(a.IndexOf('=') + 1)
                                : (i + 1 < rawArgs.Length ? rawArgs[++i] : "");
                            TryParseImgSize(szVal, ref imgW, ref imgH);
                            if (a.IndexOf('=') >= 0) normalized.Add(a);
                            else { normalized.Add("--imgsize"); normalized.Add(szVal); }
                            continue;
                        }

                        if (a.StartsWith("--projection", StringComparison.OrdinalIgnoreCase))
                        {
                            string pVal = a.IndexOf('=') >= 0
                                ? a.Substring(a.IndexOf('=') + 1)
                                : (i + 1 < rawArgs.Length ? rawArgs[++i] : "");
                            if (!string.IsNullOrEmpty(pVal) && pVal.StartsWith("o", StringComparison.OrdinalIgnoreCase))
                                ortho = true;
                            if (a.IndexOf('=') >= 0) normalized.Add(a);
                            else { normalized.Add("--projection"); normalized.Add(pVal); }
                            continue;
                        }

                        if (a.StartsWith("--animate", StringComparison.OrdinalIgnoreCase) &&
                            !a.StartsWith("--animate_sharding", StringComparison.OrdinalIgnoreCase))
                        {
                            hasAnimate = true;
                            wantsPngOrOpenGl = true;
                            if (a.IndexOf('=') >= 0) normalized.Add(a);
                            else
                            {
                                normalized.Add(a);
                                if (i + 1 < rawArgs.Length) normalized.Add(rawArgs[++i]);
                            }
                            continue;
                        }

                        // Boost implicit_value("") guard: bare `--render` or `--preview` immediately before positional file
                        // would otherwise swallow the input `.scad` filename as its option argument.
                        if (string.Equals(a, "--render", StringComparison.OrdinalIgnoreCase) ||
                            string.Equals(a, "--preview", StringComparison.OrdinalIgnoreCase))
                        {
                            wantsPngOrOpenGl = true;
                            string nextTok = (i + 1 < rawArgs.Length) ? (rawArgs[i + 1] ?? "") : "";
                            bool nextIsOption = nextTok.StartsWith("-", StringComparison.Ordinal) && nextTok.Length > 1;
                            bool nextLooksLikeScadInput = !nextIsOption && (
                                nextTok == "-" ||
                                nextTok.EndsWith(".scad", StringComparison.OrdinalIgnoreCase) ||
                                nextTok.EndsWith(".scadz", StringComparison.OrdinalIgnoreCase) ||
                                nextTok.EndsWith(".csg", StringComparison.OrdinalIgnoreCase) ||
                                File.Exists(nextTok));
                            if (nextLooksLikeScadInput || string.IsNullOrEmpty(nextTok))
                            {
                                // Defer to front of command line (before `-o`) so Boost gives it implicit `""`
                                deferredFlags.Add(a);
                            }
                            else
                            {
                                normalized.Add(a);
                            }
                            continue;
                        }

                        // Output target options: `-o`, `--o`, `-o<path>`, `--o=<path>`, plus legacy `-s` / `-x`
                        string outTarget;
                        if (TryExtractOutputOptionValue(rawArgs, ref i, out outTarget))
                        {
                            if (outTarget == "-")
                            {
                                normalized.Add("-o");
                                normalized.Add("-");
                            }
                            else if (outTarget.EndsWith(".glb", StringComparison.OrdinalIgnoreCase) ||
                                     string.Equals(explicitExportFormat, "glb", StringComparison.OrdinalIgnoreCase))
                            {
                                string fullGlb = Path.IsPathRooted(outTarget)
                                    ? Path.GetFullPath(outTarget)
                                    : Path.GetFullPath(Path.Combine(callerCwd, outTarget));
                                Directory.CreateDirectory(PortablePaths.AsciiSafeTempRoot);
                                string tmpStl = Path.Combine(PortablePaths.AsciiSafeTempRoot, "aiscad-cli-glb-" + Guid.NewGuid().ToString("N") + ".stl");
                                tempFilesToClean.Add(tmpStl);
                                normalized.Add("-o");
                                normalized.Add(tmpStl);
                                glbOutputs.Add(new KeyValuePair<string, string>(tmpStl, fullGlb));
                            }
                            else if (outTarget.EndsWith(".scadz", StringComparison.OrdinalIgnoreCase) ||
                                     string.Equals(explicitExportFormat, "scadz", StringComparison.OrdinalIgnoreCase))
                            {
                                string fullScadz = Path.IsPathRooted(outTarget)
                                    ? Path.GetFullPath(outTarget)
                                    : Path.GetFullPath(Path.Combine(callerCwd, outTarget));
                                scadzTargets.Add(fullScadz);
                            }
                            else
                            {
                                string fullOut = Path.IsPathRooted(outTarget)
                                    ? Path.GetFullPath(outTarget)
                                    : Path.GetFullPath(Path.Combine(callerCwd, outTarget));
                                if (fullOut.EndsWith(".png", StringComparison.OrdinalIgnoreCase))
                                {
                                    wantsPngOrOpenGl = true;
                                    pngTargets.Add(fullOut);
                                }
                                normalized.Add("-o");
                                normalized.Add(stageOutputIfNonAscii(fullOut));
                            }
                            continue;
                        }

                        if (a.StartsWith("--summary-file", StringComparison.OrdinalIgnoreCase))
                        {
                            string sfVal = a.IndexOf('=') >= 0
                                ? a.Substring(a.IndexOf('=') + 1)
                                : (i + 1 < rawArgs.Length ? rawArgs[++i] : "");
                            string safeSf = sfVal == "-" ? "-" : stageOutputIfNonAscii(sfVal);
                            normalized.Add("--summary-file");
                            normalized.Add(safeSf);
                            continue;
                        }

                        if (a == "-d" || a == "--d" || a.StartsWith("--d=", StringComparison.Ordinal) ||
                            (a.StartsWith("-d", StringComparison.Ordinal) && a.Length > 2 && a[1] != '-'))
                        {
                            string dVal = (a == "-d" || a == "--d")
                                ? (i + 1 < rawArgs.Length ? rawArgs[++i] : "")
                                : (a.StartsWith("--d=", StringComparison.Ordinal) ? a.Substring(4) : a.Substring(2));
                            normalized.Add("-d");
                            normalized.Add(stageOutputIfNonAscii(dVal));
                            continue;
                        }

                        if (a == "-p" || a == "--p" || a.StartsWith("--p=", StringComparison.Ordinal) ||
                            (a.StartsWith("-p", StringComparison.Ordinal) && a.Length > 2 && a[1] != '-'))
                        {
                            string pFile = (a == "-p" || a == "--p")
                                ? (i + 1 < rawArgs.Length ? rawArgs[++i] : "")
                                : (a.StartsWith("--p=", StringComparison.Ordinal) ? a.Substring(4) : a.Substring(2));
                            normalized.Add("-p");
                            normalized.Add(stageInputFileIfNonAscii(pFile));
                            continue;
                        }

                        // Known value-taking OpenSCAD options (keep option + value paired so value is not treated as positional input)
                        if (IsOpenScadSingleValueFlag(a))
                        {
                            normalized.Add(a);
                            if (i + 1 < rawArgs.Length)
                                normalized.Add(rawArgs[++i]);
                            continue;
                        }

                        if (!a.StartsWith("-", StringComparison.Ordinal))
                        {
                            string resolvedPos = PrepareCliPositionalInput(a, tempFilesToClean, ref usesStdin, ref firstInputScadPath);
                            normalized.Add(resolvedPos);
                            continue;
                        }

                        normalized.Add(a);
                    }
                }

                // Handle `.scadz` conversion targets if requested via `-o out.scadz`
                if (scadzTargets.Count > 0 && !string.IsNullOrEmpty(firstInputScadPath) && File.Exists(firstInputScadPath))
                {
                    foreach (string scadzDst in scadzTargets)
                    {
                        ScadzArchive.ConvertScadFileToScadzFile(firstInputScadPath, scadzDst);
                    }
                    if (!normalized.Contains("-o") && !hasAnimate && !isInfoOrHelpOnly)
                        return 0;
                }

                for (int d = deferredFlags.Count - 1; d >= 0; d--)
                {
                    normalized.Insert(0, deferredFlags[d]);
                }

                if (!hasBackend && !isInfoOrHelpOnly && normalized.Count > 0)
                {
                    normalized.Insert(0, "--backend=Manifold");
                }

                List<string> quotedArgs = new List<string>(normalized.Count);
                foreach (string tok in normalized)
                    quotedArgs.Add(QuoteArgIfNeeded(tok));

                // Select engine binary: if PNG/OpenGL is requested and trimmed portable EngineDir lacks opengl32.dll,
                // prefer installed SystemOpenScadCom when available (with OPENSCADPATH pointing to AISCAD's bundled BOSL2/MCAD).
                string chosenEngineCom = PortablePaths.EngineCom;
                if (wantsPngOrOpenGl &&
                    !File.Exists(Path.Combine(PortablePaths.EngineDir, "opengl32.dll")) &&
                    !string.IsNullOrEmpty(PortablePaths.SystemOpenScadCom) &&
                    File.Exists(PortablePaths.SystemOpenScadCom))
                {
                    chosenEngineCom = PortablePaths.SystemOpenScadCom;
                }

                string libEnv = PortablePaths.LibrariesDir ?? "";
                string workDir = PortablePaths.IsAsciiPath(callerCwd)
                    ? callerCwd
                    : PortablePaths.AsciiSafeTempRoot;
                Directory.CreateDirectory(PortablePaths.AsciiSafeTempRoot);

                ProcessStartInfo psi = new ProcessStartInfo(chosenEngineCom)
                {
                    UseShellExecute = false,
                    CreateNoWindow = true,
                    RedirectStandardInput = usesStdin,
                    RedirectStandardOutput = true,
                    RedirectStandardError = true,
                    WorkingDirectory = Directory.Exists(workDir) ? workDir : PortablePaths.EngineDir,
                    Arguments = string.Join(" ", quotedArgs.ToArray())
                };
                if (!string.IsNullOrEmpty(libEnv))
                {
                    string existingPath = Environment.GetEnvironmentVariable("OPENSCADPATH");
                    psi.EnvironmentVariables["OPENSCADPATH"] = string.IsNullOrEmpty(existingPath)
                        ? libEnv
                        : (existingPath + ";" + libEnv);
                }

                int exitCode;
                using (Process proc = new Process { StartInfo = psi })
                {
                    if (!proc.Start())
                    {
                        Console.Error.WriteLine("无法启动建模引擎。");
                        return 1;
                    }
                    ProcessJobGuard.AttachToHostLifetimeJob(proc);

                    Stream hostOut = Console.OpenStandardOutput();
                    Stream hostErr = Console.OpenStandardError();

                    Thread outPump = new Thread(delegate()
                    {
                        PumpRawStream(proc.StandardOutput.BaseStream, hostOut);
                    }) { IsBackground = true };
                    Thread errPump = new Thread(delegate()
                    {
                        PumpRawStream(proc.StandardError.BaseStream, hostErr);
                    }) { IsBackground = true };
                    outPump.Start();
                    errPump.Start();

                    if (usesStdin)
                    {
                        try
                        {
                            Stream hostIn = Console.OpenStandardInput();
                            PumpRawStream(hostIn, proc.StandardInput.BaseStream);
                        }
                        catch { }
                        try { proc.StandardInput.Close(); } catch { }
                    }

                    proc.WaitForExit();
                    try { outPump.Join(3000); } catch { }
                    try { errPump.Join(3000); } catch { }
                    exitCode = proc.ExitCode;
                }

                // Commit any ASCII-staged output files (`-o`, `-d`, `--summary-file`) back to their non-ASCII target paths
                foreach (KeyValuePair<string, string> kv in stagedOutputs)
                {
                    if (File.Exists(kv.Key))
                    {
                        try { ReplaceFileWithRetry(kv.Key, kv.Value); }
                        catch { try { File.Copy(kv.Key, kv.Value, true); } catch { } }
                    }
                }

                // Post-process any `.glb` output targets from staged binary STL
                if (exitCode == 0)
                {
                    foreach (KeyValuePair<string, string> kv in glbOutputs)
                    {
                        string srcStl = kv.Key;
                        string dstGlb = kv.Value;
                        if (File.Exists(srcStl) && new FileInfo(srcStl).Length > 84)
                        {
                            string gDir = Path.GetDirectoryName(dstGlb);
                            if (!string.IsNullOrEmpty(gDir)) Directory.CreateDirectory(gDir);
                            StlMesh mesh = StlMesh.Load(srcStl);
                            SystemIntegration.ExportStlMeshToGlb(mesh, dstGlb);
                        }
                    }
                }

                // Headless software rasterizer fallback for `-o *.png` if running on a trimmed portable zip without Mesa/OpenGL
                if (pngTargets.Count > 0 && !string.IsNullOrEmpty(firstInputScadPath) && File.Exists(firstInputScadPath))
                {
                    bool anyMissingPng = exitCode != 0;
                    foreach (string pngPath in pngTargets)
                    {
                        if (!File.Exists(pngPath) || new FileInfo(pngPath).Length == 0)
                            anyMissingPng = true;
                    }
                    if (anyMissingPng)
                    {
                        string fallbackStl = Path.Combine(PortablePaths.AsciiSafeTempRoot, "aiscad-png-fb-" + Guid.NewGuid().ToString("N") + ".stl");
                        tempFilesToClean.Add(fallbackStl);
                        ExportResult stlRes = new OpenScadEngine().ExportSync(firstInputScadPath, fallbackStl, 180000);
                        if (stlRes.Ok && File.Exists(fallbackStl))
                        {
                            StlMesh mesh = StlMesh.Load(fallbackStl);
                            foreach (string pngPath in pngTargets)
                            {
                                string pDir = Path.GetDirectoryName(pngPath);
                                if (!string.IsNullOrEmpty(pDir)) Directory.CreateDirectory(pDir);
                                using (System.Drawing.Bitmap bmp = MeshRasterizer.Render(
                                    mesh,
                                    new CameraState(0.75f, 0.55f, 1f, 0f, 0f, ortho),
                                    imgW,
                                    imgH))
                                {
                                    bmp.Save(pngPath, System.Drawing.Imaging.ImageFormat.Png);
                                }
                            }
                            exitCode = 0;
                        }
                    }
                }

                return exitCode;
            }
            finally
            {
                foreach (string f in tempFilesToClean)
                {
                    if (f.IndexOf("::GLB::", StringComparison.Ordinal) >= 0) continue;
                    try { if (File.Exists(f)) File.Delete(f); } catch { }
                }
            }
        }

        private static void PumpRawStream(Stream src, Stream dst)
        {
            if (src == null) return;
            byte[] buf = new byte[16384];
            try
            {
                int n;
                while ((n = src.Read(buf, 0, buf.Length)) > 0)
                {
                    if (dst != null && dst != Stream.Null)
                    {
                        dst.Write(buf, 0, n);
                        dst.Flush();
                    }
                }
            }
            catch { }
        }

        private static void TryParseImgSize(string raw, ref int w, ref int h)
        {
            if (string.IsNullOrEmpty(raw)) return;
            string[] parts = raw.Split(',', 'x', 'X');
            if (parts.Length >= 2)
            {
                int pw, ph;
                if (int.TryParse(parts[0].Trim(), out pw) && int.TryParse(parts[1].Trim(), out ph) && pw > 0 && ph > 0)
                {
                    w = pw;
                    h = ph;
                }
            }
        }

        private static bool TryExtractOutputOptionValue(string[] args, ref int idx, out string outValue)
        {
            outValue = null;
            string a = args[idx] ?? "";
            if (a == "-o" || a == "--o" || a == "-s" || a == "--s" || a == "-x" || a == "--x")
            {
                if (idx + 1 < args.Length)
                {
                    outValue = args[++idx] ?? "";
                    return true;
                }
                return false;
            }
            if (a.StartsWith("--o=", StringComparison.Ordinal) ||
                a.StartsWith("--s=", StringComparison.Ordinal) ||
                a.StartsWith("--x=", StringComparison.Ordinal))
            {
                outValue = a.Substring(4);
                return true;
            }
            if ((a.StartsWith("-o", StringComparison.Ordinal) ||
                 a.StartsWith("-s", StringComparison.Ordinal) ||
                 a.StartsWith("-x", StringComparison.Ordinal)) && a.Length > 2 && a[1] != '-')
            {
                outValue = a.Substring(2);
                return true;
            }
            return false;
        }

        internal static bool IsOpenScadSingleValueFlag(string a)
        {
            if (string.IsNullOrEmpty(a)) return false;
            switch (a)
            {
                case "-o":
                case "--o":
                case "-s":
                case "--s":
                case "-x":
                case "--x":
                case "-O":
                case "--O":
                case "-D":
                case "--D":
                case "-p":
                case "--p":
                case "-P":
                case "--P":
                case "-d":
                case "--d":
                case "-m":
                case "--m":
                case "--export-format":
                case "--enable":
                case "--camera":
                case "--backend":
                case "--imgsize":
                case "--animate":
                case "--animate_sharding":
                case "--view":
                case "--projection":
                case "--csglimit":
                case "--summary":
                case "--summary-file":
                case "--colorscheme":
                case "--trace-depth":
                case "--trace-usermodule-parameters":
                case "--check-parameters":
                case "--check-parameter-ranges":
                case "--debug":
                case "--trust-python":
                case "--python-module":
                    return true;
                default:
                    return false;
            }
        }

        private static string PrepareCliPositionalInput(
            string token,
            List<string> tempFilesToClean,
            ref bool usesStdin,
            ref string firstInputScadPath)
        {
            if (token == "-")
            {
                usesStdin = true;
                return "-";
            }
            string clean = token.Trim();
            string resolvedCandidate = Path.IsPathRooted(clean)
                ? clean
                : Path.Combine(Environment.CurrentDirectory, clean);
            if (resolvedCandidate.EndsWith(".scadz", StringComparison.OrdinalIgnoreCase) && File.Exists(resolvedCandidate))
            {
                Directory.CreateDirectory(PortablePaths.AsciiSafeTempRoot);
                string unpackedScad = Path.Combine(
                    PortablePaths.AsciiSafeTempRoot,
                    "aiscad-cli-scadz-" + Guid.NewGuid().ToString("N") + ".scad");
                string scadSrc = SystemIntegration.ReadScadzMainSource(File.ReadAllBytes(resolvedCandidate));
                File.WriteAllText(unpackedScad, scadSrc, Utf8NoBom);
                tempFilesToClean.Add(unpackedScad);
                if (string.IsNullOrEmpty(firstInputScadPath))
                    firstInputScadPath = unpackedScad;
                return unpackedScad;
            }
            if (File.Exists(resolvedCandidate))
            {
                string fullIn = Path.GetFullPath(resolvedCandidate);
                if (string.IsNullOrEmpty(firstInputScadPath))
                    firstInputScadPath = fullIn;
                if (!PortablePaths.IsAsciiPath(fullIn))
                {
                    Directory.CreateDirectory(PortablePaths.AsciiSafeTempRoot);
                    string ext = Path.GetExtension(fullIn);
                    if (string.IsNullOrEmpty(ext)) ext = ".scad";
                    string stagedScad = Path.Combine(
                        PortablePaths.AsciiSafeTempRoot,
                        "aiscad-cli-scad-" + Guid.NewGuid().ToString("N") + ext);
                    if (ext.Equals(".scad", StringComparison.OrdinalIgnoreCase) ||
                        ext.Equals(".csg", StringComparison.OrdinalIgnoreCase))
                    {
                        string resolvedSrc = ScadzArchive.ResolveScadExternalDependencies(
                            File.ReadAllText(fullIn, Encoding.UTF8),
                            fullIn);
                        File.WriteAllText(stagedScad, resolvedSrc, Utf8NoBom);
                    }
                    else
                    {
                        File.Copy(fullIn, stagedScad, true);
                    }
                    tempFilesToClean.Add(stagedScad);
                    return stagedScad;
                }
                return fullIn;
            }
            return clean;
        }

        public static void LaunchGui(string scadFile)
        {
            if (!FeatureFlags.IsEnabled("legacyOpenScadGui", false)) return;
            if (!File.Exists(PortablePaths.EngineGui)) return;
            ProcessStartInfo psi = new ProcessStartInfo(PortablePaths.EngineGui)
            {
                UseShellExecute = false,
                WorkingDirectory = PortablePaths.EngineDir,
                Arguments = string.IsNullOrEmpty(scadFile) ? "" : QuoteArg(scadFile)
            };
            psi.EnvironmentVariables["OPENSCADPATH"] = PortablePaths.LibrariesDir;
            Process p = Process.Start(psi);
            if (p != null) ProcessJobGuard.AttachToHostLifetimeJob(p);
        }

        private static string QuoteArg(string arg)
        {
            if (string.IsNullOrEmpty(arg)) return "\"\"";
            return "\"" + arg.Replace("\"", "\\\"") + "\"";
        }

        private static string QuoteArgIfNeeded(string arg)
        {
            if (string.IsNullOrEmpty(arg)) return "\"\"";
            if (arg.IndexOfAny(new[] { ' ', '\t', '"' }) >= 0)
                return QuoteArg(arg);
            return arg;
        }

        private static void TryKillTree(Process process)
        {
            if (process == null) return;
            try { if (!process.HasExited) process.Kill(); } catch { }
        }
    }
}
