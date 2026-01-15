import { HttpService } from "@nestjs/axios";
import { HttpException, HttpStatus, Injectable, Logger, NotFoundException } from "@nestjs/common";
import { TenantService } from "src/prisma/tenants.service";
import { CreateOrderDto } from "./dto/create-order.dto";
import { firstValueFrom } from "rxjs";
import { ListOrdersFilterDto } from "./dto/list-orders.dto";
import { SendInvoiceDto } from "./dto/send-invoice.dto";
import { ShipmentOrderDto } from "./dto/shipment-order.dto";
import { ConfirmDeliveryDto } from "./dto/confirm-delivery.dto";
import { AssociateOrderItemsDto } from "./dto/associate-items.dto";
import { plugmarket_orders_has_integration_error } from "@prisma/client";

@Injectable()

export class Plug4MarketOrdersService {
  private readonly logger = new Logger(Plug4MarketOrdersService.name);

  constructor(
    private readonly httpService: HttpService,
    private readonly tenantService: TenantService,
  ) { }

  public async create(createOrderDto: CreateOrderDto, tenantName: string) {
    this.logger.log('Iniciando criação de pedido no Plug4Market');

    const prisma = await this.tenantService.getTenantClient(tenantName);

    const config = await prisma.plugmarket_loja_config.findFirst({
      where: { active: 1 }
    });

    if (!config || !config.accessToken) {
      throw new HttpException(`Loja ${tenantName} não está integrada ou token inválido.`, HttpStatus.UNAUTHORIZED);
    }

    try {
      const response = await firstValueFrom(
        this.httpService.post('/orders/new/sandbox', createOrderDto, {
          headers: {
            Authorization: `Bearer ${config.accessToken}`,
          },
        }),
      );

      this.logger.log(`Plug4Market Response Status: ${response.status}`);

      const data = response.data;

      if (data.error_status) {
        throw new HttpException(data.error_message, data.error_status);
      }

      const success = {
        sku: createOrderDto.orderItems[0].sku,
        statusCode: HttpStatus.CREATED,
        message: 'Pedido criado com sucesso',
      };

      return success;
    } catch (error) {
      console.log(error);
      this.logger.error(
        'Erro ao criar pedido no Plug4Market',
        error?.response?.data || error.message,
      );

      if (error.response) {
        throw new HttpException(
          error.response.data,
          error.response.status,
        );
      }
      throw error;
    }
  }

  public async list(listOrdersDto: ListOrdersFilterDto, tenantName: string) {
    this.logger.log('Iniciando listagem de pedidos no Plug4Market');

    const prisma = await this.tenantService.getTenantClient(tenantName);

    const config = await prisma.plugmarket_loja_config.findFirst({
      where: { active: 1 }
    });

    if (!config || !config.accessToken) {
      throw new HttpException(`Loja ${tenantName} não está integrada ou token inválido.`, HttpStatus.UNAUTHORIZED);
    }

    try {
      const response = await firstValueFrom(
        this.httpService.get('/orders', {
          headers: {
            Authorization: `Bearer ${config.accessToken}`,
          },
          params: listOrdersDto,
        }),
      );

      this.logger.log(`Plug4Market Response Status: ${response.status}`);

      const { data } = response;

      return data;
    } catch (error) {
      console.log(error);
      this.logger.error(
        'Erro ao listar pedidos no Plug4Market',
        error?.response?.data || error.message,
      );

      if (error.response) {
        throw new HttpException(
          error.response.data,
          error.response.status,
        );
      }
      throw error;
    }
  }

  async sendInvoiceToMarketplace(
    externalOrderId: string,
    sendInvoiceDto: SendInvoiceDto,
    tenantName: string,
  ) {
    this.logger.log(
      `Iniciando envio de NFe para pedido ${externalOrderId} no Plug4Market`,
    );

    const prisma = await this.tenantService.getTenantClient(tenantName);

    const order = await prisma.plugmarket_orders.findFirst({
      where: {
        external_id: externalOrderId,
      },
    });

    if (!order) {
      this.logger.error(`Pedido ${externalOrderId} não encontrado no banco`);
      throw new NotFoundException(
        `Pedido com ID externo ${externalOrderId} não encontrado`,
      );
    }

    this.logger.debug(
      `Pedido encontrado: ID=${order.id}`,
    );

    const config = await prisma.plugmarket_loja_config.findFirst({
      where: { active: 1 }
    });

    this.logger.debug(`Token de acesso recuperado para ${tenantName}`);
    const payload = {
      nfeAccessKey: sendInvoiceDto.nfeAccessKey,
      nfeDate: sendInvoiceDto.nfeDate,
      nfeNumber: sendInvoiceDto.nfeNumber,
      nfeSerialNumber: sendInvoiceDto.nfeSerialNumber,
      xml: sendInvoiceDto.xml,
    };

    this.logger.debug(
      `Payload preparado: ${JSON.stringify({
        nfeNumber: payload.nfeNumber,
        nfeAccessKey: payload.nfeAccessKey,
      })}`,
    );

    // 4. Fazer requisição POST para o Plug4Market
    try {
      const response = await firstValueFrom(
        this.httpService.post(
          `/orders/${externalOrderId}/invoice`,
          payload,
          {
            headers: {
              Authorization: `Bearer ${config!.accessToken}`,
              'Content-Type': 'application/json',
            },
          },
        ),
      );

      this.logger.log(
        `NFe enviada com sucesso para o Plug4Market. Status: ${response.status}`,
      );

      await this.updateOrderInvoiceStatus(order.id, {
        invoice_key: sendInvoiceDto.nfeAccessKey,
        invoice_number: sendInvoiceDto.nfeNumber,
        invoice_series: sendInvoiceDto.nfeSerialNumber,
        invoice_date: new Date(sendInvoiceDto.nfeDate),
        invoice_xml: sendInvoiceDto.xml,
      }, tenantName);

      return {
        success: true,
        message: 'Nota fiscal enviada com sucesso ao marketplace',
        externalOrderId,
        nfeNumber: sendInvoiceDto.nfeNumber,
        marketplaceResponse: response.data,
        statusCode: response.status,
      };
    } catch (error) {
      this.logger.error(
        `Erro ao enviar NFe para o Plug4Market: ${error.message}`,
        error.stack,
      );

      // Tratar erros específicos da API
      if (error.response) {
        const { status, data } = error.response;
        this.logger.error(
          `Resposta de erro do Plug4Market: ${JSON.stringify(data)}`,
        );

        throw new HttpException(
          {
            message: 'Erro ao enviar NFe para o marketplace',
            marketplaceError: data,
            externalOrderId,
          },
          status,
        );
      }

      throw new HttpException(
        {
          message: 'Erro de comunicação com o marketplace',
          error: error.message,
          externalOrderId,
        },
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  private async updateOrderInvoiceStatus(
    orderId: number,
    invoiceData: {
      invoice_key: string;
      invoice_number: string;
      invoice_series: string;
      invoice_date: Date;
      invoice_xml: string;
    },
    tenantName: string,
  ) {
    this.logger.debug(`Atualizando status de NFe para pedido ID: ${orderId}`);

    const prisma = await this.tenantService.getTenantClient(tenantName);

    try {
      await prisma.plugmarket_orders.update({
        where: { id: orderId },
        data: invoiceData,
      });

      this.logger.log(`Status de NFe atualizado com sucesso para pedido ${orderId}`);
    } catch (error) {
      this.logger.warn(
        `Erro ao atualizar status de NFe (não crítico): ${error.message}`,
      );
    }
  }

  public async sendShipmentToMarketplace(externalOrderId: string, shipmentDto: ShipmentOrderDto, tenantName: string) {
    this.logger.log(
      `Iniciando envio de envio de encomenda para pedido ${externalOrderId} no Plug4Market`,
    );

    const prisma = await this.tenantService.getTenantClient(tenantName);

    const config = await prisma.plugmarket_loja_config.findFirst({
      where: { active: 1 }
    });

    try {
      const response = await firstValueFrom(
        this.httpService.post(`/orders/${externalOrderId}/shipment`, shipmentDto, {
          headers: {
            Authorization: `Bearer ${config!.accessToken}`,
            'Content-Type': 'application/json',
          },
        }),
      );

      this.logger.log(`Envio de encomenda para o Plug4Market. Status: ${response.status}`);

      return response.data;
    } catch (error) {
      console.log(error);
      this.logger.error(
        'Erro ao enviar envio de encomenda para o Plug4Market',
        error?.response?.data || error.message,
      );

      if (error.response) {
        throw new HttpException(
          error.response.data,
          error.response.status,
        );
      }
      throw error;
    }
  }

  public async confirmDelivery(externalOrderId: string, confirmDeliveryDto: ConfirmDeliveryDto, tenantName: string) {
    this.logger.log(
      `Iniciando confirmação de entrega para pedido ${externalOrderId} no Plug4Market`,
    );

    const prisma = await this.tenantService.getTenantClient(tenantName);

    const config = await prisma.plugmarket_loja_config.findFirst({
      where: { active: 1 }
    });
    try {
      const response = await firstValueFrom(
        this.httpService.post(`/orders/${externalOrderId}/delivered`, confirmDeliveryDto, {
          headers: {
            Authorization: `Bearer ${config!.accessToken}`,
            'Content-Type': 'application/json',
          },
        }),
      );

      this.logger.log(`Confirmação de entrega para o Plug4Market. Status: ${response.status}`);

      return response.data;
    } catch (error) {
      console.log(error);
      this.logger.error(
        'Erro ao confirmar entrega para o Plug4Market',
        error?.response?.data || error.message,
      );

      if (error.response) {
        throw new HttpException(
          error.response.data,
          error.response.status,
        );
      }
      throw error;
    }
  }

  public async getLabel(externalOrderId: string, tenantName: string) {
    this.logger.log(
      `Iniciando busca de etiqueta para pedido ${externalOrderId} no Plug4Market`,
    );

    const prisma = await this.tenantService.getTenantClient(tenantName);

    const config = await prisma.plugmarket_loja_config.findFirst({
      where: { active: 1 }
    });

    try {
      const response = await firstValueFrom(
        this.httpService.get(`/orders/${externalOrderId}/label`, {
          headers: {
            Authorization: `Bearer ${config!.accessToken}`,
            'Accept': 'application/pdf',
          },
          responseType: 'arraybuffer',
        }),
      );

      this.logger.log(`Busca de etiqueta para o Plug4Market. Status: ${response.status}`);

      return response.data;
    } catch (error) {
      console.log(error);
      this.logger.error(
        'Erro ao buscar etiqueta para o Plug4Market',
        error?.response?.data || error.message,
      );

      if (error.response) {
        throw new HttpException(
          error.response.data,
          error.response.status,
        );
      }
      throw error;
    }
  }

  public async associateItems(externalOrderId: string, dto: AssociateOrderItemsDto, tenantName: string) {
    this.logger.log(
      `Iniciando associação manual de itens para pedido ${externalOrderId}`,
    );

    const prisma = await this.tenantService.getTenantClient(tenantName);

    const config = await prisma.plugmarket_loja_config.findFirst({
      where: { active: 1 }
    });

    if (!config || !config.accessToken) {
      throw new HttpException(
        `Loja ${tenantName} não está integrada ou token inválido.`,
        HttpStatus.UNAUTHORIZED,
      );
    }

    const order = await prisma.plugmarket_orders.findFirst({
      where: { external_id: externalOrderId },
    });

    if (!order) {
      this.logger.error(`Pedido ${externalOrderId} não encontrado no banco`);
      throw new NotFoundException(
        `Pedido com ID externo ${externalOrderId} não encontrado`,
      );
    }

    try {
      const response = await firstValueFrom(
        this.httpService.post(
          `/orders/${externalOrderId}/associate-items`,
          { orderItems: dto.orderItems },
          {
            headers: {
              Authorization: `Bearer ${config.accessToken}`,
              'Content-Type': 'application/json',
            },
          },
        ),
      );

      this.logger.log(
        `Itens enviados para API Plug4Market. Status: ${response.status}`,
      );

      // Buscar todos os itens do pedido para mapear por index
      const allItems = await prisma.plugmarket_order_items.findMany({
        where: { order_id: order.id },
        orderBy: { id: 'asc' },
      });

      for (const item of dto.orderItems) {
        const skuSemPrefixo = item.sku.replace(/^SKU-/, '');

        const produtoVersao = await prisma.produtoversao.findFirst({
          where: { codigo: skuSemPrefixo },
          select: { id: true },
        });

        if (!produtoVersao) {
          this.logger.warn(
            `Produto não encontrado para SKU: ${item.sku} (buscado: ${skuSemPrefixo})`,
          );
          continue;
        }

        // Usar o index para identificar qual item atualizar
        const targetItem = allItems[item.index];
        if (!targetItem) {
          this.logger.warn(
            `Item com index ${item.index} não encontrado`,
          );
          continue;
        }

        await prisma.plugmarket_order_items.update({
          where: {
            id: targetItem.id,
          },
          data: {
            produtoversao_id: produtoVersao.id,
            sku: item.sku,
          },
        });

        this.logger.log(
          `Item index ${item.index} (ID: ${targetItem.id}) associado ao produto ${produtoVersao.id}`,
        );
      }

      const remainingErrors = await prisma.plugmarket_order_items.count({
        where: {
          order_id: order.id,
          produtoversao_id: null,
        },
      });

      if (remainingErrors === 0) {
        await prisma.plugmarket_orders.update({
          where: { id: order.id },
          data: { has_integration_error: plugmarket_orders_has_integration_error.false },
        });
        this.logger.log(
          `Todos os itens do pedido ${externalOrderId} foram associados. Flag de erro removida.`,
        );
      }

      return {
        success: true,
        message: 'Itens associados com sucesso',
        externalOrderId,
        itemsProcessed: dto.orderItems.length,
        remainingErrors,
        apiResponse: response.data,
      };
    } catch (error) {
      this.logger.error(
        `Erro ao associar itens do pedido ${externalOrderId}: ${error.message}`,
        error.stack,
      );

      if (error.response) {
        const { status, data } = error.response;
        this.logger.error(
          `Resposta de erro do Plug4Market: ${JSON.stringify(data)}`,
        );

        throw new HttpException(
          {
            message: 'Erro ao associar itens no marketplace',
            marketplaceError: data,
            externalOrderId,
          },
          status,
        );
      }

      throw new HttpException(
        {
          message: 'Erro de comunicação com o marketplace',
          error: error.message,
          externalOrderId,
        },
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }
}