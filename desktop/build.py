"""Build separate Windows workspace and redistributable launchers."""
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import urllib.request
from zipfile import ZipFile, ZIP_DEFLATED
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT/'desktop'
CACHE = ROOT/'.run'/'desktop'
LOCAL = ROOT/'release'/'OptiScope-Local'
DIST = ROOT/'release'/'OptiScope'
ASSETS = {
    'webview2.zip': ('https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/1.0.2903.40/microsoft.web.webview2.1.0.2903.40.nupkg',
                     'ef128016dd1e51c59178c827ed5b8aa3322c57afa8675d930f8109505542ad74'),
    'python.zip': ('https://www.python.org/ftp/python/3.14.4/python-3.14.4-embed-amd64.zip',
                   'cda80a9b1e75c0f1b4f9872ca1b417f0d19bce32facc811aea9180e70fad5fb9'),
}
APP = """app.py simplex.py simplex.js simplex.css upgrade.py updates.py updates.js alp_adapter.py _optialp.pyd limits.py progress.py linear.py teaching.py methods.py highs_templates.py adapters.py
         registry.py knapsack.py highs_adapter.py interop.py index.html ui.js draw.js studio.js
         insights.js research.js model_views.js projection.js projection.py ui.css studio.css insights.css research.css SOLVERS.md SOLVER_POLICY.md
         hub.js hub.css external.py solver_hub.py adapter_host.py""".split()


def asset(name):
    url, digest = ASSETS[name]
    file = CACHE/name
    if not file.is_file():
        urllib.request.urlretrieve(url, file)
    if hashlib.sha256(file.read_bytes()).hexdigest() != digest:
        raise ValueError("Check download: "+name)
    return ZipFile(file)


def icon():
    # Rasterize the same geometric mark used by the workbench header.
    im = Image.new("RGBA", (256,256))
    g = ImageDraw.Draw(im)
    g.rounded_rectangle((0,0,255,255), radius=54, fill="#112343")
    for color, pts in [
        ("#80eff0", [(18,1),(34,10),(18,19),(2,10)]),
        ("#6385ff", [(2,14),(16,22),(16,35),(2,27)]),
        ("#39c7cb", [(20,22),(34,14),(34,27),(20,35)]),
        ("#162745", [(9,10),(18,5),(27,10),(18,15)])]:
        g.polygon([(20+6*x,20+6*y) for x,y in pts], fill=color)
    im.save(CACHE/'desktop.ico', sizes=[(n,n) for n in [16,24,32,48,64,128,256]])


def launcher():
    icon()
    with asset('webview2.zip') as sdk:
        files = {'LICENSE.txt':'WebView2-LICENSE.txt', 'NOTICE.txt':'WebView2-NOTICE.txt'}
        for f in ['build/native/x64/WebView2Loader.dll','lib/net462/Microsoft.Web.WebView2.Core.dll',
                  'lib/net462/Microsoft.Web.WebView2.WinForms.dll']:
            files[f] = Path(f).name
        for key,name in files.items():
            (CACHE/name).write_bytes(sdk.read(key))
    csc = Path(os.environ['WINDIR'])/'Microsoft.NET'/'Framework64'/'v4.0.30319'/'csc.exe'
    subprocess.run([csc,'/nologo','/target:winexe','/optimize+','/platform:x64','/codepage:65001',
                    '/win32icon:desktop.ico','/out:OptiScope.exe','/r:Microsoft.Web.WebView2.Core.dll',
                    '/r:Microsoft.Web.WebView2.WinForms.dll', '/r:System.Web.Extensions.dll',SRC/'OptiScope.cs', SRC/'Upgrade.cs'],cwd=CACHE,check=True)
    names=[*files.values(),'OptiScope.exe']
    for target in (LOCAL,DIST):
        target.mkdir(exist_ok=True,parents=True)
        for name in names:
            shutil.copyfile(CACHE/name,target/name)
    (LOCAL/'workspace.txt').write_text('../..',encoding='utf8')
    return names


def runtime():
    if sys.version_info[:2]!=(3,14) or sys.maxsize < 2**32:
        raise RuntimeError("Build with CPython 3.14 x64")
    wheels = CACHE/'wheels'
    with asset('python.zip') as archive:
        for file in archive.namelist():
            if file!='python314._pth':
                yield Path('runtime')/file, archive.read(file)
    yield Path('runtime/python314._pth'), b'python314.zip\n.\npackages\n../app\n'
    for spec in (SRC/'requirements.txt').read_text().splitlines():
        name,version=spec.split('==')
        pattern=name.replace('-','_')+'-'+version+'-*.whl'
        if not list(wheels.glob(pattern)):
            subprocess.run([sys.executable,'-m','pip','download','--no-deps','--only-binary=:all:',
                            '--index-url','https://pypi.org/simple','-d',wheels,spec],check=True)
        wheel,=wheels.glob(pattern)
        with ZipFile(wheel) as archive:
            for file in archive.namelist():
                p=Path(file)
                if p.is_absolute() or '..' in p.parts or any(x.endswith('.data') for x in p.parts):
                    raise ValueError(file)
                if file.endswith('/') or 'tests' in p.parts or '__pycache__' in p.parts:
                    continue
                yield Path('runtime/packages')/p,archive.read(file)


def build():
    CACHE.mkdir(parents=True,exist_ok=True)
    sys.path.insert(0,str(ROOT))
    from alp_adapter import available
    if not available():
        raise RuntimeError('Run python desktop/install_alp.py before packaging the Windows release')
    manifest = [Path(x) for x in launcher()]
    for file in APP:
        dest=Path('app')/file
        (DIST/dest).parent.mkdir(exist_ok=True)
        shutil.copyfile(ROOT/file,DIST/dest)
        manifest.append(dest)
    for name in ('examples.json','solvers.json'):
        obj=json.loads((ROOT/name).read_text('utf8'))
        if name=='solvers.json':
            obj={'highs':obj['highs']}
            assert obj['highs']['module']=='highs_adapter'
        (DIST/'app'/name).write_text(json.dumps(obj,ensure_ascii=False),encoding='utf8')
        manifest.append(Path('app')/name)
    shutil.copyfile(SRC/'Guide.txt',DIST/'使用说明.txt')
    manifest.append(Path('使用说明.txt'))
    for source in sorted((SRC/'notices').glob('*')):
        if source.suffix not in ('.md', '.txt'):
            continue
        dest=Path('notices')/source.name
        (DIST/dest).parent.mkdir(exist_ok=True)
        shutil.copyfile(source,DIST/dest)
        manifest.append(dest)
    if '--ui-only' in sys.argv:
        return
    for relative,data in runtime():
        dest=DIST/relative
        dest.parent.mkdir(parents=True,exist_ok=True)
        if not dest.exists() or dest.read_bytes()!=data:
            dest.write_bytes(data)
        manifest.append(relative)
    print("Runtime ready",len(manifest),flush=True)
    dest=ROOT/'release'/'OptiScope-Windows-x64.zip'
    with ZipFile(dest,'w',compression=ZIP_DEFLATED,compresslevel=4) as z:
        for file in manifest:
            z.write(DIST/file,Path('OptiScope')/file)
    print(dest,dest.stat().st_size,flush=True)


if __name__=='__main__':
    build()
