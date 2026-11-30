using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Win32;

internal sealed class WizardForm : Form
{
    private enum Page { Welcome, Options, Review, Installing, Complete, Existing, Newer, Error, Cancelled }

    private readonly Font bodyFont = new Font("Microsoft YaHei UI", 10f);
    private readonly Font smallFont = new Font("Microsoft YaHei UI", 9f);
    private readonly Font boldFont = new Font("Microsoft YaHei UI", 10f, FontStyle.Bold);
    private readonly Font headingFont = new Font("Microsoft YaHei UI", 23f, FontStyle.Bold);
    private readonly Font promptFont = new Font("Microsoft YaHei UI", 15f, FontStyle.Bold);
    private readonly Font codeFont = new Font("Consolas", 10f);
    private readonly Image brand;
    private readonly Image illustration;
    private Icon setupIcon;
    private Palette theme;
    private TableLayoutPanel shell;
    private Sidebar sidebar;
    private Panel content;
    private Panel footer;
    private TextBox pathField;
    private Label pathHint;
    private Label pathError;
    private Label installStatus;
    private Label installPercent;
    private ProgressGauge progressBar;
    private WizardButton cancelButton;
    private Form cancellationPrompt;
    private ExistingInstall existing;
    private Page page;
    private string destination;
    private string installedExecutable;
    private string failure;
    private string statusText;
    private int percentage = -1;
    private int dpi = 96;
    private int contentWidth;
    private int y;
    private bool desktopShortcut = true;
    private bool openAfter = true;
    private bool failureCanRetry;
    private volatile bool cancelRequested;

    public WizardForm()
    {
        Text = "Munin 安装向导";
        StartPosition = FormStartPosition.CenterScreen;
        FormBorderStyle = FormBorderStyle.FixedDialog;
        MaximizeBox = false;
        MinimizeBox = false;
        ShowInTaskbar = true;
        BackColor = Color.White;
        DoubleBuffered = true;
        Font = bodyFont;
        AutoScaleDimensions = new SizeF(96, 96);
        AutoScaleMode = AutoScaleMode.Dpi;
        brand = LoadImage("Munin.Setup.Brand.png");
        illustration = LoadImage("Munin.Setup.Illustration.png");
        try
        {
            setupIcon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            if (setupIcon != null) Icon = setupIcon;
        }
        catch (ArgumentException) { }
    }

    private static Image LoadImage(string resource)
    {
        using (Stream data = Assembly.GetExecutingAssembly().GetManifestResourceStream(resource))
        {
            if (data == null) return null;
            using (Image image = Image.FromStream(data)) return new Bitmap(image);
        }
    }

    protected override void OnLoad(EventArgs e)
    {
        base.OnLoad(e);
        using (Graphics display = CreateGraphics()) dpi = (int)Math.Round(display.DpiX);
        Rectangle workArea = Screen.FromControl(this).WorkingArea;
        ClientSize = new Size(Math.Min(U(926), Math.Max(440, workArea.Width - U(32))),
            Math.Min(U(558), Math.Max(360, workArea.Height - U(75))));
        Location = new Point(workArea.Left + (workArea.Width - Width) / 2,
            workArea.Top + (workArea.Height - Height) / 2);
        theme = new Palette(IsDark());
        UpdateCaption();
        SystemEvents.UserPreferenceChanged += ThemeChanged;
        DetectInstallation();
    }

    private void DetectInstallation()
    {
        try
        {
            existing = SetupEngine.FindExisting();
            destination = existing == null ? SetupEngine.DefaultDirectory : existing.Directory;
            if (existing == null || SetupEngine.CanUpgrade(existing))
                ShowPage(Page.Welcome);
            else
                ShowPage(existing.Version > SetupEngine.ProductVersion ? Page.Newer : Page.Existing);
        }
        catch (Exception error)
        {
            failure = error.Message;
            failureCanRetry = false;
            ShowPage(Page.Error);
        }
    }

    private static bool IsDark()
    {
        if (SystemInformation.HighContrast)
            return SystemColors.Window.GetBrightness() < SystemColors.WindowText.GetBrightness();
        try
        {
            using (RegistryKey personal = Registry.CurrentUser.OpenSubKey(
                @"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize"))
            {
                return personal != null && Object.Equals(personal.GetValue("AppsUseLightTheme", 1), 0);
            }
        }
        catch (UnauthorizedAccessException) { return false; }
        catch (System.Security.SecurityException) { return false; }
    }

    [DllImport("dwmapi.dll")]
    private static extern int DwmSetWindowAttribute(IntPtr hwnd, int attribute, ref int value, int size);

    private void UpdateCaption()
    {
        if (!IsHandleCreated) return;
        int value = theme.Dark ? 1 : 0;
        try
        {
            if (DwmSetWindowAttribute(Handle, 20, ref value, sizeof(int)) != 0)
                DwmSetWindowAttribute(Handle, 19, ref value, sizeof(int));
        }
        catch (DllNotFoundException) { }
        catch (EntryPointNotFoundException) { }
    }

    private void ThemeChanged(object sender, UserPreferenceChangedEventArgs e)
    {
        if (!IsHandleCreated || IsDisposed || Disposing) return;
        try
        {
            BeginInvoke(new Action(delegate
            {
                if (IsDisposed || Disposing || theme.Dark == IsDark()) return;
                bool editing = pathField != null && pathField.Focused;
                int caret = editing ? pathField.SelectionStart : 0;
                string error = page == Page.Options && pathError != null ? pathError.Text : null;
                theme = new Palette(IsDark());
                UpdateCaption();
                ShowPage(page);
                if (page == Page.Options && !String.IsNullOrEmpty(error)) SetPathError(error);
                if (editing && pathField != null)
                {
                    pathField.Focus();
                    pathField.SelectionStart = Math.Min(caret, pathField.TextLength);
                }
            }));
        }
        catch (InvalidOperationException) { }
    }

    private int U(int value)
    {
        return (int)Math.Round(value * dpi / 96.0);
    }

    private static string VersionLabel(Version version)
    {
        return version.Major + "." + version.Minor + "." + Math.Max(0, version.Build);
    }

    private static string LibraryPath(string path)
    {
        try { return String.IsNullOrWhiteSpace(path) ? "" : Path.Combine(path.Trim(), "data"); }
        catch (ArgumentException) { return ""; }
    }

    private void ShowPage(Page next)
    {
        Page previous = page;
        page = next;
        if (previous == Page.Installing && next != Page.Installing && cancellationPrompt != null)
            cancellationPrompt.DialogResult = DialogResult.Cancel;
        SuspendLayout();
        AcceptButton = null;
        pathField = null;
        pathHint = null;
        pathError = null;
        installStatus = null;
        installPercent = null;
        progressBar = null;
        cancelButton = null;
        TableLayoutPanel previousShell = shell;

        int sideWidth = Math.Min(U(244), ClientSize.Width / 3);
        int gutter = Math.Min(U(48), (ClientSize.Width - sideWidth) / 13);
        shell = new TableLayoutPanel { Dock = DockStyle.Fill, BorderStyle = BorderStyle.None,
            ColumnCount = 2, RowCount = 2, Margin = new Padding(0), Padding = new Padding(0) };
        shell.ColumnStyles.Add(new ColumnStyle(SizeType.Absolute, sideWidth));
        shell.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100));
        shell.RowStyles.Add(new RowStyle(SizeType.Percent, 100));
        shell.RowStyles.Add(new RowStyle(SizeType.Absolute, U(65)));
        sidebar = new Sidebar(theme, brand, illustration, StepIndex(page), dpi, VersionLabel(SetupEngine.ProductVersion))
        {
            Dock = DockStyle.Fill, Margin = new Padding(0), AccessibleName = "安装步骤"
        };
        content = new Panel { Dock = DockStyle.Fill, Margin = new Padding(0), AutoScroll = true,
            BackColor = theme.Surface, ForeColor = theme.Ink };
        footer = new BufferedPanel { Dock = DockStyle.Fill, Margin = new Padding(0), BackColor = theme.Subtle };
        shell.Controls.Add(sidebar, 0, 0);
        shell.Controls.Add(content, 1, 0);
        shell.Controls.Add(footer, 0, 1);
        shell.SetColumnSpan(footer, 2);
        BackColor = theme.Surface;
        ForeColor = theme.Ink;
        content.Padding = new Padding(gutter, U(27), gutter, U(16));
        contentWidth = Math.Max(U(210), ClientSize.Width - sideWidth - 2 * gutter - U(16));
        y = U(29);
        switch (page)
        {
            case Page.Welcome: Welcome(); break;
            case Page.Options: Options(); break;
            case Page.Review: Review(); break;
            case Page.Installing: Installing(); break;
            case Page.Complete: Complete(); break;
            case Page.Existing: AlreadyInstalled(false); break;
            case Page.Newer: AlreadyInstalled(true); break;
            case Page.Error: Failed(); break;
            case Page.Cancelled: Cancelled(); break;
        }
        content.AutoScrollMinSize = new Size(0, y + U(17));
        DrawFooter();
        // Attach the incoming page only after its button layout and captions are known.
        Controls.Add(shell);
        if (previousShell != null) previousShell.Dispose();
        ResumeLayout(true);
        footer.Invalidate(true);
    }

    private static int StepIndex(Page value)
    {
        switch (value)
        {
            case Page.Welcome:
            case Page.Newer:
            case Page.Existing: return 0;
            case Page.Options: return 1;
            case Page.Review: return 2;
            case Page.Installing:
            case Page.Error: return 3;
            case Page.Complete: return 4;
            default: return -1;
        }
    }

    private Label LabelOf(string text, Font font, Color foreground, int width)
    {
        Size size = TextRenderer.MeasureText(text.Length == 0 ? " " : text, font,
            new Size(width, Int32.MaxValue), TextFormatFlags.WordBreak | TextFormatFlags.NoPrefix);
        return new Label { Text = text, Font = font, ForeColor = foreground,
            BackColor = Color.Transparent, Width = width, Height = Math.Max(U(17), size.Height + U(1)),
            UseMnemonic = false };
    }

    private void Add(Control control, int after)
    {
        control.Location = new Point(content.Padding.Left, y);
        content.Controls.Add(control);
        y += control.Height + U(after);
    }

    private void Title(string title, string summary)
    {
        Add(LabelOf(title, headingFont, theme.Ink, contentWidth), 6);
        Add(LabelOf(summary, bodyFont, theme.Muted, contentWidth), 17);
    }

    private RoundedPanel Surface(Color background, Color border)
    {
        return new RoundedPanel(background, border, U(9)) { Width = contentWidth, BackColor = theme.Surface };
    }

    private void Information(string heading, string body, bool warning, int after)
    {
        RoundedPanel panel = Surface(warning ? theme.WarnSurface : theme.Subtle, Color.Empty);
        Color color = warning ? theme.Warn : theme.Muted;
        int offset = U(35);
        if (!String.IsNullOrEmpty(heading))
        {
            Label title = LabelOf(heading, boldFont, warning ? theme.Warn : theme.Ink, contentWidth - U(45));
            title.Location = new Point(offset, U(9));
            panel.Controls.Add(title);
        }
        int top = String.IsNullOrEmpty(heading) ? U(9) : U(32);
        Label text = LabelOf(body, smallFont, color, contentWidth - U(47));
        text.Location = new Point(offset, top);
        panel.Controls.Add(text);
        Label icon = LabelOf(warning ? "!" : "ⓘ", boldFont, warning ? theme.Warn : theme.Accent, U(18));
        icon.Location = new Point(U(11), U(9));
        panel.Controls.Add(icon);
        panel.Height = top + text.Height + U(9);
        Add(panel, after);
    }

    private sealed class Fact
    {
        public readonly string Label;
        public readonly string Text;
        public readonly bool Path;
        public Fact(string label, string text, bool path = false) { Label = label; Text = text; Path = path; }
    }

    private void Facts(params Fact[] facts)
    {
        RoundedPanel panel = Surface(theme.Surface, theme.Border);
        int top = 0;
        for (int index = 0; index < facts.Length; index++)
        {
            Fact fact = facts[index];
            if (index > 0)
            {
                Panel line = new Panel { BackColor = theme.Border,
                    Bounds = new Rectangle(1, top, contentWidth - 2, 1) };
                panel.Controls.Add(line);
            }
            Label name = LabelOf(fact.Label, boldFont, theme.Ink, contentWidth - U(27));
            name.Location = new Point(U(13), top + U(8));
            panel.Controls.Add(name);
            Label value = LabelOf(fact.Text, fact.Path ? codeFont : smallFont, theme.Muted, contentWidth - U(27));
            value.Location = new Point(U(13), name.Bottom + U(1));
            panel.Controls.Add(value);
            top = value.Bottom + U(8);
        }
        panel.Height = top;
        Add(panel, 13);
    }

    private void Welcome()
    {
        bool upgrading = existing != null;
        if (upgrading)
        {
            Title("更新 Munin", "为当前 Windows 用户安装 " + VersionLabel(SetupEngine.ProductVersion) + "。");
            Facts(new Fact("已安装版本", VersionLabel(existing.Version)),
                new Fact("沿用安装位置", destination, true),
                new Fact("本地学习资料", "继续使用现有资料库。"));
        }
        else
        {
            Title("欢迎安装 Munin", "把学习资料、知识地图、词卡和复习题集中在一个桌面应用里。");
            Facts(new Fact("为当前 Windows 用户安装", "Windows 64 位 · 版本 " + VersionLabel(SetupEngine.ProductVersion)),
                new Fact("默认安装位置", destination, true),
                new Fact("新建独立资料库", "首次启动后，资料保存在安装文件夹内的 data 子文件夹。"));
        }
    }

    private void AlreadyInstalled(bool newer)
    {
        Title(newer ? "本机已有较新版本" : "本机已有 Munin " + VersionLabel(SetupEngine.ProductVersion),
            newer ? "请继续使用已安装的版本。" : "可直接打开已安装的 Munin。");
        Facts(new Fact("已安装版本", VersionLabel(existing.Version)),
            new Fact("已安装位置", existing.Directory, true),
            new Fact("本地资料库", LibraryPath(existing.Directory), true));
    }

    private void Options()
    {
        bool upgrading = existing != null;
        Title("选择安装选项", upgrading ? "更新将沿用原来的安装位置。可选择是否创建桌面快捷方式。" :
            "可浏览本机文件夹或输入完整路径，并选择是否创建桌面快捷方式。");
        Add(LabelOf("安装位置", boldFont, theme.Ink, contentWidth), 5);

        Panel row = new Panel { Width = contentWidth, Height = U(39), BackColor = theme.Surface };
        int editWidth = contentWidth - (upgrading ? 0 : U(116));
        RoundedPanel edit = new RoundedPanel(theme.Subtle, theme.Border, U(7)) {
            BackColor = theme.Surface, Bounds = new Rectangle(0, 0, editWidth, row.Height)
        };
        pathField = new TextBox { Text = destination, ReadOnly = upgrading, Font = codeFont,
            AccessibleName = "安装位置", BorderStyle = BorderStyle.None, BackColor = theme.Subtle,
            ForeColor = theme.Ink, Location = new Point(U(10), U(10)), Width = editWidth - U(20),
            ShortcutsEnabled = true, TabIndex = 0 };
        pathField.TextChanged += delegate
        {
            destination = pathField.Text;
            if (pathHint != null) pathHint.Text = DataHint(destination);
            if (pathError != null) SetPathError(null);
        };
        edit.Controls.Add(pathField);
        row.Controls.Add(edit);
        if (!upgrading)
        {
            WizardButton browse = MakeButton("浏览…", delegate { Browse(); }, false, false);
            browse.Bounds = new Rectangle(editWidth + U(7), 0, U(109), row.Height);
            row.Controls.Add(browse);
        }
        Add(row, 5);

        pathHint = LabelOf(DataHint(destination), smallFont, theme.Muted, contentWidth);
        pathHint.Height = U(30);
        pathHint.AutoEllipsis = true;
        Add(pathHint, 2);
        pathError = LabelOf("", smallFont, theme.Error, contentWidth);
        pathError.Height = U(38);
        pathError.AccessibleName = "安装位置错误";
        // The error slot remains in layout so a failed validation leaves the form controls in place.
        Panel rest = new Panel { Width = contentWidth, Height = U(57), BackColor = theme.Surface };
        rest.Controls.Add(pathError);
        if (!upgrading)
        {
            WizardButton restore = MakeButton("恢复默认位置", delegate
            {
                pathField.Text = SetupEngine.DefaultDirectory;
                pathField.Focus();
                pathField.SelectionStart = pathField.TextLength;
            }, false, true);
            restore.Bounds = new Rectangle(0, 0, U(145), U(28));
            rest.Controls.Add(restore);
        }
        pathError.Width = contentWidth;
        pathError.Height = U(29);
        Add(rest, 9);

        RoundedPanel shortcuts = Surface(theme.Surface, theme.Border);
        Label key = LabelOf("快捷方式", boldFont, theme.Ink, contentWidth - U(24));
        key.Location = new Point(U(12), U(8));
        Label startMenu = LabelOf("✓  添加到开始菜单", bodyFont, theme.Muted, contentWidth - U(24));
        startMenu.Location = new Point(U(12), U(32));
        CheckBox checkbox = MakeCheck("创建桌面快捷方式", desktopShortcut);
        checkbox.Location = new Point(U(11), U(56));
        checkbox.CheckedChanged += delegate { desktopShortcut = checkbox.Checked; };
        shortcuts.Controls.Add(key);
        shortcuts.Controls.Add(startMenu);
        shortcuts.Controls.Add(checkbox);
        shortcuts.Height = U(88);
        Add(shortcuts, 12);
    }

    private static string DataHint(string value)
    {
        string library = LibraryPath(value);
        return library.Length == 0 ? "资料库路径随安装位置更新" : "资料库位置  " + library;
    }

    private void SetPathError(string message)
    {
        if (pathError == null) return;
        pathError.Text = message ?? "";
        pathError.Visible = !String.IsNullOrEmpty(message);
        foreach (Control control in pathError.Parent.Controls)
        {
            WizardButton restore = control as WizardButton;
            if (restore != null) restore.Top = pathError.Visible ? U(29) : 0;
        }
        if (pathField != null)
        {
            pathField.AccessibleDescription = message ?? "";
            RoundedPanel panel = pathField.Parent as RoundedPanel;
            if (panel != null) panel.SetBorder(pathError.Visible ? theme.Error : theme.Border);
        }
    }

    private void Browse()
    {
        try
        {
            string selection = FolderSelection.Show(Handle, pathField.Text);
            if (selection == null) return;
            pathField.Text = selection;
            pathField.Focus();
            pathField.SelectionStart = pathField.TextLength;
        }
        catch (Exception error) { SetPathError(error.Message); }
    }

    private void ConfirmOptions()
    {
        try
        {
            destination = SetupEngine.ValidateDestination(pathField.Text, existing);
            ShowPage(Page.Review);
        }
        catch (Exception error)
        {
            SetPathError(error.Message);
            pathField.Focus();
            pathField.SelectAll();
        }
    }

    private void Review()
    {
        Title(existing == null ? "准备安装" : "准备更新",
            existing == null ? "请确认以下选项。选择「安装」后开始复制程序文件。" :
                "请确认以下选项。选择「更新」后开始更新程序文件。");
        Facts(new Fact("程序安装位置", destination, true),
            new Fact(existing == null ? "首次启动后的资料库位置" : "现有资料库位置", LibraryPath(destination), true),
            new Fact("快捷方式", desktopShortcut ? "开始菜单、桌面" : "开始菜单"));
    }

    private CheckBox MakeCheck(string caption, bool value)
    {
        return new CheckBox { Text = caption, Checked = value, Font = bodyFont, ForeColor = theme.Ink,
            BackColor = theme.Surface, AutoSize = true, FlatStyle = FlatStyle.Flat,
            UseVisualStyleBackColor = false };
    }

    private void Installing()
    {
        Title(existing == null ? "正在安装 Munin" : "正在更新 Munin", "正在为当前 Windows 用户配置程序。");
        Panel labels = new Panel { Width = contentWidth, Height = U(27), BackColor = theme.Surface };
        installStatus = LabelOf("", boldFont, theme.Ink, contentWidth - U(66));
        installStatus.AccessibleName = "当前安装任务";
        installStatus.AutoEllipsis = true;
        installPercent = LabelOf("", boldFont, theme.Accent, U(58));
        installPercent.Location = new Point(contentWidth - installPercent.Width, 0);
        installPercent.TextAlign = ContentAlignment.TopRight;
        labels.Controls.Add(installStatus);
        labels.Controls.Add(installPercent);
        Add(labels, 6);
        progressBar = new ProgressGauge(theme) { Width = contentWidth, Height = U(12),
            AccessibleName = "实际安装进度" };
        Add(progressBar, 17);
        Information("安装位置", destination, false, 10);
        RefreshProgress();
    }

    private void RefreshProgress()
    {
        if (progressBar == null) return;
        bool known = percentage >= 0;
        progressBar.UpdateValue(percentage);
        installPercent.Text = known ? Math.Min(100, percentage) + "%" : "";
        installStatus.Text = cancelRequested
            ? "正在等待安装服务取消…"
            : String.IsNullOrEmpty(statusText) ? "准备安装… " : statusText;
    }

    private async void BeginInstallation()
    {
        if (page != Page.Review) return;
        cancelRequested = false;
        statusText = "";
        percentage = -1;
        ShowPage(Page.Installing);
        try
        {
            SetupResult result = await Task.Run(delegate
            {
                return SetupEngine.Install(destination, desktopShortcut, existing, ReportProgress,
                    delegate { return cancelRequested; });
            });
            if (IsDisposed || Disposing) return;
            installedExecutable = result.Executable;
            ShowPage(result.Cancelled ? Page.Cancelled : Page.Complete);
        }
        catch (OperationCanceledException)
        {
            if (!IsDisposed && !Disposing) ShowPage(Page.Cancelled);
        }
        catch (Exception error)
        {
            if (IsDisposed || Disposing) return;
            failure = error.Message;
            failureCanRetry = true;
            ShowPage(Page.Error);
        }
    }

    private void ReportProgress(int progress, string status)
    {
        if (!IsHandleCreated || IsDisposed || Disposing) return;
        try
        {
            BeginInvoke(new Action(delegate
            {
                if (page != Page.Installing || IsDisposed || Disposing) return;
                if (progress >= 0) percentage = Math.Max(percentage, Math.Min(100, progress));
                statusText = status;
                RefreshProgress();
            }));
        }
        catch (InvalidOperationException) { }
    }

    private void Complete()
    {
        Add(LabelOf("✓", headingFont, theme.Success, contentWidth), 5);
        Title(existing == null ? "Munin 安装完成" : "Munin 更新完成",
            "可从开始菜单打开 Munin " + VersionLabel(SetupEngine.ProductVersion) + "。");
        Facts(new Fact("安装位置", destination, true));
        CheckBox check = MakeCheck("完成后打开 Munin", openAfter);
        check.CheckedChanged += delegate { openAfter = check.Checked; };
        Add(check, 15);
    }

    private void Failed()
    {
        Title("安装未完成", "请根据下方信息检查后再试。");
        Information("安装信息", failure, true, 10);
    }

    private void Cancelled()
    {
        Title("已取消安装", "本次安装流程已结束。");
    }

    private void OpenMunin(string executable)
    {
        try
        {
            SetupEngine.Open(executable);
            Close();
        }
        catch (Exception error)
        {
            MessageBox.Show(this, error.Message, "无法打开 Munin", MessageBoxButtons.OK, MessageBoxIcon.Information);
        }
    }

    private WizardButton MakeButton(string text, Action action, bool primary, bool quiet)
    {
        WizardButton button = new WizardButton(theme, U(8), primary, quiet)
        {
            Text = text, Font = boldFont, AccessibleName = text, Height = U(39)
        };
        button.Click += delegate { action(); };
        return button;
    }

    private void DrawFooter()
    {
        footer.Controls.Add(new Panel { BackColor = theme.Border, Dock = DockStyle.Top, Height = 1 });
        int right = ClientSize.Width - U(16);
        WizardButton next = null;
        switch (page)
        {
            case Page.Welcome:
                next = PlaceRight("下一步", delegate { ShowPage(Page.Options); }, ref right, true);
                break;
            case Page.Options:
                next = PlaceRight("下一步", ConfirmOptions, ref right, true);
                PlaceBack(delegate { ShowPage(Page.Welcome); });
                break;
            case Page.Review:
                next = PlaceRight(existing == null ? "安装" : "更新", BeginInstallation, ref right, true);
                PlaceBack(delegate { ShowPage(Page.Options); });
                break;
            case Page.Installing:
                cancelButton = PlaceRight(cancelRequested ? "正在取消…" : "取消", RequestCancellation, ref right, false);
                cancelButton.Enabled = !cancelRequested;
                break;
            case Page.Complete:
                next = PlaceRight("完成", delegate { if (openAfter) OpenMunin(installedExecutable); else Close(); },
                    ref right, true);
                break;
            case Page.Existing:
                next = PlaceRight("打开现有 Munin", delegate { OpenMunin(existing.Executable); }, ref right, true);
                break;
            case Page.Newer:
            case Page.Cancelled:
                next = PlaceRight("关闭", Close, ref right, true);
                break;
            case Page.Error:
                if (failureCanRetry)
                    next = PlaceRight("返回安装选项", delegate { ShowPage(Page.Options); }, ref right, true);
                PlaceRight("关闭", Close, ref right, next == null);
                break;
        }
        if (page == Page.Welcome || page == Page.Options || page == Page.Review || page == Page.Existing)
            PlaceRight("取消", Close, ref right, false);
        AcceptButton = next;
    }

    private WizardButton PlaceRight(string caption, Action action, ref int right, bool primary)
    {
        WizardButton button = MakeButton(caption, action, primary, !primary);
        int width = Math.Max(U(90), TextRenderer.MeasureText(caption, boldFont).Width + U(24));
        button.Bounds = new Rectangle(right - width, U(13), width, U(39));
        footer.Controls.Add(button);
        right -= width + U(8);
        return button;
    }

    private void PlaceBack(Action action)
    {
        WizardButton back = MakeButton("←  上一步", action, false, true);
        back.Bounds = new Rectangle(U(15), U(13), U(102), U(39));
        footer.Controls.Add(back);
    }

    private void RequestCancellation()
    {
        if (page != Page.Installing || cancelRequested) return;
        bool confirmed = Confirm("取消本次安装？", "取消后，安装向导会等待 Windows Installer 完成回滚。",
            "继续安装", "取消安装");
        if (!confirmed || page != Page.Installing) return;
        cancelRequested = true;
        if (cancelButton != null)
        {
            cancelButton.Text = "正在取消…";
            cancelButton.Enabled = false;
        }
        RefreshProgress();
    }

    protected override void OnFormClosing(FormClosingEventArgs e)
    {
        if (page == Page.Installing)
        {
            e.Cancel = true;
            RequestCancellation();
        }
        else if ((page == Page.Welcome || page == Page.Options || page == Page.Review) &&
            e.CloseReason == CloseReason.UserClosing)
        {
            e.Cancel = !Confirm("退出安装向导？", "你可以随时重新运行安装程序。", "继续设置", "退出向导");
        }
        base.OnFormClosing(e);
    }

    protected override bool ProcessCmdKey(ref Message msg, Keys keyData)
    {
        if (keyData == Keys.Escape)
        {
            if (page == Page.Installing) RequestCancellation();
            else Close();
            return true;
        }
        return base.ProcessCmdKey(ref msg, keyData);
    }

    private bool Confirm(string title, string message, string keep, string accept)
    {
        using (Form dialog = CreatePrompt(title, message, keep, accept))
        {
            bool duringInstallation = page == Page.Installing;
            if (duringInstallation) cancellationPrompt = dialog;
            try { return dialog.ShowDialog(this) == DialogResult.OK; }
            finally { if (duringInstallation) cancellationPrompt = null; }
        }
    }

    private Form CreatePrompt(string title, string message, string keep, string accept)
    {
        int width = Math.Min(U(446), ClientSize.Width);
        int textLeft = U(74);
        PromptForm dialog = new PromptForm(theme) { Text = title, AccessibleName = title,
            StartPosition = FormStartPosition.CenterParent, Font = bodyFont, ShowInTaskbar = false,
            MinimizeBox = false, MaximizeBox = false, AutoScaleMode = AutoScaleMode.None };
        RoundedPanel badge = new RoundedPanel(theme.Selected, Color.Empty, U(10))
        {
            BackColor = theme.Surface, Bounds = new Rectangle(U(22), U(23), U(38), U(38))
        };
        Label symbol = new Label { Text = "!", Font = promptFont, ForeColor = theme.Accent,
            BackColor = theme.Selected, Bounds = new Rectangle(U(5), U(5), U(28), U(28)),
            TextAlign = ContentAlignment.MiddleCenter };
        badge.Controls.Add(symbol);
        dialog.Controls.Add(badge);

        Label heading = LabelOf(title, promptFont, theme.Ink, width - textLeft - U(53));
        heading.Location = new Point(textLeft, U(22));
        Label description = LabelOf(message, bodyFont, theme.Muted, width - textLeft - U(24));
        description.Location = new Point(textLeft, heading.Bottom + U(7));
        dialog.Controls.Add(heading);
        dialog.Controls.Add(description);
        WizardButton close = MakeButton("×", delegate { dialog.DialogResult = DialogResult.Cancel; }, false, true);
        close.Bounds = new Rectangle(width - U(42), U(12), U(30), U(30));
        close.AccessibleName = "关闭提示";
        close.TabIndex = 1;
        dialog.Controls.Add(close);

        int actionsTop = Math.Max(badge.Bottom, description.Bottom) + U(22);
        BufferedPanel actions = new BufferedPanel { BackColor = theme.Subtle, TabIndex = 0,
            Bounds = new Rectangle(1, actionsTop, width - 2, U(62) - 1) };
        actions.Controls.Add(new Panel { BackColor = theme.Border, Dock = DockStyle.Top, Height = 1 });
        WizardButton resume = MakeButton(keep, delegate { dialog.DialogResult = DialogResult.Cancel; }, false, false);
        WizardButton confirm = MakeButton(accept, delegate { dialog.DialogResult = DialogResult.OK; }, true, false);
        int right = actions.Width - U(21);
        int buttonWidth = U(102);
        int buttonTop = (actions.Height - resume.Height) / 2;
        confirm.Bounds = new Rectangle(right - buttonWidth, buttonTop, buttonWidth, confirm.Height);
        resume.Bounds = new Rectangle(confirm.Left - U(9) - buttonWidth, buttonTop, buttonWidth, resume.Height);
        resume.TabIndex = 0;
        confirm.TabIndex = 1;
        actions.Controls.Add(resume);
        actions.Controls.Add(confirm);
        dialog.Controls.Add(actions);
        dialog.ClientSize = new Size(width, actions.Bottom + 1);
        dialog.AcceptButton = resume;
        dialog.CancelButton = resume;
        dialog.ActiveControl = resume;
        return dialog;
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing)
        {
            SystemEvents.UserPreferenceChanged -= ThemeChanged;
            if (shell != null) shell.Dispose();
            if (setupIcon != null) setupIcon.Dispose();
            if (brand != null) brand.Dispose();
            if (illustration != null) illustration.Dispose();
            bodyFont.Dispose();
            smallFont.Dispose();
            boldFont.Dispose();
            headingFont.Dispose();
            promptFont.Dispose();
            codeFont.Dispose();
        }
        base.Dispose(disposing);
    }

    private sealed class Palette
    {
        public readonly bool Dark;
        public readonly Color Surface, Subtle, Ink, Muted, Border, Accent, Primary, Hover,
            Rail, RailEnd, Selected, Warn, WarnSurface, Error, Success;

        public Palette(bool dark)
        {
            Dark = dark;
            Surface = Tone("#FFFFFF", "#232C3D");
            Subtle = Tone("#F5F6FC", "#1C2434");
            Ink = Tone("#111B34", "#F0F3FC");
            Muted = Tone("#53637E", "#B5C0D8");
            Border = Tone("#DDE3F1", "#434F67");
            Accent = Tone("#573BD6", "#CCBAFF");
            Primary = Tone("#654AFF", "#6548E8");
            Hover = Tone("#553AE6", "#5C42D2");
            Rail = Tone("#F3EFFF", "#2A2542");
            RailEnd = Tone("#EAE5FF", "#2B2544");
            Selected = Tone("#E7E0FF", "#40345E");
            Warn = Tone("#93581A", "#FFDB9D");
            WarnSurface = Tone("#FFF4E4", "#493921");
            Error = Tone("#A93643", "#FFACB4");
            Success = Tone("#197055", "#A2E6C5");
        }

        private Color Tone(string light, string dark)
        {
            return ColorTranslator.FromHtml(Dark ? dark : light);
        }
    }

    private static void FillRounded(Graphics g, Rectangle bounds, int radius, Color fill, Color border)
    {
        if (bounds.Width < 2 || bounds.Height < 2) return;
        int diameter = Math.Min(radius * 2, Math.Min(bounds.Width, bounds.Height));
        using (GraphicsPath path = new GraphicsPath())
        {
            if (diameter > 1)
            {
                path.AddArc(bounds.Left, bounds.Top, diameter, diameter, 180, 90);
                path.AddArc(bounds.Right - diameter, bounds.Top, diameter, diameter, 270, 90);
                path.AddArc(bounds.Right - diameter, bounds.Bottom - diameter, diameter, diameter, 0, 90);
                path.AddArc(bounds.Left, bounds.Bottom - diameter, diameter, diameter, 90, 90);
                path.CloseFigure();
            }
            else path.AddRectangle(bounds);
            if (!fill.IsEmpty)
                using (SolidBrush brush = new SolidBrush(fill)) g.FillPath(brush, path);
            if (!border.IsEmpty)
                using (Pen pen = new Pen(border)) g.DrawPath(pen, path);
        }
    }

    private sealed class RoundedPanel : Panel
    {
        private readonly Color fill;
        private Color border;
        private readonly int radius;

        public RoundedPanel(Color fill, Color border, int radius)
        {
            this.fill = fill;
            this.border = border;
            this.radius = radius;
            SetStyle(ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw, true);
        }

        public void SetBorder(Color value)
        {
            border = value;
            Invalidate();
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            base.OnPaint(e);
            e.Graphics.SmoothingMode = SmoothingMode.AntiAlias;
            FillRounded(e.Graphics, new Rectangle(0, 0, Width - 1, Height - 1), radius, fill, border);
        }
    }

    private sealed class BufferedPanel : Panel
    {
        public BufferedPanel() { DoubleBuffered = true; }
    }

    private sealed class PromptForm : Form
    {
        private readonly Color border;

        public PromptForm(Palette colors)
        {
            border = colors.Border;
            BackColor = colors.Surface;
            ForeColor = colors.Ink;
            FormBorderStyle = FormBorderStyle.None;
            DoubleBuffered = true;
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            base.OnPaint(e);
            using (Pen outline = new Pen(border))
                e.Graphics.DrawRectangle(outline, 0, 0, ClientSize.Width - 1, ClientSize.Height - 1);
        }
    }

    private sealed class WizardButton : Button
    {
        private readonly Palette colors;
        private readonly int radius;
        private readonly bool primary;
        private readonly bool quiet;
        private bool hover;

        public WizardButton(Palette colors, int radius, bool primary, bool quiet)
        {
            this.colors = colors;
            this.radius = radius;
            this.primary = primary;
            this.quiet = quiet;
            FlatStyle = FlatStyle.Flat;
            FlatAppearance.BorderSize = 0;
            UseVisualStyleBackColor = false;
            SetStyle(ControlStyles.SupportsTransparentBackColor, false);
            SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint |
                ControlStyles.OptimizedDoubleBuffer | ControlStyles.Opaque | ControlStyles.ResizeRedraw, true);
        }

        protected override void OnMouseEnter(EventArgs e) { hover = true; Invalidate(); base.OnMouseEnter(e); }
        protected override void OnMouseLeave(EventArgs e) { hover = false; Invalidate(); base.OnMouseLeave(e); }
        protected override void OnGotFocus(EventArgs e) { Invalidate(); base.OnGotFocus(e); }
        protected override void OnLostFocus(EventArgs e) { Invalidate(); base.OnLostFocus(e); }
        protected override void OnEnabledChanged(EventArgs e) { Invalidate(); base.OnEnabledChanged(e); }

        protected override void OnPaint(PaintEventArgs e)
        {
            Graphics g = e.Graphics;
            // Each button paints its entire surface, including the corners and quiet states.
            using (SolidBrush background = new SolidBrush(Parent == null ? colors.Surface : Parent.BackColor))
                g.FillRectangle(background, ClientRectangle);
            g.SmoothingMode = SmoothingMode.AntiAlias;
            Color fill, border, text;
            if (!Enabled)
            {
                fill = colors.Subtle; border = colors.Border; text = colors.Muted;
            }
            else if (primary)
            {
                fill = hover ? colors.Hover : colors.Primary; border = fill; text = Color.White;
            }
            else
            {
                fill = hover ? colors.Selected : quiet ? Color.Empty : colors.Surface;
                border = quiet ? Color.Empty : colors.Border;
                text = quiet ? colors.Muted : colors.Accent;
            }
            FillRounded(g, new Rectangle(1, 1, Width - 3, Height - 3), radius, fill, border);
            TextRenderer.DrawText(g, Text, Font, ClientRectangle, text, TextFormatFlags.NoPrefix |
                TextFormatFlags.VerticalCenter | TextFormatFlags.HorizontalCenter | TextFormatFlags.SingleLine |
                TextFormatFlags.PreserveGraphicsClipping | TextFormatFlags.PreserveGraphicsTranslateTransform);
            if (Focused && ShowFocusCues)
            {
                Rectangle focus = ClientRectangle;
                focus.Inflate(-4, -4);
                FillRounded(g, focus, Math.Max(1, radius - 3), Color.Empty,
                    primary ? Color.White : colors.Accent);
            }
        }
    }

    private sealed class ProgressGauge : Control
    {
        private readonly Palette colors;
        private readonly Timer animation;
        private int value = -1;
        private int frame;

        public ProgressGauge(Palette colors)
        {
            this.colors = colors;
            AccessibleRole = AccessibleRole.ProgressBar;
            SetStyle(ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw, true);
            animation = new Timer { Interval = 45 };
            animation.Tick += delegate { frame += 8; Invalidate(); };
        }

        public void UpdateValue(int percent)
        {
            value = percent;
            AccessibleDescription = value < 0 ? "正在安装" : Math.Min(100, value) + "%";
            animation.Enabled = value < 0;
            Invalidate();
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            e.Graphics.SmoothingMode = SmoothingMode.AntiAlias;
            int height = Height - 2;
            FillRounded(e.Graphics, new Rectangle(0, 1, Width, height), height / 2,
                colors.Selected, Color.Empty);
            int width = value < 0 ? Math.Max(2, Width / 5) : (int)(Width * Math.Min(100, value) / 100.0);
            int left = value < 0 ? frame % Math.Max(1, Width + width) - width : 0;
            Rectangle visible = Rectangle.Intersect(new Rectangle(left, 1, width, height), ClientRectangle);
            FillRounded(e.Graphics, visible, height / 2, colors.Primary, Color.Empty);
        }

        protected override void Dispose(bool disposing)
        {
            if (disposing) animation.Dispose();
            base.Dispose(disposing);
        }
    }

    private sealed class Sidebar : Panel
    {
        private static readonly string[] Steps = { "欢迎", "安装选项", "确认安装", "安装进度", "完成" };
        private readonly Palette colors;
        private readonly Image brand;
        private readonly Bitmap art;
        private readonly Font brandFont = new Font("Segoe UI", 24f, FontStyle.Bold);
        private readonly Font versionFont = new Font("Segoe UI", 9f);
        private readonly Font stepFont = new Font("Microsoft YaHei UI", 9.5f);
        private readonly Font stepBold = new Font("Microsoft YaHei UI", 9.5f, FontStyle.Bold);
        private readonly Font numberFont = new Font("Segoe UI", 9f, FontStyle.Bold);
        private readonly int stage;
        private readonly double scale;
        private readonly string version;

        public Sidebar(Palette colors, Image brand, Image illustration, int stage, int dpi, string version)
        {
            this.colors = colors;
            this.brand = brand;
            this.stage = stage;
            this.version = version;
            scale = dpi / 96.0;
            art = illustration == null ? null : BlendArt(illustration, colors);
            SetStyle(ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw |
                ControlStyles.AllPaintingInWmPaint, true);
        }

        private int S(int point) { return (int)Math.Round(point * scale); }

        protected override void OnPaintBackground(PaintEventArgs e)
        {
            if (Width < 2 || Height < 2) return;
            using (LinearGradientBrush fill = new LinearGradientBrush(ClientRectangle,
                colors.Rail, colors.RailEnd, LinearGradientMode.Vertical))
                e.Graphics.FillRectangle(fill, ClientRectangle);
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            base.OnPaint(e);
            Graphics g = e.Graphics;
            g.SmoothingMode = SmoothingMode.AntiAlias;
            g.InterpolationMode = InterpolationMode.HighQualityBicubic;
            int artHeight = Math.Min(Height, S(253));
            if (art != null && artHeight > 0)
                g.DrawImage(art, new Rectangle(0, Height - artHeight, Width, artHeight));
            int margin = Math.Min(S(21), Width / 9);
            if (brand != null)
                g.DrawImage(brand, new Rectangle(margin, S(25), S(30), S(30)));
            int textLeft = margin + (brand == null ? 0 : S(36));
            TextRenderer.DrawText(g, "Munin", brandFont, new Point(textLeft, S(17)), colors.Ink,
                TextFormatFlags.NoPrefix);
            TextRenderer.DrawText(g, version + " · Windows x64", versionFont, new Point(margin, S(65)),
                colors.Muted, TextFormatFlags.NoPrefix);
            for (int index = 0; index < Steps.Length; index++)
            {
                int top = S(109 + index * 40);
                int markerSize = S(21);
                bool active = index == stage;
                bool completed = index < stage;
                if (active)
                    FillRounded(g, new Rectangle(margin, top, Width - 2 * margin - 1, S(33)),
                        S(8), colors.Selected, Color.Empty);
                Rectangle circle = new Rectangle(margin + S(8), top + S(6), markerSize, markerSize);
                using (SolidBrush fill = new SolidBrush(active ? colors.Primary : colors.Surface))
                    g.FillEllipse(fill, circle);
                if (!active)
                    using (Pen outline = new Pen(colors.Border)) g.DrawEllipse(outline, circle);
                TextRenderer.DrawText(g, completed ? "✓" : (index + 1).ToString(), numberFont, circle,
                    active ? Color.White : completed ? colors.Accent : colors.Muted,
                    TextFormatFlags.NoPrefix | TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter);
                int labelLeft = circle.Right + S(8);
                TextRenderer.DrawText(g, Steps[index], active ? stepBold : stepFont,
                    new Rectangle(labelLeft, top, Width - labelLeft - margin, S(33)),
                    active ? colors.Accent : colors.Muted,
                    TextFormatFlags.VerticalCenter | TextFormatFlags.NoPrefix);
            }
            using (Pen border = new Pen(colors.Border)) g.DrawLine(border, Width - 1, 0, Width - 1, Height);
        }

        private static Bitmap BlendArt(Image source, Palette colors)
        {
            const int width = 294;
            const int height = 304;
            Bitmap output = new Bitmap(width, height, PixelFormat.Format32bppArgb);
            using (Graphics copy = Graphics.FromImage(output))
            {
                copy.InterpolationMode = InterpolationMode.HighQualityBicubic;
                int crop = Math.Min(source.Width, (int)(width * source.Height / (double)height));
                int left = (int)((source.Width - crop) * .86);
                copy.DrawImage(source, new Rectangle(0, 0, width, height),
                    new Rectangle(left, 0, crop, source.Height), GraphicsUnit.Pixel);
            }
            BitmapData bits = output.LockBits(new Rectangle(0, 0, width, height),
                ImageLockMode.ReadWrite, PixelFormat.Format32bppArgb);
            try
            {
                byte[] pixels = new byte[bits.Stride * height];
                Marshal.Copy(bits.Scan0, pixels, 0, pixels.Length);
                for (int row = 0; row < height; row++)
                {
                    double t = Math.Max(0, (row / (double)(height - 1) - .06) / .94);
                    int alpha = (int)(255 * (t * t * (3 - 2 * t)));
                    for (int col = 0; col < width; col++)
                    {
                        int offset = row * bits.Stride + col * 4;
                        int b = pixels[offset], g = pixels[offset + 1], r = pixels[offset + 2];
                        if (colors.Dark)
                        {
                            double luminance = .2126 * r + .7152 * g + .0722 * b;
                            int n = (int)((luminance - 193) * .46);
                            pixels[offset] = Channel(colors.RailEnd.B + n);
                            pixels[offset + 1] = Channel(colors.RailEnd.G + n);
                            pixels[offset + 2] = Channel(colors.RailEnd.R + n);
                        }
                        else
                        {
                            pixels[offset] = Channel(b * colors.RailEnd.B / 255);
                            pixels[offset + 1] = Channel(g * colors.RailEnd.G / 255);
                            pixels[offset + 2] = Channel(r * colors.RailEnd.R / 255);
                        }
                        pixels[offset + 3] = (byte)(pixels[offset + 3] * alpha / 255);
                    }
                }
                Marshal.Copy(pixels, 0, bits.Scan0, pixels.Length);
            }
            finally { output.UnlockBits(bits); }
            return output;
        }

        private static byte Channel(int value) { return (byte)Math.Min(255, Math.Max(0, value)); }

        protected override void Dispose(bool disposing)
        {
            if (disposing)
            {
                if (art != null) art.Dispose();
                brandFont.Dispose();
                versionFont.Dispose();
                stepFont.Dispose();
                stepBold.Dispose();
                numberFont.Dispose();
            }
            base.Dispose(disposing);
        }
    }
}
