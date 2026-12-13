# IoTManager — MQTT Classic checkpoint v0.14.7

Снимок исходников Svelte Reconstruction 0.14.7 и Web Lab 0.8.3, зафиксированный перед реализацией MQTT Extended, 13 декабря 2026 г. Оба проекта сохранены как соседние каталоги, чтобы работал штатный `start-all.sh`.

## Состав

- `iotmanager-svelte-reconstruction/` — Svelte UI, локальный WebSocket/HTTP, MQTT Classic, экспериментальный транспорт Web Lab, тесты и документация.
- `iotmanager-web-lab/` — эмуляторы, транзакционный API, MQTT-мост и запуск локального стека.
- `CHECKPOINT.md` — результаты испытаний и ограничения.
- `iotmanager-svelte-reconstruction/MQTT-EXTENDED-REQUIREMENTS.md` — проект требований следующего этапа (не реализация).

## Запуск на ASUS

```bash
cd iotmanager-svelte-reconstruction
npm install
npm test
cd ../iotmanager-web-lab
./start-all.sh --esp-only --esp 192.168.100.225
```

Локальный UI: http://127.0.0.1:5174/?mode=esp-proxy#/login . MQTT Classic: http://127.0.0.1:5174/?mode=mqtt-classic . Физический MQTT-брокер запускается отдельно, как прежде. Его пароль, ACL и состояние в этот репозиторий не входят.

Для полного эмулятора см. README в Web Lab; не запускайте его брокер на конфликтующих портах параллельно с другими тестами. Оригинальные assets и локальное состояние эмулятора не включены. Архивы исходной версии не содержали npm lockfile; при установке зависимостей на целевой машине он может быть создан. Зафиксируйте этот lockfile отдельным коммитом после проверки.

Это новый снимок исходников, а не история оригинального firmware-репозитория. Предыдущие версии Svelte по отдельным ZIP в историю не импортировались. Лицензионный статус исходной прошивки и реконструкции этим снимком не изменяется.
