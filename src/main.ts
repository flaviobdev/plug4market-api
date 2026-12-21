import { NestFactory } from '@nestjs/core';
import { AppModule } from './app/app.module';
import { ValidationPipe } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bodyParser from 'body-parser';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  // upload de imagem em base64 passa fácil de 100kb (limite padrão do Nest)
  app.useBodyParser('json', { limit: '15mb' });
  app.useGlobalPipes(new ValidationPipe({
    whitelist: true
  }));

  // app.use(
  //   '/webhook',
  //   bodyParser.json()
  // );
  await app.listen(process.env.PORT ?? 3000, '0.0.0.0');
}
bootstrap();
