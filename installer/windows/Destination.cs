using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.IO;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using Microsoft.Win32.SafeHandles;

internal static class Destination
{
    private static readonly StringComparer PathComparer = StringComparer.OrdinalIgnoreCase;
    private static readonly byte[] ComponentNamespace = {
        0x1d, 0xa2, 0xf0, 0x6c, 0x2e, 0x75, 0x4b, 0x9d, 0x98, 0x63, 0x67, 0x3c, 0x5f, 0x79, 0x0e, 0x2c,
    };
    private static readonly string[] PortableExecutables = {
        "Munin.exe", "Munin 1.0.0.exe", "Munin 0.3.0.exe", "Munin 0.3.0 Test.exe", "Munin_Beta.exe",
        "知复.exe", "知复 0.3.0.exe", "知复 Beta.exe",
    };
    private static readonly string[] ProfileDirectories = { "data", "Beta数据", "chromium", "logs" };
    private static readonly string[] LibraryDatabases = { "munin.sqlite", "zhifu.sqlite" };
    private static readonly HashSet<string> ReservedNames = new HashSet<string>(PathComparer) {
        "CON", "PRN", "AUX", "NUL", "CONIN$", "CONOUT$",
        "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8", "COM9", "COM¹", "COM²", "COM³",
        "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9", "LPT¹", "LPT²", "LPT³",
    };

    public static string Validate(string path, ExistingInstall upgrade, IEnumerable<string> payload)
    {
        try
        {
            var target = ResolveDirectory(NormalizeLocalPath(path));
            if (upgrade == null)
            {
                CheckFreshDestination(target);
            }
            else
            {
                string registered;
                try { registered = ResolveDirectory(NormalizeLocalPath(upgrade.Directory)); }
                catch (InvalidOperationException error)
                {
                    throw Invalid("无法确认现有 Munin 的安装位置。请检查原磁盘和目录后重试。", error);
                }
                if (!PathComparer.Equals(target, registered))
                    throw Invalid("更新必须使用现有 Munin 的安装目录。若要更换位置，请先备份资料，再卸载旧版后重新安装。");
            }

            CheckPayload(target, upgrade, payload);
            return target;
        }
        catch (PathTooLongException error) { throw Invalid("安装路径太长，请选择更短的文件夹路径。", error); }
        catch (UnauthorizedAccessException error) { throw Invalid("无法检查安装目录的内容。请选择当前账户可以访问的文件夹。", error); }
        catch (IOException error) { throw Invalid("无法检查安装目录。请确认磁盘仍可访问，然后重试。", error); }
        catch (ArgumentException error) { throw Invalid("安装路径或文件名称无效。请检查输入后重试。", error); }
        catch (NotSupportedException error) { throw Invalid("安装路径格式不受支持。请选择本地磁盘上的文件夹。", error); }
    }

    private static string NormalizeLocalPath(string input)
    {
        if (String.IsNullOrWhiteSpace(input)) throw Invalid("请输入安装位置，或点选「浏览」以选择文件夹。");
        var path = input.Trim();
        if (path.Length > 1 && path[0] == '"' && path[path.Length - 1] == '"') path = path.Substring(1, path.Length - 2);
        path = path.Replace('/', '\\');
        if (path.Length < 3 || !DriveLetter(path[0]) || path[1] != ':' || path[2] != '\\')
            throw Invalid("请输入完整的本地磁盘路径，例如 D:\\应用\\Munin。网络共享位置无法用于安装。");

        foreach (var name in path.Substring(3).Split(new[] { '\\' }, StringSplitOptions.RemoveEmptyEntries))
            if (name != "." && name != ".." && !ValidName(name)) throw Invalid("安装路径包含 Windows 不支持的文件夹名称。");

        path = Path.GetFullPath(path);
        var root = Path.GetPathRoot(path);
        var drive = new DriveInfo(root);
        var type = drive.DriveType;
        if (type == DriveType.Network) throw Invalid("此安装位置位于网络磁盘。请选择本机磁盘上的文件夹。");
        if ((type != DriveType.Fixed && type != DriveType.Removable && type != DriveType.Ram) || !drive.IsReady)
            throw Invalid("所选磁盘不可用。请检查磁盘连接，或选择另一块本地磁盘。");
        return path.Length == root.Length ? root : path.TrimEnd('\\');
    }

    private static bool ValidName(string name)
    {
        if (name.Length == 0 || name.Length > 255 || name.EndsWith(".", StringComparison.Ordinal) ||
            name.EndsWith(" ", StringComparison.Ordinal) || name.IndexOfAny(Path.GetInvalidFileNameChars()) >= 0) return false;
        return !ReservedNames.Contains(name.Split('.')[0].TrimEnd(' '));
    }

    private static bool DriveLetter(char letter)
    {
        return (letter >= 'a' && letter <= 'z') || (letter >= 'A' && letter <= 'Z');
    }

    private static string ResolveDirectory(string target)
    {
        var remaining = new Stack<string>();
        var ancestor = target;
        while (true)
        {
            var attributes = Attributes(ancestor);
            if (attributes.HasValue)
            {
                if ((attributes.Value & FileAttributes.Directory) == 0)
                    throw Invalid("安装路径或其上级位置已有同名文件。请选择其他文件夹。");
                break;
            }
            var parent = Directory.GetParent(ancestor);
            if (parent == null) throw Invalid("无法访问所选磁盘的根目录。请检查磁盘连接。");
            remaining.Push(Path.GetFileName(ancestor));
            ancestor = parent.FullName;
        }

        // Resolve Windows junctions, mapped drives and short names before any collision checks.
        // Use this physical path for installation so a later change to the browsed link is irrelevant.
        var physical = ResolveExistingDirectory(ancestor);
        foreach (var segment in remaining) physical = Path.Combine(physical, segment);
        return physical;
    }

    private static string ResolveExistingDirectory(string path)
    {
        using (var handle = CreateFileW(path, 0, 7, IntPtr.Zero, 3, 0x02000000, IntPtr.Zero))
        {
            if (handle.IsInvalid)
                throw Invalid("无法打开安装位置。请检查文件夹权限或有效性。", LastError());
            var result = new StringBuilder(512);
            var length = GetFinalPathNameByHandleW(handle, result, (uint)result.Capacity, 0);
            if (length >= result.Capacity)
            {
                result.Capacity = checked((int)length + 1);
                length = GetFinalPathNameByHandleW(handle, result, (uint)result.Capacity, 0);
            }
            if (length == 0 || length >= result.Capacity)
                throw Invalid("无法确认此文件夹的实际位置。请直接选择本地磁盘上的目标文件夹。", LastError());
            var final = result.ToString();
            if (final.StartsWith(@"\\?\UNC\", StringComparison.OrdinalIgnoreCase))
                throw Invalid("此文件夹指向网络共享。请选择本机磁盘上的文件夹。");
            if (!final.StartsWith(@"\\?\", StringComparison.Ordinal))
                throw Invalid("无法确认此文件夹的实际位置。请直接选择本地磁盘上的目标文件夹。");
            return NormalizeLocalPath(final.Substring(4));
        }
    }

    private static FileAttributes? Attributes(string path)
    {
        var attributes = GetFileAttributesW(path);
        if (attributes != UInt32.MaxValue) return (FileAttributes)attributes;
        var error = Marshal.GetLastWin32Error();
        if (error == 2 || error == 3) return null;
        throw Invalid("无法检查安装目录中的文件或文件夹。请检查路径和访问权限。", new Win32Exception(error));
    }

    private static void CheckFreshDestination(string target)
    {
        foreach (var executable in PortableExecutables)
            if (Attributes(Path.Combine(target, executable)).HasValue) throw Invalid("此目录已有 Munin 或知复程序。请选择其他目录，以保留原程序及资料库。");
        for (var folder = new DirectoryInfo(target); folder != null; folder = folder.Parent)
            foreach (var database in LibraryDatabases)
                if (Attributes(Path.Combine(folder.FullName, database)).HasValue)
                    throw Invalid("此位置在现有资料库内。请选择资料库以外的安装目录。");
        foreach (var directory in ProfileDirectories)
        {
            var path = Path.Combine(target, directory);
            var attributes = Attributes(path);
            if (!attributes.HasValue) continue;
            if ((attributes.Value & FileAttributes.Directory) == 0 || (attributes.Value & FileAttributes.ReparsePoint) != 0)
                throw Invalid("此目录中已有与 Munin 资料目录重名的文件或链接（" + directory + "）。请选择其他位置。");
            using (var entries = Directory.EnumerateFileSystemEntries(path).GetEnumerator())
                if (entries.MoveNext()) throw Invalid("此目录中已有内容的「" + directory + "」文件夹会与 Munin 的本地资料目录冲突。请选择其他位置。");
        }
    }

    private static void CheckPayload(string target, ExistingInstall upgrade, IEnumerable<string> payload)
    {
        var scanned = new Dictionary<string, FileAttributes?>(PathComparer);
        foreach (var entry in payload)
        {
            if (String.IsNullOrWhiteSpace(entry)) throw Invalid("安装程序文件列表无效。请重新下载安装程序。");
            var segments = entry.Replace('/', '\\').Split('\\');
            foreach (var segment in segments)
                if (!ValidName(segment)) throw Invalid("安装程序文件列表无效。请重新下载安装程序。");

            var path = target;
            for (int index = 0; index < segments.Length; index++)
            {
                path = Path.Combine(path, segments[index]);
                FileAttributes? attributes;
                if (!scanned.TryGetValue(path, out attributes)) scanned[path] = attributes = Attributes(path);
                if (!attributes.HasValue) break;
                if ((attributes.Value & FileAttributes.ReparsePoint) != 0)
                    throw Invalid("安装程序需要写入「" + entry + "」，但该路径经过链接或挂载目录。请直接选择实际安装位置。");
                var directory = (attributes.Value & FileAttributes.Directory) != 0;
                if (index < segments.Length - 1 && directory) continue;
                if (index == segments.Length - 1 && !directory && upgrade != null && OwnedByUpgrade(upgrade, path, segments)) continue;
                throw Invalid("安装文件「" + entry + "」与现有文件或文件夹冲突。请选择其他位置，或保留该文件后移出安装目录。");
            }
        }
    }

    private static bool OwnedByUpgrade(ExistingInstall upgrade, string path, string[] relative)
    {
        if (String.IsNullOrEmpty(upgrade.ProductCode)) return false;
        var name = Encoding.UTF8.GetBytes(String.Join("/", relative).ToLowerInvariant());
        var seed = new byte[ComponentNamespace.Length + name.Length];
        Buffer.BlockCopy(ComponentNamespace, 0, seed, 0, ComponentNamespace.Length);
        Buffer.BlockCopy(name, 0, seed, ComponentNamespace.Length, name.Length);
        byte[] digest;
        using (var sha = SHA1.Create()) digest = sha.ComputeHash(seed);
        digest[6] = (byte)((digest[6] & 0x0f) | 0x50);
        digest[8] = (byte)((digest[8] & 0x3f) | 0x80);
        // MSI's program components use this UUID v5 of the relative file path.
        var component = new Guid(BitConverter.ToString(digest, 0, 16).Replace("-", "")).ToString("B").ToUpperInvariant();
        var ownerPath = new StringBuilder(512);
        uint capacity = (uint)ownerPath.Capacity;
        var state = MsiGetComponentPathW(upgrade.ProductCode, component, ownerPath, ref capacity);
        if (state != 3) return false;
        var existing = NormalizeLocalPath(ownerPath.ToString());
        if (PathComparer.Equals(path, existing)) return true;
        return PathComparer.Equals(path, Path.Combine(ResolveDirectory(Path.GetDirectoryName(existing)), Path.GetFileName(existing)));
    }

    private static InvalidOperationException Invalid(string message, Exception detail = null)
    {
        return new InvalidOperationException(message, detail);
    }

    private static Win32Exception LastError() { return new Win32Exception(Marshal.GetLastWin32Error()); }

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, ExactSpelling = true, SetLastError = true)]
    private static extern uint GetFileAttributesW(string fileName);

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, ExactSpelling = true, SetLastError = true)]
    private static extern SafeFileHandle CreateFileW(string fileName, uint access, uint shareMode, IntPtr securityAttributes,
        uint disposition, uint flags, IntPtr templateFile);

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, ExactSpelling = true, SetLastError = true)]
    private static extern uint GetFinalPathNameByHandleW(SafeFileHandle file, StringBuilder result, uint capacity, uint flags);

    [DllImport("msi.dll", CharSet = CharSet.Unicode, ExactSpelling = true)]
    private static extern int MsiGetComponentPathW(string productCode, string componentCode, StringBuilder path, ref uint capacity);
}
