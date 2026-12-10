// Раз в три часа в составе задания update-data: читает открытые RSS-ленты и обновляет data/report-alerts.json,
// если нашлись сообщения о новых отчётах по бумагам из data/fundamentals.json. Если ленты не ответили, файл не меняется.
import fs from 'node:fs';
import { parseFeed, findAlerts, mergeAlerts } from '../src/engine/reportwatch.js';

const root = new URL('../', import.meta.url);
const read = (p) => JSON.parse(fs.readFileSync(new URL(p, root), 'utf8'));
const FEEDS = [
  ['РБК', 'https://rssexport.rbc.ru/rbcnews/news/30/full.rss'],
  ['Коммерсантъ', 'https://www.kommersant.ru/RSS/section-economics.xml'],
  ['Интерфакс', 'https://www.interfax.ru/rss.asp'],
];

const funds = read('data/fundamentals.json').items;
let prev = { alerts: [] };
try { prev = read('data/report-alerts.json'); } catch { /* файла ещё нет */ }

const items = [], ok = [], failed = [];
for (const [name, url] of FEEDS) {
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 20000);
  try {
    const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 InvestGlass' }, signal: ctl.signal });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const a = parseFeed(await r.text(), name);
    if (!a.length) throw new Error('нет заголовков');
    items.push(...a); ok.push(name);
  } catch (e) { failed.push(name + ': ' + (e.name === 'AbortError' ? 'таймаут' : e.message)); } finally { clearTimeout(timer); }
}
console.log(`report_watch: ленты ок [${ok.join(', ')}], сбои [${failed.join('; ')}], заголовков ${items.length}`);
if (!ok.length) { console.log('report_watch: ленты не ответили, файл не меняю'); process.exit(0); }

const alerts = mergeAlerts(prev.alerts, findAlerts(items, funds), funds);
if (JSON.stringify(alerts) === JSON.stringify(prev.alerts || [])) { console.log('report_watch: изменений нет, оповещений ' + alerts.length); process.exit(0); }
fs.writeFileSync(new URL('data/report-alerts.json', root), JSON.stringify({ checked: new Date().toISOString(), note: 'Возможные новые отчёты по заголовкам лент. Это сигнал, а не разбор: цифры вносятся в data/fundamentals.json вручную.', alerts }, null, 1) + '\n');
console.log('report_watch: записано оповещений ' + alerts.length);
