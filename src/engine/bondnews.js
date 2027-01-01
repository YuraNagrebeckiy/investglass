// Новости по облигациям кабинета: связь выпуска с эмитентом, поиск заголовков в ленте, уровень риска, отчёт и текст для Telegram. Чистые функции без сети и браузера.
// Уровни и признаки те же, что у наблюдения на ПК (scripts/bond-watch.mjs): дефолт, реструктуризация и просрочка критичны, снижение рейтинга и убыток это предупреждение.
export const LEVELS = { critical: 3, warning: 2, info: 1 };
export const LEVEL_TEXT = { critical: 'критично', warning: 'внимание', info: 'инфо' };
const norm = (s) => String(s ?? '').toLowerCase().replace(/ё/g, 'е');

const CRIT = [
  /дефолт/, /не (выплатил|выплатила|выплатили|исполнил|исполнила|исполнили|погасил|погасила|погасили|смог\S* (выплатить|погасить|исполнить))/,
  /просроч/, /(отсрочк|задержк)\S* (выплат|купон)/, /(перенес|перенос)\S* (выплат|купон|погашен)/, /банкрот/, /реструктуризац/,
  /требовани\S* о досрочном (погашении|выкупе)/, /исключ\S* из (торгов|списка)|делистинг|приостанов\S* торг/,
];
const WARN = [
  /(снижен|понижен)\S* (кредитного )?рейтинг|(снизил|понизил)\S* (кредитный )?рейтинг/, /прогноз\S*.{0,25}негатив/, /рейтинг\S*.{0,30}(отозван|отозвал)|отзыв\S* рейтинг/,
  /под наблюдением/, /ковенант/, /убыт(ок|ки|ка)/, /нарушил\S* (условия|ковенант)/,
];
const INFO = [/оферт/, /досрочн\S* погашен/, /амортизац/, /выплатил\S* (очередной )?купон|купонн\S* доход/];
const SOFT = /(избежал|избежит|предотвратил|опроверг|риск\S* дефолт|риски дефолта|вероятност\S* дефолт)/;

// Уровень заголовка: critical, warning, info или null. Смягчающие слова («риски дефолта», «избежал») понижают критичное до предупреждения.
export function classify(title) {
  const low = norm(title), any = (list) => list.some((r) => r.test(low));
  if (any(CRIT)) return SOFT.test(low) ? 'warning' : 'critical';
  if (any(WARN)) return 'warning';
  if (any(INFO)) return 'info';
  return null;
}

// Слова, по которым нельзя искать эмитента: слишком общие, дают чужие новости.
const GENERIC = new Set(['россия', 'российская', 'российские', 'российский', 'федерация', 'группа', 'группы', 'компания', 'капитал', 'финанс', 'финансы', 'финансовая', 'банк', 'холдинг', 'инвест', 'инвестиции', 'область', 'республика', 'край', 'город', 'городской', 'округ', 'лизинг', 'сервис', 'трейд', 'проект', 'системы', 'технологии', 'транс', 'финанс']);
const LEGAL = /(публичное|непубличное|закрытое|открытое)?\s*акционерное\s+общество|общество\s+с\s+ограниченной\s+ответственностью|микрокредитная\s+компания|(^|\s)(пао|оао|зао|ао|ооо|нао|мкпао|мкао|мфк|мкк|пк|спао)(?=\s|$)/g;
const SERIAL_WORDS = new Set(['бо', 'коб', 'серия', 'серии', 'выпуск', 'облигации', 'облигация']);

export function cleanIssuer(text) {
  const t = norm(text).replace(/[«»"“”„'`()]/g, ' ').replace(LEGAL, ' ').replace(/[^a-zа-я0-9\s-]/g, ' ');
  return t.split(/\s+/).filter((w) => w && !/\d/.test(w) && !SERIAL_WORDS.has(w) && !/^-+$/.test(w)).join(' ');
}
const stem = (w) => (w.length >= 7 ? w.slice(0, -2) : w.length === 6 ? w.slice(0, -1) : w);

// Что искать в заголовках: название эмитента целиком и основа первого значимого слова (Аэрофлот -> «аэрофл», чтобы находились «Аэрофлота», «Аэрофлоту»). Общие слова не берутся.
export function issuerAliases(text, shortName = '') {
  const core = cleanIssuer(text), words = core.split(' ').filter((w) => w.length >= 3 && !GENERIC.has(w)), out = new Set();
  if (words.length) {
    out.add(stem(words[0]));
    if (words.length > 1 && words[1].length >= 4) out.add(words[0] + ' ' + stem(words[1]));
  }
  const sh = norm(shortName).match(/^[a-zа-я]+/);
  if (!words.length && sh && sh[0].length >= 5 && !GENERIC.has(sh[0])) out.add(sh[0]);
  return [...out].filter((a) => a.length >= 4);
}
const hasWordStart = (low, a) => { let i = low.indexOf(a); while (i >= 0) { if (!/[a-zа-я0-9]/.test(low[i - 1] || ' ')) return true; i = low.indexOf(a, i + 1); } return false; };

// Заголовки ленты про эмитента за days суток: { t, u, d, level }. Лента: { t, u, d (секунды), s? }. Дубли по ссылке и по тексту убираются, новые первыми.
export function matchItems(feed, aliases, { now = Date.now(), days = 14 } = {}) {
  if (!aliases || !aliases.length) return [];
  const cut = now / 1000 - days * 86400, seen = new Set(), out = [];
  for (const x of feed || []) {
    const t = String((x && (x.t || x.title)) || '').trim(), u = String((x && (x.u || x.url)) || ''), d = Number(x && (x.d || x.date)) || 0;
    if (!t || (d && d < cut)) continue;
    const low = norm(t);
    if (!aliases.some((a) => hasWordStart(low, a))) continue;
    const k = u || low;
    if (seen.has(k) || seen.has(low)) continue;
    seen.add(k); seen.add(low);
    out.push({ t, u, d, s: (x && x.s) || '', level: classify(t) });
  }
  return out.sort((a, b) => b.d - a.d);
}
export const worst = (items) => (items || []).reduce((w, x) => (x.level && (LEVELS[x.level] || 0) > (LEVELS[w] || 0) ? x.level : w), null);

const day = (d) => (d ? new Date(d * 1000).toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', timeZone: 'Europe/Moscow' }) : '');

// Запрос модели: отчёт только по приведённым заголовкам, без догадок.
export function reportMessages(bond, items) {
  const list = items.slice(0, 8).map((x, i) => `${i + 1}. ${day(x.d)} ${x.t}${x.s ? ' (' + x.s + ')' : ''}`).join('\n');
  return [
    { role: 'system', content: 'Ты помощник частного инвестора. Пиши по-русски, коротко и только на основании заголовков из запроса. Не выдумывай факты, цифры, причины и даты. Если заголовок не про этого эмитента или не про долг, не учитывай его. Не давай советов покупать или продавать.' },
    { role: 'user', content: `Облигация: ${bond.name || bond.secid}. Эмитент: ${bond.issuer || 'не определён'}.\nЗаголовки за последние дни:\n${list}\n\nНапиши отчёт из 3–4 коротких строк: 1) что произошло; 2) чем это может быть важно держателю облигации, только если следует из заголовков; 3) что стоит проверить в первоисточнике. Если ничего существенного нет, так и напиши одной строкой.` },
  ];
}
// Ответ модели в чистом виде: без блоков рассуждений и оформления, не длиннее 900 знаков. Пустое, если ответ бесполезен.
export function cleanReport(text) {
  let s = String(text ?? '').replace(/<think>[\s\S]*?<\/think>/gi, '').replace(/```[a-z]*\n?|```/g, '').replace(/\*\*|__|^#+\s*/gm, '').trim();
  s = s.replace(/^(отч[её]т|итог)\s*[:.-]\s*/i, '');
  if (s.length < 20) return '';
  return s.length > 900 ? s.slice(0, 897).replace(/\s+\S*$/, '') + '…' : s;
}
const MARK = { critical: '🔴', warning: '🟠', info: '🔵' };
// Отчёт без модели: перечень заголовков с пометкой уровня.
export function plainReport(bond, items) {
  const top = items.slice(0, 5);
  if (!top.length) return 'Новых заголовков нет.';
  return top.map((x) => `${MARK[x.level] || '•'} ${day(x.d)} ${x.t}${x.u ? '\n' + x.u : ''}`).join('\n');
}
// Сообщение в Telegram: по каждой облигации уровень, отчёт модели (если есть) или заголовки, ссылки. Не длиннее 3900 знаков.
export function telegramText(entries, { at = Date.now() } = {}) {
  const head = `📰 Новости по облигациям, ${new Date(at).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Moscow' })} МСК`;
  const blocks = entries.map((e) => {
    const lvl = e.level ? `${MARK[e.level]} ${LEVEL_TEXT[e.level]}` : 'без признаков риска';
    const body = e.ai ? `${e.ai}\n${e.items.slice(0, 3).map((x) => x.u).filter(Boolean).join('\n')}` : plainReport(e, e.items);
    return `${e.name}${e.issuer ? ' (' + e.issuer + ')' : ''}: ${lvl}\n${body}`;
  });
  let out = head + '\n\n' + blocks.join('\n\n');
  if (out.length > 3900) out = out.slice(0, 3890).replace(/\s+\S*$/, '') + '…';
  return out + '\n\nЭто заголовки из открытых источников, не оценка платёжеспособности: проверьте первоисточник.';
}
// Новые заголовки, которых ещё не отправляли: seen это множество ссылок (или текстов). Отбираются только уровни не ниже minLevel.
export function freshItems(items, seen, minLevel = 'warning') {
  const min = LEVELS[minLevel] || 2;
  return (items || []).filter((x) => x.level && (LEVELS[x.level] || 0) >= min && !seen.has(x.u || x.t));
}
