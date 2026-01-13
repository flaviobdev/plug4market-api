import { Body, Controller, Get, Post, Query, UseGuards, Param, HttpCode, HttpStatus } from '@nestjs/common';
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

@UseGuards(AuthTokenGuard, RolesGuard, PlugMarketAuthGuard)
@Roles(Role.USER)
@Controller('plug4market')
export class Plug4MarketOrdersController {

  constructor(
    private readonly plug4marketOrdersService: Plug4MarketOrdersService,
  ) { }

  @Post('orders')
  async createOrder(@Body() createOrderDto: CreateOrderDto, @TypedHeaders(TenantHeadersDto) headers: TenantHeadersDto) {
    return this.plug4marketOrdersService.createOrder(createOrderDto, headers.tenantName);
  }

  @Get('orders')
  async listOrders(@Query() listOrdersDto: ListOrdersFilterDto, @TypedHeaders(TenantHeadersDto) headers: TenantHeadersDto) {
    return this.plug4marketOrdersService.listOrders(listOrdersDto, headers.tenantName);
  }

  @Post('orders/:externalOrderId/invoice')
  async sendInvoiceToMarketplace(@Param('externalOrderId') externalOrderId: string, @Body() sendInvoiceDto: SendInvoiceDto, @TypedHeaders(TenantHeadersDto) headers: TenantHeadersDto,) {
    return this.plug4marketOrdersService.sendInvoiceToMarketplace(externalOrderId, sendInvoiceDto, headers.tenantName,);
  }
}
