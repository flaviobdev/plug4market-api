import { Prisma, plugmarket_orders } from '@prisma/client';

type DB = Prisma.TransactionClient;

export async function resolveSku(db: DB, value: string) {
  const sku = value?.trim();
  if (!sku || sku === '0') return null;
  const codes = [...new Set([sku, sku.replace(/^SKU-/, '')])].filter(Boolean);
  for (const field of ['codigocomercial', 'codigo']) {
    for (const code of codes) {
      const rows = await db.produtoversao.findMany({
        where: { [field]: code }, select: { id: true }, take: 2,
      });
      if (rows.length) return rows.length === 1 ? rows[0] : null;
    }
  }
  return null;
}

// The webhook holds the order row lock until the entire import commits.
export async function importOrder(db: DB, order: plugmarket_orders, user: number | null, ibge?: string) {
  const name = order.market_order_id;
  if (!name || !user) return null;
  const marker = 'Pedido Plug4Market - API ID: ' + order.external_id + ' - Venda Consolidai Marketplace';
  const existing = await db.pedido.findMany({
    where: { OR: [{ nome: name }, { observacoes: marker }] }, take: 2,
  });
  const items = await db.plugmarket_order_items.findMany({ where: { order_id: order.id } });
  if (!items.length || items.some(i => !i.produtoversao_id || i.quantity <= 0)) return null;
  const cents = items.reduce((sum, i) => sum + Math.round(Number(i.unit_price) * 100) * i.quantity, 0);
  if (cents + Math.round(Number(order.shipping_cost) * 100) !== Math.round(Number(order.total_amount) * 100)) return null;

  if (existing.length) {
    const local = existing[0];
    if (existing.length !== 1 || local.observacoes !== marker || local.nome !== name || local.status_id !== 1) return null;
    const saved = await db.pedidoitens.findMany({ where: { pedido_id: local.id, status_id: 1 } });
    const keys = (rows: string[]) => rows.sort().join('|');
    const actual = keys(saved.map(i => [i.produtoversao_id, Number(i.quantidade), Number(i.valor)].join('/')));
    const expected = keys(items.map(i => [i.produtoversao_id, i.quantity, Number(i.unit_price)].join('/')));
    if (actual !== expected || Number(local.frete) !== Number(order.shipping_cost)) return null;
    return local.id;
  }

  const buyer = await db.plugmarket_customers.findUniqueOrThrow({ where: { id: order.customer_id } });
  const doc = (buyer.document ?? '').replace(/\D/g, '');
  if (![11, 14].includes(doc.length)) return null;
  const formatted = doc.length === 11
    ? doc.replace(/^(...)(...)(...)(..)$/, '$1.$2.$3-$4')
    : doc.replace(/^(..)(...)(...)(....)(..)$/, '$1.$2.$3/$4-$5');
  const docs = [doc, formatted];
  const customers = await db.cliente.findMany({
    where: { OR: [{ cnpj_cpf: { in: docs } }, { cpf: { in: docs } }] }, take: 2,
  });
  if (customers.length > 1) return null;
  const customer = customers[0] ?? await db.cliente.create({ data: {
    nome: buyer.name, cpf: doc.length === 11 ? doc : '', cnpj_cpf: doc,
    telefone: buyer.phone, email: buyer.email, cep: buyer.zip_code ?? '',
    rua: buyer.street, numero: buyer.number ?? '', complemento: buyer.complement,
    bairro: buyer.district, cidade: buyer.city, estado: buyer.state, pais: '1058',
    ibge: ibge ? String(ibge) : null, consumidorfinal: doc.length === 11 ? 1 : 0,
    empresa_id: 0, produtomarca_id: 0, status_id: 1, usuario_id: user,
  } });
  // Open order. Separation and inventory movements remain in the ERP.
  const local = await db.pedido.create({ data: {
    nome: name, observacoes: marker, cliente_id: customer.id, usuario_id: user,
    frete: order.shipping_cost, moeda_id: 1, situacao_id: 1, status_id: 1,
    naturezaoperacao_id: customer.naturezaoperacao_id || 1,
  } });
  await db.pedidoitens.createMany({ data: items.map(i => ({
    pedido_id: local.id, produtoversao_id: i.produtoversao_id!, quantidade: i.quantity,
    valor: i.unit_price, lote: '', status_id: 1, usuario_id: user,
  })) });
  return local.id;
}
