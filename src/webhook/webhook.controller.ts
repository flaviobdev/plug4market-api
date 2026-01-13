import { Body, Controller, Post, UseGuards } from '@nestjs/common';
import { Plug4MarketWebhookDto } from './dto/order-notification.dto';
import { WebhookService } from './webhook.service';
import { WebHookIdGuard } from './guard/webhook-id.guard';

@Controller('webhook')
@UseGuards(WebHookIdGuard)
export class WebhookController {

  constructor(
    private readonly webhookService: WebhookService,
  ) { }

  @Post()
  async handleWebhook(@Body() plug4MarketWebhookDto: Plug4MarketWebhookDto) {
    return this.webhookService.processWebhook(plug4MarketWebhookDto);
  }
}
