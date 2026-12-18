using System;
using System.Collections.Generic;
using System.IO;
using System.Text;
using System.Web.Script.Serialization;

namespace OpenScadGreen
{
    internal sealed class AppSettings
    {
        private static readonly object SharedLock = new object();
        private static AppSettings _shared;

        public static AppSettings Shared
        {
            get
            {
                lock (SharedLock)
                {
                    if (_shared == null) _shared = Load();
                    return _shared;
                }
            }
        }

        public string LastFile { get; set; }
        public string LastDirectory { get; set; }
        public int WindowX { get; set; }
        public int WindowY { get; set; }
        public int WindowW { get; set; }
        public int WindowH { get; set; }
        public bool Maximized { get; set; }
        public bool Orthographic { get; set; }
        public string Language { get; set; }
        public List<string> Recent { get; set; }

        public AppSettings()
        {
            WindowX = int.MinValue;
            WindowY = int.MinValue;
            WindowW = 1360;
            WindowH = 860;
            Maximized = true;
            Language = "auto";
            Recent = new List<string>();
        }

        private static string FilePath
        {
            get { return Path.Combine(PortablePaths.DataDir, "settings.json"); }
        }

        public static AppSettings Load()
        {
            try
            {
                if (!File.Exists(FilePath))
                    return new AppSettings();
                string json = SafeFile.ReadAllTextOrBackup(FilePath, Encoding.UTF8);
                if (json == null) return new AppSettings();
                JavaScriptSerializer serializer = new JavaScriptSerializer();
                AppSettings loaded = serializer.Deserialize<AppSettings>(json);
                if (loaded == null) return new AppSettings();
                if (loaded.Recent == null) loaded.Recent = new List<string>();
                loaded.Language = UiText.NormalizePref(loaded.Language);
                return loaded;
            }
            catch
            {
                return new AppSettings();
            }
        }

        public void Save()
        {
            lock (SharedLock)
            {
                try
                {
                    Directory.CreateDirectory(PortablePaths.DataDir);
                    JavaScriptSerializer serializer = new JavaScriptSerializer();
                    SafeFile.WriteAllText(FilePath, serializer.Serialize(this), new UTF8Encoding(false));
                }
                catch
                {
                    // Ignore settings write failure on read-only paths.
                }
            }
        }

        public void SetLanguage(string pref)
        {
            string normalized = UiText.NormalizePref(pref);
            bool changed = false;
            lock (SharedLock)
            {
                if (!string.Equals(Language, normalized, StringComparison.OrdinalIgnoreCase))
                {
                    Language = normalized;
                    changed = true;
                }
                Save();
            }
            if (changed)
            {
                UiText.NotifyLanguageChanged();
            }
        }

        public void Remember(string path)
        {
            if (string.IsNullOrEmpty(path)) return;
            lock (SharedLock)
            {
                LastFile = path;
                LastDirectory = Path.GetDirectoryName(path);
                Recent.RemoveAll(delegate(string item) { return string.Equals(item, path, StringComparison.OrdinalIgnoreCase); });
                Recent.Insert(0, path);
                if (Recent.Count > 10)
                    Recent.RemoveRange(10, Recent.Count - 10);
            }
        }
    }
}
