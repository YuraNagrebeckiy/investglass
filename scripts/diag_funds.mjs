// Диагностика списка фондов Мосбиржи: что именно отвечает биржа с серверов GitHub. Пишет data/funds-debug.json.
// Последняя диагностика показала, что режимы TQTF и TQIF пусты: фонды теперь торгуются в другом режиме. Ищем, в каком и как их отличить от акций.
import { writeFile, mkdir } from 'node:fs/promises';

const ISS = 'https://iss.moex.com/iss';
const out = { updated: new Date().toISOString(), steps: [] };

async function getJson(url) {
  const r = await fetch(url, { headers: { 'user-agent': 'investglass/0.4' }, signal: AbortSignal.timeout(25000) });
  const txt = await r.text();
  return { status: r.status, txt, js: (() => { try { return JSON.parse(txt); } catch { return null; } })() };
}
const rows = (js, t) => (js && js[t] && js[t].data ? js[t].data.map((r) => Object.fromEntries(js[t].columns.map((c, i) => [c, r[i]]))) : []);

try {
  const cols = 'SECID,BOARDID,SHORTNAME,SECNAME,INSTRID,SECTYPE,LISTLEVEL,PREVPRICE,CURRENCYID';
  const b = await getJson(`${ISS}/engines/stock/markets/shares/boards/TQBR/securities.json?iss.meta=off&iss.only=securities&securities.columns=${cols}`);
  const sec = rows(b.js, 'securities');
  const groups = {};
  for (const s of sec) {
    const k = `INSTRID=${s.INSTRID}|SECTYPE=${s.SECTYPE}|LEVEL=${s.LISTLEVEL}`;
    const g = (groups[k] ||= { count: 0, sample: [] });
    g.count++;
    if (g.sample.length < 6) g.sample.push(`${s.SECID} ${s.SHORTNAME}`);
  }
  out.steps.push({ name: 'TQBR classification', status: b.status, rows: sec.length, groups });
  const hint = sec.filter((s) => /(пиф|фонд|etf|паи|ликвид|денеж|золот|бпиф)/i.test(`${s.SECNAME} ${s.SHORTNAME}`)).slice(0, 25).map((s) => `${s.SECID} | ${s.SHORTNAME} | ${s.SECNAME} | ${s.INSTRID}/${s.SECTYPE}/${s.LISTLEVEL}`);
  out.steps.push({ name: 'names that look like funds', hint });
} catch (e) {
  out.steps.push({ name: 'TQBR classification', error: e.message + (e.cause ? ' (' + (e.cause.code || e.cause.message) + ')' : '') });
}

try {
  const b = await getJson(`${ISS}/engines/stock/markets/shares/boards.json?iss.meta=off`);
  out.steps.push({ name: 'boards of shares market', status: b.status, boards: rows(b.js, 'boards').map((x) => `${x.boardid} ${x.title}`) });
} catch (e) {
  out.steps.push({ name: 'boards of shares market', error: e.message });
}

await mkdir('data', { recursive: true });
await writeFile('data/funds-debug.json', JSON.stringify(out, null, 1));
console.log(JSON.stringify(out.steps.map((x) => ({ name: x.name, status: x.status, error: x.error })), null, 1));
