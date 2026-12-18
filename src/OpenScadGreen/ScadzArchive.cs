using System;
using System.Collections.Generic;
using System.IO;
using System.Text;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;

namespace OpenScadGreen
{
    /// <summary>
    /// Zero-dependency PKZIP Store/Deflate reader/writer and bidirectional `.scad` &lt;-&gt; `.scadz`
    /// multi-object converter, compatible with .NET Framework 4.0.
    /// </summary>
    public static class ScadzArchive
    {
        private static readonly uint[] CrcTable = BuildCrcTable();

        private static uint[] BuildCrcTable()
        {
            uint[] table = new uint[256];
            for (uint i = 0; i < 256; i++)
            {
                uint c = i;
                for (int k = 0; k < 8; k++)
                    c = (c & 1) != 0 ? 0xEDB88320u ^ (c >> 1) : (c >> 1);
                table[i] = c;
            }
            return table;
        }

        private static uint ComputeCrc32(byte[] data)
        {
            uint crc = 0xFFFFFFFFu;
            for (int i = 0; i < data.Length; i++)
                crc = CrcTable[(crc ^ data[i]) & 0xFF] ^ (crc >> 8);
            return crc ^ 0xFFFFFFFFu;
        }

        public static bool IsZipBytes(byte[] bytes)
        {
            return bytes != null && bytes.Length >= 4 &&
                   bytes[0] == 0x50 && bytes[1] == 0x4B && bytes[2] == 0x03 && bytes[3] == 0x04;
        }

        private static readonly string[] PaletteColors = new string[]
        {
            "#f03e3e", "#f76707", "#fab005", "#37b24d", "#12b886", "#1c7ed6", "#7048e8", "#e64980",
            "#0ca678", "#fd7e14", "#228be6", "#ae3ec9", "#82c91e", "#15aabf"
        };

        private static string GetAsciiAssetStageDir()
        {
            string tempBase = Path.GetTempPath();
            bool isAscii = !string.IsNullOrEmpty(tempBase);
            if (isAscii)
            {
                for (int i = 0; i < tempBase.Length; i++)
                {
                    if (tempBase[i] > 127)
                    {
                        isAscii = false;
                        break;
                    }
                }
            }
            if (!isAscii)
            {
                tempBase = Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData);
                if (string.IsNullOrEmpty(tempBase)) tempBase = @"C:\Temp";
            }
            string dir = Path.Combine(Path.Combine(tempBase, "OpenScadGreen"), "ext_assets");
            Directory.CreateDirectory(dir);
            return dir;
        }

        /// <summary>
        /// Pre-resolves relative `include &lt;...&gt;` / `use &lt;...&gt;` sibling files in UTF-8 and stages relative external
        /// mesh/2D assets (e.g. `"../pcb3d模型/pcb3d.stl"`) into an ASCII-only cache directory so OpenSCAD on Windows
        /// compiles 100% reliably regardless of Unicode/Chinese parent directories.
        /// </summary>
        public static string ResolveScadExternalDependencies(string scadSource, string scadFilePath)
        {
            if (string.IsNullOrEmpty(scadSource) || string.IsNullOrEmpty(scadFilePath))
                return scadSource ?? "";
            HashSet<string> visited = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            return ResolveScadExternalDependenciesInternal(scadSource, scadFilePath, visited, 0);
        }

        // Scan comments and strings as complete tokens so example directives do
        // not open files, even inside a multiline block comment.
        private static readonly Regex DependencyToken = new Regex(
            @"""(?:\\[\s\S]|[^""\\])*""|/\*[\s\S]*?\*/|//[^\r\n]*|\b(include|use)\s*<([^>\r\n]+)>[ \t]*;?");

        private static string SeparateDirectives(string source, List<string> directives)
        {
            return DependencyToken.Replace(source, delegate(Match m)
            {
                if (!m.Groups[1].Success) return m.Value;
                directives.Add(m.Groups[1].Value + " <" + m.Groups[2].Value.Trim() + ">");
                return "\n";
            });
        }

        // use exports definitions only. Prefix library globals, then bind their
        // original names inside each definition so nested local scopes still win.
        private static string UsedDefinitions(string source, string path)
        {
            List<string> output = new List<string>();
            List<string> statements = SplitBalancedStatements(SeparateDirectives(source, output));
            string prefix = "__use_" + ComputeCrc32(Encoding.UTF8.GetBytes(path.ToLowerInvariant())).ToString("x8") + "_";
            Dictionary<string, string> names = new Dictionary<string, string>(StringComparer.Ordinal);
            foreach (string st in statements)
            {
                Match assignment = Regex.Match(StripLeadingComments(st), @"^([A-Za-z_][$\w]*)\s*=");
                if (assignment.Success)
                    names[assignment.Groups[1].Value] = prefix + assignment.Groups[1].Value;
            }

            foreach (string st in statements)
            {
                string code = StripLeadingComments(st).Trim();
                Match assignment = Regex.Match(code, @"^([A-Za-z_][$\w]*)\s*=");
                if (assignment.Success)
                {
                    string key = assignment.Groups[1].Value;
                    output.Add(names[key] + SubstituteScadParamsInCode(code.Substring(key.Length), names));
                    continue;
                }
                Match definition = Regex.Match(code, @"^(module|function)\s+");
                if (!definition.Success) continue;
                if (names.Count == 0) { output.Add(code); continue; }
                string name, args, rest, inner;
                bool block;
                if (!TryMatchLeadingCall(code.Substring(definition.Length), out name, out args, out rest, out block, out inner))
                    continue;
                string body = block ? inner : rest;
                HashSet<string> identifiers = CollectIdentifiersInCode(body);
                List<string> parameters = new List<string>();
                foreach (string arg in SplitBalancedArguments(StripInlineCommentsSimple(args)))
                {
                    string param = Regex.Match(arg, @"^\$?[A-Za-z_][$\w]*").Value;
                    identifiers.Remove(param);
                    parameters.Add(param + SubstituteScadParamsInCode(arg.Substring(param.Length), names));
                }
                if (block)
                    foreach (string local in SplitBalancedStatements(body))
                        identifiers.Remove(Regex.Match(StripLeadingComments(local), @"^([A-Za-z_][$\w]*)\s*=").Groups[1].Value);
                List<string> bindings = new List<string>();
                foreach (KeyValuePair<string, string> variable in names)
                    if (identifiers.Contains(variable.Key)) bindings.Add(variable.Key + " = " + variable.Value);

                string header = definition.Groups[1].Value + " " + name + "(" + string.Join(", ", parameters.ToArray()) + ")";
                if (definition.Groups[1].Value == "function")
                    output.Add(header + " = " + (bindings.Count > 0 ? "let(" + string.Join(", ", bindings.ToArray()) + ") " : "")
                        + body.TrimStart().TrimStart('='));
                else
                    output.Add(header + " {\n" + (bindings.Count > 0 ? string.Join(";\n", bindings.ToArray()) + ";\n" : "") + body + "\n}");
            }
            return string.Join("\n", output.ToArray());
        }

        private static string ResolveScadExternalDependenciesInternal(
            string scadSource,
            string scadFilePath,
            HashSet<string> visited,
            int depth)
        {
            if (string.IsNullOrEmpty(scadSource) || string.IsNullOrEmpty(scadFilePath) || depth > 8)
                return scadSource ?? "";

            string fullFile;
            try
            {
                fullFile = Path.GetFullPath(scadFilePath);
            }
            catch
            {
                return scadSource;
            }
            string baseDir = Path.GetDirectoryName(fullFile);
            if (string.IsNullOrEmpty(baseDir)) return scadSource;
            visited.Add(fullFile);

            string normalized = scadSource.TrimStart('\uFEFF').Replace("\r\n", "\n");
            string joined = DependencyToken.Replace(normalized, delegate(Match m)
            {
                if (!m.Groups[1].Success) return m.Value;
                string kind = m.Groups[1].Value;
                string relative = m.Groups[2].Value.Trim();
                string candidate;
                try
                {
                    if (Path.IsPathRooted(relative)) return m.Value;
                    candidate = Path.GetFullPath(Path.Combine(baseDir, relative.Replace('/', Path.DirectorySeparatorChar)));
                }
                catch (ArgumentException) { return m.Value; }
                catch (NotSupportedException) { return m.Value; }
                catch (PathTooLongException) { return m.Value; }
                if (!File.Exists(candidate)) return m.Value;
                if (visited.Contains(candidate)) return "\n// [skipped cyclic " + kind + " <" + relative + ">]\n";
                string child = ResolveScadExternalDependenciesInternal(File.ReadAllText(candidate, Encoding.UTF8), candidate,
                    new HashSet<string>(visited, StringComparer.OrdinalIgnoreCase), depth + 1);
                if (kind == "use") child = UsedDefinitions(child, candidate);
                return "\n// [inlined " + kind + " <" + relative + ">]\n" + child + "\n// [end inlined " + kind + "]\n";
            });

            // Stage relative external mesh / 2D asset references into an ASCII-only cache directory
            joined = Regex.Replace(
                joined,
                "\"([^\"\\\\\\r\\n]+\\.(?:stl|off|amf|3mf|dxf|svg|dat|png))\"",
                delegate(Match m)
                {
                    string relAsset = m.Groups[1].Value.Trim();
                    if (string.IsNullOrEmpty(relAsset) || Path.IsPathRooted(relAsset) || relAsset.IndexOf(':') >= 0)
                        return m.Value;

                    string fullAsset = "";
                    try
                    {
                        fullAsset = Path.GetFullPath(Path.Combine(baseDir, relAsset.Replace('/', Path.DirectorySeparatorChar)));
                    }
                    catch
                    {
                        fullAsset = "";
                    }
                    if (string.IsNullOrEmpty(fullAsset) || !File.Exists(fullAsset))
                        return m.Value;

                    try
                    {
                        string stageDir = GetAsciiAssetStageDir();
                        uint crc = ComputeCrc32(Encoding.UTF8.GetBytes(fullAsset.ToLowerInvariant()));
                        string rawStem = Path.GetFileNameWithoutExtension(fullAsset) ?? "";
                        StringBuilder asciiStemSb = new StringBuilder();
                        for (int i = 0; i < rawStem.Length; i++)
                        {
                            char c = rawStem[i];
                            if ((c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z') || (c >= '0' && c <= '9') || c == '_' || c == '-')
                                asciiStemSb.Append(c);
                        }
                        string asciiStem = asciiStemSb.Length > 0 ? asciiStemSb.ToString() : "asset";
                        string ext = (Path.GetExtension(fullAsset) ?? ".stl").ToLowerInvariant();
                        string stagedPath = Path.Combine(stageDir, crc.ToString("x8") + "_" + asciiStem + ext);

                        FileInfo srcFi = new FileInfo(fullAsset);
                        FileInfo dstFi = new FileInfo(stagedPath);
                        if (!dstFi.Exists || dstFi.Length != srcFi.Length || dstFi.LastWriteTimeUtc < srcFi.LastWriteTimeUtc)
                        {
                            File.Copy(fullAsset, stagedPath, true);
                        }
                        return "\"" + stagedPath.Replace('\\', '/') + "\"";
                    }
                    catch
                    {
                        return m.Value;
                    }
                },
                RegexOptions.IgnoreCase);

            return joined;
        }

        /// <summary>
        /// Converts a `.scadz` byte buffer into a standalone, single-file `.scad` script
        /// (inlining any `parts/*.scad` module files referenced by `main.scad` or `design.json`).
        /// </summary>
        public static string ScadzToScad(byte[] scadzBytes)
        {
            if (scadzBytes == null || scadzBytes.Length == 0)
                return "";

            if (!IsZipBytes(scadzBytes))
                return Encoding.UTF8.GetString(scadzBytes);

            Dictionary<string, byte[]> entries = ReadStoredZip(scadzBytes);
            string mainScad = "";
            byte[] mainBytes;
            if (entries.TryGetValue("main.scad", out mainBytes))
            {
                mainScad = Encoding.UTF8.GetString(mainBytes);
            }
            else
            {
                foreach (KeyValuePair<string, byte[]> kv in entries)
                {
                    if (kv.Key.EndsWith(".scad", StringComparison.OrdinalIgnoreCase) &&
                        !kv.Key.StartsWith("parts/", StringComparison.OrdinalIgnoreCase))
                    {
                        mainScad = Encoding.UTF8.GetString(kv.Value);
                        break;
                    }
                }
            }

            List<KeyValuePair<string, string>> partEntries = new List<KeyValuePair<string, string>>();
            foreach (KeyValuePair<string, byte[]> kv in entries)
            {
                if (kv.Key.StartsWith("parts/", StringComparison.OrdinalIgnoreCase) &&
                    kv.Key.EndsWith(".scad", StringComparison.OrdinalIgnoreCase))
                {
                    partEntries.Add(new KeyValuePair<string, string>(
                        kv.Key.Substring("parts/".Length),
                        Encoding.UTF8.GetString(kv.Value)));
                }
            }

            if (partEntries.Count == 0 || mainScad.IndexOf("use <parts/", StringComparison.OrdinalIgnoreCase) < 0)
            {
                return mainScad;
            }

            StringBuilder sb = new StringBuilder();
            sb.AppendLine("// ============================================================");
            sb.AppendLine("// OpenSCAD 绿色版导出独立单文件 (.scad)");
            sb.AppendLine("// ============================================================");

            HashSet<string> emittedModules = new HashSet<string>(StringComparer.Ordinal);
            HashSet<string> emittedGlobals = new HashSet<string>(StringComparer.Ordinal);
            List<string> directives = new List<string>();
            HashSet<string> seenDirectives = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            List<string> globalBlock = new List<string>();
            List<string> moduleBlock = new List<string>();
            string fnStmt = "";

            foreach (KeyValuePair<string, string> part in partEntries)
            {
                string normPart = (part.Value ?? "").Replace("\r\n", "\n");
                List<string> bodyLines = new List<string>();
                foreach (string line in normPart.Split('\n'))
                {
                    if (Regex.IsMatch(line, @"^\s*use\s*<\s*(?:parts/|lib/sim_actuators\.scad)[^>]*>\s*;?\s*$", RegexOptions.IgnoreCase))
                        continue;
                    Match dirM = Regex.Match(line, @"^\s*((?:use|include)\s*<[^>]+>)\s*;?\s*$");
                    if (dirM.Success)
                    {
                        string d = dirM.Groups[1].Value.Trim();
                        if (seenDirectives.Add(d)) directives.Add(d);
                        continue;
                    }
                    bodyLines.Add(line);
                }

                List<string> stmts = SplitBalancedStatements(string.Join("\n", bodyLines.ToArray()));
                foreach (string st in stmts)
                {
                    string clean = StripLeadingComments(st).Trim();
                    if (clean.Length == 0) continue;

                    string modName;
                    string modParams;
                    string modBody;
                    if (TryParseModuleDefinition(clean, out modName, out modParams, out modBody))
                    {
                        if (emittedModules.Add(modName))
                        {
                            moduleBlock.Add(clean);
                        }
                        continue;
                    }

                    Match fnDefM = Regex.Match(clean, @"^function\s+(\$?[A-Za-z_][$\w]*)\s*\(");
                    if (fnDefM.Success)
                    {
                        if (emittedGlobals.Add("fn:" + fnDefM.Groups[1].Value))
                            globalBlock.Add(clean);
                        continue;
                    }

                    Match varM = Regex.Match(clean, @"^(\$?[A-Za-z_][$\w]*)\s*=\s*([\s\S]+?)\s*;\s*(?://[^\n]*)?$");
                    if (varM.Success)
                    {
                        string vName = varM.Groups[1].Value;
                        if (string.Equals(vName, "$fn", StringComparison.Ordinal))
                        {
                            fnStmt = clean;
                        }
                        else if (emittedGlobals.Add("var:" + vName))
                        {
                            globalBlock.Add(clean);
                        }
                        continue;
                    }
                }
            }

            sb.AppendLine(fnStmt);
            if (directives.Count > 0)
            {
                sb.AppendLine(string.Join("\n", directives.ToArray()));
            }
            if (globalBlock.Count > 0)
            {
                sb.AppendLine();
                sb.AppendLine("// ---- 共享参数与函数 ----");
                sb.AppendLine(string.Join("\n", globalBlock.ToArray()));
            }
            if (moduleBlock.Count > 0)
            {
                sb.AppendLine();
                sb.AppendLine("// ---- 拆装零件模块 ----");
                sb.AppendLine(string.Join("\n\n", moduleBlock.ToArray()));
            }

            string cleanedMain = Regex.Replace(
                mainScad,
                @"^\s*use\s*<\s*parts/[^>]+>\s*;?\s*$",
                "",
                RegexOptions.Multiline | RegexOptions.IgnoreCase).Trim();
            cleanedMain = Regex.Replace(cleanedMain, @"^\s*\$fn\s*=\s*[^;]+;\s*(?://[^\n]*)?$", "", RegexOptions.Multiline).Trim();

            sb.AppendLine();
            sb.AppendLine("// ---- 总装组合场景 ----");
            sb.AppendLine(cleanedMain);
            return sb.ToString();
        }

        public static string ExtractMainScad(byte[] bytes)
        {
            return ScadzToScad(bytes);
        }

        /// <summary>
        /// Converts an OpenSCAD (`.scad`) source string into `.scadz` project archive bytes,
        /// decomposing multi-module assemblies, static `if/else` view dispatchers, braceless modules,
        /// and `union()` / `difference() { union() ... }` geometry into independent disassemblable part objects.
        /// </summary>
        public static byte[] ScadToScadz(string scadSource, string title)
        {
            string safeTitle = string.IsNullOrEmpty(title) ? "未命名设计" : title.Trim();
            string normalized = (scadSource ?? "").TrimStart('\uFEFF').Replace("\r\n", "\n").Trim();

            List<string> directives = new List<string>();
            List<string> topStmts = SplitBalancedStatements(SeparateDirectives(normalized, directives));
            List<KeyValuePair<string, string>> rawGlobalSymbols = new List<KeyValuePair<string, string>>();
            Dictionary<string, string> constStrs = new Dictionary<string, string>(StringComparer.Ordinal);
            Dictionary<string, bool> constBools = new Dictionary<string, bool>(StringComparer.Ordinal);
            Dictionary<string, double> constNums = new Dictionary<string, double>(StringComparer.Ordinal);
            HashSet<string> definedVars = new HashSet<string>(StringComparer.Ordinal);
            constBools["$preview"] = false;
            constNums["$preview"] = 0.0;
            definedVars.Add("$preview");

            List<string> moduleOrder = new List<string>();
            Dictionary<string, string> moduleDefs = new Dictionary<string, string>(StringComparer.Ordinal);
            Dictionary<string, string> moduleParams = new Dictionary<string, string>(StringComparer.Ordinal);
            Dictionary<string, string> moduleBodies = new Dictionary<string, string>(StringComparer.Ordinal);
            List<string> execCalls = new List<string>();

            foreach (string st in topStmts)
            {
                string code = StripLeadingComments(st).Trim();
                if (code.Length == 0) continue;

                string mName;
                string mParams;
                string mBody;
                if (TryParseModuleDefinition(code, out mName, out mParams, out mBody))
                {
                    if (moduleDefs.ContainsKey(mName)) moduleOrder.Remove(mName);
                    moduleOrder.Add(mName);
                    moduleDefs[mName] = code;
                    moduleParams[mName] = mParams;
                    moduleBodies[mName] = mBody;
                    continue;
                }

                Match fnM = Regex.Match(code, @"^function\s+(\$?[A-Za-z_][$\w]*)\s*\(");
                if (fnM.Success)
                {
                    rawGlobalSymbols.Add(new KeyValuePair<string, string>(fnM.Groups[1].Value, code));
                    definedVars.Add(fnM.Groups[1].Value);
                    continue;
                }

                Match assignM = Regex.Match(code, @"^(\$?[A-Za-z_][$\w]*)\s*=\s*([\s\S]+?)\s*;\s*(?://[^\n]*)?$");
                if (assignM.Success && !code.StartsWith("module ", StringComparison.Ordinal))
                {
                    string vName = assignM.Groups[1].Value;
                    string rhs = StripInlineCommentsSimple(assignM.Groups[2].Value).Trim();
                    rawGlobalSymbols.Add(new KeyValuePair<string, string>(vName, code));
                    definedVars.Add(vName);
                    RecordSimpleConstant(vName, rhs, constStrs, constBools, constNums);
                    continue;
                }

                execCalls.Add(st);
            }

            List<KeyValuePair<string, string>> globalSymbols = DeduplicateGlobalSymbolsLastWins(rawGlobalSymbols);
            ResolveBooleanAliases(globalSymbols, constBools);
            // These special variables are dynamically scoped. A studio project
            // may set its own $fn before importing a part with use <parts/...>.
            List<string> resolution = new List<string>();
            foreach (KeyValuePair<string, string> symbol in globalSymbols)
                if (symbol.Key == "$fn" || symbol.Key == "$fa" || symbol.Key == "$fs") resolution.Add(symbol.Value);
            if (!definedVars.Contains("$fn")) resolution.Add("$fn = 0;");
            string resolutionBlock = string.Join("\n  ", resolution.ToArray());
            HashSet<string> nonGeomModules = DetectNonGeometryModules(moduleOrder, moduleParams, moduleBodies, constStrs, constBools, constNums, definedVars);
            Dictionary<string, string> symmetryModules = DetectSymmetryMirrorModules(moduleOrder, moduleBodies);
            Dictionary<string, string> customizerLabels = ExtractCustomizerDispatchLabels(normalized, moduleDefs);

            // Unwrap top-level static `if / else if / else` dispatchers, filter `assert`/`echo`, and enter multi-hop assembly modules
            HashSet<string> unwrappedModules = new HashSet<string>(StringComparer.Ordinal);
            List<string> targetStmts = UnwrapStaticControlAndBlocks(
                execCalls, moduleParams, moduleBodies, nonGeomModules, symmetryModules, customizerLabels,
                constStrs, constBools, constNums, definedVars, new HashSet<string>(StringComparer.Ordinal), 0);

            // A library has no active scene. Its public zero-argument roots are separate
            // objects. Keep the original calls, including parameter defaults and local scopes.
            bool library = targetStmts.Count == 0 && moduleOrder.Count > 0;
            if (library)
            {
                targetStmts = LibraryEntryCalls(normalized, moduleParams, moduleBodies, nonGeomModules);
            }

            for (int hop = 0; !library && hop < 6; hop++)
            {
                if (targetStmts.Count != 1) break;
                string singleClean = StripLeadingModifiers(StripLeadingComments(targetStmts[0]).Trim());
                Match callM = Regex.Match(singleClean, @"^([A-Za-z_]\w*)\s*\(\s*\)\s*;\s*(?://[^\n]*)?$");
                if (!callM.Success) break;
                string callee = callM.Groups[1].Value;
                if (!moduleBodies.ContainsKey(callee) || unwrappedModules.Contains(callee)) break;
                List<string> statements = SplitBalancedStatements(moduleBodies[callee]);
                if (moduleParams[callee].Length > 0 || HasLocalDeclarations(statements) ||
                    Regex.IsMatch(moduleBodies[callee], @"\bchildren\s*\(")) break;
                unwrappedModules.Add(callee);
                targetStmts = UnwrapStaticControlAndBlocks(
                    statements, moduleParams, moduleBodies, nonGeomModules, symmetryModules, customizerLabels,
                    constStrs, constBools, constNums, definedVars, new HashSet<string>(unwrappedModules, StringComparer.Ordinal), 0);
            }

            // Unwrap `difference() { union() { ... } cutters... }` boolean distributivity when present
            List<string> partBodies = new List<string>();
            List<string> partLabels = new List<string>();

            foreach (string st in targetStmts)
            {
                if (IsPureNonGeometryStatement(st, nonGeomModules, constStrs, constBools, constNums, definedVars, 0))
                    continue;
                string label = ExtractCommentLabel(st);
                string clean = StripLeadingModifiers(StripLeadingComments(st).Trim());
                if (clean.Length == 0 || clean.StartsWith("*", StringComparison.Ordinal)) continue;

                string headName;
                string headArgs;
                string headRest;
                bool headIsBlock;
                string headInner;
                if (TryMatchLeadingCall(clean, out headName, out headArgs, out headRest, out headIsBlock, out headInner))
                {
                    if (headIsBlock && string.Equals(headName, "union", StringComparison.Ordinal) &&
                        !HasLocalDeclarations(SplitBalancedStatements(headInner)))
                    {
                        foreach (string ch in UnwrapStaticControlAndBlocks(
                            SplitBalancedStatements(headInner), moduleParams, moduleBodies, nonGeomModules, symmetryModules, customizerLabels,
                            constStrs, constBools, constNums, definedVars, new HashSet<string>(unwrappedModules, StringComparer.Ordinal), 1))
                        {
                            if (IsPureNonGeometryStatement(ch, nonGeomModules, constStrs, constBools, constNums, definedVars, 0))
                                continue;
                            string chClean = StripLeadingModifiers(StripLeadingComments(ch).Trim());
                            if (chClean.Length == 0 || chClean.StartsWith("*", StringComparison.Ordinal)) continue;
                            string chLbl = ExtractCommentLabel(ch);
                            if (string.IsNullOrEmpty(chLbl)) chLbl = InferPartLabelWithCustomizer(chClean, customizerLabels);
                            partLabels.Add(chLbl);
                            partBodies.Add(chClean);
                        }
                        continue;
                    }

                    if (headIsBlock && string.Equals(headName, "difference", StringComparison.Ordinal))
                    {
                        List<string> diffChildren = SplitBalancedStatements(headInner);
                        if (diffChildren.Count >= 2)
                        {
                            string firstClean = StripLeadingComments(diffChildren[0]).Trim();
                            string uName, uArgs, uRest, uInner;
                            bool uBlock;
                            if (TryMatchLeadingCall(firstClean, out uName, out uArgs, out uRest, out uBlock, out uInner) &&
                                uBlock && string.Equals(uName, "union", StringComparison.Ordinal))
                            {
                                List<string> branches = SplitBalancedStatements(uInner);
                                if (branches.Count >= 2 && !HasLocalDeclarations(branches) && !HasLocalDeclarations(diffChildren))
                                {
                                    StringBuilder cuttersSb = new StringBuilder();
                                    for (int ci = 1; ci < diffChildren.Count; ci++)
                                    {
                                        cuttersSb.AppendLine("  " + StripLeadingComments(diffChildren[ci]).Trim());
                                    }
                                    foreach (string br in branches)
                                    {
                                        string brClean = StripLeadingComments(br).Trim();
                                        if (brClean.Length == 0) continue;
                                        partLabels.Add(ExtractCommentLabel(br));
                                        partBodies.Add("difference() {\n  union() {\n    " + brClean + "\n  }\n" + cuttersSb.ToString().TrimEnd() + "\n}");
                                    }
                                    continue;
                                }
                            }
                        }
                    }
                }

                string leafTitle = InferPartLabelWithCustomizer(clean, customizerLabels);
                if (moduleBodies.ContainsKey(leafTitle) || leafTitle.IndexOf(" (") > 0 || string.IsNullOrEmpty(label))
                    label = leafTitle;
                partLabels.Add(label);
                partBodies.Add(clean);
            }

            string prefix = SanitizeIdentifier(safeTitle);
            string directivesText = string.Join("\n", directives.ToArray());

            List<Dictionary<string, object>> placements = new List<Dictionary<string, object>>();
            List<Dictionary<string, object>> partsMeta = new List<Dictionary<string, object>>();
            List<KeyValuePair<string, byte[]>> zipEntries = new List<KeyValuePair<string, byte[]>>();
            StringBuilder mainUses = new StringBuilder();
            StringBuilder mainCalls = new StringBuilder();

            Dictionary<string, int> occurrences = new Dictionary<string, int>(StringComparer.Ordinal);
            for (int i = 0; i < partBodies.Count; i++)
            {
                string modName = prefix + "_part_" + (i + 1);
                string modFile = modName + ".scad";
                string lbl = !string.IsNullOrEmpty(partLabels[i]) ? partLabels[i] : ("拆装部件 #" + (i + 1));
                int occurrence;
                occurrences.TryGetValue(lbl, out occurrence);
                occurrences[lbl] = ++occurrence;
                if (occurrence > 1) lbl += " #" + occurrence;
                string color = PaletteColors[i % PaletteColors.Length];

                string depsPreamble = BuildTransitivePreamble(
                    partBodies[i],
                    directivesText,
                    globalSymbols,
                    moduleOrder,
                    moduleDefs,
                    moduleParams,
                    moduleBodies);

                string bodyNorm = partBodies[i].Trim();
                string bodyCodeCheck = Regex.Replace(bodyNorm, @"[ \t]*//[^\n]*$", "").TrimEnd();
                if (!bodyCodeCheck.EndsWith(";", StringComparison.Ordinal) && !bodyCodeCheck.EndsWith("}", StringComparison.Ordinal))
                    bodyNorm = bodyCodeCheck + ";";

                string partSrc =
                    "// " + lbl + "\n" +
                    (depsPreamble.Length > 0 ? depsPreamble + "\n\n" : "") +
                    "module " + modName + "() {\n  " + resolutionBlock + "\n  " + bodyNorm.Replace("\n", "\n  ") + "\n}\n";

                partsMeta.Add(new Dictionary<string, object>
                {
                    { "file", modFile },
                    { "source", partSrc }
                });
                placements.Add(new Dictionary<string, object>
                {
                    { "id", "p_conv_" + (i + 1) },
                    { "file", modFile },
                    { "label", lbl },
                    { "source", partSrc },
                    { "call", modName + "();" },
                    { "x", 0 },
                    { "y", 0 },
                    { "z", 0 },
                    { "rx", 0 },
                    { "ry", 0 },
                    { "rz", 0 },
                    { "color", color },
                    { "hole", false }
                });
                zipEntries.Add(new KeyValuePair<string, byte[]>("parts/" + modFile, Encoding.UTF8.GetBytes(partSrc)));
                mainUses.AppendLine("use <parts/" + modFile + ">");
                mainCalls.AppendLine("  translate([0, 0, 0]) " + modName + "();");
            }

            string mainScad = partBodies.Count == 0 ? normalized :
                mainUses.ToString() + "union() {\n" + mainCalls.ToString() + "}\n";
            string now = DateTime.UtcNow.ToString("yyyy-MM-ddTHH:mm:ssZ");

            JavaScriptSerializer js = new JavaScriptSerializer();
            js.MaxJsonLength = 64 * 1024 * 1024;

            Dictionary<string, object> manifestObj = new Dictionary<string, object>
            {
                { "format", "openscad-green-scadz" },
                { "version", 1 },
                { "generator", "AISCAD " + AppInfo.Version },
                { "title", safeTitle },
                { "savedAt", now }
            };
            Dictionary<string, object> designObj = new Dictionary<string, object>
            {
                { "title", safeTitle },
                { "shapes", new object[0] },
                { "placements", placements },
                { "parts", partsMeta },
                { "script", partBodies.Count == 0 ? normalized : null }
            };

            List<KeyValuePair<string, byte[]>> allFiles = new List<KeyValuePair<string, byte[]>>();
            allFiles.Add(new KeyValuePair<string, byte[]>("manifest.json", Encoding.UTF8.GetBytes(js.Serialize(manifestObj) + "\n")));
            allFiles.Add(new KeyValuePair<string, byte[]>("design.json", Encoding.UTF8.GetBytes(js.Serialize(designObj) + "\n")));
            allFiles.Add(new KeyValuePair<string, byte[]>("main.scad", Encoding.UTF8.GetBytes(mainScad)));
            allFiles.AddRange(zipEntries);

            return BuildStoredZip(allFiles);
        }

        public static void ConvertScadFileToScadzFile(string scadPath, string scadzPath)
        {
            string rawSource = File.ReadAllText(scadPath, Encoding.UTF8);
            string resolvedSource = ResolveScadExternalDependencies(rawSource, scadPath);
            string title = Path.GetFileNameWithoutExtension(scadPath);
            byte[] archive = ScadToScadz(resolvedSource, title);
            string dir = Path.GetDirectoryName(Path.GetFullPath(scadzPath));
            if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);
            SafeFile.WriteAllBytes(scadzPath, archive);
        }

        public static void ConvertScadzFileToScadFile(string scadzPath, string scadPath)
        {
            byte[] archive = File.ReadAllBytes(scadzPath);
            string scad = ScadzToScad(archive);
            string dir = Path.GetDirectoryName(Path.GetFullPath(scadPath));
            if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);
            SafeFile.WriteAllText(scadPath, scad, new UTF8Encoding(false));
        }

        private static string SanitizeIdentifier(string raw)
        {
            string s = Regex.Replace(raw ?? "", @"[^A-Za-z0-9_]+", "_").Trim('_');
            if (string.IsNullOrEmpty(s)) return "part";
            return char.IsDigit(s[0]) ? "p_" + s : s;
        }

        private static string StripLeadingComments(string text)
        {
            int i = 0;
            while (i < text.Length)
            {
                while (i < text.Length && char.IsWhiteSpace(text[i])) i++;
                if (i + 1 < text.Length && text[i] == '/' && text[i + 1] == '/')
                {
                    int nl = text.IndexOf('\n', i + 2);
                    if (nl < 0) return "";
                    i = nl + 1;
                }
                else if (i + 1 < text.Length && text[i] == '/' && text[i + 1] == '*')
                {
                    int end = text.IndexOf("*/", i + 2, StringComparison.Ordinal);
                    if (end < 0) return "";
                    i = end + 2;
                }
                else
                {
                    break;
                }
            }
            return text.Substring(i);
        }

        private static string ExtractCommentLabel(string stmt)
        {
            string lastLabel = "";
            foreach (string line in stmt.Split('\n'))
            {
                string t = line.Trim();
                int cmtIdx = t.IndexOf("//", StringComparison.Ordinal);
                if (cmtIdx >= 0)
                {
                    string lbl = t.Substring(cmtIdx + 2).Trim(' ', '-', '=', '*', '#', '\t');
                    if (lbl.Length >= 2 && lbl.Length <= 36 && !lbl.StartsWith("@") && !lbl.StartsWith("["))
                        lastLabel = lbl;
                }
            }
            return lastLabel;
        }

        private static string InferLeafCallLabel(string cleanCode)
        {
            // Follow the actual call chain, not functions in the last argument or a comment.
            string leaf = "", name, args, rest, inner;
            bool block;
            while (TryMatchLeadingCall(cleanCode, out name, out args, out rest, out block, out inner))
            {
                leaf = name;
                if (block || rest.Length == 0 || rest[0] == ';') break;
                cleanCode = rest;
            }
            return leaf;
        }

        private static bool StartsWithElseKeyword(string s)
        {
            if (string.IsNullOrEmpty(s) || !s.StartsWith("else", StringComparison.Ordinal))
                return false;
            if (s.Length == 4) return true;
            char c = s[4];
            return char.IsWhiteSpace(c) || c == '{' || c == '(';
        }

        private static int FindMatchingDelimiter(string s, int openIdx, char openCh, char closeCh)
        {
            if (string.IsNullOrEmpty(s) || openIdx < 0 || openIdx >= s.Length || s[openIdx] != openCh)
                return -1;
            int depth = 1;
            bool inStr = false, inLine = false, inBlk = false;
            for (int i = openIdx + 1; i < s.Length; i++)
            {
                char ch = s[i];
                char nxt = (i + 1 < s.Length) ? s[i + 1] : '\0';
                if (inLine) { if (ch == '\n') inLine = false; continue; }
                if (inBlk) { if (ch == '*' && nxt == '/') { inBlk = false; i++; } continue; }
                if (inStr) { if (ch == '\\') i++; else if (ch == '"') inStr = false; continue; }
                if (ch == '/' && nxt == '/') { inLine = true; i++; continue; }
                if (ch == '/' && nxt == '*') { inBlk = true; i++; continue; }
                if (ch == '"') { inStr = true; continue; }
                if (ch == openCh) depth++;
                else if (ch == closeCh)
                {
                    depth--;
                    if (depth == 0) return i;
                }
            }
            return -1;
        }

        private static bool TryMatchLeadingCall(
            string code,
            out string name,
            out string argsRaw,
            out string rest,
            out bool isBlock,
            out string blockInner)
        {
            name = "";
            argsRaw = "";
            rest = "";
            isBlock = false;
            blockInner = "";

            string s = StripLeadingComments(code).TrimStart();
            Match m = Regex.Match(s, @"^(\$?[A-Za-z_][$\w]*)\s*\(");
            if (!m.Success) return false;
            string id = m.Groups[1].Value;
            if (string.Equals(id, "if", StringComparison.Ordinal)) return false;

            int openParen = s.IndexOf('(', id.Length);
            int closeParen = FindMatchingDelimiter(s, openParen, '(', ')');
            if (closeParen < 0) return false;

            name = id;
            argsRaw = s.Substring(openParen + 1, closeParen - openParen - 1).Trim();
            rest = StripLeadingComments(s.Substring(closeParen + 1)).TrimStart();

            if (rest.StartsWith("{", StringComparison.Ordinal))
            {
                int closeBrace = FindMatchingDelimiter(rest, 0, '{', '}');
                if (closeBrace > 0)
                {
                    string tail = StripLeadingComments(rest.Substring(closeBrace + 1)).Trim().TrimEnd(';').Trim();
                    if (tail.Length == 0)
                    {
                        isBlock = true;
                        blockInner = rest.Substring(1, closeBrace - 1);
                    }
                }
            }
            return true;
        }

        private static bool TryParseModuleDefinition(
            string code,
            out string modName,
            out string paramsRaw,
            out string bodyRaw)
        {
            modName = "";
            paramsRaw = "";
            bodyRaw = "";

            if (!Regex.IsMatch(code, @"^module\s+\$?[A-Za-z_][$\w]*\s*\("))
                return false;

            string afterKw = code.Substring("module".Length).TrimStart();
            string cName, cArgs, cRest, cInner;
            bool cBlock;
            if (!TryMatchLeadingCall(afterKw, out cName, out cArgs, out cRest, out cBlock, out cInner))
                return false;
            if (!cBlock && cRest.Length == 0)
                return false;

            modName = cName;
            paramsRaw = cArgs;
            bodyRaw = cBlock ? cInner : cRest;
            return true;
        }

        private static string StripLeadingModifiers(string code)
        {
            int i = 0;
            while (i < code.Length)
            {
                char c = code[i];
                if (char.IsWhiteSpace(c) || c == '%' || c == '#' || c == '!')
                {
                    i++;
                }
                else
                {
                    break;
                }
            }
            return code.Substring(i);
        }

        private static string StripInlineCommentsSimple(string expr)
        {
            return Regex.Replace(expr, @"""(?:\\.|[^""\\])*""|//[^\n]*|/\*[\s\S]*?\*/",
                m => m.Value[0] == '"' ? m.Value : " ");
        }

        private static void RecordSimpleConstant(
            string name,
            string rhs,
            Dictionary<string, string> strs,
            Dictionary<string, bool> bools,
            Dictionary<string, double> nums)
        {
            strs.Remove(name);
            bools.Remove(name);
            nums.Remove(name);
            Match sm = Regex.Match(rhs, "^\"([^\"\\\\]*)\"$");
            if (sm.Success)
            {
                strs[name] = sm.Groups[1].Value;
                bools.Remove(name);
                nums.Remove(name);
                return;
            }
            if (string.Equals(rhs, "true", StringComparison.Ordinal) ||
                string.Equals(rhs, "false", StringComparison.Ordinal))
            {
                bool b = string.Equals(rhs, "true", StringComparison.Ordinal);
                bools[name] = b;
                nums[name] = b ? 1.0 : 0.0;
                strs.Remove(name);
                return;
            }
            double dv;
            if (double.TryParse(rhs, System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out dv))
            {
                nums[name] = dv;
                strs.Remove(name);
            }
        }

        // Resolve only aliases of known booleans after last-wins deduplication.
        // Include forward references, leave cycles and computed expressions untouched.
        private static void ResolveBooleanAliases(List<KeyValuePair<string, string>> symbols, Dictionary<string, bool> bools)
        {
            Dictionary<string, string> aliases = new Dictionary<string, string>(StringComparer.Ordinal);
            foreach (KeyValuePair<string, string> symbol in symbols)
            {
                Match m = Regex.Match(StripInlineCommentsSimple(symbol.Value), @"^\$?[A-Za-z_][$\w]*\s*=\s*(!?)\s*(\$?[A-Za-z_][$\w]*)\s*;\s*$");
                if (m.Success && !bools.ContainsKey(symbol.Key))
                    aliases[symbol.Key] = m.Groups[1].Value + m.Groups[2].Value;
            }
            foreach (string name in aliases.Keys)
            {
                string key = name, next;
                bool invert = false;
                HashSet<string> seen = new HashSet<string>(StringComparer.Ordinal);
                while (!bools.ContainsKey(key) && seen.Add(key) && aliases.TryGetValue(key, out next))
                {
                    if (next[0] == '!') { invert = !invert; next = next.Substring(1); }
                    key = next;
                }
                bool value;
                if (bools.TryGetValue(key, out value)) bools[name] = invert != value;
            }
        }

        private static List<KeyValuePair<string, string>> DeduplicateGlobalSymbolsLastWins(
            List<KeyValuePair<string, string>> rawGlobals)
        {
            Dictionary<string, int> lastIdx = new Dictionary<string, int>(StringComparer.Ordinal);
            for (int i = 0; i < rawGlobals.Count; i++)
            {
                string key = (rawGlobals[i].Value.StartsWith("function ", StringComparison.Ordinal) ? "fn:" : "var:") + rawGlobals[i].Key;
                lastIdx[key] = i;
            }
            List<KeyValuePair<string, string>> dedup = new List<KeyValuePair<string, string>>(rawGlobals.Count);
            for (int i = 0; i < rawGlobals.Count; i++)
            {
                string key = (rawGlobals[i].Value.StartsWith("function ", StringComparison.Ordinal) ? "fn:" : "var:") + rawGlobals[i].Key;
                int keepIdx;
                if (lastIdx.TryGetValue(key, out keepIdx) && keepIdx == i)
                    dedup.Add(rawGlobals[i]);
            }
            return dedup;
        }

        private static Dictionary<string, string> ExtractCustomizerDispatchLabels(
            string normalizedSource,
            Dictionary<string, string> moduleDefs)
        {
            Dictionary<string, string> result = new Dictionary<string, string>(StringComparer.Ordinal);
            Dictionary<string, Dictionary<string, string>> enumByVar = new Dictionary<string, Dictionary<string, string>>(StringComparer.Ordinal);

            foreach (Match em in Regex.Matches(normalizedSource, @"^\s*(\$?[A-Za-z_][$\w]*)\s*=\s*""[^""]*""\s*;\s*//\s*\[([^\]]+)\]", RegexOptions.Multiline))
            {
                string varName = em.Groups[1].Value;
                string itemsRaw = em.Groups[2].Value;
                Dictionary<string, string> valMap = new Dictionary<string, string>(StringComparer.Ordinal);
                foreach (string pair in itemsRaw.Split(','))
                {
                    int colon = pair.IndexOf(':');
                    if (colon <= 0) continue;
                    string k = pair.Substring(0, colon).Trim();
                    string desc = Regex.Replace(pair.Substring(colon + 1), @"[（(][^）)]*(?:×\d+|\d+D|导出|上移|中心孔|包络|独立|可选|Y=0)[^）)]*[）)]", "").Trim();
                    if (k.Length > 0 && desc.Length >= 2 && desc.Length <= 28)
                        valMap[k] = desc;
                }
                if (valMap.Count > 0) enumByVar[varName] = valMap;
            }

            foreach (KeyValuePair<string, Dictionary<string, string>> kv in enumByVar)
            {
                string pat = @"\b" + Regex.Escape(kv.Key) + @"\s*==\s*""([^""]+)""\s*\)\s*([^;\n{}]+);";
                foreach (Match dm in Regex.Matches(normalizedSource, pat))
                {
                    string key = dm.Groups[1].Value;
                    string stmtBody = dm.Groups[2].Value.Trim();
                    string title;
                    if (!kv.Value.TryGetValue(key, out title)) continue;
                    string lastCalled = InferLeafCallLabel(stmtBody);
                    if (!string.IsNullOrEmpty(lastCalled) && moduleDefs.ContainsKey(lastCalled) &&
                        !Regex.IsMatch(lastCalled, @"^(?:assy_|otto$|dog|print_kit)", RegexOptions.IgnoreCase))
                    {
                        result[lastCalled] = title;
                        string baseAlias = Regex.Replace(lastCalled, @"_(?:geometry|local|print)$", "");
                        if (!string.Equals(baseAlias, lastCalled, StringComparison.Ordinal) &&
                            moduleDefs.ContainsKey(baseAlias) && !result.ContainsKey(baseAlias))
                        {
                            result[baseAlias] = title;
                        }
                    }
                }
            }
            return result;
        }

        private static string InferPartLabelWithCustomizer(string cleanCode, Dictionary<string, string> customizerLabels)
        {
            string leaf = InferLeafCallLabel(cleanCode);
            if (string.IsNullOrEmpty(leaf)) return "";
            string title;
            if (customizerLabels != null && customizerLabels.TryGetValue(leaf, out title))
            {
                return title + " (" + leaf + ")";
            }
            return leaf;
        }

        private static bool HasLocalDeclarations(List<string> statements)
        {
            foreach (string st in statements)
            {
                string clean = StripLeadingComments(st).Trim();
                if (Regex.IsMatch(clean, @"^(?:(?:module|function)\s+|\$?[A-Za-z_][$\w]*\s*=)")) return true;
            }
            return false;
        }

        private static List<string> LibraryEntryCalls(string source, Dictionary<string, string> moduleParams,
            Dictionary<string, string> moduleBodies, HashSet<string> nonGeom)
        {
            // Only the root file can declare public parts. Do not promote disabled
            // dispatchers, imported helpers or the last module of a dependency.
            List<string> rootLines = new List<string>();
            int depth = 0;
            foreach (string line in source.Split('\n'))
            {
                if (Regex.IsMatch(line, @"^// \[inlined (?:include|use) <.+>\]$")) depth++;
                else if (depth > 0 && Regex.IsMatch(line, @"^// \[end inlined (?:include|use)\]$")) depth--;
                else if (depth == 0 && !Regex.IsMatch(line, @"^\s*(?:include|use)\s*<")) rootLines.Add(line);
            }
            List<string> roots = new List<string>();
            HashSet<string> referenced = new HashSet<string>(StringComparer.Ordinal);
            bool hasPartFamily = false;
            foreach (string st in SplitBalancedStatements(string.Join("\n", rootLines.ToArray())))
            {
                string code = StripLeadingComments(st).Trim(), name, args, body;
                if (TryParseModuleDefinition(code, out name, out args, out body))
                {
                    if (!moduleBodies.ContainsKey(name)) continue;
                    roots.Remove(name);
                    roots.Add(name);
                    if (name.StartsWith("part_", StringComparison.Ordinal)) hasPartFamily = true;
                    referenced.UnionWith(CollectIdentifiersInCode(moduleBodies[name]));
                }
                else if (!Regex.IsMatch(code, @"^(?:function\s+|\$?[A-Za-z_][$\w]*\s*=|(?:echo|assert)\s*\()"))
                    return new List<string>();
            }
            List<string> calls = new List<string>();
            foreach (string name in roots)
            {
                if (hasPartFamily && !name.StartsWith("part_", StringComparison.Ordinal)) continue;
                if (name.StartsWith("_", StringComparison.Ordinal) || referenced.Contains(name) || nonGeom.Contains(name) ||
                    Regex.IsMatch(moduleBodies[name], @"\bchildren\s*\(")) continue;
                if (SplitBalancedArguments(moduleParams[name]).Exists(p => !Regex.IsMatch(p, @"^\$?[A-Za-z_][$\w]*\s*="))) continue;
                calls.Add(name + "();");
            }
            return calls;
        }

        private static List<string> SplitTopLevelLogical(string expr, string op)
        {
            List<string> parts = new List<string>();
            int depth = 0;
            bool inStr = false;
            int start = 0;
            for (int i = 0; i < expr.Length; i++)
            {
                char ch = expr[i];
                if (inStr)
                {
                    if (ch == '\\') i++;
                    else if (ch == '"') inStr = false;
                    continue;
                }
                if (ch == '"') { inStr = true; continue; }
                if (ch == '(' || ch == '[') depth++;
                else if (ch == ')' || ch == ']') depth = Math.Max(0, depth - 1);
                else if (depth == 0 && i + op.Length <= expr.Length &&
                         string.CompareOrdinal(expr, i, op, 0, op.Length) == 0)
                {
                    parts.Add(expr.Substring(start, i - start));
                    i += op.Length - 1;
                    start = i + 1;
                }
            }
            if (parts.Count > 0) parts.Add(expr.Substring(start));
            return parts;
        }

        private static bool TryEvalSimpleNumber(string expr, Dictionary<string, double> nums, out double val)
        {
            val = 0.0;
            string s = StripInlineCommentsSimple(expr).Trim();
            while (s.StartsWith("(", StringComparison.Ordinal) &&
                   FindMatchingDelimiter(s, 0, '(', ')') == s.Length - 1)
            {
                s = s.Substring(1, s.Length - 2).Trim();
            }
            if (s.StartsWith("+", StringComparison.Ordinal)) s = s.Substring(1).Trim();
            if (double.TryParse(s, System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out val))
                return true;
            if (s.StartsWith("-", StringComparison.Ordinal))
            {
                double inner;
                if (TryEvalSimpleNumber(s.Substring(1), nums, out inner))
                {
                    val = -inner;
                    return true;
                }
            }
            if (nums != null && nums.TryGetValue(s, out val))
                return true;
            return false;
        }

        private static bool TryEvalSimpleCondition(
            string condExpr,
            Dictionary<string, string> strs,
            Dictionary<string, bool> bools,
            Dictionary<string, double> nums,
            HashSet<string> definedVars,
            out bool result)
        {
            result = false;
            string c = StripInlineCommentsSimple(condExpr).Trim();
            while (c.StartsWith("(", StringComparison.Ordinal) &&
                   FindMatchingDelimiter(c, 0, '(', ')') == c.Length - 1)
            {
                c = c.Substring(1, c.Length - 2).Trim();
            }
            if (c.Length == 0) return false;

            List<string> orParts = SplitTopLevelLogical(c, "||");
            if (orParts.Count >= 2)
            {
                bool anyUnknown = false;
                foreach (string p in orParts)
                {
                    bool sub;
                    if (TryEvalSimpleCondition(p, strs, bools, nums, definedVars, out sub))
                    {
                        if (sub) { result = true; return true; }
                    }
                    else
                    {
                        anyUnknown = true;
                    }
                }
                if (!anyUnknown) { result = false; return true; }
                return false;
            }

            List<string> andParts = SplitTopLevelLogical(c, "&&");
            if (andParts.Count >= 2)
            {
                bool anyUnknown = false;
                foreach (string p in andParts)
                {
                    bool sub;
                    if (TryEvalSimpleCondition(p, strs, bools, nums, definedVars, out sub))
                    {
                        if (!sub) { result = false; return true; }
                    }
                    else
                    {
                        anyUnknown = true;
                    }
                }
                if (!anyUnknown) { result = true; return true; }
                return false;
            }

            if (c.StartsWith("!", StringComparison.Ordinal) && !c.StartsWith("!=", StringComparison.Ordinal))
            {
                bool inner;
                if (TryEvalSimpleCondition(c.Substring(1), strs, bools, nums, definedVars, out inner))
                {
                    result = !inner;
                    return true;
                }
                return false;
            }

            Match undefM = Regex.Match(c, @"^is_undef\s*\(\s*(\$?[A-Za-z_][$\w]*)\s*\)$");
            if (undefM.Success && definedVars != null)
            {
                result = !definedVars.Contains(undefM.Groups[1].Value);
                return true;
            }

            if (string.Equals(c, "true", StringComparison.Ordinal)) { result = true; return true; }
            if (string.Equals(c, "false", StringComparison.Ordinal)) { result = false; return true; }
            if (bools.ContainsKey(c)) { result = bools[c]; return true; }
            if (nums.ContainsKey(c)) { result = Math.Abs(nums[c]) > 1e-9; return true; }

            Match eqStr = Regex.Match(c, @"^(\$?[A-Za-z_][$\w]*)\s*(==|!=)\s*""([^""\\]*)""$");
            if (eqStr.Success && strs.ContainsKey(eqStr.Groups[1].Value))
            {
                bool eq = string.Equals(strs[eqStr.Groups[1].Value], eqStr.Groups[3].Value, StringComparison.Ordinal);
                result = string.Equals(eqStr.Groups[2].Value, "==", StringComparison.Ordinal) ? eq : !eq;
                return true;
            }

            Match cmpNum = Regex.Match(c, @"^([^=!<>]+?)\s*(==|!=|<=|>=|<|>)\s*([^=!<>]+)$");
            if (cmpNum.Success)
            {
                double lv, rv;
                if (TryEvalSimpleNumber(cmpNum.Groups[1].Value, nums, out lv) &&
                    TryEvalSimpleNumber(cmpNum.Groups[3].Value, nums, out rv))
                {
                    string op = cmpNum.Groups[2].Value;
                    if (op == "==") result = Math.Abs(lv - rv) < 1e-9;
                    else if (op == "!=") result = Math.Abs(lv - rv) >= 1e-9;
                    else if (op == "<") result = lv < rv;
                    else if (op == "<=") result = lv <= rv + 1e-9;
                    else if (op == ">") result = lv > rv;
                    else if (op == ">=") result = lv + 1e-9 >= rv;
                    return true;
                }
            }
            return false;
        }

        private static bool IsPureNonGeometryStatement(
            string stmtRaw,
            HashSet<string> nonGeomModules,
            Dictionary<string, string> strs,
            Dictionary<string, bool> bools,
            Dictionary<string, double> nums,
            HashSet<string> definedVars,
            int depth)
        {
            if (depth > 8) return false;
            string s = StripLeadingComments(stmtRaw).Trim();
            if (s.Length == 0 || s == ";" || s.StartsWith("*", StringComparison.Ordinal)) return true;
            s = StripLeadingModifiers(s);
            if (s.Length == 0 || s == ";") return true;

            if (s[0] == '{')
            {
                int cb = FindMatchingDelimiter(s, 0, '{', '}');
                if (cb == s.Length - 1)
                {
                    List<string> scope = SplitBalancedStatements(s.Substring(1, cb - 1));
                    if (HasLocalDeclarations(scope)) return false;
                    foreach (string ch in scope)
                    {
                        if (!IsPureNonGeometryStatement(ch, nonGeomModules, strs, bools, nums, definedVars, depth + 1))
                            return false;
                    }
                    return true;
                }
            }

            if (Regex.IsMatch(s, @"^if\s*\("))
            {
                int op = s.IndexOf('(', 2);
                int cp = FindMatchingDelimiter(s, op, '(', ')');
                if (cp < 0) return false;
                string cond = s.Substring(op + 1, cp - op - 1);
                string thenStmt, afterThen;
                if (!TryConsumeSingleStatement(s.Substring(cp + 1), out thenStmt, out afterThen))
                    return false;
                string elseStmt = "";
                string afterTrim = StripLeadingComments(afterThen).TrimStart();
                if (StartsWithElseKeyword(afterTrim))
                {
                    string afterElse;
                    if (!TryConsumeSingleStatement(afterTrim.Substring(4), out elseStmt, out afterElse))
                        return false;
                }
                bool condVal;
                if (TryEvalSimpleCondition(cond, strs, bools, nums, definedVars, out condVal))
                {
                    string branch = condVal ? thenStmt : elseStmt;
                    return string.IsNullOrEmpty(branch) ||
                           IsPureNonGeometryStatement(branch, nonGeomModules, strs, bools, nums, definedVars, depth + 1);
                }
                return IsPureNonGeometryStatement(thenStmt, nonGeomModules, strs, bools, nums, definedVars, depth + 1) &&
                       (string.IsNullOrEmpty(elseStmt) ||
                        IsPureNonGeometryStatement(elseStmt, nonGeomModules, strs, bools, nums, definedVars, depth + 1));
            }

            string cName, cArgs, cRest, cInner;
            bool cBlock;
            if (!TryMatchLeadingCall(s, out cName, out cArgs, out cRest, out cBlock, out cInner))
            {
                if (Regex.IsMatch(s, @"^function\s+\$?[A-Za-z_][$\w]*\s*\(")) return true;
                if (Regex.IsMatch(s, @"^\$?[A-Za-z_][$\w]*\s*=\s*[\s\S]+?;\s*(?://[^\n]*)?$")) return true;
                return false;
            }

            if (cName == "assert" || cName == "echo")
            {
                if (!cBlock && (cRest.Length == 0 || cRest == ";")) return true;
                string child = cBlock ? ("{" + cInner + "}") : cRest;
                return IsPureNonGeometryStatement(child, nonGeomModules, strs, bools, nums, definedVars, depth + 1);
            }

            if (nonGeomModules != null && nonGeomModules.Contains(cName))
            {
                return !cBlock && (cRest.Length == 0 || cRest == ";");
            }

            if (cName == "translate" || cName == "rotate" || cName == "scale" ||
                cName == "mirror" || cName == "multmatrix" || cName == "color" ||
                cName == "union" || cName == "render")
            {
                if (cBlock)
                {
                    List<string> scope = SplitBalancedStatements(cInner);
                    if (HasLocalDeclarations(scope)) return false;
                    foreach (string ch in scope)
                    {
                        if (!IsPureNonGeometryStatement(ch, nonGeomModules, strs, bools, nums, definedVars, depth + 1))
                            return false;
                    }
                    return true;
                }
                if (cRest.Length > 0 && cRest != ";")
                    return IsPureNonGeometryStatement(cRest, nonGeomModules, strs, bools, nums, definedVars, depth + 1);
            }

            return false;
        }

        private static HashSet<string> DetectNonGeometryModules(
            List<string> moduleOrder,
            Dictionary<string, string> moduleParams,
            Dictionary<string, string> moduleBodies,
            Dictionary<string, string> strs,
            Dictionary<string, bool> bools,
            Dictionary<string, double> nums,
            HashSet<string> definedVars)
        {
            HashSet<string> nonGeom = new HashSet<string>(StringComparer.Ordinal);
            for (int pass = 0; pass < 3; pass++)
            {
                bool added = false;
                foreach (string mName in moduleOrder)
                {
                    if (nonGeom.Contains(mName)) continue;
                    string body = moduleBodies[mName];
                    if (Regex.IsMatch(body, @"\bchildren\s*\(")) continue;
                    List<string> stmts = SplitBalancedStatements(body);
                    // Parameters and local symbols can shadow global constants.
                    if (stmts.Count > 0 && (moduleParams[mName].Length > 0 || HasLocalDeclarations(stmts))) continue;
                    bool allEmpty = true;
                    foreach (string st in stmts)
                    {
                        if (!IsPureNonGeometryStatement(st, nonGeom, strs, bools, nums, definedVars, 0))
                        {
                            allEmpty = false;
                            break;
                        }
                    }
                    if (allEmpty)
                    {
                        nonGeom.Add(mName);
                        added = true;
                    }
                }
                if (!added) break;
            }
            return nonGeom;
        }

        private static Dictionary<string, string> DetectSymmetryMirrorModules(
            List<string> moduleOrder,
            Dictionary<string, string> moduleBodies)
        {
            Dictionary<string, string> sym = new Dictionary<string, string>(StringComparer.Ordinal);
            foreach (string mName in moduleOrder)
            {
                string body = moduleBodies[mName];
                if (!Regex.IsMatch(body, @"\bchildren\s*\(")) continue;
                if (!Regex.IsMatch(body, @"\bfor\s*\(\s*\w+\s*=\s*\[\s*0\s*,\s*1\s*\]\s*\)")) continue;
                if (Regex.IsMatch(body, @"\bmirror\s*\(\s*\[\s*\w+\s*,\s*0(?:\s*,\s*0)?\s*\]\s*\)"))
                    sym[mName] = "[1, 0, 0]";
                else if (Regex.IsMatch(body, @"\bmirror\s*\(\s*\[\s*0\s*,\s*\w+(?:\s*,\s*0)?\s*\]\s*\)"))
                    sym[mName] = "[0, 1, 0]";
                else if (Regex.IsMatch(body, @"\bmirror\s*\(\s*\[\s*0\s*,\s*0\s*,\s*\w+\s*\]\s*\)"))
                    sym[mName] = "[0, 0, 1]";
            }
            return sym;
        }

        private static List<string> SplitBalancedArguments(string argsRaw)
        {
            List<string> res = new List<string>();
            if (string.IsNullOrEmpty(argsRaw)) return res;
            int paren = 0, bracket = 0, brace = 0;
            bool inStr = false;
            int start = 0;
            for (int i = 0; i < argsRaw.Length; i++)
            {
                char ch = argsRaw[i];
                if (inStr)
                {
                    if (ch == '\\') i++;
                    else if (ch == '"') inStr = false;
                    continue;
                }
                if (ch == '"') { inStr = true; continue; }
                if (ch == '(') paren++;
                else if (ch == ')') paren = Math.Max(0, paren - 1);
                else if (ch == '[') bracket++;
                else if (ch == ']') bracket = Math.Max(0, bracket - 1);
                else if (ch == '{') brace++;
                else if (ch == '}') brace = Math.Max(0, brace - 1);
                else if (ch == ',' && paren == 0 && bracket == 0 && brace == 0)
                {
                    string chunk = argsRaw.Substring(start, i - start).Trim();
                    if (chunk.Length > 0) res.Add(chunk);
                    start = i + 1;
                }
            }
            string last = argsRaw.Substring(start).Trim();
            if (last.Length > 0) res.Add(last);
            return res;
        }

        private static string SubstituteScadParamsInCode(string code, Dictionary<string, string> bindings)
        {
            if (bindings == null || bindings.Count == 0 || string.IsNullOrEmpty(code))
                return code;
            StringBuilder sb = new StringBuilder(code.Length + 32);
            int i = 0;
            while (i < code.Length)
            {
                char ch = code[i];
                char nxt = (i + 1 < code.Length) ? code[i + 1] : '\0';
                if (ch == '/' && nxt == '/')
                {
                    int nl = code.IndexOf('\n', i + 2);
                    if (nl < 0) { sb.Append(code.Substring(i)); break; }
                    sb.Append(code.Substring(i, nl - i + 1));
                    i = nl + 1;
                    continue;
                }
                if (ch == '/' && nxt == '*')
                {
                    int end = code.IndexOf("*/", i + 2, StringComparison.Ordinal);
                    if (end < 0) { sb.Append(code.Substring(i)); break; }
                    sb.Append(code.Substring(i, end - i + 2));
                    i = end + 2;
                    continue;
                }
                if (ch == '"')
                {
                    int j = i + 1;
                    while (j < code.Length)
                    {
                        if (code[j] == '\\') j += 2;
                        else if (code[j] == '"') { j++; break; }
                        else j++;
                    }
                    if (j > code.Length) j = code.Length;
                    sb.Append(code.Substring(i, j - i));
                    i = j;
                    continue;
                }
                if (ch == '$' || ch == '_' || (ch >= 'A' && ch <= 'Z') || (ch >= 'a' && ch <= 'z'))
                {
                    int j = i + 1;
                    while (j < code.Length && (code[j] == '$' || code[j] == '_' || char.IsLetterOrDigit(code[j])))
                        j++;
                    string ident = code.Substring(i, j - i);
                    string boundExpr;
                    if (bindings.TryGetValue(ident, out boundExpr))
                    {
                        int k = j;
                        while (k < code.Length && char.IsWhiteSpace(code[k])) k++;
                        char nextCh = k < code.Length ? code[k] : '\0';
                        char next2 = (k + 1 < code.Length) ? code[k + 1] : '\0';
                        bool isCall = nextCh == '(';
                        bool isAssignOrNamedKey = nextCh == '=' && next2 != '=';
                        if (!isCall && !isAssignOrNamedKey)
                        {
                            sb.Append("(").Append(boundExpr).Append(")");
                            i = j;
                            continue;
                        }
                    }
                    sb.Append(ident);
                    i = j;
                    continue;
                }
                sb.Append(ch);
                i++;
            }
            return sb.ToString();
        }

        private static bool TryConsumeSingleStatement(string source, out string stmt, out string rest)
        {
            stmt = "";
            rest = "";
            string s = StripLeadingComments(source).TrimStart();
            if (s.Length == 0) return false;

            if (s[0] == '{')
            {
                int cb = FindMatchingDelimiter(s, 0, '{', '}');
                if (cb < 0) return false;
                stmt = s.Substring(0, cb + 1);
                rest = s.Substring(cb + 1);
                return true;
            }

            if (Regex.IsMatch(s, @"^if\s*\("))
            {
                int op = s.IndexOf('(', 2);
                int cp = FindMatchingDelimiter(s, op, '(', ')');
                if (cp < 0) return false;
                string thenStmt, afterThen;
                if (!TryConsumeSingleStatement(s.Substring(cp + 1), out thenStmt, out afterThen))
                    return false;
                string afterTrim = StripLeadingComments(afterThen).TrimStart();
                if (StartsWithElseKeyword(afterTrim))
                {
                    string elseStmt, afterElse;
                    if (!TryConsumeSingleStatement(afterTrim.Substring(4), out elseStmt, out afterElse))
                        return false;
                    int len = s.Length - afterElse.Length;
                    stmt = s.Substring(0, len);
                    rest = afterElse;
                    return true;
                }
                int thenLen = s.Length - afterThen.Length;
                stmt = s.Substring(0, thenLen);
                rest = afterThen;
                return true;
            }

            int idx = 0;
            while (idx < s.Length && (s[idx] == '%' || s[idx] == '#' || s[idx] == '!' || (s[idx] == '*' && (idx + 1 >= s.Length || s[idx + 1] != '/')) || char.IsWhiteSpace(s[idx])))
                idx++;
            string afterMod = s.Substring(idx);
            Match idM = Regex.Match(afterMod, @"^(\$?[A-Za-z_][$\w]*)\s*\(");
            if (idM.Success)
            {
                int op = idx + afterMod.IndexOf('(', idM.Groups[1].Value.Length);
                int cp = FindMatchingDelimiter(s, op, '(', ')');
                if (cp < 0) return false;
                string afterParen = StripLeadingComments(s.Substring(cp + 1)).TrimStart();
                if (afterParen.StartsWith(";", StringComparison.Ordinal))
                {
                    int semiEnd = s.Length - afterParen.Length + 1;
                    stmt = s.Substring(0, semiEnd);
                    rest = s.Substring(semiEnd);
                    return true;
                }
                string childStmt, childRest;
                if (!TryConsumeSingleStatement(s.Substring(cp + 1), out childStmt, out childRest))
                    return false;
                int totalLen = s.Length - childRest.Length;
                stmt = s.Substring(0, totalLen);
                rest = childRest;
                return true;
            }
            return false;
        }

        private static bool IsLeafSolidModelingCallName(string name)
        {
            return name == "difference" || name == "intersection" || name == "hull" || name == "minkowski" ||
                   name == "linear_extrude" || name == "rotate_extrude" || name == "polyhedron" ||
                   name == "polygon" || name == "square" || name == "circle" || name == "sphere" ||
                   name == "import" || name == "surface" || name == "projection";
        }

        private static List<string> UnwrapStaticControlAndBlocks(
            List<string> stmts,
            Dictionary<string, string> moduleParams,
            Dictionary<string, string> moduleBodies,
            HashSet<string> nonGeomModules,
            Dictionary<string, string> symmetryModules,
            Dictionary<string, string> customizerLabels,
            Dictionary<string, string> strs,
            Dictionary<string, bool> bools,
            Dictionary<string, double> nums,
            HashSet<string> definedVars,
            HashSet<string> callStack,
            int depth)
        {
            if (depth > 20) return stmts;
            List<string> result = new List<string>();

            foreach (string rawSt in stmts)
            {
                if (IsPureNonGeometryStatement(rawSt, nonGeomModules, strs, bools, nums, definedVars, 0))
                    continue;

                string commentLbl = ExtractCommentLabel(rawSt);
                string cur = StripLeadingComments(rawSt).Trim();
                if (cur.Length == 0 || cur.StartsWith("*", StringComparison.Ordinal)) continue;
                cur = StripLeadingModifiers(cur);

                // Extract distributive prefixes (`translate`, `rotate`, `color`, `ex`, `part_place`, `leg_place`, `servo_place`, `mirrory`, `union`, `let`)
                List<string> prefixes = new List<string>();
                bool disabled = false;
                for (int step = 0; step < 12; step++)
                {
                    if (cur.StartsWith("*", StringComparison.Ordinal)) { disabled = true; break; }
                    cur = StripLeadingModifiers(cur);
                    if (cur.Length == 0 || cur[0] == '{' || Regex.IsMatch(cur, @"^(?:if|for)\s*\("))
                        break;

                    string cName, cArgs, cRest, cInner;
                    bool cBlock;
                    if (!TryMatchLeadingCall(cur, out cName, out cArgs, out cRest, out cBlock, out cInner))
                        break;

                    bool canDist = cName == "union" || cName == "translate" || cName == "rotate" ||
                                   cName == "scale" || cName == "mirror" || cName == "multmatrix" ||
                                   cName == "color" || cName == "render" ||
                                   (moduleBodies.ContainsKey(cName) &&
                                    Regex.IsMatch(moduleBodies[cName], @"\bchildren\s*\(\s*\)") &&
                                    !Regex.IsMatch(moduleBodies[cName], @"\$children|\bchildren\s*\(\s*[^)\s]|\b(?:difference|intersection|hull|minkowski|resize|intersection_for)\s*\("));
                    if (!canDist) break;

                    if (cBlock)
                    {
                        if (cName != "union") prefixes.Add(cName + "(" + cArgs + ")");
                        cur = "{" + cInner + "}";
                        break;
                    }
                    if (cRest.Length > 0 && !cRest.StartsWith(";", StringComparison.Ordinal))
                    {
                        if (cName != "union") prefixes.Add(cName + "(" + cArgs + ")");
                        cur = cRest;
                        continue;
                    }
                    break;
                }
                if (disabled || cur.Length == 0) continue;
                if (IsPureNonGeometryStatement(cur, nonGeomModules, strs, bools, nums, definedVars, 0))
                    continue;

                // Expand zero-offset bilateral symmetry wrappers (`mirrory()` / `mirrorx()`)
                bool expandedSym = false;
                if (symmetryModules != null && symmetryModules.Count > 0)
                {
                    for (int pi = 0; pi < prefixes.Count; pi++)
                    {
                        string pName, pArgs, pRest, pInner;
                        bool pBlk;
                        if (TryMatchLeadingCall(prefixes[pi] + ";", out pName, out pArgs, out pRest, out pBlk, out pInner) &&
                            symmetryModules.ContainsKey(pName))
                        {
                            double offVal = 0.0;
                            string offset = pArgs.Length == 0 ?
                                Regex.Replace(moduleParams[pName], @"^\s*\w+\s*=\s*", "") : pArgs;
                            bool zeroOff = TryEvalSimpleNumber(offset, nums, out offVal) && offVal == 0;
                            if (zeroOff)
                            {
                                List<string> before = prefixes.GetRange(0, pi);
                                List<string> after = prefixes.GetRange(pi + 1, prefixes.Count - pi - 1);
                                string mirrorVec = symmetryModules[pName];
                                List<string> b1Parts = new List<string>(before);
                                b1Parts.AddRange(after);
                                b1Parts.Add(cur);
                                List<string> b2Parts = new List<string>(before);
                                b2Parts.Add("mirror(" + mirrorVec + ")");
                                b2Parts.AddRange(after);
                                b2Parts.Add(cur);

                                string hdr0 = !string.IsNullOrEmpty(commentLbl) ? ("// " + commentLbl + "\n") : "";
                                List<string> twoBranches = new List<string>();
                                twoBranches.Add(hdr0 + string.Join(" ", b1Parts.ToArray()));
                                twoBranches.Add(hdr0 + string.Join(" ", b2Parts.ToArray()));
                                result.AddRange(UnwrapStaticControlAndBlocks(
                                    twoBranches, moduleParams, moduleBodies, nonGeomModules, symmetryModules, customizerLabels,
                                    strs, bools, nums, definedVars, callStack, depth + 1));
                                expandedSym = true;
                                break;
                            }
                        }
                    }
                }
                if (expandedSym) continue;

                string prefixText = prefixes.Count > 0 ? (string.Join(" ", prefixes.ToArray()) + " ") : "";

                // Split only a small, explicit list of assembly instances. A singleton
                // for-loop keeps the iterator lexically scoped even inside custom wrappers.
                string loopName, loopArgs, loopRest, loopInner;
                bool loopBlock;
                if (cur.StartsWith("for", StringComparison.Ordinal) &&
                    TryMatchLeadingCall(cur, out loopName, out loopArgs, out loopRest, out loopBlock, out loopInner) &&
                    loopName == "for" && !loopBlock && moduleBodies.ContainsKey(InferLeafCallLabel(loopRest)))
                {
                    Match loop = Regex.Match(StripInlineCommentsSimple(loopArgs), @"^(\w+)\s*=\s*\[([^\[\]:""]+)\]\s*$");
                    if (loop.Success && !Regex.IsMatch(loop.Groups[2].Value, @"\b(?:if|for|each|let)\b"))
                    {
                        List<string> values = SplitBalancedArguments(loop.Groups[2].Value);
                        if (values.Count > 1 && values.Count <= 16)
                        {
                            foreach (string value in values)
                                result.Add(prefixText + "for (" + loop.Groups[1].Value + " = [" + value + "]) " + loopRest);
                            continue;
                        }
                    }
                }

                if (cur[0] == '{')
                {
                    int cb = FindMatchingDelimiter(cur, 0, '{', '}');
                    if (cb == cur.Length - 1)
                    {
                        List<string> scope = SplitBalancedStatements(cur.Substring(1, cb - 1));
                        if (HasLocalDeclarations(scope))
                        {
                            result.Add(prefixText + cur);
                            continue;
                        }
                        List<string> innerList = UnwrapStaticControlAndBlocks(
                            scope,
                            moduleParams, moduleBodies, nonGeomModules, symmetryModules, customizerLabels,
                            strs, bools, nums, definedVars, callStack, depth + 1);
                        foreach (string ch in innerList)
                        {
                            string chClean = StripLeadingComments(ch).Trim();
                            string chLbl = ExtractCommentLabel(ch);
                            string hdr = !string.IsNullOrEmpty(chLbl) ? ("// " + chLbl + "\n") : (!string.IsNullOrEmpty(commentLbl) ? ("// " + commentLbl + "\n") : "");
                            result.Add(hdr + prefixText + chClean);
                        }
                        continue;
                    }
                }

                if (Regex.IsMatch(cur, @"^if\s*\("))
                {
                    int op = cur.IndexOf('(', 2);
                    int cp = FindMatchingDelimiter(cur, op, '(', ')');
                    if (cp > op)
                    {
                        string cond = cur.Substring(op + 1, cp - op - 1);
                        string thenStmt, afterThen;
                        if (TryConsumeSingleStatement(cur.Substring(cp + 1), out thenStmt, out afterThen))
                        {
                            string elseStmt = "";
                            bool okIf = false;
                            string afterTrim = StripLeadingComments(afterThen).TrimStart();
                            if (afterTrim.Length == 0 || afterTrim == ";")
                            {
                                okIf = true;
                            }
                            else if (StartsWithElseKeyword(afterTrim))
                            {
                                string afterElse;
                                if (TryConsumeSingleStatement(afterTrim.Substring(4), out elseStmt, out afterElse) &&
                                    StripLeadingComments(afterElse).Trim().TrimEnd(';').Trim().Length == 0)
                                {
                                    okIf = true;
                                }
                            }

                            bool condVal;
                            if (okIf && TryEvalSimpleCondition(cond, strs, bools, nums, definedVars, out condVal))
                            {
                                string chosen = condVal ? thenStmt : elseStmt;
                                chosen = StripLeadingComments(chosen).Trim();
                                if (chosen.Length > 0)
                                {
                                    if (chosen[0] == '{' && FindMatchingDelimiter(chosen, 0, '{', '}') == chosen.Length - 1)
                                    {
                                        string block = chosen.Substring(1, chosen.Length - 2);
                                        if (HasLocalDeclarations(SplitBalancedStatements(block)))
                                        {
                                            result.Add(prefixText + chosen);
                                            continue;
                                        }
                                        chosen = block;
                                    }
                                    List<string> brList = UnwrapStaticControlAndBlocks(
                                        SplitBalancedStatements(chosen),
                                        moduleParams, moduleBodies, nonGeomModules, symmetryModules, customizerLabels,
                                        strs, bools, nums, definedVars, callStack, depth + 1);
                                    foreach (string ch in brList)
                                    {
                                        string chClean = StripLeadingComments(ch).Trim();
                                        string chLbl = ExtractCommentLabel(ch);
                                        string hdr = !string.IsNullOrEmpty(chLbl) ? ("// " + chLbl + "\n") : (!string.IsNullOrEmpty(commentLbl) ? ("// " + commentLbl + "\n") : "");
                                        result.Add(hdr + prefixText + chClean);
                                    }
                                }
                                continue;
                            }
                        }
                    }
                }

                // Pure sub-assembly grouping container module unwrapping (e.g. `assy_base()`, `assy_arm_one(+1)`, `assy_head()`)
                string leafName, leafArgs, leafRest, leafInner;
                bool leafBlock;
                if (depth <= 8 &&
                    TryMatchLeadingCall(cur, out leafName, out leafArgs, out leafRest, out leafBlock, out leafInner) &&
                    !leafBlock &&
                    leafRest.Trim().TrimEnd(';').Trim().Length == 0 &&
                    moduleBodies.ContainsKey(leafName) &&
                    (callStack == null || !callStack.Contains(leafName)))
                {
                    bool isProtectedUnit =
                        (customizerLabels != null && customizerLabels.ContainsKey(leafName)) ||
                        leafName.StartsWith("part_", StringComparison.OrdinalIgnoreCase);
                    string subBody = moduleBodies[leafName];
                    if (!isProtectedUnit && !Regex.IsMatch(subBody, @"\bchildren\s*\("))
                    {
                        List<string> callArgs = SplitBalancedArguments(StripInlineCommentsSimple(leafArgs));
                        List<string> posArgs = new List<string>();
                        Dictionary<string, string> namedArgs = new Dictionary<string, string>(StringComparer.Ordinal);
                        foreach (string ca in callArgs)
                        {
                            Match nm = Regex.Match(ca, @"^(\$?[A-Za-z_][$\w]*)\s*=(?!=)\s*([\s\S]+)$");
                            if (nm.Success) namedArgs[nm.Groups[1].Value] = nm.Groups[2].Value.Trim();
                            else posArgs.Add(ca.Trim());
                        }

                        Dictionary<string, string> paramSubs = new Dictionary<string, string>(StringComparer.Ordinal);
                        Dictionary<string, string> subStrs = new Dictionary<string, string>(strs, StringComparer.Ordinal);
                        Dictionary<string, bool> subBools = new Dictionary<string, bool>(bools, StringComparer.Ordinal);
                        Dictionary<string, double> subNums = new Dictionary<string, double>(nums, StringComparer.Ordinal);
                        HashSet<string> subDefined = new HashSet<string>(definedVars, StringComparer.Ordinal);

                        string pRaw = moduleParams.ContainsKey(leafName) ? moduleParams[leafName] : "";
                        List<string> formalParams = SplitBalancedArguments(StripInlineCommentsSimple(pRaw));
                        for (int pi = 0; pi < formalParams.Count; pi++)
                        {
                            Match pm = Regex.Match(formalParams[pi], @"^(\$?[A-Za-z_][$\w]*)(?:\s*=\s*([\s\S]+))?$");
                            if (!pm.Success) continue;
                            string pName = pm.Groups[1].Value;
                            string pDef = pm.Groups[2].Success ? pm.Groups[2].Value.Trim() : null;
                            string bound = namedArgs.ContainsKey(pName) ? namedArgs[pName] : (pi < posArgs.Count ? posArgs[pi] : pDef);
                            if (bound != null)
                            {
                                paramSubs[pName] = bound;
                                subDefined.Add(pName);
                                RecordSimpleConstant(pName, bound, subStrs, subBools, subNums);
                            }
                        }

                        List<string> rawSubStmts = SplitBalancedStatements(subBody);
                        List<string> subGeomStmts = new List<string>();
                        bool preserveScope = HasLocalDeclarations(rawSubStmts) || paramSubs.Count != formalParams.Count ||
                            callArgs.Count > formalParams.Count;
                        foreach (string key in namedArgs.Keys)
                            if (!paramSubs.ContainsKey(key)) preserveScope = true;
                        foreach (string key in paramSubs.Keys)
                            if (key.StartsWith("$", StringComparison.Ordinal) ||
                                Regex.IsMatch(subBody, @"\b" + Regex.Escape(key) + @"\s*=(?!=)")) preserveScope = true;

                        foreach (string subSt in rawSubStmts)
                        {
                            if (preserveScope) break;
                            string sClean = StripLeadingComments(subSt).Trim();
                            if (sClean.Length == 0) continue;
                            if (IsPureNonGeometryStatement(subSt, nonGeomModules, subStrs, subBools, subNums, subDefined, 0))
                                continue;

                            string subLbl = ExtractCommentLabel(subSt);
                            string substituted = SubstituteScadParamsInCode(sClean, paramSubs);
                            subGeomStmts.Add((!string.IsNullOrEmpty(subLbl) ? "// " + subLbl + "\n" : "") + substituted);
                        }

                        bool hasSolidRoot = preserveScope;
                        if (!hasSolidRoot)
                        {
                            foreach (string gs in subGeomStmts)
                            {
                                string gsCheck = StripLeadingModifiers(StripLeadingComments(gs).Trim());
                                for (int ps = 0; ps < 10; ps++)
                                {
                                    string hn, ha, hr, hi;
                                    bool hb;
                                    if (!TryMatchLeadingCall(gsCheck, out hn, out ha, out hr, out hb, out hi)) break;
                                    bool dist = hn == "union" || hn == "translate" || hn == "rotate" || hn == "scale" ||
                                                hn == "mirror" || hn == "multmatrix" || hn == "color" || hn == "render" || hn == "let" ||
                                                (moduleBodies.ContainsKey(hn) && moduleBodies[hn].IndexOf("children(", StringComparison.Ordinal) >= 0);
                                    if (dist && !hb && hr.Length > 0 && !hr.StartsWith(";", StringComparison.Ordinal))
                                    {
                                        gsCheck = StripLeadingModifiers(hr);
                                        continue;
                                    }
                                    if (IsLeafSolidModelingCallName(hn)) hasSolidRoot = true;
                                    break;
                                }
                                if (hasSolidRoot) break;
                            }
                        }

                        if (!hasSolidRoot && subGeomStmts.Count >= 1)
                        {
                            HashSet<string> nextStack = callStack != null
                                ? new HashSet<string>(callStack, StringComparer.Ordinal)
                                : new HashSet<string>(StringComparer.Ordinal);
                            nextStack.Add(leafName);
                            List<string> expandedSub = UnwrapStaticControlAndBlocks(
                                subGeomStmts, moduleParams, moduleBodies, nonGeomModules, symmetryModules, customizerLabels,
                                subStrs, subBools, subNums, subDefined, nextStack, depth + 1);

                            int userModParts = 0;
                            foreach (string es in expandedSub)
                            {
                                string esLeaf = InferLeafCallLabel(StripLeadingComments(es));
                                if (!string.IsNullOrEmpty(esLeaf) && moduleBodies.ContainsKey(esLeaf))
                                    userModParts++;
                            }

                            // Require distinct instances, not distinct module names. A
                            // repeated connector is separable, a motor's primitives are not.
                            if (userModParts >= 2)
                            {
                                foreach (string ch in expandedSub)
                                {
                                    string chClean = StripLeadingComments(ch).Trim();
                                    string chLbl = ExtractCommentLabel(ch);
                                    string hdr = !string.IsNullOrEmpty(chLbl) ? ("// " + chLbl + "\n") : (!string.IsNullOrEmpty(commentLbl) ? ("// " + commentLbl + "\n") : "");
                                    result.Add(hdr + prefixText + chClean);
                                }
                                continue;
                            }
                        }
                    }
                }

                string lblHdr = !string.IsNullOrEmpty(commentLbl) ? ("// " + commentLbl + "\n") : "";
                result.Add(lblHdr + prefixText + cur);
            }

            return result;
        }

        private static HashSet<string> CollectIdentifiersInCode(string code)
        {
            HashSet<string> ids = new HashSet<string>(StringComparer.Ordinal);
            if (string.IsNullOrEmpty(code)) return ids;
            // Strip comments & string contents first
            StringBuilder sb = new StringBuilder(code.Length);
            bool inStr = false, inLine = false, inBlk = false;
            for (int i = 0; i < code.Length; i++)
            {
                char ch = code[i];
                char nxt = (i + 1 < code.Length) ? code[i + 1] : '\0';
                if (inLine) { if (ch == '\n') { inLine = false; sb.Append('\n'); } continue; }
                if (inBlk) { if (ch == '*' && nxt == '/') { inBlk = false; i++; sb.Append(' '); } continue; }
                if (inStr) { if (ch == '\\') i++; else if (ch == '"') { inStr = false; sb.Append("\"\""); } continue; }
                if (ch == '/' && nxt == '/') { inLine = true; i++; continue; }
                if (ch == '/' && nxt == '*') { inBlk = true; i++; continue; }
                if (ch == '"') { inStr = true; continue; }
                sb.Append(ch);
            }
            foreach (Match m in Regex.Matches(sb.ToString(), @"\$?[A-Za-z_][$\w]*"))
            {
                ids.Add(m.Value);
            }
            return ids;
        }

        private static string BuildTransitivePreamble(
            string seedCode,
            string directivesText,
            List<KeyValuePair<string, string>> globalSymbols,
            List<string> moduleOrder,
            Dictionary<string, string> moduleDefs,
            Dictionary<string, string> moduleParams,
            Dictionary<string, string> moduleBodies)
        {
            Dictionary<string, List<string>> globalsByName = new Dictionary<string, List<string>>(StringComparer.Ordinal);
            foreach (KeyValuePair<string, string> kv in globalSymbols)
            {
                List<string> list;
                if (!globalsByName.TryGetValue(kv.Key, out list))
                {
                    list = new List<string>();
                    globalsByName[kv.Key] = list;
                }
                list.Add(kv.Value);
            }

            HashSet<string> visited = new HashSet<string>(StringComparer.Ordinal);
            Queue<string> queue = new Queue<string>();
            foreach (string id in CollectIdentifiersInCode(seedCode))
                queue.Enqueue(id);
            if (globalsByName.ContainsKey("$fn")) queue.Enqueue("$fn");
            if (globalsByName.ContainsKey("$fa")) queue.Enqueue("$fa");
            if (globalsByName.ContainsKey("$fs")) queue.Enqueue("$fs");

            while (queue.Count > 0)
            {
                string cur = queue.Dequeue();
                if (!visited.Add(cur)) continue;

                if (moduleBodies.ContainsKey(cur))
                {
                    string combinedMod = (moduleParams.ContainsKey(cur) ? moduleParams[cur] : "") + "\n" + moduleBodies[cur];
                    foreach (string dep in CollectIdentifiersInCode(combinedMod))
                    {
                        if (!visited.Contains(dep)) queue.Enqueue(dep);
                    }
                }

                List<string> gList;
                if (globalsByName.TryGetValue(cur, out gList))
                {
                    foreach (string gRaw in gList)
                    {
                        foreach (string dep in CollectIdentifiersInCode(gRaw))
                        {
                            if (!visited.Contains(dep)) queue.Enqueue(dep);
                        }
                    }
                }
            }

            List<string> parts = new List<string>();
            if (!string.IsNullOrEmpty(directivesText)) parts.Add(directivesText);

            StringBuilder gSb = new StringBuilder();
            foreach (KeyValuePair<string, string> kv in globalSymbols)
            {
                if (visited.Contains(kv.Key))
                    gSb.AppendLine(kv.Value);
            }
            if (gSb.Length > 0) parts.Add(gSb.ToString().TrimEnd());

            StringBuilder mSb = new StringBuilder();
            foreach (string mName in moduleOrder)
            {
                if (visited.Contains(mName))
                {
                    mSb.AppendLine(moduleDefs[mName]);
                }
            }
            if (mSb.Length > 0) parts.Add(mSb.ToString().TrimEnd());

            return string.Join("\n\n", parts.ToArray()).Trim();
        }

        private static List<string> SplitBalancedStatements(string source)
        {
            List<string> list = new List<string>();
            if (string.IsNullOrEmpty(source)) return list;
            int paren = 0, bracket = 0, brace = 0;
            bool inStr = false, inLine = false, inBlk = false;
            int start = 0;
            bool hasCode = false;

            for (int i = 0; i < source.Length; i++)
            {
                char ch = source[i];
                char nxt = (i + 1 < source.Length) ? source[i + 1] : '\0';
                if (inLine) { if (ch == '\n') inLine = false; continue; }
                if (inBlk) { if (ch == '*' && nxt == '/') { inBlk = false; i++; } continue; }
                if (inStr) { if (ch == '\\') i++; else if (ch == '"') inStr = false; continue; }

                if (ch == '/' && nxt == '/') { inLine = true; i++; continue; }
                if (ch == '/' && nxt == '*') { inBlk = true; i++; continue; }
                if (ch == '"') { inStr = true; hasCode = true; continue; }

                if (!char.IsWhiteSpace(ch))
                {
                    if (!hasCode && paren == 0 && bracket == 0 && brace == 0 && ch == ';')
                    {
                        start = i + 1;
                        continue;
                    }
                    hasCode = true;
                }

                if (ch == '(') paren++;
                else if (ch == ')') paren = Math.Max(0, paren - 1);
                else if (ch == '[') bracket++;
                else if (ch == ']') bracket = Math.Max(0, bracket - 1);
                else if (ch == '{') brace++;
                else if (ch == '}')
                {
                    brace = Math.Max(0, brace - 1);
                    if (paren == 0 && bracket == 0 && brace == 0)
                    {
                        string rest = StripLeadingComments(source.Substring(i + 1)).TrimStart();
                        if (StartsWithElseKeyword(rest)) continue;
                        int endIdx = ConsumeSameLineTrailingComment(source, i);
                        string chunk = source.Substring(start, endIdx - start + 1).Trim();
                        if (chunk.Length > 0 && hasCode) list.Add(chunk);
                        i = endIdx;
                        start = i + 1;
                        hasCode = false;
                    }
                }
                else if (ch == ';' && paren == 0 && bracket == 0 && brace == 0)
                {
                    string rest = StripLeadingComments(source.Substring(i + 1)).TrimStart();
                    if (StartsWithElseKeyword(rest)) continue;
                    int endIdx = ConsumeSameLineTrailingComment(source, i);
                    string chunk = source.Substring(start, endIdx - start + 1).Trim();
                    if (chunk.Length > 0 && hasCode) list.Add(chunk);
                    i = endIdx;
                    start = i + 1;
                    hasCode = false;
                }
            }

            if (start < source.Length && hasCode)
            {
                string tail = source.Substring(start).Trim();
                if (tail.Length > 0) list.Add(tail);
            }
            return list;
        }

        private static int ConsumeSameLineTrailingComment(string source, int idx)
        {
            int j = idx + 1;
            while (j < source.Length && (source[j] == ' ' || source[j] == '\t'))
                j++;
            if (j + 1 < source.Length && source[j] == '/' && source[j + 1] == '/')
            {
                int nl = source.IndexOf('\n', j + 2);
                return nl < 0 ? (source.Length - 1) : (nl - 1);
            }
            return idx;
        }

        public static byte[] BuildSimpleScadz(string title, string mainScad)
        {
            return ScadToScadz(mainScad, title);
        }

        public static Dictionary<string, byte[]> ReadStoredZip(byte[] data)
        {
            Dictionary<string, byte[]> result = new Dictionary<string, byte[]>(StringComparer.OrdinalIgnoreCase);
            using (MemoryStream ms = new MemoryStream(data))
            using (BinaryReader br = new BinaryReader(ms))
            {
                while (ms.Position + 30 <= ms.Length)
                {
                    uint sig = br.ReadUInt32();
                    if (sig != 0x04034B50u) break;
                    br.ReadUInt16(); // version
                    br.ReadUInt16(); // flags
                    ushort method = br.ReadUInt16();
                    br.ReadUInt16(); // time
                    br.ReadUInt16(); // date
                    br.ReadUInt32(); // crc
                    uint compSize = br.ReadUInt32();
                    uint uncompSize = br.ReadUInt32();
                    ushort nameLen = br.ReadUInt16();
                    ushort extraLen = br.ReadUInt16();
                    string name = Encoding.UTF8.GetString(br.ReadBytes(nameLen)).Replace('\\', '/');
                    if (extraLen > 0) br.ReadBytes(extraLen);
                    byte[] payload = br.ReadBytes((int)compSize);
                    if (method == 0 && !name.EndsWith("/"))
                    {
                        result[name] = payload;
                    }
                    else if (method == 8 && !name.EndsWith("/"))
                    {
                        using (MemoryStream compStream = new MemoryStream(payload))
                        using (System.IO.Compression.DeflateStream ds = new System.IO.Compression.DeflateStream(compStream, System.IO.Compression.CompressionMode.Decompress))
                        using (MemoryStream outMs = new MemoryStream((int)uncompSize))
                        {
                            byte[] buf = new byte[4096];
                            int read;
                            while ((read = ds.Read(buf, 0, buf.Length)) > 0)
                                outMs.Write(buf, 0, read);
                            result[name] = outMs.ToArray();
                        }
                    }
                }
            }
            return result;
        }

        public static byte[] BuildStoredZip(List<KeyValuePair<string, byte[]>> entries)
        {
            using (MemoryStream ms = new MemoryStream())
            using (BinaryWriter bw = new BinaryWriter(ms))
            {
                List<uint> offsets = new List<uint>();
                List<uint> crcs = new List<uint>();
                List<byte[]> nameBytesList = new List<byte[]>();

                foreach (KeyValuePair<string, byte[]> entry in entries)
                {
                    byte[] nameBytes = Encoding.UTF8.GetBytes(entry.Key.Replace('\\', '/'));
                    byte[] data = entry.Value ?? new byte[0];
                    uint crc = ComputeCrc32(data);
                    offsets.Add((uint)ms.Position);
                    crcs.Add(crc);
                    nameBytesList.Add(nameBytes);

                    bw.Write(0x04034B50u);
                    bw.Write((ushort)20);
                    bw.Write((ushort)0x0800); // UTF-8
                    bw.Write((ushort)0); // Store
                    bw.Write((ushort)0);
                    bw.Write((ushort)0x555E);
                    bw.Write(crc);
                    bw.Write((uint)data.Length);
                    bw.Write((uint)data.Length);
                    bw.Write((ushort)nameBytes.Length);
                    bw.Write((ushort)0);
                    bw.Write(nameBytes);
                    bw.Write(data);
                }

                uint centralStart = (uint)ms.Position;
                for (int i = 0; i < entries.Count; i++)
                {
                    byte[] nameBytes = nameBytesList[i];
                    byte[] data = entries[i].Value ?? new byte[0];
                    bw.Write(0x02014B50u);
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
                    bw.Write(0u);
                    bw.Write(offsets[i]);
                    bw.Write(nameBytes);
                }

                uint centralSize = (uint)ms.Position - centralStart;
                bw.Write(0x06054B50u);
                bw.Write((ushort)0);
                bw.Write((ushort)0);
                bw.Write((ushort)entries.Count);
                bw.Write((ushort)entries.Count);
                bw.Write(centralSize);
                bw.Write(centralStart);
                bw.Write((ushort)0);
                bw.Flush();
                return ms.ToArray();
            }
        }
    }
}
