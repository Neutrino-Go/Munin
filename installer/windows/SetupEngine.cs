using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;

internal sealed class ExistingInstall
{
    public Version Version;
    public string Directory;
    public string Executable;
    public string ProductCode;
    public bool CurrentUser;
}

internal sealed class SetupResult
{
    public bool Cancelled;
    public string Executable;
}

internal static class SetupEngine
{
    private const string UpgradeCode = "{1DA2F06C-2E75-4B9D-9863-673C5F790E2C}";
    private const string ProgramComponent = "{04C12CD2-01BC-524E-BDF3-3F874B015B3D}";
    private const string ProgramName = "Munin 1.0.0.exe";
    private const string MsiResource = "Munin.Setup.Payload.msi";
    private const string PreviousWizardProduct = "{AE4CD5BE-7F05-5B99-992D-95F6457998C6}";
    private const uint Success = 0, NoMoreItems = 259, MoreData = 234;
    private const uint UserExit = 1602, RebootRequired = 3010;
    private const uint InternalUiNone = 2;
    private const int LocalComponent = 3, InstalledProduct = 5;

    public static readonly Version ProductVersion = new Version(1, 0, 0);
    public static readonly string DefaultDirectory = Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs", "Munin");

    [UnmanagedFunctionPointer(CallingConvention.Winapi)]
    private delegate int MsiRecordHandler(IntPtr context, uint type, uint record);

    [DllImport("msi.dll", CharSet = CharSet.Unicode)]
    private static extern uint MsiEnumRelatedProducts(string upgrade, uint reserved, uint index, StringBuilder product);
    [DllImport("msi.dll", CharSet = CharSet.Unicode)]
    private static extern int MsiQueryProductState(string product);
    [DllImport("msi.dll", CharSet = CharSet.Unicode)]
    private static extern uint MsiGetProductInfo(string product, string property, StringBuilder value, ref uint length);
    [DllImport("msi.dll", CharSet = CharSet.Unicode)]
    private static extern int MsiGetComponentPath(string product, string component, StringBuilder path, ref uint length);
    [DllImport("msi.dll")]
    private static extern uint MsiSetInternalUI(uint level, IntPtr hwnd);
    [DllImport("msi.dll")]
    private static extern uint MsiSetExternalUIRecord(IntPtr handler, uint filter, IntPtr context, out IntPtr previous);
    [DllImport("msi.dll", CharSet = CharSet.Unicode)]
    private static extern uint MsiInstallProduct(string package, string properties);
    [DllImport("msi.dll")]
    private static extern int MsiRecordGetInteger(uint record, uint field);
    [DllImport("msi.dll", CharSet = CharSet.Unicode)]
    private static extern uint MsiRecordGetString(uint record, uint field, StringBuilder value, ref uint length);
    [DllImport("msi.dll", CharSet = CharSet.Unicode)]
    private static extern uint MsiFormatRecord(uint session, uint record, StringBuilder text, ref uint length);

    public static ExistingInstall FindExisting()
    {
        ExistingInstall installed = null;
        for (uint index = 0; ; index++)
        {
            var buffer = new StringBuilder(39);
            uint status = MsiEnumRelatedProducts(UpgradeCode, 0, index, buffer);
            if (status == NoMoreItems) break;
            if (status != Success) throw new InvalidOperationException("无法检查现有 Munin 安装。Windows Installer 错误 " + status + "。");
            string product = buffer.ToString();
            if (MsiQueryProductState(product) != InstalledProduct) continue;
            if (installed != null)
                throw new InvalidOperationException("检测到多份已登记的 Munin 安装。请在 Windows「已安装的应用」中核对后再运行安装包。");
            Version version;
            if (!Version.TryParse(ProductInfo(product, "VersionString"), out version))
                throw new InvalidOperationException("已检测到 Munin 安装，但无法读取其版本。请在 Windows「已安装的应用」中检查。");
            string executable = ComponentFile(product);
            string directory = ProductInfo(product, "InstallLocation");
            if (!String.IsNullOrEmpty(executable))
                directory = Path.GetDirectoryName(executable);
            else if (!String.IsNullOrEmpty(directory))
            {
                string build = version.ToString(version.Build < 0 ? 2 : 3);
                string candidate = Path.Combine(directory, "Munin " + build + ".exe");
                if (File.Exists(candidate)) executable = candidate;
            }
            installed = new ExistingInstall { Version = version, Directory = directory, Executable = executable, ProductCode = product,
                CurrentUser = ProductInfo(product,"AssignmentType") == "0" };
        }
        return installed;
    }

    private static string ProductInfo(string product, string property)
    {
        var value = new StringBuilder(1024);
        uint length = (uint)value.Capacity;
        uint code = MsiGetProductInfo(product, property, value, ref length);
        if (code == MoreData)
        {
            value = new StringBuilder((int)length + 1);
            length = (uint)value.Capacity;
            code = MsiGetProductInfo(product, property, value, ref length);
        }
        return code == Success ? value.ToString() : null;
    }

    private static string ComponentFile(string product)
    {
        var value = new StringBuilder(32768);
        uint length = (uint)value.Capacity;
        if (MsiGetComponentPath(product, ProgramComponent, value, ref length) != LocalComponent) return null;
        string file = value.ToString();
        return File.Exists(file) ? file : null;
    }

    private static Stream Resource(string name)
    {
        Stream stream = Assembly.GetExecutingAssembly().GetManifestResourceStream(name);
        if (stream == null) throw new InvalidDataException("安装包缺少完整的资源，请重新取得安装包。");
        return stream;
    }

    private static string ResourceText(string name)
    {
        using (var reader = new StreamReader(Resource(name), Encoding.UTF8))
            return reader.ReadToEnd();
    }

    private static readonly Lazy<string[]> PayloadPaths = new Lazy<string[]>(delegate {
        return ResourceText("Munin.Setup.Payload.paths").Split(new[] {'\r', '\n'}, StringSplitOptions.RemoveEmptyEntries);
    });

    private static readonly Lazy<string> PayloadProduct = new Lazy<string>(delegate {
        return ResourceText("Munin.Setup.Payload.product").Trim();
    });

    public static bool CanUpgrade(ExistingInstall installed)
    {
        if (installed == null) return false;
        int comparison = installed.Version.CompareTo(ProductVersion);
        return comparison < 0 || (comparison == 0 &&
            !String.Equals(installed.ProductCode, PayloadProduct.Value, StringComparison.OrdinalIgnoreCase) &&
            String.Equals(installed.ProductCode, PreviousWizardProduct, StringComparison.OrdinalIgnoreCase));
    }

    public static string ValidateDestination(string path, ExistingInstall upgrade)
    {
        if (upgrade != null && (!upgrade.CurrentUser || String.IsNullOrWhiteSpace(upgrade.Directory)))
            throw new InvalidOperationException("无法确认此安装的当前用户目录。请在 Windows「已安装的应用」中检查现有 Munin。");
        return Destination.Validate(path, upgrade, PayloadPaths.Value);
    }

    private static void EnsureWritability(string directory)
    {
        string parent = directory;
        while (parent != null && !System.IO.Directory.Exists(parent)) parent = Path.GetDirectoryName(parent);
        if (parent == null) throw new InvalidOperationException("所选磁盘当前不可用。请选择其他本地目录。");
        string marker = Path.Combine(parent, ".munin-write-" + Guid.NewGuid().ToString("N"));
        try
        {
            using (new FileStream(marker, FileMode.CreateNew, FileAccess.Write, FileShare.None, 1, FileOptions.DeleteOnClose)) { }
        }
        catch (UnauthorizedAccessException)
        {
            throw new InvalidOperationException("当前 Windows 用户无法写入这个目录。请选择有写入权限的本地文件夹。");
        }
        catch (IOException)
        {
            throw new InvalidOperationException("无法写入所选目录。请检查磁盘是否在线、目录权限和可用空间。");
        }
    }

    private static void EnsureOldProgramClosed(ExistingInstall upgrade)
    {
        if (upgrade == null || String.IsNullOrEmpty(upgrade.Executable)) return;
        foreach (var process in Process.GetProcessesByName(Path.GetFileNameWithoutExtension(upgrade.Executable)))
        {
            using (process)
            {
                string location;
                try { location = process.MainModule.FileName; }
                catch (System.ComponentModel.Win32Exception) { continue; }
                catch (InvalidOperationException) { continue; }
                if (String.Equals(location, upgrade.Executable, StringComparison.OrdinalIgnoreCase))
                    throw new InvalidOperationException("请先保存并退出正在运行的 Munin，再点「安装」。");
            }
        }
    }

    private static ExistingInstall ConfirmExisting(ExistingInstall expected)
    {
        ExistingInstall installed = FindExisting();
        if ((expected == null && installed != null) ||
            (expected != null && (installed == null || !String.Equals(expected.ProductCode,installed.ProductCode,StringComparison.OrdinalIgnoreCase))))
            throw new InvalidOperationException("安装状态已变化。关闭此向导并重新打开安装包。");
        if (installed != null && !CanUpgrade(installed))
            throw new InvalidOperationException("本机已有此版本或更新的 Munin。可从开始菜单打开。");
        return installed;
    }

    public static SetupResult Install(string path, bool desktop, ExistingInstall upgrade,
        Action<int,string> progress, Func<bool> cancelled)
    {
        upgrade = ConfirmExisting(upgrade);
        path = ValidateDestination(path, upgrade);
        EnsureOldProgramClosed(upgrade);
        EnsureWritability(path);
        if (cancelled()) return new SetupResult { Cancelled = true };

        string folder = Path.Combine(Path.GetTempPath(), "MuninSetup-" + Guid.NewGuid().ToString("N"));
        string package = Path.Combine(folder, "Munin.msi");
        System.IO.Directory.CreateDirectory(folder);
        try
        {
            progress(0, "正在准备安装文件");
            if (!ExtractPackage(package,progress,cancelled)) return new SetupResult { Cancelled = true };
            upgrade = ConfirmExisting(upgrade);
            path = ValidateDestination(path, upgrade);
            EnsureOldProgramClosed(upgrade);
            EnsureWritability(path);
            if (cancelled()) return new SetupResult { Cancelled = true };
            var installation = new InstallerProgress(progress,cancelled);
            uint code = installation.Execute(package,path,desktop);
            if (code == UserExit && (installation.CancellationSent || installation.ErrorText == null))
                return new SetupResult { Cancelled = true };
            if (code != Success && code != RebootRequired)
                throw new InvalidOperationException(installation.ErrorText ?? InstallerError(code));
            string executable = Path.Combine(path, ProgramName);
            if (!File.Exists(executable))
                throw new InvalidOperationException("未找到安装后的 Munin 程序。请在 Windows「已安装的应用」中检查。");
            progress(100, "安装完成");
            return new SetupResult { Executable = executable };
        }
        finally
        {
            try { if (File.Exists(package)) File.Delete(package); System.IO.Directory.Delete(folder); }
            catch (IOException) { }
            catch (UnauthorizedAccessException) { }
        }
    }

    private static bool ExtractPackage(string package, Action<int,string> progress, Func<bool> cancelled)
    {
        string expected = ResourceText("Munin.Setup.Payload.sha256").Trim();
        using (var input = Resource(MsiResource))
        using (var output = new FileStream(package, FileMode.CreateNew, FileAccess.Write, FileShare.None))
        using (var hash = SHA256.Create())
        {
            var buffer = new byte[1024 * 1024];
            int count;
            int last = -1;
            while ((count = input.Read(buffer, 0, buffer.Length)) != 0)
            {
                if (cancelled()) return false;
                output.Write(buffer, 0, count);
                hash.TransformBlock(buffer, 0, count, buffer, 0);
                int pct = (int)(input.Position * 12L / input.Length);
                if (pct != last) { last = pct; progress(pct,"正在准备安装文件"); }
            }
            hash.TransformFinalBlock(new byte[0],0,0);
            var hex = new StringBuilder(64);
            foreach (byte value in hash.Hash) hex.Append(value.ToString("x2",CultureInfo.InvariantCulture));
            if (!String.Equals(hex.ToString(),expected,StringComparison.OrdinalIgnoreCase))
                throw new InvalidDataException("安装包校验失败，请重新取得安装包。");
        }
        return !cancelled();
    }

    public static void Open(string executable)
    {
        if (String.IsNullOrWhiteSpace(executable) || !File.Exists(executable))
            throw new InvalidOperationException("找不到 Munin 程序。请在 Windows「已安装的应用」中检查。");
        Process.Start(new ProcessStartInfo { FileName = executable, WorkingDirectory = Path.GetDirectoryName(executable), UseShellExecute = true });
    }

    private static string InstallerError(uint code)
    {
        if (code == 1618) return "Windows 正在执行其他安装。请稍后重试。";
        if (code == 1638) return "Windows 已登记另一份 Munin 安装。请在「已安装的应用」中核对。";
        if (code == 1625) return "当前 Windows 策略限制安装。请联系此电脑的管理员。";
        return "Windows Installer 未能完成安装。错误代码 " + code + "。";
    }

    private sealed class InstallerProgress
    {
        private const uint ActionStart = 0x08000000, ActionData = 0x09000000, Progress = 0x0A000000;
        private const uint Fatal = 0x00000000, Error = 0x01000000, FilesInUse = 0x05000000, RmFilesInUse = 0x19000000;
        private readonly Action<int,string> report;
        private readonly Func<bool> cancelled;
        private int progressValue = 12;
        private long total, current, ticksForAction;
        private bool backwards, cancelSent;
        private string stage = "正在准备安装目录";
        public string ErrorText { get; private set; }
        public bool CancellationSent { get { return cancelSent; } }

        public InstallerProgress(Action<int,string> report, Func<bool> cancelled)
        {
            this.report = report;
            this.cancelled = cancelled;
        }

        public uint Execute(string package, string path, bool desktop)
        {
            MsiRecordHandler handler = OnMessage;
            uint filter = 0;
            foreach (uint message in new[] {ActionStart,ActionData,Progress,Fatal,Error,FilesInUse,RmFilesInUse})
                filter |= 1u << (int)(message >> 24);
            IntPtr previous;
            uint level = MsiSetInternalUI(InternalUiNone,IntPtr.Zero);
            uint registration = MsiSetExternalUIRecord(Marshal.GetFunctionPointerForDelegate(handler),filter,IntPtr.Zero,out previous);
            try
            {
                if (registration != Success)
                    throw new InvalidOperationException("无法连接 Windows Installer。错误代码 " + registration + "。");
                report(progressValue,stage);
                string quotedPath = path.EndsWith("\\",StringComparison.Ordinal) && path.IndexOf(' ') < 0 ? path : "\"" + path + "\"";
                return MsiInstallProduct(package,"INSTALLDIR=" + quotedPath +
                    " CREATE_MUNIN_DESKTOP_SHORTCUT=" + (desktop?"1":"0") +
                    " REBOOT=ReallySuppress MSIRESTARTMANAGERCONTROL=DisableShutdown");
            }
            finally
            {
                if (registration == Success)
                {
                    IntPtr unused;
                    MsiSetExternalUIRecord(previous,0,IntPtr.Zero,out unused);
                }
                MsiSetInternalUI(level,IntPtr.Zero);
                GC.KeepAlive(handler);
            }
        }

        private int OnMessage(IntPtr context, uint type, uint record)
        {
            try
            {
                uint message = type & 0xff000000;
                if (!cancelSent && cancelled() && (message == Progress || message == ActionData || message == ActionStart))
                {
                    cancelSent = true;
                    report(progressValue,"正在取消并撤销本次安装");
                    return 2;
                }
                if (cancelSent) return 0;
                if (message == FilesInUse || message == RmFilesInUse)
                {
                    ErrorText = "有程序正在使用安装目录中的文件。请退出 Munin 后重试。";
                    return 2;
                }
                if (message == Fatal || message == Error)
                {
                    var text = new StringBuilder(512);
                    uint capacity = (uint)text.Capacity;
                    if (MsiFormatRecord(0,record,text,ref capacity) == Success && text.Length != 0) ErrorText = text.ToString();
                    return 0;
                }
                if (message == ActionStart)
                {
                    var name = new StringBuilder(96);
                    uint capacity = (uint)name.Capacity;
                    if (MsiRecordGetString(record,1,name,ref capacity) == Success) UpdateStage(name.ToString());
                    return 1;
                }
                if (message == Progress) OnProgress(record);
                else if (message == ActionData && ticksForAction > 0) Move(ticksForAction);
                return 1;
            }
            catch (Exception) { return 0; }
        }

        private void UpdateStage(string action)
        {
            switch(action)
            {
                case "InstallFiles": stage = "正在复制程序文件"; break;
                case "CreateShortcuts": stage = "正在创建快捷方式"; break;
                case "RegisterProduct": case "PublishProduct": stage = "正在登记 Windows 安装信息"; break;
                case "RemoveExistingProducts": stage = "正在更新现有 Munin"; break;
                case "InstallFinalize": stage = "正在完成安装"; break;
                default: return;
            }
            report(progressValue,stage);
        }

        private void OnProgress(uint record)
        {
            int subtype = MsiRecordGetInteger(record,1);
            long field = Math.Max(0,MsiRecordGetInteger(record,2));
            switch (subtype)
            {
                case 0:
                    total = field;
                    backwards = MsiRecordGetInteger(record,3) == 1;
                    current = backwards ? total : 0;
                    ticksForAction = 0;
                    break;
                case 1: ticksForAction = MsiRecordGetInteger(record,3) == 1 ? field : 0; break;
                case 2: Move(field); break;
                case 3: total += field; break;
            }
        }

        private void Move(long ticks)
        {
            current += backwards ? -ticks : ticks;
            if (total <= 0 || backwards) return;
            int next = (int)Math.Min(96,12 + 84L * current / total);
            if (next > progressValue) { progressValue = next; report(progressValue,stage); }
        }
    }
}
