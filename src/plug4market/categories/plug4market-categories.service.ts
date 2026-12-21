import { HttpService } from "@nestjs/axios";
import { HttpException, HttpStatus, Injectable, Logger } from "@nestjs/common";
import { TenantService } from "src/prisma/tenants.service";
import { CreateCustomCategoryDto } from "./dto/custom-category.dto";
import { firstValueFrom } from "rxjs";
import { MarketplaceCategoryResponseDto } from "./dto/marketplace-category-response.dto";
import { LinkCategoryDto } from "./dto/link-category.dto";

@Injectable()

export class Plug4MarketCategoriesService {
  private readonly logger = new Logger(Plug4MarketCategoriesService.name);

  constructor(
    private readonly httpService: HttpService,
    private readonly tenantService: TenantService,
  ) { }

  public async createCategory(createCustomCategoryDto: CreateCustomCategoryDto, tenantName: string) {
    this.logger.log('Iniciando criação de categoria no Plug4Market');
    const prisma = await this.tenantService.getTenantClient(tenantName);

    const config = await prisma.plugmarket_loja_config.findFirst({
      where: { active: 1 }
    });

    let savedCategory;

    try {

      savedCategory = await prisma.plugMarketCategory.create({
        data: {
          name: createCustomCategoryDto.name,
          parent_id: createCustomCategoryDto.fatherAlternativeId ? parseInt(createCustomCategoryDto.fatherAlternativeId) : null,
          plug4market_synced: false,
        }
      })
    } catch (error) {
      console.log(error);
      this.logger.error(
        'Erro ao registrar categoria no Banco de Dados',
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

    if (savedCategory) {

      const apiPayload = {
        name: createCustomCategoryDto.name,
        alternativeId: savedCategory.id.toString(),
        ...(createCustomCategoryDto.fatherAlternativeId ? { fatherAlternativeId: createCustomCategoryDto.fatherAlternativeId } : {}),
      }

      try {

        const response = await firstValueFrom(
          this.httpService.post('/custom-categories', apiPayload, {
            headers: {
              Authorization: `Bearer ${config!.accessToken}`,
            },
          }),
        );

        if (response.status === 201) {

          await prisma.plugMarketCategory.update({
            where: { id: savedCategory.id },
            data: { plug4market_synced: true, uuid_category: response.data?.id ?? '' },
          });

          return {
            statusCode: 201,
            message: 'Categoria criada com sucesso',
            data: apiPayload,
          };
        }
      } catch (error) {
        console.log(error);
        this.logger.error(
          'Erro ao registrar categoria no Plug4Market',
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
  }

  public async consultCategoriesFromMarketplace(marketplaceCategoryResponseDto: MarketplaceCategoryResponseDto, tenantName: string) {
    this.logger.log('Iniciando consulta de categorias no Plug4Market');

    const prisma = await this.tenantService.getTenantClient(tenantName);

    const config = await prisma.plugmarket_loja_config.findFirst({
      where: { active: 1 }
    });

    if (!config || !config.accessToken) {
      throw new HttpException(`Loja ${tenantName} não está integrada ou token inválido.`, HttpStatus.UNAUTHORIZED);
    }

    try {
      const response = await firstValueFrom(
        this.httpService.get(`/categories/${marketplaceCategoryResponseDto!.saleChannelId}`, {
          headers: {
            Authorization: `Bearer ${config.accessToken}`,
          },
        }),
      );

      this.logger.log(`Plug4Market Response Status: ${response.status}`);

      const { data } = response;

      return data;
    } catch (error) {
      console.log(error);
      this.logger.error(
        'Erro ao consultar categorias no Plug4Market',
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

  public async linkCategory(linkCategoryDto: LinkCategoryDto, tenantName: string) {
    this.logger.log('Iniciando linkagem de categoria no Plug4Market');
    // ... code ...
    const prisma = await this.tenantService.getTenantClient(tenantName);

    const config = await prisma.plugmarket_loja_config.findFirst({
      where: { active: 1 }
    });

    if (!config || !config.accessToken) {
      throw new HttpException(`Loja ${tenantName} não está integrada ou token inválido.`, HttpStatus.UNAUTHORIZED);
    }


    try {
      const response = await firstValueFrom(
        this.httpService.post(`/custom-categories/sale-channel/`, linkCategoryDto, {
          headers: {
            Authorization: `Bearer ${config.accessToken}`,
          },
        }),
      );

      this.logger.log(`Plug4Market Response Status: ${response.status}`);

      if (response.status === 201 || response.status === 200) {

        for (const category of linkCategoryDto.categories) {
          const categoryId = parseInt(category.alternativeId);
          if (!isNaN(categoryId)) {
            const localCategory = await prisma.plugMarketCategory.findUnique({
              where: { id: categoryId }
            });

            if (localCategory) {
              await prisma.plugmarket_category_mappings.create({
                data: {
                  category_id: localCategory.id,
                  channel_id: linkCategoryDto.saleChannel,
                  external_category_id: linkCategoryDto.saleChannelCategoryId,
                }
              });
            }
          }
        }

        return {
          statusCode: 201,
          message: 'Categoria vinculada com sucesso'
        };
      }
    } catch (error) {
      console.log(error);
      this.logger.error(
        'Erro ao linkar categoria no Plug4Market',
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
}