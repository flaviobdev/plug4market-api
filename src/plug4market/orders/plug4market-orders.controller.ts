import { Body, Controller, Get, Post, Query, UseGuards, Param, HttpCode, HttpStatus, Res } from '@nestjs/common';
import { Response } from 'express';
import { AuthTokenGuard } from 'src/auth/guard/auth-token.guard';
import { Roles } from 'src/common/decorators/roles.decorator';
import { Role } from 'src/common/enums/role.enum';
import { PlugMarketAuthGuard } from 'src/common/guards/plug4market-auth.guard';
import { RolesGuard } from 'src/common/guards/roles.guard';
import { Plug4MarketOrdersService } from './plug4market-orders.service';
import { TypedHeaders } from '../decorators/typed-headers.decorator';
import { TenantHeadersDto } from 'src/common/dto/headers.dto';
import { CreateOrderDto } from './dto/create-order.dto';
import { ListOrdersFilterDto } from './dto/list-orders.dto';
import { SendInvoiceDto } from './dto/send-invoice.dto';
import { ShipmentOrderDto } from './dto/shipment-order.dto';
import { ConfirmDeliveryDto } from './dto/confirm-delivery.dto';
import { AssociateOrderItemsDto } from './dto/associate-items.dto';

@UseGuards(AuthTokenGuard, RolesGuard, PlugMarketAuthGuard)
@Roles(Role.USER)
@Controller('plug4market')
export class Plug4MarketOrdersController {

  constructor(
    private readonly plug4marketOrdersService: Plug4MarketOrdersService,
  ) { }

  @Post('orders')
  async createOrder(@Body() createOrderDto: CreateOrderDto, @TypedHeaders(TenantHeadersDto) headers: TenantHeadersDto) {
    return this.plug4marketOrdersService.create(createOrderDto, headers.tenantName);
  }

  @Get('orders')
  async listOrders(@Query() listOrdersDto: ListOrdersFilterDto, @TypedHeaders(TenantHeadersDto) headers: TenantHeadersDto) {
    return this.plug4marketOrdersService.list(listOrdersDto, headers.tenantName);
  }

  @Post('orders/:externalOrderId/invoice')
  async sendInvoiceToMarketplace(@Param('externalOrderId') externalOrderId: string, @Body() sendInvoiceDto: SendInvoiceDto, @TypedHeaders(TenantHeadersDto) headers: TenantHeadersDto,) {
    return this.plug4marketOrdersService.sendInvoiceToMarketplace(externalOrderId, sendInvoiceDto, headers.tenantName,);
  }

  @Post('orders/:externalOrderId/shipment')
  async sendShipmentToMarketplace(@Param('externalOrderId') externalOrderId: string, @Body() shipmentDto: ShipmentOrderDto, @TypedHeaders(TenantHeadersDto) headers: TenantHeadersDto,) {
    return this.plug4marketOrdersService.sendShipmentToMarketplace(externalOrderId, shipmentDto, headers.tenantName,);
  }

  @Post('orders/:externalOrderId/delivered')
  async confirmDelivery(@Param('externalOrderId') externalOrderId: string, @Body() confirmDeliveryDto: ConfirmDeliveryDto, @TypedHeaders(TenantHeadersDto) headers: TenantHeadersDto,) {
    return this.plug4marketOrdersService.confirmDelivery(externalOrderId, confirmDeliveryDto, headers.tenantName,);
  }

  @Get('orders/:externalOrderId/label')
  async getLabel(@Param('externalOrderId') externalOrderId: string, @TypedHeaders(TenantHeadersDto) headers: TenantHeadersDto, @Res() res: Response) {
    const pdfBuffer = await this.plug4marketOrdersService.getLabel(externalOrderId, headers.tenantName);
    
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="etiqueta-${externalOrderId}.pdf"`);
    res.send(pdfBuffer);
  }

  @Post('orders/:externalOrderId/items/associate')
  async associateItems(@Param('externalOrderId') externalOrderId: string,@Body() associateDto: AssociateOrderItemsDto,@TypedHeaders(TenantHeadersDto) headers: TenantHeadersDto) {
    return this.plug4marketOrdersService.associateItems(externalOrderId,associateDto,headers.tenantName,);
  }
}
