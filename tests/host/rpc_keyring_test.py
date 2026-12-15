import contextlib
import io
import os
from pathlib import Path
import stat
from types import SimpleNamespace
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / 'tools'))
import rpc_keyring


class KeyringTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name) / 'keys'
        self.addCleanup(self.tmp.cleanup)

    def invoke(self, action, device):
        out, err = io.StringIO(), io.StringIO()
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            code = rpc_keyring.main([action, device, '--directory', str(self.root)])
        return SimpleNamespace(returncode=code, stdout=out.getvalue().encode(),
                               stderr=err.getvalue().encode())

    def test_create_and_status(self):
        result = self.invoke('create', 'device-A')
        self.assertEqual(result.returncode, 0, result.stderr)
        key = self.root / 'device-A.key'
        self.assertEqual(len(key.read_bytes()), 32)
        self.assertEqual(stat.S_IMODE(key.stat().st_mode), 0o600)
        self.assertEqual(stat.S_IMODE(self.root.stat().st_mode), 0o700)
        self.assertNotIn(key.read_bytes().hex().encode(), result.stdout + result.stderr)
        self.assertEqual(self.invoke('status', 'device-A').returncode, 0)

    def test_independent_keys(self):
        self.assertEqual(self.invoke('create', 'device-A').returncode, 0)
        self.assertEqual(self.invoke('create', 'device-B').returncode, 0)
        self.assertNotEqual((self.root / 'device-A.key').read_bytes(),
                            (self.root / 'device-B.key').read_bytes())

    def test_no_overwrite(self):
        self.assertEqual(self.invoke('create', 'device-A').returncode, 0)
        key = self.root / 'device-A.key'
        old = key.read_bytes()
        self.assertNotEqual(self.invoke('create', 'device-A').returncode, 0)
        self.assertEqual(key.read_bytes(), old)
        self.assertEqual(list(self.root.iterdir()), [key])

    def test_missing_and_invalid_id(self):
        self.assertNotEqual(self.invoke('status', 'missing').returncode, 0)
        self.assertNotEqual(self.invoke('create', '../escape').returncode, 0)

    def test_unsafe_directory(self):
        self.root.mkdir(mode=0o755)
        os.chmod(self.root, 0o755)
        self.assertNotEqual(self.invoke('create', 'device-A').returncode, 0)

    def test_unsafe_file(self):
        self.assertEqual(self.invoke('create', 'device-A').returncode, 0)
        key = self.root / 'device-A.key'
        key.chmod(0o644)
        self.assertNotEqual(self.invoke('status', 'device-A').returncode, 0)
        key.chmod(0o600)
        key.write_bytes(b'invalid')
        self.assertNotEqual(self.invoke('status', 'device-A').returncode, 0)

    def test_symlink(self):
        self.root.mkdir(mode=0o700)
        outside = Path(self.tmp.name) / 'outside'
        outside.write_bytes(b'x' * 32)
        (self.root / 'device-A.key').symlink_to(outside)
        self.assertNotEqual(self.invoke('create', 'device-A').returncode, 0)
        self.assertNotEqual(self.invoke('status', 'device-A').returncode, 0)
        self.assertEqual(outside.read_bytes(), b'x' * 32)


if __name__ == '__main__':
    unittest.main()
