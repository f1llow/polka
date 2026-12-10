export const GOODS = [
  { id: 'coffee', name: 'Кофе', icon: '☕', color: 'peach', cost: 65, price: 140, demand: 9, stock: 18 },
  { id: 'bread', name: 'Хлеб', icon: '🥖', color: 'yellow', cost: 28, price: 65, demand: 11, stock: 16 },
  { id: 'milk', name: 'Молоко', icon: '🥛', color: 'blue', cost: 44, price: 92, demand: 7, stock: 12 },
  { id: 'apple', name: 'Яблоки', icon: '🍎', color: 'pink', cost: 22, price: 48, demand: 8, stock: 14 },
  { id: 'juice', name: 'Сок', icon: '🧃', color: 'green', cost: 37, price: 84, demand: 6, stock: 10 }
];
export const LEVELS = [
  { title: 'Ларёк', cost: 0, revenue: 0, perk: 'Первая точка в районе' },
  { title: 'Магазин', cost: 3500, revenue: 8000, perk: 'Больше покупателей в первой точке' },
  { title: 'Торговая сеть', cost: 6500, revenue: 24000, perk: 'Вторая точка с отдельным складом и правилами' }
];
export const TYPES = { buy: 'Поставка', sale: 'Продажа', draw: 'Вывод игроку', expand: 'Расширение' };
export const INITIAL_CASH = 18000;
export const KEY = 'polka.game.v1';
export const ALPHA = 0.35;

function createStore(id, name) {
  return {
    id, name, stock: Object.fromEntries(GOODS.map(g => [g.id, 0])),
    prices: Object.fromEntries(GOODS.map(g => [g.id, g.price])),
    model: Object.fromEntries(GOODS.map(g => [g.id, { value: g.demand, count: 0 }])),
    signals: [],
    rule: { enabled: false, min: 8, buffer: 3 }
  };
}

export function newGame() {
  const state = { version: 1, day: 1, level: 0, cash: INITIAL_CASH, stores: [createStore('center', 'На Садовой')], ledger: [], activity: [] };
  for (const good of GOODS) order(state, state.stores[0], good, good.stock, 'Старт');
  return state;
}

function record(state, store, type, good, quantity, unit, cash, stockDelta, source) {
  const row = {
    id: state.ledger.length + 1, day: state.day, storeId: store.id, type, goodId: good?.id ?? null,
    quantity, unit, cash, stockDelta, source, balance: state.cash + cash,
    stockAfter: good ? store.stock[good.id] + stockDelta : null
  };
  state.cash = row.balance;
  if (good) store.stock[good.id] = row.stockAfter;
  state.ledger.push(row);
  return row;
}

export function order(state, store, good, quantity, source = 'Вручную') {
  if (!Number.isSafeInteger(quantity) || quantity <= 0 || quantity > 9999) return 'Введите количество от 1 до 9 999.';
  if (good.cost * quantity > state.cash) return 'В кассе недостаточно денег. Поставка целиком отклонена.';
  return record(state, store, 'buy', good, quantity, good.cost, -good.cost * quantity, quantity, source);
}

export function sell(state, store, good, quantity, source = 'Вручную') {
  if (!Number.isSafeInteger(quantity) || quantity <= 0 || quantity > 9999) return 'Введите количество от 1 до 9 999.';
  if (store.stock[good.id] < quantity) return 'Такого количества нет на складе.';
  const price = store.prices[good.id];
  return record(state, store, 'sale', good, quantity, price, price * quantity, -quantity, source);
}

export function withdraw(state, store, amount) {
  if (!Number.isSafeInteger(amount) || amount <= 0 || amount > state.cash) return 'Введите целую сумму в пределах остатка кассы.';
  return record(state, store, 'draw', null, 0, 0, -amount, 0, 'Вручную');
}

export function totals(rows) {
  const result = { revenue: 0, spend: 0, draw: 0 };
  for (const row of rows) {
    if (row.type === 'sale') result.revenue += row.cash;
    if (row.type === 'buy' || row.type === 'expand') result.spend -= row.cash;
    if (row.type === 'draw') result.draw -= row.cash;
  }
  return { ...result, result: result.revenue - result.spend, delta: result.revenue - result.spend - result.draw };
}

export function expansion(state) {
  const next = LEVELS[state.level + 1];
  const revenue = totals(state.ledger).revenue;
  return { next, revenue, ready: Boolean(next && revenue >= next.revenue && state.cash >= next.cost) };
}

export function expand(state) {
  const { next, ready } = expansion(state);
  if (!ready) return 'Условия расширения ещё не выполнены.';
  record(state, state.stores[0], 'expand', null, 0, 0, -next.cost, 0, 'Развитие');
  state.level += 1;
  if (state.level === 2) state.stores.push(createStore('station', 'У вокзала'));
  return next.title;
}

export function resetModel(store) {
  store.model = createStore(store.id, store.name).model;
  store.signals = [];
}

export function forecast(store, good) {
  return Math.round(store.model[good.id].value);
}

function simulateDay(state, store) {
  const summary = { day: state.day, storeId: store.id, served: 0, missed: 0, revenue: 0, auto: [] };
  for (const [index, good] of GOODS.entries()) {
    const rule = store.rule;
    const estimate = forecast(store, good);
    if (rule.enabled && store.stock[good.id] <= rule.min) {
      const target = Math.max(rule.min, estimate) + rule.buffer;
      const quantity = target - store.stock[good.id];
      if (quantity > 0) {
        const result = order(state, store, good, quantity, 'Автозаказ');
        summary.auto.push({ goodId: good.id, quantity, estimate, cost: quantity * good.cost, accepted: typeof result !== 'string' });
      }
    }
    const weather = [3, -2, 0, 4, -1, 5, 2][(state.day - 1 + index * 2) % 7];
    const traffic = store.id === 'station' ? 5 : state.level > 0 ? 3 : 0;
    const demand = Math.max(0, good.demand + weather + traffic);
    const quantity = Math.min(demand, store.stock[good.id]);
    if (quantity > 0) summary.revenue += sell(state, store, good, quantity, 'Посетители').cash;
    const missed = demand - quantity;
    summary.served += quantity;
    summary.missed += missed;
    const model = store.model[good.id];
    const before = model.value;
    model.value = before + ALPHA * (demand - before);
    model.count += 1;
    store.signals.push({ day: state.day, goodId: good.id, quantity, missed, before, after: model.value });
  }
  store.signals = store.signals.slice(-100);
  state.activity.push(summary);
}

export function simulate(state, days) {
  if (!Number.isInteger(days) || days < 1 || days > 30) return;
  for (let count = 0; count < days; count++) {
    for (const store of state.stores) simulateDay(state, store);
    state.day += 1;
  }
  state.activity = state.activity.slice(-90);
}

export function loadGame(storage) {
  try {
    const data = JSON.parse(storage.getItem(KEY));
    if (data?.version === 1 && data.stores?.length && Array.isArray(data.ledger)) return data;
  } catch {
    // A blocked or invalid local save starts a fresh game.
  }
  return newGame();
}
