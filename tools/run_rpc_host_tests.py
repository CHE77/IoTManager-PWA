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
)
PYTHON = ('rpc_keyring', 'rpc_session_vectors')
CRYPTO = {'rpc_key_proof', 'rpc_session_keys'}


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
    json_dirs = [deps / board / 'ArduinoJson' / 'src' for board in ('esp8266_4mb', 'esp32_4mb')]
    if 'ARDUINOJSON_SRC' in os.environ:
        json_dirs = [Path(os.environ['ARDUINOJSON_SRC'])]
    json_src = next((d for d in json_dirs if (d / 'ArduinoJson.h').is_file()), None)
    if not json_src and 'local_settings_backend' in suites:
        if args.case or 'ARDUINOJSON_SRC' in os.environ:
            parser.error('set ARDUINOJSON_SRC to ArduinoJson 6.18.0/src')
        print('SKIP local_settings_backend: set ARDUINOJSON_SRC to ArduinoJson 6.18.0/src')
        suites.remove('local_settings_backend')
    flags = ['-std=c++11', '-Wall', '-Wextra', '-Werror', '-UNDEBUG',
             '-I' + str(root / 'include')]
    if not args.no_sanitizers:
        flags += ['-fsanitize=address,undefined', '-fno-omit-frame-pointer', '-no-pie']
    failures = []
    with tempfile.TemporaryDirectory(prefix='iotm-rpc-tests-') as work:
        for name in suites:
            print('\n=== ' + name + ' ===', flush=True)
            try:
                source = root / 'tests' / 'host'
                if name in CPP:
                    variants = (('', []),)
                    opt_in = '-DIOTM_RPC_LOCAL_SETTINGS_TRANSACTION=1'
                    if name == 'local_settings_mode_policy':
                        variants = (('default', []), ('transaction', [opt_in]))
                    elif name == 'local_settings_backend':
                        variants = (('', [opt_in, '-I' + str(source / 'settings_fakes'),
                                          '-I' + str(json_src)]),)
                    for variant, extra_flags in variants:
                        out = str(Path(work) / (name + variant))
                        cmd = [os.environ.get('CXX', 'g++'), *extra_flags, *flags,
                               str(source / (name + '_test.cpp')), '-o', out]
                        if name in CRYPTO:
                            cmd += ['-lcrypto']
                        subprocess.run(cmd, check=True, timeout=120)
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
