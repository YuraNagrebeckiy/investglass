# Карта проекта InvestGlass

Вынесено из `PROJECT_STATE.md` (раздел 12). Состояние на 2026-12-29. Пока здесь только раздел 12.2 (`investglass-pc`); разделы 12.1 и 12.3 остаются в `PROJECT_STATE.md`.

Назначение указано по прочитанному коду там, где стоит «прочитано»; остальное выведено из имени файла и не подтверждено чтением.

## 12.2 `investglass-pc` (приватный)
- Корень: `package.json` (версия 0.1.0, Node 20 и выше; `npm start` = `node src/server/index.js`, `npm run update` = `node scripts/update.mjs`, `npm test` = `node --test`), `README.md`, `.env.example`, `.gitignore`.
- `src/server/`: `index.js`, `page.js`, `env.js` (по имени отвечает за `.env`; не читался).
- `src/update/`: `updater.js`, `notes.js`.
- `src/data/okx.js` (публичные котировки OKX; прочитано), `src/news/` (`feeds.js`, `index.js`, `service.js`, `llm.js` прочитаны выборочно; новости оцениваются моделью через Ollama и OpenRouter). Остальные файлы этих каталогов не читались.
- `src/exec/` (ветка `feature/okx-demo`, не слита в `main`): `okx.js` (клиент OKX v5 только для демо: подпись, заголовок `x-simulated-trading`, проверка ордеров, только лимитные ордера), `risk.js` (лимиты: размер, число ордеров, дневной убыток, аварийная остановка; для деривативов только `isolated`, плечо в лимите, обязательный стоп), `port.js` (режимы `SIMULATION` по умолчанию и `OKX_DEMO`; `LIVE` отклоняется). Рядом `scripts/okx-demo-check.mjs` и `tests/okx-exec.test.js` (12 тестов).
- `scripts/update.mjs`; `docs/`: `ARCHITECTURE.md` (слои, границы безопасности: ключи только в `.env`, сервер только на 127.0.0.1, режим SIMULATION по умолчанию), `CORE_SYNC.md` (подтягивание ядра через `git subtree`), `REPORT-2026-12-28.md` (не читался).
- `tests/`: `update.test.js`, `fullupdate.test.js`, `server.test.js`, `crypto.test.js`, `news*.test.js` (на `main`), `okx-exec.test.js` (в `feature/okx-demo`).
- Папки `data/`, `local/`, `logs/`, `backups/` и файл `.env` существуют только на ПК и в Git не попадают. `core/` на ПК владельца подтянут (103 файла, дерево `4c4ccfb`), но девять коммитов с `core/` лежат только в локальной папке; в `main` на GitHub папки `core/` нет.
