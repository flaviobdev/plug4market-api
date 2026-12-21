import { of } from 'rxjs';
import { Plug4MarketCatalogService } from './plug4market-catalog';
import { Plug4MarketCategoriesService } from '../categories/plug4market-categories.service';

function db() {
  return {
    plugmarket_loja_config: { findFirst: async () => ({ accessToken: 'tok' }) },
    plugMarketCategory: {
      create: jest.fn(async () => ({ id: 7 })),
      update: jest.fn(async () => ({})),
      deleteMany: jest.fn(async () => ({})),
    },
  };
}

test('categoria filha vai ao HUB com fatherAlternativeId e guarda o id (uuid) devolvido', async () => {
  const prisma = db();
  const post = jest.fn(() => of({ status: 201, data: { id: 'hub-uuid-1' } }));
  const svc = new Plug4MarketCategoriesService({ post } as any, { getTenantClient: async () => prisma } as any);
  await svc.createCategory({ name: 'Tênis', fatherAlternativeId: '3' } as any, 't');
  const [url, body] = post.mock.calls[0] as any[];
  expect(url).toBe('/custom-categories');
  expect(body).toEqual({ name: 'Tênis', alternativeId: '7', fatherAlternativeId: '3' });
  expect(body.parent_id).toBeUndefined();
  expect(prisma.plugMarketCategory.update).toHaveBeenCalledWith({ where: { id: 7 }, data: { plug4market_synced: true, uuid_category: 'hub-uuid-1' } });
});

test('categoria raiz não envia fatherAlternativeId', async () => {
  const post = jest.fn(() => of({ status: 201, data: { id: 'x' } }));
  const svc = new Plug4MarketCategoriesService({ post } as any, { getTenantClient: async () => db() } as any);
  await svc.createCategory({ name: 'Raiz' } as any, 't');
  expect((post.mock.calls[0] as any[])[1]).not.toHaveProperty('fatherAlternativeId');
});

test('excluir categoria chama DELETE /custom-categories/{id} e remove a linha local', async () => {
  const prisma = db();
  const request = jest.fn(() => of({ data: null }));
  const svc = new Plug4MarketCatalogService({ request } as any, { getTenantClient: async () => prisma } as any);
  await svc.deleteCustomCategory('hub-uuid-1', 't');
  expect(request).toHaveBeenCalledWith(expect.objectContaining({ method: 'delete', url: '/custom-categories/hub-uuid-1' }));
  expect(prisma.plugMarketCategory.deleteMany).toHaveBeenCalledWith({ where: { uuid_category: 'hub-uuid-1' } });
});

test('cancelamento e consulta de atributos usam os caminhos da documentação', async () => {
  const request = jest.fn(() => of({ data: [] }));
  const svc = new Plug4MarketCatalogService({ request } as any, { getTenantClient: async () => db() } as any);
  await svc.call('post', '/orders/A1/cancel/7', 't');
  await svc.call('get', '/attributes', 't', { type: 'color' });
  expect(request.mock.calls[0][0]).toMatchObject({ method: 'post', url: '/orders/A1/cancel/7' });
  expect(request.mock.calls[1][0]).toMatchObject({ url: '/attributes', params: { type: 'color' } });
});
