"""Public deterministic test fixtures only; no real keys, network or devices."""
import unittest
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.kdf.hkdf import HKDF
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.exceptions import InvalidTag


class SessionVectors(unittest.TestCase):
    def test_public_vectors(self):
        master = bytes(range(32))
        salt = bytes(range(32, 64))
        def derive(direction):
            return HKDF(algorithm=hashes.SHA256(), length=32, salt=salt,
                        info=b'IoTM RPC v1 session ' + direction + b' AES-256-GCM').derive(master)
        c2d, d2c = derive(b'c2d'), derive(b'd2c')
        self.assertEqual(c2d.hex(), '39ba9b1e0079bd9ce9f40d1c6f530042e4461f8fc25333160d30ffd3ce14d639')
        self.assertEqual(d2c.hex(), '1ced4e3e416f060dabf7420e06fd428ec6efb0dfd4d0d10aec5a1c8443d44e64')
        iv, aad, plain = bytes(range(12)), b'IoTM public fixture', b'read-only fixture'
        result = AESGCM(c2d).encrypt(iv, plain, aad)
        self.assertEqual(result.hex(), '9aa09915f419f7c0e62314380cf817e03bbd67aea24e85c8844c99d61a39a50656')
        self.assertEqual(AESGCM(c2d).decrypt(iv, result, aad), plain)
        with self.assertRaises(InvalidTag):
            AESGCM(d2c).decrypt(iv, result, aad)
        with self.assertRaises(InvalidTag):
            AESGCM(c2d).decrypt(iv, result, aad + b'!')
        with self.assertRaises(InvalidTag):
            AESGCM(c2d).decrypt(iv, result[:-1] + bytes([result[-1] ^ 1]), aad)


if __name__ == '__main__':
    unittest.main()
