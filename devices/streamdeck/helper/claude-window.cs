// Brings the Claude desktop window to the front, at each line "show" that comes in. A program of its own, since the
// plugin's Node cannot; built with the compiler that comes with Windows: see install.ps1.
using System;
using System.Diagnostics;
using System.Runtime.InteropServices;

static class ClaudeWindow
{
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
    [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int how);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
    [DllImport("user32.dll")] static extern void keybd_event(byte key, byte scan, uint flags, UIntPtr extra);

    static IntPtr Window()
    {
        foreach (var p in Process.GetProcessesByName("claude"))
            using (p) { try { if (p.MainWindowHandle != IntPtr.Zero) return p.MainWindowHandle; } catch { } }
        return IntPtr.Zero;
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

    // Ends with the plugin, whose end closes the input.
    static void Main()
    {
        string line;
        while ((line = Console.ReadLine()) != null) if (line == "show") Show();
    }
}
