import { Injectable, Logger, HttpException } from '@nestjs/common';
import { HttpService } from '@nestjs/axios';
import { firstValueFrom } from 'rxjs';
import { PrismaClient as MasterClient } from '@prisma/client-master';
import { TenantService } from 'src/prisma/tenants.service';
import { Plug4MarketWebhookDto } from './dto/order-notification.dto';
import { formatCnpj } from 'src/common/utils/cnpj-formatter';
import { plugmarket_orders_has_integration_error } from '@prisma/client';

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
    const { status, orderId, storeCnpj } = webhookDto.order;

    if (status === 'CREATED' || !ALLOWED_STATUSES.includes(status)) {
      return;
    }

    this.logger.log(`Processing order ${orderId} (Status: ${status})`);

    try {
      const { userDatabase, token } = await this.getTenantContext(storeCnpj);
      const apiOrder = await this.fetchOrderFromApi(orderId, token!);

      const mappedData = this.mapOrderData(apiOrder);

      const savedCustomer = await this.persistCustomer(userDatabase, apiOrder.billing, storeCnpj);
      const savedOrder = await this.persistOrder(userDatabase, apiOrder, savedCustomer.id, storeCnpj, mappedData);

      const hasItemsError = await this.syncOrderItems(userDatabase, savedOrder.id, apiOrder.orderItems);

      if (hasItemsError) {
        await userDatabase.plugmarket_orders.update({
          where: { id: savedOrder.id },
          data: { has_integration_error: plugmarket_orders_has_integration_error.true }
        });
        this.logger.warn(`Order ${orderId} saved with item association errors.`);
      } else {
        await userDatabase.plugmarket_orders.update({
          where: { id: savedOrder.id },
          data: { has_integration_error: plugmarket_orders_has_integration_error.false }
        });
      }

      this.logger.log(`Order ${apiOrder.saleChannelOrderId} synchronized successfully.`);

      if (status === 'APPROVED') {
        await this.markAsIntegrated(savedOrder.external_id!, savedOrder.id, token!);
        this.logger.log(`Confirmation sent to API for order ${orderId}.`);
      }

    } catch (error) {
      this.logger.error(`Failed to process webhook for order ${orderId}: ${error.message}`);
      if (error.response) {
        throw new HttpException(error.response.data, error.response.status);
      }
      throw error;
    }
  }

  private async getTenantContext(storeCnpj: string) {
    const cnpjFormatted = formatCnpj(storeCnpj);
    const cliente = await this.masterClient.cliente.findFirst({
      where: { cnpj: cnpjFormatted }
    });

    if (!cliente) {
      throw new Error(`Master client not found for CNPJ ${storeCnpj}`);
    }

    const userDatabase = await this.tenantService.getTenantClient(cliente.pastadados!);
    const loja = await userDatabase.plugmarket_loja_config.findUnique({
      where: { cnpj: storeCnpj }
    });

    if (!loja) {
      throw new Error(`Store configuration not found for CNPJ ${storeCnpj}`);
    }

    return { userDatabase, token: loja.accessToken };
  }

  private async fetchOrderFromApi(orderId: string, token: string) {
    const response = await firstValueFrom(this.httpService.get(`/orders/${orderId}`, {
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

  private async persistCustomer(userDatabase: any, billing: any, storeCnpj: string) {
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

  private async persistOrder(userDatabase: any, apiData: any, customerId: number, storeCnpj: string, mappedData: any) {
    const { totalAmount, ...extraData } = mappedData;

    return userDatabase.plugmarket_orders.upsert({
      where: { external_id: apiData.id },
      update: {
        status: apiData.status,
        total_amount: totalAmount,
        imported_at: new Date(),
        ...extraData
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

  private async syncOrderItems(userDatabase: any, orderId: number, orderItems: any[]): Promise<boolean> {
    await userDatabase.plugmarket_order_items.deleteMany({
      where: { order_id: orderId }
    });

    let hasError = false;

    if (orderItems?.length > 0) {
      const itemsToInsert = await Promise.all(
        orderItems.map(async (item: any) => {
          let produtoversaoId = null;

          try {
            const skuSemPrefixo = item.sku.replace(/^SKU-/, '');

            const produtoVersao = await userDatabase.produtoversao.findFirst({
              where: { codigo: skuSemPrefixo },
              select: { id: true }
            });

            if (produtoVersao) {
              produtoversaoId = produtoVersao.id;
            } else {
              this.logger.warn(`Product not found for SKU: ${item.sku} (searched: ${skuSemPrefixo})`);
              hasError = true;
            }
          } catch (error) {
            this.logger.error(`Error mapping SKU ${item.sku}: ${error.message}`);
            hasError = true;
          }

          return {
            order_id: orderId,
            sku: item.sku,
            title: item.name || item.sku,
            quantity: Number(item.quantity),
            unit_price: Number(item.price) || 0,
            produtoversao_id: produtoversaoId
          };
        })
      );

      await userDatabase.plugmarket_order_items.createMany({
        data: itemsToInsert
      });

      const mappedCount = itemsToInsert.filter(item => item.produtoversao_id !== null).length;
      this.logger.log(`Mapped ${mappedCount}/${itemsToInsert.length} products to local inventory`);
    }

    return hasError;
  }

  private async markAsIntegrated(externalId: string, internalId: number, token: string) {
    try {
      await firstValueFrom(this.httpService.post(
        `/orders/${externalId}/confirm`,
        { orderIdStore: internalId.toString() },
        { headers: { Authorization: `Bearer ${token}` } }
      ));
    } catch (error) {
      this.logger.warn(`API confirmation failed for order ${externalId}: ${error.message}`);
    }
  }
}