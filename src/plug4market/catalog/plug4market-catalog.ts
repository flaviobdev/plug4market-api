import { HttpService } from '@nestjs/axios';
import { Body, Controller, Delete, Get, Post, Put, HttpException, HttpStatus, Injectable, Param, Query, UseGuards } from '@nestjs/common';
import { firstValueFrom } from 'rxjs';
import { AuthTokenGuard } from 'src/auth/guard/auth-token.guard';
import { Roles } from 'src/common/decorators/roles.decorator';
import { TenantHeadersDto } from 'src/common/dto/headers.dto';
import { Role } from 'src/common/enums/role.enum';
import { PlugMarketAuthGuard } from 'src/common/guards/plug4market-auth.guard';
import { RolesGuard } from 'src/common/guards/roles.guard';
import { TenantService } from 'src/prisma/tenants.service';
import { TypedHeaders } from '../decorators/typed-headers.decorator';

/** Consultas do HUB (canais, atributos, categorias) repassadas com o token da loja ativa. */
@Injectable()
export class Plug4MarketCatalogService {
  constructor(private readonly http: HttpService, private readonly tenants: TenantService) { }

  async call(method: 'get' | 'delete' | 'post' | 'put', path: string, tenantName: string, params?: Record<string, any>, data?: any) {
    const prisma = await this.tenants.getTenantClient(tenantName);
    const config = await prisma.plugmarket_loja_config.findFirst({ where: { active: 1 } });
    if (!config || !config.accessToken) {
      throw new HttpException(`Loja ${tenantName} não está integrada ou token inválido.`, HttpStatus.UNAUTHORIZED);
    }
    try {
      const res = await firstValueFrom(this.http.request({
        method, url: path, params, data, headers: { Authorization: `Bearer ${config.accessToken}` },
      }));
      return res.data;
    } catch (error: any) {
      if (error.response) throw new HttpException(error.response.data, error.response.status);
      throw error;
    }
  }

  /** Cria o anúncio no HUB e guarda o announcementId devolvido: PUT/DELETE exigem esse id. */
  async createAnnouncements(body: any, tenantName: string) {
    const data = await this.call('post', '/products/announcements', tenantName, undefined, body);
    const prisma = await this.tenants.getTenantClient(tenantName);
    const itens = Array.isArray(data) ? data : [];
    for (const it of itens) {
      if (!it?.announcementId) continue;
      const origem = (body?.announcements ?? []).find((a: any) => a.sku === it.sku);
      await prisma.plugmarket_announcements.upsert({
        where: { external_id: String(it.announcementId) },
        update: { market_type: it.listingType ?? origem?.listingType ?? '', status: 'ACTIVE' },
        create: {
          product_id: parseInt(origem?.productId, 10) || 0, sku: it.sku ?? origem?.sku ?? '',
          external_id: String(it.announcementId), market_type: it.listingType ?? origem?.listingType ?? '',
          sale_channel: body?.saleChannel ?? 7,
        },
      });
    }
    return data;
  }

  async deleteCustomCategory(id: string, tenantName: string) {
    const data = await this.call('delete', `/custom-categories/${encodeURIComponent(id)}`, tenantName);
    const prisma = await this.tenants.getTenantClient(tenantName);
    await prisma.plugMarketCategory.deleteMany({ where: { uuid_category: id } });
    return data ?? { statusCode: 200, message: 'Categoria excluída' };
  }
}

@UseGuards(AuthTokenGuard, RolesGuard, PlugMarketAuthGuard)
@Roles(Role.USER)
@Controller('plug4market')
export class Plug4MarketCatalogController {
  constructor(private readonly svc: Plug4MarketCatalogService) { }

  @Get('sales-channels')
  salesChannels(@TypedHeaders(TenantHeadersDto) h: TenantHeadersDto) {
    return this.svc.call('get', '/sales-channels', h.tenantName);
  }

  @Get('attributes')
  attributes(@Query() q: Record<string, any>, @TypedHeaders(TenantHeadersDto) h: TenantHeadersDto) {
    return this.svc.call('get', '/attributes', h.tenantName, q);
  }

  @Get('custom-categories')
  customCategories(@TypedHeaders(TenantHeadersDto) h: TenantHeadersDto) {
    return this.svc.call('get', '/custom-categories', h.tenantName);
  }

  @Get('custom-categories/:parentId')
  customCategoryChildren(@Param('parentId') parentId: string, @TypedHeaders(TenantHeadersDto) h: TenantHeadersDto) {
    return this.svc.call('get', `/custom-categories/${encodeURIComponent(parentId)}`, h.tenantName);
  }

  @Delete('custom-categories/:id')
  deleteCustomCategory(@Param('id') id: string, @TypedHeaders(TenantHeadersDto) h: TenantHeadersDto) {
    return this.svc.deleteCustomCategory(id, h.tenantName);
  }

  @Get('marketplace-categories/:saleChannelId/:parentId')
  marketplaceChildren(@Param('saleChannelId') ch: string, @Param('parentId') parentId: string, @TypedHeaders(TenantHeadersDto) h: TenantHeadersDto) {
    return this.svc.call('get', `/categories/${encodeURIComponent(ch)}/childrens/${encodeURIComponent(parentId)}`, h.tenantName);
  }

  @Get('marketplace-categories/:saleChannelId/technical-sheet/:categoryId')
  technicalSheet(@Param('saleChannelId') ch: string, @Param('categoryId') cat: string, @TypedHeaders(TenantHeadersDto) h: TenantHeadersDto) {
    return this.svc.call('get', `/categories/${encodeURIComponent(ch)}/technicalSheet/${encodeURIComponent(cat)}`, h.tenantName);
  }
}

@UseGuards(AuthTokenGuard, RolesGuard, PlugMarketAuthGuard)
@Roles(Role.USER)
@Controller('plug4market')
export class Plug4MarketOrderCancelController {
  constructor(private readonly svc: Plug4MarketCatalogService) { }

  @Post('orders/:orderId/cancel/:saleChannel')
  cancel(@Param('orderId') orderId: string, @Param('saleChannel') ch: string, @TypedHeaders(TenantHeadersDto) h: TenantHeadersDto) {
    return this.svc.call('post', `/orders/${encodeURIComponent(orderId)}/cancel/${encodeURIComponent(ch)}`, h.tenantName);
  }
}

/** Imagens e anúncios (Mercado Livre, canal 7): o corpo segue a documentação e é repassado como veio. */
@UseGuards(AuthTokenGuard, RolesGuard, PlugMarketAuthGuard)
@Roles(Role.USER)
@Controller('plug4market')
export class Plug4MarketAnnouncementsPassController {
  constructor(private readonly svc: Plug4MarketCatalogService) { }

  @Post('products/announcements')
  announcements(@Body() body: any, @TypedHeaders(TenantHeadersDto) h: TenantHeadersDto) {
    return this.svc.createAnnouncements(body, h.tenantName);
  }

  @Put('products/:sku/announcements')
  updateAnnouncement(@Param('sku') sku: string, @Body() body: any, @TypedHeaders(TenantHeadersDto) h: TenantHeadersDto) {
    return this.svc.call('put', `/products/${encodeURIComponent(sku)}/announcements`, h.tenantName, undefined, body);
  }

  @Delete('products/:sku/announcements')
  deleteAnnouncement(@Param('sku') sku: string, @Body() body: any, @TypedHeaders(TenantHeadersDto) h: TenantHeadersDto) {
    return this.svc.call('delete', `/products/${encodeURIComponent(sku)}/announcements`, h.tenantName, undefined, body);
  }

  @Post('products/:sku/images')
  image(@Param('sku') sku: string, @Body() body: any, @TypedHeaders(TenantHeadersDto) h: TenantHeadersDto) {
    if (!body?.base64Image) throw new HttpException('base64Image é obrigatório.', HttpStatus.BAD_REQUEST);
    const { base64Image, position } = body;
    return this.svc.call('post', `/products/${encodeURIComponent(sku)}/images`, h.tenantName, undefined,
      position === undefined ? { base64Image } : { base64Image, position });
  }
}
