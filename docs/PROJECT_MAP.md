# Карта проекта InvestGlass

Вынесено из `PROJECT_STATE.md` (раздел 12). Состояние на 2026-12-29. Правила: `docs/AGENT_RULES.md`.

Назначение указано по прочитанному коду там, где стоит «прочитано»; остальное выведено из имени файла и не подтверждено чтением.

## 1. `investglass` (облачная веб-версия)
- Корень: `index.html` (страница), `styles.css`, `layout.css`, `ui.css`, `sw.js` (service worker, кэш `ig-shell-v3`, прочитано), `icon.svg`, `package.json` (`npm test` = `node --test tests/`, зависимостей нет), `README.md`, `.gitignore` (в том числе `local/`, `logs/`, `backups/`, `*.db`, `.env*`, `CONTEXT.md`).
- Каталоги: `src/`, `tests/`, `config/`, `data/` (выгрузки рынка, обновляет бот коммитами `data: update`), `scripts/`, `.github/workflows/` (`update-data.yml`, `apply-security-fixes.yml`), `docs/` (`PLAN.md`, `PLAN-addendum-2026-12-13.md`, `ROADMAP.md`, `DEV_LOG.md`, `PROJECT_MAP.md`, `AGENT_RULES.md`, `KNOWN_ISSUES.md`, `DECISIONS.md`), `workers/quotes-proxy/`, `supabase/`, `sheets/`, `tools/context.mjs` (собирает `CONTEXT.md`, прочитано).
- `src/engine/` — чистые функции без сети и браузера, тестируются напрямую. Прочитано: `ideas.js`, `tgcard.js`, `tgmsg.js`, `tgtiers.js`, `newsmatch.js`, `newsrel.js`, `newsscore.js`, `sector.js`, `pcupdate.js`, `linkgraph.js`. Остальное по именам: уровни (`tiers.js`, `tierscale.js`, `tierstate.js`), анализ и сигнал (`core*.js`, `signal.js`, `scan*.js`, `funnel.js`, `entrygate.js`, `levels.js`), торговля (`trade*.js`, `auto*.js`, `position.js`, `risk.js`, `simulator.js`), учёт (`ledger.js`, `tax.js`, `report.js`).
- `src/*.js` — браузерный слой. Прочитано: `tgideas.js`, `newsai.js`, `refresh.js`, `platform.js`. Остальное по именам: Telegram (`tgnotify.js`, `tiersrun.js`, `tgcharts.js`), анализ (`overview.js`, `screener.js`, `autoscan.js`), автоторговля (`autopanel.js`, `autotradeui.js`), кабинет и журнал (`cabinet.js`, `journal.js`, `jview.js`), карточки и рынки (`assetcard.js`, `bonds2.js`, `funds.js`, `fx*.js`), справка (`guide.js`, `glossary.js`, `learn.js`), сеть (`netcheck.js`, `sheetsync.js`). Подкаталоги `src/store/`, `src/data/`, `src/util/` не перечислялись. `src/platform.js` — метка PC/Web: в `notify-fixes` (коммит `fa478b4`) сама определяет PC по ответу сервера ПК на `/api/health`, иначе Web; заранее заданный `window.IG_PLATFORM` не трогает.
- `config/`: `links.json` (прежняя таблица связей), `linkgraph.json` (новая), `sheets.json` (адрес ленты новостей), `fees.json`, `tax.json`, `rates.json` и др. (по именам).
- `tests/` — файлы `*.test.js` и `*.test.mjs`, запуск `npm test`.

## 2. `investglass-pc` (приватный)
- Корень: `package.json` (версия 0.1.0, Node 20 и выше; `npm start` = `node src/server/index.js`, `npm run update` = `node scripts/update.mjs`, `npm test` = `node --test`), `README.md`, `.env.example`, `.gitignore`.
- `src/server/`: `index.js`, `page.js`, `env.js` (по имени отвечает за `.env`; не читался).
- `src/update/`: `updater.js`, `notes.js`.
- `src/data/okx.js` (публичные котировки OKX; прочитано), `src/news/` (`feeds.js`, `index.js`, `service.js`, `llm.js` прочитаны выборочно; новости оцениваются моделью через Ollama и OpenRouter). Остальные файлы этих каталогов не читались.
- `src/exec/` (ветка `feature/okx-demo`, не слита в `main`): `okx.js` (клиент OKX v5 только для демо: подпись, заголовок `x-simulated-trading`, проверка ордеров, только лимитные ордера), `risk.js` (лимиты: размер, число ордеров, дневной убыток, аварийная остановка; для деривативов только `isolated`, плечо в лимите, обязательный стоп), `port.js` (режимы `SIMULATION` по умолчанию и `OKX_DEMO`; `LIVE` отклоняется). Рядом `scripts/okx-demo-check.mjs` и `tests/okx-exec.test.js` (12 тестов).
- `scripts/update.mjs`; `docs/`: `ARCHITECTURE.md` (слои, границы безопасности: ключи только в `.env`, сервер только на 127.0.0.1, режим SIMULATION по умолчанию), `CORE_SYNC.md` (подтягивание ядра через `git subtree`), `REPORT-2026-12-28.md` (не читался).
- `tests/`: `update.test.js`, `fullupdate.test.js`, `server.test.js`, `crypto.test.js`, `news*.test.js` (на `main`), `okx-exec.test.js` (в `feature/okx-demo`).
- Папки `data/`, `local/`, `logs/`, `backups/` и файл `.env` существуют только на ПК и в Git не попадают. `core/` на ПК владельца подтянут (103 файла, дерево `4c4ccfb`), но девять коммитов с `core/` лежат только в локальной папке; в `main` на GitHub папки `core/` нет.

## 3. Где что менять
- Метка PC/Web: `investglass/src/platform.js` (определение) и места вызова в `tgcard.js`, `tgmsg.js`, `ideas.js`, `tgtiers.js`.
- Повторы и условия отправки идей: `src/engine/ideas.js`, запись отправленных: `src/tgideas.js`.
- TOP SIGNAL и уровни: `src/engine/tgtiers.js`, `tiers.js`, `tierscale.js`, `tierstate.js`, запуск `src/tiersrun.js`.
- Новости: поиск — `newsmatch.js`, `newsrel.js`; оценка моделью — `newsscore.js`, `src/newsai.js`; связи — `config/linkgraph.json`, `src/engine/linkgraph.js`.
- Обновление ПК, клиентская часть: `investglass/src/refresh.js`, `src/engine/pcupdate.js`. Серверная часть: `investglass-pc/src/update/updater.js`, `src/server/index.js`.
- Воронка скана: `src/engine/funnel.js` не менять, новая работа — `src/engine/scanfunnel.js` в ветке `funnel-stage1`.
