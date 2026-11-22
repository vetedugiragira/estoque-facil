import { mkdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { randomUUID } from 'node:crypto';
import { createApp, listen, body, json, text, integer, fail, transaction, csv } from './http.mjs';
import { openStore, createProduct, productData, moveStock, createSale, cancelSale, snapshot } from './store.mjs';
const here = dirname(fileURLToPath(import.meta.url));
export function createInventory({ database } = {}) {
    const dir = resolve(process.env.DATA_DIR || resolve(here, 'data'));
    if (!database)
        mkdirSync(dir, { recursive: true });
    const db = openStore(database || resolve(dir, 'estoque.sqlite'));
    const server = createApp({ publicDir: resolve(here, 'public'), name: 'Estoque Fácil', route: async (req, res, url) => {
            if (req.method === 'GET' && url.pathname === '/api/state')
                return json(res, 200, snapshot(db));
            if (req.method === 'POST' && url.pathname === '/api/suppliers') {
                const b = await body(req);
                const id = Number(db.prepare('INSERT INTO suppliers(name,contact) VALUES (?,?)').run(text(b.name, 100), b.contact ? text(b.contact, 160) : '').lastInsertRowid);
                return json(res, 201, { id });
            }
            if (req.method === 'POST' && url.pathname === '/api/products') {
                const b = await body(req);
                const id = transaction(db, () => { const id = createProduct(db, b); const qty = integer(b.quantity || 0, 0, 1000000); if (qty)
                    moveStock(db, id, qty, 'Saldo inicial'); return id; });
                return json(res, 201, { id });
            }
            const product = url.pathname.match(/^\/api\/products\/(\d+)$/);
            if (product && req.method === 'PUT') {
                const b = await body(req), id = Number(product[1]), p = productData(db, b);
                if (!db.prepare('SELECT id FROM products WHERE id=? AND active=1').get(id))
                    fail('Produto não encontrado.', 404);
                if (db.prepare('SELECT id FROM products WHERE sku=? AND id<>?').get(p.sku, id))
                    fail('Este SKU já está cadastrado.', 409);
                db.prepare('UPDATE products SET sku=?,name=?,category=?,cost=?,price=?,minimum=?,supplier_id=? WHERE id=?').run(p.sku, p.name, p.category, p.cost, p.price, p.minimum, p.supplier, id);
                return json(res, 200, { ok: true });
            }
            const move = url.pathname.match(/^\/api\/products\/(\d+)\/movements$/);
            if (move && req.method === 'POST') {
                const b = await body(req);
                if (!['in', 'out'].includes(b.type))
                    fail('Tipo de movimentação inválido.');
                const quantity = integer(b.quantity, 1, 1000000), reason = text(b.reason, 200);
                transaction(db, () => moveStock(db, Number(move[1]), quantity * (b.type === 'out' ? -1 : 1), reason));
                return json(res, 201, { ok: true });
            }
            if (req.method === 'POST' && url.pathname === '/api/sales')
                return json(res, 201, createSale(db, await body(req)));
            const cancel = url.pathname.match(/^\/api\/sales\/(\d+)\/cancel$/);
            if (cancel && req.method === 'POST')
                return json(res, 200, cancelSale(db, Number(cancel[1])));
            if (req.method === 'GET' && url.pathname === '/api/export') {
                const kind = url.searchParams.get('type') || 'products';
                if (kind === 'products') {
                    const rows = db.prepare('SELECT * FROM products ORDER BY name').all();
                    return csv(res, 'estoque-produtos.csv', [['SKU', 'Produto', 'Categoria', 'Custo (R$)', 'Preço (R$)', 'Saldo', 'Mínimo'], ...rows.map(p => [p.sku, p.name, p.category, (p.cost / 100).toFixed(2), (p.price / 100).toFixed(2), p.quantity, p.minimum])]);
                }
                if (kind === 'movements') {
                    const rows = db.prepare('SELECT m.*,p.sku FROM movements m JOIN products p ON p.id=m.product_id ORDER BY m.id DESC').all();
                    return csv(res, 'estoque-movimentacoes.csv', [['SKU', 'Quantidade', 'Saldo após', 'Motivo', 'Venda', 'Data UTC'], ...rows.map(m => [m.sku, m.delta, m.balance, m.reason, m.sale_id, new Date(m.created_at).toISOString()])]);
                }
                fail('Tipo de exportação inválido.');
            }
            if (req.method === 'POST' && url.pathname === '/api/demo') {
                if (db.prepare('SELECT count(*) n FROM products').get().n)
                    fail('A demonstração só pode ser carregada em uma instalação vazia.', 409);
                transaction(db, () => { const supplier = Number(db.prepare('INSERT INTO suppliers(name,contact) VALUES (?,?)').run('Distribuidora Exemplo', 'Dados fictícios para demonstração').lastInsertRowid); const samples = [['TEC-001', 'Teclado mecânico', 'Periféricos', 13900, 22990, 18, 5], ['TEC-002', 'Mouse sem fio', 'Periféricos', 4500, 8990, 24, 8], ['AUD-001', 'Fone Bluetooth', 'Áudio', 7900, 14990, 6, 8], ['CAB-001', 'Cabo USB-C', 'Acessórios', 1200, 2990, 40, 10], ['VID-001', 'Webcam Full HD', 'Vídeo', 8900, 16990, 3, 4], ['ARM-001', 'SSD 480 GB', 'Armazenamento', 15900, 24990, 12, 4]]; const ids = []; for (const [sku, name, category, cost, price, quantity, minimum] of samples) {
                    const id = createProduct(db, { sku, name, category, cost, price, minimum, supplier_id: supplier });
                    moveStock(db, id, quantity, 'Carga de demonstração');
                    ids.push(id);
                } for (let day = 6; day >= 0; day--) {
                    const at = Date.now() - day * 86400000;
                    const id = ids[day % ids.length];
                    const p = db.prepare('SELECT * FROM products WHERE id=?').get(id);
                    if (p.quantity > 0) {
                        const sid = Number(db.prepare('INSERT INTO sales(request_id,customer,total,cost_total,created_at) VALUES (?,?,?,?,?)').run(randomUUID(), 'Cliente demonstração', p.price, p.cost, at).lastInsertRowid);
                        db.prepare('INSERT INTO sale_items(sale_id,product_id,name,quantity,unit_price,unit_cost) VALUES (?,?,?,1,?,?)').run(sid, id, p.name, p.price, p.cost);
                        moveStock(db, id, -1, `Venda #${sid} · demonstração`, { saleId: sid, at });
                    }
                } });
                return json(res, 201, { ok: true });
            }
        } });
    server.on('close', () => db.close());
    return { server, db };
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
    const { server } = createInventory();
    listen(server, 3200);
    for (const signal of ['SIGINT', 'SIGTERM'])
        process.on(signal, () => server.close(() => process.exit(0)));
}
