import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { MalformedJsonFilter } from './common/malformed-json.filter';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.useGlobalFilters(new MalformedJsonFilter());
  app.setGlobalPrefix('');
  const port = Number(process.env.PORT ?? 3000);
  await app.listen(port, '0.0.0.0');
}

void bootstrap();
