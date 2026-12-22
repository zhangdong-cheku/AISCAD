using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using Microsoft.Win32;

namespace OpenScadGreen
{
    internal static class SystemIntegration
    {
        public const string ProgId = "AISCAD.scadz";
        public const string ScadProgId = "AISCAD.scad";
        public const string CsgProgId = "AISCAD.csg";
        private const string LegacyProgId = "OpenSCADGreen.scadz";
        private const string LegacyScadProgId = "OpenSCADGreen.scad";
        private const uint SHCNE_ASSOCCHANGED = 0x08000000;
        private const uint SHCNF_IDLIST = 0x0000;

        [DllImport("shell32.dll")]
        private static extern void SHChangeNotify(uint wEventId, uint uFlags, IntPtr dwItem1, IntPtr dwItem2);

        private static void RegisterSingleExtension(
            string ext,
            string progId,
            string friendlyDesc,
            string contentType,
            string perceivedType,
            string command,
            string icon)
        {
            using (RegistryKey extKey = Registry.CurrentUser.CreateSubKey(@"Software\Classes\" + ext))
            {
                if (extKey != null)
                {
                    extKey.SetValue("", progId, RegistryValueKind.String);
                    extKey.SetValue("Content Type", contentType, RegistryValueKind.String);
                    if (!string.IsNullOrEmpty(perceivedType))
                        extKey.SetValue("PerceivedType", perceivedType, RegistryValueKind.String);
                    using (RegistryKey owp = extKey.CreateSubKey("OpenWithProgids"))
                    {
                        if (owp != null) owp.SetValue(progId, new byte[0], RegistryValueKind.None);
                    }
                }
            }

            using (RegistryKey progKey = Registry.CurrentUser.CreateSubKey(@"Software\Classes\" + progId))
            {
                if (progKey != null)
                {
                    progKey.SetValue("", friendlyDesc, RegistryValueKind.String);
                    progKey.SetValue("FriendlyTypeName", friendlyDesc, RegistryValueKind.String);
                    using (RegistryKey iconKey = progKey.CreateSubKey("DefaultIcon"))
                    {
                        if (iconKey != null) iconKey.SetValue("", icon, RegistryValueKind.String);
                    }
                    using (RegistryKey openKey = progKey.CreateSubKey(@"shell\open"))
                    {
                        if (openKey != null)
                        {
                            openKey.SetValue("FriendlyAppName", AppInfo.DisplayName, RegistryValueKind.String);
                        }
                    }
                    using (RegistryKey cmdKey = progKey.CreateSubKey(@"shell\open\command"))
                    {
                        if (cmdKey != null) cmdKey.SetValue("", command, RegistryValueKind.String);
                    }
                }
            }
        }

        private static void RegisterAppCapabilities(string command, string icon)
        {
            const string capPath = @"Software\AISCAD\Capabilities";
            using (RegistryKey capKey = Registry.CurrentUser.CreateSubKey(capPath))
            {
                if (capKey != null)
                {
                    capKey.SetValue("ApplicationName", AppInfo.DisplayName, RegistryValueKind.String);
                    capKey.SetValue(
                        "ApplicationDescription",
                        "AISCAD 参数化三维建模与多对象拆装工作台 (.scadz / .scad)",
                        RegistryValueKind.String);
                    using (RegistryKey iconKey = capKey.CreateSubKey("DefaultIcon"))
                    {
                        if (iconKey != null) iconKey.SetValue("", icon, RegistryValueKind.String);
                    }
                    using (RegistryKey faKey = capKey.CreateSubKey("FileAssociations"))
                    {
                        if (faKey != null)
                        {
                            faKey.SetValue(".scadz", ProgId, RegistryValueKind.String);
                            faKey.SetValue(".scad", ScadProgId, RegistryValueKind.String);
                            faKey.SetValue(".csg", CsgProgId, RegistryValueKind.String);
                        }
                    }
                    using (RegistryKey cmdKey = capKey.CreateSubKey(@"shell\open\command"))
                    {
                        if (cmdKey != null) cmdKey.SetValue("", command, RegistryValueKind.String);
                    }
                }
            }

            using (RegistryKey regApps = Registry.CurrentUser.CreateSubKey(@"Software\RegisteredApplications"))
            {
                if (regApps != null)
                {
                    regApps.SetValue("AISCAD", capPath, RegistryValueKind.String);
                }
            }
        }

        private static void SyncExplorerFileExtPreferences(
            string ext,
            string progId,
            string exeName,
            out string foreignUserChoice)
        {
            foreignUserChoice = "";
            string basePath = @"Software\Microsoft\Windows\CurrentVersion\Explorer\FileExts\" + ext;
            try
            {
                using (RegistryKey owp = Registry.CurrentUser.CreateSubKey(basePath + @"\OpenWithProgids"))
                {
                    if (owp != null)
                    {
                        owp.SetValue(progId, new byte[0], RegistryValueKind.None);
                    }
                }

                using (RegistryKey owl = Registry.CurrentUser.CreateSubKey(basePath + @"\OpenWithList"))
                {
                    if (owl != null)
                    {
                        string mru = Convert.ToString(owl.GetValue("MRUList")) ?? "";
                        char assignedSlot = '\0';
                        for (char c = 'a'; c <= 'z'; c++)
                        {
                            string slotVal = Convert.ToString(owl.GetValue(c.ToString()));
                            if (!string.IsNullOrEmpty(slotVal) &&
                                string.Equals(slotVal, exeName, StringComparison.OrdinalIgnoreCase))
                            {
                                assignedSlot = c;
                                break;
                            }
                        }

                        if (assignedSlot == '\0')
                        {
                            for (char c = 'a'; c <= 'z'; c++)
                            {
                                string existing = Convert.ToString(owl.GetValue(c.ToString()));
                                if (string.IsNullOrEmpty(existing))
                                {
                                    assignedSlot = c;
                                    owl.SetValue(c.ToString(), exeName, RegistryValueKind.String);
                                    break;
                                }
                            }
                        }

                        if (assignedSlot != '\0')
                        {
                            StringBuilder sb = new StringBuilder();
                            sb.Append(assignedSlot);
                            for (int i = 0; i < mru.Length; i++)
                            {
                                char ch = mru[i];
                                if (ch >= 'a' && ch <= 'z' && ch != assignedSlot && sb.ToString().IndexOf(ch) < 0)
                                    sb.Append(ch);
                            }
                            string nextMru = sb.ToString();
                            if (!string.Equals(mru, nextMru, StringComparison.Ordinal))
                            {
                                owl.SetValue("MRUList", nextMru, RegistryValueKind.String);
                            }
                        }
                    }
                }

                using (RegistryKey uc = Registry.CurrentUser.OpenSubKey(basePath + @"\UserChoice", false))
                {
                    if (uc != null)
                    {
                        string ucProgId = (Convert.ToString(uc.GetValue("ProgId")) ?? "").Trim();
                        if (!string.IsNullOrEmpty(ucProgId) &&
                            !string.Equals(ucProgId, progId, StringComparison.OrdinalIgnoreCase) &&
                            !string.Equals(ucProgId, LegacyProgId, StringComparison.OrdinalIgnoreCase) &&
                            !string.Equals(ucProgId, LegacyScadProgId, StringComparison.OrdinalIgnoreCase) &&
                            !string.Equals(ucProgId, "Mokode" + ext, StringComparison.OrdinalIgnoreCase) &&
                            !string.Equals(ucProgId, @"Applications\" + exeName, StringComparison.OrdinalIgnoreCase))
                        {
                            foreignUserChoice = ucProgId;
                        }
                    }
                }
            }
            catch { }
        }

        private static bool IsAssociationAlreadyCurrent(string exeName, string command)
        {
            try
            {
                using (RegistryKey extScadz = Registry.CurrentUser.OpenSubKey(@"Software\Classes\.scadz", false))
                using (RegistryKey extScad = Registry.CurrentUser.OpenSubKey(@"Software\Classes\.scad", false))
                using (RegistryKey extCsg = Registry.CurrentUser.OpenSubKey(@"Software\Classes\.csg", false))
                using (RegistryKey k1 = Registry.CurrentUser.OpenSubKey(@"Software\Classes\" + ProgId + @"\shell\open\command", false))
                using (RegistryKey k2 = Registry.CurrentUser.OpenSubKey(@"Software\Classes\" + ScadProgId + @"\shell\open\command", false))
                using (RegistryKey k3 = Registry.CurrentUser.OpenSubKey(@"Software\Classes\" + CsgProgId + @"\shell\open\command", false))
                using (RegistryKey regApps = Registry.CurrentUser.OpenSubKey(@"Software\RegisteredApplications", false))
                using (RegistryKey owl1 = Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Explorer\FileExts\.scadz\OpenWithList", false))
                using (RegistryKey owl2 = Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Explorer\FileExts\.scad\OpenWithList", false))
                {
                    if (extScadz == null || extScad == null || extCsg == null || k1 == null || k2 == null || k3 == null || regApps == null || owl1 == null || owl2 == null)
                        return false;
                    if (!string.Equals(Convert.ToString(extScadz.GetValue("")), ProgId, StringComparison.OrdinalIgnoreCase))
                        return false;
                    if (!string.Equals(Convert.ToString(extScad.GetValue("")), ScadProgId, StringComparison.OrdinalIgnoreCase))
                        return false;
                    if (!string.Equals(Convert.ToString(extCsg.GetValue("")), CsgProgId, StringComparison.OrdinalIgnoreCase))
                        return false;
                    if (!string.Equals(Convert.ToString(k1.GetValue("")), command, StringComparison.OrdinalIgnoreCase))
                        return false;
                    if (!string.Equals(Convert.ToString(k2.GetValue("")), command, StringComparison.OrdinalIgnoreCase))
                        return false;
                    if (!string.Equals(Convert.ToString(k3.GetValue("")), command, StringComparison.OrdinalIgnoreCase))
                        return false;
                    if (string.IsNullOrEmpty(Convert.ToString(regApps.GetValue("AISCAD"))))
                        return false;

                    string mru1 = Convert.ToString(owl1.GetValue("MRUList")) ?? "";
                    string mru2 = Convert.ToString(owl2.GetValue("MRUList")) ?? "";
                    if (mru1.Length == 0 || mru2.Length == 0)
                        return false;
                    if (!string.Equals(Convert.ToString(owl1.GetValue(mru1[0].ToString())), exeName, StringComparison.OrdinalIgnoreCase))
                        return false;
                    if (!string.Equals(Convert.ToString(owl2.GetValue(mru2[0].ToString())), exeName, StringComparison.OrdinalIgnoreCase))
                        return false;
                    return true;
                }
            }
            catch
            {
                return false;
            }
        }

        /// <summary>
        /// Registers both `.scadz` single-file project and `.scad` parametric script associations under HKCU
        /// (no admin privileges needed, Win7/10/11 compatible) so double-clicking any `.scad` or `.scadz`
        /// automatically launches AISCAD (or forwards to the running AISCAD window via Named Pipe).
        /// </summary>
        public static bool EnsureScadzAssociation(out string message, bool forceShellNotify = false)
        {
            try
            {
                string exe = PortablePaths.ExePath;
                if (!string.IsNullOrEmpty(exe) && exe.EndsWith(".com", StringComparison.OrdinalIgnoreCase))
                {
                    string guiExe = Path.ChangeExtension(exe, ".exe");
                    if (File.Exists(guiExe)) exe = guiExe;
                }
                string exeName = Path.GetFileName(exe);
                if (string.IsNullOrEmpty(exeName)) exeName = "AISCAD.exe";
                string command = "\"" + exe + "\" \"%1\"";
                string icon = "\"" + exe + "\",0";

                bool alreadyCurrent = IsAssociationAlreadyCurrent(exeName, command);

                RegisterSingleExtension(
                    ".scadz",
                    ProgId,
                    "AISCAD 单文件装配项目 (.scadz)",
                    "application/x-openscad-scadz",
                    "document",
                    command,
                    icon);

                RegisterSingleExtension(
                    ".scad",
                    ScadProgId,
                    "OpenSCAD 参数化三维脚本 - AISCAD 多对象拆装模式 (.scad)",
                    "application/x-openscad",
                    "text",
                    command,
                    icon);

                RegisterSingleExtension(
                    ".csg",
                    CsgProgId,
                    "OpenSCAD CSG 几何语法树 - AISCAD (.csg)",
                    "application/x-openscad-csg",
                    "text",
                    command,
                    icon);

                // Migrate legacy OpenSCADGreen.* & Mokode.* ProgId commands to current exe so existing shell caches never point to stale paths
                TryMigrateLegacyProgId(LegacyProgId, "AISCAD 单文件装配项目 (.scadz)", command, icon);
                TryMigrateLegacyProgId(LegacyScadProgId, "OpenSCAD 参数化三维脚本 - AISCAD (.scad)", command, icon);
                TryMigrateLegacyProgId("Mokode.scadz", "AISCAD 单文件装配项目 (.scadz)", command, icon);
                TryMigrateLegacyProgId("Mokode.scad", "OpenSCAD 参数化三维脚本 - AISCAD (.scad)", command, icon);

                using (RegistryKey appKey = Registry.CurrentUser.CreateSubKey(@"Software\Classes\Applications\" + exeName))
                {
                    if (appKey != null)
                    {
                        appKey.SetValue("FriendlyAppName", AppInfo.DisplayName, RegistryValueKind.String);
                        using (RegistryKey iconKey = appKey.CreateSubKey("DefaultIcon"))
                        {
                            if (iconKey != null) iconKey.SetValue("", icon, RegistryValueKind.String);
                        }
                        using (RegistryKey cmdKey = appKey.CreateSubKey(@"shell\open\command"))
                        {
                            if (cmdKey != null) cmdKey.SetValue("", command, RegistryValueKind.String);
                        }
                        using (RegistryKey supKey = appKey.CreateSubKey("SupportedTypes"))
                        {
                            if (supKey != null)
                            {
                                supKey.SetValue(".scadz", "", RegistryValueKind.String);
                                supKey.SetValue(".scad", "", RegistryValueKind.String);
                                supKey.SetValue(".csg", "", RegistryValueKind.String);
                            }
                        }
                    }
                }

                RegisterAppCapabilities(command, icon);

                string foreignScadzChoice;
                string foreignScadChoice;
                string foreignCsgChoice;
                SyncExplorerFileExtPreferences(".scadz", ProgId, exeName, out foreignScadzChoice);
                SyncExplorerFileExtPreferences(".scad", ScadProgId, exeName, out foreignScadChoice);
                SyncExplorerFileExtPreferences(".csg", CsgProgId, exeName, out foreignCsgChoice);

                if (!alreadyCurrent || forceShellNotify)
                {
                    try { SHChangeNotify(SHCNE_ASSOCCHANGED, SHCNF_IDLIST, IntPtr.Zero, IntPtr.Zero); }
                    catch { }
                }

                List<string> lockedHints = new List<string>();
                if (!string.IsNullOrEmpty(foreignScadzChoice))
                    lockedHints.Add(".scadz(当前被系统锁定为 " + foreignScadzChoice + ")");
                if (!string.IsNullOrEmpty(foreignScadChoice))
                    lockedHints.Add(".scad(当前被系统锁定为 " + foreignScadChoice + ")");

                if (lockedHints.Count > 0)
                {
                    message = "已注册 .scadz、.scad 与 .csg 到 " + exe + "；检测到 Windows 默认应用曾手动锁定 " +
                              string.Join("、", lockedHints.ToArray()) +
                              "，如需接管双击请右键文件 → 打开方式 → 选择 AISCAD 并勾选“始终使用”。";
                }
                else
                {
                    message = "已成功将 .scadz、.scad 与 .csg (OpenSCAD) 文件打开关联到 " + exe;
                }
                return true;
            }
            catch (Exception ex)
            {
                message = "关联 .scadz / .scad 文件失败：" + ex.Message;
                return false;
            }
        }

        private static void TryMigrateLegacyProgId(string legacyProgId, string friendlyDesc, string command, string icon)
        {
            try
            {
                using (RegistryKey existing = Registry.CurrentUser.OpenSubKey(@"Software\Classes\" + legacyProgId, true))
                {
                    if (existing != null)
                    {
                        existing.SetValue("", friendlyDesc, RegistryValueKind.String);
                        using (RegistryKey iconKey = existing.CreateSubKey("DefaultIcon"))
                        {
                            if (iconKey != null) iconKey.SetValue("", icon, RegistryValueKind.String);
                        }
                        using (RegistryKey cmdKey = existing.CreateSubKey(@"shell\open\command"))
                        {
                            if (cmdKey != null) cmdKey.SetValue("", command, RegistryValueKind.String);
                        }
                    }
                }
            }
            catch { }
        }

        /// <summary>
        /// Creates a Windows Desktop shortcut (`AISCAD.lnk`).
        /// Uses built-in WScript.Shell COM so no external DLLs are required on Win7/10/11.
        /// </summary>
        public static bool CreateDesktopShortcut(out string message)
        {
            try
            {
                string desktop = Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory);
                string lnkPath = Path.Combine(desktop, "AISCAD.lnk");
                Type shellType = Type.GetTypeFromProgID("WScript.Shell");
                if (shellType == null)
                {
                    message = "系统未找到 WScript.Shell 组件，无法创建快捷方式。";
                    return false;
                }

                string targetExe = PortablePaths.ExePath;
                if (!string.IsNullOrEmpty(targetExe) && targetExe.EndsWith(".com", StringComparison.OrdinalIgnoreCase))
                {
                    string guiExe = Path.ChangeExtension(targetExe, ".exe");
                    if (File.Exists(guiExe)) targetExe = guiExe;
                }
                object shell = Activator.CreateInstance(shellType);
                try
                {
                    object shortcut = shellType.InvokeMember("CreateShortcut", BindingFlags.InvokeMethod, null, shell, new object[] { lnkPath });
                    Type scType = shortcut.GetType();
                    scType.InvokeMember("TargetPath", BindingFlags.SetProperty, null, shortcut, new object[] { targetExe });
                    scType.InvokeMember("WorkingDirectory", BindingFlags.SetProperty, null, shortcut, new object[] { PortablePaths.AppRoot });
                    scType.InvokeMember("IconLocation", BindingFlags.SetProperty, null, shortcut, new object[] { targetExe + ",0" });
                    scType.InvokeMember("Description", BindingFlags.SetProperty, null, shortcut, new object[] { "AISCAD " + AppInfo.Version + " — 用代码设计可以动起来的机器 (墨刻具身工场 · 张工的车库 出品)" });
                    scType.InvokeMember("Save", BindingFlags.InvokeMethod, null, shortcut, null);
                }
                finally
                {
                    if (Marshal.IsComObject(shell))
                        Marshal.ReleaseComObject(shell);
                }

                message = "已创建桌面快捷方式：" + lnkPath;
                return true;
            }
            catch (Exception ex)
            {
                message = "创建桌面快捷方式失败：" + ex.Message;
                return false;
            }
        }

        /// <summary>
        /// Packs an OpenSCAD script into a valid single-file `.scadz` PKZIP archive (compatible with Studio JS).
        /// </summary>
        public static byte[] BuildSimpleScadz(string title, string scadSource)
        {
            return ScadzArchive.ScadToScadz(scadSource, title);
        }

        /// <summary>
        /// Converts a `.scadz` single-file project (inlining any `parts/*.scad` modules) into a standalone `.scad` script.
        /// </summary>
        public static string ReadScadzMainSource(byte[] bytes)
        {
            return ScadzArchive.ScadzToScad(bytes);
        }

        /// <summary>
        /// Exports an StlMesh directly to Binary glTF 2.0 (`.glb`) in pure .NET 4.0 (used by CLI / native mode).
        /// </summary>
        public static void ExportStlMeshToGlb(StlMesh mesh, string outputPath)
        {
            int vertCount = mesh.Positions.Length;
            float[] posData = new float[vertCount * 3];
            float[] normData = new float[vertCount * 3];
            float minX = float.MaxValue, minY = float.MaxValue, minZ = float.MaxValue;
            float maxX = float.MinValue, maxY = float.MinValue, maxZ = float.MinValue;

            for (int i = 0; i < vertCount; i += 3)
            {
                Vec3 a0 = mesh.Positions[i];
                Vec3 b0 = mesh.Positions[i + 1];
                Vec3 c0 = mesh.Positions[i + 2];
                // Convert Z-up (OpenSCAD) to Y-up (glTF 2.0): (x, z, -y)
                Vec3 a = new Vec3(a0.X, a0.Z, -a0.Y);
                Vec3 b = new Vec3(b0.X, b0.Z, -b0.Y);
                Vec3 c = new Vec3(c0.X, c0.Z, -c0.Y);
                Vec3 n = Vec3.Normalize(Vec3.Cross(b - a, c - a));
                int idx0 = i * 3;
                posData[idx0] = a.X; posData[idx0 + 1] = a.Y; posData[idx0 + 2] = a.Z;
                normData[idx0] = n.X; normData[idx0 + 1] = n.Y; normData[idx0 + 2] = n.Z;
                if (a.X < minX) minX = a.X; if (a.Y < minY) minY = a.Y; if (a.Z < minZ) minZ = a.Z;
                if (a.X > maxX) maxX = a.X; if (a.Y > maxY) maxY = a.Y; if (a.Z > maxZ) maxZ = a.Z;

                int idx1 = idx0 + 3;
                posData[idx1] = b.X; posData[idx1 + 1] = b.Y; posData[idx1 + 2] = b.Z;
                normData[idx1] = n.X; normData[idx1 + 1] = n.Y; normData[idx1 + 2] = n.Z;
                if (b.X < minX) minX = b.X; if (b.Y < minY) minY = b.Y; if (b.Z < minZ) minZ = b.Z;
                if (b.X > maxX) maxX = b.X; if (b.Y > maxY) maxY = b.Y; if (b.Z > maxZ) maxZ = b.Z;

                int idx2 = idx0 + 6;
                posData[idx2] = c.X; posData[idx2 + 1] = c.Y; posData[idx2 + 2] = c.Z;
                normData[idx2] = n.X; normData[idx2 + 1] = n.Y; normData[idx2 + 2] = n.Z;
                if (c.X < minX) minX = c.X; if (c.Y < minY) minY = c.Y; if (c.Z < minZ) minZ = c.Z;
                if (c.X > maxX) maxX = c.X; if (c.Y > maxY) maxY = c.Y; if (c.Z > maxZ) maxZ = c.Z;
            }

            int posBytesLen = posData.Length * 4;
            int normBytesLen = normData.Length * 4;
            int binLen = posBytesLen + normBytesLen;
            int binPad = (4 - (binLen % 4)) % 4;
            int binChunkLen = binLen + binPad;

            string json = string.Format(
                CultureInfo.InvariantCulture,
                "{{\"asset\":{{\"version\":\"2.0\",\"generator\":\"AISCAD " + AppInfo.Version + "\"}}," +
                "\"scene\":0,\"scenes\":[{{\"nodes\":[0]}}]," +
                "\"nodes\":[{{\"mesh\":0,\"name\":\"OpenSCAD_Model\"}}]," +
                "\"materials\":[{{\"name\":\"OpenSCAD_Gold\",\"pbrMetallicRoughness\":{{\"baseColorFactor\":[0.976,0.843,0.173,1.0],\"metallicFactor\":0.08,\"roughnessFactor\":0.42}}}}]," +
                "\"meshes\":[{{\"primitives\":[{{\"attributes\":{{\"POSITION\":0,\"NORMAL\":1}},\"material\":0}}]}}]," +
                "\"buffers\":[{{\"byteLength\":{0}}}]," +
                "\"bufferViews\":[{{\"buffer\":0,\"byteOffset\":0,\"byteLength\":{1},\"target\":34962}},{{\"buffer\":0,\"byteOffset\":{1},\"byteLength\":{2},\"target\":34962}}]," +
                "\"accessors\":[{{\"bufferView\":0,\"componentType\":5126,\"count\":{3},\"type\":\"VEC3\",\"min\":[{4:0.#####},{5:0.#####},{6:0.#####}],\"max\":[{7:0.#####},{8:0.#####},{9:0.#####}]}}," +
                "{{\"bufferView\":1,\"componentType\":5126,\"count\":{3},\"type\":\"VEC3\"}}]}}",
                binLen, posBytesLen, normBytesLen, vertCount, minX, minY, minZ, maxX, maxY, maxZ);

            byte[] jsonBytes = Encoding.UTF8.GetBytes(json);
            int jsonPad = (4 - (jsonBytes.Length % 4)) % 4;
            int jsonChunkLen = jsonBytes.Length + jsonPad;
            int totalLength = 12 + 8 + jsonChunkLen + 8 + binChunkLen;

            Directory.CreateDirectory(Path.GetDirectoryName(Path.GetFullPath(outputPath)));
            using (FileStream fs = File.Create(outputPath))
            using (BinaryWriter bw = new BinaryWriter(fs))
            {
                bw.Write((uint)0x46546C67); // "glTF"
                bw.Write((uint)2);          // version 2
                bw.Write((uint)totalLength);

                bw.Write((uint)jsonChunkLen);
                bw.Write((uint)0x4E4F534A); // "JSON"
                bw.Write(jsonBytes);
                for (int i = 0; i < jsonPad; i++) bw.Write((byte)0x20);

                bw.Write((uint)binChunkLen);
                bw.Write((uint)0x004E4942); // "BIN\0"
                bw.Flush();
                WriteFloatArrayChunked(fs, posData, posBytesLen);
                WriteFloatArrayChunked(fs, normData, normBytesLen);
                for (int i = 0; i < binPad; i++) fs.WriteByte(0x00);
            }
        }

        private static void WriteFloatArrayChunked(Stream dst, float[] src, int totalBytes)
        {
            byte[] chunk = new byte[65536];
            int offset = 0;
            while (offset < totalBytes)
            {
                int take = totalBytes - offset;
                if (take > chunk.Length) take = chunk.Length;
                Buffer.BlockCopy(src, offset, chunk, 0, take);
                dst.Write(chunk, 0, take);
                offset += take;
            }
        }

        private static string EscapeJson(string s)
        {
            return s.Replace("\\", "\\\\").Replace("\"", "\\\"").Replace("\r", "\\r").Replace("\n", "\\n").Replace("\t", "\\t");
        }

        private static readonly uint[] CrcTable = CreateCrcTable();
        private static uint[] CreateCrcTable()
        {
            uint[] table = new uint[256];
            for (uint i = 0; i < 256; i++)
            {
                uint c = i;
                for (int k = 0; k < 8; k++)
                    c = (c & 1) != 0 ? (0xEDB88320u ^ (c >> 1)) : (c >> 1);
                table[i] = c;
            }
            return table;
        }

        private static uint ComputeCrc32(byte[] bytes)
        {
            uint crc = 0xFFFFFFFFu;
            for (int i = 0; i < bytes.Length; i++)
                crc = CrcTable[(crc ^ bytes[i]) & 0xFF] ^ (crc >> 8);
            return crc ^ 0xFFFFFFFFu;
        }

        private static byte[] BuildZipStore(List<KeyValuePair<string, byte[]>> entries)
        {
            UTF8Encoding utf8 = new UTF8Encoding(false);
            using (MemoryStream ms = new MemoryStream())
            using (BinaryWriter bw = new BinaryWriter(ms))
            {
                List<uint> offsets = new List<uint>();
                List<uint> crcs = new List<uint>();
                List<byte[]> nameBytesList = new List<byte[]>();

                foreach (KeyValuePair<string, byte[]> entry in entries)
                {
                    byte[] nameBytes = utf8.GetBytes(entry.Key);
                    uint crc = ComputeCrc32(entry.Value);
                    offsets.Add((uint)ms.Position);
                    crcs.Add(crc);
                    nameBytesList.Add(nameBytes);

                    bw.Write((uint)0x04034B50);
                    bw.Write((ushort)20);
                    bw.Write((ushort)0x0800);
                    bw.Write((ushort)0);
                    bw.Write((ushort)0);
                    bw.Write((ushort)0x555E);
                    bw.Write(crc);
                    bw.Write((uint)entry.Value.Length);
                    bw.Write((uint)entry.Value.Length);
                    bw.Write((ushort)nameBytes.Length);
                    bw.Write((ushort)0);
                    bw.Write(nameBytes);
                    bw.Write(entry.Value);
                }

                uint cdStart = (uint)ms.Position;
                for (int i = 0; i < entries.Count; i++)
                {
                    byte[] nameBytes = nameBytesList[i];
                    byte[] data = entries[i].Value;
                    bw.Write((uint)0x02014B50);
                    bw.Write((ushort)20);
                    bw.Write((ushort)20);
                    bw.Write((ushort)0x0800);
                    bw.Write((ushort)0);
                    bw.Write((ushort)0);
                    bw.Write((ushort)0x555E);
                    bw.Write(crcs[i]);
                    bw.Write((uint)data.Length);
                    bw.Write((uint)data.Length);
                    bw.Write((ushort)nameBytes.Length);
                    bw.Write((ushort)0);
                    bw.Write((ushort)0);
                    bw.Write((ushort)0);
                    bw.Write((ushort)0);
                    bw.Write((uint)0);
                    bw.Write(offsets[i]);
                    bw.Write(nameBytes);
                }

                uint cdSize = (uint)ms.Position - cdStart;
                bw.Write((uint)0x06054B50);
                bw.Write((ushort)0);
                bw.Write((ushort)0);
                bw.Write((ushort)entries.Count);
                bw.Write((ushort)entries.Count);
                bw.Write(cdSize);
                bw.Write(cdStart);
                bw.Write((ushort)0);
                bw.Flush();
                return ms.ToArray();
            }
        }

        private static Dictionary<string, byte[]> ReadZipStoreEntries(byte[] zip)
        {
            Dictionary<string, byte[]> map = new Dictionary<string, byte[]>(StringComparer.OrdinalIgnoreCase);
            int eocd = -1;
            int minPos = Math.Max(0, zip.Length - 65557);
            for (int p = zip.Length - 22; p >= minPos; p--)
            {
                if (BitConverter.ToUInt32(zip, p) == 0x06054B50u)
                {
                    eocd = p;
                    break;
                }
            }
            if (eocd < 0) return map;

            int count = BitConverter.ToUInt16(zip, eocd + 10);
            int cursor = (int)BitConverter.ToUInt32(zip, eocd + 16);
            for (int i = 0; i < count && cursor + 46 <= zip.Length; i++)
            {
                if (BitConverter.ToUInt32(zip, cursor) != 0x02014B50u) break;
                int method = BitConverter.ToUInt16(zip, cursor + 10);
                int compSize = (int)BitConverter.ToUInt32(zip, cursor + 20);
                int nameLen = BitConverter.ToUInt16(zip, cursor + 28);
                int extraLen = BitConverter.ToUInt16(zip, cursor + 30);
                int commentLen = BitConverter.ToUInt16(zip, cursor + 32);
                int localOff = (int)BitConverter.ToUInt32(zip, cursor + 42);
                string name = Encoding.UTF8.GetString(zip, cursor + 46, nameLen);
                cursor += 46 + nameLen + extraLen + commentLen;

                if (localOff + 30 > zip.Length) continue;
                int lNameLen = BitConverter.ToUInt16(zip, localOff + 26);
                int lExtraLen = BitConverter.ToUInt16(zip, localOff + 28);
                int dataStart = localOff + 30 + lNameLen + lExtraLen;
                if (dataStart + compSize > zip.Length) continue;

                byte[] slice = new byte[compSize];
                Buffer.BlockCopy(zip, dataStart, slice, 0, compSize);
                if (method == 0)
                {
                    map[name] = slice;
                }
                else if (method == 8)
                {
                    using (MemoryStream src = new MemoryStream(slice))
                    using (System.IO.Compression.DeflateStream ds = new System.IO.Compression.DeflateStream(src, System.IO.Compression.CompressionMode.Decompress))
                    using (MemoryStream dst = new MemoryStream())
                    {
                        byte[] buf = new byte[8192];
                        int n;
                        while ((n = ds.Read(buf, 0, buf.Length)) > 0) dst.Write(buf, 0, n);
                        map[name] = dst.ToArray();
                    }
                }
            }
            return map;
        }
    }
}
