import { NestFactory } from '@nestjs/core';
import { PrismaClient } from '@prisma/client-master';
import { AuthModule } from './auth.module';
import { AuthService } from './auth.service';
import { TenantService } from '../prisma/tenants.service';
import { Role } from '../common/enums/role.enum';
import { formatCnpj } from '../common/utils/cnpj-formatter';

// Administrative command only. Read secrets from the process environment, never argv.
async function link() {
  const { LINK_CNPJ: cnpj, LINK_TENANT: tenant, LINK_ACCESS_TOKEN: accessToken,
    LINK_REFRESH_TOKEN: refreshToken, LINK_USER_ID, PLUG4MARKET_ENV } = process.env;
  const user = Number(LINK_USER_ID);
  if (!cnpj || !/^\d{14}$/.test(cnpj) || !tenant || !accessToken || !refreshToken ||
      !Number.isSafeInteger(user) || user < 1 || !PLUG4MARKET_ENV) {
    throw new Error('Parâmetros incompletos');
  }
  const app = await NestFactory.createApplicationContext(AuthModule, { logger: false, abortOnError: false });
  const master = new PrismaClient();
  try {
    const client = await master.cliente.findFirst({
      where: { pastadados: tenant, status_id: 1, cnpj: { in: [cnpj, formatCnpj(cnpj)] } },
    });
    if (!client) throw new Error('Empresa inválida');
    const db = await app.get(TenantService).getTenantClient(tenant);
    const token_api = await app.get(AuthService).generateToken({ id: user, role: Role.USER });
    await db.$transaction(async tx => {
      const profile = await tx.perfil.findUnique({ where: { cnpj } });
      const operator = await tx.usuario.findFirst({ where: { id: user, status_id: 1 } });
      const stores = await tx.plugmarket_loja_config.findMany({
        where: { OR: [{ active: 1 }, { cnpj: { in: [cnpj, formatCnpj(cnpj)] } }] },
      });
      if (!profile || !operator || stores.length > 1 ||
          (stores.length && stores[0].cnpj?.replace(/\D/g, '') !== cnpj)) {
        throw new Error('Perfil, usuário ou loja inválidos');
      }
      const data = {
        empresaId: profile.id, usuario_id: user, cnpj, token_api, accessToken, refreshToken,
        active: 1, updatedAt: new Date(),
      };
      if (stores.length) {
        if (process.env.LINK_CONFIG_ID !== String(stores[0].id)) throw new Error('Vínculo já existe');
        await tx.plugmarket_loja_config.update({ where: { id: stores[0].id }, data });
      } else {
        if (process.env.LINK_CONFIG_ID) throw new Error('Vínculo ausente');
        await tx.plugmarket_loja_config.create({ data: { ...data, sync_stock: false, sync_price: false } });
      }
    }, { isolationLevel: 'Serializable' });
    console.log('Loja vinculada no ERP. Valide as credenciais em homologação.');
  } finally {
    await master.$disconnect();
    await app.close();
  }
}

link().catch(() => {
  console.error('Vínculo não concluído. Confira ambiente, CNPJ, empresa, operador, credenciais e ID da configuração existente.');
  process.exitCode = 1;
});
