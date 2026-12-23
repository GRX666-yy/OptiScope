using System;
using System.IO;
using System.Text;
using System.Diagnostics;
using System.Web.Script.Serialization;
using System.Collections.Generic;
using System.Drawing;
using System.Threading.Tasks;
using System.Windows.Forms;
using System.Runtime.InteropServices;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

[assembly: System.Reflection.AssemblyTitle("OptiScope")]
[assembly: System.Reflection.AssemblyProduct("OptiScope")]
[assembly: System.Reflection.AssemblyVersion("1.6.0.0")]

sealed partial class OptiScope : Form {
    // The kernel closes the job handle even if the UI crashes. This terminates
    // only the Python process tree belonging to this window.
    [DllImport("kernel32.dll", SetLastError=true)] static extern IntPtr CreateJobObject(IntPtr a, string n);
    [DllImport("kernel32.dll", SetLastError=true)] static extern bool SetInformationJobObject(IntPtr job, int type, IntPtr info, uint size);
    [DllImport("kernel32.dll", SetLastError=true)] static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);
    [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
    [DllImport("user32.dll")] static extern bool SetProcessDPIAware();

    readonly string home = AppDomain.CurrentDomain.BaseDirectory;
    string dataFolder;
    readonly WebView2 view = new WebView2();
    readonly Label splash = new Label();
    readonly bool test;
    readonly StringBuilder errors = new StringBuilder();
    IntPtr job;
    Process server;
    bool closing;
    int result = 1;

    OptiScope(bool selfTest) {
        test = selfTest;
        if (!test) result=0;
        Text = "OptiScope  ·  本机求解工作台";
        Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        StartPosition = FormStartPosition.CenterScreen;
        Size = new Size(1340,880);
        MinimumSize = new Size(860,610);
        WindowState = FormWindowState.Maximized;
        BackColor = Color.FromArgb(16,29,52);
        splash.BackColor = BackColor;
        splash.ForeColor = Color.FromArgb(137,231,220);
        splash.Font = new Font("Microsoft YaHei UI",16);
        splash.TextAlign = ContentAlignment.MiddleCenter;
        splash.Text = "OptiScope\r\n\r\n正在连接本机求解器…";
        splash.Dock = view.Dock = DockStyle.Fill;
        Controls.Add(view);
        Controls.Add(splash);
        splash.BringToFront();
        Shown += Start;
        FormClosing += (s,e) => { closing=true; Stop(); };
    }

    void Stop() {
        if (job!=IntPtr.Zero) { CloseHandle(job); job=IntPtr.Zero; }
        if (server!=null) {
            try { if(!server.HasExited) server.Kill(); } catch(InvalidOperationException) {}
            server.Dispose();
            server=null;
        }
    }

    void Bind(Process p) {
        if(job!=IntPtr.Zero) {
            if(!AssignProcessToJobObject(job,p.Handle))
                throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error());
            return;
        }
        job = CreateJobObject(IntPtr.Zero,null);
        // JOBOBJECT_EXTENDED_LIMIT_INFORMATION x64, BasicLimitInformation.LimitFlags
        var data = new byte[144];
        BitConverter.GetBytes(0x2000).CopyTo(data,16);
        var ptr = Marshal.AllocHGlobal(data.Length);
        try {
            Marshal.Copy(data,0,ptr,data.Length);
            if(job==IntPtr.Zero || !SetInformationJobObject(job,9,ptr,(uint)data.Length) ||
                !AssignProcessToJobObject(job,p.Handle))
                throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error());
        } finally { Marshal.FreeHGlobal(ptr); }
    }

    async Task<string> StartServer() {
        string workspace = Path.Combine(home,"workspace.txt");
        bool local = File.Exists(workspace);
        var app = local ? Path.GetFullPath(Path.Combine(home,File.ReadAllText(workspace).Trim())) : Path.Combine(home,"app");
        var python = local ? Path.Combine(app,@".venv\Scripts\python.exe") : Path.Combine(home,@"runtime\python.exe");
        updaterPython=python;
        appFolder=app;
        var setting = Path.Combine(Origin,"python-path.txt");
        if (File.Exists(setting)) python = File.ReadAllText(setting).Trim().Trim('"');
        if (!Path.IsPathRooted(python) || !File.Exists(python) || !File.Exists(Path.Combine(app,"app.py")))
            throw new Exception("未找到计算环境。请完整解压程序，并检查 python-path.txt。");
        var start = new ProcessStartInfo(python, "-B -u app.py --desktop");
        start.UseShellExecute=false;
        start.CreateNoWindow=true;
        start.WorkingDirectory=app;
        start.RedirectStandardOutput=start.RedirectStandardError=true;
        start.RedirectStandardInput=true;
        start.StandardErrorEncoding=Encoding.UTF8;
        start.EnvironmentVariables.Remove("PYTHONHOME");
        start.EnvironmentVariables.Remove("PYTHONPATH");
        start.EnvironmentVariables["PYTHONUTF8"]="1";
        var data = Path.GetFullPath(Path.Combine(Origin,@"..\..\.local-data"));
        dataFolder = Directory.Exists(data) &&
            File.Exists(Path.Combine(data,@"..\desktop\build.py")) ? data :
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"OptiScope");
        start.EnvironmentVariables["OPTISCOPE_DESKTOP_DATA"]=dataFolder;
        start.EnvironmentVariables.Remove("OPTISCOPE_BASE_APP");
        if(Side) {
            string original=Path.Combine(Origin,"workspace.txt");
            start.EnvironmentVariables["OPTISCOPE_BASE_APP"]=File.Exists(original)
                ? Path.GetFullPath(Path.Combine(Origin,File.ReadAllText(original).Trim())) : Path.Combine(Origin,"app");
        }
        if(receive!=null)start.EnvironmentVariables["OPTISCOPE_RESTORING"]="1";
        else start.EnvironmentVariables.Remove("OPTISCOPE_RESTORING");
        server = Process.Start(start);
        Bind(server);
        server.ErrorDataReceived += (s,e) => {
            lock(errors) if(e.Data!=null && errors.Length<3000) errors.AppendLine(e.Data);
        };
        server.BeginErrorReadLine();
        var ready=server.StandardOutput.ReadLineAsync();
        if (await Task.WhenAny(ready,Task.Delay(20000))!=ready) throw new Exception("本机计算进程启动超时。");
        string url=await ready;
        Uri uri;
        if(!Uri.TryCreate(url,UriKind.Absolute,out uri) || uri.Scheme!="http" || uri.Host!="127.0.0.1" || uri.Port<=0)
            throw new Exception("本机求解环境启动失败。请检查 Python 和依赖。");
        server.SynchronizingObject=this;
        server.Exited += (s,e) => { if(!closing) Fail("计算进程已退出，请重启工作台。"); };
        server.EnableRaisingEvents=true;
        return url;
    }

    void Fail(string message) {
        if(closing)return;
        result=1;
        lock(errors) message += "\r\n"+errors.ToString();
        if(receive!=null){Close();return;}
        if(test) File.WriteAllText(Path.Combine(home,"self-test.txt"),"FAIL "+message);
        else MessageBox.Show(this,message,"OptiScope",MessageBoxButtons.OK,MessageBoxIcon.Error);
        Close();
    }

    async void Start(object sender,EventArgs args) {
        try {
            var url=await StartServer();
            if(closing)return;
            var folder=Path.Combine(dataFolder,"View");
            var env=await CoreWebView2Environment.CreateAsync(null,folder);
            await view.EnsureCoreWebView2Async(env);
            var core=view.CoreWebView2;
            core.Settings.IsStatusBarEnabled=false;
            core.Settings.AreDevToolsEnabled=false;
            core.Settings.IsWebMessageEnabled=true;
            core.WebMessageReceived += (s,e) => { if(e.Source==url && !closing) Bridge(core,e.WebMessageAsJson); };
            core.Settings.AreHostObjectsAllowed=false;
            core.Settings.IsPasswordAutosaveEnabled=false;
            core.Settings.IsGeneralAutofillEnabled=false;
            core.NewWindowRequested += (s,e) => {
                e.Handled=true;
                const string releases="https://github.com/GRX666-yy/OptiScope/releases/latest";
                if(e.IsUserInitiated && e.Uri==releases && core.Source==url) {
                    try { Process.Start(new ProcessStartInfo(releases){UseShellExecute=true}); }
                    catch(Exception) { MessageBox.Show(this,releases,"请在浏览器打开"); }
                }
            };
            core.NavigationStarting += (s,e) => { if(e.Uri!=url) e.Cancel=true; };
            core.PermissionRequested += (s,e) => {e.State=CoreWebView2PermissionState.Deny;};
            core.DownloadStarting += (s,e) => {
                var deferral=e.GetDeferral();
                BeginInvoke(new Action(() => {
                    try {
                        using(var dialog=new SaveFileDialog()){
                            dialog.FileName=Path.GetFileName(e.ResultFilePath);
                            dialog.Title="保存求解数据";
                            if(dialog.ShowDialog(this)==DialogResult.OK) { e.ResultFilePath=dialog.FileName; e.Handled=true; }
                            else e.Cancel=true;
                        }
                    } finally { deferral.Complete(); }
                }));
            };
            core.NavigationCompleted += (s,e) => {
                if(e.IsSuccess) {if(receive==null){splash.Hide();view.Focus();}}
                else if(e.WebErrorStatus!=CoreWebView2WebErrorStatus.OperationCanceled) Fail("工作台加载失败 "+e.WebErrorStatus);
            };
            core.Navigate(url);
            if (test) await SelfTest(core,url);
        } catch(WebView2RuntimeNotFoundException) {
            Fail("请先安装 Microsoft Edge WebView2 Runtime，再重新打开工作台。");
        } catch(Exception e) { Fail(e.Message); }
    }

    bool managing;
    async void Bridge(CoreWebView2 core,string message) {
        var json=new JavaScriptSerializer();
        object id=null;
        bool own=false;
        try {
            var req=json.Deserialize<Dictionary<string,object>>(message);
            id=req["id"];
            string action=(string)req["action"];
            if(action=="upgrade"){
                await Upgrade(core,(string)req["target"]);
                return;
            }
            if(action=="resume" && receive!=null){await Resume(core);return;}
            if(upgrading || managing)throw new Exception("正在处理另一项配置，请稍后再试。");
            managing=own=true;
            if(action=="pick") {
                using(var picker=new OpenFileDialog()){
                    picker.Title="选择本机可信的求解器程序";
                    picker.Filter="求解器文件 (*.exe;*.py)|*.exe;*.py|可执行程序 (*.exe)|*.exe|Python 脚本 (*.py)|*.py";
                    var file=picker.ShowDialog(this)==DialogResult.OK?picker.FileName:"";
                    core.PostWebMessageAsJson(json.Serialize(new {id=id,data=file}));
                }
                return;
            }
            if(action=="save" || action=="test") {
                var p=(Dictionary<string,object>)req["profile"];
                string details="程序  "+p["path"]+"\r\n";
                if(!String.IsNullOrEmpty((string)p["python"])) details+="解释器  "+p["python"]+"\r\n";
                if((string)p["kind"]=="files" || (string)p["kind"]=="stdio") details+="参数  "+json.Serialize(p["args"])+"\r\n";
                details+="\r\n"+(action=="test"?"立即运行此程序处理内置试算数据。":"保存并允许此程序处理提交给它的模型。")+"只应使用可信文件。";
                if(MessageBox.Show(this,details,"OptiScope · 本机程序",MessageBoxButtons.OKCancel,MessageBoxIcon.Information)!=DialogResult.OK)
                    throw new Exception("已取消。");
            }
            await server.StandardInput.WriteLineAsync(Convert.ToBase64String(Encoding.UTF8.GetBytes(message)));
            string response=await server.StandardOutput.ReadLineAsync();
            if(!closing && response!=null)core.PostWebMessageAsJson(response);
        } catch(Exception ex) {
            if(!closing) core.PostWebMessageAsJson(json.Serialize(new {id=id,error=ex.Message}));
        } finally { if(own) managing=false; }
    }

    async Task<string> WaitResult(CoreWebView2 core) {
        for (int i=0;i<240;i++) {
            await Task.Delay(250);
            var state=await core.ExecuteScriptAsync(@"(function(){
              if(!document.getElementById('result'))return '';
              if(!$('error').hidden)return 'ERROR '+$('error').textContent;
              if($('run').disabled||$('result').hidden||!$('graph').childElementCount)return '';
              return [result.engine,result.status,result.events.at(-1).v,$('sample').options.length,$('graph').childElementCount].join('|')
            })()");
            if(state!=null && state!="null" && state!="\"\"") {
                if(state.Contains("ERROR"))throw new Exception(state);
                return state;
            }
        }
        throw new Exception("工作台测试超时");
    }

    async Task SelfTest(CoreWebView2 core,string url) {
        var log=url+"\r\n"+await WaitResult(core);
        await core.ExecuteScriptAsync("$('hubOpen').click()");
        string hub=null;
        for(int i=0;i<100;i++){
            await Task.Delay(100);
            hub=await core.ExecuteScriptAsync(@"(function(){
                if(!$('hub').open || $('hub').hasAttribute('aria-busy'))return '';
                if(!$('hubNote').hidden)return 'ERROR '+$('hubNote').textContent;
                let n=$('hubDetected').querySelectorAll('.hubRow').length;
                $('hubAdd').click();
                let ok=!$('hubEdit').hidden && $('hubArgs').value.includes('{input}');
                $('hubBack').click();$('hub').close();
                return (ok?'Hub OK ':'ERROR ')+n
            })()");
            if(hub.Contains("Hub OK")||hub.Contains("ERROR"))break;
        }
        if(!hub.Contains("Hub OK"))throw new Exception("求解器管理连接失败 "+hub);
        log+="\r\n"+hub;
        foreach(var type in new []{"linear","assignment","jobshop","maxflow"}) {
            await core.ExecuteScriptAsync("$('sample').value=Object.keys(examples).find(n=>examples[n].type==='"+type+"');choose()");
            string report=await WaitResult(core);
            log+="\r\n"+report;
            string value=type=="linear"?"20":type=="assignment"?"265":type=="jobshop"?"12":"21";
            if(!report.Contains("|"+value+"|")) throw new Exception(log);
        }
        await core.ExecuteScriptAsync("$('sample').value=Object.keys(examples).find(n=>examples[n].preferred_engine==='alp');choose()");
        string native=await WaitResult(core);
        if(!native.Contains("ALP-AWB3|可行|"))throw new Exception(native);
        log+="\r\n"+native;
        File.WriteAllText(Path.Combine(home,"self-test.txt"),"OK "+log);
        result=0;
        Close();
    }

    [STAThread] static int Main(string[] args) {
        if(RedirectToUpdate(args))return 0;
        if(Side && args.Length==1 && System.Text.RegularExpressions.Regex.IsMatch(args[0],@"\A--receive=OptiScope-[0-9a-f]{32}\z"))
            receive=args[0].Substring(10);
        SetProcessDPIAware();
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        using(var form=new OptiScope(Array.IndexOf(args,"--self-test")>=0)) {
            try { Application.Run(form); return form.result; }
            finally { form.Stop(); }
        }
    }
}
