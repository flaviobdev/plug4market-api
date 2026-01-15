import { Type } from 'class-transformer';
import { IsArray, IsNotEmpty, IsString, ValidateNested, IsNumber } from 'class-validator';

export class AssociateItemDto {
  @IsNumber()
  @IsNotEmpty()
  index: number;

  @IsString()
  @IsNotEmpty()
  sku: string;
}

export class AssociateOrderItemsDto {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => AssociateItemDto)
  orderItems: AssociateItemDto[];
}
