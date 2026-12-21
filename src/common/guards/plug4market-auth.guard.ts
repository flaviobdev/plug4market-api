// guards/plug4market-auth.guard.ts
import { CanActivate, ExecutionContext, Injectable, UnauthorizedException, HttpException, HttpStatus } from '@nestjs/common';
import { TenantService } from '../../prisma/tenants.service';

@Injectable()
export class PlugMarketAuthGuard implements CanActivate {
  constructor(private readonly tenantService: TenantService) { }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const tenantName = request.headers['x-tenant-name'];

    if (!tenantName) {
      throw new UnauthorizedException('Tenant não informado no cabeçalho.');
    }

    const prisma = await this.tenantService.getTenantClient(tenantName);

    const stores = await prisma.plugmarket_loja_config.findMany({
      take: 2,
      where: { active: 1 }
    });

    const config = stores[0];
    if (stores.length !== 1 || !config?.accessToken || !config.token_api ||
        request.headers.authorization !== 'Bearer ' + config.token_api) {
      throw new HttpException(`Loja ${tenantName} não integrada ou token inválido.`, HttpStatus.UNAUTHORIZED);
    }

    request['tenantPrisma'] = prisma;
    request['plugConfig'] = config;

    return true;
  }
}