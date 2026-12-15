# RPC storage preflight

User reported successful alpha.4 local key preparation. Do not copy real keys into repository, firmware source, build flags, public logs, settings.json, data_svelte, or ordinary LittleFS files. The stock web server exposes file access; separating storage from LittleFS avoids that direct path. Physical readout, arbitrary firmware installation, and malicious firmware remain outside the protection of unencrypted EEPROM/NVS.

Candidates for the existing test profiles:
- ESP8266 Arduino 3.0.2: eagle.flash.4m1m.ld reserves _EEPROM_start at mapped address 0x405fb000, distinct from FS. EEPROMClass::commit erases and rewrites the sector, so power loss is not atomic. Exclusive ownership must be established, including local modules and dependencies. Never assume this address on a different layout. Corrupt/missing records must disable remote administration; local recovery is required.
- ESP32 Arduino 2.0.14: default.csv includes a data/nvs partition. Prefer a dedicated namespace in NVS (Preferences), verify actual partition layout and coexistence with SDK and other modules. Do not erase shared NVS. Default NVS is not proof of encryption at rest.

References: https://github.com/esp8266/Arduino/blob/3.0.2/tools/sdk/ld/eagle.flash.4m1m.ld ; https://github.com/esp8266/Arduino/blob/3.0.2/libraries/EEPROM/EEPROM.cpp ; https://github.com/espressif/arduino-esp32/blob/2.0.14/tools/partitions/default.csv .

Read-only local audit from repository root: python3 tools/rpc_storage_audit.py . It searches source/include/lib for candidate storage users and reads existing ELF symbols and ESP32 partition binary. It outputs names/line numbers, never source contents or key data. Three synthetic checks passed locally (source scanning, synthetic partition decoding, invalid partition rejection). Actual ASUS build artifacts are not accessible to the assistant. A clean report is not proof of exclusive storage ownership: inspect dependencies, local profiles, active firmware and other storage users before enrollment. No runtime changes, no secret transfer or writes to devices, firmware version stays alpha.4.

Enrollment design: explicit local physical USB maintenance operation, one selected device at a time, identity verification before transfer, no MQTT/HTTP import endpoint, no secret logging or network command bridge. Define replacement/revocation, readback verification and failure recovery before enabling. Separate provisioning secrets from derived session keys. Do not implement arbitrary raw flash writes or blanket NVS erase. No remote write capability is enabled.
