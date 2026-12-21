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
  const request = jest.fn((_o?: any) => of({ data: null }));
  const svc = new Plug4MarketCatalogService({ request } as any, { getTenantClient: async () => prisma } as any);
  await svc.deleteCustomCategory('hub-uuid-1', 't');
  expect(request).toHaveBeenCalledWith(expect.objectContaining({ method: 'delete', url: '/custom-categories/hub-uuid-1' }));
  expect(prisma.plugMarketCategory.deleteMany).toHaveBeenCalledWith({ where: { uuid_category: 'hub-uuid-1' } });
});

test('cancelamento e consulta de atributos usam os caminhos da documentação', async () => {
  const request = jest.fn((_o?: any) => of({ data: [] }));
  const svc = new Plug4MarketCatalogService({ request } as any, { getTenantClient: async () => db() } as any);
  await svc.call('post', '/orders/A1/cancel/7', 't');
  await svc.call('get', '/attributes', 't', { type: 'color' });
  expect(request.mock.calls[0][0]).toMatchObject({ method: 'post', url: '/orders/A1/cancel/7' });
  expect(request.mock.calls[1][0]).toMatchObject({ url: '/attributes', params: { type: 'color' } });
});

test('imagem vai para POST /products/{sku}/images com base64Image e position', async () => {
  const { Plug4MarketAnnouncementsPassController } = await import('./plug4market-catalog');
  const request = jest.fn((_o?: any) => of({ data: { ok: 1 } }));
  const svc = new Plug4MarketCatalogService({ request } as any, { getTenantClient: async () => db() } as any);
  const ctrl = new Plug4MarketAnnouncementsPassController(svc);
  await ctrl.image('A/1', { base64Image: 'AAA', position: 0, lixo: 1 }, { tenantName: 't' } as any);
  expect(request.mock.calls[0][0]).toMatchObject({ method: 'post', url: '/products/A%2F1/images', data: { base64Image: 'AAA', position: 0 } });
  expect((request.mock.calls[0][0] as any).data.lixo).toBeUndefined();
  expect(() => ctrl.image('A', {}, { tenantName: 't' } as any)).toThrow('base64Image');
});

test('anúncio do Mercado Livre vai para POST /products/announcements sem alterar o corpo', async () => {
  const { Plug4MarketAnnouncementsPassController } = await import('./plug4market-catalog');
  const request = jest.fn((_o?: any) => of({ data: {} }));
  const svc = new Plug4MarketCatalogService({ request } as any, { getTenantClient: async () => db() } as any);
  const body = { saleChannel: 7, announcements: [{ sellerId: 'S', productId: '1', listingType: 'CLASSICO', sku: 'X', description: 'd', productName: 'n' }] };
  await new Plug4MarketAnnouncementsPassController(svc).announcements(body, { tenantName: 't' } as any);
  expect(request.mock.calls[0][0]).toMatchObject({ method: 'post', url: '/products/announcements', data: body });
});

test('o announcementId devolvido é gravado, e PUT/DELETE de anúncio usam /products/{sku}/announcements', async () => {
  const { Plug4MarketAnnouncementsPassController } = await import('./plug4market-catalog');
  const prisma: any = { ...db(), plugmarket_announcements: { upsert: jest.fn(async () => ({})) } };
  const request = jest.fn((_o?: any) => of({ data: [{ announcementId: 'MLB1', sku: 'X', listingType: 'PREMIUM' }] }));
  const svc = new Plug4MarketCatalogService({ request } as any, { getTenantClient: async () => prisma } as any);
  const c = new Plug4MarketAnnouncementsPassController(svc);
  await c.announcements({ saleChannel: 7, announcements: [{ sku: 'X', productId: '12', listingType: 'PREMIUM' }] }, { tenantName: 't' } as any);
  expect(prisma.plugmarket_announcements.upsert).toHaveBeenCalledWith(expect.objectContaining({
    where: { external_id: 'MLB1' }, create: expect.objectContaining({ product_id: 12, sku: 'X', market_type: 'PREMIUM', sale_channel: 7 }) }));
  await c.updateAnnouncement('X', { announcementId: 'MLB1' }, { tenantName: 't' } as any);
  await c.deleteAnnouncement('X', { announcementId: 'MLB1' }, { tenantName: 't' } as any);
  expect(request.mock.calls[1][0]).toMatchObject({ method: 'put', url: '/products/X/announcements', data: { announcementId: 'MLB1' } });
  expect(request.mock.calls[2][0]).toMatchObject({ method: 'delete', url: '/products/X/announcements' });
});
