import { request as inject } from '../test-support.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openStore, createProduct, moveStock, createSale, cancelSale } from '../store.mjs';
import { transaction } from '../http.mjs';
import { createInventory } from '../server.mjs';
const product = (db, sku = 'SKU-1') => createProduct(db, { sku, name: 'Produto teste', category: 'Teste', cost: 1000, price: 1990, minimum: 2 });
test('não aceita estoque negativo e preserva razão e saldo', () => { const db = openStore(':memory:'); const id = product(db); transaction(db, () => moveStock(db, id, 5, 'Compra')); assert.throws(() => transaction(db, () => moveStock(db, id, -6, 'Perda')), /insuficiente/); assert.equal(db.prepare('SELECT quantity FROM products').get().quantity, 5); assert.equal(db.prepare('SELECT count(*) n FROM movements').get().n, 1); db.close(); });
test('venda multi-item é atômica quando um item não tem saldo', () => { const db = openStore(':memory:'); const a = product(db), b = product(db, 'SKU-2'); transaction(db, () => moveStock(db, a, 10, 'Compra')); assert.throws(() => createSale(db, { request_id: 'teste', items: [{ product_id: a, quantity: 1 }, { product_id: b, quantity: 1 }] }), /insuficiente/); assert.equal(db.prepare('SELECT quantity FROM products WHERE id=?').get(a).quantity, 10); assert.equal(db.prepare('SELECT count(*) n FROM sales').get().n, 0); db.close(); });
test('repetição da requisição não duplica a venda; cancelamento estorna uma vez', () => { const db = openStore(':memory:'); const id = product(db); transaction(db, () => moveStock(db, id, 5, 'Compra')); const payload = { request_id: 'request-123', items: [{ product_id: id, quantity: 2 }] }; const sale = createSale(db, payload); assert.equal(createSale(db, payload).repeated, true); assert.equal(db.prepare('SELECT quantity FROM products').get().quantity, 3); assert.equal(db.prepare('SELECT total FROM sales').get().total, 3980); cancelSale(db, sale.id); cancelSale(db, sale.id); assert.equal(db.prepare('SELECT quantity FROM products').get().quantity, 5); assert.equal(db.prepare("SELECT count(*) n FROM movements WHERE delta>0").get().n, 2); db.close(); });
test('valores em centavos e dados persistem ao reabrir o SQLite', () => { const dir = mkdtempSync(join(tmpdir(), 'estoque-test-')); try {
    const file = join(dir, 'test.sqlite');
    let db = openStore(file);
    product(db);
    db.close();
    db = openStore(file);
    assert.equal(db.prepare('SELECT price FROM products').get().price, 1990);
    assert.throws(() => createProduct(db, { sku: 'bad', name: 'Teste', category: 'Teste', cost: 1.5, price: 2, minimum: 0 }), /inteiro/);
    db.close();
}
finally {
    rmSync(dir, { recursive: true, force: true });
} });
test('API registra saldo inicial, venda, CSV e estorno', async () => { const { server } = createInventory({ database: ':memory:' }); await new Promise(r => server.listen(0, '127.0.0.1', r)); const base = 'http://127.0.0.1:' + server.address().port; const fetch = (url, options) => inject(server, url, options); const post = (path, b) => fetch(base + '/api/' + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }); try {
    const p = await post('products', { sku: 'API-1', name: 'Teste API', category: 'Teste', cost: 500, price: 1000, minimum: 1, quantity: 3 });
    assert.equal(p.status, 201);
    const id = (await p.json()).id;
    const r = await post('sales', { request_id: 'api-sale', items: [{ product_id: id, quantity: 2 }] });
    assert.equal(r.status, 201);
    const sale = await r.json();
    let state = await (await fetch(base + '/api/state')).json();
    assert.equal(state.products[0].quantity, 1);
    assert.equal(state.totals.revenue, 2000);
    assert.equal((await post(`sales/${sale.id}/cancel`, {})).status, 200);
    state = await (await fetch(base + '/api/state')).json();
    assert.equal(state.products[0].quantity, 3);
    assert.equal(state.totals.revenue, 0);
    const csv = await fetch(base + '/api/export');
    assert.match(csv.headers.get('content-type'), /text\/csv/);
    assert.match(await csv.text(), /Teste API/);
}
finally {
    await new Promise(r => server.close(r));
} });
