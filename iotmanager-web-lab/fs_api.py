"""Sandboxed LittleFS-like editor for the loopback Web Lab."""
import os, tempfile, re
from pathlib import Path, PurePosixPath
from aiohttp import web
LIMIT=1024*1024
CORE={'config.json','layout.json','scenario.txt','items.json','widgets.json','index.html','build','favicon.ico'}
def parts(raw):
    if not isinstance(raw,str) or not raw.startswith('/') or '\\' in raw or any(ord(c)<32 for c in raw):raise web.HTTPBadRequest(text='Invalid path')
    p=raw.strip('/').split('/') if raw.strip('/') else []
    if any(x in ('','.','..') or x.startswith('.') for x in p):raise web.HTTPBadRequest(text='Invalid path')
    return p

def install(app,device):
    root=device.state/'littlefs';root.mkdir(exist_ok=True)
    def target(raw):
        p=parts(raw);path=root.joinpath(*p)
        if root.is_symlink() or any(x.is_symlink() for x in [path,*path.parents] if x==root or root in x.parents):raise web.HTTPForbidden(text='Symlinks are not allowed')
        return p,path
    def virtual(p):
        if not p:return None
        if p[0] in ('config.json','layout.json','scenario.txt') and len(p)==1:return device.state/p[0]
        if p[0] in ('items.json','widgets.json','index.html','favicon.ico') and len(p)==1:return device.assets/p[0]
        if p[0]=='build' and len(p)<=2 and (len(p)==1 or p[1] in ('bundle.js','bundle.css','bundle.js.gz','bundle.css.gz')):return device.assets.joinpath(*p)
        return None
    def protected(p):return not p or p[0] in CORE
    def guard(req):
        origin=req.headers.get('Origin')
        if origin and origin != 'http://'+req.host:raise web.HTTPForbidden(text='Local origin required')
    def entry(name,path,ro=False):return {'name':name,'type':'dir' if path.is_dir() else 'file','size':0 if path.is_dir() else path.stat().st_size,'readonly':ro}
    async def listing(req):
        guard(req);p,path=target(req.query.get('dir','/'));v=virtual(p)
        if v is not None:path=v
        if not path.is_dir():raise web.HTTPNotFound(text='Directory not found')
        out=[]
        if not p:
            for name in CORE:
                v=virtual([name])
                if v and v.exists():out.append(entry(name,v,True))
        for child in path.iterdir():
            if child.name.startswith('.') or child.is_symlink() or (not p and child.name in CORE):continue
            out.append(entry(child.name,child,protected(p)))
        return web.json_response(sorted(out,key=lambda e:(e['type']!='dir',e['name'])))
    async def file(req):
        guard(req);p,path=target(req.query.get('path',''));v=virtual(p)
        if req.method=='GET':
            if len(p)==1 and p[0] in ('config.json','layout.json','scenario.txt'):
                import json
                value=device.snapshot[{'config.json':'config','layout.json':'layout','scenario.txt':'scenario'}[p[0]]]
                data=value.encode() if isinstance(value,str) else json.dumps(value,ensure_ascii=False,separators=(',',':')).encode()
                if len(data)>LIMIT:raise web.HTTPRequestEntityTooLarge(max_size=LIMIT,actual_size=len(data))
                return web.Response(body=data,content_type='application/octet-stream',headers={'Cache-Control':'no-store'})
            if v is not None:path=v
            if not path.is_file():raise web.HTTPNotFound(text='File not found')
            if path.stat().st_size>LIMIT:raise web.HTTPRequestEntityTooLarge(max_size=LIMIT,actual_size=path.stat().st_size)
            return web.Response(body=path.read_bytes(),content_type='application/octet-stream',headers={'Cache-Control':'no-store'})
        if protected(p):raise web.HTTPForbidden(text='Core files: use the configurator, not raw writes')
        if req.method=='DELETE':
            if not path.exists():raise web.HTTPNotFound()
            if path.is_dir():
                try:path.rmdir()
                except OSError:raise web.HTTPConflict(text='Directory not empty')
            else:path.unlink()
        elif req.method=='PUT':
            if path.exists():raise web.HTTPConflict(text='Already exists')
            if not path.parent.is_dir():raise web.HTTPNotFound(text='Parent missing')
            if req.query.get('type')=='dir':path.mkdir()
            else:path.touch(exist_ok=False)
        elif req.method=='POST':
            if not path.parent.is_dir() or path.is_dir():raise web.HTTPBadRequest(text='Invalid destination')
            data=await req.read()
            if len(data)>LIMIT:raise web.HTTPRequestEntityTooLarge(max_size=LIMIT,actual_size=len(data))
            fd,tmp=tempfile.mkstemp(dir=path.parent)
            try:
                with os.fdopen(fd,'wb') as f:f.write(data);f.flush();os.fsync(f.fileno())
                os.replace(tmp,path)
            finally:
                if os.path.exists(tmp):os.unlink(tmp)
        return web.json_response({'ok':True})
    app.router.add_get('/lab-fs/list',listing)
    for method in ('GET','POST','PUT','DELETE'):app.router.add_route(method,'/lab-fs/file',file)
