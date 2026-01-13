import { IsString, IsEnum, IsUrl, ValidateNested, IsNotEmpty } from 'class-validator';
import { Type } from 'class-transformer';

export enum Plug4MarketOrderStatus {
  CREATED = 'CREATED',
  APPROVED = 'APPROVED',
  INVOICED = 'INVOICED',
  SHIPPED = 'SHIPPED',
  COMPLETED = 'COMPLETED',
  CANCELED = 'CANCELED',
}

class Plug4MarketOrderDataDto {
  @IsEnum(Plug4MarketOrderStatus)
  status: Plug4MarketOrderStatus;

  @IsString()
  @IsNotEmpty()
  orderId: string;

  @IsString()
  @IsNotEmpty()
  storeCnpj: string;
}

export class Plug4MarketWebhookDto {
  @IsString()
  @IsNotEmpty()
  softwareHouseCnpj: string;

  @ValidateNested()
  @Type(() => Plug4MarketOrderDataDto)
  order: Plug4MarketOrderDataDto;

  @IsString()
  webhookName: string;

  @IsString()
  id: string;

  @IsUrl()
  resourceUrl: string;
}