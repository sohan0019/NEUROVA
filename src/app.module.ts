import { Module } from '@nestjs/common';
import { HealthModule } from './health/health.module';
import { DecideModule } from './decide/decide.module';

@Module({ imports: [HealthModule, DecideModule] })
export class AppModule {}
