import importlib.util, socket, tempfile, unittest
from pathlib import Path
from unittest.mock import patch
from mqtt_bridge import lock_bridge
import mqtt_bridge
spec=importlib.util.spec_from_file_location('launcher',Path(__file__).with_name('start-all.py'));launcher=importlib.util.module_from_spec(spec);spec.loader.exec_module(launcher)
class LauncherTest(unittest.TestCase):
    def test_port_occupied(self):
        with socket.socket() as s:
            s.bind(('127.0.0.1',0));s.listen();self.assertFalse(launcher.available(s.getsockname()[1]))
    def test_bridge_lock(self):
        with tempfile.TemporaryDirectory() as d,patch.object(mqtt_bridge,'__file__',str(Path(d)/'mqtt_bridge.py')):
            a=lock_bridge(18884)
            try:
                with self.assertRaises(SystemExit):lock_bridge(18884)
                with lock_bridge(18885):pass
            finally:a.close()
            with lock_bridge(18884):pass
if __name__=='__main__':unittest.main()
