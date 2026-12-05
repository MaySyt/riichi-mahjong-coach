// 日麻教练 · 免安装启动器（离线版 exe）
// 把打包进 exe 的 app.zip 释放到临时目录，用本机 http 服务托管，
// 再用系统自带的 Edge（Chromium）以“应用窗口”模式打开。
// 这样不需要下载 Electron，也能双击即用，localStorage 也能正常持久化。
//
// 注意：这里用 TcpListener 自己写最小 HTTP/1.1 应答，不用 HttpListener——
// HttpListener 在没有 URL ACL 的机器上会对普通用户抛 AccessDenied，双击就白屏。
using System;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Reflection;
using System.Text;
using System.Threading;
using System.Windows.Forms;
using System.IO.Compression;

// 文件属性（右键 → 属性 → 详细信息）里的署名信息，统一只写 MaySyt
[assembly: AssemblyTitle("日麻教练")]
[assembly: AssemblyDescription("离线日麻训练器")]
[assembly: AssemblyProduct("日麻教练")]
[assembly: AssemblyCompany("MaySyt")]
[assembly: AssemblyCopyright("© MaySyt")]
[assembly: AssemblyVersion("1.1.0.0")]
[assembly: AssemblyFileVersion("1.1.0.0")]

internal static class Program
{
    private static string _root;
    private static string _logPath;

    [STAThread]
    private static int Main(string[] args)
    {
        bool serveOnly = args != null && args.Length > 0 && args[0] == "--serve";
        bool selfCheck = args != null && args.Length > 0 && args[0] == "--selfcheck";
        try
        {
            _root = ExtractAssets();
            _logPath = Path.Combine(Path.GetTempPath(), "riichi-mahjong-coach.log");
            int port = ((serveOnly || selfCheck) && args.Length > 1) ? int.Parse(args[1]) : FreePort();
            string prefix = "http://localhost:" + port + "/";

            var listener = new TcpListener(IPAddress.Loopback, port);
            listener.Start();

            var worker = new Thread(() => ServeLoop(listener)) { IsBackground = true };
            worker.Start();

            string url = prefix + "index.html";
            Log("listening " + prefix);

            if (selfCheck)
            {
                // 自检模式：进程内自己发请求验证 200/404、MIME 与文件内容，跑完就退出（CI 友好）
                int bad = 0;
                object[][] cases =
                {
                    new object[] { "/index.html", 200 },
                    new object[] { "/main.js", 200 },
                    new object[] { "/engine/yaku.js", 200 },
                    new object[] { "/tiles/00.png", 200 },
                    new object[] { "/tiles/33.png", 200 },
                    new object[] { "/nope.js", 404 },
                    new object[] { "/../package.json", 404 },
                };
                foreach (object[] c in cases)
                {
                    string path = (string)c[0];
                    int want = (int)c[1];
                    string head;
                    int len = SelfFetch(port, path, out head);
                    int status = 0;
                    int sp = head.IndexOf(' ');
                    if (sp > 0 && head.Length > sp + 4) int.TryParse(head.Substring(sp + 1, 3), out status);
                    string ct = "";
                    foreach (string line in head.Split('\n'))
                        if (line.StartsWith("Content-Type:", StringComparison.OrdinalIgnoreCase)) ct = line.Substring(13).Trim();
                    bool ok = status == want && (want == 404 || len > 100);
                    if (!ok) bad++;
                    Console.WriteLine(string.Format("{0} {1,-20} status={2} bytes={3} {4}", ok ? "PASS" : "FAIL", path, status, len, ct));
                }

                // 内容对版：确认打进 exe 的资源是最新代码（防止拿旧 app.zip 打包）
                bad += ExpectContains(port, "/sim.js", "applyYanagiri");
                bad += ExpectContains(port, "/sim.js", "_tsumoPayMap");
                bad += ExpectContains(port, "/engine/rules.js", "sanmaTsumo");
                bad += ExpectContains(port, "/lessons.js", "燕返");
                listener.Stop();
                Console.WriteLine(bad == 0 ? "selfcheck: 全部通过" : "selfcheck: " + bad + " 项失败");
                return bad == 0 ? 0 : 1;
            }

            if (serveOnly)
            {
                // 调试模式：不开窗口，只把地址写到日志文件，供外部 http 客户端验证资源
                Log("ASSETS=" + _root);
                Log("URL=" + url);
                Thread.Sleep(Timeout.Infinite);
                return 0;
            }

            string edge = FindEdge();

            if (edge == null)
            {
                Process.Start(url);
                MessageBox.Show("已在默认浏览器中打开「日麻教练」。\n\n关闭本对话框即结束本地服务。",
                    "日麻教练", MessageBoxButtons.OK, MessageBoxIcon.Information);
                listener.Stop();
                return 0;
            }

            string profile = Path.Combine(_root, "edge-profile");
            Directory.CreateDirectory(profile);
            var psi = new ProcessStartInfo(edge);
            psi.Arguments = "--app=" + url +
                            " --window-size=1220,900" +
                            " --user-data-dir=\"" + profile + "\"" +
                            " --no-first-run --no-default-browser-check --disable-features=msUndersideButton";
            psi.UseShellExecute = false;

            using (Process p = Process.Start(psi))
            {
                // Edge 关闭后退出；期间一直保持本地服务
                while (p != null && !p.HasExited) Thread.Sleep(300);
            }
            listener.Stop();
            return 0;
        }
        catch (Exception ex)
        {
            Fail("启动失败：" + ex);
            return 1;
        }
    }

    private static void Log(string line)
    {
        try
        {
            File.AppendAllText(_logPath ?? Path.Combine(Path.GetTempPath(), "riichi-mahjong-coach.log"),
                DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss ") + line + Environment.NewLine, Encoding.UTF8);
        }
        catch { }
    }

    private static void Fail(string message)
    {
        Log("ERROR " + message);
        try
        {
            MessageBox.Show(message, "日麻教练", MessageBoxButtons.OK, MessageBoxIcon.Error);
        }
        catch { }
    }

    /* ---------------- 资源解包 ---------------- */

    private static string ExtractAssets()
    {
        Assembly asm = Assembly.GetExecutingAssembly();
        string stamp = asm.GetName().Version.ToString();

        // 读出内嵌的 app.zip：用它的内容哈希做目录名，
        // 这样重新打包后即使版本号没变，也不会继续用 %TEMP% 里的旧资源。
        byte[] data;
        using (Stream s = asm.GetManifestResourceStream("app.zip"))
        {
            if (s == null) throw new InvalidOperationException("exe 内缺少 app.zip 资源");
            using (var ms = new MemoryStream())
            {
                s.CopyTo(ms);
                data = ms.ToArray();
            }
        }
        uint hash = 2166136261;
        foreach (byte b in data) { hash ^= b; hash *= 16777619; }
        string leaf = "riichi-mahjong-coach-" + stamp + "-" + hash.ToString("x8");

        // 依次尝试多个可写目录：只要有一个能写就继续。
        // （有些机器上 %TEMP% 会被安全软件 / 组策略限制成不可写）
        Exception last = null;
        foreach (string baseDir in CandidateBaseDirs())
        {
            try
            {
                string dir = Path.Combine(baseDir, leaf);
                string marker = Path.Combine(dir, "index.html");
                if (File.Exists(marker)) return dir; // 这个版本的资源已经解过

                Directory.CreateDirectory(dir);
                string zipPath = Path.Combine(dir, "app.zip");
                File.WriteAllBytes(zipPath, data);
                using (ZipArchive zip = ZipFile.OpenRead(zipPath))
                {
                    foreach (ZipArchiveEntry e in zip.Entries)
                    {
                        string target = Path.GetFullPath(Path.Combine(dir, e.FullName.Replace('/', Path.DirectorySeparatorChar)));
                        if (!target.StartsWith(dir, StringComparison.OrdinalIgnoreCase)) continue; // 防目录穿越
                        if (e.FullName.EndsWith("/")) { Directory.CreateDirectory(target); continue; }
                        Directory.CreateDirectory(Path.GetDirectoryName(target));
                        e.ExtractToFile(target, true);
                    }
                }
                File.Delete(zipPath);
                return dir;
            }
            catch (Exception ex)
            {
                last = ex;
                Log("解包到 " + baseDir + " 失败：" + ex.Message);
            }
        }
        throw new InvalidOperationException(
            "找不到可写的解包目录（已尝试：临时目录、本地应用数据、程序所在目录）。"
            + "可以用环境变量 RIICHI_ASSET_DIR 指定一个可写目录。", last);
    }

    /** 候选解包根目录（按优先级） */
    private static string[] CandidateBaseDirs()
    {
        var list = new System.Collections.Generic.List<string>();
        string env = Environment.GetEnvironmentVariable("RIICHI_ASSET_DIR");
        if (!string.IsNullOrEmpty(env)) list.Add(env);
        try { list.Add(Path.GetTempPath()); } catch { }
        try
        {
            list.Add(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "RiichiMahjongCoach"));
        }
        catch { }
        try { list.Add(Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "data")); } catch { }
        return list.ToArray();
    }

    /* ---------------- 本地服务 ---------------- */

    private static void ServeLoop(TcpListener listener)
    {
        while (true)
        {
            TcpClient client;
            try { client = listener.AcceptTcpClient(); }
            catch { return; }

            ThreadPool.QueueUserWorkItem(_ =>
            {
                try { Handle(client); }
                catch (Exception ex) { Log("request failed: " + ex.Message); }
                finally { try { client.Close(); } catch { } }
            });
        }
    }

    private static void Handle(TcpClient client)
    {
        client.ReceiveTimeout = 5000;
        using (NetworkStream ns = client.GetStream())
        {
            // 读请求头（够一次读就行：请求头很小，浏览器不会分片发送 GET 头）
            var buf = new byte[8192];
            int got = 0;
            var sb = new StringBuilder();
            while (got < buf.Length)
            {
                int n = ns.Read(buf, got, buf.Length - got);
                if (n <= 0) break;
                got += n;
                sb.Append(Encoding.ASCII.GetString(buf, 0, n));
                if (sb.ToString().IndexOf("\r\n\r\n", StringComparison.Ordinal) >= 0) break;
            }

            string request = sb.ToString();
            string path = "/";
            int sp1 = request.IndexOf(' ');
            if (sp1 > 0)
            {
                int sp2 = request.IndexOf(' ', sp1 + 1);
                if (sp2 > sp1) path = request.Substring(sp1 + 1, sp2 - sp1 - 1);
            }
            int qm = path.IndexOf('?');
            if (qm >= 0) path = path.Substring(0, qm);
            if (path.Length == 0 || path == "/") path = "/index.html";

            string rel;
            try { rel = Uri.UnescapeDataString(path).TrimStart('/'); }
            catch { rel = ""; }
            string full = Path.GetFullPath(Path.Combine(_root, rel.Replace('/', Path.DirectorySeparatorChar)));

            byte[] body;
            string status;
            string ctype;
            if (rel.Length == 0 || !full.StartsWith(_root, StringComparison.OrdinalIgnoreCase) || !File.Exists(full))
            {
                body = Encoding.UTF8.GetBytes("404 " + rel);
                status = "404 Not Found";
                ctype = "text/plain; charset=utf-8";
            }
            else
            {
                body = File.ReadAllBytes(full);
                status = "200 OK";
                ctype = MimeOf(full);
            }

            string head = "HTTP/1.1 " + status + "\r\n" +
                          "Content-Type: " + ctype + "\r\n" +
                          "Content-Length: " + body.Length + "\r\n" +
                          "Cache-Control: no-cache\r\n" +
                          "Connection: close\r\n\r\n";
            byte[] headBytes = Encoding.ASCII.GetBytes(head);
            ns.Write(headBytes, 0, headBytes.Length);
            ns.Write(body, 0, body.Length);
            ns.Flush();
        }
    }

    private static string MimeOf(string path)
    {
        switch (Path.GetExtension(path).ToLowerInvariant())
        {
            case ".html": return "text/html; charset=utf-8";
            case ".js":
            case ".mjs": return "application/javascript; charset=utf-8";
            case ".css": return "text/css; charset=utf-8";
            case ".json": return "application/json; charset=utf-8";
            case ".png": return "image/png";
            case ".svg": return "image/svg+xml";
            case ".txt": return "text/plain; charset=utf-8";
            default: return "application/octet-stream";
        }
    }

    /* ---------------- 工具 ---------------- */

    /// <summary>自检用：进程内发一个 GET，返回 body 长度，head 里带状态行与头。</summary>
    private static int ExpectContains(int port, string path, string needle)
    {
        string head;
        string body = SelfFetchText(port, path, out head);
        bool ok = body != null && body.Contains(needle);
        Console.WriteLine(string.Format("{0} {1,-20} contains \"{2}\"", ok ? "PASS" : "FAIL", path, needle));
        return ok ? 0 : 1;
    }

    private static string SelfFetchText(int port, string path, out string head)
    {
        head = "";
        using (var c = new TcpClient())
        {
            c.Connect(IPAddress.Loopback, port);
            using (NetworkStream ns = c.GetStream())
            {
                byte[] req = Encoding.ASCII.GetBytes("GET " + path + " HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n");
                ns.Write(req, 0, req.Length);
                ns.Flush();
                var ms = new MemoryStream();
                var buf = new byte[8192];
                int n;
                while ((n = ns.Read(buf, 0, buf.Length)) > 0) ms.Write(buf, 0, n);
                byte[] all = ms.ToArray();
                int split = IndexOfHeaderEnd(all);
                int headLen = split < 0 ? all.Length : split + 4;
                head = Encoding.ASCII.GetString(all, 0, headLen);
                return Encoding.UTF8.GetString(all, headLen, all.Length - headLen);
            }
        }
    }

    private static int SelfFetch(int port, string path, out string head)
    {
        head = "";
        using (var c = new TcpClient())
        {
            c.Connect(IPAddress.Loopback, port);
            using (NetworkStream ns = c.GetStream())
            {
                byte[] req = Encoding.ASCII.GetBytes("GET " + path + " HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n");
                ns.Write(req, 0, req.Length);
                ns.Flush();

                var ms = new MemoryStream();
                var buf = new byte[8192];
                int n;
                while ((n = ns.Read(buf, 0, buf.Length)) > 0) ms.Write(buf, 0, n);
                byte[] all = ms.ToArray();
                int split = IndexOfHeaderEnd(all);
                int headLen = split < 0 ? all.Length : split + 4;
                head = Encoding.ASCII.GetString(all, 0, headLen);
                return Math.Max(0, all.Length - headLen);
            }
        }
    }

    private static int IndexOfHeaderEnd(byte[] data)
    {
        for (int i = 0; i + 3 < data.Length; i++)
            if (data[i] == 13 && data[i + 1] == 10 && data[i + 2] == 13 && data[i + 3] == 10) return i;
        return -1;
    }

    private static int FreePort()
    {
        var l = new TcpListener(IPAddress.Loopback, 0);
        l.Start();
        int port = ((IPEndPoint)l.LocalEndpoint).Port;
        l.Stop();
        return port;
    }

    private static string FindEdge()
    {
        string[] candidates =
        {
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86), @"Microsoft\Edge\Application\msedge.exe"),
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), @"Microsoft\Edge\Application\msedge.exe"),
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), @"Microsoft\Edge\Application\msedge.exe")
        };
        foreach (string c in candidates) if (File.Exists(c)) return c;
        return null;
    }
}
