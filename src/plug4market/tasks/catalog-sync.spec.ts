import { CatalogSync } from './catalog-sync';

function setup(stock: boolean, price: boolean, quantity = 1) {
  const store = { id: 4, active: 1, sync_stock: stock, sync_price: price, accessToken: 'test' };
  const rows = Array.from({ length: quantity }, (_, i) => ({
    id: i + 1, codigocomercial: 'A' + i, precodevenda: 22,
  }));
  const db = {
    plugmarket_loja_config: {
      findMany: async () => store.active ? [store] : [],
      findUnique: async () => store,
    },
    produtoversao: {
      findMany: jest.fn(async (args: any) => rows.filter(r => r.id > args.where.id.gt).slice(0, args.take)),
      groupBy: async () => rows.map(row => ({ ...row, _count: { _all: 1 } })),
    },
    produtoversaoestoque: { groupBy: jest.fn(async () => []) },
  };
  const tenants = {
    withWorkerClient: async (_name: string, fn: any) => fn(db),
    getAllActiveTenantIds: async () => Array.from({ length: 120 }, (_, i) => 'loja' + i),
  };
  const updateWithToken = jest.fn();
  const add = jest.fn();
  const sync = new CatalogSync(tenants as any, { updateWithToken } as any, { add, client: new Map() } as any);
  const run = (manual = false) => sync.publish({ data: { tenant: 'test', manual } } as any);
  return { rows, store, db, add, sync, run, updateWithToken };
}

test('120 empresas recebem tarefas com identificadores próprios por ciclo', async () => {
  const { add, sync, db } = setup(false, false);
  await sync.schedule();
  expect(add).toHaveBeenCalledTimes(120);
  expect(new Set(add.mock.calls.map(c => c[2].jobId)).size).toBe(120);
  expect(db.produtoversao.findMany).not.toHaveBeenCalled();
});

test('somente preço, sem consultar estoque nem repetir o envio', async () => {
  const { run, updateWithToken, db } = setup(false, true);
  await run();
  await run();
  expect(updateWithToken).toHaveBeenCalledTimes(1);
  expect(updateWithToken).toHaveBeenCalledWith({ productId: '1', price: 22 }, { sku: 'A0' }, 'test');
  expect(db.produtoversaoestoque.groupBy).not.toHaveBeenCalled();
});

test('somente estoque envia saldo zero mesmo sem preço', async () => {
  const { run, updateWithToken, rows } = setup(true, false);
  rows[0].precodevenda = 0;
  await run();
  expect(updateWithToken).toHaveBeenCalledWith({ productId: '1', stock: 0 }, { sku: 'A0' }, 'test');
});

test('sem opções não consulta produtos e a execução manual respeita a pausa', async () => {
  const { run, store, db, updateWithToken } = setup(false, false);
  await run();
  expect(db.produtoversao.findMany).not.toHaveBeenCalled();
  await run(true);
  expect(updateWithToken).toHaveBeenCalledWith({ productId: '1', stock: 0, price: 22 }, { sku: 'A0' }, 'test');
  store.active = 0;
  await run(true);
  expect(updateWithToken).toHaveBeenCalledTimes(1);
});

test('paginação e agregação por lote para 205 versões', async () => {
  const { run, updateWithToken, db } = setup(true, true, 205);
  await run();
  expect(updateWithToken).toHaveBeenCalledTimes(205);
  expect(db.produtoversaoestoque.groupBy).toHaveBeenCalledTimes(3);
  expect(updateWithToken.mock.calls[204][0]).toEqual({ productId: '205', price: 22, stock: 0 });
});

test('pausa durante o processamento impede os próximos envios', async () => {
  const { run, store, updateWithToken } = setup(true, false, 3);
  updateWithToken.mockImplementationOnce(() => { store.active = 0; });
  await run();
  expect(updateWithToken).toHaveBeenCalledTimes(1);
});
