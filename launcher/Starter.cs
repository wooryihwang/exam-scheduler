// 고사시간표.exe — 프로그램 폴더(맨 위)에 두는 바로 실행 파일
// 같은 폴더의 실행파일\고사시간표시스템.exe 를 실행만 한다. (아이콘이 있는 .bat 대신)
// 빌드: build.bat
using System;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Windows.Forms;

[assembly: AssemblyTitle("고사시간표")]
[assembly: AssemblyProduct("고사시간표 시스템 Smart Scheduler")]
[assembly: AssemblyDescription("고사시간표 시스템 바로 실행")]
[assembly: AssemblyVersion("1.0.0.0")]

static class Starter
{
    [STAThread]
    static int Main(string[] args)
    {
        string dir = Path.GetDirectoryName(Assembly.GetExecutingAssembly().Location);
        string exe = Path.Combine(Path.Combine(dir, "실행파일"), "고사시간표시스템.exe");
        if (!File.Exists(exe))
        {
            MessageBox.Show("실행파일\\고사시간표시스템.exe 를 찾을 수 없습니다.\n이 파일과 같은 폴더에 '실행파일' 폴더가 있어야 합니다.",
                "고사시간표", MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 1;
        }
        Process.Start(new ProcessStartInfo(exe) { WorkingDirectory = Path.GetDirectoryName(exe), UseShellExecute = true });
        return 0;
    }
}
