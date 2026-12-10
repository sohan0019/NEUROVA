import { Module } from '@nestjs/common';
import { HealthModule } from './health/health.module';
import { DecideModule } from './decide/decide.module';
import { HomeController } from './home.controller';

@Module({ imports: [HealthModule, DecideModule], controllers: [HomeController] })
export class AppModule {}
