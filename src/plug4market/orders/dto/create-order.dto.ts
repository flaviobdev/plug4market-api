import { Type } from "class-transformer";
import { IsNotEmpty, IsNumber, IsString, IsBoolean, IsArray, ValidateNested } from "class-validator";

class Billing {
  @IsString()
  @IsNotEmpty()
  readonly name: string;

  @IsString()
  @IsNotEmpty()
  readonly email: string;

  @IsString()
  @IsNotEmpty()
  readonly documentId: string;

  @IsString()
  @IsNotEmpty()
  readonly street: string;

  @IsString()
  @IsNotEmpty()
  readonly streetNumber: string;

  @IsString()
  @IsNotEmpty()
  readonly streetComplement: string;

  @IsString()
  @IsNotEmpty()
  readonly district: string;

  @IsString()
  @IsNotEmpty()
  readonly city: string;

  @IsString()
  @IsNotEmpty()
  readonly state: string;

  @IsString()
  @IsNotEmpty()
  readonly zipCode: string;

  @IsString()
  @IsNotEmpty()
  readonly country: string;

  @IsString()
  @IsNotEmpty()
  readonly phone: string;

  @IsString()
  @IsNotEmpty()
  readonly ibge: string;

  @IsBoolean()
  @IsNotEmpty()
  readonly taxPayer: boolean;
}

class OrderItems {
  @IsString()
  @IsNotEmpty()
  readonly sku: string;

  @IsNotEmpty()
  @IsNumber()
  readonly quantity: number;
}

class Shipping {
  @IsString()
  @IsNotEmpty()
  readonly recipientName: string;

  @IsString()
  @IsNotEmpty()
  readonly street: string;

  @IsString()
  @IsNotEmpty()
  readonly streetNumber: string;

  @IsString()
  @IsNotEmpty()
  readonly streetComplement: string;

  @IsString()
  @IsNotEmpty()
  readonly district: string;

  @IsString()
  @IsNotEmpty()
  readonly city: string;

  @IsString()
  @IsNotEmpty()
  readonly state: string;

  @IsString()
  @IsNotEmpty()
  readonly zipCode: string;

  @IsString()
  @IsNotEmpty()
  readonly country: string;

  @IsString()
  @IsNotEmpty()
  readonly phone: string;

  @IsString()
  @IsNotEmpty()
  readonly ibge: string;
}

export class CreateOrderDto {

  @IsNotEmpty()
  @ValidateNested()
  @Type(() => Billing)
  readonly billing: Billing;

  @IsNotEmpty()
  @IsNumber()
  readonly interest: number;

  @IsNotEmpty()
  @IsNumber()
  readonly marketplace: number;

  @IsNotEmpty()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => OrderItems)
  readonly orderItems: OrderItems[];

  @IsNotEmpty()
  @ValidateNested()
  @Type(() => Shipping)
  readonly shipping: Shipping;

  @IsString()
  @IsNotEmpty()
  readonly paymentName: string;

  @IsNumber()
  @IsNotEmpty()
  readonly shippingCost: number;

  @IsString()
  @IsNotEmpty()
  readonly shippingName: string;

  @IsNumber()
  @IsNotEmpty()
  readonly status: number;

  @IsNumber()
  @IsNotEmpty()
  readonly totalCommission: number;

  @IsString()
  @IsNotEmpty()
  readonly typeBilling: string;
}