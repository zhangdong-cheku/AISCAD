using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Text;
using System.Threading;
using System.Windows.Forms;

namespace OpenScadGreen
{
    internal sealed class MainForm : Form
    {
        private const string DefaultSource =
            "// AISCAD 0.2 (极速轻量兼容模式 · 墨刻具身工场 · 张工的车库 出品 · MOOC2.AI)\r\n" +
            "// 语法兼容 OpenSCAD。F5 渲染，Ctrl+S 保存 .scadz 单文件项目。\r\n" +
            "// BOSL2：include <BOSL2/std.scad>\r\n" +
            "// MCAD：use <MCAD/boxes.scad>\r\n\r\n" +
            "$fn = 64;\r\n\r\n" +
            "difference() {\r\n" +
            "    union() {\r\n" +
            "        cube([40, 24, 12], center = true);\r\n" +
            "        translate([0, 0, 8])\r\n" +
            "            cylinder(h = 10, r = 8, center = true);\r\n" +
            "    }\r\n" +
            "    cylinder(h = 40, r = 3.2, center = true);\r\n" +
            "    translate([-12, 0, 0]) cylinder(h = 40, r = 2.2, center = true);\r\n" +
            "    translate([12, 0, 0]) cylinder(h = 40, r = 2.2, center = true);\r\n" +
            "}\r\n";

        private static readonly UTF8Encoding Utf8 = new UTF8Encoding(false);

        private readonly AppSettings _settings = AppSettings.Shared;
        private readonly OpenScadEngine _engine = new OpenScadEngine();
        private readonly TextBox _editor = new TextBox();
        private readonly TextBox _log = new TextBox();
        private readonly MeshView _view = new MeshView();
        private readonly StatusStrip _status = new StatusStrip();
        private readonly ToolStripStatusLabel _statusText = new ToolStripStatusLabel();
        private readonly ToolStripStatusLabel _positionText = new ToolStripStatusLabel();
        private readonly ToolStripMenuItem _recentMenu = new ToolStripMenuItem("最近文件");
        private readonly ToolStripButton _orthoButton = new ToolStripButton("正交");
        private ToolStrip _toolbar;
        private TableLayoutPanel _rootLayout;

        private readonly string _initialFile;
        private string _path;
        private bool _dirty;
        private bool _loading;
        private bool _autoPreview = true;
        private int _job;

        public MainForm(string initialFile)
        {
            _initialFile = initialFile;
            Text = AppInfo.DisplayName;
            Font = new Font("Microsoft YaHei UI", 9f);
            StartPosition = FormStartPosition.CenterScreen;
            MinimumSize = new Size(920, 620);
            Width = Math.Max(960, _settings.WindowW);
            Height = Math.Max(640, _settings.WindowH);
            BackColor = Color.FromArgb(236, 235, 227);
            AllowDrop = true;

            try
            {
                Icon icon = Icon.ExtractAssociatedIcon(PortablePaths.ExePath);
                if (icon != null) Icon = icon;
            }
            catch { }

            MainMenuStrip = BuildMenu();
            ToolStrip toolbar = BuildToolbar();
            _toolbar = toolbar;
            BuildEditor();
            BuildLog();
            _view.Orthographic = _settings.Orthographic;
            _orthoButton.Checked = _settings.Orthographic;

            SplitContainer body = new SplitContainer
            {
                Dock = DockStyle.Fill,
                SplitterWidth = 5,
                BackColor = Color.FromArgb(203, 201, 188)
            };
            body.Panel1.Controls.Add(_editor);
            body.Panel1.Padding = new Padding(4, 4, 2, 4);
            body.Panel1.BackColor = Color.FromArgb(244, 243, 236);
            body.Panel2.Controls.Add(_view);
            body.Panel2.Padding = new Padding(2, 4, 4, 4);
            body.Panel2.BackColor = Color.FromArgb(255, 255, 229);

            Panel logHost = new Panel { Dock = DockStyle.Fill, Padding = new Padding(4, 0, 4, 4), BackColor = BackColor };
            logHost.Controls.Add(_log);

            TableLayoutPanel root = new TableLayoutPanel { Dock = DockStyle.Fill, ColumnCount = 1, RowCount = 4, BackColor = BackColor };
            _rootLayout = root;
            root.RowStyles.Add(new RowStyle(SizeType.AutoSize));
            root.RowStyles.Add(new RowStyle(SizeType.Percent, 100));
            root.RowStyles.Add(new RowStyle(SizeType.Absolute, 130));
            root.RowStyles.Add(new RowStyle(SizeType.AutoSize));
            root.Controls.Add(toolbar, 0, 0);
            root.Controls.Add(body, 0, 1);
            root.Controls.Add(logHost, 0, 2);
            root.Controls.Add(_status, 0, 3);
            Controls.Add(root);
            Controls.Add(MainMenuStrip);

            _status.Dock = DockStyle.Fill;
            _status.SizingGrip = false;
            _status.BackColor = Color.FromArgb(230, 229, 220);
            _statusText.Spring = true;
            _statusText.TextAlign = ContentAlignment.MiddleLeft;
            _positionText.TextAlign = ContentAlignment.MiddleRight;
            _status.Items.Add(_statusText);
            _status.Items.Add(_positionText);

            DragEnter += delegate(object s, DragEventArgs e)
            {
                if (e.Data != null && e.Data.GetDataPresent(DataFormats.FileDrop))
                    e.Effect = DragDropEffects.Copy;
            };
            DragDrop += delegate(object s, DragEventArgs e)
            {
                string[] files = e.Data != null ? e.Data.GetData(DataFormats.FileDrop) as string[] : null;
                if (files != null && files.Length > 0) OpenPath(files[0]);
            };

            Shown += delegate
            {
                if (body.Width > 200)
                    body.SplitterDistance = (int)(body.Width * 0.42);
                if (_autoPreview && !string.IsNullOrEmpty(_editor.Text.Trim()))
                    RenderPreviewAsync();
            };
        }

        protected override void OnLoad(EventArgs e)
        {
            base.OnLoad(e);
            if (_settings.Maximized)
                WindowState = FormWindowState.Maximized;
            else if (IsOnScreen(_settings.WindowX, _settings.WindowY))
                Location = new Point(_settings.WindowX, _settings.WindowY);

            if (!PortablePaths.EngineReady)
            {
                SetStatus("当前未启用原生引擎 (" + AppInfo.ProbeOs().NativeEngineReason + ")");
                AppendLog(PortablePaths.EngineMissingMessage);
            }
            else
            {
                SetStatus(AppInfo.DisplayName + " " + AppInfo.Version + " · OpenSCAD 2026.09.29 (Manifold) · 轻量模式");
            }
            Program.MarkStartupHealthy();

            if (!string.IsNullOrEmpty(_initialFile) && File.Exists(_initialFile))
                LoadFile(_initialFile, true);
            else if (!string.IsNullOrEmpty(_settings.LastFile) && File.Exists(_settings.LastFile))
                LoadFile(_settings.LastFile, false);
            else
            {
                SetSource(DefaultSource, null);
                _autoPreview = true;
            }
        }

        protected override void OnFormClosing(FormClosingEventArgs e)
        {
            if (!ConfirmDiscard())
            {
                e.Cancel = true;
                return;
            }
            _settings.Maximized = WindowState == FormWindowState.Maximized;
            if (WindowState == FormWindowState.Normal)
            {
                _settings.WindowX = Left;
                _settings.WindowY = Top;
                _settings.WindowW = Width;
                _settings.WindowH = Height;
            }
            _settings.Orthographic = _view.Orthographic;
            _settings.Save();
            base.OnFormClosing(e);
        }

        private void ApplyNativeLanguageChoice(string pref)
        {
            _settings.SetLanguage(pref);
            RefreshNativeChromeTexts();
        }

        private void RefreshNativeChromeTexts()
        {
            if (IsDisposed) return;
            SuspendLayout();
            try
            {
                if (MainMenuStrip != null)
                {
                    Controls.Remove(MainMenuStrip);
                    MainMenuStrip.Dispose();
                }
                MainMenuStrip = BuildMenu();
                Controls.Add(MainMenuStrip);

                if (_rootLayout != null && _toolbar != null)
                {
                    _rootLayout.Controls.Remove(_toolbar);
                    _toolbar.Dispose();
                    _toolbar = BuildToolbar();
                    _rootLayout.Controls.Add(_toolbar, 0, 0);
                }
                UpdateTitle();
                SetStatus(UiText.Pick("界面语言已切换为简体中文", "UI language switched to English"));
            }
            finally
            {
                ResumeLayout(true);
            }
        }

        private MenuStrip BuildMenu()
        {
            MenuStrip menu = new MenuStrip { BackColor = Color.FromArgb(232, 231, 223) };
            _recentMenu.Text = UiText.Pick("最近文件", "Recent Files");

            ToolStripMenuItem file = new ToolStripMenuItem(UiText.Pick("文件", "File"));
            file.DropDownItems.Add(Item(UiText.Pick("新建", "New"), Keys.Control | Keys.N, NewFile));
            file.DropDownItems.Add(Item(UiText.Pick("打开 (.scadz / .scad)", "Open (.scadz / .scad)"), Keys.Control | Keys.O, OpenFile));
            file.DropDownItems.Add(Item(UiText.Pick("保存 (.scadz)", "Save (.scadz)"), Keys.Control | Keys.S, delegate { SaveFile(); }));
            file.DropDownItems.Add(Item(UiText.Pick("另存为 (.scadz / .scad)", "Save As (.scadz / .scad)"), Keys.None, delegate { SaveFileAs(); }));
            file.DropDownItems.Add(_recentMenu);
            _recentMenu.DropDownOpening += delegate { RebuildRecent(); };
            file.DropDownItems.Add(new ToolStripSeparator());
            file.DropDownItems.Add(Item(UiText.Pick("导出 GLB (glTF 2.0)", "Export GLB (glTF 2.0)"), Keys.None, delegate { ExportWithDialog("glb"); }));
            file.DropDownItems.Add(Item(UiText.Pick("导出 STL", "Export STL"), Keys.Control | Keys.E, delegate { ExportWithDialog("stl"); }));
            file.DropDownItems.Add(Item(UiText.Pick("导出 3MF", "Export 3MF"), Keys.None, delegate { ExportWithDialog("3mf"); }));
            file.DropDownItems.Add(Item(UiText.Pick("导出其他格式 (OFF/WRL/DXF/SVG/CSG/PNG)", "Export Other Formats (OFF/WRL/DXF/SVG/CSG/PNG)"), Keys.None, delegate { ExportWithDialog(null); }));
            file.DropDownItems.Add(new ToolStripSeparator());
            file.DropDownItems.Add(Item(UiText.Pick("关联 .scadz / .scad 文件到本程序", "Associate .scadz / .scad Files"), Keys.None, delegate
            {
                string msg;
                SystemIntegration.EnsureScadzAssociation(out msg);
                AppendLog(msg);
                SetStatus(msg);
            }));
            file.DropDownItems.Add(Item(UiText.Pick("创建桌面快捷方式", "Create Desktop Shortcut"), Keys.None, delegate
            {
                string msg;
                SystemIntegration.CreateDesktopShortcut(out msg);
                AppendLog(msg);
                SetStatus(msg);
            }));
            file.DropDownItems.Add(new ToolStripSeparator());
            file.DropDownItems.Add(Item(UiText.Pick("退出", "Exit"), Keys.Alt | Keys.F4, Close));

            ToolStripMenuItem model = new ToolStripMenuItem(UiText.Pick("设计", "Design"));
            model.DropDownItems.Add(Item(UiText.Pick("预览渲染 (F5)", "Render Preview (F5)"), Keys.F5, RenderPreviewAsync));
            model.DropDownItems.Add(Item(UiText.Pick("适应视图", "Fit View"), Keys.None, delegate { _view.Frame(); }));
            if (FeatureFlags.IsEnabled("legacyOpenScadGui", false))
            {
                model.DropDownItems.Add(Item(UiText.Pick("用 OpenSCAD 原界面打开", "Open in Classic OpenSCAD GUI"), Keys.None, OpenOfficialGui));
            }

            ToolStripMenuItem examples = new ToolStripMenuItem(UiText.Pick("示例", "Examples"));
            BuildExamples(examples);

            string curPref = UiText.NormalizePref(_settings.Language);
            ToolStripMenuItem langMenu = new ToolStripMenuItem(UiText.Pick("语言 (Language)", "Language (语言)"));
            ToolStripMenuItem langAuto = new ToolStripMenuItem(UiText.Pick("自动跟随系统 (Auto)", "Auto (Follow System)")) { Checked = curPref == "auto" };
            langAuto.Click += delegate { ApplyNativeLanguageChoice("auto"); };
            ToolStripMenuItem langZh = new ToolStripMenuItem("简体中文 (Chinese)") { Checked = curPref == "zh" };
            langZh.Click += delegate { ApplyNativeLanguageChoice("zh"); };
            ToolStripMenuItem langEn = new ToolStripMenuItem("English (英文)") { Checked = curPref == "en" };
            langEn.Click += delegate { ApplyNativeLanguageChoice("en"); };
            langMenu.DropDownItems.Add(langAuto);
            langMenu.DropDownItems.Add(langZh);
            langMenu.DropDownItems.Add(langEn);

            ToolStripMenuItem help = new ToolStripMenuItem(UiText.Pick("帮助", "Help"));
            help.DropDownItems.Add(Item(UiText.Pick("访问官网 MOOC2.AI", "Visit MOOC2.AI"), Keys.None, delegate { try { Process.Start(AppInfo.WebsiteUrl); } catch { } }));
            help.DropDownItems.Add(Item(UiText.Pick("打开程序与日志目录", "Open Data & Logs Folder"), Keys.None, delegate { try { Process.Start("explorer.exe", PortablePaths.DataDir); } catch { } }));
            help.DropDownItems.Add(Item(UiText.Pick("查看第三方开源许可", "Third-Party Open-Source Notices"), Keys.None, ShowThirdPartyNotices));
            help.DropDownItems.Add(Item(UiText.Pick("以安全模式重新启动工作台", "Restart Studio in Safe Mode"), Keys.None, RestartInSafeMode));
            help.DropDownItems.Add(new ToolStripSeparator());
            help.DropDownItems.Add(Item(UiText.Pick("关于 ", "About ") + AppInfo.DisplayName, Keys.None, ShowAbout));

            menu.Items.Add(file);
            menu.Items.Add(model);
            menu.Items.Add(examples);
            menu.Items.Add(langMenu);
            menu.Items.Add(help);
            return menu;
        }

        private ToolStrip BuildToolbar()
        {
            ToolStrip bar = new ToolStrip
            {
                GripStyle = ToolStripGripStyle.Hidden,
                Dock = DockStyle.Fill,
                BackColor = Color.FromArgb(243, 242, 235),
                Padding = new Padding(4, 2, 4, 2)
            };
            bar.Items.Add(Button(UiText.Pick("新建", "New"), NewFile));
            bar.Items.Add(Button(UiText.Pick("打开 .scadz", "Open .scadz"), OpenFile));
            bar.Items.Add(Button(UiText.Pick("保存 .scadz", "Save .scadz"), delegate { SaveFile(); }));
            bar.Items.Add(new ToolStripSeparator());
            bar.Items.Add(Button(UiText.Pick("渲染 F5", "Render F5"), RenderPreviewAsync));
            bar.Items.Add(Button(UiText.Pick("导出 GLB", "Export GLB"), delegate { ExportWithDialog("glb"); }));
            bar.Items.Add(Button(UiText.Pick("导出 STL", "Export STL"), delegate { ExportWithDialog("stl"); }));
            _orthoButton.Text = UiText.Pick("正交", "Ortho");
            _orthoButton.CheckOnClick = true;
            _orthoButton.Checked = _view.Orthographic;
            _orthoButton.CheckedChanged += delegate { _view.Orthographic = _orthoButton.Checked; };
            bar.Items.Add(_orthoButton);
            if (FeatureFlags.IsEnabled("legacyOpenScadGui", false))
            {
                bar.Items.Add(Button(UiText.Pick("原界面", "Classic GUI"), OpenOfficialGui));
            }
            bar.Items.Add(new ToolStripSeparator());
            bar.Items.Add(Button(UiText.Pick("关于", "About"), ShowAbout));
            return bar;
        }

        private void BuildEditor()
        {
            _editor.Multiline = true;
            _editor.ScrollBars = ScrollBars.Both;
            _editor.AcceptsTab = true;
            _editor.WordWrap = false;
            _editor.Dock = DockStyle.Fill;
            _editor.BorderStyle = BorderStyle.FixedSingle;
            _editor.BackColor = Color.FromArgb(255, 255, 248);
            _editor.ForeColor = Color.FromArgb(27, 31, 35);
            _editor.Font = PickMono(11f);
            _editor.HideSelection = false;
            _editor.TextChanged += delegate
            {
                if (_loading) return;
                _dirty = true;
                UpdateTitle();
            };
            _editor.KeyUp += delegate { UpdateCaret(); };
            _editor.MouseUp += delegate { UpdateCaret(); };
        }

        private void BuildLog()
        {
            _log.Multiline = true;
            _log.ReadOnly = true;
            _log.ScrollBars = ScrollBars.Both;
            _log.Dock = DockStyle.Fill;
            _log.BorderStyle = BorderStyle.FixedSingle;
            _log.BackColor = Color.FromArgb(255, 255, 250);
            _log.ForeColor = Color.FromArgb(36, 41, 47);
            _log.Font = PickMono(9f);
            _log.WordWrap = false;
        }

        private void BuildExamples(ToolStripMenuItem root)
        {
            if (!Directory.Exists(PortablePaths.ExamplesDir))
            {
                root.DropDownItems.Add(new ToolStripMenuItem("未找到示例") { Enabled = false });
                return;
            }
            string[] dirs = Directory.GetDirectories(PortablePaths.ExamplesDir);
            Array.Sort(dirs, StringComparer.OrdinalIgnoreCase);
            foreach (string dir in dirs)
            {
                ToolStripMenuItem group = new ToolStripMenuItem(Path.GetFileName(dir));
                string[] files = Directory.GetFiles(dir, "*.scad");
                Array.Sort(files, StringComparer.OrdinalIgnoreCase);
                foreach (string file in files)
                {
                    string path = file;
                    group.DropDownItems.Add(new ToolStripMenuItem(Path.GetFileName(path), null, delegate { OpenPath(path); }));
                }
                if (group.DropDownItems.Count > 0) root.DropDownItems.Add(group);
            }
        }

        private void RebuildRecent()
        {
            _recentMenu.DropDownItems.Clear();
            bool any = false;
            foreach (string path in _settings.Recent.Where(File.Exists).Take(10))
            {
                any = true;
                string itemPath = path;
                _recentMenu.DropDownItems.Add(new ToolStripMenuItem(path, null, delegate { OpenPath(itemPath); }));
            }
            if (!any) _recentMenu.DropDownItems.Add(new ToolStripMenuItem("（空）") { Enabled = false });
        }

        private void NewFile()
        {
            if (!ConfirmDiscard()) return;
            SetSource(DefaultSource, null);
            _autoPreview = false;
        }

        private void OpenFile()
        {
            using (OpenFileDialog dialog = new OpenFileDialog())
            {
                dialog.Filter = "OpenSCAD 项目 (*.scadz;*.scad)|*.scadz;*.scad|所有文件|*.*";
                dialog.InitialDirectory = !string.IsNullOrEmpty(_settings.LastDirectory) && Directory.Exists(_settings.LastDirectory)
                    ? _settings.LastDirectory
                    : PortablePaths.AppRoot;
                if (dialog.ShowDialog(this) == DialogResult.OK)
                    OpenPath(dialog.FileName);
            }
        }

        private void OpenPath(string path)
        {
            if (!ConfirmDiscard()) return;
            if (!File.Exists(path))
            {
                MessageBox.Show(this, "找不到文件：" + path, Text, MessageBoxButtons.OK, MessageBoxIcon.Warning);
                return;
            }
            LoadFile(path, true);
        }

        private void LoadFile(string path, bool markRecent)
        {
            string source;
            if (path.EndsWith(".scadz", StringComparison.OrdinalIgnoreCase))
            {
                source = SystemIntegration.ReadScadzMainSource(File.ReadAllBytes(path));
            }
            else if (path.EndsWith(".scad", StringComparison.OrdinalIgnoreCase) ||
                     path.EndsWith(".csg", StringComparison.OrdinalIgnoreCase))
            {
                source = ScadzArchive.ResolveScadExternalDependencies(File.ReadAllText(path, Encoding.UTF8), path);
            }
            else
            {
                source = File.ReadAllText(path, Encoding.UTF8);
            }
            SetSource(source, path);
            if (markRecent)
            {
                _settings.Remember(path);
                _settings.Save();
            }
            _autoPreview = true;
            RenderPreviewAsync();
        }

        private bool SaveFile()
        {
            if (string.IsNullOrEmpty(_path)) return SaveFileAs();
            WriteCurrent(_path);
            return true;
        }

        private bool SaveFileAs()
        {
            using (SaveFileDialog dialog = new SaveFileDialog())
            {
                dialog.Filter = "OpenSCAD 单文件项目 (*.scadz)|*.scadz|OpenSCAD 脚本 (*.scad)|*.scad";
                dialog.FileName = string.IsNullOrEmpty(_path) ? "未命名.scadz" : Path.GetFileName(_path);
                dialog.InitialDirectory = !string.IsNullOrEmpty(_settings.LastDirectory) && Directory.Exists(_settings.LastDirectory)
                    ? _settings.LastDirectory
                    : PortablePaths.AppRoot;
                if (dialog.ShowDialog(this) != DialogResult.OK) return false;
                WriteCurrent(dialog.FileName);
                _settings.Remember(dialog.FileName);
                _settings.Save();
                return true;
            }
        }

        private void WriteCurrent(string path)
        {
            if (path.EndsWith(".scadz", StringComparison.OrdinalIgnoreCase))
            {
                byte[] bytes = SystemIntegration.BuildSimpleScadz(Path.GetFileNameWithoutExtension(path), _editor.Text);
                SafeFile.WriteAllBytes(path, bytes);
            }
            else
            {
                SafeFile.WriteAllText(path, _editor.Text, Utf8);
            }
            _path = path;
            _dirty = false;
            UpdateTitle();
            SetStatus("已保存 " + Path.GetFileName(path));
        }

        private void RenderPreviewAsync()
        {
            int mine = Interlocked.Increment(ref _job);
            string code = _editor.Text;
            string output = Path.Combine(PortablePaths.PreviewDir, "preview.stl");
            SetStatus("正在建模…");
            UseWaitCursor = true;

            ThreadPool.QueueUserWorkItem(delegate
            {
                string scad = Path.Combine(PortablePaths.PreviewDir, "untitled.scad");
                try
                {
                    Directory.CreateDirectory(PortablePaths.PreviewDir);
                    File.WriteAllText(scad, code, Utf8);
                    ExportResult exported = _engine.ExportSync(scad, output, 180000);
                    StlMesh mesh = exported.Ok ? StlMesh.Load(output) : null;
                    if (IsDisposed) return;
                    BeginInvoke((Action)delegate
                    {
                        if (mine != _job || IsDisposed) return;
                        UseWaitCursor = false;
                        if (!exported.Ok || mesh == null)
                        {
                            SetStatus("渲染失败");
                            AppendLog(exported.Log);
                            return;
                        }
                        _view.SetMesh(mesh);
                        SetStatus(string.Format("{0} 个三角面    {1}    ({2} ms)", mesh.TriangleCount, mesh.SizeText, exported.ElapsedMs));
                        AppendLog(string.IsNullOrEmpty(exported.Log) ? "预览已更新。" : exported.Log);
                    });
                }
                catch (Exception ex)
                {
                    if (!IsDisposed)
                    {
                        BeginInvoke((Action)delegate
                        {
                            if (mine == _job) UseWaitCursor = false;
                            SetStatus("渲染失败");
                            AppendLog(ex.Message);
                        });
                    }
                }
            });
        }

        private void ExportWithDialog(string kind)
        {
            string filter = kind == "stl"
                ? "STL (*.stl)|*.stl"
                : kind == "3mf"
                    ? "3MF (*.3mf)|*.3mf"
                    : kind == "glb"
                        ? "Binary glTF 2.0 (*.glb)|*.glb"
                        : "GLB (*.glb)|*.glb|STL (*.stl)|*.stl|3MF (*.3mf)|*.3mf|OFF (*.off)|*.off|WRL (*.wrl)|*.wrl|SVG (*.svg)|*.svg|DXF (*.dxf)|*.dxf|CSG (*.csg)|*.csg|PNG (*.png)|*.png";
            string name = Path.GetFileNameWithoutExtension(_path ?? "模型");
            using (SaveFileDialog dialog = new SaveFileDialog())
            {
                dialog.Filter = filter;
                dialog.FileName = name + "." + (string.IsNullOrEmpty(kind) ? "glb" : kind);
                dialog.InitialDirectory = !string.IsNullOrEmpty(_settings.LastDirectory) && Directory.Exists(_settings.LastDirectory)
                    ? _settings.LastDirectory
                    : PortablePaths.AppRoot;
                if (dialog.ShowDialog(this) != DialogResult.OK) return;

                string outPath = dialog.FileName;
                string code = _editor.Text;
                SetStatus("正在导出 " + Path.GetFileName(outPath) + "…");
                UseWaitCursor = true;
                ThreadPool.QueueUserWorkItem(delegate
                {
                    string scad = Path.Combine(PortablePaths.PreviewDir, "export_tmp.scad");
                    Directory.CreateDirectory(PortablePaths.PreviewDir);
                    File.WriteAllText(scad, code, Utf8);
                    ExportResult res = _engine.ExportSync(scad, outPath, 180000);
                    if (!IsDisposed)
                    {
                        BeginInvoke((Action)delegate
                        {
                            UseWaitCursor = false;
                            SetStatus(res.Ok ? "已导出 " + outPath : "导出失败");
                            if (!string.IsNullOrEmpty(res.Log)) AppendLog(res.Log);
                        });
                    }
                });
            }
        }

        private void OpenOfficialGui()
        {
            if (!File.Exists(PortablePaths.EngineGui))
            {
                MessageBox.Show(this, PortablePaths.EngineMissingMessage, Text, MessageBoxButtons.OK, MessageBoxIcon.Warning);
                return;
            }
            string scadPath = Path.Combine(PortablePaths.PreviewDir, "bridge.scad");
            Directory.CreateDirectory(PortablePaths.PreviewDir);
            SafeFile.WriteAllText(scadPath, _editor.Text, Utf8);
            OpenScadEngine.LaunchGui(scadPath);
        }

        private void SetSource(string text, string path)
        {
            _loading = true;
            _editor.Text = (text ?? "").Replace("\r\n", "\n").Replace("\n", Environment.NewLine);
            _loading = false;
            _path = path;
            _dirty = false;
            UpdateTitle();
            UpdateCaret();
        }

        private bool ConfirmDiscard()
        {
            if (!_dirty) return true;
            DialogResult answer = MessageBox.Show(this, "脚本已修改，是否保存？", Text, MessageBoxButtons.YesNoCancel, MessageBoxIcon.Question);
            if (answer == DialogResult.Cancel) return false;
            if (answer == DialogResult.No) return true;
            return SaveFile();
        }

        private void UpdateTitle()
        {
            string name = string.IsNullOrEmpty(_path) ? "未命名.scadz" : Path.GetFileName(_path);
            Text = AppInfo.DisplayName + " (轻量模式) — " + name + (_dirty ? " *" : "");
        }

        private void UpdateCaret()
        {
            int line = _editor.GetLineFromCharIndex(_editor.SelectionStart) + 1;
            int col = _editor.SelectionStart - _editor.GetFirstCharIndexFromLine(line - 1) + 1;
            _positionText.Text = string.Format("行 {0}  列 {1}", line, col);
        }

        private void SetStatus(string text) { _statusText.Text = text; }

        private void AppendLog(string text)
        {
            if (string.IsNullOrEmpty(text) || string.IsNullOrEmpty(text.Trim())) return;
            _log.AppendText("[" + DateTime.Now.ToString("HH:mm:ss") + "] " + text.Trim() + Environment.NewLine);
            _log.SelectionStart = _log.TextLength;
            _log.ScrollToCaret();
        }

        private void ShowThirdPartyNotices()
        {
            try
            {
                if (File.Exists(PortablePaths.ThirdPartyNoticesPath))
                {
                    Process.Start("notepad.exe", "\"" + PortablePaths.ThirdPartyNoticesPath + "\"");
                    return;
                }
            }
            catch { }
            MessageBox.Show(this, AppInfo.EngineAttribution + "\n\n" + AppInfo.Copyright, AppInfo.DisplayName, MessageBoxButtons.OK, MessageBoxIcon.Information);
        }

        private void RestartInSafeMode()
        {
            if (!ConfirmDiscard()) return;
            try
            {
                Process.Start(new ProcessStartInfo(PortablePaths.ExePath, "--safe-mode") { UseShellExecute = false });
                Close();
            }
            catch (Exception ex)
            {
                MessageBox.Show(this, "启动安全模式失败：" + ex.Message, AppInfo.DisplayName, MessageBoxButtons.OK, MessageBoxIcon.Error);
            }
        }

        private void ShowAbout()
        {
            using (Form dlg = new Form())
            {
                dlg.Text = "关于 " + AppInfo.DisplayName;
                dlg.Font = Font;
                dlg.FormBorderStyle = FormBorderStyle.FixedDialog;
                dlg.StartPosition = FormStartPosition.CenterParent;
                dlg.MaximizeBox = false;
                dlg.MinimizeBox = false;
                dlg.ClientSize = new Size(560, 390);
                dlg.BackColor = Color.FromArgb(248, 247, 242);

                TextBox box = new TextBox
                {
                    Multiline = true,
                    ReadOnly = true,
                    ScrollBars = ScrollBars.Vertical,
                    BorderStyle = BorderStyle.FixedSingle,
                    BackColor = Color.FromArgb(255, 255, 252),
                    Font = new Font("Microsoft YaHei UI", 9.2f),
                    Location = new Point(16, 16),
                    Size = new Size(528, 308),
                    Text = AppInfo.BuildCliVersionText().Replace("\r\n", "\n").Replace("\n", Environment.NewLine)
                };
                box.SelectionStart = 0;
                box.SelectionLength = 0;

                Button btnSite = new Button { Text = "访问 MOOC2.AI", Location = new Point(16, 338), Size = new Size(124, 34) };
                btnSite.Click += delegate { try { Process.Start(AppInfo.WebsiteUrl); } catch { } };

                Button btnCopy = new Button { Text = "复制诊断信息", Location = new Point(148, 338), Size = new Size(118, 34) };
                btnCopy.Click += delegate
                {
                    try
                    {
                        Clipboard.SetText(AppInfo.BuildDiagnosticReport("", "WinForms 轻量模式"));
                        MessageBox.Show(dlg, "诊断信息已复制到剪贴板。", AppInfo.DisplayName, MessageBoxButtons.OK, MessageBoxIcon.Information);
                    }
                    catch { }
                };

                Button btnLic = new Button { Text = "第三方许可", Location = new Point(274, 338), Size = new Size(108, 34) };
                btnLic.Click += delegate { ShowThirdPartyNotices(); };

                Button btnClose = new Button { Text = "确定", Location = new Point(452, 338), Size = new Size(92, 34), DialogResult = DialogResult.OK };

                dlg.Controls.Add(box);
                dlg.Controls.Add(btnSite);
                dlg.Controls.Add(btnCopy);
                dlg.Controls.Add(btnLic);
                dlg.Controls.Add(btnClose);
                dlg.AcceptButton = btnClose;
                dlg.ShowDialog(this);
            }
        }

        private static ToolStripMenuItem Item(string text, Keys keys, Action action)
        {
            ToolStripMenuItem item = new ToolStripMenuItem(text, null, delegate { action(); });
            item.ShortcutKeys = keys;
            return item;
        }

        private static ToolStripButton Button(string text, Action action)
        {
            return new ToolStripButton(text, null, delegate { action(); }) { DisplayStyle = ToolStripItemDisplayStyle.Text };
        }

        private static Font PickMono(float size)
        {
            return new Font("Consolas", size, FontStyle.Regular, GraphicsUnit.Point);
        }

        private static bool IsOnScreen(int x, int y)
        {
            if (x == int.MinValue || y == int.MinValue) return false;
            Rectangle probe = new Rectangle(x, y, 200, 80);
            return Screen.AllScreens.Any(delegate(Screen screen) { return screen.WorkingArea.IntersectsWith(probe); });
        }
    }
}
