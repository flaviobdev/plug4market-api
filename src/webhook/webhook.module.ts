import { Module } from '@nestjs/common';
import { WebhookController } from './webhook.controller';
import { WebhookService } from './webhook.service';
import { PrismaModule } from 'src/prisma/prisma.module';
import { HttpModule } from '@nestjs/axios';

@Module({
  imports: [
    PrismaModule,
    HttpModule.register({
      baseURL: 'https://api.sandbox.plug4market.com.br'
    })],
  controllers: [WebhookController],
  providers: [WebhookService]
})
export class WebhookModule { }
