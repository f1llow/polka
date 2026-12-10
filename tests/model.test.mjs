import test from 'node:test';
import assert from 'node:assert/strict';
import { ALPHA, GOODS, INITIAL_CASH, KEY, availableGoods, newGame, order, quoteDelivery, acceptDelivery, sell, sellCart, buyerCart, ringBuyer, withdraw, totals, simulate, expand, expansion, resetModel, forecast, loadGame, startShift, closeShift, serveBuyer, orderExpress, expressCost } from '../dist/model.mjs';

const coffee = GOODS[0];

test('ручной чек списывает только выбранные товары и проводится целиком', () => {
  const state = newGame();
  const store = state.stores[0];
  const before = structuredClone(state);
  assert.equal(typeof sellCart(state, store, { coffee: 1, bread: 17 }), 'string');
  assert.deepEqual(state, before);
  assert.equal(sellCart(state, store, { coffee: 2, bread: 1 }).length, 2);
  assert.equal(store.stock.coffee, 16);
  assert.equal(store.stock.bread, 15);
  assert.equal(state.cash, before.cash + 345);
});

test('черновик покупателя переживает перезагрузку и не уменьшает запасы до чека', () => {
  const state = newGame();
  const store = state.stores[0];
  const shift = startShift(state, store);
  const index = shift.buyers.findIndex(buyer => buyer.items.some(item => item.goodId === coffee.id));
  assert.equal(typeof ringBuyer(state, index), 'string');
  shift.buyers[index].cart = { coffee: 2 };
  const restored = loadGame({ getItem: () => JSON.stringify(state) });
  assert.deepEqual(buyerCart(restored.stores[0], restored.shift.buyers[index]), { coffee: 2 });
  assert.equal(restored.stores[0].stock.coffee, 18);
  assert.equal(ringBuyer(restored, index).revenue, 280);
  assert.equal(restored.stores[0].stock.coffee, 16);
  assert.equal(restored.ledger.at(-1).goodId, 'coffee');
  assert.equal(typeof ringBuyer(restored, index), 'string');
});

test('временное пополнение симуляции оплачивается и сохраняет настройки точки', () => {
  const state = newGame();
  const store = state.stores[0];
  sell(state, store, coffee, store.stock.coffee);
  const before = state.ledger.length;
  assert.equal(store.rule.enabled, false);
  const result = simulate(state, 7, { restock: true });
  assert.ok(result.ordered > 0);
  assert.ok(state.ledger.slice(before).some(row => row.goodId === 'coffee' && row.source === 'Автозаказ' && row.cash < 0));
  assert.equal(store.rule.enabled, false);
  assert.equal(state.lastBatch.ordered, result.ordered);
  assert.equal(INITIAL_CASH + totals(state.ledger).delta, state.cash);
});

test('поставка нескольких товаров просчитывается заранее и проводится целиком', () => {
  const state = newGame();
  const store = state.stores[0];
  const before = structuredClone(state);
  assert.equal(quoteDelivery(state, { coffee: 5, bread: 2 }).total, 381);
  assert.equal(typeof acceptDelivery(state, store, { coffee: 1, bread: 9999 }), 'string');
  assert.equal(typeof acceptDelivery(state, store, { coffee: 1, bread: 1.5 }), 'string');
  assert.equal(typeof acceptDelivery(state, store, { coffee: 1, tea: 1 }), 'string');
  assert.deepEqual(state, before);
  const receipt = acceptDelivery(state, store, { coffee: 5, bread: 2 });
  assert.equal(receipt.length, 2);
  assert.equal(state.cash, before.cash - 381);
  assert.equal(store.stock.coffee, 23);
  assert.equal(store.stock.bread, 18);
  assert.equal(INITIAL_CASH + totals(state.ledger).delta, state.cash);
});

test('поставка, продажа, вывод и сверка до рубля', () => {
  const s = newGame();
  const store = s.stores[0];
  const opening = s.cash;
  assert.equal(order(s, store, coffee, 5).stockAfter, 23);
  assert.equal(s.cash, opening - 325);
  assert.equal(sell(s, store, coffee, 2).stockAfter, 21);
  assert.equal(s.cash, opening - 45);
  assert.equal(withdraw(s, store, 100).cash, -100);
  const report = totals(s.ledger);
  assert.equal(report.revenue, 280);
  assert.equal(report.draw, 100);
  assert.equal(report.result, report.revenue - report.spend);
  assert.equal(INITIAL_CASH + report.delta, s.cash);
});

test('отказы не меняют кассу, склад и журнал', () => {
  const s = newGame();
  const store = s.stores[0];
  const before = structuredClone(s);
  assert.match(order(s, store, coffee, 9999), /недостаточно/);
  assert.equal(typeof sell(s, store, coffee, 19), 'string');
  assert.equal(typeof order(s, store, coffee, 0), 'string');
  assert.equal(typeof withdraw(s, store, s.cash + 1), 'string');
  assert.deepEqual(s, before);
});

test('сигналы учитывают дефицит и влияют на последующий автозаказ', () => {
  const s = newGame();
  const store = s.stores[0];
  sell(s, store, coffee, store.stock.coffee);
  simulate(s, 1);
  const signal = store.signals.find(row => row.goodId === coffee.id);
  assert.equal(signal.quantity, 0);
  assert.equal(signal.missed, 12);
  assert.equal(signal.after, 9 + ALPHA * (12 - 9));
  assert.equal(forecast(store, coffee), 10);
  const snapshot = structuredClone(s);
  resetModel(snapshot.stores[0]);
  assert.deepEqual(snapshot.ledger, s.ledger);
  assert.equal(snapshot.stores[0].model.coffee.count, 0);
  store.rule.enabled = true;
  snapshot.stores[0].rule.enabled = true;
  simulate(s, 1);
  simulate(snapshot, 1);
  assert.equal(s.activity.at(-1).auto.find(row => row.goodId === coffee.id).quantity, 13);
  assert.equal(snapshot.activity.at(-1).auto.find(row => row.goodId === coffee.id).quantity, 12);
});

test('автоматизация показывает отказ при нулевой кассе', () => {
  const s = newGame();
  const store = s.stores[0];
  sell(s, store, coffee, store.stock.coffee);
  withdraw(s, store, s.cash);
  store.rule.enabled = true;
  simulate(s, 1);
  assert.equal(s.activity[0].auto.find(row => row.goodId === coffee.id).accepted, false);
  assert.equal(s.ledger.some(row => row.goodId === coffee.id && row.source === 'Автозаказ'), false);
});

test('поток смен, расширение и независимые остатки по точкам', () => {
  const s = newGame();
  assert.equal(expansion(s).ready, false);
  s.stores[0].rule.enabled = true;
  simulate(s, 7);
  assert.equal(expand(s), 'Магазин');
  simulate(s, 30);
  assert.equal(expand(s), 'Торговая сеть');
  const second = s.stores[1];
  assert.equal(second.stock.coffee, 0);
  assert.equal(second.rule.enabled, false);
  assert.equal(second.model.coffee.value, coffee.demand);
  second.rule.enabled = true;
  simulate(s, 30);
  assert.ok(s.ledger.length > 500);
  assert.ok(s.ledger.some(row => row.storeId === second.id && row.type === 'sale'));
  const balances = Object.fromEntries(s.stores.map(store => [store.id, Object.fromEntries(GOODS.map(good => [good.id, 0]))]));
  let runningCash = INITIAL_CASH;
  for (const row of s.ledger) {
    runningCash += row.cash;
    assert.equal(runningCash, row.balance);
    assert.ok(runningCash >= 0);
    if (!row.goodId) continue;
    balances[row.storeId][row.goodId] += row.stockDelta;
    assert.equal(balances[row.storeId][row.goodId], row.stockAfter);
    assert.ok(row.stockAfter >= 0);
  }
  assert.equal(s.cash, runningCash);
  for (const store of s.stores) assert.deepEqual(balances[store.id], store.stock);
  assert.ok(s.stores.every(store => store.signals.length <= 100));
});

test('сохранение и восстановление прогноза, правил и журнала', () => {
  const s = newGame();
  s.stores[0].rule.enabled = true;
  simulate(s, 7);
  const storage = new Map([[KEY, JSON.stringify(s)]]);
  assert.deepEqual(loadGame({ getItem: key => storage.get(key) }), s);
  assert.deepEqual(loadGame({ getItem: () => 'сломано' }), newGame());
  assert.deepEqual(loadGame(null), newGame());
});

test('ручная очередь, срочная поставка и закрытие дня дают сверяемые записи', () => {
  const state = newGame();
  const store = state.stores[0];
  sell(state, store, coffee, store.stock.coffee);
  const shift = startShift(state, store);
  assert.equal(shift.buyers.length, 4);
  assert.equal(typeof startShift(state, store), 'string');
  assert.equal(typeof closeShift(state), 'string');
  assert.equal(typeof simulate(state, 7), 'string');
  assert.equal(typeof order(state, store, coffee, 1), 'string');
  const index = shift.buyers.findIndex(buyer => buyer.items.some(item => item.goodId === coffee.id));
  const requested = shift.buyers[index].items.find(item => item.goodId === coffee.id).quantity;
  const initialCash = state.cash;
  const delivery = orderExpress(state, index, coffee);
  assert.equal(delivery.quantity, requested);
  assert.equal(delivery.unit, expressCost(coffee));
  assert.equal(delivery.cash, -requested * expressCost(coffee));
  assert.equal(state.cash, initialCash + delivery.cash);
  assert.equal(typeof orderExpress(state, index, coffee), 'string');
  assert.ok(serveBuyer(state, index).revenue > 0);
  assert.equal(typeof serveBuyer(state, index), 'string');
  const waiting = shift.buyers.findIndex(buyer => buyer.status === 'waiting');
  assert.ok(serveBuyer(state, waiting, true).missed > 0);
  const restored = loadGame({ getItem: () => JSON.stringify(state) });
  assert.deepEqual(restored.shift, shift);
  assert.equal(restored.stores[0].model.coffee.count, 0);
  restored.shift.buyers.forEach((buyer, i) => { if (buyer.status === 'waiting') serveBuyer(restored, i); });
  const result = closeShift(restored);
  assert.equal(restored.day, 2);
  assert.equal(restored.shift, undefined);
  assert.equal(restored.activity[0].skipped, 1);
  assert.equal(result.served + result.missed, Object.values(result.requests).reduce((a,b) => a+b, 0));
  assert.equal(restored.stores[0].model.coffee.count, 1);
  assert.equal(INITIAL_CASH + totals(restored.ledger).delta, restored.cash);
});

test('расширение разблокирует ассортимент, старые сохранения получают недостающие поля', () => {
  const state = newGame();
  const store = state.stores[0];
  const tea = GOODS.find(good => good.id === 'tea');
  const initialIds = availableGoods(state).map(good => good.id);
  assert.equal(initialIds.length, 5);
  assert.equal(typeof order(state, store, tea, 1), 'string');
  store.rule.enabled = true;
  simulate(state, 7);
  assert.equal(expand(state), 'Магазин');
  assert.deepEqual(availableGoods(state).slice(5).map(good => good.id), ['tea', 'cookies']);
  assert.equal(store.stock.tea, 0);
  assert.equal(order(state, store, tea, 3).stockAfter, 3);
  simulate(state, 7);
  assert.equal(expand(state), 'Торговая сеть');
  assert.deepEqual(availableGoods(state).slice(7).map(good => good.id), ['cheese', 'chocolate']);
  const source = structuredClone(state);
  for (const shop of source.stores) {
    for (const maps of [shop.stock, shop.prices, shop.model]) {
      for (const good of GOODS.filter(entry => entry.level)) delete maps[good.id];
    }
  }
  const migrated = loadGame({ getItem: () => JSON.stringify(source) });
  assert.equal(migrated.stores[1].stock.cheese, 0);
  assert.equal(migrated.stores[0].prices.tea, tea.price);
  assert.deepEqual(migrated.stores[0].model.tea, { value: tea.demand, count: 0 });
  assert.deepEqual(migrated.ledger, source.ledger);
});
