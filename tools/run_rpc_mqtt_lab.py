#!/usr/bin/python3
"""G6/G11/H5 opt-in lab. Only fresh loopback listeners, certificates and synthetic data."""
import argparse
from contextlib import ExitStack, contextmanager
from datetime import datetime, timedelta, timezone
from ipaddress import ip_address
from pathlib import Path
import shutil
import socket
import subprocess
import tempfile
import time

from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from cryptography.x509.oid import NameOID

ROOT = Path(__file__).resolve().parents[1]
LOOPBACK = '127.0.0.1'


def certificates(work):
    now = datetime.now(timezone.utc)
    encoding = serialization.Encoding.PEM
    for role in ('ca', 'server', 'device', 'reader', 'observer'):
        key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
        subject = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, role)])
        if role == 'ca':
            issuer, signing_key = subject, key
        cert = (x509.CertificateBuilder().subject_name(subject).issuer_name(issuer)
                .public_key(key.public_key()).serial_number(x509.random_serial_number())
                .not_valid_before(now - timedelta(minutes=1))
                .not_valid_after(now + timedelta(hours=1))
                .add_extension(x509.BasicConstraints(ca=role == 'ca', path_length=None), True))
        if role == 'server':
            cert = cert.add_extension(x509.SubjectAlternativeName(
                [x509.IPAddress(ip_address(LOOPBACK)), x509.DNSName('localhost')]), False)
        (work / (role + '.crt')).write_bytes(cert.sign(signing_key, hashes.SHA256()).public_bytes(encoding))
        if role != 'ca':
            path = work / (role + '.key')
            path.touch(mode=0o600)
            path.write_bytes(key.private_bytes(encoding, serialization.PrivateFormat.PKCS8,
                                              serialization.NoEncryption()))


def loopback_ports():
    with socket.socket() as tcp, socket.socket() as ws:
        for sock in (tcp, ws):
            sock.bind((LOOPBACK, 0))
        return (tcp.getsockname()[1], ws.getsockname()[1])


def broker_config(work):
    ports = loopback_ports()
    base = '/' + 'x'*100 + '/' + 'y'*23 + '/rpc/v1/reader_1/'
    lines = []
    for role, request, reply in [('device','read','write'),('reader','write','read')]:
        lines.append('user ' + role)
        for scope in ('settingsSafe','configIndex','catalog','bindings'):
            lines.extend([f'topic {request} {base}{scope}/get', f'topic {reply} {base}{scope}/reply'])
    (work / 'acl').write_text('\n'.join(lines)+'\nuser observer\ntopic readwrite /fixture/health\n')
    (work / 'acl').chmod(0o600)
    config = ('allow_anonymous false\npersistence false\nretain_available false\n'
              'acl_file acl\nmax_packet_size 512\n')
    for port, protocol in zip(ports, ('mqtt', 'websockets')):
        config += (f'listener {port} {LOOPBACK}\nprotocol {protocol}\nsocket_domain ipv4\n'
                   'cafile ca.crt\ncertfile server.crt\nkeyfile server.key\n'
                   'require_certificate true\nuse_identity_as_username true\n')
    (work / 'lab.conf').write_text(config)
    return ports


def classic_config(work):
    # Separate disposable broker. Retained Classic metadata must never
    # change the settings broker's mTLS, ACL or no-retain requirements.
    tcp, ws = loopback_ports()
    prefix = '/' + 'x'*100
    device = prefix + '/' + 'y'*23
    # The disposable Classic device also publishes two synthetic display rows.
    (work / 'publisher.acl').write_text(
        f'topic read {prefix}\ntopic write {device}/info\ntopic write {device}/config\n')
    (work / 'browser.acl').write_text(
        f'topic write {prefix}\ntopic read {device}/info\ntopic read {device}/config\n')
    config = 'per_listener_settings true\npersistence false\nmax_packet_size 2048\n'
    for port, protocol, role in ((tcp, 'mqtt', 'publisher'), (ws, 'websockets', 'browser')):
        config += (f'listener {port} {LOOPBACK}\nprotocol {protocol}\nsocket_domain ipv4\n'
                   f'allow_anonymous true\nacl_file {role}.acl\n')
    (work / 'classic.conf').write_text(config)
    return tcp, ws


@contextmanager
def running_broker(broker, work, name):
    log = work / (name + '.log')
    with log.open('wb') as output:
        process = subprocess.Popen([broker, '-c', name + '.conf'], cwd=work, stdout=output,
                                   stderr=subprocess.STDOUT)
        try:
            for _ in range(100):
                if process.poll() is not None:
                    raise RuntimeError(f'{name} broker failed to start. Check MQTT/WS support.')
                if ' running' in log.read_text():
                    break
                time.sleep(0.05)
            else:
                raise TimeoutError(f'{name} broker did not report readiness')
            yield
        finally:
            if process.poll() is None:
                process.terminate()
                try:
                    process.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    process.kill()
                    process.wait()


def compile_device(work):
    source = ROOT / 'tests/host'
    deps = ROOT / '.pio/libdeps/esp8266_4mb'
    mqtt = deps / 'PubSubClient/src'
    flags = ['g++', '-std=c++11', '-Wall', '-Wextra', '-Werror', '-fsanitize=address,undefined',
             '-fno-omit-frame-pointer', '-no-pie', '-DESP8266=1', '-DIOTM_RPC_LOCAL_SETTINGS_TRANSACTION=1',
             '-DIOTM_RPC_LOCAL_SETTINGS_RECOVERY=1', '-DIOTM_MQTT_LAB_CLOCK=1']
    for path in (source / 'settings_fakes', source / 'mqtt_fakes', deps / 'ArduinoJson/src',
                 mqtt, ROOT / 'include'):
        flags += ['-I', path]
    subprocess.run([*flags, '-Wno-error=sign-compare', '-c', mqtt / 'PubSubClient.cpp',
                    '-o', work / 'mqtt.o'], check=True, timeout=120)
    subprocess.run([*flags, source / 'rpc_mqtt_lab.cpp', work / 'mqtt.o', '-lcrypto',
                    '-o', work / 'device'], check=True, timeout=120)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('client', type=Path, help='iotmanager-svelte-reconstruction checkout')
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument('--interactive', action='store_true', help='G11 owner and reader pages on loopback')
    mode.add_argument('--check-live', action='store_true', help='G11 automated interactive lab checks')
    mode.add_argument('--check-pwa', action='store_true', help='H5 owner to Classic PWA in headless Chrome')
    args = parser.parse_args()
    live = args.interactive or args.check_live or args.check_pwa
    if args.check_pwa:
        chrome = shutil.which('google-chrome') or shutil.which('chromium')
        if not chrome:
            parser.error('H5 requires a local google-chrome or chromium executable')
    script = (args.client / 'scripts' / ('settings-live.mjs' if live else 'test-settings-mqtt.mjs')).resolve(strict=True)
    broker = shutil.which('mosquitto') or '/usr/sbin/mosquitto'
    with tempfile.TemporaryDirectory(prefix='iotm-g6-') as tmp:
        work = Path(tmp)
        if live:
            # H2/H3 storage lives only for the lifetime of this isolated broker.
            (work / 'rename.live').write_text(
                '{"revision":1,"receipts":[],"settings":{"name":"Теплица","timezone":2,'
                '"weblogin":"u","webpass":"dummy","ap":"Lab-AP","nested":{"id":42}}}',
                encoding='utf-8')
        compile_device(work)
        certificates(work)
        ports = broker_config(work)
        with ExitStack() as stack:
            stack.enter_context(running_broker(broker, work, 'lab'))
            command = ['node', script, *map(str, ports)]
            if args.check_live:
                command.append('--check')
            elif args.check_pwa:
                classic = classic_config(work)
                stack.enter_context(running_broker(broker, work, 'classic'))
                command.extend(['--check-pwa', *map(str, classic), chrome])
            subprocess.run(command, cwd=work, check=True, timeout=3100 if args.interactive else 90)


if __name__ == '__main__':
    try:
        main()
    except KeyboardInterrupt:
        print('Стенд остановлен.')
