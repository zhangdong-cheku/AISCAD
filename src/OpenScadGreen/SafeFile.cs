using System;
using System.IO;
using System.Text;

namespace OpenScadGreen
{
    /// <summary>Crash/power-loss safe file writes: write temp, flush to disk, atomically swap, keep one .bak.</summary>
    internal static class SafeFile
    {
        public static void WriteAllBytes(string path, byte[] data)
        {
            string full = Path.GetFullPath(path);
            string dir = Path.GetDirectoryName(full);
            if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);
            string tmp = full + "." + Guid.NewGuid().ToString("N").Substring(0, 8) + ".tmp";
            try
            {
                using (FileStream fs = new FileStream(tmp, FileMode.CreateNew, FileAccess.Write, FileShare.None))
                {
                    fs.Write(data, 0, data.Length);
                    fs.Flush(true);
                }
                if (File.Exists(full))
                {
                    try { File.Replace(tmp, full, full + ".bak"); }
                    catch (IOException) { File.Copy(tmp, full, true); File.Delete(tmp); }
                }
                else File.Move(tmp, full);
            }
            finally
            {
                try { if (File.Exists(tmp)) File.Delete(tmp); } catch { }
            }
        }

        public static void WriteAllText(string path, string text, Encoding enc)
        {
            byte[] body = enc.GetBytes(text ?? "");
            byte[] pre = enc.GetPreamble();
            if (pre.Length > 0)
            {
                byte[] all = new byte[pre.Length + body.Length];
                Buffer.BlockCopy(pre, 0, all, 0, pre.Length);
                Buffer.BlockCopy(body, 0, all, pre.Length, body.Length);
                body = all;
            }
            WriteAllBytes(path, body);
        }

        /// <summary>Read text; if the file is missing/empty/unparsable by caller, fall back to .bak.</summary>
        public static string ReadAllTextOrBackup(string path, Encoding enc)
        {
            try
            {
                if (File.Exists(path))
                {
                    string s = File.ReadAllText(path, enc);
                    if (!string.IsNullOrWhiteSpace(s)) return s;
                }
            }
            catch { }
            string bak = path + ".bak";
            return File.Exists(bak) ? File.ReadAllText(bak, enc) : null;
        }
    }
}