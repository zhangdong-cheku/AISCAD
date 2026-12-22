using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Threading;
using System.Windows.Forms;

namespace OpenScadGreen
{
    internal sealed class StudioHostForm : Form
    {
        private readonly string _url;
        private readonly string _initialFile;
        private readonly Panel _hostPanel = new Panel();
        private readonly Label _loading = new Label();
        private readonly Panel _watchdogBanner = new Panel();
        private readonly Label _watchdogText = new Label();
        private readonly AppSettings _settings = AppSettings.Shared;
        private readonly System.Windows.Forms.Timer _watchdogTimer = new System.Windows.Forms.Timer();
        private WebView2NativeHost _webView;
        private StudioServer _server;
        private bool _fallbackLaunched;
        private bool _webViewReady;
        private string _pendingExternalFile = "";
        private int _nativeDialogDepth;
        private string _currentTitleFile = "";
        private bool _currentTitleDirty;
        private Button _btnWaitWatchdog;
        private Button _btnReloadWatchdog;
        private DateTime _watchdogSnoozeUntilUtc = DateTime.MinValue;

        public StudioHostForm(string url, string initialFile)
        {
            _url = url;
            _initialFile = initialFile ?? "";
            _currentTitleFile = string.IsNullOrEmpty(_initialFile) ? "" : Path.GetFileName(_initialFile);

            string suffix = string.IsNullOrEmpty(_currentTitleFile) ? "" : " — " + _currentTitleFile;
            string safeTag = AppInfo.SafeModeActive ? UiText.Pick(" [安全模式]", " [Safe Mode]") : "";
            Text = AppInfo.DisplayName + safeTag + suffix;
            Font = new Font("Microsoft YaHei UI", 9.5f);
            BackColor = Color.FromArgb(236, 235, 227);
            ForeColor = Color.FromArgb(31, 36, 40);
            FormBorderStyle = FormBorderStyle.Sizable;
            Size = new Size(Math.Max(1024, _settings.WindowW), Math.Max(680, _settings.WindowH));
            MinimumSize = new Size(960, 620);
            if (_settings.WindowX > -10000 && _settings.WindowY > -10000 &&
                IsPositionOnAnyScreen(_settings.WindowX, _settings.WindowY, Size.Width, Size.Height))
            {
                StartPosition = FormStartPosition.Manual;
                Location = new Point(_settings.WindowX, _settings.WindowY);
            }
            else
            {
                StartPosition = FormStartPosition.CenterScreen;
            }
            WindowState = _settings.Maximized ? FormWindowState.Maximized : FormWindowState.Normal;
            KeyPreview = true;

            try
            {
                Icon icon = Icon.ExtractAssociatedIcon(PortablePaths.ExePath);
                if (icon != null) Icon = icon;
            }
            catch { }

            BuildWatchdogBanner();

            _loading.Dock = DockStyle.Fill;
            _loading.TextAlign = ContentAlignment.MiddleCenter;
            _loading.Font = new Font("Microsoft YaHei UI", 11f);
            _loading.ForeColor = Color.FromArgb(90, 98, 106);
            _loading.BackColor = Color.FromArgb(245, 244, 238);
            _loading.Text = UiText.Pick("正在启动 ", "Starting ") + AppInfo.DisplayName + " (" + AppInfo.Version + ")…\n" +
                            AppInfo.Publisher + " · " + AppInfo.WebsiteLabel;

            _hostPanel.Dock = DockStyle.Fill;
            _hostPanel.BackColor = Color.FromArgb(245, 244, 238);
            _hostPanel.Resize += delegate { if (_webView != null) _webView.UpdateBounds(); };

            Controls.Add(_hostPanel);
            Controls.Add(_loading);
            Controls.Add(_watchdogBanner);
            _loading.BringToFront();

            _watchdogTimer.Interval = 3000;
            _watchdogTimer.Tick += OnWatchdogTick;

            Shown += delegate { InitializeWebView(); };
            Move += delegate { if (_webView != null) _webView.NotifyParentMoved(); };
            // 最小化/还原后重新显示并刷新尺寸，避免恢复后白屏
            SizeChanged += delegate
            {
                if (_webView == null) return;
                if (WindowState == FormWindowState.Minimized) { _webView.SetVisible(false); return; }
                _webView.SetVisible(true);
                _webView.UpdateBounds();
                _webView.NotifyParentMoved();
            };
            KeyDown += delegate(object s, KeyEventArgs ke)
            {
                // 紧急恢复热键 Ctrl+Alt+R：当渲染页面异常卡住时可由原生宿主直接强制刷新恢复
                if (ke.Control && ke.Alt && ke.KeyCode == Keys.R && _webView != null)
                {
                    ke.Handled = true;
                    RecoverUnresponsiveFrontend();
                }
            };
            UiText.LanguageChanged += OnHostLanguageChanged;
        }

        private void OnHostLanguageChanged()
        {
            if (IsDisposed || !IsHandleCreated) return;
            try
            {
                BeginInvoke((Action)delegate
                {
                    if (IsDisposed) return;
                    UpdateWindowTitle(_currentTitleFile, _currentTitleDirty);
                    if (_btnWaitWatchdog != null)
                        _btnWaitWatchdog.Text = UiText.Pick("继续等待 60 秒", "Wait 60s");
                    if (_btnReloadWatchdog != null)
                        _btnReloadWatchdog.Text = UiText.Pick("一键重载并恢复自动保存", "Reload & Recover");
                    if (_watchdogBanner != null && !_watchdogBanner.Visible)
                    {
                        _watchdogText.Text = UiText.Pick(
                            "检测到工作台界面超过 30 秒无响应（可能由超大脚本计算或死循环引起），您可一键恢复或继续等待。",
                            "Studio UI has been unresponsive for over 30s (possibly due to a heavy script or loop). You can reload & recover autosave or keep waiting.");
                    }
                });
            }
            catch { }
        }

        private void BuildWatchdogBanner()
        {
            _watchdogBanner.Dock = DockStyle.Top;
            _watchdogBanner.Height = 38;
            _watchdogBanner.BackColor = Color.FromArgb(255, 244, 206);
            _watchdogBanner.Padding = new Padding(12, 5, 12, 5);
            _watchdogBanner.Visible = false;

            Button btnWait = new Button();
            _btnWaitWatchdog = btnWait;
            btnWait.Text = UiText.Pick("继续等待 60 秒", "Wait 60s");
            btnWait.Dock = DockStyle.Right;
            btnWait.Width = 118;
            btnWait.FlatStyle = FlatStyle.System;
            btnWait.Click += delegate
            {
                _watchdogSnoozeUntilUtc = DateTime.UtcNow.AddSeconds(60);
                _watchdogBanner.Visible = false;
                if (_webView != null) _webView.UpdateBounds();
            };

            Label spacer = new Label { Dock = DockStyle.Right, Width = 8 };

            Button btnReload = new Button();
            _btnReloadWatchdog = btnReload;
            btnReload.Text = UiText.Pick("一键重载并恢复自动保存", "Reload & Recover");
            btnReload.Dock = DockStyle.Right;
            btnReload.Width = 178;
            btnReload.FlatStyle = FlatStyle.System;
            btnReload.Click += delegate { RecoverUnresponsiveFrontend(); };

            _watchdogText.Dock = DockStyle.Fill;
            _watchdogText.TextAlign = ContentAlignment.MiddleLeft;
            _watchdogText.ForeColor = Color.FromArgb(124, 66, 0);
            _watchdogText.Font = new Font("Microsoft YaHei UI", 9f, FontStyle.Bold);
            _watchdogText.Text = UiText.Pick(
                "检测到工作台界面超过 30 秒无响应（可能由超大脚本计算或死循环引起），您可一键恢复或继续等待。",
                "Studio UI has been unresponsive for over 30s (possibly due to a heavy script or loop). You can reload & recover autosave or keep waiting.");

            _watchdogBanner.Controls.Add(_watchdogText);
            _watchdogBanner.Controls.Add(spacer);
            _watchdogBanner.Controls.Add(btnReload);
            _watchdogBanner.Controls.Add(btnWait);
        }

        private void RecoverUnresponsiveFrontend()
        {
            _watchdogSnoozeUntilUtc = DateTime.UtcNow.AddSeconds(35);
            _watchdogBanner.Visible = false;
            if (_server != null) _server.TouchHeartbeat();
            if (_webView != null)
            {
                _webView.Reload();
                _webView.UpdateBounds();
            }
        }

        private void OnWatchdogTick(object sender, EventArgs e)
        {
            if (IsDisposed || !_webViewReady || _fallbackLaunched || _server == null) return;
            if (_nativeDialogDepth > 0 || WindowState == FormWindowState.Minimized)
            {
                _server.TouchHeartbeat();
                return;
            }

            double silentSec = _server.GetSecondsSinceLastHeartbeat();
            if (silentSec < 30.0)
            {
                if (_watchdogBanner.Visible)
                {
                    _watchdogBanner.Visible = false;
                    if (_webView != null) _webView.UpdateBounds();
                }
                return;
            }

            if (DateTime.UtcNow < _watchdogSnoozeUntilUtc) return;

            if (!_watchdogBanner.Visible)
            {
                _watchdogText.Text = string.Format(
                    UiText.Pick(
                        "检测到工作台界面已 {0:0} 秒未发送心跳响应，可一键重新加载并从自动备份恢复进度。",
                        "Studio UI has not sent a heartbeat for {0:0}s. Click Reload & Recover to restore from autosave."),
                    silentSec);
                _watchdogBanner.Visible = true;
                _watchdogBanner.BringToFront();
                if (_webView != null) _webView.UpdateBounds();
            }
        }

        public void BindServer(StudioServer server)
        {
            _server = server;
        }

        public void UpdateWindowTitle(string fileName, bool dirty)
        {
            _currentTitleFile = fileName ?? "";
            _currentTitleDirty = dirty;
            if (IsDisposed || !IsHandleCreated) return;
            try
            {
                BeginInvoke((Action)delegate
                {
                    if (IsDisposed) return;
                    string suffix = string.IsNullOrEmpty(fileName) ? "" : " — " + fileName;
                    string star = dirty ? " *" : "";
                    string safeTag = AppInfo.SafeModeActive ? UiText.Pick(" [安全模式]", " [Safe Mode]") : "";
                    Text = AppInfo.DisplayName + safeTag + suffix + star;
                });
            }
            catch { }
        }

        public string ShowNativePathPickerDialog(string title, string filter)
        {
            string picked = "";
            Interlocked.Increment(ref _nativeDialogDepth);
            try
            {
                RunOnUiThread(delegate
                {
                    using (OpenFileDialog dlg = new OpenFileDialog())
                    {
                        dlg.Title = string.IsNullOrEmpty(title) ? UiText.Pick("选择文件", "Select File") : title;
                        dlg.Filter = string.IsNullOrEmpty(filter) ? UiText.Pick("所有文件 (*.*)|*.*", "All Files (*.*)|*.*") : filter;
                        if (Directory.Exists(PortablePaths.ModelsDir))
                            dlg.InitialDirectory = PortablePaths.ModelsDir;
                        else if (!string.IsNullOrEmpty(_settings.LastDirectory) && Directory.Exists(_settings.LastDirectory))
                            dlg.InitialDirectory = _settings.LastDirectory;
                        if (dlg.ShowDialog(this) == DialogResult.OK)
                        {
                            picked = dlg.FileName;
                        }
                    }
                });
            }
            finally
            {
                Interlocked.Decrement(ref _nativeDialogDepth);
                if (_server != null) _server.TouchHeartbeat();
            }
            return picked;
        }

        private static bool IsPositionOnAnyScreen(int x, int y, int w, int h)
        {
            try
            {
                Rectangle candidate = new Rectangle(x + 40, y + 40, Math.Max(120, w - 80), Math.Max(80, h - 80));
                foreach (Screen scr in Screen.AllScreens)
                {
                    if (scr.WorkingArea.IntersectsWith(candidate))
                        return true;
                }
            }
            catch { }
            return false;
        }

        public void AcceptExternalFileHandoff(string fullPath)
        {
            if (string.IsNullOrEmpty(fullPath) || IsDisposed) return;
            try
            {
                BeginInvoke((Action)delegate
                {
                    if (IsDisposed) return;
                    if (WindowState == FormWindowState.Minimized)
                        WindowState = FormWindowState.Normal;
                    BringToFront();
                    Activate();
                    if (_webView != null && _webViewReady)
                    {
                        _webView.NotifyExternalOpenFile(fullPath);
                    }
                    else
                    {
                        _pendingExternalFile = fullPath;
                        if (_server != null) _server.UpdateInitialFile(fullPath);
                    }
                });
            }
            catch { }
        }

        public DialogResultPayload ShowNativeOpenDialog(string filter)
        {
            DialogResultPayload result = new DialogResultPayload();
            string pickedFile = "";
            Interlocked.Increment(ref _nativeDialogDepth);
            try
            {
                RunOnUiThread(delegate
                {
                    using (OpenFileDialog dlg = new OpenFileDialog())
                    {
                        dlg.Title = UiText.Pick("打开 AISCAD / OpenSCAD 项目文件", "Open AISCAD / OpenSCAD Project");
                        dlg.Filter = string.IsNullOrEmpty(filter)
                            ? UiText.Pick(
                                "AISCAD 项目与 OpenSCAD 脚本 (*.scadz;*.scad;*.csg)|*.scadz;*.scad;*.csg|所有文件 (*.*)|*.*",
                                "AISCAD Projects & OpenSCAD Scripts (*.scadz;*.scad;*.csg)|*.scadz;*.scad;*.csg|All Files (*.*)|*.*")
                            : filter;
                        if (!string.IsNullOrEmpty(_settings.LastDirectory) && Directory.Exists(_settings.LastDirectory))
                            dlg.InitialDirectory = _settings.LastDirectory;
                        if (dlg.ShowDialog(this) != DialogResult.OK)
                        {
                            result.Cancelled = true;
                            return;
                        }
                        pickedFile = dlg.FileName;
                    }
                });
            }
            finally
            {
                Interlocked.Decrement(ref _nativeDialogDepth);
                if (_server != null) _server.TouchHeartbeat();
            }

            if (result.Cancelled || string.IsNullOrEmpty(pickedFile))
                return result;

            // Perform file I/O and settings persistence off the UI thread so OneDrive/SMB latency never freezes WinForms
            try
            {
                if (pickedFile.Length >= 255)
                {
                    result.Error = "文件路径长度接近或超过 Windows 260 字符传统上限，建议移至较短目录路径后再打开。";
                    result.Ok = false;
                    return result;
                }
                result.Path = pickedFile;
                result.FileName = Path.GetFileName(pickedFile);
                result.Bytes = File.ReadAllBytes(pickedFile);
                result.Ok = true;
                lock (_settings)
                {
                    _settings.Remember(pickedFile);
                    _settings.Save();
                }
                UpdateWindowTitle(result.FileName, false);
            }
            catch (Exception ex)
            {
                result.Ok = false;
                result.Error = ex.Message;
            }
            return result;
        }

        public DialogResultPayload ShowNativeSaveDialog(string suggestedName, string filter, string currentPath, byte[] bytes)
        {
            DialogResultPayload result = new DialogResultPayload();
            string pickedFile = "";
            Interlocked.Increment(ref _nativeDialogDepth);
            try
            {
                RunOnUiThread(delegate
                {
                    using (SaveFileDialog dlg = new SaveFileDialog())
                    {
                        dlg.Title = UiText.Pick("保存文件", "Save File");
                        dlg.Filter = string.IsNullOrEmpty(filter)
                            ? UiText.Pick(
                                "AISCAD 单文件项目 (*.scadz)|*.scadz|所有文件 (*.*)|*.*",
                                "AISCAD Single-File Project (*.scadz)|*.scadz|All Files (*.*)|*.*")
                            : filter;
                        dlg.FileName = string.IsNullOrEmpty(suggestedName)
                            ? UiText.Pick("未命名.scadz", "untitled.scadz")
                            : suggestedName;
                        string currentDir = !string.IsNullOrEmpty(currentPath) ? Path.GetDirectoryName(currentPath) : null;
                        if (!string.IsNullOrEmpty(currentDir) && Directory.Exists(currentDir))
                            dlg.InitialDirectory = currentDir;
                        else if (!string.IsNullOrEmpty(_settings.LastDirectory) && Directory.Exists(_settings.LastDirectory))
                            dlg.InitialDirectory = _settings.LastDirectory;
                        if (dlg.ShowDialog(this) != DialogResult.OK)
                        {
                            result.Cancelled = true;
                            return;
                        }
                        pickedFile = dlg.FileName;
                    }
                });
            }
            finally
            {
                Interlocked.Decrement(ref _nativeDialogDepth);
                if (_server != null) _server.TouchHeartbeat();
            }

            if (result.Cancelled || string.IsNullOrEmpty(pickedFile))
                return result;

            // Write atomically with backup rotation off the UI thread so OneDrive/Defender retries never freeze the window
            try
            {
                if (pickedFile.Length >= 255)
                {
                    throw new PathTooLongException("目标保存路径超过 255 字符，为防止 Windows 长路径读写异常，请选择层级更浅的文件夹。");
                }
                StudioServer.WriteBytesAtomicWithBackup(pickedFile, bytes);
                result.Path = pickedFile;
                result.FileName = Path.GetFileName(pickedFile);
                result.Ok = true;
                lock (_settings)
                {
                    _settings.Remember(pickedFile);
                    _settings.Save();
                }
                if (pickedFile.EndsWith(".scadz", StringComparison.OrdinalIgnoreCase))
                    UpdateWindowTitle(result.FileName, false);
            }
            catch (Exception ex)
            {
                result.Ok = false;
                result.Error = ex.Message;
            }
            return result;
        }

        private void RunOnUiThread(Action action)
        {
            if (IsDisposed) return;
            if (InvokeRequired)
            {
                ManualResetEventSlim done = new ManualResetEventSlim(false);
                try
                {
                    BeginInvoke((Action)delegate
                    {
                        try { action(); }
                        finally { done.Set(); }
                    });
                }
                catch { return; }
                while (!done.Wait(500))
                {
                    if (IsDisposed || !IsHandleCreated) return;
                }
            }
            else
            {
                action();
            }
        }

        private void InitializeWebView()
        {
            string userDataFolder = PortablePaths.WebView2UserDataDir;
            _webView = new WebView2NativeHost(
                _hostPanel,
                _server,
                delegate
                {
                    if (!IsDisposed)
                    {
                        BeginInvoke((Action)delegate
                        {
                            Program.MarkStartupHealthy();
                            _webViewReady = true;
                            if (_server != null) _server.TouchHeartbeat();
                            _watchdogTimer.Start();
                            _loading.Visible = false;
                            _hostPanel.BringToFront();
                            if (_watchdogBanner.Visible) _watchdogBanner.BringToFront();
                            _webView.UpdateBounds();
                            if (!string.IsNullOrEmpty(_pendingExternalFile))
                            {
                                string pending = _pendingExternalFile;
                                _pendingExternalFile = "";
                                if (!string.Equals(pending, _initialFile, StringComparison.OrdinalIgnoreCase))
                                {
                                    _webView.NotifyExternalOpenFile(pending);
                                }
                            }
                        });
                    }
                },
                delegate(string reason)
                {
                    if (!IsDisposed)
                    {
                        BeginInvoke((Action)delegate { HandleWebViewFallback(reason); });
                    }
                });

            _webView.Initialize(_url, userDataFolder);
        }

        internal WebView2NativeHost NativeWebViewHost
        {
            get { return _webView; }
        }

        internal bool IsWebViewReady
        {
            get { return _webViewReady; }
        }

        private void HandleWebViewFallback(string reason)
        {
            if (_fallbackLaunched) return;
            _fallbackLaunched = true;
            _watchdogTimer.Stop();
            Program.MarkStartupHealthy();

            // Immediately dispose failed WebView2 controller/browser processes (~390 MB) & idle background resources on 8 GB hosts
            if (_webView != null)
            {
                try { _webView.Dispose(); } catch { }
                _webView = null;
            }
            if (_server != null)
            {
                try { _server.ReleaseBackgroundResourcesOnFallback(); } catch { }
            }
            lock (_settings) { _settings.Save(); }

            _loading.Text = UiText.Pick(
                "未检测到 Microsoft Edge WebView2 运行时 (" + reason + ")。\n正在切换到极速轻量 WinForms 模式…",
                "Microsoft Edge WebView2 Runtime not detected (" + reason + ").\nSwitching to lightweight WinForms mode…");
            MainForm nativeForm = new MainForm(_initialFile);
            nativeForm.FormClosed += delegate { Close(); };
            Hide();
            nativeForm.Show();
        }

        protected override void OnFormClosing(FormClosingEventArgs e)
        {
            if (e.CloseReason == CloseReason.UserClosing && _server != null && !_server.IsExitConfirmed && _server.HasUnsavedChanges)
            {
                DialogResult dr = MessageBox.Show(
                    this,
                    UiText.Pick(
                        "当前项目有未保存的修改，确定不保存直接退出吗？",
                        "You have unsaved changes in the current project. Exit without saving?"),
                    AppInfo.DisplayName,
                    MessageBoxButtons.YesNo,
                    MessageBoxIcon.Warning,
                    MessageBoxDefaultButton.Button2);
                if (dr != DialogResult.Yes)
                {
                    e.Cancel = true;
                    return;
                }
                _server.ClearAutosave(true);
            }

            UiText.LanguageChanged -= OnHostLanguageChanged;

            _watchdogTimer.Stop();
            if (!_fallbackLaunched)
            {
                lock (_settings)
                {
                    _settings.Maximized = WindowState == FormWindowState.Maximized;
                    if (WindowState == FormWindowState.Normal)
                    {
                        _settings.WindowX = Left;
                        _settings.WindowY = Top;
                        _settings.WindowW = Width;
                        _settings.WindowH = Height;
                    }
                    _settings.Save();
                }
            }
            if (_webView != null)
            {
                _webView.Dispose();
                _webView = null;
            }
            base.OnFormClosing(e);
        }
    }
}
