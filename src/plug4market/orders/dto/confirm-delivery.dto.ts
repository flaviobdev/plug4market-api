import { IsISO8601, IsNotEmpty } from "class-validator";

export class ConfirmDeliveryDto {
  @IsISO8601()
  @IsNotEmpty()
  deliveredAt: string;
}