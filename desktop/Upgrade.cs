using System;
using System.IO;
using System.IO.MemoryMappedFiles;
using System.Text;
using System.Threading;
using System.Diagnostics;
using System.Reflection;
using System.Security.Cryptography;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using Microsoft.Web.WebView2.Core;

sealed partial class OptiScope {
    static readonly string Physical=Path.GetFullPath(AppDomain.CurrentDomain.BaseDirectory).TrimEnd('\\');
    static readonly Regex Slot=new Regex(@"\A[0-9a-f]{16}\z");
    static readonly Regex Ver=new Regex(@"\A[0-9]{1,6}\.[0-9]{1,6}\.[0-9]{1,6}\z");
    static readonly bool Side=Slot.IsMatch(Path.GetFileName(Physical)) &&
        Path.GetFileName(Path.GetDirectoryName(Physical))==".osv";
    static readonly string Origin=Side?Path.GetDirectoryName(Path.GetDirectoryName(Physical)):Physical;
    static readonly string Store=Path.Combine(Origin,".osv");
    static readonly string Pointer=Path.Combine(Store,"active.txt");
    static string receive;
    string updaterPython,appFolder;
    bool upgrading;

    static string Digest(string path) {
        using(var file=File.OpenRead(path))
        using(var hash=SHA256.Create())
            return BitConverter.ToString(hash.ComputeHash(file)).Replace("-","").ToLowerInvariant();
    }
    static bool Linked(string path) {
        return (File.GetAttributes(path)&FileAttributes.ReparsePoint)!=0;
    }
    static string SlotExe(string id) {
        if(!Slot.IsMatch(id) || Linked(Store)) throw new IOException();
        string dir=Path.Combine(Store,id);
        string exe=Path.Combine(dir,"OptiScope.exe");
        if(Linked(dir)||Linked(exe))throw new IOException();
        return exe;
    }
    static Process Launch(string exe,string args) {
        return Process.Start(new ProcessStartInfo(exe,args){
            UseShellExecute=false,WorkingDirectory=Path.GetDirectoryName(exe)
        });
    }
    static bool RedirectToUpdate(string[] args) {
        if(Side || !File.Exists(Pointer) || Array.IndexOf(args,"--original")>=0 ||
                Array.IndexOf(args,"--self-test")>=0)return false;
        try {
            string[] row=File.ReadAllLines(Pointer);
            if(row.Length!=3 || !Ver.IsMatch(row[1]))return false;
            string exe=SlotExe(row[0]);
            Version next=AssemblyName.GetAssemblyName(exe).Version;
            if(next.ToString(3)!=row[1] || next<=Assembly.GetExecutingAssembly().GetName().Version ||
                    Digest(exe)!=row[2])return false;
            using(Process p=Launch(exe,""))return p!=null;
        } catch(Exception){return false;}
    }
    static void Activate(string id,string target,string digest) {
        string pending=Path.Combine(Store,id+".tmp");
        using(var f=new FileStream(pending,FileMode.CreateNew,FileAccess.Write)) {
            byte[] bytes=Encoding.ASCII.GetBytes(id+"\n"+target+"\n"+digest);
            f.Write(bytes,0,bytes.Length);
            f.Flush(true);
        }
        if(File.Exists(Pointer))File.Replace(pending,Pointer,null);
        else File.Move(pending,Pointer);
    }
    void SendUpdate(CoreWebView2 core,string text,int percent) {
        if(!closing)core.PostWebMessageAsJson(new JavaScriptSerializer().Serialize(
            new {kind="upgrade",text=text,percent=percent}));
    }
    async Task PrepareUpdate(CoreWebView2 core,string target,string path) {
        var start=new ProcessStartInfo(updaterPython,"-B -u upgrade.py "+target+" \""+path+"\"");
        start.UseShellExecute=false;
        start.CreateNoWindow=true;
        start.WorkingDirectory=appFolder;
        start.RedirectStandardOutput=true;
        start.EnvironmentVariables.Remove("PYTHONPATH");
        start.EnvironmentVariables.Remove("PYTHONHOME");
        start.EnvironmentVariables["PYTHONUTF8"]="1";
        string failure="更新准备失败，请检查网络、磁盘空间和目录权限。";
        using(var p=Process.Start(start)) {
            try {
                Bind(p);
                var json=new JavaScriptSerializer();
                string line;
                while((line=await p.StandardOutput.ReadLineAsync())!=null){
                    var data=json.Deserialize<System.Collections.Generic.Dictionary<string,object>>(line);
                    int n=(int)data["percent"];
                    if(n<0)failure=(string)data["text"];
                    else SendUpdate(core,(string)data["text"],n);
                }
                await Task.Run(()=>p.WaitForExit());
                if(p.ExitCode!=0)throw new InvalidOperationException(failure);
            } catch { if(!p.HasExited)p.Kill(); throw; }
        }
    }
    // Pass the open workbench in memory. No models or results go to the release server.
    async Task Trial(CoreWebView2 core,string slot,string target) {
        string exe=SlotExe(slot);
        if(AssemblyName.GetAssemblyName(exe).Version.ToString(3)!=target)
            throw new InvalidOperationException("启动程序版本与目标版本不匹配。");
        string digest=Digest(exe);
        string state=await core.ExecuteScriptAsync("window.upgradeSnapshot()");
        if(String.IsNullOrEmpty(state)||!state.StartsWith("{")||state.Length>64000000)
            throw new InvalidOperationException("当前工作台无法安全转移，请先导出数据，重新打开后再更新。");
        byte[] bytes=Encoding.UTF8.GetBytes(state);
        string key="OptiScope-"+Guid.NewGuid().ToString("N");
        using(var map=MemoryMappedFile.CreateNew(key,bytes.Length+4))
        using(var ready=new EventWaitHandle(false,EventResetMode.ManualReset,key+"-ready"))
        using(var accept=new EventWaitHandle(false,EventResetMode.ManualReset,key+"-accept")) {
            using(var writer=map.CreateViewAccessor()) {
                writer.Write(0,bytes.Length);
                writer.WriteArray(4,bytes,0,bytes.Length);
            }
            using(var trial=Launch(exe,"--receive="+key)){
                bool committed=false;
                try{
                    for(int i=0;i<450;i++){
                        if(closing||trial.HasExited)break;
                        if(ready.WaitOne(0)){
                            Activate(slot,target,digest);
                            committed=true;
                            accept.Set();
                            return;
                        }
                        await Task.Delay(100);
                    }
                    throw new InvalidOperationException("新版未能恢复工作台，已保留当前版本。");
                }finally {
                    if(!committed && !trial.HasExited)trial.Kill();
                }
            }
        }
    }
    async Task Upgrade(CoreWebView2 core,string target) {
        if(upgrading || managing || receive!=null || !Ver.IsMatch(target)) {
            SendUpdate(core,"当前有其他操作，请稍后重试。",-1);
            return;
        }
        upgrading=true;
        try {
            if(new Version(target)<=new Version(Assembly.GetExecutingAssembly().GetName().Version.ToString(3)))
                throw new InvalidOperationException("请重新检查最新版本。");
            Directory.CreateDirectory(Store);
            if(Linked(Store))throw new IOException();
            using(var guard=new FileStream(Path.Combine(Store,"update.lock"),FileMode.OpenOrCreate,
                                           FileAccess.ReadWrite,FileShare.None)) {
                if(File.Exists(Pointer)) {
                    var ptr=File.ReadAllLines(Pointer);
                    if(ptr.Length==3 && Ver.IsMatch(ptr[1]) && new Version(ptr[1])>=new Version(target))
                        throw new InvalidOperationException("其他窗口已安装此版本，请重新打开工作台。");
                }
                string id=Guid.NewGuid().ToString("N").Substring(0,16);
                await PrepareUpdate(core,target,Path.Combine(Store,id));
                if(closing)return;
                await Trial(core,id,target);
            }
            upgrading=false;
            Close();
        } catch(Exception ex) {
            if(!closing)SendUpdate(core,ex is InvalidOperationException?ex.Message:
                "无法安装新版。请检查目录权限、磁盘或其他更新窗口。原版本仍可使用。",-1);
        } finally {upgrading=false;}
    }
    async Task Resume(CoreWebView2 core) {
        string key=receive;
        try {
            using(var map=MemoryMappedFile.OpenExisting(key,MemoryMappedFileRights.Read))
            using(var reader=map.CreateViewAccessor(0,0,MemoryMappedFileAccess.Read))
            using(var ready=EventWaitHandle.OpenExisting(key+"-ready"))
            using(var accept=EventWaitHandle.OpenExisting(key+"-accept")){
                int length=reader.ReadInt32(0);
                if(length<=0||length>192000000)throw new IOException();
                byte[] bytes=new byte[length];
                reader.ReadArray(4,bytes,0,length);
                core.PostWebMessageAsJson("{\"kind\":\"restore\",\"state\":"+Encoding.UTF8.GetString(bytes)+"}");
                for(int i=0;i<150;i++){
                    await Task.Delay(100);
                    string status=await core.ExecuteScriptAsync("window.restoreStatus");
                    if(status=="false")break;
                    if(status=="true"){
                        ready.Set();
                        if(!await Task.Run(()=>accept.WaitOne(10000)))break;
                        receive=null;
                        core.PostWebMessageAsJson("{\"kind\":\"installed\"}");
                        splash.Hide();view.Focus();
                        return;
                    }
                }
            }
        } catch(Exception) {}
        Close();
    }
}
