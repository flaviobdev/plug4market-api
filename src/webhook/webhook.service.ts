import { resolveSku, importOrder } from '../plug4market/orders/erp';
import { Injectable, Logger, HttpException } from '@nestjs/common';
import { HttpService } from '@nestjs/axios';
import { firstValueFrom } from 'rxjs';
import { PrismaClient as MasterClient } from '@prisma/client-master';
import { TenantService } from 'src/prisma/tenants.service';
import { Plug4MarketWebhookDto } from './dto/order-notification.dto';
import { formatCnpj } from 'src/common/utils/cnpj-formatter';
import { Prisma } from '@prisma/client';

const ALLOWED_STATUSES = ["APPROVED", "INVOICED", "SHIPPED", "COMPLETED", "CANCELED"];

@Injectable()
export class WebhookService {
  private readonly logger = new Logger(WebhookService.name);
  private masterClient: MasterClient;

  constructor(
    private readonly tenantService: TenantService,
    private readonly httpService: HttpService,
  ) {
    this.masterClient = new MasterClient();
  }

  async processWebhook(webhookDto: Plug4MarketWebhookDto) {
    const software = process.env.PLUG4MARKET_CNPJ_SOFTWARE_HOUSE?.replace(/\D/g, '');
    if (!webhookDto.order?.orderId || !webhookDto.order.storeCnpj || (software && webhookDto.softwareHouseCnpj.replace(/\D/g, '') !== software)) {
      throw new HttpException('Notificação inválida', 403);
    }
    const { orderId } = webhookDto.order;
    const storeCnpj = webhookDto.order.storeCnpj.replace(/[.\/\-]/g, '');
    if (!/^\d{14}$/.test(storeCnpj)) throw new HttpException('CNPJ inválido', 400);
    const { userDatabase, token, user } = await this.getTenantContext(storeCnpj);
    return this.syncOrder(userDatabase, storeCnpj, user, token, orderId);
  }

  async syncOrder(userDatabase: import('@prisma/client').PrismaClient, storeCnpj: string,
                  user: number, token: string, orderId: string) {
    const apiOrder = await this.fetchOrderFromApi(orderId, token);
    if (apiOrder.id !== orderId) throw new HttpException('Pedido divergente', 502);
    // Re-read current state instead of trusting an old or repeated notification.
    if (!ALLOWED_STATUSES.includes(apiOrder.status)) return false;
    if (!apiOrder.billing?.documentId || !apiOrder.billing.name) {
      throw new HttpException('Dados de cobrança ausentes no HUB', 422);
    }
    const mapped = this.mapOrderData(apiOrder);
    const localId = await userDatabase.$transaction(async db => {
      const current = await db.plugmarket_orders.findUnique({ where: { external_id: orderId } });
      if (current && (current.tenant_cnpj !== storeCnpj ||
          (current.status === 'CANCELED' && apiOrder.status !== 'CANCELED'))) {
        throw new HttpException('Pedido cancelado ou vinculado a outra loja', 409);
      }
      const customer = await this.persistCustomer(db, apiOrder.billing, storeCnpj);
      const order = await this.persistOrder(db, apiOrder, customer.id, storeCnpj, mapped);
      if (order.status === 'CANCELED') {
        // Retain the ERP history. A local order requires review before reversing stock or invoices.
        const local = await db.pedido.findFirst({ where: { nome: order.market_order_id ?? order.external_id } });
        if (local) await db.plugmarket_orders.update({
          where: { id: order.id }, data: { has_integration_error: 'true' },
        });
        return null;
      }
      const failed = await this.syncOrderItems(db, order.id, apiOrder.orderItems);
      const id = failed ? null : await importOrder(db, order, user, apiOrder.billing.ibge);
      await db.plugmarket_orders.update({
        where: { id: order.id }, data: { has_integration_error: id ? 'false' : 'true' },
      });
      return id;
    }, { isolationLevel: 'Serializable', timeout: 20000 });
    if (!localId && apiOrder.status !== 'CANCELED') {
      throw new HttpException('Pedido pendente de conciliação no ERP', 422);
    }
    if (localId && apiOrder.status === 'APPROVED' && !apiOrder.orderIdStore) {
      try {
        await this.markAsIntegrated(orderId, localId, token);
      } catch (error) {
        await userDatabase.plugmarket_orders.update({
          where: { external_id: orderId }, data: { has_integration_error: 'true' },
        });
        throw error;
      }
    }
    return !!localId;
  }

  private async getTenantContext(storeCnpj: string) {
    const cnpjFormatted = formatCnpj(storeCnpj);
    const clients = await this.masterClient.cliente.findMany({
      take: 2,
      where: { status_id: 1, cnpj: { in: [storeCnpj, cnpjFormatted] } }
    });

    const cliente = clients[0];
    if (clients.length !== 1 || !cliente?.pastadados) {
      throw new Error(`Master client not found for CNPJ ${storeCnpj}`);
    }

    const userDatabase = await this.tenantService.getTenantClient(cliente.pastadados!);
    const stores = await userDatabase.plugmarket_loja_config.findMany({
      where: { active: 1, cnpj: { in: [storeCnpj, cnpjFormatted] } }, take: 2
    });

    const loja = stores[0];
    if (stores.length !== 1 || !loja?.accessToken || !loja.usuario_id) {
      throw new Error(`Store configuration not found for CNPJ ${storeCnpj}`);
    }

    return { userDatabase, token: loja.accessToken, user: loja.usuario_id };
  }

  private async fetchOrderFromApi(orderId: string, token: string) {
    const response = await firstValueFrom(this.httpService.get(`/orders/${encodeURIComponent(orderId)}`, {
      headers: { Authorization: `Bearer ${token}` }
    }));
    return response.data;
  }

  private mapOrderData(apiData: any) {
    const nfeData = {
      invoice_key: apiData.invoice?.nfeAccessKey || '',
      invoice_xml: apiData.invoice?.xml || '',
      invoice_number: apiData.invoice?.nfeNumber || '',
      invoice_series: apiData.invoice?.nfeSerialNumber || null,
      invoice_date: apiData.invoice?.nfeDate ? new Date(apiData.invoice.nfeDate) : null
    };

    let shippingData = {};
    if (apiData.shipment) {
      shippingData = {
        shipping_carrier: apiData.shipment.shippingCarrier,
        tracking_number: apiData.shipment.trackingNumber,
        tracking_url: apiData.shipment.trackingUrl
      };
    }

    let totalAmount = Number(apiData.totalAmount);
    if (totalAmount === 0 && apiData.paymentMethods?.length > 0) {
      totalAmount = apiData.paymentMethods.reduce((acc: number, p: any) => acc + Number(p.value), 0);
    }

    return { ...nfeData, ...shippingData, totalAmount };
  }

  private async persistCustomer(userDatabase: Prisma.TransactionClient, billing: any, storeCnpj: string) {
    return userDatabase.plugmarket_customers.upsert({
      where: { document: billing.documentId },
      update: {
        name: billing.name,
        email: billing.email,
        phone: billing.phone,
        zip_code: billing.zipCode,
        street: billing.street,
        number: billing.streetNumber,
        complement: billing.streetComplement,
        district: billing.district,
        city: billing.city,
        state: billing.state
      },
      create: {
        tenant_cnpj: storeCnpj,
        document: billing.documentId,
        name: billing.name,
        email: billing.email,
        phone: billing.phone,
        zip_code: billing.zipCode,
        street: billing.street,
        number: billing.streetNumber,
        complement: billing.streetComplement,
        district: billing.district,
        city: billing.city,
        state: billing.state,
        external_id: null
      }
    });
  }

  private async persistOrder(userDatabase: Prisma.TransactionClient, apiData: any, customerId: number, storeCnpj: string, mappedData: any) {
    const { totalAmount, ...extraData } = mappedData;

    return userDatabase.plugmarket_orders.upsert({
      where: { external_id: apiData.id },
      update: {
        status: apiData.status,
        market_order_id: apiData.saleChannelOrderId,
        customer_id: customerId,
        shipping_cost: Number(apiData.shippingCost ?? 0),
        total_amount: totalAmount,
        imported_at: new Date(),
        ...(apiData.invoice ? extraData : Object.fromEntries(Object.entries(extraData).filter(([k]) => !k.startsWith('invoice_'))))
      },
      create: {
        tenant_cnpj: storeCnpj,
        external_id: apiData.id,
        market_order_id: apiData.saleChannelOrderId,
        status: apiData.status,
        total_amount: totalAmount,
        shipping_cost: Number(apiData.shippingCost) || 0,
        customer_id: customerId,
        created_at_mkt: apiData.createdAt ? new Date(apiData.createdAt) : new Date(),
        sale_channel_name: apiData.saleChannelName,
        ...extraData
      }
    });
  }

  private async syncOrderItems(userDatabase: Prisma.TransactionClient, orderId: number, orderItems: any[]): Promise<boolean> {
    if (!Array.isArray(orderItems) || !orderItems.length) return true;
    const rows: Prisma.plugmarket_order_itemsCreateManyInput[] = [];
    for (const item of orderItems) {
      const product = await resolveSku(userDatabase, item.sku);
      if (!Number.isInteger(item.quantity) || item.quantity <= 0 ||
          !Number.isFinite(item.price) || item.price < 0) return true;
      rows.push({
        order_id: orderId, sku: item.sku ?? '', title: item.name || item.sku || '',
        quantity: item.quantity, unit_price: item.price, produtoversao_id: product?.id ?? null,
      });
    }
    await userDatabase.plugmarket_order_items.deleteMany({ where: { order_id: orderId } });
    await userDatabase.plugmarket_order_items.createMany({ data: rows });
    return rows.some(row => !row.produtoversao_id);
  }

  private async markAsIntegrated(externalId: string, internalId: number, token: string) {
    try {
      await firstValueFrom(this.httpService.post(
        `/orders/${encodeURIComponent(externalId)}/confirm`,
        { orderIdStore: internalId.toString() },
        { headers: { Authorization: `Bearer ${token}` } }
      ));
    } catch (error) {
      throw new HttpException('Falha ao confirmar pedido no HUB', 502);
    }
  }
}