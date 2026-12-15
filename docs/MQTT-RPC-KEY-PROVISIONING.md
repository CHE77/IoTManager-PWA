# Local RPC key preparation (alpha.4)

This is an offline Linux utility, not an enrollment protocol. On a trusted local administrator computer create an independent 32-byte random secret per device with Python's OS-backed secrets module. The default storage is ~/.config/iotmanager-rpc/keys, directory mode 0700, files 0600. No secret value is printed or sent over the network. Existing keys are never overwritten. Use only a trusted local filesystem outside all Git worktrees, shared folders and cloud synchronization. The optional directory override is intended for testing or a deliberately selected private storage location. The files are raw secrets, not encrypted at rest; file permissions do not protect against root, malware or a compromised account. Back up securely if needed.

From repository root:
```sh
PYTHONDONTWRITEBYTECODE=1 python3 tests/host/rpc_keyring_test.py -v
python3 tools/rpc_keyring.py create DEVICE-A
python3 tools/rpc_keyring.py status DEVICE-A
```
Seven host unit tests passed in the development environment. They verify generation, independent keys, no overwrite, missing and invalid IDs, unsafe permissions and symlink rejection. No production keys were created or committed.

Next integration gate: design authenticated local enrollment with explicit device selection, revocation and replacement; verify all filesystem and backup interfaces before selecting MCU storage. Existing generic file access and settings exports must never return RPC secrets. Do not place keys in data_svelte, settings.json, source, logs or an ordinary file exposed by the device web server. The local key is a prospective provisioning secret, not an approved direct AES-GCM session key; session derivation, independent direction keys and nonce uniqueness require separate design and verification using standard cryptographic libraries. There is no device import command, network RPC endpoint, automatic key exchange or remote writer yet. Do not copy these files to the controller by an unreviewed path.

Firmware alpha.4 restores original WiFiUtils.cpp diagnostics at the user's request. The full settings JSON dump remains removed. Startup crypto self-test remains disabled by default. No runtime key support or permissions are added. Firmware compilation not performed in this development environment.
