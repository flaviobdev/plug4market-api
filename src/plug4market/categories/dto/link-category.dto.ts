import { Type } from "class-transformer";
import { IsArray, IsNotEmpty, IsNumber, IsString, ValidateNested } from "class-validator";

class Categories {
  @IsString()
  @IsNotEmpty()
  alternativeId: string;
}
export class LinkCategoryDto {
  @IsArray()
  @IsNotEmpty()
  @ValidateNested({ each: true })
  @Type(() => Categories)
  categories: Categories[];

  @IsNumber()
  @Type(() => Number)
  @IsNotEmpty()
  saleChannel: number;

  @IsString()
  @IsNotEmpty()
  saleChannelCategoryId: string;

}