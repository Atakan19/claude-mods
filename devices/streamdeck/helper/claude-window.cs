// Sees and presses the buttons of a permission dialog in the Claude desktop window, over UI Automation. The
// chats of this computer are answered through files; this is for the ones that run in the cloud.
//   out: a line of JSON, the names of the dialog's buttons, each time they change
//   in:  "click <name>" presses that button, "show" brings the window to the front
// Built with the compiler that comes with Windows: see install.ps1.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Windows.Automation;

static class ClaudeWindow
{
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
    [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int how);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
    [DllImport("user32.dll")] static extern void keybd_event(byte key, byte scan, uint flags, UIntPtr extra);

    // A dialog is there only where one of its buttons allows and another one refuses.
    static readonly Regex Yes = new Regex(@"^(Allow|Always allow|Approve|Yes\b|Erlauben|Einmal erlauben|Immer erlauben|Zulassen|Genehmigen|Ja\b)", RegexOptions.IgnoreCase);
    static readonly Regex No = new Regex(@"^(Deny|Reject|Decline|Don.t allow|No\b|Ablehnen|Nicht (erlauben|zulassen)|Nein\b)", RegexOptions.IgnoreCase);
    const int MaxName = 60;

    static readonly object Gate = new object();

    static IntPtr Window()
    {
        foreach (var p in Process.GetProcessesByName("claude"))
            using (p) { try { if (p.MainWindowHandle != IntPtr.Zero) return p.MainWindowHandle; } catch { } }
        return IntPtr.Zero;
    }

    static List<AutomationElement> Dialog(IntPtr window)
    {
        var request = new CacheRequest();
        request.Add(AutomationElement.NameProperty);
        request.Add(AutomationElement.IsOffscreenProperty);
        request.Add(AutomationElement.IsEnabledProperty);
        AutomationElementCollection all;
        using (request.Activate())
            all = AutomationElement.FromHandle(window).FindAll(TreeScope.Descendants, new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Button));
        var hits = all.Cast<AutomationElement>().Where(b => !b.Cached.IsOffscreen && b.Cached.IsEnabled && b.Cached.Name.Length <= MaxName && (Yes.IsMatch(b.Cached.Name) || No.IsMatch(b.Cached.Name))).ToList();
        bool isDialog = hits.Any(b => Yes.IsMatch(b.Cached.Name)) && hits.Any(b => No.IsMatch(b.Cached.Name));
        // Two of the same name are two dialogs: which one a press would answer is not certain.
        return isDialog && hits.Select(b => b.Cached.Name).Distinct().Count() == hits.Count ? hits : new List<AutomationElement>();
    }

    static string Json(IEnumerable<string> names)
    {
        var s = new StringBuilder("[");
        foreach (var name in names)
        {
            if (s.Length > 1) s.Append(',');
            s.Append('"');
            foreach (char c in name) s.Append(c == '"' || c == '\\' ? "\\" + c : c < ' ' || c > '~' ? "\\u" + ((int)c).ToString("x4") : c.ToString());
            s.Append('"');
        }
        return s.Append(']').ToString();
    }

    static void Show()
    {
        IntPtr h = Window();
        if (h == IntPtr.Zero) return;
        if (IsIconic(h)) ShowWindow(h, 9);
        // Windows lets a program take the front only after some input of its own: a tap on an unused key.
        keybd_event(0x87, 0, 0, UIntPtr.Zero);
        keybd_event(0x87, 0, 2, UIntPtr.Zero);
        SetForegroundWindow(h);
    }

    static void Click(string name)
    {
        IntPtr h = Window();
        if (h == IntPtr.Zero) return;
        var button = Dialog(h).FirstOrDefault(b => b.Cached.Name == name);
        object pattern;
        if (button != null && button.TryGetCurrentPattern(InvokePattern.Pattern, out pattern)) ((InvokePattern)pattern).Invoke();
    }

    static void Listen()
    {
        var input = new System.IO.StreamReader(Console.OpenStandardInput(), new UTF8Encoding(false));
        string line;
        while ((line = input.ReadLine()) != null)
        {
            try
            {
                lock (Gate)
                {
                    if (line == "show") Show();
                    else if (line.StartsWith("click ")) Click(line.Substring(6));
                }
            }
            catch { }
        }
        // The plugin is gone.
        Environment.Exit(0);
    }

    static void Main(string[] args)
    {
        if (args.Length > 0 && args[0] == "once")
        {
            var watch = Stopwatch.StartNew();
            IntPtr w = Window();
            Console.WriteLine(w == IntPtr.Zero ? "no window" : Json(Dialog(w).Select(b => b.Cached.Name)) + " in " + watch.ElapsedMilliseconds + " ms");
            return;
        }
        new Thread(Listen) { IsBackground = true }.Start();
        string last = "[]";
        while (true)
        {
            int pause = 3000;
            try
            {
                IntPtr h = Window();
                var watch = Stopwatch.StartNew();
                string now;
                lock (Gate) now = h == IntPtr.Zero || IsIconic(h) ? "[]" : Json(Dialog(h).Select(b => b.Cached.Name));
                if (now != last) { Console.WriteLine(now); Console.Out.Flush(); last = now; }
                // Looks often while the window is in front, and never spends more than a tenth of the time on it.
                pause = Math.Max(h != IntPtr.Zero && h == GetForegroundWindow() ? 800 : 2500, (int)watch.ElapsedMilliseconds * 9);
            }
            catch { }
            Thread.Sleep(pause);
        }
    }
}
