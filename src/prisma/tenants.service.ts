// src/tenancy/tenant.service.ts
import { Injectable, OnModuleDestroy, Scope, OnModuleInit, NotFoundException } from '@nestjs/common';
import { PrismaClient as TenantClient } from '@prisma/client';
import { PrismaClient as MasterClient } from '@prisma/client-master';

@Injectable({ scope: Scope.DEFAULT })
export class TenantService implements OnModuleInit, OnModuleDestroy {

  private clients = new Map<string, TenantClient>();
  private masterClient: MasterClient;

  constructor() {
    this.masterClient = new MasterClient({
      datasources: {
        db: { url: process.env.MASTER_DATABASE_URL }
      }
    });
  }

  async onModuleInit() {
    await this.masterClient.$connect();
  }

  async storeOwner(tenant: string) {
    const rows = await this.masterClient.cliente.findMany({
      where: { pastadados: tenant }, take: 2,
      select: { cnpj: true, status_id: true, responsavel: true, email: true, celular: true, telefone: true },
    });
    if (rows.length !== 1 || rows[0].status_id !== 1) throw new NotFoundException('Confira a base e o cliente ativo.');
    return rows[0];
  }

  async getTenantClient(tenantSlug: string): Promise<TenantClient> {
    if (this.clients.has(tenantSlug)) {
      return this.clients.get(tenantSlug)!;
    }


    const tenantData = await this.masterClient.cliente.findFirst({
      where: {
        pastadados: tenantSlug,
      },
    });

    if (!tenantData) {
      throw new NotFoundException(`Tenant "${tenantSlug}" não encontrado no registro.`);
    }

    const databaseUrl = `mysql://${process.env.DB_USER}:${process.env.DB_PASS}@${process.env.DB_HOST}:${process.env.DB_PORT}/${tenantData.bancodedados}`;

    const client = new TenantClient({
      datasources: {
        db: { url: databaseUrl },
      },
    });

    // 5. Salva no cache e retorna
    this.clients.set(tenantSlug, client);
    return client;
  }

  // Workers use a short-lived, single-connection pool instead of populating the HTTP cache.
  async withWorkerClient<T>(tenant: string, work: (db: TenantClient) => Promise<T>, includeInactive = false) {
    const entries = await this.masterClient.cliente.findMany({
      where: { pastadados: tenant }, select: { status_id: true, bancodedados: true }, take: 2,
    });
    const entry = entries[0];
    if (!tenant || entries.length !== 1 || !entry?.bancodedados || (!includeInactive && entry.status_id !== 1)) {
      throw new NotFoundException('Base de cliente inválida ou inativa.');
    }
    const { DB_USER, DB_PASS, DB_HOST, DB_PORT } = process.env;
    const url = new URL(`mysql://${DB_HOST}:${DB_PORT}/${entry.bancodedados}`);
    url.username = DB_USER ?? '';
    url.password = DB_PASS ?? '';
    url.searchParams.set('connection_limit', '1');
    const db = new TenantClient({ datasourceUrl: url.toString() });
    try {
      return await work(db);
    } finally {
      await db.$disconnect();
    }
  }

  async getAllActiveTenantIds(includeInactive = false): Promise<string[]> {
    const tenants = await this.masterClient.cliente.findMany({
      where: {
        status_id: includeInactive ? undefined : 1,
        pastadados: { not: null }
      },
      select: {
        pastadados: true
      }
    });

    return [...new Set(tenants.map(t => t.pastadados as string).filter(Boolean))];
  }

  async testConnection(tenantSlug: string): Promise<boolean> {
    try {
      const client = await this.getTenantClient(tenantSlug);
      await client.$queryRaw`SELECT 1`;
      return true;
    } catch (error) {
      this.clients.delete(tenantSlug);
      return false;
    }
  }

  async onModuleDestroy() {
    for (const client of this.clients.values()) {
      await client.$disconnect();
    }
    await this.masterClient.$disconnect();
  }
}