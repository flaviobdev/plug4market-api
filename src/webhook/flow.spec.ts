import { PrismaClient } from '@prisma/client';
import { of, throwError } from 'rxjs';
import { WebhookService } from './webhook.service';
import { resolveSku } from '../plug4market/orders/erp';
import { hubHttp } from '../common/http/hub';
import { CatalogSync } from '../plug4market/tasks/catalog-sync';

test('ambientes separados e configuração inválida bloqueada', () => {
  const old = process.env.PLUG4MARKET_ENV;
  try {
    delete process.env.PLUG4MARKET_ENV;
    expect(hubHttp().baseURL).toContain('sandbox.');
    process.env.PLUG4MARKET_ENV = 'production';
    expect(hubHttp().baseURL).toBe('https://api.plug4market.com.br');
    process.env.PLUG4MARKET_ENV = 'prod';
    expect(hubHttp).toThrow();
  } finally {
    if (old === undefined) delete process.env.PLUG4MARKET_ENV;
    else process.env.PLUG4MARKET_ENV = old;
  }
});

test('saldo zerado é enviado e repetição é suprimida', async () => {
  const old = process.env.PLUG4MARKET_SYNC_TENANTS;
  const db = {
    plugmarket_loja_config: { findMany: async () => [{ id: 1, accessToken: 'test' }] },
    produtoversao: { findMany: async () => [{ id: 7, codigocomercial: 'A', precodevenda: 22 }] },
    produtoversaoestoque: { aggregate: async () => ({ _sum: { quantidade: null } }) },
  };
  const update = jest.fn();
  const sync = new CatalogSync({ getTenantClient: async () => db } as any,
    { update } as any, { client: new Map() } as any);
  const job = { data: { tenant: 'test' } } as any;
  try {
    process.env.PLUG4MARKET_SYNC_TENANTS = '';
    await sync.publish(job);
    expect(update).not.toHaveBeenCalled();
    process.env.PLUG4MARKET_SYNC_TENANTS = 'test';
    await sync.publish(job);
    await sync.publish(job);
    expect(update).toHaveBeenCalledTimes(1);
    expect(update).toHaveBeenCalledWith({ productId: '7', stock: 0, price: 22 }, { sku: 'A' }, 'test');
  } finally {
    if (old === undefined) delete process.env.PLUG4MARKET_SYNC_TENANTS;
    else process.env.PLUG4MARKET_SYNC_TENANTS = old;
  }
});

// Use a fresh disposable schema created with prisma db push for each run.
const integration = process.env.PLUG_TEST_URL ? describe : describe.skip;
integration('importação com MariaDB', () => {
  const db = new PrismaClient({ datasourceUrl: process.env.PLUG_TEST_URL });
  const cnpj = '12345678000100';
  const product = { nome: 'A', produtoacabado_id: 1, produtomarca_id: 1, codigo: '42',
    embalagem_idprimaria: 1, embalagem_idsecundaria: 1, destinacao: '', codigogtinean: '',
    codigocomercial: 'SKU-A', peso: 100 };
  const post = jest.fn();
  const sale = (id: string) => ({
    id, saleChannelOrderId: 'web-' + id, status: 'APPROVED', createdAt: new Date(),
    billing: { name: 'Teste', documentId: '12345678900' }, totalAmount: 22, shippingCost: 2,
    orderItems: [{ sku: 'SKU-A', quantity: 2, price: 10 }], orderIdStore: '',
  });
  let order = sale('1');
  const service = new WebhookService({} as any, { get: () => of({ data: order }), post } as any);
  const run = () => service.syncOrder(db, cnpj, 1, 'token', order.id);
  beforeAll(async () => {
    if (!/\/plugtests(\?|$)/.test(process.env.PLUG_TEST_URL!) || await db.produtoversao.count()) {
      throw new Error('Use banco descartável vazio plugtests');
    }
    await db.produtoversao.create({ data: product });
    await db.produtoversao.create({ data: { ...product, codigo: '11', codigocomercial: 'A' } });
    await db.produtoversao.createMany({ data: [1, 2].map(i =>
      ({ ...product, codigo: String(90 + i), codigocomercial: 'DUP' })) });
  });
  afterAll(() => db.$disconnect());
  beforeEach(() => { post.mockReset().mockReturnValue(of({ data: {} })); });
  test('SKU literal antes do legado e ambiguidade bloqueada', async () => {
    expect(await resolveSku(db, 'SKU-A')).toEqual({ id: 1 });
    expect(await resolveSku(db, 'SKU-42')).toEqual({ id: 1 });
    expect(await resolveSku(db, 'DUP')).toBeNull();
  });
  test('criado sem pagamento não gera pedido', async () => {
    order = { ...sale('created'), status: 'CREATED' };
    expect(await run()).toBe(false);
    expect(post).not.toHaveBeenCalled();
  });
  test.each(['vazio', 'divergente', 'duplicado', 'desconhecido'])('%s não confirma', async id => {
    order = sale(id);
    if (id === 'vazio') order.orderItems = [];
    else if (id === 'divergente') order.totalAmount++;
    else order.orderItems[0].sku = id === 'duplicado' ? 'DUP' : 'X';
    await expect(run()).rejects.toMatchObject({ status: 422 });
    expect(post).not.toHaveBeenCalled();
    expect(await db.pedido.count({ where: { nome: order.saleChannelOrderId } })).toBe(0);
    expect((await db.plugmarket_orders.findUniqueOrThrow({ where: { external_id: id } })).has_integration_error).toBe('true');
  });
  test('pedido interno com o mesmo nome não é sobrescrito', async () => {
    order = sale('conflict');
    await db.pedido.create({ data: { nome: order.saleChannelOrderId, cliente_id: 1, situacao_id: 1,
      status_id: 1, moeda_id: 1, usuario_id: 1, observacoes: 'Manual' } });
    await expect(run()).rejects.toMatchObject({ status: 422 });
    expect(post).not.toHaveBeenCalled();
    expect(await db.pedido.count({ where: { nome: order.saleChannelOrderId } })).toBe(1);
  });
  test('falha na confirmação permite repetir sem duplicar e usa ID interno', async () => {
    order = sale('approved');
    post.mockReturnValueOnce(throwError(() => new Error('offline')));
    await expect(run()).rejects.toMatchObject({ status: 502 });
    await run();
    const local = await db.pedido.findFirstOrThrow({ where: { nome: order.saleChannelOrderId } });
    expect(post.mock.calls[1][1]).toEqual({ orderIdStore: String(local.id) });
    order.orderIdStore = String(local.id);
    await run();
    expect(post).toHaveBeenCalledTimes(2);
    expect(await db.pedido.count({ where: { nome: local.nome } })).toBe(1);
    expect(await db.pedidoitens.count({ where: { pedido_id: local.id } })).toBe(1);
    order.status = 'CANCELED';
    await run();
    expect(post).toHaveBeenCalledTimes(2);
    expect((await db.plugmarket_orders.findUniqueOrThrow({ where: { external_id: order.id } })).has_integration_error).toBe('true');
    order.status = 'APPROVED';
    await expect(run()).rejects.toMatchObject({ status: 409 });
  });
});
