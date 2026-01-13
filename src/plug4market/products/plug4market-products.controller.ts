import { Body, Controller, Delete, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { AuthTokenGuard } from 'src/auth/guard/auth-token.guard';
import { Roles } from 'src/common/decorators/roles.decorator';
import { Role } from 'src/common/enums/role.enum';
import { PlugMarketAuthGuard } from 'src/common/guards/plug4market-auth.guard';
import { RolesGuard } from 'src/common/guards/roles.guard';
import { Plug4MarketProductsService } from './plug4market-products.service';
import { TypedHeaders } from '../decorators/typed-headers.decorator';
import { TenantHeadersDto } from 'src/common/dto/headers.dto';
import { CreateProductDto } from './dto/create-product.dto';
import { ListProductsDto } from './dto/list-products.dto';
import { UpdateProductDto } from './dto/update-product.dto';
import { SkuDto } from './dto/sku.dto';

@UseGuards(AuthTokenGuard, RolesGuard, PlugMarketAuthGuard)
@Roles(Role.USER)
@Controller('plug4market')
export class Plug4MarketProductsController {

  constructor(
    private readonly plug4marketProductsService: Plug4MarketProductsService,
  ) { }

  @Get('products')
  async getProducts(@Query() listProductsDto: ListProductsDto, @TypedHeaders(TenantHeadersDto) headers: TenantHeadersDto) {
    return this.plug4marketProductsService.listAllProducts(listProductsDto, headers.tenantName);
  }

  @Post('products')
  async createProduct(@Body() createProductDto: CreateProductDto, @TypedHeaders(TenantHeadersDto) headers: TenantHeadersDto) {
    return this.plug4marketProductsService.create(createProductDto, headers.tenantName);
  }

  @Patch('products/:sku')
  async updateProduct(@Body() updateProductDto: UpdateProductDto, @Param() skuDto: SkuDto, @TypedHeaders(TenantHeadersDto) headers: TenantHeadersDto) {
    return this.plug4marketProductsService.update(updateProductDto, skuDto, headers.tenantName);
  }

  @Delete('products/:sku')
  async deleteProduct(@Param() deleteProductDto: SkuDto, @TypedHeaders(TenantHeadersDto) headers: TenantHeadersDto) {
    return this.plug4marketProductsService.delete(deleteProductDto, headers.tenantName);
  }

}
