import { DatabaseSync } from 'node:sqlite';
import { text, integer, fail, transaction } from './http.mjs';
export function openStore(path) {
    const db = new DatabaseSync(path);
    db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS suppliers(id INTEGER PRIMARY KEY,name TEXT NOT NULL,contact TEXT NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS products(id INTEGER PRIMARY KEY,sku TEXT NOT NULL UNIQUE COLLATE NOCASE,name TEXT NOT NULL,category TEXT NOT NULL,cost INTEGER NOT NULL CHECK(cost>=0),price INTEGER NOT NULL CHECK(price>=0),quantity INTEGER NOT NULL DEFAULT 0 CHECK(quantity>=0),minimum INTEGER NOT NULL,supplier_id INTEGER REFERENCES suppliers(id),active INTEGER NOT NULL DEFAULT 1,created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS sales(id INTEGER PRIMARY KEY,request_id TEXT NOT NULL UNIQUE,customer TEXT NOT NULL,total INTEGER NOT NULL,cost_total INTEGER NOT NULL,status TEXT NOT NULL DEFAULT 'completed',created_at INTEGER NOT NULL,cancelled_at INTEGER);
CREATE TABLE IF NOT EXISTS sale_items(id INTEGER PRIMARY KEY,sale_id INTEGER NOT NULL REFERENCES sales(id),product_id INTEGER NOT NULL REFERENCES products(id),name TEXT NOT NULL,quantity INTEGER NOT NULL,unit_price INTEGER NOT NULL,unit_cost INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS movements(id INTEGER PRIMARY KEY,product_id INTEGER NOT NULL REFERENCES products(id),delta INTEGER NOT NULL,balance INTEGER NOT NULL,reason TEXT NOT NULL,sale_id INTEGER REFERENCES sales(id),created_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS movement_product ON movements(product_id,created_at);`);
    return db;
}
export function productData(db, b) { const sku = text(b.sku, 40).toUpperCase(), name = text(b.name, 100), category = text(b.category, 50), cost = integer(b.cost, 0, 10000000), price = integer(b.price, 0, 10000000), minimum = integer(b.minimum, 0, 1000000); const supplier = b.supplier_id ? integer(b.supplier_id, 1) : null; if (supplier && !db.prepare('SELECT id FROM suppliers WHERE id=?').get(supplier))
    fail('Fornecedor não encontrado.'); return { sku, name, category, cost, price, minimum, supplier }; }
export function createProduct(db, b, at = Date.now()) { const p = productData(db, b); if (db.prepare('SELECT id FROM products WHERE sku=?').get(p.sku))
    fail('Este SKU já está cadastrado.', 409); const id = Number(db.prepare('INSERT INTO products(sku,name,category,cost,price,minimum,supplier_id,created_at) VALUES (?,?,?,?,?,?,?,?)').run(p.sku, p.name, p.category, p.cost, p.price, p.minimum, p.supplier, at).lastInsertRowid); return id; }
export function moveStock(db, id, delta, reason, { saleId = null, at = Date.now() } = {}) { reason = text(reason, 200); const p = db.prepare('SELECT * FROM products WHERE id=? AND active=1').get(id); if (!p)
    fail('Produto não encontrado ou arquivado.', 404); if (!Number.isSafeInteger(delta) || delta === 0 || Math.abs(delta) > 1000000)
    fail('Quantidade inválida.'); if (p.quantity + delta < 0)
    fail(`Estoque insuficiente para ${p.name}.`, 409); if (p.quantity + delta > 1000000)
    fail('Limite de quantidade excedido.'); db.prepare('UPDATE products SET quantity=quantity+? WHERE id=?').run(delta, id); db.prepare('INSERT INTO movements(product_id,delta,balance,reason,sale_id,created_at) VALUES (?,?,?,?,?,?)').run(id, delta, p.quantity + delta, text(reason, 200), saleId, at); }
export function createSale(db, b, at = Date.now()) { const requestId = text(b.request_id, 80); const existing = db.prepare('SELECT id FROM sales WHERE request_id=?').get(requestId); if (existing)
    return { id: existing.id, repeated: true }; if (!Array.isArray(b.items) || !b.items.length || b.items.length > 50)
    fail('Adicione de 1 a 50 produtos à venda.'); const customer = text(b.customer || 'Consumidor final', 100); return transaction(db, () => { const ids = new Set(); const items = b.items.map(i => { const id = integer(i.product_id, 1), quantity = integer(i.quantity, 1, 1000000); if (ids.has(id))
    fail('Agrupe produtos repetidos na mesma linha.'); ids.add(id); const p = db.prepare('SELECT * FROM products WHERE id=? AND active=1').get(id); if (!p)
    fail('Produto não encontrado.', 404); if (p.quantity < quantity)
    fail(`Estoque insuficiente para ${p.name}.`, 409); return { ...p, quantity }; }); const total = items.reduce((sum, p) => sum + p.price * p.quantity, 0), cost = items.reduce((sum, p) => sum + p.cost * p.quantity, 0); if (!Number.isSafeInteger(total) || !Number.isSafeInteger(cost))
    fail('Valor da venda excede o limite.'); const id = Number(db.prepare('INSERT INTO sales(request_id,customer,total,cost_total,created_at) VALUES (?,?,?,?,?)').run(requestId, customer, total, cost, at).lastInsertRowid); for (const p of items) {
    db.prepare('INSERT INTO sale_items(sale_id,product_id,name,quantity,unit_price,unit_cost) VALUES (?,?,?,?,?,?)').run(id, p.id, p.name, p.quantity, p.price, p.cost);
    moveStock(db, p.id, -p.quantity, `Venda #${id}`, { saleId: id, at });
} return { id, repeated: false }; }); }
export function cancelSale(db, id, at = Date.now()) { return transaction(db, () => { const sale = db.prepare('SELECT * FROM sales WHERE id=?').get(id); if (!sale)
    fail('Venda não encontrada.', 404); if (sale.status === 'cancelled')
    return { repeated: true }; const items = db.prepare('SELECT * FROM sale_items WHERE sale_id=?').all(id); for (const item of items)
    moveStock(db, item.product_id, item.quantity, `Estorno da venda #${id}`, { saleId: id, at }); db.prepare("UPDATE sales SET status='cancelled',cancelled_at=? WHERE id=?").run(at, id); return { repeated: false }; }); }
export function snapshot(db) { const products = db.prepare('SELECT p.*,s.name supplier FROM products p LEFT JOIN suppliers s ON s.id=p.supplier_id WHERE active=1 ORDER BY p.name').all(); const sales = db.prepare('SELECT * FROM sales ORDER BY id DESC LIMIT 200').all().map(s => ({ ...s, items: db.prepare('SELECT * FROM sale_items WHERE sale_id=?').all(s.id) })); const movements = db.prepare('SELECT m.*,p.name,p.sku FROM movements m JOIN products p ON p.id=m.product_id ORDER BY m.id DESC LIMIT 200').all(); const totals = db.prepare("SELECT coalesce(sum(total),0) revenue,coalesce(sum(total-cost_total),0) profit,count(*) sales FROM sales WHERE status='completed'").get(); const daily = db.prepare("SELECT date(created_at/1000,'unixepoch','localtime') day,sum(total) total FROM sales WHERE status='completed' AND created_at>=? GROUP BY day ORDER BY day").all(Date.now() - 7 * 86400000); return { products, sales, movements, totals, daily, suppliers: db.prepare('SELECT * FROM suppliers ORDER BY name').all() }; }
