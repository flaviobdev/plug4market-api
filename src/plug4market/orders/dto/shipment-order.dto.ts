import { IsNotEmpty, IsOptional, IsString } from "class-validator";

export class ShipmentOrderDto {
  @IsString()
  @IsNotEmpty()
  shippingCarrier: string;

  @IsString()
  @IsNotEmpty()
  trackingNumber: string;

  @IsString()
  @IsOptional()
  trackingUrl?: string;
}