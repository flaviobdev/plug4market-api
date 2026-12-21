import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { TenantService } from './tenants.service';

export async function migrateCatalog(db: PrismaClient, legacy: boolean, apply: boolean) {
  const columns = await db.$queryRaw<Array<{ field: string }>>`
    SELECT COLUMN_NAME AS field FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'plugmarket_loja_config'`;
  if (!columns.length) return 'sem módulo';
  const names = new Set(columns.map(c => c.field));
  const missingStock = !names.has('sync_stock');
  const missingPrice = !names.has('sync_price');
  if (!apply) return missingStock || missingPrice ? 'adicionar colunas' : 'colunas presentes';

  // NULL identifies an existing row not initialized yet, including after an interrupted run.
  if (missingStock) await db.$executeRaw`ALTER TABLE plugmarket_loja_config ADD COLUMN sync_stock TINYINT(1) NULL`;
  if (missingPrice) await db.$executeRaw`ALTER TABLE plugmarket_loja_config ADD COLUMN sync_price TINYINT(1) NULL`;
  const initial = legacy ? 1 : 0;
  await db.$executeRaw`UPDATE plugmarket_loja_config
    SET sync_stock = COALESCE(sync_stock, IF(active = 1, ${initial}, 0)),
        sync_price = COALESCE(sync_price, IF(active = 1, ${initial}, 0))
    WHERE sync_stock IS NULL OR sync_price IS NULL`;
  return 'verificada';
}

async function main() {
  const apply = process.argv.includes('--apply');
  const legacy = new Set((process.env.PLUG4MARKET_SYNC_TENANTS ?? '').split(',').map(s => s.trim()).filter(Boolean));
  const tenants = new TenantService();
  let failures = 0;
  try {
    for (const tenant of await tenants.getAllActiveTenantIds(true)) {
      try {
        const result = await tenants.withWorkerClient(tenant, db => migrateCatalog(db, legacy.has(tenant), apply), true);
        console.log(tenant, result, legacy.has(tenant) ? '(lista anterior)' : '');
      } catch (error) {
        console.error(tenant, 'falha na migração', error.code ?? 'verifique a conexão');
        failures++;
      }
    }
  } finally {
    await tenants.onModuleDestroy();
  }
  if (failures) process.exitCode = 1;
}

if (require.main === module) main().catch(() => {
  console.error('Não foi possível consultar a base central.');
  process.exitCode = 1;
});
