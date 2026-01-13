import { Body, Controller, Get, Param, Post, UseGuards } from "@nestjs/common";
import { AuthTokenGuard } from "src/auth/guard/auth-token.guard";
import { Roles } from "src/common/decorators/roles.decorator";
import { Role } from "src/common/enums/role.enum";
import { PlugMarketAuthGuard } from "src/common/guards/plug4market-auth.guard";
import { RolesGuard } from "src/common/guards/roles.guard";
import { Plug4MarketCategoriesService } from "./plug4market-categories.service";
import { TypedHeaders } from "../decorators/typed-headers.decorator";
import { TenantHeadersDto } from "src/common/dto/headers.dto";
import { CreateCustomCategoryDto } from "./dto/custom-category.dto";
import { MarketplaceCategoryResponseDto } from "./dto/marketplace-category-response.dto";
import { LinkCategoryDto } from "./dto/link-category.dto";

@UseGuards(AuthTokenGuard, RolesGuard, PlugMarketAuthGuard)
@Roles(Role.USER)
@Controller('plug4market')
export class Plug4MarketCategoriesController {

  constructor(
    private readonly plug4marketCategoriesService: Plug4MarketCategoriesService,
  ) { }

  @Post('custom-categories')
  async createCategory(@Body() createCustomCategoryDto: CreateCustomCategoryDto, @TypedHeaders(TenantHeadersDto) headers: TenantHeadersDto) {
    return this.plug4marketCategoriesService.createCategory(createCustomCategoryDto, headers.tenantName);
  }

  @Get('marketplace-categories/:saleChannelId')
  async consultCategoriesFromMarketplace(@Param() marketplaceCategoryResponseDto: MarketplaceCategoryResponseDto, @TypedHeaders(TenantHeadersDto) headers: TenantHeadersDto) {
    return this.plug4marketCategoriesService.consultCategoriesFromMarketplace(marketplaceCategoryResponseDto, headers.tenantName);
  }

  @Post('link-categories')
  async linkCategory(@Body() linkCategoryDto: LinkCategoryDto, @TypedHeaders(TenantHeadersDto) headers: TenantHeadersDto) {
    return this.plug4marketCategoriesService.linkCategory(linkCategoryDto, headers.tenantName);
  }

}