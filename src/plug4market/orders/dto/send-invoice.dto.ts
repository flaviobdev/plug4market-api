import { IsString, IsNotEmpty, IsDateString, Length } from 'class-validator';

export class SendInvoiceDto {
  @IsString()
  @IsNotEmpty()
  @Length(44, 44, { message: 'A chave de acesso deve ter exatamente 44 dígitos' })
  nfeAccessKey: string;

  @IsDateString()
  @IsNotEmpty()
  nfeDate: string;

  @IsString()
  @IsNotEmpty()
  nfeNumber: string;

  @IsString()
  @IsNotEmpty()
  nfeSerialNumber: string;

  @IsString()
  @IsNotEmpty()
  xml: string;
}
