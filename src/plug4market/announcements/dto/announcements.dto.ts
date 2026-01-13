import { Type } from "class-transformer";
import { IsDate, IsEnum, IsNotEmpty, IsNumber, IsObject, IsString } from "class-validator";

class Announcements {
  @IsString()
  @IsNotEmpty()
  sellerId: string;

  @IsString()
  @IsNotEmpty()
  productId: string;

  @IsString()
  @IsNotEmpty()
  @IsEnum(['CLASSICO', 'PREMIUM'])
  listingType: string;

  @IsString()
  @IsNotEmpty()
  description: string;

  @IsString()
  @IsNotEmpty()
  productName: string;

  @IsNumber()
  @IsNotEmpty()
  price: number;

}

export class AnnouncementsDto {
  @IsNumber()
  @IsNotEmpty()
  saleChannel: number;

  @IsObject()
  @IsNotEmpty()
  @Type(() => Announcements)
  announcements: Announcements;
}