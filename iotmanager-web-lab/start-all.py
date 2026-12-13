#!/usr/bin/env python3
"""Local test stack supervisor; no shell, no credentials on command line."""
import argparse, datetime, fcntl, getpass, os, pathlib, re, signal, socket, subprocess, sys, threading, time
ROOT=pathlib.Path(__file__).resolve().parent
UI=ROOT.parent/'iotmanager-svelte-reconstruction'
PORTS=(18884,9001,8765,8766,5174)

def stamp(): return datetime.datetime.now().astimezone().isoformat(timespec='milliseconds')
def available(port):
    try:
        with socket.socket() as s:
            s.setsockopt(socket.SOL_SOCKET,socket.SO_REUSEADDR,1);s.bind(('127.0.0.1',port))
        return True
    except OSError:return False

def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--esp',help='IPv4 or hostname of real device (read-only proxy)');p.add_argument('--esp-only',action='store_true',help='only Vite with ESP proxy; no virtual controllers/broker');a=p.parse_args()
    if a.esp_only and not a.esp:p.error('--esp-only requires --esp')
    if a.esp and not re.fullmatch(r'(?:[a-zA-Z0-9-]+\.)*[a-zA-Z0-9-]+',a.esp):p.error('Invalid ESP hostname/IP')
    os.umask(0o077)
    lock=open(ROOT/'.stack.lock','a');
    try:fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
    except BlockingIOError:sys.exit('Stack already running in this directory. Stop it with Ctrl+C.')
    ports=(5174,) if a.esp_only else PORTS
    busy=[str(n) for n in ports if not available(n)]
    if busy:sys.exit('Ports occupied: '+', '.join(busy)+'. Stop old test processes first; no processes killed.')
    if not (UI/'node_modules/.bin/vite').exists():sys.exit('Run npm install in '+str(UI))
    if not a.esp_only and not (ROOT/'mqtt-local/passwd').is_file():sys.exit('Initialize broker passwords once with ./start-broker.sh, then Ctrl+C.')
    logdir=ROOT/'logs';logdir.mkdir(exist_ok=True);path=logdir/('iotm-'+datetime.datetime.now().strftime('%Y%m%d-%H%M%S-%f')+'.log')
    procs=[];threads=[];mutex=threading.Lock();stopping=threading.Event()
    with path.open('x',encoding='utf8',buffering=1) as log:
        def out(name,line):
            with mutex:
                text=f'{stamp()} [{name}] {line.rstrip()}';print(text,flush=True);log.write(text+'\n')
        def launch(name,cmd,cwd,extra=None):
            env={**os.environ,'PYTHONUNBUFFERED':'1','NO_COLOR':'1','IOTM_TRACE':'1','VITE_IOTM_TRACE':'1'};env.pop('IOTM_MQTT_PASSWORD',None);env.pop('IOTM_ESP_HOST',None);env.pop('IOTM_ESP_ONLY',None);env.update(extra or {})
            proc=subprocess.Popen(cmd,cwd=cwd,env=env,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,stdin=subprocess.DEVNULL,text=True,encoding='utf8',errors='replace',bufsize=1,start_new_session=True)
            procs.append((name,proc));out(name,f'Started PID={proc.pid}')
            def pump():
                for line in proc.stdout:out(name,line)
            t=threading.Thread(target=pump,daemon=True);threads.append(t);t.start();return proc
        def waitport(port,proc):
            deadline=time.monotonic()+90
            while time.monotonic()<deadline and not stopping.is_set():
                if proc.poll() is not None:raise RuntimeError(f'Process exited {proc.returncode} before port {port} ready')
                try:
                    with socket.create_connection(('127.0.0.1',port),timeout=.3):return
                except OSError:time.sleep(.25)
            raise RuntimeError(f'Port {port} not ready')
        def stop(*_):stopping.set()
        signal.signal(signal.SIGTERM,stop);signal.signal(signal.SIGINT,stop)
        print('LOG:',path,flush=True)
        status=0
        try:
            if not a.esp_only:
                secret=getpass.getpass('Пароль MQTT bridge: ')
                if not secret:raise RuntimeError('Empty password')
                broker=launch('MOSQUITTO',['bash','start-broker.sh'],ROOT);waitport(18884,broker);waitport(9001,broker)
                lab=launch('LAB001',['bash','start.sh'],ROOT);waitport(8765,lab)
                lab2=launch('LAB002',['bash','start.sh','--port','8766','--state',str(ROOT/'state-lab2'),'--device-id','LAB002'],ROOT);waitport(8766,lab2)
                launch('BRIDGE',['bash','start-mqtt.sh','--target','lab2=8766'],ROOT,{'IOTM_MQTT_PASSWORD':secret});del secret
            ui=launch('VITE',['npm','run','dev'],UI,{'IOTM_ESP_HOST':a.esp,'IOTM_ESP_ONLY':'1' if a.esp_only else '0'} if a.esp else {});waitport(5174,ui)
            out('STACK','Open http://127.0.0.1:5174/'+('?mode=esp-proxy#/diagnostics' if a.esp else '#/connection'))
            out('STACK','Ctrl+C to stop all managed processes and finish log')
            while not stopping.wait(.5):
                for name,proc in procs:
                    if proc.poll() is not None:raise RuntimeError(f'{name} exited {proc.returncode}')
        except (Exception,KeyboardInterrupt) as e:out('STACK',f'Stop: {e}');status=1
        finally:
            for _,proc in reversed(procs):
                if proc.poll() is None:
                    try:os.killpg(proc.pid,signal.SIGTERM)
                    except ProcessLookupError:pass
            deadline=time.monotonic()+5
            for _,proc in procs:
                try:proc.wait(timeout=max(.1,deadline-time.monotonic()))
                except subprocess.TimeoutExpired:
                    try:os.killpg(proc.pid,signal.SIGKILL)
                    except ProcessLookupError:pass
                    proc.wait()
            for t in threads:t.join(timeout=2)
            out('STACK','Finished. Log: '+str(path))
    return status
if __name__=='__main__':sys.exit(main())
