export const GOODS = [
  { id: 'coffee', name: 'Кофе', icon: '☕', color: 'peach', cost: 65, price: 140, demand: 9, stock: 18 },
  { id: 'bread', name: 'Хлеб', icon: '🥖', color: 'yellow', cost: 28, price: 65, demand: 11, stock: 16 },
  { id: 'milk', name: 'Молоко', icon: '🥛', color: 'blue', cost: 44, price: 92, demand: 7, stock: 12 },
  { id: 'apple', name: 'Яблоки', icon: '🍎', color: 'pink', cost: 22, price: 48, demand: 8, stock: 14 },
  { id: 'juice', name: 'Сок', icon: '🧃', color: 'green', cost: 37, price: 84, demand: 6, stock: 10 },
  { id: 'tea', name: 'Чай', icon: '🍵', color: 'green', cost: 40, price: 95, demand: 7, level: 1 },
  { id: 'cookies', name: 'Печенье', icon: '🍪', color: 'yellow', cost: 52, price: 115, demand: 6, level: 1 },
  { id: 'cheese', name: 'Сыр', icon: '🧀', color: 'peach', cost: 105, price: 225, demand: 5, level: 2 },
  { id: 'chocolate', name: 'Шоколад', icon: '🍫', color: 'lavender', cost: 79, price: 175, demand: 7, level: 2 }
];
export const LEVELS = [
  { title: 'Ларёк', cost: 0, revenue: 0, perk: 'Первая точка в районе' },
  { title: 'Магазин', cost: 3500, revenue: 8000, perk: 'Больше покупателей, чай и печенье' },
  { title: 'Торговая сеть', cost: 6500, revenue: 24000, perk: 'Вторая точка, сыр и шоколад' }
];
export const TYPES = { buy: 'Поставка', sale: 'Продажа', draw: 'Вывод игроку', expand: 'Расширение' };
export const INITIAL_CASH = 18000;
export const KEY = 'polka.game.v1';
export const ALPHA = 0.35;
export const availableGoods = state => GOODS.filter(good => (good.level ?? 0) <= state.level);
export const expressCost = good => Math.ceil(good.cost * 1.25);
const EXPRESS = 'Срочная поставка';
const BUYERS = [
  { label: 'Соседка', icon: '🧣' }, { label: 'Курьер', icon: '🛵' },
  { label: 'Студент', icon: '🎧' }, { label: 'Семья', icon: '🛍️' },
  { label: 'Пассажир', icon: '🎒' }, { label: 'Бариста', icon: '🧢' }
];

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
  for (const good of availableGoods(state)) order(state, state.stores[0], good, good.stock, 'Старт');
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
  if (state.shift && source === 'Вручную') return 'Обычные поставки доступны между сменами. Во время смены можно заказать недостающее срочно.';
  if ((good.level ?? 0) > state.level) return 'Этот товар откроется после расширения.';
  if (!Number.isSafeInteger(quantity) || quantity <= 0 || quantity > 9999) return 'Введите количество от 1 до 9 999.';
  const unit = source === EXPRESS ? expressCost(good) : good.cost;
  if (unit * quantity > state.cash) return 'В кассе недостаточно денег. Поставка целиком отклонена.';
  return record(state, store, 'buy', good, quantity, unit, -unit * quantity, quantity, source);
}

export function quoteDelivery(state, quantities) {
  const catalog = new Map(availableGoods(state).map(good => [good.id, good]));
  const lines = [];
  let total = 0;
  for (const [id, quantity] of Object.entries(quantities)) {
    const good = catalog.get(id);
    if (!good) return 'Один из товаров пока недоступен.';
    if (!Number.isSafeInteger(quantity) || quantity < 0 || quantity > 9999) {
      return 'Укажите целое количество от 0 до 9 999 для каждого товара.';
    }
    if (quantity > 0) {
      lines.push({ good, quantity });
      total += good.cost * quantity;
    }
  }
  return { lines, total };
}

export function acceptDelivery(state, store, quantities) {
  if (state.shift) return 'Обычные поставки доступны между сменами.';
  const quote = quoteDelivery(state, quantities);
  if (typeof quote === 'string') return quote;
  if (!quote.lines.length) return 'Добавьте хотя бы один товар.';
  if (quote.total > state.cash) return 'В кассе недостаточно денег. Поставка целиком отклонена.';
  return quote.lines.map(({ good, quantity }) => order(state, store, good, quantity));
}

export function sell(state, store, good, quantity, source = 'Вручную') {
  if (state.shift && source === 'Вручную') return 'Во время смены продажи проводятся на кассе по заказам покупателей.';
  if ((good.level ?? 0) > state.level) return 'Этот товар откроется после расширения.';
  if (!Number.isSafeInteger(quantity) || quantity <= 0 || quantity > 9999) return 'Введите количество от 1 до 9 999.';
  if (store.stock[good.id] < quantity) return 'Такого количества нет на складе.';
  const price = store.prices[good.id];
  return record(state, store, 'sale', good, quantity, price, price * quantity, -quantity, source);
}

export function sellCart(state, store, cart) {
  if (state.shift) return 'Во время смены проведите продажу по заказу покупателя.';
  const catalog = new Map(availableGoods(state).map(good => [good.id, good]));
  const lines = [];
  for (const [id, quantity] of Object.entries(cart)) {
    const good = catalog.get(id);
    if (!good || !Number.isSafeInteger(quantity) || quantity <= 0 || quantity > 9999) return 'Проверьте товары и количество.';
    if (quantity > store.stock[id]) return `Не хватает товара: ${good.name}.`;
    lines.push({ good, quantity });
  }
  if (!lines.length) return 'Добавьте товар в чек.';
  return lines.map(({ good, quantity }) => sell(state, store, good, quantity));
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
  return { next, revenue, ready: Boolean(!state.shift && next && revenue >= next.revenue && state.cash >= next.cost) };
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

function prepareShift(state, store, restock = false) {
  const traffic = store.id === 'station' ? 5 : state.level > 0 ? 3 : 0;
  const groups = 4 + state.level;
  const buyers = Array.from({ length: groups }, (_, index) => ({
    ...BUYERS[(state.day - 1 + index + (store.id === 'station' ? 2 : 0)) % BUYERS.length],
    items: [],
    status: 'waiting'
  }));
  const shift = {
    day: state.day, storeId: store.id, buyers, served: 0, missed: 0, skipped: 0, revenue: 0, auto: [],
    sales: {}, requests: {}
  };
  for (const [index, good] of availableGoods(state).entries()) {
    const rule = store.rule;
    const estimate = forecast(store, good);
    if ((restock || rule.enabled) && store.stock[good.id] <= rule.min) {
      const target = Math.max(rule.min, estimate) + rule.buffer;
      const quantity = target - store.stock[good.id];
      if (quantity > 0) {
        const result = order(state, store, good, quantity, 'Автозаказ');
        shift.auto.push({ goodId: good.id, quantity, estimate, cost: quantity * good.cost, accepted: typeof result !== 'string' });
      }
    }
    const weather = [3, -2, 0, 4, -1, 5, 2][(state.day - 1 + index * 2) % 7];
    const demand = Math.max(0, good.demand + weather + traffic);
    shift.requests[good.id] = demand;
    shift.sales[good.id] = 0;
    // Distribute all requested units across two baskets with different item mixes.
    const first = (state.day + index) % groups;
    const primary = Math.ceil(demand * 0.6);
    if (primary) buyers[first].items.push({ goodId: good.id, quantity: primary });
    if (demand - primary) buyers[(first + 1) % groups].items.push({ goodId: good.id, quantity: demand - primary });
  }
  shift.buyers = buyers.filter(buyer => buyer.items.length);
  return shift;
}

export function startShift(state, store) {
  if (state.shift) return 'Смена уже открыта.';
  state.shift = prepareShift(state, store);
  return state.shift;
}

export function buyerCart(store, buyer) {
  return Object.fromEntries(buyer.items.flatMap(({ goodId, quantity }) => {
    const draft = buyer.cart?.[goodId];
    const selected = Number.isSafeInteger(draft) ? Math.min(draft, quantity, store.stock[goodId], 9999) : 0;
    return selected > 0 ? [[goodId, selected]] : [];
  }));
}

function checkout(state, store, shift, index, skip, cart) {
  const buyer = shift.buyers[index];
  if (buyer?.status !== 'waiting') return 'Этот заказ уже обработан.';
  const receipt = { label: buyer.label, sold: 0, missed: 0, revenue: 0, skipped: skip };
  for (const item of buyer.items) {
    const good = GOODS.find(entry => entry.id === item.goodId);
    const quantity = skip ? 0 : cart ? cart[good.id] ?? 0 : Math.min(item.quantity, store.stock[good.id]);
    if (quantity) {
      receipt.revenue += sell(state, store, good, quantity, 'Посетители').cash;
      shift.sales[good.id] += quantity;
    }
    receipt.sold += quantity;
    receipt.missed += item.quantity - quantity;
  }
  shift.served += receipt.sold;
  shift.missed += receipt.missed;
  shift.revenue += receipt.revenue;
  if (skip) shift.skipped += 1;
  buyer.status = skip ? 'skipped' : 'done';
  delete buyer.cart;
  shift.last = receipt;
  return receipt;
}

export function serveBuyer(state, index, skip = false) {
  if (!state.shift) return 'Откройте смену.';
  const store = state.stores.find(entry => entry.id === state.shift.storeId);
  return checkout(state, store, state.shift, index, skip);
}

export function ringBuyer(state, index) {
  const shift = state.shift;
  const buyer = shift?.buyers[index];
  if (buyer?.status !== 'waiting') return 'Этот заказ уже обработан.';
  const store = state.stores.find(entry => entry.id === shift.storeId);
  const cart = buyerCart(store, buyer);
  if (!Object.keys(cart).length) return 'Добавьте товар в чек.';
  return checkout(state, store, shift, index, false, cart);
}

export function orderExpress(state, index, good) {
  const shift = state.shift;
  const buyer = shift?.buyers[index];
  const item = buyer?.items.find(entry => entry.goodId === good.id);
  if (buyer?.status !== 'waiting' || !item) return 'Этот товар не нужен для выбранного заказа.';
  const store = state.stores.find(entry => entry.id === shift.storeId);
  const short = item.quantity - store.stock[good.id];
  return short > 0 ? order(state, store, good, short, EXPRESS) : 'Этого товара уже достаточно.';
}

function finishShift(state, store, shift) {
  const { day, storeId, served, missed, revenue, auto, skipped } = shift;
  for (const good of availableGoods(state)) {
    const demand = shift.requests[good.id];
    const quantity = shift.sales[good.id];
    const model = store.model[good.id];
    const before = model.value;
    model.value = before + ALPHA * (demand - before);
    model.count += 1;
    store.signals.push({ day, goodId: good.id, quantity, missed: demand - quantity, before, after: model.value });
  }
  store.signals = store.signals.slice(-100);
  state.activity.push({ day, storeId, served, missed, revenue, auto, skipped, buyers: shift.buyers.length });
}

function simulateDay(state, store, restock = false) {
  const shift = prepareShift(state, store, restock);
  shift.buyers.forEach((_, index) => checkout(state, store, shift, index, false));
  finishShift(state, store, shift);
  return shift;
}

export function closeShift(state) {
  const shift = state.shift;
  if (!shift) return 'Откройте смену.';
  if (shift.buyers.some(buyer => buyer.status === 'waiting')) return 'В очереди ещё есть заказы.';
  for (const store of state.stores) {
    if (store.id === shift.storeId) finishShift(state, store, shift);
    else simulateDay(state, store);
  }
  state.day += 1;
  state.activity = state.activity.slice(-90);
  delete state.shift;
  return shift;
}

export function simulate(state, days, { restock = false } = {}) {
  if (state.shift) return 'Сначала закройте открытую смену.';
  if (!Number.isInteger(days) || days < 1 || days > 30) return;
  const firstDay = state.day;
  const report = { revenue: 0, served: 0, missed: 0, ordered: 0, rejected: 0 };
  for (let count = 0; count < days; count++) {
    for (const store of state.stores) {
      const shift = simulateDay(state, store, restock);
      report.revenue += shift.revenue;
      report.served += shift.served;
      report.missed += shift.missed;
      for (const order of shift.auto) {
        if (order.accepted) report.ordered += 1;
        else report.rejected += 1;
      }
    }
    state.day += 1;
  }
  state.activity = state.activity.slice(-90);
  state.lastBatch = { ...report, firstDay, lastDay: state.day - 1 };
  return report;
}

export function loadGame(storage) {
  try {
    const data = JSON.parse(storage.getItem(KEY));
    if (data?.version === 1 && data.stores?.length && Array.isArray(data.ledger)) {
      for (const store of data.stores) {
        const fresh = createStore(store.id, store.name);
        store.stock = { ...fresh.stock, ...store.stock };
        store.prices = { ...fresh.prices, ...store.prices };
        store.model = { ...fresh.model, ...store.model };
      }
      return data;
    }
  } catch {
    // A blocked or invalid local save starts a fresh game.
  }
  return newGame();
}
