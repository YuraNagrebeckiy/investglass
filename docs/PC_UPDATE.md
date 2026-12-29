# Обновление ПК-версии: фактическая архитектура

Вынесено из `PROJECT_STATE.md` (раздел 5). Состояние на 2026-12-29.

Составлено чтением кода 2026-12-29 (`investglass-pc` `main` `e3ed7c4`, `investglass` `notify-fixes`). На компьютере владельца не запускалось.

## 5.1 Файлы
- `investglass-pc/src/server/index.js` — HTTP-сервер, маршруты, проверка Origin, `selfRestart`, `listenRetry`.
- `investglass-pc/src/update/updater.js` — `check()`, `apply()`, `updateWeb()`, `info()`; состояние в `local/update-state.json`.
- `investglass-pc/src/update/notes.js` — список изменений из заголовков коммитов, признак «важно», версия из `package.json`.
- `investglass-pc/src/server/page.js` — страница `/update` с кнопкой «Скачать последнее обновление».
- `investglass-pc/scripts/update.mjs` — то же из командной строки (`npm run update`).
- `investglass-pc/tests/update.test.js`, `tests/fullupdate.test.js` — тесты (git заменён подделкой).
- `investglass/src/engine/pcupdate.js` и `src/refresh.js` — клиент в веб-версии («Полное обновление»).

## 5.2 Маршруты сервера (порт 3100, адрес 127.0.0.1)
| Маршрут | Ответ |
|---|---|
| `GET /api/health` | `ok`, `name: investglass-pc`, `mode: SIMULATION`, `time` |
| `GET /api/version` | `version`, `commit`, `core`, `sourceFound` |
| `GET /api/update/check` | `hasUpdate`, `behind`, `coreNew`, `webNew`, `latest`, `next`, `changes`, `more`, `webChanges`, `webMore`, `important`; ошибка: 502 `check_failed` |
| `POST /api/update/apply` | нужен заголовок `x-ig-action: update` и допустимый Origin; ответ: `from`, `to`, `codeUpdated`, `coreUpdated`, `webUpdated`, `webNote`, `restartNeeded`, `restarting`; ошибки: 403 `forbidden`, 500 `apply_failed` |
| `GET /update` | страница обновлений |
| `GET /api/crypto/top`, `/api/crypto/search` | нужен `core/`; без него 503 `core_missing` |
| `GET /api/news` | параметры `id`, `name`, `market`, `hz` |
Допустимые Origin: `localhost` и `127.0.0.1` с любым портом и адреса из `IG_UI_ORIGINS` (по умолчанию `https://yuranagrebeckiy.github.io`). Остальным 403.

## 5.3 Ход проверки и установки
- Клиент (`refresh.js`): `GET /api/update/check` (ожидание до 5 с). Если сервера нет, шаг пропускается молча. При наличии обновления показывает окно со списком и версией; после «Установить» отправляет `POST /api/update/apply` (до 300 с). При `restarting` опрашивает `/api/health` до 45 с. Адрес сервера по умолчанию `http://127.0.0.1:3100`, переопределяется ключом `pc_url` в `localStorage`.
- `check()`: `git fetch origin main` в папке ПК-версии и `behind = rev-list --count HEAD..origin/main`; в папке веб-копии (`F:\InvestGlass\Source`, если есть `.git`) тоже `fetch origin main`, сравнение дерева `src/engine` с сохранённым `coreTree`; список изменений из `git log --no-merges` по заголовкам, без строк `data:`, до 30 штук.
- `apply()`: отказ, если в папке ПК-версии есть изменения отслеживаемых файлов; `git pull --no-rebase --no-edit origin main`; если ядро изменилось — `git subtree split --prefix=src/engine -b core-only` в `Source`, затем `git subtree add` или `pull --prefix=core --squash` в папке ПК-версии; затем `updateWeb()`: `git pull --ff-only origin main` в `Source`, только если там ветка `main` и нет изменений. Повторный запуск во время обновления блокируется.
- Перезапуск: `selfRestart` запускает тот же скрипт Node отдельным процессом и завершает текущий; новый процесс ждёт освобождения порта до 20 с.
- «Важное» обновление определяется по началу сообщения коммита: «важно:», «!», «security:», «breaking:».

## 5.4 Источники обновлений
- Код ПК-версии: `origin/main` репозитория `investglass-pc`.
- Общее ядро и веб-копия: `origin/main` репозитория `investglass` в локальной папке, путь `F:\InvestGlass\Source` или переменная `CLOUD_REPO_PATH`.
- Ветка `main` зашита в коде (`branch = 'main'`), настройки нет. Изменения из `notify-fixes` и других веток на ПК не попадут, пока не будут слиты в `main`.

## 5.5 Ограничения (подтверждены чтением кода)
- Реальный `git` в тестах заменён подделкой; `docs/CORE_SYNC.md` прямо указывает, что команды `subtree` на этих репозиториях не запускались.
- Веб-копия в `F:\InvestGlass\Source` не обновляется, если там не `main` или есть несохранённые изменения; сервер возвращает только заметку `webNote`.
- В `investglass-pc` на `main` нет папки `core/`; пока ядро не подтянуто, маршруты крипты отвечают 503.
- Сервер слушает только `127.0.0.1`; автозапуска (bat, планировщик, служба) в Git нет, запуск вручную `npm start`.
- `docs/ARCHITECTURE.md` (ядро подтягивается вручную, приложения независимы) расходится с `updater.js` (ядро подтягивается автоматически).

## 5.6 Незавершённые функции
- Журнал обновлений: не реализован. `local/update-state.json` хранит только `coreTree` и дату; результат `apply` возвращается клиенту и нигде не записывается.
- Откат: не реализован. Нет метки или копии перед обновлением, нет возврата на прежний коммит при сбое; незавершённое слияние или частичное обновление (код обновился, ядро нет) не обрабатываются.
- Проверка установки: не реализована. После `apply` нет запуска тестов, проверки версии или здоровья; клиент ждёт только ответ `/api/health`.
- Определение PC/Web: реализовано в `notify-fixes` (`fa478b4`, `src/platform.js` проверяет `/api/health` сервера ПК), в `main` не слито, поэтому в Telegram метки пока нет. В браузере не проверялось. Сообщения «Автоторговля: вход» и «Состояние депозитов» идут отдельным путём: покрыты ли они меткой, не проверено.
- Выбор ветки-источника и показ обновлений, пока ветка не слита: не реализованы.

## 5.7 Подтверждено на ПК и что ещё не проверено
Подтверждено по выводу владельца 2026-12-29 (подробности в `docs/DEV_LOG.md`):
- Состояние git и ядро: `core/` содержит 103 отслеживаемых файла, дерево `core` = `4c4ccfb19bc563085eaa2698b3d1b28affc43a4e` = `origin/main:src/engine` в `Source` (после свежего `fetch`); `local/update-state.json`: тот же `coreTree`, `at` 2026-12-28T15:43:02Z; `/api/version` показывает `core 4c4ccfb`.
- Работа сервера: `/api/health`, `/api/version`, `/api/crypto/top`, `/api/crypto/search`, `/api/news` отвечают 200; новости по BTC: `engine.local = true`, `cloud = false`, ошибок нет. `npm` блокируется политикой PowerShell, работает `npm.cmd`.
- Обновление кода: `check` показал `behind 1`, после установки HEAD `4e072ec`, повторный `check` `behind 0`, тесты ПК-версии 63 из 63.

Не проверено:
- Ветка ядра обновления (`subtree split` / `subtree pull`): `coreNew` был `false`, на реальных папках не запускалась.
- Перезапуск сервера после обновления и способ запуска `apply` (кнопка «Полное обновление» в браузере или иной вызов): из вывода не видно.
- Полный `npm test` в `investglass`, веб-версия и IndexedDB в браузере.
- Заголовки двух коммитов в `funnel-stage1..origin/main` (при них `webNew` оставался `false`) и происхождение девяти неотслеживаемых объектов в `Source`.
- Реальные запросы к демо-счёту OKX: код и 12 тестов с подменой сети прошли в песочнице, ключей на ПК пока нет; `scripts/okx-demo-check.mjs` не запускался, в том числе импорт `loadEnv` из `src/server/env.js` не проверен.
- Содержимое ветки `feature/llm`, `src/news/*` прочитано выборочно (`feeds.js`, `index.js`, `service.js`, `llm.js`), `src/server/env.js` не читался.
