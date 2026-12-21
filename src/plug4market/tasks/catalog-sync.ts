import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { InjectQueue, Process, Processor } from '@nestjs/bull';
import { Job, Queue } from 'bull';
import { TenantService } from '../../prisma/tenants.service';
import { Plug4MarketProductsService } from '../products/plug4market-products.service';
import { resolveSku } from '../orders/erp';
import { hubHttp } from '../../common/http/hub';

@Injectable()
@Processor('catalog-sync')
export class CatalogSync {
  private readonly log = new Logger(CatalogSync.name);

  constructor(
    private readonly tenants: TenantService,
    private readonly products: Plug4MarketProductsService,
    @InjectQueue('catalog-sync') private readonly queue: Queue,
  ) {}

  private enabled() {
    return (process.env.PLUG4MARKET_SYNC_TENANTS ?? '').split(',').map(t => t.trim()).filter(Boolean);
  }

  @Cron('0 */15 * * * *')
  async schedule() {
    const enabled = this.enabled();
    if (!enabled.length) return;
    for (const tenant of await this.tenants.getAllActiveTenantIds()) {
      if (!enabled.includes(tenant)) continue;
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

  @Process('publish')
  async publish(job: Job<{ tenant: string; manual?: boolean }>) {
    const { tenant } = job.data;
    if (!job.data.manual && !this.enabled().includes(tenant)) return;
    const db = await this.tenants.getTenantClient(tenant);
    const stores = await db.plugmarket_loja_config.findMany({ where: { active: 1 }, take: 2 });
    if (stores.length !== 1 || !stores[0].accessToken) throw new Error('Verifique a loja ativa.');
    const rows = await db.produtoversao.findMany({
      where: { plug4market_sent: true },
      select: { id: true, codigocomercial: true, precodevenda: true },
    });
    for (const row of rows) {
      const sku = row.codigocomercial.trim();
      const price = Number(row.precodevenda);
      if (!(price > 0) || (await resolveSku(db, sku))?.id !== row.id) {
        this.log.warn('Revise preço ou SKU da versão ' + row.id);
        continue;
      }
      const balance = await db.produtoversaoestoque.aggregate({
        where: { produtoversao_id: row.id, situacaoestoque: 1, quantidade: { gt: 0 } },
        _sum: { quantidade: true },
      });
      const stock = Math.floor(Number(balance._sum.quantidade ?? 0));
      const key = [hubHttp().baseURL, tenant, stores[0].id, row.id, sku].join(':');
      const value = JSON.stringify({ price, stock });
      if (!job.data.manual && await this.queue.client.get(key) === value) continue;
      try {
        await this.products.update({ productId: String(row.id), price, stock }, { sku }, tenant);
        await this.queue.client.set(key, value, 'EX', 86400);
      } catch {
        this.log.error('Falha ao sincronizar versão ' + row.id + '. Nova tentativa no próximo ciclo.');
      }
    }
  }
}
