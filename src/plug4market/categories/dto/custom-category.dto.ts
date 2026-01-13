import { IsNotEmpty, IsOptional, IsString } from "class-validator";

export class CreateCustomCategoryDto {
  @IsString()
  @IsNotEmpty()
  name: string;

  @IsString()
  @IsOptional()
  fatherAlternativeId?: string;
}