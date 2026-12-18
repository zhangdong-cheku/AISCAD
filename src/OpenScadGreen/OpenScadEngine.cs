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
        /// OpenSCAD CLI compatibility passthrough (`AISCAD.exe cli -o out.stl -D x=1 in.scad`).
        /// </summary>
        public static int RunCliPassthrough(string[] rawArgs)
        {
            if (!PortablePaths.EngineReady)
            {
                Console.Error.WriteLine(PortablePaths.EngineMissingMessage);
                return 1;
            }

            List<string> args = new List<string>();
            bool hasBackend = false;
            if (rawArgs != null)
            {
                for (int i = 0; i < rawArgs.Length; i++)
                {
                    string a = rawArgs[i] ?? "";
                    if (a.StartsWith("--backend", StringComparison.OrdinalIgnoreCase))
                        hasBackend = true;
                    args.Add(QuoteArgIfNeeded(a));
                }
            }
            if (!hasBackend && args.Count > 0)
            {
                args.Insert(0, "--backend=Manifold");
            }

            ProcessStartInfo psi = new ProcessStartInfo(PortablePaths.EngineCom)
            {
                UseShellExecute = false,
                CreateNoWindow = true,
                RedirectStandardOutput = true,
                RedirectStandardError = true,
                StandardOutputEncoding = Encoding.UTF8,
                StandardErrorEncoding = Encoding.UTF8,
                WorkingDirectory = Environment.CurrentDirectory,
                Arguments = string.Join(" ", args.ToArray())
            };
            psi.EnvironmentVariables["OPENSCADPATH"] = PortablePaths.LibrariesDir;

            using (Process proc = new Process { StartInfo = psi })
            {
                proc.OutputDataReceived += delegate(object s, DataReceivedEventArgs e)
                {
                    if (e.Data != null) Console.Out.WriteLine(e.Data);
                };
                proc.ErrorDataReceived += delegate(object s, DataReceivedEventArgs e)
                {
                    if (e.Data != null) Console.Error.WriteLine(e.Data);
                };
                if (!proc.Start())
                {
                    Console.Error.WriteLine("无法启动建模引擎。");
                    return 1;
                }
                ProcessJobGuard.AttachToHostLifetimeJob(proc);
                proc.BeginOutputReadLine();
                proc.BeginErrorReadLine();
                proc.WaitForExit();
                return proc.ExitCode;
            }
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
