"""Versioned Web Lab configuration transactions; never sent to physical ESP32."""
import copy, hashlib, json, re, time

TTL=60
MAX_RECEIPTS=64

def payload_hash(data):
    return hashlib.sha256(json.dumps(data,sort_keys=True,ensure_ascii=False,separators=(',',':'),allow_nan=False).encode()).hexdigest()

def baseline(device):
    return dict(config=device.snapshot['config'],scenario=device.snapshot['scenario'],items=device.items,widgets=device.widgets,identity={k:device.settings[k] for k in ('id','mqttPrefix')})

def set_order(row, value):
    import math
    try:
        weight=float(value) if type(value) in (int,float,str) else 0
    except (OverflowError,ValueError):
        weight=0
    if weight and math.isfinite(weight):
        row['w']=int(weight) if weight.is_integer() else weight
    else:
        row.pop('w',None)


def sort_layout(layout):
    # Match JavaScript's UTF-16 comparison even for non-BMP labels.
    layout.sort(key=lambda row:(row.get('w',0),row.get('descr','').encode('utf-16-be')))
    for index,row in enumerate(layout):
        row['order']=index


def reviewed_layout(device, config):
    """Rebuild a reviewed lab draft, retaining metadata only on the same binding."""
    ids={row['id'] for row in config}
    for row in config:
        if not any(t.get('id') and t.get('subtype')==row['subtype']
                   and (not t.get('type') or t['type']==row.get('type'))
                   and (not row.get('moduleName') or t.get('moduleName')==row['moduleName'])
                   for t in device.items):
            raise ValueError('Module unavailable')
        if any(not isinstance(row.get(key,''),str) for key in ('page','descr','widget')):
            raise ValueError('Invalid display field')
        if row.get('widget') not in (None,'','nil'):
            matches=[w for w in device.widgets if w.get('name')==row['widget']]
            if len(matches)!=1 or not matches[0].get('widget'):
                raise ValueError('Widget unavailable or ambiguous')
        if row['subtype']=='Loging' and 'logid' in row:
            if row['logid']==row['id'] or row['logid'] not in ids:
                raise ValueError('Invalid logid')
    previous=device.snapshot['layout']
    old={row['topic']:row for row in previous}
    layout=device.make_layout(config)
    if len(old)!=len(previous) or len({row['topic'] for row in layout})!=len(layout):
        raise ValueError('Duplicate widget topic')
    explicit={device.topic(x['id']) for x in config if 'order' in x}
    legacy_default=1 if not explicit and any(row.get('w',0)>0 for row in previous) else 0
    for index,row in enumerate(layout):
        saved=old.get(row['topic'])
        weight=row.get('w',legacy_default)
        if saved and saved.get('name')==row.get('name') and saved.get('widget')==row.get('widget'):
            if row['topic'] not in explicit and saved.get('w'):
                weight=saved['w']
            row={**saved,**row}
        set_order(row,weight)
        layout[index]=row
        if row.get('widget')=='chart' and row.get('type')!='bar':
            explicit.add(row['topic']+'-date')
            set_order(layout[index+1],weight)
    sort_layout(layout)
    return layout


class Transactions:
    def __init__(self,device): self.device=device; self.prepared=None
    def receipt(self,id_): return self.device.snapshot.get('tx_receipts',{}).get(id_)
    def info(self):
        s=self.device.snapshot; undo=s.get('tx_undo'); return {'revision':s['revision'],'undo':undo['id'] if undo and undo['revision']==s['revision'] else None}
    def handle(self,cmd,body):
        d=self.device; p=json.loads(body or '{}');
        if not isinstance(p,dict):raise ValueError('Expected transaction object')
        if cmd=='/txinfo':return self.info()
        id_=p.get('id');
        if not isinstance(id_,str) or not re.fullmatch(r'[a-f0-9-]{36}',id_):raise ValueError('Invalid transaction ID')
        old=self.receipt(id_)
        if cmd=='/txstatus':return dict(id=id_,state='unknown') if not old else old
        if cmd=='/txabort':
            if self.prepared and self.prepared['id']==id_:self.prepared=None
            return old or dict(id=id_,state='aborted')
        if cmd=='/txprepare':
            digest=payload_hash(p)
            if old:
                if old.get('digest')!=digest:raise ValueError('Transaction ID already used')
                return old
            if self.prepared and self.prepared['expires']>time.monotonic():
                if self.prepared['id']==id_ and self.prepared['digest']==digest:return dict(id=id_,state='prepared',revision=self.prepared['revision'])
                raise ValueError('Another transaction is prepared')
            reviewed='expectedRevision' in p
            if reviewed and (type(p['expectedRevision']) is not int or p['expectedRevision']!=d.snapshot['revision']):
                raise ValueError('Revision changed; reload before saving')
            if p.get('baseline')!=baseline(d):raise ValueError('Configuration changed; reload before saving')
            if p.get('expectedLayout')!=d.snapshot['layout']:raise ValueError('Layout changed; reload before saving')
            candidate={k:p[k] for k in ('config','layout','scenario')}
            d.validate(candidate)
            for x in candidate['config']:
                if re.search(r'[\s/+#|]',x['id']):raise ValueError('Invalid element ID')
            expected=reviewed_layout(d,candidate['config']) if reviewed else d.make_layout(candidate['config'])
            if candidate['layout']!=expected:raise ValueError('Layout differs from server calculation')
            self.prepared=dict(id=id_,digest=digest,revision=d.snapshot['revision'],expires=time.monotonic()+TTL,candidate=candidate)
            return dict(id=id_,state='prepared',revision=d.snapshot['revision'])
        if cmd=='/txcommit':
            if old:return old
            q=self.prepared; self.prepared=None
            if not q or q['id']!=id_ or q['expires']<time.monotonic():raise ValueError('No active prepared transaction')
            if q['revision']!=d.snapshot['revision']:raise ValueError('Revision changed; transaction cancelled')
            return self.commit(id_,q['digest'],q['candidate'])
        if cmd=='/txundo':
            if old:return old
            undo=d.snapshot.get('tx_undo')
            if not undo or undo['id']!=p.get('undo') or undo['revision']!=d.snapshot['revision'] or p.get('revision')!=d.snapshot['revision']:raise ValueError('Rollback no longer available; revision changed')
            return self.commit(id_,payload_hash(p),undo['files'],rollback=True)
        raise ValueError('Unknown transaction command')
    def commit(self,id_,digest,candidate,rollback=False):
        d=self.device; s=d.snapshot; rev=s['revision']+1
        receipt=dict(id=id_,state='committed',revision=rev,digest=digest,rollback=rollback)
        receipts={**s.get('tx_receipts',{}),id_:receipt}; receipts=dict(list(receipts.items())[-MAX_RECEIPTS:])
        undo={'id':id_,'revision':rev,'files':copy.deepcopy({k:s[k] for k in ('config','layout','scenario')})}
        new={**s,**candidate,'revision':rev,'tx_receipts':receipts,'tx_undo':undo}
        d.persist(new);d.snapshot=new;d.sync_values();return receipt
