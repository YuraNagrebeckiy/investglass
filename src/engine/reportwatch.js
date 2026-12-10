// Слежение за выходом новых отчётов: ищем в заголовках общей ленты сообщения о результатах по МСФО или РСБУ по бумагам из data/fundamentals.json.
// Чистые функции, одни и те же в задании GitHub (scripts/report_watch.mjs) и в приложении (src/reportalert.js).
// Это сигнал «возможно, вышел новый отчёт», а не разбор отчёта: цифры нужно внести в data/fundamentals.json.
import { aliasesFor, titleHas } from './newsmatch.js';

const DAY = 864e5, GRACE = 2 * DAY;
const REPORT = /(мсфо|рсбу)/i, FIN = /(прибыл|выручк|результат|отчётн|отчетн|ebitda)/i, SKIP = /(прогноз|ожида|ждут|ждёт|дивиденд|рекомендац)/i;
export const isReportHeadline = (t) => REPORT.test(t || '') && FIN.test(t || '') && !SKIP.test(t || '');

const decode = (s) => String(s).replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&#(\d+);/g, (m, n) => String.fromCharCode(Number(n)))
  .replace(/&laquo;/g, '«').replace(/&raquo;/g, '»').replace(/&mdash;/g, '—').replace(/&ndash;/g, '–').replace(/&nbsp;/g, ' ').replace(/&quot;/g, '"')
  .replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
const tag = (x, name) => { const m = new RegExp('<' + name + '(?:\\s[^>]*)?>([\\s\\S]*?)</' + name + '>', 'i').exec(x); return m ? decode(m[1]) : ''; };

// Разбор RSS: { t: заголовок, u: ссылка, s: источник, d: время в секундах }.
export function parseFeed(xml, src) {
  const out = [], re = /<item[\s>][\s\S]*?<\/item>/gi;
  let m;
  while ((m = re.exec(String(xml))) && out.length < 40) {
    const it = m[0], t = tag(it, 'title'), u = tag(it, 'link'), ts = Date.parse(tag(it, 'pubDate') || tag(it, 'dc:date'));
    if (!t || !/^https?:\/\//.test(u)) continue;
    out.push({ t, u, s: src, d: Number.isFinite(ts) ? Math.floor(ts / 1000) : 0 });
  }
  return out;
}

const fresh = (a, funds) => { const f = funds && funds[a.id]; const pub = f ? Date.parse(f.published) : NaN; return Number.isFinite(pub) && Date.parse(a.date) > pub + GRACE; };

// funds: items из fundamentals.json ({ ID: { name, published } }). Новым считается заголовок позже даты публикации отчёта плюс два дня.
export function findAlerts(items, funds) {
  const out = [];
  for (const [id, f] of Object.entries(funds || {})) {
    const pub = Date.parse(f.published);
    if (!Number.isFinite(pub)) continue;
    const al = aliasesFor({ id, name: f.name || id, market: 'stock' });
    (items || []).filter((it) => it && it.t && /^https?:\/\//.test(it.u || '') && it.d * 1000 > pub + GRACE && isReportHeadline(it.t) && al.some((a) => titleHas(it.t, a)))
      .sort((a, b) => b.d - a.d).slice(0, 3)
      .forEach((it) => out.push({ id, title: it.t, url: it.u, source: it.s, date: new Date(it.d * 1000).toISOString() }));
  }
  return out;
}

// Прежние оповещения сохраняются, пока отчёт в файле не обновлён (дата публикации сдвинулась за дату заголовка).
export function mergeAlerts(prev, found, funds) {
  const map = new Map();
  for (const a of [...(prev || []), ...(found || [])]) if (a && a.url && fresh(a, funds) && !map.has(a.url)) map.set(a.url, a);
  return [...map.values()].sort((a, b) => Date.parse(b.date) - Date.parse(a.date)).slice(0, 10);
}

export const visibleAlerts = (alerts, funds, seen = []) => (alerts || []).filter((a) => a && /^https?:\/\//.test(a.url || '') && fresh(a, funds) && !seen.includes(a.url));
