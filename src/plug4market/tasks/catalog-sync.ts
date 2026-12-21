import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { InjectQueue, Process, Processor } from '@nestjs/bull';
import { Job, Queue } from 'bull';
import { PrismaClient } from '@prisma/client';
import { TenantService } from '../../prisma/tenants.service';
import { Plug4MarketProductsService } from '../products/plug4market-products.service';
import { hubHttp } from '../../common/http/hub';

const pageSize = 100;

@Injectable()
@Processor('catalog-sync')
export class CatalogSync {
  private readonly log = new Logger(CatalogSync.name);

  constructor(
    private readonly tenants: TenantService,
    private readonly products: Plug4MarketProductsService,
    @InjectQueue('catalog-sync') private readonly queue: Queue,
  ) {}

  @Cron('0 */15 * * * *')
  async schedule() {
    for (const tenant of await this.tenants.getAllActiveTenantIds()) {
      await this.queue.add('publish', { tenant }, {
        jobId: 'catalog-' + tenant, removeOnComplete: true, removeOnFail: true,
      });
    }
  }

  async manual(tenant: string) {
    await this.queue.add('publish', { tenant, manual: true }, {
      jobId: 'manual-' + tenant, removeOnComplete: true, removeOnFail: true,
    });
  }

  @Process({ name: 'publish', concurrency: 4 })
  async publish(job: Job<{ tenant: string; manual?: boolean }>) {
    const { tenant, manual = false } = job.data;
    try {
      await this.tenants.withWorkerClient(tenant, db => this.sendPages(db, tenant, manual));
    } catch (error) {
      // Older ERP databases without the marketplace module have nothing to send.
      if (!manual && error.code === 'P2021' && error.meta?.table?.includes('plugmarket_loja_config')) return;
      this.log.error('Falha na sincronização da empresa ' + tenant);
      throw error;
    }
  }

  private async sendPages(db: PrismaClient, tenant: string, manual: boolean) {
    let after = 0;
    let storeId: number | undefined;
    while (true) {
      const stores = await db.plugmarket_loja_config.findMany({
        where: { active: 1 }, take: 2,
        select: { id: true, accessToken: true, sync_stock: true, sync_price: true },
      });
      const store = stores[0];
      if (stores.length !== 1 || !store.accessToken || (storeId && store.id !== storeId)) return;
      storeId = store.id;
      const stockEnabled = manual || !!store.sync_stock;
      const priceEnabled = manual || !!store.sync_price;
      if (!stockEnabled && !priceEnabled) return;

      const rows = await db.produtoversao.findMany({
        where: { plug4market_sent: true, id: { gt: after } },
        select: { id: true, codigocomercial: true, precodevenda: true },
        orderBy: { id: 'asc' }, take: pageSize,
      });
      if (!rows.length) return;
      after = rows[rows.length - 1].id;
      const counts = await db.produtoversao.groupBy({
        by: ['codigocomercial'], where: { codigocomercial: { in: rows.map(r => r.codigocomercial) } },
        _count: { _all: true },
      });
      const unique = new Set(counts.filter(r => r._count._all === 1).map(r => r.codigocomercial));
      const balances = stockEnabled ? await db.produtoversaoestoque.groupBy({
        by: ['produtoversao_id'],
        where: { produtoversao_id: { in: rows.map(r => r.id) }, situacaoestoque: 1, quantidade: { gt: 0 } },
        _sum: { quantidade: true },
      }) : [];
      const stock = new Map(balances.map(b => [b.produtoversao_id, Math.floor(Number(b._sum.quantidade))]));
      for (const row of rows) {
        const sku = row.codigocomercial.trim();
        if (!sku || sku === '0' || !unique.has(sku)) {
          this.log.warn('Confira o SKU da versão ' + row.id + ' em ' + tenant);
          continue;
        }
        const price = Number(row.precodevenda);
        if (priceEnabled && !(price > 0)) this.log.warn('Preço inválido na versão ' + row.id + ' em ' + tenant);
        const fields = {
          ...(priceEnabled && price > 0 ? { price } : {}),
          ...(stockEnabled ? { stock: stock.get(row.id) ?? 0 } : {}),
        };
        if (!Object.keys(fields).length) continue;
        const key = [hubHttp().baseURL, tenant, store.id, row.id, sku].join(':');
        const value = JSON.stringify(fields);
        if (!manual && await this.queue.client.get(key) === value) continue;
        // A queued job may outlive an operator's decision to pause the store.
        const current = await db.plugmarket_loja_config.findUnique({
          where: { id: store.id },
          select: { active: true, sync_price: true, sync_stock: true, accessToken: true },
        });
        if (!current?.active || !current.accessToken || (!manual &&
          (current.sync_price !== store.sync_price || current.sync_stock !== store.sync_stock))) return;
        try {
          await this.products.updateWithToken({ productId: String(row.id), ...fields }, { sku }, current.accessToken);
          await this.queue.client.set(key, value, 'EX', 86400);
        } catch {
          this.log.error('Falha ao sincronizar versão ' + row.id + ' em ' + tenant);
        }
      }
      if (rows.length < pageSize) return;
    }
  }
}
