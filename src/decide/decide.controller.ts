import { Body, Controller, HttpCode, HttpException, HttpStatus, Post } from '@nestjs/common';
import { DecideService } from './decide.service';

@Controller('decide')
export class DecideController {
  constructor(private readonly decideService: DecideService) {}

  @Post()
  @HttpCode(HttpStatus.OK)
  async decide(@Body() event: unknown) {
    const outcome = await this.decideService.decide(event);
    if (outcome.status !== 200) throw new HttpException(outcome.body, outcome.status);
    return outcome.body;
  }
}
