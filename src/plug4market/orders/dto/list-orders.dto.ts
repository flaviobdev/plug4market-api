import { IsOptional, IsInt, IsString, IsBoolean, IsNumber, Min, IsEnum, } from 'class-validator';
import { Type, Transform } from 'class-transformer';
import { OrderStatusEnum } from 'src/plug4market/enums/order-status.enums';

export class ListOrdersFilterDto {
  @IsOptional()
  @IsInt()
  @Type(() => Number)
  _page?: number;

  @IsOptional()
  @IsString()
  @Type(() => String)
  @IsEnum(['-createdAt', 'createdAt', '-updatedAt', 'updatedAt'])
  _sort?: string;

  @IsOptional()
  @IsString()
  amount?: string;

  @IsOptional()
  @IsString()
  createdEndDate?: string;

  @IsOptional()
  @IsString()
  createdStartDate?: string;

  @IsOptional()
  @IsString()
  id?: string;

  @IsOptional()
  @IsString()
  integratedStore?: string;

  @IsOptional()
  @IsBoolean()
  itemsError?: boolean;

  @IsOptional()
  @IsString()
  orderIdStore?: string;

  @IsOptional()
  @IsString()
  saleChannelId?: string;

  @IsOptional()
  @IsNumber()
  @Type(() => Number)
  size?: number;

  @IsOptional()
  @Transform(({ value }) => {
    if (Array.isArray(value)) {
      return value.map(v => typeof v === 'string' ? v.trim() : v);
    }

    if (typeof value === 'string') {
      return value.split(',').map(v => v.trim());
    }

    return value;
  })
  @IsEnum(OrderStatusEnum, { each: true })
  status?: OrderStatusEnum[];

  @IsOptional()
  @IsString()
  updatedEndDate?: string;

  @IsOptional()
  @IsString()
  updatedStartDate?: string;

}