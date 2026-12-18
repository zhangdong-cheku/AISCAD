using System;
using System.Globalization;

namespace OpenScadGreen
{
    internal static class UiText
    {
        public static event Action LanguageChanged;

        public static string NormalizePref(string raw)
        {
            if (string.IsNullOrEmpty(raw)) return "auto";
            string s = raw.Trim().ToLowerInvariant();
            if (s == "zh" || s.StartsWith("zh-")) return "zh";
            if (s == "en" || s.StartsWith("en-")) return "en";
            return "auto";
        }

        public static string GetSystemLocale()
        {
            try
            {
                string name = CultureInfo.CurrentUICulture.Name;
                if (!string.IsNullOrEmpty(name)) return name;
            }
            catch { }
            return "zh-CN";
        }

        public static string GetSystemTwoLetterLang()
        {
            try
            {
                string iso = CultureInfo.CurrentUICulture.TwoLetterISOLanguageName;
                if (string.Equals(iso, "zh", StringComparison.OrdinalIgnoreCase))
                    return "zh";
            }
            catch { }
            return "en";
        }

        public static string GetEffectiveLang()
        {
            string pref = NormalizePref(AppSettings.Shared.Language);
            if (pref == "zh") return "zh";
            if (pref == "en") return "en";
            return GetSystemTwoLetterLang();
        }

        public static bool IsEnglish
        {
            get { return string.Equals(GetEffectiveLang(), "en", StringComparison.Ordinal); }
        }

        public static string Pick(string zh, string en)
        {
            return IsEnglish ? en : zh;
        }

        public static void NotifyLanguageChanged()
        {
            Action handler = LanguageChanged;
            if (handler != null)
            {
                try { handler(); }
                catch { }
            }
        }
    }
}
