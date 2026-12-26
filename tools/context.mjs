import { spawnSync, execSync } from 'node:child_process';
import { readdirSync, readFileSync, writeFileSync, statSync, existsSync } from 'node:fs';
import { join, extname } from 'node:path';

const run = (cmd, args) => {
  const r = spawnSync(cmd, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  return ((r.stdout || '') + (r.stderr || '')).replace(/\x1b\[[0-9;]*m/g, '').trim();
};
const npmVersion = () => { try { return execSync('npm --version', { encoding: 'utf8' }).trim(); } catch { return '?'; } };
const walk = (dir, out = []) => {
  if (!existsSync(dir)) return out;
  for (const n of readdirSync(dir)) {
    if (['node_modules', '.git', 'Backups', 'context'].includes(n)) continue;
    const p = join(dir, n);
    statSync(p).isDirectory() ? walk(p, out) : out.push(p);
  }
  return out;
};

const git = {
  head: run('git', ['log', '-1', '--format=%h %ad %s', '--date=short']),
  branch: run('git', ['branch', '--show-current']),
  status: run('git', ['status', '--short']) || 'чисто',
  log: run('git', ['log', '-12', '--format=%h %ad %s', '--date=short']),
};

const raw = run(process.execPath, ['--test', '--test-reporter=spec']);
const lines = raw.split(/\r?\n/);
const strip = (s) => s.replace(/\s*\(\d+(\.\d+)?ms\)\s*$/, '').trim();
const failed = [...new Set(lines.filter((l) => /^\s*✖/.test(l) && !/^\s*✖ failing/.test(l)).map((l) => strip(l.replace(/^\s*✖\s*/, ''))))];
const todo = [...new Set(lines.filter((l) => /^\s*⚠/.test(l)).map((l) => strip(l.replace(/^\s*⚠\s*/, '').replace(/#.*$/, ''))))];
const stat = (k) => (lines.find((l) => l.startsWith(`ℹ ${k} `)) || '').replace(`ℹ ${k} `, '');

const src = walk('src').filter((p) => ['.js', '.mjs'].includes(extname(p)));
const srcRows = src
  .map((p) => `${p.replace(/\\/g, '/')} (${readFileSync(p, 'utf8').split('\n').length})`)
  .sort();
const pkg = existsSync('package.json') ? JSON.parse(readFileSync('package.json', 'utf8')) : {};

const md = `# InvestGlass — контекст для нового окна
Собрано: ${new Date().toISOString()}
Node: ${process.version} · npm: ${npmVersion()} · ОС: ${process.platform}

## Git
Ветка: ${git.branch}
Последний коммит: ${git.head}
Изменения: ${git.status}
История:
${git.log}

## Тесты (node --test)
всего ${stat('tests')} · прошло ${stat('pass')} · упало ${stat('fail')} · todo ${stat('todo')}
Упавшие:
${failed.map((x) => '- ' + x).join('\n') || '- нет'}
Известные дефекты аудита (todo):
${todo.map((x) => '- ' + x).join('\n') || '- нет'}

## package.json
scripts: ${JSON.stringify(pkg.scripts || {})}

## Файлы src (строк)
${srcRows.join('\n')}

## Что уже сделано
- Telegram-карточки нового формата (tgcard.js), очередь повтора.
- «Стоп» только останавливает новые входы, сопровождение позиций (autokeep.js).
- Кнопка «Закрыть» (closeone.js), сверка базы автоторговли с кабинетом (adopt.js).
- Подгрузка ранних свечей (deephistory.js, okxdeep.js), подключена в autoloop.js и jsync.js.

## Правила работы
- Отвечать по-русски, точные формулировки, без выдуманных цифр.
- Перед внесением правок в main показывать список файлов и ждать подтверждения.
- Не запускалось в браузере и на реальном OKX/Telegram, если не сказано иное.
- Цель: ПК-версия (Node-процесс + SQLite + локальная нейросеть) в отдельном репозитории, браузер как окно на localhost.
`;

writeFileSync('CONTEXT.md', md, 'utf8');
spawnSync('clip', { input: md, encoding: 'utf8', shell: true });
console.log(`Готово: CONTEXT.md (${md.length} знаков), скопировано в буфер обмена`);
