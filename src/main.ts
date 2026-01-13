import { NestFactory } from '@nestjs/core';
import { AppModule } from './app/app.module';
import { ValidationPipe } from '@nestjs/common';
import * as bodyParser from 'body-parser';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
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
