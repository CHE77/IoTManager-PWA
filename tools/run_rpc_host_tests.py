#!/usr/bin/env python3
"""Run all RPC host regression suites with public/synthetic fixtures only."""
import argparse
import os
from pathlib import Path
import subprocess
import sys
import tempfile

CPP = (
    'rpc_access_policy', 'rpc_session_lease', 'rpc_storage_layout',
    'rpc_storage_record', 'rpc_storage_fixture', 'rpc_enrollment_record',
    'rpc_name_validation', 'rpc_rename_transaction', 'rpc_settings_commit',
    'rpc_key_proof', 'rpc_session_keys', 'rpc_mqtt_tls_policy',
    'rpc_device_info_refresh', 'rpc_settings_disk', 'rpc_local_save_policy',
    'rpc_rename_disk', 'local_settings_write_gate', 'local_settings_publication',
    'local_settings_mode_policy', 'local_settings_boot_recovery', 'local_settings_backend',
    'local_settings_recovery', 'local_settings_recovery_backend', 'local_settings_littlefs',
    'rpc_settings_snapshot', 'rpc_settings_session', 'rpc_mqtt_delivery', 'rpc_settings_protocol',
    'rpc_settings_channel', 'rpc_settings_selftest', 'rpc_rename_lab', 'rpc_config_manifest', 'rpc_catalog',
    'rpc_bindings', 'local_scenario_littlefs', 'local_scenario_activation', 'local_scenario_mode',
)
PYTHON = ('rpc_keyring', 'rpc_session_vectors')
E2_BACKENDS = ('local_settings_recovery_backend', 'rpc_settings_snapshot', 'rpc_settings_session',
               'rpc_mqtt_delivery', 'rpc_settings_protocol', 'rpc_settings_channel',
               'rpc_settings_selftest', 'rpc_rename_lab', 'rpc_config_manifest', 'rpc_catalog', 'rpc_bindings')
LITTLEFS = ('local_settings_littlefs', 'local_scenario_littlefs', 'local_scenario_activation')
CRYPTO = {'rpc_key_proof', 'rpc_session_keys', 'local_settings_recovery',
          *LITTLEFS, *E2_BACKENDS}
BACKENDS = ('local_settings_backend', *E2_BACKENDS)


def littlefs_objects(src, work, sanitize):
    objects = []
    for unit in ('lfs', 'lfs_util'):
        objects.append(str(Path(work) / (unit + '.o')))
        subprocess.run([os.environ.get('CC', 'gcc'), '-std=c99', *sanitize,
                        '-DLFS_NO_DEBUG', '-DLFS_NO_WARN', '-DLFS_NO_ERROR',
                        '-c', str(src / (unit + '.c')), '-o', objects[-1]],
                       check=True, timeout=120)
    return objects


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--case', choices=CPP + PYTHON, action='append',
                        help='Run selected suites; default runs every suite')
    parser.add_argument('--no-sanitizers', action='store_true')
    args = parser.parse_args()
    root = Path(__file__).resolve().parents[1]
    suites = args.case or list(CPP + PYTHON)
    # Reuse the pinned firmware library without running PlatformIO or downloading.
    deps = root / '.pio' / 'libdeps'
    mqtt_dirs = [deps / board / 'PubSubClient' / 'src' for board in ('esp8266_4mb', 'esp32_4mb')]
    if 'PUBSUBCLIENT_SRC' in os.environ:
        mqtt_dirs = [Path(os.environ['PUBSUBCLIENT_SRC'])]
    mqtt_src = next((d for d in mqtt_dirs if (d / 'PubSubClient.cpp').is_file()), None)
    if 'rpc_mqtt_delivery' in suites and not mqtt_src:
        if args.case or 'PUBSUBCLIENT_SRC' in os.environ:
            parser.error('set PUBSUBCLIENT_SRC to PubSubClient 2.8/src')
        print('SKIP rpc_mqtt_delivery: set PUBSUBCLIENT_SRC to PubSubClient 2.8/src')
        suites.remove('rpc_mqtt_delivery')
    json_dirs = [deps / board / 'ArduinoJson' / 'src' for board in ('esp8266_4mb', 'esp32_4mb')]
    if 'ARDUINOJSON_SRC' in os.environ:
        json_dirs = [Path(os.environ['ARDUINOJSON_SRC'])]
    json_src = next((d for d in json_dirs if (d / 'ArduinoJson.h').is_file()), None)
    for backend in BACKENDS:
        if json_src or backend not in suites:
            continue
        if args.case or 'ARDUINOJSON_SRC' in os.environ:
            parser.error('set ARDUINOJSON_SRC to ArduinoJson 6.18.0/src')
        print(f'SKIP {backend}: set ARDUINOJSON_SRC to ArduinoJson 6.18.0/src')
        suites.remove(backend)
    core = Path(os.environ.get('PLATFORMIO_CORE_DIR', Path.home() / '.platformio'))
    sdk = core / 'packages' / 'framework-arduinoespressif8266@3.30002.0'
    lfs = Path(os.environ.get('LITTLEFS_SRC', sdk / 'libraries/LittleFS/lib/littlefs'))
    for test in LITTLEFS:
        if test not in suites or (lfs / 'lfs.c').is_file():
            continue
        if args.case or 'LITTLEFS_SRC' in os.environ:
            parser.error('set LITTLEFS_SRC to the directory containing lfs.c and lfs_util.c')
        print(f'SKIP {test}: set LITTLEFS_SRC to the SDK LittleFS sources')
        suites.remove(test)
    flags = ['-std=c++11', '-Wall', '-Wextra', '-Werror', '-UNDEBUG',
             '-I' + str(root / 'include')]
    sanitize = [] if args.no_sanitizers else [
        '-fsanitize=address,undefined', '-fno-omit-frame-pointer', '-no-pie']
    flags += sanitize
    failures = []
    with tempfile.TemporaryDirectory(prefix='iotm-rpc-tests-') as work:
        for name in suites:
            print('\n=== ' + name + ' ===', flush=True)
            try:
                source = root / 'tests' / 'host'
                if name in CPP:
                    variants = (('', []),)
                    opt_in = '-DIOTM_RPC_LOCAL_SETTINGS_TRANSACTION=1'
                    recovery = '-DIOTM_RPC_LOCAL_SETTINGS_RECOVERY=1'
                    proof = '-DIOTM_RPC_KEY_PROOF=1'
                    diagnostic = '-DIOTM_RPC_SETTINGS_SELFTEST=1'
                    if name == 'local_scenario_activation':
                        fake = '-I' + str(source / 'scenario_fakes')
                        variants = (('legacy', [fake]), ('j2', [fake, '-DIOTM_LOCAL_SCENARIO_J2=1']))
                    elif name == 'local_scenario_mode':
                        j4 = ['-DIOTM_LOCAL_SCENARIO_J4=1', '-DIOTM_LOCAL_SCENARIO_J2=1',
                              '-DESP8266=1', '-Desp8266_4mb=1', opt_in, recovery]
                        variants = (('default', []), ('j4', j4))
                        invalid = [j4[:i] + j4[i+1:] for i in (1, 2, 3, 5)]
                        invalid += [[*j4, '-DIOTM_RPC_LOCAL_ENROLLMENT=1'],
                                    [*j4, '-DIOTM_RPC_STORAGE_FIXTURE=1'],
                                    ['-DIOTM_LOCAL_SCENARIO_J4=2']]
                        for options in invalid:
                            cmd = [os.environ.get('CXX', 'g++'), *flags, *options, '-fsyntax-only',
                                   str(source / (name + '_test.cpp'))]
                            rejected = subprocess.run(cmd, capture_output=True, text=True, timeout=30)
                            if not rejected.returncode or 'scenario j4' not in rejected.stderr.lower():
                                raise subprocess.SubprocessError('scenario J4 guard not enforced')
                    elif name == 'local_settings_mode_policy':
                        reviewed = [opt_in, recovery, proof, diagnostic]
                        variants = (('default', []), ('transaction', [opt_in]),
                                    ('recovery', [opt_in, recovery]), ('selftest', reviewed))
                        invalid = ([opt_in, proof, diagnostic], [opt_in, recovery, diagnostic],
                                   [opt_in, recovery, proof, '-DIOTM_RPC_SETTINGS_SELFTEST=2'],
                                   [*reviewed, '-DIOTM_RPC_STORAGE_FIXTURE=1'],
                                   [*reviewed, '-DIOTM_RPC_LOCAL_ENROLLMENT=1'])
                        for options in invalid:
                            cmd = [os.environ.get('CXX', 'g++'), *flags, *options, '-fsyntax-only',
                                   str(source / (name + '_test.cpp'))]
                            rejected = subprocess.run(cmd, capture_output=True, text=True, timeout=30)
                            if not rejected.returncode or 'settings self-test' not in rejected.stderr.lower():
                                raise subprocess.SubprocessError('self-test guard not enforced')
                    elif name in BACKENDS:
                        extra = [opt_in, '-I' + str(source / 'settings_fakes'), '-I' + str(json_src)]
                        if name in E2_BACKENDS:
                            extra.append(recovery)
                        if name == 'rpc_settings_selftest':
                            extra += [diagnostic, proof]
                        variants = (('', extra),)
                    for variant, extra_flags in variants:
                        out = str(Path(work) / (name + variant))
                        cmd = [os.environ.get('CXX', 'g++'), *extra_flags, *flags,
                               str(source / (name + '_test.cpp')), '-o', out]
                        if name in LITTLEFS:
                            cmd += ['-I' + str(lfs), *littlefs_objects(lfs, work, sanitize)]
                        if name == 'rpc_mqtt_delivery':
                            mqtt_flags = ['-DESP8266=1', '-I' + str(source / 'mqtt_fakes'),
                                          '-I' + str(mqtt_src)]
                            obj = str(Path(work) / 'PubSubClient.o')
                            # 2.8 publish_P compares signed and unsigned lengths.
                            # Keep -Werror on the adapter and test.
                            subprocess.run([cmd[0], *flags, *mqtt_flags, '-Wno-error=sign-compare',
                                            '-c', str(mqtt_src / 'PubSubClient.cpp'), '-o', obj],
                                           check=True, timeout=120)
                            cmd += [*mqtt_flags, obj]
                        if name in CRYPTO:
                            cmd += ['-lcrypto']
                        subprocess.run(cmd, check=True, timeout=120)
                        if name == 'rpc_rename_lab':
                            (Path(work) / 'rename-test-only').touch()
                            subprocess.run([out], cwd=work, check=True, timeout=30)
                        else:
                            subprocess.run([out], check=True, timeout=30)
                else:
                    subprocess.run([sys.executable, str(source / (name + '_test.py'))],
                                   check=True, timeout=30)
            except (OSError, subprocess.SubprocessError) as exc:
                failures.append(name)
                print('FAILED: ' + type(exc).__name__, file=sys.stderr, flush=True)
    print(f'\nHost suites: {len(suites)-len(failures)}/{len(suites)} passed')
    if failures:
        print('Failed: ' + ', '.join(failures), file=sys.stderr)
    return bool(failures)


if __name__ == '__main__':
    sys.exit(main())
