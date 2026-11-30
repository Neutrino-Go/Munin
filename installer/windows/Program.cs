using System;
using System.Reflection;
using System.Threading;
using System.Windows.Forms;

[assembly: AssemblyTitle("Munin 1.0.0 Setup")]
[assembly: AssemblyDescription("Munin 安装向导")]
[assembly: AssemblyCompany("Munin")]
[assembly: AssemblyProduct("Munin")]
[assembly: AssemblyVersion("1.0.0.0")]
[assembly: AssemblyFileVersion("1.0.0.0")]

internal static class SetupProgram
{
    [STAThread]
    public static int Main()
    {
        bool acquired;
        using (var singleInstance = new Mutex(true, @"Local\Munin.Setup", out acquired))
        {
            if (!acquired)
            {
                MessageBox.Show("已有 Munin 安装向导正在运行。", "Munin 安装向导", MessageBoxButtons.OK, MessageBoxIcon.Information);
                return 1;
            }
            try
            {
                if (!Environment.Is64BitOperatingSystem)
                {
                    MessageBox.Show("此安装包需要 64 位 Windows。", "Munin 安装向导", MessageBoxButtons.OK, MessageBoxIcon.Information);
                    return 1;
                }
                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);
                Application.Run(new WizardForm());
                return 0;
            }
            catch (Exception error)
            {
                MessageBox.Show(error.Message, "Munin 安装向导", MessageBoxButtons.OK, MessageBoxIcon.Error);
                return 1;
            }
            finally { singleInstance.ReleaseMutex(); }
        }
    }
}
