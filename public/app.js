import { $, escape as e, money, date, api, toast, session, download, bindErrors } from './ui.js';
let data = { products: [], sales: [], movements: [], suppliers: [], totals: {} }, cart = [], requestId = '', cancelId = null;
function tab(name) { for (const n of ['overview', 'products', 'sales', 'movements', 'suppliers'])
    $('#' + n).hidden = n !== name; document.querySelectorAll('[data-tab]').forEach(b => b.classList.toggle('active', b.dataset.tab === name)); }
const saleBadge = s => `<span class="badge ${s.status === 'completed' ? 'good' : 'bad'}">${s.status === 'completed' ? 'Concluída' : 'Cancelada'}</span>`;
function renderProducts() { const term = $('#search').value.toLowerCase(), cat = $('#category').value, filter = $('#stock-filter').value; const rows = data.products.filter(p => (p.name + ' ' + p.sku).toLowerCase().includes(term) && (!cat || p.category === cat) && (filter === 'all' || (filter === 'low' ? p.quantity <= p.minimum : p.quantity === 0))); $('#product-rows').innerHTML = rows.map(p => `<tr><td><strong>${e(p.name)}</strong><small>${e(p.sku)}${p.supplier ? ' · ' + e(p.supplier) : ''}</small></td><td>${e(p.category)}</td><td>${money(p.cost)}</td><td>${money(p.price)}</td><td><span class="badge ${p.quantity === 0 ? 'bad' : p.quantity <= p.minimum ? 'warn' : 'good'}">${p.quantity} un</span><small>Mínimo ${p.minimum}</small></td><td><div class="row-actions"><button data-edit="${p.id}">Editar</button><button data-move="${p.id}">Movimentar</button></div></td></tr>`).join('') || '<tr><td colspan="6" class="empty">Nenhum produto encontrado.</td></tr>'; }
function render() {
    const ps = data.products, low = ps.filter(p => p.quantity <= p.minimum);
    $('#metrics').innerHTML = [['Produtos cadastrados', ps.length, `${ps.reduce((s, p) => s + p.quantity, 0)} unidades em estoque`], ['Valor em estoque', money(ps.reduce((s, p) => s + p.cost * p.quantity, 0)), 'Valorizado pelo custo atual'], ['Receita registrada', money(data.totals.revenue), `${data.totals.sales} vendas concluídas · total`], ['Margem bruta registrada', money(data.totals.profit), 'Receita menos custo dos itens vendidos']].map(([a, b, c]) => `<div class="metric"><small>${a}</small><strong>${b}</strong><span class="hint">${c}</span></div>`).join('');
    $('#demo-banner').hidden = ps.length > 0;
    $('#low-count').textContent = low.length + ' produtos';
    $('#low-stock').innerHTML = low.slice(0, 4).map(p => `<div class="item-line"><div><strong>${e(p.name)}</strong><p>Mínimo: ${p.minimum} un</p></div><span class="badge ${p.quantity === 0 ? 'bad' : 'warn'}">${p.quantity} un</span></div>`).join('') || '<p>Todos os produtos estão acima do estoque mínimo.</p>';
    const days = Array.from({ length: 7 }, (_, i) => { const d = new Date(); d.setDate(d.getDate() - (6 - i)); const day = [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-'); return { day, label: d.toLocaleDateString('pt-BR', { weekday: 'short' }), total: data.daily.find(x => x.day === day)?.total || 0 }; });
    const max = Math.max(1, ...days.map(d => d.total));
    $('#chart').innerHTML = days.map(d => `<span style="--height:${d.total ? Math.max(5, d.total / max * 100) : 2}%" title="${e(d.label)}: ${money(d.total)}"></span>`).join('');
    $('#chart-labels').innerHTML = days.map(d => `<span>${e(d.label)}</span>`).join('');
    $('#week-total').textContent = money(days.reduce((s, d) => s + d.total, 0));
    const category = $('#category').value;
    $('#category').innerHTML = '<option value="">Todas as categorias</option>' + [...new Set(ps.map(p => p.category))].sort().map(c => `<option value="${e(c)}">${e(c)}</option>`).join('');
    $('#category').value = category;
    renderProducts();
    $('#recent-sales').innerHTML = data.sales.slice(0, 5).map(s => `<tr><td><strong>#${String(s.id).padStart(4, '0')}</strong></td><td>${e(s.customer)}</td><td>${date(s.created_at)}</td><td>${money(s.total)}</td><td>${saleBadge(s)}</td></tr>`).join('') || '<tr><td colspan="5" class="empty">Sua primeira venda aparecerá aqui.</td></tr>';
    $('#sale-rows').innerHTML = data.sales.map(s => `<tr><td>#${String(s.id).padStart(4, '0')}</td><td><strong>${e(s.customer)}</strong><small>${s.items.map(i => `${i.quantity}× ${e(i.name)}`).join(' · ')}</small></td><td>${date(s.created_at)}</td><td>${money(s.total)}</td><td>${saleBadge(s)}</td><td>${s.status === 'completed' ? `<button data-cancel="${s.id}" class="danger">Cancelar</button>` : 'Estoque devolvido'}</td></tr>`).join('') || '<tr><td colspan="6" class="empty">Nenhuma venda registrada.</td></tr>';
    $('#movement-rows').innerHTML = data.movements.map(m => `<tr><td><strong>${e(m.name)}</strong><small>${e(m.sku)}</small></td><td>${e(m.reason)}</td><td><span class="badge ${m.delta > 0 ? 'good' : 'warn'}">${m.delta > 0 ? '+' : ''}${m.delta}</span></td><td>${m.balance}</td><td>${date(m.created_at)}</td></tr>`).join('') || '<tr><td colspan="5" class="empty">Nenhuma movimentação registrada.</td></tr>';
    $('#supplier-rows').innerHTML = data.suppliers.map(s => `<tr><td><strong>${e(s.name)}</strong></td><td>${e(s.contact) || '—'}</td></tr>`).join('') || '<tr><td colspan="2" class="empty">Nenhum fornecedor cadastrado.</td></tr>';
    $('#supplier').innerHTML = '<option value="">Sem fornecedor</option>' + data.suppliers.map(s => `<option value="${s.id}">${e(s.name)}</option>`).join('');
    $('#sale-product').innerHTML = ps.filter(p => p.quantity > 0).map(p => `<option value="${p.id}">${e(p.name)} · ${money(p.price)} · ${p.quantity} un</option>`).join('');
}
async function load() { data = await api('state'); render(); }
function editProduct(id) { $('#product-form').reset(); const p = data.products.find(p => p.id === id); $('#product-id').value = p?.id || ''; $('#product-title').textContent = p ? 'Editar produto' : 'Novo produto'; $('#quantity-field').hidden = !!p; for (const [field, key] of [['product-name', 'name'], ['sku', 'sku'], ['product-category', 'category'], ['minimum', 'minimum']])
    if (p)
        $('#' + field).value = p[key]; if (p) {
    $('#cost').value = (p.cost / 100).toFixed(2);
    $('#price').value = (p.price / 100).toFixed(2);
    $('#supplier').value = p.supplier_id || '';
} $('#product-dialog').showModal(); }
function renderCart() { $('#cart').innerHTML = cart.map((item, index) => { const p = data.products.find(p => p.id === item.product_id); return `<div class="item-line"><div><strong>${e(p.name)}</strong><p>${item.quantity} × ${money(p.price)}</p></div><button type="button" data-remove="${index}">Remover</button></div>`; }).join(''); $('#cart-total').textContent = money(cart.reduce((s, i) => s + data.products.find(p => p.id === i.product_id).price * i.quantity, 0)); $('#save-sale').disabled = cart.length === 0; }
bindErrors();
document.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => tab(b.dataset.tab));
document.querySelectorAll('[data-go]').forEach(b => b.onclick = () => tab(b.dataset.go));
$('#search').oninput = renderProducts;
$('#category').onchange = renderProducts;
$('#stock-filter').onchange = renderProducts;
$('#add-product').onclick = () => editProduct();
$('#export-products').onclick = () => download('export?type=products');
$('#export-movements').onclick = () => download('export?type=movements');
$('#demo').onclick = async () => { await api('demo', 'POST', {}); await load(); toast('Dados fictícios carregados.'); };
$('#product-form').onsubmit = async (ev) => { ev.preventDefault(); $('#save-product').disabled = true; try {
    const id = $('#product-id').value;
    const values = { name: $('#product-name').value, sku: $('#sku').value, category: $('#product-category').value, cost: Math.round(Number($('#cost').value) * 100), price: Math.round(Number($('#price').value) * 100), minimum: Number($('#minimum').value), quantity: Number($('#quantity').value), supplier_id: Number($('#supplier').value) || null };
    await api('products' + (id ? '/' + id : ''), id ? 'PUT' : 'POST', values);
    $('#product-dialog').close();
    await load();
    toast('Produto salvo.');
}
finally {
    $('#save-product').disabled = false;
} };
$('#product-rows').onclick = ev => { const b = ev.target.closest('button'); if (!b)
    return; if (b.dataset.edit)
    editProduct(Number(b.dataset.edit)); if (b.dataset.move) {
    const p = data.products.find(p => p.id === Number(b.dataset.move));
    $('#move-form').reset();
    $('#move-id').value = p.id;
    $('#move-name').textContent = p.name + ' · saldo atual: ' + p.quantity + ' un';
    $('#move-dialog').showModal();
} };
$('#move-form').onsubmit = async (ev) => { ev.preventDefault(); $('#save-move').disabled = true; try {
    await api(`products/${$('#move-id').value}/movements`, 'POST', { type: $('#move-type').value, quantity: Number($('#move-quantity').value), reason: $('#move-reason').value });
    $('#move-dialog').close();
    await load();
    toast('Movimentação registrada.');
}
finally {
    $('#save-move').disabled = false;
} };
$('#add-sale').onclick = () => { if (!data.products.some(p => p.quantity > 0)) {
    toast('Cadastre um produto com saldo antes de vender.', true);
    return;
} cart = []; requestId = crypto.randomUUID(); $('#sale-form').reset(); renderCart(); $('#sale-dialog').showModal(); };
$('#add-item').onclick = () => { const id = Number($('#sale-product').value), quantity = Number($('#sale-quantity').value), p = data.products.find(p => p.id === id); if (!p || !Number.isSafeInteger(quantity) || quantity < 1)
    return toast('Informe uma quantidade inteira positiva.', true); const item = cart.find(i => i.product_id === id); if (quantity + (item?.quantity || 0) > p.quantity)
    return toast('Quantidade maior que o saldo disponível.', true); if (item)
    item.quantity += quantity;
else
    cart.push({ product_id: id, quantity }); renderCart(); };
$('#cart').onclick = ev => { const b = ev.target.closest('[data-remove]'); if (b) {
    cart.splice(Number(b.dataset.remove), 1);
    renderCart();
} };
$('#sale-form').onsubmit = async (ev) => { ev.preventDefault(); if (!cart.length)
    return; $('#save-sale').disabled = true; try {
    const r = await api('sales', 'POST', { request_id: requestId, customer: $('#customer').value || 'Consumidor final', items: cart });
    $('#sale-dialog').close();
    await load();
    toast('Venda #' + r.id + ' registrada.');
}
finally {
    $('#save-sale').disabled = false;
} };
$('#sale-rows').onclick = ev => { const b = ev.target.closest('[data-cancel]'); if (b) {
    cancelId = Number(b.dataset.cancel);
    $('#cancel-dialog').showModal();
} };
$('#confirm-cancel').onclick = async () => { $('#confirm-cancel').disabled = true; try {
    await api(`sales/${cancelId}/cancel`, 'POST', {});
    $('#cancel-dialog').close();
    await load();
    toast('Venda cancelada e estoque devolvido.');
}
finally {
    $('#confirm-cancel').disabled = false;
} };
$('#add-supplier').onclick = () => { $('#supplier-form').reset(); $('#supplier-dialog').showModal(); };
$('#supplier-form').onsubmit = async (ev) => { ev.preventDefault(); await api('suppliers', 'POST', { name: $('#supplier-name').value, contact: $('#supplier-contact').value }); $('#supplier-dialog').close(); await load(); toast('Fornecedor cadastrado.'); };
await session(load);
