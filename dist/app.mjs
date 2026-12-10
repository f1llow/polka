import { GOODS, LEVELS, TYPES, KEY, INITIAL_CASH, ALPHA, availableGoods, expressCost, startShift, serveBuyer, orderExpress, closeShift, loadGame, quoteDelivery, acceptDelivery, sellCart, buyerCart, ringBuyer, withdraw, totals, expansion, expand, resetModel, forecast, simulate } from './model.mjs';

const app = document.querySelector('#app');
const dialog = document.querySelector('#dialog');
const status = document.querySelector('#status');
const tabs = { overview: 'Обзор', stock: 'Склад', journal: 'Журнал', analytics: 'Аналитика' };
const fmt = new Intl.NumberFormat('ru-RU');
const decimal = new Intl.NumberFormat('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const rub = value => fmt.format(value) + ' ₽';
const sign = value => value > 0 ? '+' : '';
const cashDelta = value => sign(value) + rub(value);
const goodById = id => GOODS.find(good => good.id === id);
const currentView = () => Object.hasOwn(tabs, location.hash.slice(1)) ? location.hash.slice(1) : 'overview';
const button = (label, action, style = '', extra = '') => `<button type="button" class="btn ${style}" data-action="${action}" ${extra}>${label}</button>`;

let storage;
try { storage = window.localStorage; } catch { storage = null; }
let state = loadGame(storage);
let storeId = state.shift?.storeId ?? state.stores[0].id;
let journalPage = 0;
let shiftDay;
let buyerIndex;
let playScene = false;
let counterCart = {};
let toastTimer;
let filters = { stock: '', stockLevel: '', journal: '', type: '', period: 'all', journalStore: '' };
const activeStore = () => state.stores.find(store => store.id === storeId) ?? state.stores[0];

function notify(message) {
  clearTimeout(toastTimer);
  status.textContent = message;
  status.classList.add('visible');
  toastTimer = setTimeout(() => status.classList.remove('visible'), 5500);
}

function persist() {
  try { storage.setItem(KEY, JSON.stringify(state)); return true; }
  catch { return false; }
}

function commit(message) {
  if (!persist()) message += ' Сохранение в этом браузере недоступно.';
  render();
  notify(message);
}

function stats() {
  const { revenue, spend, draw } = totals(state.ledger);
  return `<section class="metrics" aria-label="Показатели сети">
    <article><span class="metric-icon lime" aria-hidden="true">₽</span><div><span>Касса</span><strong>${rub(state.cash)}</strong><small>Доступно для закупок</small></div></article>
    <article><span class="metric-icon pale" aria-hidden="true">↗</span><div><span>Выручка</span><strong>${rub(revenue)}</strong><small>Продажи за всё время</small></div></article>
    <article><span class="metric-icon peach" aria-hidden="true">↘</span><div><span>Расходы</span><strong>${rub(spend)}</strong><small>Поставки и расширение</small></div></article>
    <article><span class="metric-icon lavender" aria-hidden="true">◎</span><div><span>Выведено игроку</span><strong>${rub(draw)}</strong><small>Отдельно от расходов</small></div></article>
  </section>`;
}

function world(store) {
  const sceneName = ['Районный ларёк', 'Районный магазин', 'Торговая сеть'][state.level];
  const count = state.stores.length;
  return `<section class="world">
    <div class="world-copy">
      <div class="world-meta"><span class="stage"><i></i>${LEVELS[state.level].title}</span><span>${count === 1 ? '1 торговая точка' : '2 торговые точки'}</span></div>
      <h1>${store.name}</h1>
      <p>${state.shift ? 'На кассе открыта смена. Обслужите покупателей в удобном порядке и закройте день.' : 'Обслужите очередь вручную или запустите несколько дней в автоматическом режиме.'}</p>
      <div class="world-actions">${button(state.shift ? 'Вернуться к кассе' : 'Открыть смену', state.shift ? 'shift-focus' : 'shift-start', 'primary')}${state.shift ? '' : button('Принять поставку', 'buy', 'outline dark')}${button('Симуляция дней', 'batch', 'outline dark', state.shift ? 'disabled' : '')}</div>
    </div>
    <figure class="scene level-${state.level} ${playScene ? 'scene-busy' : ''}" aria-hidden="true">
      <div class="sun"></div><div class="cloud cloud-a"></div><div class="cloud cloud-b"></div><div class="birds"></div>
      <div class="city city-a"></div><div class="city city-b"></div><div class="city city-c"></div><div class="city city-d"></div>
      <div class="ground"></div><div class="tree tree-left"></div><div class="tree tree-right"></div>
      ${state.level === 2 ? '<div class="branch"><small>ПОЛКА</small><span></span><span></span></div>' : ''}
      <div class="shop">
        ${state.level > 0 ? '<div class="roof"><span></span><span></span><span></span></div>' : ''}
        <div class="sign">ПОЛКА<span>.</span></div>
        <div class="awning"></div>
        <div class="facade"><div class="display"><span>☕</span><span>🥖</span><span>🍎</span></div><div class="door"></div>${state.level > 0 ? '<div class="display display-side"><span>🥛</span><span>🧃</span></div>' : ''}</div>
        <div class="shop-step"></div>
      </div>
      <div class="street-light"><i></i></div><div class="pavement-sign"><span>₽</span></div>
      <div class="person person-a"><i></i><b></b></div><div class="person person-b"><i></i><b></b></div><div class="crate"></div>
      <figcaption class="scene-caption"><span></span>${sceneName}</figcaption>
    </figure>
  </section>`;
}

function saleItems(store, buyer) {
  const items = buyer?.items ?? availableGoods(state).map(good => ({ goodId: good.id }));
  return items.map(({ goodId, quantity }) => {
    const good = goodById(goodId);
    const stock = store.stock[goodId];
    return { good, stock, requested: quantity, max: Math.min(quantity ?? 9999, stock), price: store.prices[goodId] };
  });
}

function retail(store, buyer, index) {
  const entries = saleItems(store, buyer);
  const cart = buyer ? buyerCart(store, buyer) : counterCart;
  const picked = entries.filter(entry => cart[entry.good.id] > 0);
  const total = picked.reduce((sum, entry) => sum + cart[entry.good.id] * entry.price, 0);
  const context = buyer ? `data-index="${index}"` : '';
  return `<div class="retail" ${context}>
    <div class="sales-floor">
      <div class="shelf-head"><h4>${buyer ? 'Полка заказа' : 'Торговый зал'}</h4>${buyer ? button('Собрать доступное', 'cart-fill', 'outline', entries.some(({ good, max }) => max > (cart[good.id] ?? 0)) ? '' : 'disabled') : ''}</div>
      <div class="sales-shelf" aria-label="Товары на полке">
        ${entries.map(({ good, requested, stock, price, max }) => {
          const count = cart[good.id] ?? 0;
          const locked = !max || count >= max;
          const short = Math.max(0, (requested ?? 0) - stock);
          const cost = short * expressCost(good);
          return `<div class="shelf-slot">
            <button type="button" class="shelf-product ${good.color}" data-action="cart-add" data-good="${good.id}" aria-label="Положить в чек: ${good.name}" ${locked ? 'disabled' : ''}>
              <span class="shelf-icon" aria-hidden="true">${good.icon}</span>
              <strong>${good.name}</strong><span>${rub(price)}</span>
              <small>${buyer ? `Нужно ${requested} · ` : ''}на полке ${stock - count}</small>
              <span class="shelf-add" aria-hidden="true">${locked ? (stock ? '✓' : '—') : '+'}</span>
            </button>
            ${short ? `<div class="shelf-express">${button(`Довезти · ${rub(cost)}`, 'express', 'outline', `data-good="${good.id}" data-index="${index}" aria-label="Срочно довезти: ${good.name}, ${rub(cost)}" ${cost > state.cash ? 'disabled' : ''}`)}${cost > state.cash ? '<small>Мало денег в кассе.</small>' : ''}</div>` : ''}
          </div>`;
        }).join('')}
      </div>
      ${entries.some(({ requested, stock }) => requested > stock) ? '<p class="express-copy">Срочная поставка закрывает нехватку одной позиции. Цена выше обычной на 25% с округлением вверх.</p>' : ''}
    </div>
    <div class="register">
      <div class="register-screen"><div><span>К оплате</span><strong aria-live="polite">${rub(total)}</strong></div><i aria-hidden="true">▤</i></div>
      <div class="register-lines">${picked.length ? picked.map(({ good, price }) => `<div class="register-item"><div><strong>${good.name}</strong><small>${cart[good.id]} × ${rub(price)}</small></div>
        ${button('−', 'cart-remove', 'outline', `data-good="${good.id}" aria-label="Убрать из чека: ${good.name}"`)}</div>`).join('') :
        '<p>Нажмите на товар на полке, чтобы добавить его в чек.</p>'}</div>
      <div class="register-actions">${button('Пробить чек', buyer ? 'ring-buyer' : 'ring-counter', 'primary', `${context} ${picked.length ? '' : 'disabled'}`)}
      ${buyer ? button('Пропустить заказ', 'skip', 'outline', context) : button('Отмена', 'close', 'outline')}</div>
    </div>
  </div>`;
}

function checkoutPanel(store) {
  const shift = state.shift;
  if (!shift) return '';
  const waiting = shift.buyers.filter(buyer => buyer.status === 'waiting').length;
  const selected = shift.buyers[buyerIndex]?.status === 'waiting' ? buyerIndex : shift.buyers.findIndex(buyer => buyer.status === 'waiting');
  const buyer = shift.buyers[selected];
  const autoAccepted = shift.auto.filter(order => order.accepted).length;
  const queues = shift.buyers.map((entry, index) => {
    const units = entry.items.reduce((sum, item) => sum + item.quantity, 0);
    const detail = entry.status === 'waiting' ? `${units} ед. · ${entry.items.map(item => goodById(item.goodId).name).join(', ')}` : entry.status === 'done' ? 'Проведено' : 'Пропущен';
    return `<button type="button" class="buyer-card" data-action="buyer" data-index="${index}" aria-pressed="${selected === index}" ${entry.status !== 'waiting' ? 'disabled' : ''}>
      <span class="buyer-icon" aria-hidden="true">${entry.icon}</span><span><strong>${entry.label}</strong><small>${detail}</small></span></button>`;
  }).join('');
  const last = shift.last;
  const receipt = last ? `<p class="receipt" role="status">${last.label} · ${last.skipped ? 'заказ пропущен' : `продано ${last.sold} ед. на ${rub(last.revenue)}`}${last.missed ? ` · спрос без продажи ${last.missed} ед.` : ''}</p>` : '';
  return `<section class="checkout panel" id="checkout" aria-labelledby="checkout-title">
    <div class="checkout-head"><div><p>День ${shift.day} · ${store.name}</p><h2 id="checkout-title" tabindex="-1">Касса открыта</h2></div>
      <span class="pill on">Обработано ${shift.buyers.length - waiting} из ${shift.buyers.length}</span></div>
    ${shift.auto.length ? `<p class="checkout-auto">Автозаказ утром: принято ${autoAccepted}, пропущено ${shift.auto.length - autoAccepted}.</p>` : ''}
    <div class="checkout-grid">
      <div class="buyer-list" aria-label="Очередь покупателей">${queues}</div>
      <div class="basket">
        ${buyer ? `<h3>Заказ · ${buyer.label}</h3>${retail(store, buyer, selected)}` :
          `<h3>Очередь закрыта</h3><p class="checkout-summary">Выручка ${rub(shift.revenue)} · продано ${shift.served} ед. · пропущено заказов ${shift.skipped}.${state.stores.length > 1 ? ' Остальные точки проведут этот день автоматически.' : ''}</p>
          <div class="basket-actions">${button('Закрыть смену', 'shift-close', 'primary')}</div>`}
          ${receipt}
      </div>
    </div>
  </section>`;
}

function shiftDetail(entry) {
  return `<span>День ${entry.day} <strong>${rub(entry.revenue)}</strong></span>
    <span>Продано <strong>${entry.served} ед.</strong></span>
    <span>Не хватило <strong class="${entry.missed ? 'missed' : ''}">${entry.missed} ед.</strong></span>`;
}

function shiftReport(store) {
  const shifts = state.activity.filter(entry => entry.storeId === store.id).slice(-7);
  const selected = shifts.find(entry => entry.day === shiftDay) ?? shifts.at(-1);
  const peak = Math.max(1, ...shifts.map(entry => entry.revenue));
  const header = `<div class="section-head"><div><h2>Итоги смен</h2><p>${store.name} · до 7 последних смен</p></div></div>`;
  if (!selected) {
    return `<section id="shift-report" class="panel shift-report">${header}
      <div class="report-empty"><span class="report-empty-icon" aria-hidden="true"><i></i><i></i><i></i><i></i></span>
      <p>Здесь появится выручка после первой смены.</p></div>
    </section>`;
  }
  const chart = shifts.map(entry => {
    const height = Math.round(entry.revenue * 100 / peak);
    return `<button type="button" class="chart-day" data-action="shift-day" data-day="${entry.day}" aria-pressed="${entry.day === selected.day}" aria-label="День ${entry.day}, выручка ${rub(entry.revenue)}">
      <span class="chart-track" aria-hidden="true"><span style="--bar-height:${height}%"></span></span><span aria-hidden="true">${entry.day}</span>
    </button>`;
  }).join('');
  return `<section id="shift-report" class="panel shift-report">${header}
    <div class="chart" role="group" aria-label="Выручка за смену по дням">${chart}</div>
    <div class="shift-detail" aria-live="polite" aria-atomic="true">${shiftDetail(selected)}</div>
  </section>`;
}

function progress() {
  const { next, ready, revenue } = expansion(state);
  return `<section class="panel progress">
    <div class="section-head"><div><h2>Развитие</h2><p>От первой точки до своей сети</p></div></div>
    <ol class="levels">${LEVELS.map((level, index) => `<li class="${index === state.level ? 'current' : index < state.level ? 'passed' : ''}"><span class="step">${index < state.level ? '✓' : ['▣','▦','▤'][index]}</span><div><strong>${level.title}</strong><small>${level.perk}</small></div>${index === state.level ? '<span class="here">Сейчас</span>' : ''}</li>`).join('')}</ol>
    ${next ? `<div class="unlock"><div><span>Выручка для перехода</span><strong>${rub(revenue)} / ${rub(next.revenue)}</strong></div><progress value="${Math.min(revenue, next.revenue)}" max="${next.revenue}"></progress><p>В кассе нужно ${rub(next.cost)}. Переход стоит столько же.</p>${button('Открыть: ' + next.title.toLowerCase(), 'expand', ready ? 'primary' : 'outline', ready ? '' : 'disabled')}</div>` : '<p class="success-note">Сеть открыта. Выберите точку в верхней панели.</p>'}
  </section>`;
}

function stockTable() {
  const store = activeStore();
  const goods = availableGoods(state).filter(good => good.name.toLowerCase().includes(filters.stock.toLowerCase()) &&
    (!filters.stockLevel || (filters.stockLevel === 'low' ? store.stock[good.id] <= store.rule.min : store.stock[good.id] > store.rule.min)));
  return `<div class="table-wrap"><table><thead><tr><th>Товар</th><th>Остаток</th><th>Цена закупки</th><th>Цена продажи</th></tr></thead><tbody>${goods.map(good => {
    const quantity = store.stock[good.id];
    return `<tr><th scope="row"><span class="product"><span class="product-icon ${good.color}" aria-hidden="true">${good.icon}</span>${good.name}</span></th><td><span class="quantity ${quantity <= store.rule.min ? 'low' : ''}">${quantity} ед.</span></td><td>${rub(good.cost)}</td><td>${rub(store.prices[good.id])}</td></tr>`;
  }).join('') || '<tr><td colspan="4" class="empty">Товары не найдены.</td></tr>'}</tbody></table></div>`;
}

function stockPanel(short = false) {
  const headerAction = short ? '<a href="#stock" class="btn outline">К складу</a>' :
    state.shift ? '<a href="#overview" class="btn outline">К открытой смене</a>' : button('Принять поставку', 'buy', 'primary');
  const saleAction = state.shift ? '' : button('Провести продажу', 'sale', 'outline');
  return `<section class="panel"><div class="section-head"><div><h2>${short ? 'Товары на полке' : 'Остатки и цены'}</h2><p>${activeStore().name} · ${fmt.format(Object.values(activeStore().stock).reduce((a,b) => a+b, 0))} ед. в наличии</p></div><div class="stock-actions">${headerAction}${saleAction}</div></div>
    ${short ? '' : `<div class="filters"><label>Поиск товара<input type="search" data-filter="stock" placeholder="Например, кофе"></label><label>Остаток<select data-filter="stockLevel"><option value="">Любой</option><option value="low">На пороге или ниже</option><option value="enough">Выше порога</option></select></label></div>`}
    <div id="stock-table">${stockTable()}</div></section>`;
}

function autoPanel() {
  const rule = activeStore().rule;
  return `<section class="panel"><div class="section-head"><div><h2>Автозаказ</h2><p>Срабатывает перед открытием смены.</p></div><span class="pill ${rule.enabled ? 'on' : ''}">${rule.enabled ? 'Включён' : 'Выключен'}</span></div>
    <div class="panel-text"><p>При остатке ≤ <strong>${rule.min} ед.</strong> заказ пополнит склад до большего из порога и прогноза, плюс запас <strong>${rule.buffer} ед.</strong></p><p>Если денег не хватит, заказ будет пропущен целиком. Причину можно увидеть в аналитике.</p></div>
    <div class="panel-actions">${button('Настроить правило', 'rule', 'outline')}</div></section>`;
}

function overview() {
  const store = activeStore();
  const batch = state.lastBatch;
  const report = batch ? `<section class="batch-summary" aria-label="Последняя симуляция">
    <div><h2>Последняя симуляция</h2><p>Дни ${batch.firstDay}–${batch.lastDay} · вся сеть</p></div>
    <dl><div><dt>Выручка</dt><dd>${rub(batch.revenue)}</dd></div><div><dt>Автопоставки</dt><dd>${batch.ordered}</dd></div>
    <div><dt>Отклонено</dt><dd>${batch.rejected}</dd></div><div><dt>Дефицит</dt><dd>${batch.missed} ед.</dd></div></dl>
    <a class="btn outline" href="#journal">К журналу</a></section>` : '';
  return `${world(store)}${checkoutPanel(store)}${stats()}${report}<div class="columns overview-columns"><div class="overview-stock">${stockPanel(true)}</div><div class="overview-shift">${shiftReport(store)}</div><div class="overview-progress">${progress()}</div></div>`;
}

function heading(kicker, title, copy, action = '') {
  return `<div class="page-heading"><div><p class="eyebrow">${kicker}</p><h1>${title}</h1><p>${copy}</p></div>${action}</div>`;
}

function journalRows() {
  const from = filters.period === 'all' ? 1 : Math.max(1, state.day - Number(filters.period) + 1);
  const scoped = state.ledger.filter(row => row.day >= from && (!filters.journalStore || row.storeId === filters.journalStore));
  const q = filters.journal.trim().toLowerCase();
  const rows = scoped.filter(row => (!filters.type || row.type === filters.type) && (!q ||
    [goodById(row.goodId)?.name, TYPES[row.type], row.source, '#' + row.id].some(value => value?.toLowerCase().includes(q))));
  const sums = totals(scoped);
  const ownTotals = totals(rows);
  const start = journalPage * 15;
  return `<div class="reconcile"><strong>Сверка за выбранный период и точки</strong>
    <span>${rub(sums.revenue)} выручки − ${rub(sums.spend)} расходов = <b>${rub(sums.result)}</b> результата</span>
    <span>${rub(sums.result)} результата − ${rub(sums.draw)} вывода = <b>${cashDelta(sums.delta)}</b> к кассе</span>
    <span>Касса сети за всё время: ${rub(INITIAL_CASH)} ${totals(state.ledger).delta < 0 ? '−' : '+'} ${rub(Math.abs(totals(state.ledger).delta))} = <b>${rub(state.cash)}</b></span></div>
    <p class="rows-note">${fmt.format(rows.length)} из ${fmt.format(scoped.length)} операций · изменение кассы по найденным записям: ${cashDelta(ownTotals.delta)}</p>
    <div class="table-wrap"><table class="journal-table"><thead><tr><th>День / №</th><th>Точка</th><th>Операция</th><th>Товар</th><th>Кол-во / за ед.</th><th>Δ остатка / после</th><th>Δ кассы / после</th></tr></thead><tbody>
      ${rows.slice().reverse().slice(start,start+15).map(row => `<tr><td>${row.day}<small>#${row.id}</small></td><td>${state.stores.find(store => store.id === row.storeId)?.name ?? '—'}</td><th scope="row">${TYPES[row.type]}<small>${row.source}</small></th><td>${goodById(row.goodId)?.name ?? '—'}</td><td>${row.goodId ? `${row.quantity} ед.<small>${rub(row.unit)}</small>` : '—'}</td><td>${row.goodId ? `${sign(row.stockDelta)}${row.stockDelta} ед.<small>${row.stockAfter} ед.</small>` : '—'}</td><td class="${row.cash > 0 ? 'positive' : ''}">${cashDelta(row.cash)}<small>${rub(row.balance)}</small></td></tr>`).join('') || '<tr><td colspan="7" class="empty">Операций по этим фильтрам нет.</td></tr>'}
    </tbody></table></div>
    <div class="pagination"><span>Страница ${journalPage+1} из ${Math.max(1,Math.ceil(rows.length/15))}</span><div>${button('Назад', 'prev', 'outline', journalPage ? '' : 'disabled')}${button('Далее', 'next', 'outline', start+15 < rows.length ? '' : 'disabled')}</div></div>`;
}

function journal() {
  return `${heading('Учёт', 'Журнал операций', 'Движение денег и запасов по каждой торговой точке.', button('Забрать из кассы', 'draw', 'outline'))}
  <section class="panel"><div class="section-head"><div><h2>Движение по кассе и складу</h2><p>Закупки учитываются в расходах в день оплаты.</p></div></div>
  <div class="filters">
  <label>Поиск<input type="search" data-filter="journal" placeholder="Товар, операция, №"></label>
  <label>Тип операции<select data-filter="type"><option value="">Все типы</option>${Object.entries(TYPES).map(([id,name]) => `<option value="${id}">${name}</option>`).join('')}</select></label>
  <label>Период<select data-filter="period"><option value="all">Всё время</option><option value="7">Последние 7 дней</option><option value="30">Последние 30 дней</option></select></label>
  <label>Точка<select data-filter="journalStore"><option value="">Вся сеть</option>${state.stores.map(store => `<option value="${store.id}">${store.name}</option>`).join('')}</select></label></div>
  <div id="journal-rows">${journalRows()}</div></section>`;
}

function analytics() {
  const store = activeStore();
  const shifts = state.shift ? [...state.activity, state.shift] : state.activity;
  const recentOrders = shifts.filter(row => row.storeId === store.id).flatMap(row => row.auto.map(auto => ({ day: row.day, ...auto }))).reverse().slice(0,8);
  return `${heading(store.name, 'Аналитика спроса', 'Прогноз обновляется после смены и задаёт объём будущих автозаказов.', button('Сбросить прогноз', 'reset', 'outline'))}
  <section class="panel forecast"><div class="section-head"><div><h2>Сколько товара спросят за день</h2><p>Факт спроса = продажи посетителям + запросы, которые склад не покрыл.</p></div><span class="pill on">Вес нового дня ${Math.round(ALPHA*100)}%</span></div>
    <div class="forecast-grid">${availableGoods(state).map(good => {
      const { count } = store.model[good.id];
      return `<article><span class="product-icon ${good.color}" aria-hidden="true">${good.icon}</span><h3>${good.name}</h3><strong>${forecast(store,good)} <small>ед.</small></strong><span>Старт ${good.demand} · наблюдений ${count}</span></article>`;
    }).join('')}</div>
  </section>
  <div class="columns analytics-columns"><section class="panel"><div class="section-head"><div><h2>Что изменило прогноз</h2><p>Последние наблюдения по товарам этой точки</p></div></div><div class="table-wrap"><table><thead><tr><th>День / товар</th><th>Продано</th><th>Не хватило</th><th>Было → стало</th></tr></thead><tbody>${store.signals.slice(-10).reverse().map(signal => `<tr><th scope="row">${goodById(signal.goodId).name}<small>День ${signal.day}</small></th><td>${signal.quantity}</td><td>${signal.missed}</td><td>${decimal.format(signal.before)} → ${decimal.format(signal.after)}</td></tr>`).join('') || '<tr><td colspan="4" class="empty">Откройте смену, чтобы собрать первые данные.</td></tr>'}</tbody></table></div></section>
  <section class="panel"><div class="section-head"><div><h2>Срабатывания автозаказа</h2><p>Последние попытки в этой точке</p></div></div>${recentOrders.length ? `<ul class="auto-list">${recentOrders.map(row => `<li><div><strong>${goodById(row.goodId).name} · ${row.quantity} ед.</strong><small>День ${row.day} · прогноз ${row.estimate} ед. · ${rub(row.cost)}</small></div><span class="pill ${row.accepted ? 'on' : 'off'}">${row.accepted ? 'Принят' : 'Не хватило денег'}</span></li>`).join('')}</ul>` : '<p class="empty">Настройте правило на складе и откройте смену с низкими остатками.</p>'}<div class="panel-actions"><a class="btn outline" href="#stock">К настройкам склада</a></div></section></div>`;
}

function render() {
  const view = currentView();
  document.querySelector('#nav').innerHTML = Object.entries(tabs).map(([id,title]) =>
    `<a href="#${id}" ${id === view ? 'aria-current="page"' : ''}>${title}</a>`).join('');
  document.querySelector('#top-end').innerHTML = `<span class="day">День ${state.day}</span>${state.stores.length > 1 ?
    `<select id="store-select" aria-label="Торговая точка" ${state.shift ? 'disabled title="Закройте смену, чтобы сменить точку"' : ''}>${state.stores.map(store => `<option value="${store.id}" ${store.id === storeId ? 'selected' : ''}>${store.name}</option>`).join('')}</select>` : ''}`;
  if (view === 'overview') app.innerHTML = overview();
  if (view === 'stock') app.innerHTML = `${heading(activeStore().name, 'Склад', 'Управляйте поставками, продажами и пополнением товаров.')}${stats()}<div class="columns">${stockPanel()}${autoPanel()}</div>`;
  if (view === 'journal') app.innerHTML = journal();
  if (view === 'analytics') app.innerHTML = analytics();
  for (const field of app.querySelectorAll('[data-filter]')) field.value = filters[field.dataset.filter];
}

const modalField = (label, name, value, max, min = 1) =>
  `<label>${label}<input type="number" name="${name}" value="${value}" min="${min}" max="${max}" step="1" required></label>`;

function deliveryQuantities(form) {
  return Object.fromEntries([...new FormData(form)].map(([id, value]) => [id, Number(value)]));
}

function updateDelivery(form) {
  const quote = quoteDelivery(state, deliveryQuantities(form));
  const invalid = typeof quote === 'string';
  const total = invalid ? 0 : quote.total;
  const remaining = state.cash - total;
  form.querySelector('#delivery-total').textContent = invalid ? '—' : rub(total);
  form.querySelector('#delivery-balance').textContent = invalid ? '—' : rub(remaining);
  form.querySelector('#modal-error').textContent = invalid ? quote :
    remaining < 0 ? `Не хватает ${rub(-remaining)}. Уменьшите количество товаров.` : '';
  form.querySelector('button[type="submit"]').disabled = invalid || remaining < 0 || total === 0;
}

function openDelivery() {
  const store = activeStore();
  dialog.className = 'delivery-dialog';
  dialog.innerHTML = `<form data-modal="delivery">
    <div><h2 id="modal-title">Принять поставку</h2><p>${store.name} · в кассе ${rub(state.cash)}</p></div>
    <div class="delivery-catalog">${availableGoods(state).map((good, index) =>
      `<div class="delivery-row">
        <div class="delivery-product"><span class="product-icon ${good.color}" aria-hidden="true">${good.icon}</span>
          <div><strong>${good.name}</strong><small>${rub(good.cost)} за ед. · остаток ${store.stock[good.id]}</small></div></div>
        <div class="delivery-stepper" role="group" aria-label="Количество: ${good.name}">
          ${button('−', 'delivery-step', 'outline', `data-good="${good.id}" data-add="-1" aria-label="Уменьшить количество: ${good.name}"`)}
          <input type="number" inputmode="numeric" name="${good.id}" value="0" min="0" max="9999" step="1" aria-label="${good.name}, количество" ${index === 0 ? 'autofocus' : ''}>
          ${button('+', 'delivery-step', 'outline', `data-good="${good.id}" data-add="1" aria-label="Увеличить количество: ${good.name}"`)}
        </div>
      </div>`).join('')}</div>
    <div class="delivery-summary" aria-live="polite">
      <div><span>К оплате</span><strong id="delivery-total">0 ₽</strong></div><div><span>Останется в кассе</span><strong id="delivery-balance">${rub(state.cash)}</strong></div>
      <p id="modal-error" class="error"></p>
    </div>
    <div class="modal-actions">${button('Отмена', 'close', 'outline')}<button class="btn primary" type="submit" disabled>Принять поставку</button></div>
  </form>`;
  dialog.showModal();
}

function openCounter() {
  counterCart = {};
  const store = activeStore();
  dialog.className = 'sale-dialog';
  dialog.innerHTML = `<div class="counter-dialog-head"><p>${store.name} · продажа вне смены</p><h2 id="modal-title">Провести продажу</h2></div>
    ${retail(store)}<p id="modal-error" class="error" role="alert"></p>`;
  dialog.showModal();
}

function changeCart(control) {
  const panel = control.closest('.retail');
  const { action, good } = control.dataset;
  const store = activeStore();
  const index = Number(panel.dataset.index);
  const buyer = state.shift?.buyers[index];
  if (panel.dataset.index !== undefined && buyer?.status !== 'waiting') return;
  const cart = buyer ? buyerCart(store, buyer) : counterCart;
  const entries = saleItems(store, buyer);
  if (action === 'cart-fill') {
    for (const { good: entry, max } of entries) if (max) cart[entry.id] = max;
  } else {
    const entry = entries.find(item => item.good.id === good);
    if (!entry) return;
    const delta = action === 'cart-add' ? 1 : -1;
    const next = Math.min(entry.max, (cart[good] ?? 0) + delta);
    if (next > 0) cart[good] = next;
    else delete cart[good];
  }
  if (buyer) {
    buyer.cart = cart;
    if (!persist()) notify('Чек можно пробить, но черновик не сохранится после перезагрузки.');
  }
  const parent = panel.parentElement;
  panel.outerHTML = retail(store, buyer, index);
  const target = good && parent.querySelector(`[data-action="${action}"][data-good="${good}"]:not(:disabled)`);
  (target || parent.querySelector('.register-actions .btn:not(:disabled)') ||
    parent.querySelector('.shelf-product:not(:disabled)'))?.focus({ preventScroll: true });
}

function openModal(action) {
  const store = activeStore();
  const rule = store.rule;
  dialog.className = '';
  let title, copy, fields, submit;
  if (action === 'draw') {
    title = 'Забрать из кассы'; copy = `Сейчас в кассе ${rub(state.cash)}. Вывод отобразится отдельной операцией.`;
    fields = modalField('Сумма, ₽','amount','',state.cash); submit = 'Забрать';
  } else if (action === 'rule') {
    title = 'Правило автозаказа'; copy = `Правило применяется к товарам точки «${store.name}» перед каждой сменой.`;
    fields = `<label class="checkbox"><input type="checkbox" name="enabled" ${rule.enabled ? 'checked' : ''}> Включить автозаказ</label>${modalField('Порог остатка, ед.','min',rule.min,100,0)}${modalField('Запас сверх цели, ед.','buffer',rule.buffer,100,0)}`; submit = 'Сохранить';
  } else if (action === 'batch') {
    title = 'Симуляция дней'; copy = 'Все открытые точки обслуживают очередь автоматически.';
    fields = `<label>Период<select name="days"><option value="7">7 смен</option><option value="30">30 смен</option></select></label>
      <label class="checkbox"><input type="checkbox" name="restock" checked> Пополнять товары перед каждой сменой</label>
      <p class="simulation-note">Закупки списываются по обычным ценам. Если снять галочку, сработают только правила, уже включённые на складе.</p>`; submit = 'Запустить';
  } else if (action === 'reset') {
    title = 'Сбросить прогноз'; copy = `Прогнозы точки «${store.name}» вернутся к начальным значениям, а история наблюдений будет очищена.`; fields = ''; submit = 'Сбросить';
  }
  dialog.innerHTML = `<form data-modal="${action}"><h2 id="modal-title">${title}</h2><p>${copy}</p>${fields}<p id="modal-error" class="error" role="alert"></p>
    <div class="modal-actions">${button('Отмена', 'close', 'outline')}<button class="btn primary" type="submit">${submit}</button></div></form>`;
  dialog.showModal();
}

function run(days, restock) {
  const result = simulate(state, days, { restock });
  if (typeof result === 'string') { notify(result); return; }
  const { ordered, rejected, revenue, missed } = result;
  shiftDay = undefined;
  playScene = true;
  commit(`Смены: ${days}. Выручка ${rub(revenue)}. Автопоставок: ${ordered}${rejected ? `, отклонено: ${rejected}` : ''}. Дефицит: ${missed} ед.`);
  playScene = false;
}

function focusCheckout() {
  const title = document.querySelector('#checkout-title');
  title?.focus({ preventScroll: true });
  document.querySelector('#checkout')?.scrollIntoView({ block: 'start' });
}

document.addEventListener('click', event => {
  const actionButton = event.target.closest('[data-action]');
  if (!actionButton) return;
  const { action, day, index, good } = actionButton.dataset;
  if (action === 'close') dialog.close();
  else if (action === 'buy') openDelivery();
  else if (action === 'sale') openCounter();
  else if (action === 'cart-add' || action === 'cart-remove' || action === 'cart-fill') changeCart(actionButton);
  else if (action === 'ring-counter') {
    const result = sellCart(state, activeStore(), counterCart);
    if (typeof result === 'string') { dialog.querySelector('#modal-error').textContent = result; return; }
    const quantity = result.reduce((sum, row) => sum + row.quantity, 0);
    const cash = result.reduce((sum, row) => sum + row.cash, 0);
    dialog.close();
    commit(`Чек пробит: ${quantity} ед. · ${cashDelta(cash)} к кассе.`);
    app.querySelector('[data-action="sale"]')?.focus({ preventScroll: true });
  }
  else if (action === 'delivery-step') {
    const form = actionButton.form;
    const field = form.elements.namedItem(good);
    field.value = Math.max(0, Math.min(9999, Number(field.value) + Number(actionButton.dataset.add)));
    updateDelivery(form);
  }
  else if (action === 'shift-focus') focusCheckout();
  else if (action === 'shift-start') {
    const result = startShift(state, activeStore());
    if (typeof result === 'string') { notify(result); return; }
    buyerIndex = undefined;
    playScene = true;
    commit('Смена открыта. Выберите первый заказ.');
    playScene = false;
    focusCheckout();
  } else if (action === 'buyer') {
    buyerIndex = Number(index);
    document.querySelector('#checkout').outerHTML = checkoutPanel(activeStore());
    document.querySelector(`.buyer-card[data-index="${buyerIndex}"]`)?.focus({ preventScroll: true });
  } else if (action === 'ring-buyer' || action === 'skip') {
    const receipt = action === 'skip' ? serveBuyer(state, Number(index), true) : ringBuyer(state, Number(index));
    if (typeof receipt === 'string') { notify(receipt); return; }
    commit(receipt.skipped ? 'Заказ пропущен.' : `Продано ${receipt.sold} ед. · ${rub(receipt.revenue)}.`);
    document.querySelector('.buyer-card[aria-pressed="true"], [data-action="shift-close"]')?.focus({ preventScroll: true });
  } else if (action === 'express') {
    const result = orderExpress(state, Number(index), goodById(good));
    if (typeof result === 'string') { notify(result); return; }
    commit(`Срочная поставка: +${result.quantity} ед. · ${cashDelta(result.cash)}.`);
    document.querySelector(`.shelf-product[data-good="${good}"]`)?.focus({ preventScroll: true });
  } else if (action === 'shift-close') {
    const result = closeShift(state);
    if (typeof result === 'string') { notify(result); return; }
    shiftDay = undefined;
    commit(`Смена закрыта. Выручка ${rub(result.revenue)}. Прогноз обновлён.`);
    document.querySelector('#shift-report')?.scrollIntoView({ block: 'center' });
  }
  else if (action === 'shift-day') {
    shiftDay = Number(day);
    const store = activeStore();
    const entry = state.activity.findLast(row => row.storeId === store.id && row.day === shiftDay);
    for (const control of app.querySelectorAll('.chart-day')) {
      control.setAttribute('aria-pressed', String(control === actionButton));
    }
    app.querySelector('.shift-detail').innerHTML = shiftDetail(entry);
  }
  else if (action === 'expand') {
    const title = expand(state);
    commit(`Этап развития: ${title}.`);
  } else if (action === 'prev' || action === 'next') {
    journalPage += action === 'prev' ? -1 : 1;
    document.querySelector('#journal-rows').innerHTML = journalRows();
    document.querySelector(`.pagination [data-action="${action}"]:not(:disabled)`)?.focus();
  } else openModal(action);
});

dialog.addEventListener('submit', event => {
  event.preventDefault();
  const data = new FormData(event.target);
  const action = event.target.dataset.modal;
  const store = activeStore();
  if (action === 'delivery') {
    const result = acceptDelivery(state, store, deliveryQuantities(event.target));
    if (typeof result === 'string') {
      dialog.querySelector('#modal-error').textContent = result;
      return;
    }
    const units = result.reduce((sum, row) => sum + row.quantity, 0);
    const cost = -result.reduce((sum, row) => sum + row.cash, 0);
    dialog.close();
    commit(`Поставка принята: ${units} ед. · списано ${rub(cost)}.`);
    app.querySelector('[data-action="buy"]')?.focus({ preventScroll: true });
    return;
  }
  if (action === 'batch') {
    dialog.close();
    run(Number(data.get('days')), data.has('restock'));
    return;
  }
  if (action === 'reset') {
    resetModel(store);
    dialog.close();
    commit('Начальные значения прогноза восстановлены.');
    return;
  }
  if (action === 'rule') {
    store.rule = { enabled: data.has('enabled'), min: Number(data.get('min')), buffer: Number(data.get('buffer')) };
    dialog.close();
    commit('Правило автозаказа сохранено.');
    return;
  }
  const result = withdraw(state, store, Number(data.get('amount')));
  if (typeof result === 'string') {
    dialog.querySelector('#modal-error').textContent = result;
    return;
  }
  dialog.close();
  commit(`${TYPES[result.type]}. Касса ${cashDelta(result.cash)}.`);
});

dialog.addEventListener('input', event => {
  if (event.target.form?.dataset.modal === 'delivery') updateDelivery(event.target.form);
});

function applyFilters(event) {
  const key = event.target.dataset.filter;
  if (!key) return;
  filters[key] = event.target.value;
  if (key.startsWith('stock')) document.querySelector('#stock-table').innerHTML = stockTable();
  else {
    journalPage = 0;
    document.querySelector('#journal-rows').innerHTML = journalRows();
  }
}

app.addEventListener('input', event => { if (event.target.type === 'search') applyFilters(event); });
app.addEventListener('change', event => { if (event.target.tagName === 'SELECT') applyFilters(event); });
document.querySelector('#top-end').addEventListener('change', event => {
  if (event.target.id !== 'store-select') return;
  storeId = event.target.value;
  shiftDay = undefined;
  filters.stock = '';
  filters.stockLevel = '';
  render();
  document.querySelector('#store-select')?.focus();
});
window.addEventListener('hashchange', () => {
  render();
  window.scrollTo(0,0);
});
window.addEventListener('storage', event => {
  if (event.key !== KEY && event.key !== null) return;
  state = loadGame(storage);
  if (state.shift) storeId = state.shift.storeId;
  journalPage = 0;
  render();
});
render();
