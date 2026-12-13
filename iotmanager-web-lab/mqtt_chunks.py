"""Bounded, in-order MQTT fragments; no durable staging or cross-session resume."""
import base64,hashlib,json,re,uuid
CHUNK=16*1024
MAX=3*1024*1024

def encode(o):return json.dumps(o,ensure_ascii=False,separators=(',',':')).encode()
def fragments(kind,data):
    raw=encode({'kind':kind,'data':data})
    if len(raw)>MAX:raise ValueError('logical packet too large')
    if len(raw)<=CHUNK:return [{'kind':kind,'data':data}]
    id_=str(uuid.uuid4());size=len(raw);total=(size+CHUNK-1)//CHUNK;hash_=hashlib.sha256(raw).hexdigest()
    return [{'kind':'chunk','data':dict(id=id_,index=i,total=total,size=size,hash=hash_,part=base64.b64encode(raw[i*CHUNK:(i+1)*CHUNK]).decode())} for i in range(total)]

class Reader:
    def __init__(self):self.p=None
    def accept(self,e):
        if e['kind']!='chunk':
            if self.p:raise ValueError('interrupted transfer')
            return e
        c=e['data'];size=c['size'];index=c['index'];total=c['total']
        if type(size) is not int or not CHUNK<size<=MAX or type(index) is not int or type(total) is not int or total!=(size+CHUNK-1)//CHUNK or not 0<=index<total or not re.fullmatch(r'[a-f0-9-]{36}',c['id']) or not re.fullmatch(r'[a-f0-9]{64}',c['hash']) or len(c['part'])>4*((CHUNK+2)//3):raise ValueError('invalid chunk')
        if self.p is None:
            if index!=0:raise ValueError('missing first chunk')
            self.p=dict(id=c['id'],size=size,total=total,hash=c['hash'],next=0,buf=bytearray())
        p=self.p
        if any(p[k]!=c[k] for k in ('id','size','total','hash')) or index!=p['next']:raise ValueError('chunk mismatch')
        raw=base64.b64decode(c['part'],validate=True)
        if len(raw)!=min(CHUNK,size-index*CHUNK):raise ValueError('invalid chunk length')
        p['buf'].extend(raw);p['next']+=1
        if p['next']!=total:return None
        self.p=None
        if hashlib.sha256(p['buf']).hexdigest()!=p['hash']:raise ValueError('SHA-256 mismatch')
        obj=json.loads(p['buf'])
        if obj['kind']!='command':raise ValueError('invalid logical message')
        return obj
