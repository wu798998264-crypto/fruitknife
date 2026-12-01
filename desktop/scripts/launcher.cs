using System;
using System.Diagnostics;
using System.IO;
using System.Windows.Forms;
class FruitknifeLauncher {
 [STAThread] static void Main() {
  string root=AppDomain.CurrentDomain.BaseDirectory;
  string file=Path.Combine(root,"封面下载版","水果刀封面下载.exe");
  if(!File.Exists(file)){MessageBox.Show("请先完整解压水果刀压缩包，再运行启动程序。","水果刀");return;}
  Process.Start(new ProcessStartInfo(file){WorkingDirectory=Path.GetDirectoryName(file),UseShellExecute=false});
 }
}
