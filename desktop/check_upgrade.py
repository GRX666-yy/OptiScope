"""Exercise a Windows-to-Windows update on isolated copies of the portable build."""
from pathlib import Path
from zipfile import ZipFile
import json
import subprocess
import tempfile
import hashlib
import time
import sys
import os

ROOT=Path(__file__).resolve().parents[1]
ZIP=ROOT/'release/OptiScope-Windows-x64.zip'
sys.path.insert(0,str(ROOT))
from updates import VERSION


def replace(path,old,new):
    s=path.read_text('utf8')
    assert old in s
    path.write_text(s.replace(old,new),'utf8')


def wait(condition, seconds=90):
    until=time.monotonic()+seconds
    while time.monotonic()<until:
        if condition():return
        time.sleep(.2)
    raise TimeoutError('Window did not finish')


def exercise(tmp):
    base=tmp/'release'/'OptiScope'
    data=tmp/'.local-data'
    data.mkdir()
    (tmp/'desktop').mkdir()
    (tmp/'desktop/build.py').touch()
    with ZipFile(ZIP) as z:z.extractall(base.parent)
    app=base/'app'
    # Both version gates must see an older origin, including the .NET launcher.
    cs=tmp/'Origin.cs'
    cs.write_text((ROOT/'desktop/OptiScope.cs').read_text('utf8').replace(
        'AssemblyVersion("'+VERSION+'.0")','AssemblyVersion("1.5.98.0")'),'utf8')
    compiler=Path(os.environ['WINDIR'])/'Microsoft.NET/Framework64/v4.0.30319/csc.exe'
    subprocess.run([compiler,'/nologo','/target:winexe','/platform:x64','/codepage:65001',
                    '/out:OptiScope.exe','/r:Microsoft.Web.WebView2.Core.dll',
                    '/r:Microsoft.Web.WebView2.WinForms.dll','/r:System.Web.Extensions.dll',
                    cs,ROOT/'desktop/Upgrade.cs'],cwd=base,check=True)
    snapshot=b'{"auto":true,"dismissed":null}'
    (data/'release-notifications.json').write_bytes(snapshot)
    (data/'test-model.json').write_bytes(b'local-only')
    (base/'user-note.txt').write_text('my notes')
    (base/'python-path.txt').write_text(str(base/'runtime/python.exe'),'utf8')
    (app/'custom_demo.py').write_text('def solve(d, emit): pass')
    old=json.loads((app/'solvers.json').read_text('utf8'))
    old['sample_extra']=dict(name='Test',module='custom_demo',types=['linear'])
    (app/'solvers.json').write_text(json.dumps(old),'utf8')
    replace(app/'updates.py',"VERSION = '"+VERSION+"'","VERSION = '1.5.98'")
    metadata=dict(draft=False,prerelease=False,tag_name='v'+VERSION,assets=[dict(
        name=ZIP.name,size=ZIP.stat().st_size,state='uploaded',digest='sha256:'+hashlib.sha256(ZIP.read_bytes()).hexdigest(),
        browser_download_url='https://github.com/GRX666-yy/OptiScope/releases/download/v'+VERSION+'/'+ZIP.name)])
    if '--live' not in sys.argv:
        replace(app/'updates.py','def release():','def release():\n    return '+repr(metadata))
        replace(app/'upgrade.py','with urllib.request.build_opener(ReleaseRedirect()).open(request,timeout=30) as response:',
                'with open('+repr(str(ZIP))+', "rb") as response:\n        response.geturl=lambda:url\n        response.status=200')
    # UI drives the normal native bridge. Only the disposable origin is instrumented.
    replace(app/'app.py','    def do_POST(self):',"""    def do_POST(self):
        if self.path=='/outcome':
            (ROOT/'proof').write_bytes(self.rfile.read(int(self.headers['Content-Length'])))
            return self.send(b'{}')""")
    with (app/'updates.js').open('a',encoding='utf8') as f:
        f.write("""
window.addEventListener('DOMContentLoaded',async()=>{
 const delay=()=>new Promise(r=>setTimeout(r,180))
 while(!runtime.version || $('run').disabled || $('upgradeTop').hidden)await delay()
 $('sample').value=Object.keys(examples).find(n=>n.includes('ALP-AWB3'))
 choose()
 while($('run').disabled)await delay()
 stop();show(1);$('budget').value='77'
 $('upgradeTop').click()
 while($('installClose').hidden)await delay()
 await fetch('/outcome',{method:'POST',body:$('installText').textContent})
})
""")
    if '--broken' in sys.argv:
        replace(app/'upgrade.py',"    report('正在启动新版并恢复工作台',94)",
                """    (dest/'app'/'updates.js').write_text('window.restoreStatus=false','utf8')
    report('simulate failed restore',94)""")
    env={**os.environ,'OPTISCOPE_DESKTOP_DATA':str(data)}
    if '--broken' not in sys.argv and '--live' not in sys.argv:
        # A successful handover must show the original position and user edits.
        js="""restore(data.state);if(runtime.version!==data.state.to||$('budget').value!=='77'||index!==1||result.engine!=='ALP-AWB3'||!plugins.sample_extra)throw Error();window.restoreStatus=true"""
        marker="    report('正在启动新版并恢复工作台',94)"
        replace(app/'upgrade.py',marker,"    p=dest/'app'/'updates.js'\n    p.write_text(p.read_text('utf8').replace('restore(data.state);window.restoreStatus=true',"+repr(js)+"),'utf8')\n"+marker)
    startup=subprocess.STARTUPINFO()
    startup.dwFlags|=subprocess.STARTF_USESHOWWINDOW
    startup.wShowWindow=subprocess.SW_HIDE
    oldprocess=subprocess.Popen([str(base/'OptiScope.exe')],cwd=base,env=env,startupinfo=startup)
    try:
        active=base/'.osv/active.txt'
        proof=app/'proof'
        wait(lambda: active.exists() or proof.exists() or oldprocess.poll() is not None,240)
        if '--broken' in sys.argv:
            assert '恢复工作台' in proof.read_text('utf8')
            assert not active.exists() and oldprocess.poll() is None and proof.exists()
            print('Rollback OK',proof.read_text('utf8'))
        else:
            assert not proof.exists(),proof.read_text('utf8')
            assert oldprocess.wait(timeout=10)==0
            slot,ver,digest=active.read_text().splitlines()
            new=active.parent/slot
            assert ver==VERSION and hashlib.sha256((new/'OptiScope.exe').read_bytes()).hexdigest()==digest
            print('Switch OK',ver)
        assert (data/'release-notifications.json').read_bytes()==snapshot
        assert (data/'test-model.json').read_bytes()==b'local-only'
        assert (base/'user-note.txt').read_text()=='my notes'
        assert (base/'python-path.txt').read_text('utf8')==str(base/'runtime/python.exe')
        assert (app/'custom_demo.py').is_file()
        print('Original files and preferences preserved')
    finally:
        close_windows(base)
    if '--broken' not in sys.argv:
        again=subprocess.Popen([str(base/'OptiScope.exe')],cwd=base,startupinfo=startup)
        try:
            assert again.wait(timeout=8)==0
            time.sleep(4)
            assert close_windows(base)==1
            print('Original shortcut redirects to updated application')
        finally:
            close_windows(base)


def close_windows(base):
    script="""$root=$env:OPTISCOPE_SANDBOX
    $apps=@(Get-Process -Name OptiScope -ErrorAction SilentlyContinue | Where-Object { $_.Path -and $_.Path.StartsWith($root,[StringComparison]::OrdinalIgnoreCase) })
    foreach($p in $apps){$null=$p.CloseMainWindow(); if(!$p.WaitForExit(7000)){throw 'Window still open'}}
    $apps.Count"""
    count=subprocess.check_output(['powershell.exe','-NoProfile','-NonInteractive','-Command',script],
        env={**os.environ,'OPTISCOPE_SANDBOX':str(base)+os.sep},creationflags=subprocess.CREATE_NO_WINDOW)
    time.sleep(1.5)
    return int(count.strip())


if __name__=='__main__':
    with tempfile.TemporaryDirectory(dir=ROOT/'.run',prefix='升级 ') as folder:
        exercise(Path(folder))
