using System;
using System.IO;
using System.Text;

namespace OpenScadGreen
{
    /// <summary>
    /// Thread-safe, size-bounded crash log (data\crash.log, rotated to crash.log.1 at 2 MB).
    /// Frontend log entries are rate-limited so a render loop error storm cannot fill the disk
    /// or serialize every request on file I/O.
    /// </summary>
    internal static class CrashLog
    {
        private const long MaxBytes = 2L * 1024L * 1024L;
        private const int MaxEntryChars = 8000;
        private const int MaxFrontendEntriesPerMinute = 60;
        private static readonly object Sync = new object();
        private static long _windowStartTicks = DateTime.UtcNow.Ticks;
        private static int _windowCount;
        private static int _droppedInWindow;

        public static string LogPath
        {
            get { return Path.Combine(PortablePaths.VolatileDataDir, "crash.log"); }
        }

        public static void Append(string message)
        {
            if (string.IsNullOrEmpty(message)) return;
            if (message.Length > MaxEntryChars)
                message = message.Substring(0, MaxEntryChars) + " …[已截断]";
            try
            {
                lock (Sync)
                {
                    string path = LogPath;
                    Directory.CreateDirectory(Path.GetDirectoryName(path));
                    try
                    {
                        FileInfo fi = new FileInfo(path);
                        if (fi.Exists && fi.Length > MaxBytes)
                        {
                            string rotated = path + ".1";
                            if (File.Exists(rotated)) File.Delete(rotated);
                            File.Move(path, rotated);
                        }
                    }
                    catch { }
                    File.AppendAllText(
                        path,
                        "[" + DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss") + "] " + message + Environment.NewLine,
                        Encoding.UTF8);
                }
            }
            catch { }
        }

        /// <summary>Returns false when the entry was dropped by the rate limiter.</summary>
        public static bool AppendFrontend(string message)
        {
            int dropped = 0;
            lock (Sync)
            {
                long now = DateTime.UtcNow.Ticks;
                if (now - _windowStartTicks > TimeSpan.TicksPerMinute)
                {
                    dropped = _droppedInWindow;
                    _windowStartTicks = now;
                    _windowCount = 0;
                    _droppedInWindow = 0;
                }
                if (_windowCount >= MaxFrontendEntriesPerMinute)
                {
                    _droppedInWindow++;
                    return false;
                }
                _windowCount++;
            }
            if (dropped > 0) Append("[Frontend] 上一分钟内另有 " + dropped + " 条前端错误因限流未记录。");
            Append("[Frontend] " + message);
            return true;
        }
    }
}
