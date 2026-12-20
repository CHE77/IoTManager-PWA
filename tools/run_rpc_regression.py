#!/usr/bin/python3
"""Run synthetic firmware, PWA and isolated broker checks in parallel."""
import argparse
import shlex
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path
import subprocess
import sys
import tempfile
import time

ROOT = Path(__file__).resolve().parents[1]


def run(name, directory, command):
    started = time.monotonic()
    try:
        # Broker runners own their child cleanup and per-step timeouts.
        result = subprocess.run(command, cwd=directory, text=True, errors='replace',
                                stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                                timeout=None if name.startswith('mqtt-') else 600)
    except (OSError, subprocess.TimeoutExpired) as error:
        return False, type(error).__name__
    lines = result.stdout.splitlines()
    skipped = any(line.startswith('SKIP ') or
                  (line.startswith(('ℹ skipped ', '# skipped ')) and not line.endswith(' 0'))
                  for line in lines)
    ok = result.returncode == 0 and not skipped
    if name == 'build':
        ok = ok and (Path(command[-1]) / 'sw.js').is_file()
    summary = [line for line in lines if line.startswith(
        ('Host suites:', 'G6 passed', 'G11 passed', 'G12 settings:', 'H5 passed', 'I5 passed', 'I5 browser passed',
         'I6 passed', 'I6 browser passed', 'I7 passed', 'I7 browser passed', 'ℹ pass ', '# pass ', 'SKIP '))]
    if not ok:
        summary.append('Run separately in ' + str(directory) + ' — ' + shlex.join(map(str, command)))
    return ok, f'{time.monotonic()-started:.1f}s ' + ' '.join(summary)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('client', type=Path, help='trusted iotmanager-svelte-reconstruction checkout')
    parser.add_argument('--jobs', type=int, choices=range(1, 5), default=3)
    parser.add_argument('--with-pwa', action='store_true', help='Also run the H5 Chrome rename workflow')
    args = parser.parse_args()
    client = args.client.resolve()
    for path in ('package.json', 'scripts/settings-live.mjs', 'scripts/test-settings-mqtt.mjs'):
        if not (client / path).is_file():
            parser.error(f'missing {path} in the selected client')
    lab = [sys.executable, 'tools/run_rpc_mqtt_lab.py', str(client)]
    failed = []
    with tempfile.TemporaryDirectory(prefix='iotm-regression-') as tmp:
        tasks = {
            'mqtt-live': (ROOT, [*lab, '--check-live']),
            'firmware': (ROOT, [sys.executable, 'tools/run_rpc_host_tests.py']),
            'client': (client, ['npm', 'test']),
            'build': (client, ['npm', 'run', 'build', '--', '--outDir', tmp]),
            'mqtt-reconnect': (ROOT, lab),
        }
        if args.with_pwa:
            tasks['mqtt-pwa'] = (ROOT, [*lab, '--check-pwa'])
        with ThreadPoolExecutor(max_workers=args.jobs) as pool:
            futures = {pool.submit(run, name, *task): name for name, task in tasks.items()}
            for future in as_completed(futures):
                name = futures[future]
                ok, detail = future.result()
                print('PASS' if ok else 'FAIL', name, detail, flush=True)
                if not ok:
                    failed.append(name)
    print(f'Regression groups: {len(tasks)-len(failed)}/{len(tasks)} passed')
    return bool(failed)


if __name__ == '__main__':
    sys.exit(main())
