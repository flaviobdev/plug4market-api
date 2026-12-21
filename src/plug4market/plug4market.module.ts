import { AuthController } from '../auth/auth.controller';
import { StoreAdmin } from './store-admin';
import { WebhookModule } from '../webhook/webhook.module';
import { CatalogSync } from './tasks/catalog-sync';
import { hubHttp } from '../common/http/hub';
import { Module } from '@nestjs/common';
import { Plug4MarketCatalogService, Plug4MarketCatalogController, Plug4MarketOrderCancelController, Plug4MarketAnnouncementsPassController } from './catalog/plug4market-catalog';
import { Plug4MarketProductsService } from './products/plug4market-products.service';
import { HttpModule } from '@nestjs/axios';
import { Plug4MarketCategoriesController } from './categories/plug4market-categories.controller';
import { Plug4MarketProductsController } from './products/plug4market-products.controller';
import { Plug4MarketOrdersController } from './orders/plug4market-orders.controller';

import { PrismaModule } from 'src/prisma/prisma.module';
import { BullModule } from '@nestjs/bull';
import { TokenRefreshTasks } from './tasks/token-refresh.task';
import { TokenProcessor } from './processors/token.processor';
import { HttpConfigService } from '../common/http/http-config.service';
import { ApiExceptionFilter } from '../common/filters/exception-filter';
import { APP_FILTER } from '@nestjs/core';
import { AuthModule } from '../auth/auth.module';
import { ApiTokenRefreshTasks } from './tasks/api-token-refresh.task';
import { ApiTokenProcessor } from './processors/api-token.processor';
import { Plug4MarketCategoriesService } from './categories/plug4market-categories.service';
import { Plug4MarketOrdersService } from './orders/plug4market-orders.service';
import { Plug4MarketAnnouncementsService } from './announcements/plug4market-announcements.service';
@Module({
  imports: [
    HttpModule.registerAsync({ useFactory: hubHttp }),
    PrismaModule,
    WebhookModule,
    BullModule.registerQueue({ name: 'catalog-sync' }),
    BullModule.registerQueue({
      name: 'token-refresh',
      limiter: {
        // Two local token checks per tenant every ten minutes.
        max: 1,
        duration: 1000
      },

    }),
    AuthModule
  ],
  providers: [
    Plug4MarketProductsService,
    Plug4MarketCategoriesService,
    Plug4MarketOrdersService,
    Plug4MarketAnnouncementsService,
    Plug4MarketCatalogService,
    CatalogSync,
    StoreAdmin,
    TokenRefreshTasks,
    TokenProcessor,
    ApiTokenRefreshTasks,
    ApiTokenProcessor,
    HttpConfigService,
    {
      provide: APP_FILTER,
      useClass: ApiExceptionFilter
    }
  ],
  controllers: [
    AuthController,
    Plug4MarketCategoriesController, 
    Plug4MarketProductsController, 
    Plug4MarketOrdersController,
    Plug4MarketCatalogController,
    Plug4MarketOrderCancelController,
    Plug4MarketAnnouncementsPassController,
  ],
  exports: [Plug4MarketProductsService, Plug4MarketCategoriesService, Plug4MarketOrdersService],
})
export class Plug4MarketModule { }
