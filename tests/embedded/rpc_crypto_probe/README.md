# RPC cryptography capability probe

Standalone PlatformIO project, outside production firmware. No MQTT, Wi-Fi, settings, files or actuators. Uses the same pinned platform versions and board definitions as the main project's two tested targets. Tests native AES-256-GCM verification via BearSSL and Mbed TLS, without adding dependencies to production firmware.

Build only from repository root:
```sh
pio run -d tests/embedded/rpc_crypto_probe -e esp8266_4mb
pio run -d tests/embedded/rpc_crypto_probe -e esp32_4mb
```

Do not upload this diagnostic to an active IoTManager device: it is a standalone program and would replace its working application. If spare hardware is available, run it there using the matching board environment and serial monitor at 115200. Runtime result expected: 8/8. Record context size, average verification time for 256 bytes, and free heap before/after. Those heap snapshots are not peak heap or stack measurements; a standalone diagnostic cannot establish RAM or flash overhead in the real IoTManager application.

Public deterministic fixture: key bytes 0..31, IV bytes 0..11, plaintext bytes 0..255, AAD ASCII "IoTManager RPC test" (no trailing NUL), 16-byte tag. Independently generated and verified with Python cryptography AESGCM in development; valid decryption and five invalid inputs rejected by the reference implementation. Fixed test values are never production secrets or a nonce policy. Actual ESP compilation/runtime checks pending. No new crypto endpoint or key handling.

API references:
- ESP8266 Arduino core 3.0.2 BearSSL headers: https://github.com/esp8266/Arduino/tree/3.0.2/tools/sdk/include/bearssl
- Mbed TLS GCM: https://mbed-tls.readthedocs.io/projects/api/en/mbedtls-2.28/api/file/gcm_8h/

Before production integration, design standard authenticated key establishment/provisioning, key rotation, unique nonces per key and direction, authenticated device/session/request metadata, bounded packet parsing, replay protection and fail-closed handling. Never release plaintext before successful tag verification. Keep remote writes disabled. Do not reuse heartbeat session values as cryptographic nonces. No production crypto protocol selected by this diagnostic alone. Running the real firmware with TLS/AEAD and a representative MQTT workload must be measured separately.
