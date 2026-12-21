import { Body, Controller, Post, UseGuards } from '@nestjs/common';
import { IsBoolean, IsInt, IsOptional, IsString, Matches, Min } from 'class-validator';
import { TypedHeaders } from '../plug4market/decorators/typed-headers.decorator';
import { TenantHeadersDto } from '../common/dto/headers.dto';
import { AuthTokenGuard } from './guard/auth-token.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { RolesGuard } from '../common/guards/roles.guard';
import { Role } from '../common/enums/role.enum';
import { StoreAdmin } from '../plug4market/store-admin';

class StoreRequest {
  @Matches(/^\d{14}$/)
  cnpj: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  usuarioId?: number;

  @IsOptional()
  @IsString()
  action?: string;

  @IsOptional()
  @IsBoolean()
  active?: boolean;

  @IsOptional()
  @IsBoolean()
  syncStock?: boolean;

  @IsOptional()
  @IsBoolean()
  syncPrice?: boolean;
}

@UseGuards(AuthTokenGuard, RolesGuard)
@Roles(Role.SUPER_ADMIN)
@Controller('auth/plug4market')
export class AuthController {
  constructor(private readonly stores: StoreAdmin) {}

  @Post('create-store')
  create(@Body() body: StoreRequest, @TypedHeaders(TenantHeadersDto) headers: TenantHeadersDto) {
    return this.stores.run(headers.tenantName, body.cnpj, 'create', body.usuarioId);
  }

  @Post('store')
  manage(@Body() body: StoreRequest, @TypedHeaders(TenantHeadersDto) headers: TenantHeadersDto) {
    return this.stores.run(headers.tenantName, body.cnpj, body.action ?? '', body.usuarioId, body);
  }
}
