// Фундаментальные проверки по акциям: дивиденды (данные ISS Мосбиржи) и показатели из data/fundamentals.json.
// Чистые функции без обращения к странице. Пороги простые и показываются в карточке, чтобы было видно, почему вышла такая оценка.
const DAY = 864e5;
const num = (x) => (Number.isFinite(+x) && x !== null && x !== '' ? +x : null);
const fmt = (x, d = 1) => new Intl.NumberFormat('ru-RU', { maximumFractionDigits: d }).format(x);

// P/E по свежей цене: чистая прибыль за период (profitRub, млрд ₽, profitMonths месяцев) пересчитывается на год
// и делится на число акций (shares, млн). Приблизительно: сезонность и разовые статьи не учитываются.
export function computePe(f, price) {
  const p = f ? num(f.profitRub) : null, m = f ? num(f.profitMonths) : null, s = f ? num(f.shares) : null;
  if (p === null || m === null || s === null || !(m > 0 && m <= 12) || !(s > 0) || !(price > 0)) return null;
  const eps = (p * 12 / m * 1000) / s;
  return { eps, pe: eps > 0 ? Math.round((price / eps) * 10) / 10 : -1 };
}

export function divStats(rows, price, now = Date.now()) {
  const list = (rows || []).map((r) => ({ t: Date.parse(r.registryclosedate), v: +r.value, cur: r.currencyid })).filter((x) => Number.isFinite(x.t) && x.v > 0).sort((a, b) => a.t - b.t);
  const past = list.filter((x) => x.t <= now), future = list.filter((x) => x.t > now);
  const ttm = past.filter((x) => x.t > now - 365 * DAY).reduce((s, x) => s + x.v, 0);
  const years = new Set(past.filter((x) => x.t > now - 5 * 365 * DAY).map((x) => new Date(x.t).getUTCFullYear())).size;
  return { price, ttm, yieldPct: price > 0 && ttm > 0 ? (ttm / price) * 100 : (price > 0 ? 0 : null), next: future[0] || null, last: past.length ? past[past.length - 1] : null, years, count: past.length };
}

export function fundChecks(f, div) {
  const checks = [], add = (name, status, text) => checks.push({ name, status, text });
  let pe = f ? num(f.pe) : null;
  const calc = pe === null && div && div.price > 0 ? computePe(f, div.price) : null;
  if (calc) pe = calc.pe;
  const how = calc ? ` Расчёт: цена ${fmt(div.price, 2)} ₽ / прибыль на акцию ${fmt(calc.eps, 2)} ₽ (чистая прибыль за ${f.profitMonths} мес. пересчитана на год, акций ${fmt(f.shares, 0)} млн), оценка приблизительная.` : '';
  const med = f ? num(f.peMedian) : null, nd = f ? num(f.ndEbitda) : null, rg = f ? num(f.revGrowth) : null;
  const pg = f ? num(f.profitGrowth) : null, roe = f ? num(f.roe) : null;
  if (pe !== null) {
    if (pe <= 0) add('P/E', 'r', 'Компания убыточна: P/E не имеет смысла.' + how);
    else if (med !== null && pe <= med * 0.9) add('P/E', 'g', `P/E ${pe} ниже медианы за годы (${med}): оценка скромнее обычной.${how}`);
    else if ((med !== null && pe >= med * 1.3) || pe > 25) add('P/E', 'r', `P/E ${pe}${med !== null ? ' выше медианы за годы (' + med + ')' : ''}: акция оценена дорого.${how}`);
    else if (med === null && pe <= 8) add('P/E', 'g', `P/E ${pe} невысокий (порог 8, отраслевой медианы нет). Низкий P/E может отражать ожидание снижения прибыли.${how}`);
    else add('P/E', 'y', `P/E ${pe}${med !== null ? ', медиана за годы ' + med : ''}: оценка близка к обычной.${how}`);
  }
  if (nd !== null) {
    if (nd < 0) add('Чистый долг / EBITDA', 'g', 'У компании больше денег, чем долгов.');
    else if (nd < 2) add('Чистый долг / EBITDA', 'g', `Показатель ${nd}: долговая нагрузка низкая (порог 2).`);
    else if (nd <= 3.5) add('Чистый долг / EBITDA', 'y', `Показатель ${nd}: нагрузка заметная (от 2 до 3,5).`);
    else add('Чистый долг / EBITDA', 'r', `Показатель ${nd}: нагрузка высокая (выше 3,5), чувствительность к ставке большая.`);
  }
  if (rg !== null) {
    if (rg > 5) add('Рост выручки', 'g', `Выручка выросла на ${rg} % за последний год.`);
    else if (rg >= -5) add('Рост выручки', 'y', `Выручка изменилась на ${rg} %: заметного роста нет.`);
    else add('Рост выручки', 'r', `Выручка снизилась на ${Math.abs(rg)} %.`);
  }
  if (pg !== null) {
    if (pg > 10) add('Рост чистой прибыли', 'g', `Чистая прибыль выросла на ${pg} % к тому же периоду прошлого года (порог роста 10).`);
    else if (pg >= -10) add('Рост чистой прибыли', 'y', `Чистая прибыль изменилась на ${pg} % к тому же периоду прошлого года.`);
    else add('Рост чистой прибыли', 'r', `Чистая прибыль снизилась на ${Math.abs(pg)} % к тому же периоду прошлого года.`);
  }
  if (roe !== null) {
    if (roe >= 15) add('Рентабельность капитала (ROE)', 'g', `ROE ${roe} %: высокая (порог 15).`);
    else if (roe >= 8) add('Рентабельность капитала (ROE)', 'y', `ROE ${roe} %: средняя (от 8 до 15).`);
    else add('Рентабельность капитала (ROE)', 'r', `ROE ${roe} %: низкая (ниже 8).`);
  }
  if (div && div.yieldPct !== null) {
    if (div.yieldPct >= 8) add('Дивиденды', 'g', `Доходность за 12 месяцев около ${div.yieldPct.toFixed(1)} %: высокая.`);
    else if (div.yieldPct >= 3) add('Дивиденды', 'y', `Доходность за 12 месяцев около ${div.yieldPct.toFixed(1)} %.`);
    else add('Дивиденды', 'y', div.yieldPct > 0 ? `Доходность за 12 месяцев всего ${div.yieldPct.toFixed(1)} %.` : 'За последние 12 месяцев дивидендов не было.');
  }
  const score = checks.reduce((s, c) => s + (c.status === 'g' ? 1 : c.status === 'r' ? -1 : 0), 0);
  const verdict = !checks.length ? 'n' : score >= 2 ? 'g' : score <= -2 ? 'r' : 'y';
  return { checks, verdict, score };
}
