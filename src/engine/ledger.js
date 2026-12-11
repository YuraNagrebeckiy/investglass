// Счёт игрока: кошелёк вне брокера, счета у брокеров, журнал операций и налог при выводе. Чистые функции: каждая возвращает { state } или { error }, исходное состояние не меняется.
// Налог на сделки с ценными бумагами удерживает брокер как налоговый агент при выводе денег или в конце года, только из рублей (ст. 226.1 НК РФ).
// Допущение модели: при выводе удерживается доля исчисленного налога, равная доле выводимой суммы в рублёвом остатке. Реальный порядок зависит от договора с брокером.
export const START_RUB = 100000;
export const TAX = { rate: 0.13, high: 0.15, threshold: 2400000 };
const r2 = (x) => Math.round(x * 100) / 100;
const year = (ts) => new Date(ts).getUTCFullYear();
const clone = (s) => JSON.parse(JSON.stringify(s));

export function newState(ts = Date.now()) {
  return { v: 1, wallet: { RUB: START_RUB }, external: START_RUB, brokers: [], ops: [{ ts, type: 'start', cur: 'RUB', amount: START_RUB, note: 'Стартовый баланс' }] };
}

// Налог за год по ставкам 13 % до порога и 15 % сверх него; убыток базу не уменьшает ниже нуля.
export function taxOnBase(base, t = TAX) {
  const b = Math.max(0, base);
  return r2(Math.min(b, t.threshold) * t.rate + Math.max(0, b - t.threshold) * t.high);
}
export const taxOwed = (br, t = TAX) => Math.max(0, r2(taxOnBase(br.realizedYtd, t) - br.taxWithheldYtd));

// Вывод остатка закрывает налоговый долг целиком; при частичном выводе удерживается доля налога, равная доле выводимой суммы в рублёвом остатке.
export function withdrawTax(br, amount, t = TAX) {
  const c = br.cash.RUB || 0, owed = taxOwed(br, t);
  if (!(c > 0) || owed <= 0) return 0;
  return amount + owed >= c - 0.005 ? owed : r2(owed * (amount / c));
}
// Наибольшая сумма, которую можно вывести: остаток за вычетом налогового долга.
export const maxWithdraw = (br, t = TAX) => Math.max(0, r2((br.cash.RUB || 0) - taxOwed(br, t)));

export function addBroker(state, { brokerId, name }, ts = Date.now()) {
  if (!brokerId) return { error: 'Выберите брокера.' };
  if (state.brokers.some((b) => b.brokerId === brokerId)) return { error: 'Этот брокер уже добавлен.' };
  const s = clone(state), key = 'b' + (s.brokers.reduce((m, b) => Math.max(m, +b.key.slice(1)), 0) + 1);
  s.brokers.push({ key, brokerId, name: name || brokerId, cash: { RUB: 0 }, deposited: 0, withdrawn: 0, realizedYtd: 0, taxWithheldYtd: 0, taxPaidTotal: 0, year: year(ts) });
  return { state: s };
}

export function topUp(state, amount, ts = Date.now()) {
  if (!(amount > 0)) return { error: 'Сумма должна быть больше нуля.' };
  const s = clone(state); s.wallet.RUB = r2(s.wallet.RUB + amount); s.external = r2(s.external + amount);
  s.ops.unshift({ ts, type: 'topup', cur: 'RUB', amount, note: 'Пополнение кошелька' });
  return { state: s };
}

// Новый год: брокер удерживает налог по итогам прошлого года из рублёвого остатка (сколько хватает), счётчики года обнуляются.
export function settleYear(state, key, ts = Date.now()) {
  const s = clone(state), br = s.brokers.find((b) => b.key === key);
  if (!br) return { error: 'Брокер не найден.' };
  const y = year(ts);
  if (y <= br.year) return { state: s };
  const owed = taxOwed(br), pay = Math.min(owed, br.cash.RUB);
  if (pay > 0) { br.cash.RUB = r2(br.cash.RUB - pay); br.taxPaidTotal = r2(br.taxPaidTotal + pay); s.ops.unshift({ ts, type: 'tax', cur: 'RUB', amount: -pay, broker: br.name, note: 'Налог по итогам ' + br.year + ' года' }); }
  br.year = y; br.realizedYtd = 0; br.taxWithheldYtd = 0;
  return { state: s };
}

export function deposit(state, key, amount, ts = Date.now()) {
  if (!(amount > 0)) return { error: 'Сумма должна быть больше нуля.' };
  if (amount > state.wallet.RUB + 1e-9) return { error: 'В кошельке недостаточно рублей.' };
  const s = clone(state), br = s.brokers.find((b) => b.key === key);
  if (!br) return { error: 'Сначала добавьте брокера.' };
  s.wallet.RUB = r2(s.wallet.RUB - amount); br.cash.RUB = r2(br.cash.RUB + amount); br.deposited = r2(br.deposited + amount);
  s.ops.unshift({ ts, type: 'deposit', cur: 'RUB', amount, broker: br.name, note: 'Завод средств на брокерский счёт' });
  return { state: s };
}

export function withdraw(state, key, amount, ts = Date.now()) {
  if (!(amount > 0)) return { error: 'Сумма должна быть больше нуля.' };
  const st = settleYear(state, key, ts); if (st.error) return st;
  const s = st.state, br = s.brokers.find((b) => b.key === key), c = br.cash.RUB;
  if (amount > c + 1e-9) return { error: 'На счёте брокера недостаточно рублей.' };
  const tax = withdrawTax(br, amount);
  if (amount + tax > c + 0.011) return { error: 'С учётом налога можно вывести не больше ' + maxWithdraw(br).toFixed(2) + ' ₽.', max: maxWithdraw(br) };
  br.cash.RUB = Math.max(0, r2(c - amount - tax)); br.withdrawn = r2(br.withdrawn + amount);
  br.taxWithheldYtd = r2(br.taxWithheldYtd + tax); br.taxPaidTotal = r2(br.taxPaidTotal + tax);
  s.wallet.RUB = r2(s.wallet.RUB + amount);
  s.ops.unshift({ ts, type: 'withdraw', cur: 'RUB', amount: -amount, broker: br.name, note: 'Вывод на кошелёк' + (tax > 0 ? ', налог удержан ' + tax.toFixed(2) + ' ₽' : '') });
  if (tax > 0) s.ops.unshift({ ts, type: 'tax', cur: 'RUB', amount: -tax, broker: br.name, note: 'НДФЛ при выводе' });
  return { state: s, tax };
}

// Результат закрытой сделки (прибыль или убыток после комиссий) попадает в налоговую базу года.
export function recordRealized(state, key, amount, note, ts = Date.now()) {
  const st = settleYear(state, key, ts); if (st.error) return st;
  const s = st.state, br = s.brokers.find((b) => b.key === key);
  br.cash.RUB = r2(br.cash.RUB + amount); br.realizedYtd = r2(br.realizedYtd + amount);
  s.ops.unshift({ ts, type: 'trade', cur: 'RUB', amount, broker: br.name, note: note || 'Результат сделки' });
  return { state: s };
}

export function summary(state) {
  const cash = state.brokers.reduce((a, b) => a + (b.cash.RUB || 0), 0), capital = r2(state.wallet.RUB + cash);
  const taxPaid = r2(state.brokers.reduce((a, b) => a + b.taxPaidTotal, 0)), owed = r2(state.brokers.reduce((a, b) => a + taxOwed(b), 0));
  const realized = r2(state.brokers.reduce((a, b) => a + b.realizedYtd, 0));
  const net = r2(capital - owed - state.external);
  return { capital, external: state.external, taxPaid, owed, realized, net, wallet: state.wallet.RUB, cash: r2(cash) };
}
