import {
  Controller,
  Get,
  Post,
  Param,
  Body,
  Query,
  UseGuards,
} from '@nestjs/common';
import { TrainingService } from './training.service';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard, Roles } from '../common/guards/roles.guard';
import { CurrentUser, AuthUser } from '../common/decorators/current-user.decorator';

@Controller('training-jobs')
@UseGuards(JwtAuthGuard, RolesGuard)
export class TrainingController {
  constructor(private readonly training: TrainingService) {}

  @Get()
  list(@CurrentUser() user: AuthUser, @Query('requestId') requestId?: string) {
    return this.training.listJobs(user.workspaceId, requestId);
  }

  @Get(':id')
  get(@Param('id') id: string) {
    return this.training.getJobStatus(id);
  }

  @Post()
  @Roles('OWNER', 'ADMIN', 'DATA_SCIENTIST')
  start(
    @CurrentUser() user: AuthUser,
    @Body() body: { requestId: string; tuning?: { method: 'grid' | 'random' | 'bayesian'; iterations: number } },
  ) {
    return this.training.startTraining(body.requestId, user, {
      method: body.tuning?.method ?? 'grid',
      iterations: body.tuning?.iterations ?? 20,
    });
  }

  @Post(':id/cancel')
  @Roles('OWNER', 'ADMIN', 'DATA_SCIENTIST')
  cancel(@Param('id') id: string) {
    return this.training.cancelTraining(id);
  }
}
