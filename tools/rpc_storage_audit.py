#!/usr/bin/env python3
"""Read-only RPC storage preflight. Prints filenames and partition metadata, never file contents."""
import argparse
from pathlib import Path
import re
import struct
import subprocess

PATTERN = re.compile(rb'\b(?:EEPROM(?:Class)?|Preferences|nvs_[A-Za-z0-9_]+|flashEraseSector|flashWrite|spi_flash_erase_sector|esp_partition_write)\b')
SUFFIXES = {'.c', '.cc', '.cpp', '.h', '.hpp', '.ino'}


def scan(root):
    matches = []
    for directory in ('src', 'include', 'lib'):
        for path in sorted((root / directory).rglob('*')):
            if path.is_symlink() or not path.is_file() or path.suffix not in SUFFIXES:
                continue
            for n, line in enumerate(path.read_bytes().splitlines(), 1):
                if PATTERN.search(line):
                    matches.append((path.relative_to(root), n))
    return matches


def partitions(path):
    data = path.read_bytes()
    entries = []
    for offset in range(0, len(data) - 31, 32):
        magic, typ, sub, address, size, name, flags = struct.unpack_from('<HBBII16sI', data, offset)
        if magic in (0xffff, 0xebeb):
            break
        if magic != 0x50aa or size == 0:
            raise ValueError('Unrecognized partition entry')
        label = name.split(b'\0', 1)[0].decode('ascii')
        if not re.fullmatch(r'[A-Za-z0-9_-]+', label):
            raise ValueError('Unexpected partition label')
        entries.append((label, typ, sub, address, size))
    if not entries:
        raise ValueError('No partition entries')
    return entries


def eeprom_symbols(elf, nm):
    out = subprocess.check_output([str(nm), '-n', str(elf)], text=True, stderr=subprocess.DEVNULL)
    names = {'_FS_start', '_FS_end', '_EEPROM_start'}
    result = {}
    for line in out.splitlines():
        fields = line.split()
        if len(fields) == 3 and fields[2] in names:
            result[fields[2]] = int(fields[0], 16)
    return result


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--root', type=Path, default=Path.cwd())
    p.add_argument('--packages', type=Path, default=Path.home()/'.platformio/packages')
    a = p.parse_args()
    root = a.root.resolve()
    if not (root/'platformio.ini').is_file():
        p.error('Run from the firmware repository')
    print('Potential storage users (review code locally; comments may match):')
    for path, line in scan(root):
        print(f'  {path}:{line}')
    print('ESP8266 linker symbols from actual build:')
    elf = root/'.pio/build/esp8266_4mb/firmware.elf'
    nm_candidates = sorted(a.packages.glob('toolchain-xtensa*/bin/xtensa-lx106-elf-nm'))
    if elf.is_file() and nm_candidates:
        try:
            values = eeprom_symbols(elf, nm_candidates[0])
            for name, value in sorted(values.items()):
                print(f'  {name} = 0x{value:08x}')
            if len(values) != 3:
                print('  INCOMPLETE: missing symbols')
        except (OSError, subprocess.CalledProcessError, ValueError):
            print('  UNAVAILABLE: could not read ELF symbols')
    else:
        print('  UNAVAILABLE: firmware.elf or toolchain nm missing')
    print('ESP32 partition table from actual build:')
    try:
        for name, typ, sub, addr, size in partitions(root/'.pio/build/esp32_4mb/partitions.bin'):
            print(f'  {name}: type={typ:#04x} subtype={sub:#04x} offset={addr:#08x} size={size:#08x}')
    except (OSError, ValueError, UnicodeError, struct.error):
        print('  UNAVAILABLE: missing or unsupported partitions.bin')
    print('Read-only report. No claim of exclusive ownership or safe provisioning.')


if __name__ == '__main__':
    main()
