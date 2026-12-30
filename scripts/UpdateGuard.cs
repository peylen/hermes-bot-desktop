// Runs from the private transaction directory so NSIS can replace the app.
using System;
using System.Diagnostics;
using System.IO;
using System.Security.Cryptography;
using System.Threading;

class UpdateGuard {
    static string Dir = AppDomain.CurrentDomain.BaseDirectory;
    static string Local(string file) { return Path.Combine(Dir, file); }

    static bool Install(string file, string digest) {
        try {
            var path = Local(file);
            using (var stream = File.Open(path, FileMode.Open, FileAccess.Read, FileShare.Read))
            using (var hash = SHA256.Create()) {
                var actual = BitConverter.ToString(hash.ComputeHash(stream)).Replace("-", "");
                if (!String.Equals(actual, digest, StringComparison.OrdinalIgnoreCase)) return false;
                using (var job = Process.Start(new ProcessStartInfo(path, "/S --updated") {
                    UseShellExecute = false, WorkingDirectory = Dir
                })) {
                    // Never start another installer while this one still owns the installation.
                    job.WaitForExit();
                    return job.ExitCode == 0;
                }
            }
        } catch { return false; }
    }

    static bool StartAndVerify(string exe, string token, string version) {
        Process app = null;
        try {
            var launch = new ProcessStartInfo(exe) {
                UseShellExecute = false, WorkingDirectory = Path.GetDirectoryName(exe)
            };
            launch.EnvironmentVariables["HERMES_BOOT_CHALLENGE"] = token;
            app = Process.Start(launch);
            var marker = Local("boot.ok");
            for (int i = 0; i < 240; i++) {
                if (app.WaitForExit(250)) return false;
                if (File.Exists(marker) && File.ReadAllText(marker) == token + ":" + version)
                    return !app.WaitForExit(7000);
            }
        } catch { }
        if (app != null && !app.HasExited) { app.Kill(); app.WaitForExit(); }
        return false;
    }

    static int Main(string[] args) {
        if (args.Length != 6) return 2;
        try {
            using (var current = Process.GetProcessById(Int32.Parse(args[0]))) {
                File.WriteAllText(Local("armed"), args[4]);
                if (!current.WaitForExit(60000)) return 3;
            }
            var target = args[1];
            // A failed preflight must leave the old installation untouched.
            if (!File.Exists(Local("restore.exe"))) return 4;
            if (Install("next.exe", args[2]) && StartAndVerify(target, args[4], args[5])) {
                File.WriteAllText(Local("result"), "success");
                return 0;
            }
            bool restored = Install("restore.exe", args[3]);
            File.WriteAllText(Local("result"), restored ? "rollback" : "recovery-failed");
            if (File.Exists(target)) Process.Start(new ProcessStartInfo(target) {
                UseShellExecute = false, WorkingDirectory = Path.GetDirectoryName(target)
            });
            return restored ? 1 : 5;
        } catch { return 6; }
    }
}
