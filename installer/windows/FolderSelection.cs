using System;
using System.IO;
using System.Runtime.InteropServices;

internal static class FolderSelection
{
    private const int Cancelled = unchecked((int)0x800704C7);
    private const uint NoChangeDirectory = 0x8;
    private const uint PickFolders = 0x20;
    private const uint ForceFileSystem = 0x40;
    private const uint PathMustExist = 0x800;
    private const uint DoNotAddToRecent = 0x02000000;
    private const uint FileSystemPath = 0x80058000;

    public static string Show(IntPtr owner, string currentPath)
    {
        IFileOpenDialog dialog = null;
        IShellItem initial = null;
        IShellItem picked = null;
        IntPtr path = IntPtr.Zero;
        try
        {
            var dialogClass = Type.GetTypeFromCLSID(new Guid("DC1C5A9C-E88A-4DDE-A5A1-60F82A20AEF7"));
            dialog = (IFileOpenDialog)Activator.CreateInstance(dialogClass);
            uint options;
            dialog.GetOptions(out options);
            dialog.SetOptions(options | PickFolders | ForceFileSystem | NoChangeDirectory | PathMustExist | DoNotAddToRecent);
            dialog.SetTitle("选择 Munin 的安装位置");
            dialog.SetOkButtonLabel("选择文件夹");

            var initialPath = ExistingLocalFolder(currentPath);
            if (initialPath != null)
            {
                var shellItemId = typeof(IShellItem).GUID;
                if (SHCreateItemFromParsingName(initialPath, IntPtr.Zero, ref shellItemId, out initial) >= 0)
                    dialog.SetFolder(initial);
            }

            var shown = dialog.Show(owner);
            if (shown == Cancelled) return null;
            Marshal.ThrowExceptionForHR(shown);
            dialog.GetResult(out picked);
            picked.GetDisplayName(FileSystemPath, out path);
            return Marshal.PtrToStringUni(path);
        }
        catch (COMException error)
        {
            throw new InvalidOperationException("无法打开 Windows 文件夹选择器。请在安装位置中手动输入路径。", error);
        }
        finally
        {
            if (path != IntPtr.Zero) Marshal.FreeCoTaskMem(path);
            if (picked != null) Marshal.ReleaseComObject(picked);
            if (initial != null) Marshal.ReleaseComObject(initial);
            if (dialog != null) Marshal.ReleaseComObject(dialog);
        }
    }

    private static string ExistingLocalFolder(string path)
    {
        if (String.IsNullOrWhiteSpace(path)) return null;
        path = path.Trim().Trim('"').Replace('/', '\\');
        if (path.Length < 3 || path[1] != ':' || path[2] != '\\') return null;
        try
        {
            path = Path.GetFullPath(path);
            var drive = new DriveInfo(Path.GetPathRoot(path));
            if (drive.DriveType == DriveType.Network || !drive.IsReady) return null;
            while (path != null && !Directory.Exists(path))
            {
                var parent = Directory.GetParent(path);
                path = parent == null ? null : parent.FullName;
            }
            return path;
        }
        catch (ArgumentException) { return null; }
        catch (IOException) { return null; }
        catch (UnauthorizedAccessException) { return null; }
    }

    [DllImport("shell32.dll", CharSet = CharSet.Unicode, ExactSpelling = true)]
    private static extern int SHCreateItemFromParsingName(string path, IntPtr bindingContext, ref Guid iid, out IShellItem item);

    // The methods before GetResult occupy native IFileDialog vtable slots.
    [ComImport, Guid("D57C7288-D4AD-4768-BE02-9D969532D960"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IFileOpenDialog
    {
        [PreserveSig] int Show(IntPtr owner);
        void SetFileTypes(uint count, IntPtr types);
        void SetFileTypeIndex(uint index);
        void GetFileTypeIndex(out uint index);
        void Advise(IntPtr events, out uint cookie);
        void Unadvise(uint cookie);
        void SetOptions(uint options);
        void GetOptions(out uint options);
        void SetDefaultFolder(IShellItem folder);
        void SetFolder(IShellItem folder);
        void GetFolder(out IShellItem folder);
        void GetCurrentSelection(out IShellItem item);
        void SetFileName([MarshalAs(UnmanagedType.LPWStr)] string name);
        void GetFileName(out IntPtr name);
        void SetTitle([MarshalAs(UnmanagedType.LPWStr)] string title);
        void SetOkButtonLabel([MarshalAs(UnmanagedType.LPWStr)] string label);
        void SetFileNameLabel([MarshalAs(UnmanagedType.LPWStr)] string label);
        void GetResult(out IShellItem item);
    }

    [ComImport, Guid("43826D1E-E718-42EE-BC55-A1E261C37BFE"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IShellItem
    {
        void BindToHandler(IntPtr bindingContext, ref Guid handler, ref Guid iid, out IntPtr result);
        void GetParent(out IShellItem result);
        void GetDisplayName(uint kind, out IntPtr name);
    }
}
