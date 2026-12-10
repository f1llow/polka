import test from 'node:test';
import assert from 'node:assert/strict';
import { ALPHA, GOODS, INITIAL_CASH, KEY, newGame, order, sell, withdraw, totals, simulate, expand, expansion, resetModel, forecast, loadGame } from '../dist/model.mjs';

const coffee = GOODS[0];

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
