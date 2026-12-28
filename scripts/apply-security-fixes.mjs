// Применяет правки безопасности к рабочей папке проекта: node scripts/apply-security-fixes.mjs [папка] [--check]
// Сначала проверяются и готовятся все файлы, и только если ошибок нет, они записываются. Git не используется, коммитов нет.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { filesOf, patchFile } from './security-patches.mjs';

const args = process.argv.slice(2), check = args.includes('--check'), root = resolve(args.find((a) => !a.startsWith('--')) || '.');
const out = [];
try {
  for (const f of filesOf()) {
    const p = join(root, f);
    if (!existsSync(p)) throw new Error('нет файла ' + f + ' (запускайте из корня проекта или укажите папку)');
    const before = readFileSync(p, 'utf8'), after = patchFile(f, before);
    out.push({ f, p, before, after });
  }
} catch (e) { console.error('Ошибка, ничего не записано: ' + e.message); process.exit(1); }
for (const o of out) {
  const changed = o.before !== o.after;
  if (changed && !check) writeFileSync(o.p, o.after);
  console.log((changed ? (check ? 'будет изменён: ' : 'изменён: ') : 'уже в порядке: ') + o.f);
}
