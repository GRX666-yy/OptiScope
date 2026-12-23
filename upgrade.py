"""Stage the official Windows ZIP without touching the running installation."""
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import stat
import sys
import tempfile
import urllib.request
import zipfile
from urllib.parse import urlsplit
if __name__=='__main__':
    # A configured embedded Python may otherwise search the previous app first.
    sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
from updates import release, version, VERSION

FILE = 'OptiScope-Windows-x64.zip'
BASE = 'https://github.com/GRX666-yy/OptiScope/releases/download/'
MAX_DOWNLOAD = 256*1024**2
MAX_EXPANDED = 1200*1024**2
REQUIRED = {'OptiScope.exe','runtime/python.exe','app/app.py','app/updates.py',
            'app/index.html','app/upgrade.py','app/updates.js','app/solvers.json',
            'app/examples.json','app/_optialp.pyd','WebView2Loader.dll'}
ALLOWED = {'github.com','release-assets.githubusercontent.com','objects.githubusercontent.com'}


def report(text,percent):
    print(json.dumps(dict(text=text,percent=percent)),flush=True)


def asset(info,target):
    if (version(target)<=version(VERSION) or info.get('tag_name')!='v'+target
            or info.get('draft') is not False or info.get('prerelease') is not False):
        raise ValueError('版本信息已变化，请重新检查更新。')
    matches=[x for x in info.get('assets',[]) if x.get('name')==FILE]
    if len(matches)!=1:
        raise ValueError('暂时没有可安装的 Windows x64 正式包。')
    row=matches[0]
    url=BASE+'v'+target+'/'+FILE
    size=row.get('size')
    digest=row.get('digest')
    if (row.get('browser_download_url')!=url or row.get('state')!='uploaded' or
            type(size)!=int or not 0<size<=MAX_DOWNLOAD or not isinstance(digest,str)
            or not re.fullmatch('sha256:[0-9a-f]{64}',digest)):
        raise ValueError('官方文件地址、大小或校验值不完整。')
    return url,size,digest[7:]


def trusted(url):
    parsed=urlsplit(url)
    return parsed.scheme=='https' and parsed.netloc.lower() in ALLOWED


class ReleaseRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,req,fp,code,msg,headers,newurl):
        if not trusted(newurl):
            raise ValueError('更新下载地址异常。')
        return super().redirect_request(req,fp,code,msg,headers,newurl)


def download(archive,source):
    url,size,digest=source
    sha=hashlib.sha256()
    received=0
    previous=-1
    request=urllib.request.Request(url,headers={'User-Agent':'OptiScope-Windows-updater'})
    with urllib.request.build_opener(ReleaseRedirect()).open(request,timeout=30) as response:
        if not trusted(response.geturl()) or response.status!=200:
            raise ValueError('无法获取官方发行包。')
        while block:=response.read(256*1024):
            received+=len(block)
            if received>size:
                raise ValueError('下载大小异常。')
            sha.update(block)
            archive.write(block)
            progress=received*65//size
            if progress!=previous:
                previous=progress
                report(f'正在下载  {received/1048576:.1f} / {size/1048576:.1f} MB',progress)
    if received!=size or sha.hexdigest()!=digest:
        raise ValueError('安装包不完整或 SHA-256 校验失败，已停止更新。')


def relative(entry):
    parts=entry.filename.split('/')
    if (len(parts)<2 or parts[0]!='OptiScope' or stat.S_ISLNK(entry.external_attr>>16)
            or entry.flag_bits&1 or entry.orig_filename!=entry.filename):
        raise ValueError('安装包目录异常。')
    for part in parts[1:]:
        if (not part or part.endswith((' ','.')) or getattr(os.path,'isreserved',lambda name: False)(part) or
                any(c in part for c in '\\:') or len(part)>180):
            raise ValueError('安装包文件名不安全。')
    return '/'.join(parts[1:])


def unpack(archive,folder):
    with zipfile.ZipFile(archive) as z:
        items=z.infolist()
        if len(items)>20000 or sum(x.file_size for x in items)>MAX_EXPANDED:
            raise ValueError('安装包解压大小异常。')
        names=[relative(x) for x in items]
        if (len(set(n.casefold() for n in names))!=len(names) or not REQUIRED.issubset(names)
                or any(n.lower() in ('python-path.txt','workspace.txt','.osv') for n in names)):
            raise ValueError('安装包结构不兼容。')
        for i,(name,item) in enumerate(zip(names,items)):
            dest=folder/name
            if not dest.resolve().is_relative_to(folder):
                raise ValueError('安装包路径越界。')
            dest.parent.mkdir(exist_ok=True,parents=True)
            with z.open(item) as src,dest.open('xb') as out:
                shutil.copyfileobj(src,out,256*1024)
            if i%100==0:
                report('校验通过，正在准备新版',66+i*25//len(items))


def stage(target,dest):
    report('正在核对 GitHub 正式版',0)
    source=asset(release(),target)
    if shutil.disk_usage(dest.parent).free < source[1]+600*1024**2:
        raise ValueError('剩余磁盘空间不足，请预留至少 900 MB。')
    with tempfile.TemporaryFile(dir=dest.parent) as archive:
        download(archive,source)
        archive.seek(0)
        with tempfile.TemporaryDirectory(dir=dest.parent,prefix='tmp-') as tmp:
            folder=Path(tmp)/'files'
            folder.mkdir()
            unpack(archive,folder)
            folder.rename(dest)
    report('正在启动新版并恢复工作台',94)


if __name__=='__main__':
    try:
        target,slot=sys.argv[1:]
        dest=Path(slot).resolve()
        if dest.parent.name!='.osv' or not re.fullmatch('[0-9a-f]{16}',dest.name) or dest.exists():
            raise ValueError('新版目录无效。')
        stage(target,dest)
    except Exception as e:
        report(str(e) if type(e) is ValueError else
               '更新未完成，请检查网络、安装目录写入权限和磁盘空间。',-1)
        sys.exit(1)
