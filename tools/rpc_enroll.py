#!/usr/bin/env python3
"""One-device local USB enrollment; requires explicit maintenance firmware."""
import argparse
import os
import stat
import sys
import time
from pathlib import Path
import rpc_keyring

def read_key(device):
    name = rpc_keyring.filename(device)
    dfd = rpc_keyring.open_directory(rpc_keyring.DEFAULT_DIR)
    try:
        fd = os.open(name, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=dfd)
        try:
            info = os.fstat(fd)
            if (not stat.S_ISREG(info.st_mode) or info.st_uid != os.getuid()
                    or stat.S_IMODE(info.st_mode) != 0o600 or info.st_size != 32
                    or info.st_nlink != 1):
                raise ValueError("Invalid key file")
            key = os.read(fd,33)
            if len(key) != 32 or key in (bytes(32), b"\xff"*32):
                raise ValueError("Invalid key")
            return key
        finally:
            os.close(fd)
    finally:
        os.close(dfd)

def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("device")
    p.add_argument("--port", required=True)
    a = p.parse_args()
    try:
        rpc_keyring.filename(a.device)
        port = Path(a.port).resolve(strict=True)
        if not str(port).startswith("/dev/tty") or not stat.S_ISCHR(port.stat().st_mode):
            raise ValueError("Select a local serial character device")
        import serial
        if input("Confirm physical device " + a.device + " on " + str(port) +
                 " (type YES): ") != "YES":
            return 1
        with serial.Serial(str(port),115200,timeout=0.5,write_timeout=2,exclusive=True) as s:
            ready = b"RPC ENROLL READY " + a.device.encode("ascii")
            until = time.monotonic()+20
            while time.monotonic() < until:
                line = s.read_until(b"\n",256).strip()
                if line.startswith(b"RPC ENROLL READY "):
                    if line != ready:
                        print("Device identity mismatch; nothing sent.",file=sys.stderr)
                        return 1
                    break
            else:
                print("No matching maintenance firmware ready; nothing sent.",file=sys.stderr)
                return 1
            key = read_key(a.device)
            # Never echo, log, or put key material in arguments or temporary files.
            s.write(b"ENROLL "+a.device.encode("ascii")+b" "+key.hex().encode("ascii")+b"\n")
            s.flush()
            del key
            until = time.monotonic()+20
            while time.monotonic() < until:
                line = s.read_until(b"\n",256).strip()
                if line == b"RPC ENROLL RESULT STORED_VERIFIED":
                    print("STORED_VERIFIED (remote RPC remains disabled)")
                    return 0
                if line.startswith(b"RPC ENROLL RESULT "):
                    print("Enrollment refused or failed. Do not erase or retry blindly.",file=sys.stderr)
                    return 1
            print("Result unknown. Check firmware status before retrying.",file=sys.stderr)
            return 1
    except (OSError, ValueError, ImportError, EOFError):
        print("Local enrollment error. Verify port, permissions, key file and pyserial.",file=sys.stderr)
        return 1
    except KeyboardInterrupt:
        return 130

if __name__ == "__main__":
    sys.exit(main())
