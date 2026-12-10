import { Module } from '@nestjs/common';
import { DecideController } from './decide.controller';
import { DecideService } from './decide.service';
import { EventOrderingService } from './engine/event-ordering.service';
import { StateService } from './engine/state.service';
import { FactsService } from './engine/facts.service';
import { RuleCompilerService } from './engine/rule-compiler.service';
import { RuleEvaluatorService } from './engine/rule-evaluator.service';
import { BalanceService } from './engine/balance.service';

@Module({
  controllers: [DecideController],
  providers: [DecideService, EventOrderingService, StateService, FactsService, RuleCompilerService, RuleEvaluatorService, BalanceService],
})
export class DecideModule {}
