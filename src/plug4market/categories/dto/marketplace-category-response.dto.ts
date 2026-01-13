import { IsNumber, IsString } from "class-validator";
import { Type } from "class-transformer";

export class MarketplaceCategoryResponseDto {
  @IsNumber()
  @Type(() => Number)
  saleChannelId: number;
}