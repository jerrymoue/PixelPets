using System;
using System.Drawing;
using System.IO;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace PixelPets
{
    internal static class Log
    {
        private static readonly object Gate = new object();
        public static readonly string FilePath = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
            "PixelPetsDesktop", "startup.log");

        public static void Write(string message)
        {
            try
            {
                Directory.CreateDirectory(Path.GetDirectoryName(FilePath));
                lock (Gate)
                {
                    File.AppendAllText(FilePath,
                        DateTime.Now.ToString("HH:mm:ss.fff") + "  " + message + "\r\n");
                }
            }
            catch
            {
            }
        }
    }

    internal static class Program
    {
        [STAThread]
        private static void Main()
        {
            Log.Write("Main start");
            AppDomain.CurrentDomain.UnhandledException += delegate(object s, UnhandledExceptionEventArgs e)
            {
                Log.Write("Unhandled: " + e.ExceptionObject);
            };
            Application.ThreadException += delegate(object s, System.Threading.ThreadExceptionEventArgs e)
            {
                Log.Write("ThreadException: " + e.Exception);
            };

            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);

            string baseDir = AppDomain.CurrentDomain.BaseDirectory;
            string page = Path.Combine(baseDir, "www", "index.html");
            if (!File.Exists(page))
            {
                Log.Write("missing index.html: " + page);
                MessageBox.Show("找不到 www\\index.html，请把整个文件夹一起解压后再运行。",
                    "萌宠图鉴", MessageBoxButtons.OK, MessageBoxIcon.Error);
                return;
            }

            Application.Run(new MainForm(page));
            Log.Write("Main exit");
        }
    }

    internal sealed class MainForm : Form
    {
        private readonly WebView2 browser = new WebView2();
        private readonly string pagePath;
        private readonly string userDataFolder;

        public MainForm(string pagePath)
        {
            this.pagePath = pagePath;
            userDataFolder = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "PixelPetsDesktop");

            Text = "萌宠图鉴";
            StartPosition = FormStartPosition.CenterScreen;
            ClientSize = new Size(440, 860);
            MinimumSize = new Size(380, 680);
            BackColor = Color.FromArgb(250, 247, 240);

            browser.Dock = DockStyle.Fill;
            Controls.Add(browser);
            Shown += OnShown;
            FormClosed += delegate { Log.Write("Form closed"); };
        }

        private async void OnShown(object sender, EventArgs e)
        {
            try
            {
                Log.Write("Shown begin");
                Directory.CreateDirectory(userDataFolder);
                CoreWebView2Environment env =
                    await CoreWebView2Environment.CreateAsync(null, userDataFolder);
                Log.Write("environment ready");
                await browser.EnsureCoreWebView2Async(env);
                Log.Write("webview ready");

                CoreWebView2Settings settings = browser.CoreWebView2.Settings;
                settings.AreDefaultContextMenusEnabled = false;
                settings.IsStatusBarEnabled = false;
                settings.AreDevToolsEnabled = true;
                settings.AreBrowserAcceleratorKeysEnabled = true;

                browser.CoreWebView2.ProcessFailed += delegate(object s, CoreWebView2ProcessFailedEventArgs args)
                {
                    Log.Write("ProcessFailed: " + args.ProcessFailedKind);
                };
                browser.CoreWebView2.NavigationCompleted += delegate(object s, CoreWebView2NavigationCompletedEventArgs args)
                {
                    Log.Write("NavigationCompleted success=" + args.IsSuccess + " status=" + args.WebErrorStatus);
                };

                browser.CoreWebView2.Navigate(new Uri(pagePath).AbsoluteUri);
                Log.Write("navigate: " + new Uri(pagePath).AbsoluteUri);
            }
            catch (Exception ex)
            {
                Log.Write("ERROR: " + ex);
                MessageBox.Show(
                    "启动失败：" + ex.Message + "\r\n\r\n请确认已安装 Microsoft Edge WebView2 Runtime。",
                    "萌宠图鉴", MessageBoxButtons.OK, MessageBoxIcon.Error);
            }
        }
    }
}
