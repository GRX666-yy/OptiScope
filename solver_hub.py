"""Desktop-only solver configuration. The browser/online API never accepts program paths."""
import json
import os
from pathlib import Path
import re
import sys
import tempfile
import uuid

import external

ROOT=Path(__file__).resolve().parent
CFG=Path(os.getenv('OPTISCOPE_DESKTOP_DATA',Path(os.getenv('LOCALAPPDATA',str(Path.home())))/'OptiScope'))/'solvers-v1.json'


def read():
    if not CFG.exists():
        return {}
    data=json.loads(CFG.read_text('utf8'))
    if not isinstance(data,dict):
        raise ValueError('本机求解器配置格式不正确')
    return data


def write(data):
    CFG.parent.mkdir(parents=True,exist_ok=True)
    with tempfile.NamedTemporaryFile('w',dir=CFG.parent,encoding='utf8',delete=False) as f:
        json.dump(data,f,ensure_ascii=False,indent=2)
    os.replace(f.name,CFG)


def present(p):
    return Path(p['path']).is_file() and (not p.get('python') or Path(p['python']).is_file())


def menu():
    if os.getenv('OPTISCOPE_DESKTOP')!='1':
        return {}
    try:
        return {key:dict(name=p['name'],types=p['types'],external=True)
                for key,p in read().items() if p['enabled'] and present(p)}
    except (OSError,ValueError,KeyError,TypeError):
        return {}


def invoke(key,d):
    if os.getenv('OPTISCOPE_DESKTOP')!='1':
        raise ValueError('外部求解器仅限桌面版')
    p=read().get(key)
    if not p or not p['enabled'] or not present(p):
        raise ValueError('该配置已停用或文件已移动，请打开求解器管理')
    return external.run(p,d)


def valid_path(value,extensions):
    path=Path(str(value).strip().strip('"'))
    if not path.is_absolute() or str(path).startswith('\\\\') or path.suffix.lower() not in extensions or not path.is_file():
        raise ValueError('请选择本机已有的 '+ ' / '.join(extensions)+' 文件')
    return str(path.resolve())


def profile(obj):
    name=obj['name'].strip()
    kind=obj['kind']
    if not name or len(name)>60 or not name.isprintable():
        raise ValueError('请填写 1–60 个字符的求解器名称')
    if kind not in (*external.PRESETS,*external.SDKS,'adapter','stdio','files'):
        raise ValueError('未知的接入方式')
    preset=kind in external.PRESETS or kind in external.SDKS
    path=valid_path(obj['path'],('.exe',) if preset else ('.py',) if kind=='adapter' else ('.exe','.py'))
    python=valid_path(obj['python'],('.exe',)) if path.lower().endswith('.py') and obj.get('python') else ''
    kinds=external.SDKS[kind][2] if kind in external.SDKS else ['linear'] if preset else list(dict.fromkeys(obj['types']))
    if not kinds or len(kinds)>32 or any(not re.fullmatch(r'[A-Za-z][A-Za-z0-9_-]{0,39}',s) for s in kinds):
        raise ValueError('请至少选择一种问题类型，自定义类型须以英文字母开头')
    args=[] if preset or kind=='adapter' else obj['args']
    if not isinstance(args,list) or len(args)>64 or any(not isinstance(a,str) or len(a)>1024 or '\0' in a for a in args):
        raise ValueError('参数过长或包含非法字符')
    fields={} if preset else {k:str(v).strip() for k,v in obj.get('fields',{}).items() if k in ('x','v','b','status') and v}
    if kind.startswith('sdk_') and not Path(path).name.lower().startswith('python'):
        raise ValueError('请为该环境选择 python.exe')
    return dict(name=name,kind=kind,path=path,python=python,types=kinds,args=args,fields=fields,enabled=True)


def scan():
    """Inspect names only. No execution or recursive disk-wide scans."""
    roots=[Path(os.getenv(k,'')) for k in ('COPT_HOME','GUROBI_HOME','HIGHS_HOME','CONDA_PREFIX','SCIP_HOME','VIRTUAL_ENV')]
    roots.extend([Path(sys.prefix),Path(sys.base_prefix),Path.home()/'miniconda3',Path.home()/'anaconda3'])
    for drive in ('C:/','D:/'):
        for base in (Path(drive),Path(drive)/'Program Files'):
            if not base.exists():
                continue
            roots.extend([base/'HiGHS',base/'CBC',base/'COPT',base/'SCIPOptSuite'])
            for pattern in ('COPT/copt*','gurobi*/win64','HiGHS*','SCIPOptSuite*','Python3*'):
                roots.extend(base.glob(pattern))
    dirs=[Path(p.strip('"')) for p in os.get_exec_path() if p]
    for root in roots:
        if root.is_absolute():
            dirs.extend([root,root/'bin',root/'Library'/'bin',root/'Scripts'])
    found={}
    for folder in dict.fromkeys(dirs):
        if not folder.is_absolute() or str(folder).startswith('\\\\') or not folder.is_dir():
            continue
        for key,(name,filename,_) in external.PRESETS.items():
            file=folder/filename
            if file.is_file():
                path=str(file.resolve())
                found[path.lower()]=dict(kind=key,name=name+' · 命令行',path=path)
    # Check known environment locations without launching untrusted interpreters.
    roots.extend([Path(sys.base_prefix),Path.home()/'.conda'])
    roots.extend((Path(os.getenv('LOCALAPPDATA',str(Path.home())))/'Programs'/'Python').glob('Python*'))
    for base in list(roots):
        if base.is_absolute() and not str(base).startswith('\\') and (base/'envs').is_dir():
            roots.extend((base/'envs').glob('*'))
    for folder in dirs:
        if folder.is_absolute() and not str(folder).startswith('\\') and (folder/'python.exe').is_file():
            roots.append(folder.parent if folder.name.lower()=='scripts' else folder)
    for base in dict.fromkeys(roots):
        if not base.is_absolute() or str(base).startswith('\\'):
            continue
        python=base/'python.exe'
        if not python.is_file():
            python=base/'Scripts'/'python.exe'
        if not python.is_file() or python==Path(sys.executable):
            continue
        packages=[base/'Lib'/'site-packages']
        if base==Path(sys.base_prefix) and sys.prefix!=sys.base_prefix:
            packages.append(Path(os.getenv('APPDATA',str(Path.home())))/'Python'/('Python%d%d'%sys.version_info[:2])/'site-packages')
        for k,(name,module,_) in external.SDKS.items():
            if any((s/module).is_dir() or (s/(module+'.py')).is_file() for s in packages):
                found[k+str(python).lower()]=dict(kind=k,name=name+' · '+base.name,path=str(python))
    return list(found.values())


def probe(p):
    samples=json.loads((ROOT/'examples.json').read_text('utf8'))
    model=next((d for d in samples.values() if d['type']==p['types'][0]),None)
    if not model:
        raise ValueError('没有对应的公开试算模型。可先保存，再导入自己的 JSON 模型。')
    d=dict(model,budget_ms=5000)
    out=external.run(p,d)
    event=out['events'][-1]
    if d['type']=='linear' and not event['x']:
        raise ValueError('试算未返回可行变量')
    if d['type']=='linear' and not abs(event['v']-20)<1e-5:
        raise ValueError('已返回可行解，但试算目标值与已知最优值 20 不同，请核对参数和求解状态')
    return dict(status=out['status'],objective=event['v'],count=len(event['x']),ms=round(event['t']*1000,2))


def manage(req):
    op=req['action']
    key=req.get('key')
    if op=='test':
        return probe(profile(req['profile']))
    saved=read()
    if op=='scan':
        return dict(found=scan(),saved={k:dict(p,present=present(p)) for k,p in saved.items()})
    if key and key not in saved:
        raise ValueError('配置已变更，请刷新')
    if op=='save':
        p=profile(req['profile'])
        if any(k!=key and v['name'].casefold()==p['name'].casefold() for k,v in saved.items()):
            raise ValueError('名称已使用，请换一个名称或编辑已有配置')
        key=key or 'local_'+uuid.uuid4().hex
        saved[key]=p
    elif op=='remove' and key:
        del saved[key]
    elif op=='toggle' and key:
        saved[key]['enabled']=not saved[key]['enabled']
    else:
        raise ValueError('未知操作')
    write(saved)
    return {'key':key}


def control():
    """Only the owning WinForms process has this pipe. Never exposed over HTTP."""
    import base64
    for line in sys.stdin.buffer:
        req={}
        try:
            req=json.loads(base64.b64decode(line))
            reply={'data':manage(req)}
        except Exception as exc:
            reply={'error':str(exc)[:420]}
        print(json.dumps(dict(reply,id=req.get('id')),allow_nan=False),flush=True)
