#!/usr/bin/env python3
"""Local offline key generation for IoTManager RPC (Linux). No network I/O."""
import argparse
import os
from pathlib import Path
import re
import secrets
import stat
import sys

DEFAULT_DIR = Path.home() / '.config' / 'iotmanager-rpc' / 'keys'


def filename(device):
    if not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9_-]{0,47}', device):
        raise ValueError('Invalid device identifier')
    return device + '.key'


def open_directory(directory):
    directory.mkdir(mode=0o700, parents=True, exist_ok=True)
    fd = os.open(directory, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    info = os.fstat(fd)
    if info.st_uid != os.getuid() or stat.S_IMODE(info.st_mode) != 0o700:
        os.close(fd)
        raise ValueError('Key directory must be owned by you with mode 0700')
    return fd


def validate(fd, name):
    if not stat.S_ISREG(os.stat(name, dir_fd=fd, follow_symlinks=False).st_mode):
        raise ValueError('Key path must be a regular file')
    key_fd = os.open(name, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=fd)
    try:
        info = os.fstat(key_fd)
        if (not stat.S_ISREG(info.st_mode) or info.st_uid != os.getuid()
                or stat.S_IMODE(info.st_mode) != 0o600 or info.st_size != 32
                or info.st_nlink != 1):
            raise ValueError('Key file must be a private regular 32-byte file (0600)')
    finally:
        os.close(key_fd)


def create(fd, name):
    try:
        os.stat(name, dir_fd=fd, follow_symlinks=False)
    except FileNotFoundError:
        pass
    else:
        raise FileExistsError(name)
    temp = '.new-' + secrets.token_hex(16)
    key_fd = os.open(temp, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW,
                     0o600, dir_fd=fd)
    try:
        with os.fdopen(key_fd, 'wb') as handle:
            os.fchmod(handle.fileno(), 0o600)
            handle.write(secrets.token_bytes(32))
            handle.flush()
            os.fsync(handle.fileno())
        # Publish without replacing any existing file, even during concurrent runs.
        os.link(temp, name, src_dir_fd=fd, dst_dir_fd=fd, follow_symlinks=False)
    finally:
        os.unlink(temp, dir_fd=fd)
    os.fsync(fd)
    validate(fd, name)


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('action', choices=['create', 'status'])
    parser.add_argument('device')
    parser.add_argument('--directory', type=Path, default=DEFAULT_DIR)
    args = parser.parse_args(argv)
    try:
        name = filename(args.device)
        fd = open_directory(args.directory)
        try:
            if args.action == 'create':
                create(fd, name)
            else:
                validate(fd, name)
        finally:
            os.close(fd)
    except FileExistsError:
        print('Key already exists; not replaced.', file=sys.stderr)
        return 1
    except (OSError, ValueError) as exc:
        print('Key operation failed: ' + str(exc), file=sys.stderr)
        return 1
    print(args.device + ': ' + ('created' if args.action == 'create' else 'present')
          + ' (local only; not enrolled on controller)')
    return 0


if __name__ == '__main__':
    sys.exit(main())
