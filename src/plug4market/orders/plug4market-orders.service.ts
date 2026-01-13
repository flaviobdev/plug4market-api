import { HttpService } from "@nestjs/axios";
import { HttpException, HttpStatus, Injectable, Logger, NotFoundException } from "@nestjs/common";
import { TenantService } from "src/prisma/tenants.service";
import { CreateOrderDto } from "./dto/create-order.dto";
import { firstValueFrom } from "rxjs";
import { ListOrdersFilterDto } from "./dto/list-orders.dto";
import { SendInvoiceDto } from "./dto/send-invoice.dto";

@Injectable()

export class Plug4MarketOrdersService {
  private readonly logger = new Logger(Plug4MarketOrdersService.name);

  constructor(
    private readonly httpService: HttpService,
    private readonly tenantService: TenantService,
  ) { }

  public async createOrder(createOrderDto: CreateOrderDto, tenantName: string) {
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

  public async listOrders(listOrdersDto: ListOrdersFilterDto, tenantName: string) {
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
}