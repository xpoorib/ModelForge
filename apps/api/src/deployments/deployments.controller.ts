import {
  Controller,
  Get,
  Post,
  Param,
  Body,
  UseGuards,
} from '@nestjs/common';
import { DeploymentsService } from './deployments.service';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard, Roles } from '../common/guards/roles.guard';
import { CurrentUser, AuthUser } from '../common/decorators/current-user.decorator';
import { DeploymentEnvironment } from '@modelforge/shared';

@Controller('deployments')
@UseGuards(JwtAuthGuard, RolesGuard)
export class DeploymentsController {
  constructor(private readonly deployments: DeploymentsService) {}

  @Get()
  list(@CurrentUser() user: AuthUser) {
    return this.deployments.list(user.workspaceId);
  }

  @Get('monitoring')
  monitoring(@CurrentUser() user: AuthUser) {
    return this.deployments.getMonitoring(user.workspaceId);
  }

  @Get(':id')
  get(@Param('id') id: string) {
    return this.deployments.get(id);
  }

  @Post()
  @Roles('OWNER', 'ADMIN')
  deploy(
    @CurrentUser() user: AuthUser,
    @Body() body: { modelVersionId: string; environment: DeploymentEnvironment; authRequired?: boolean; rateLimitPerMinute?: number },
  ) {
    return this.deployments.deploy(body.modelVersionId, body, user);
  }

  @Post(':id/rollback')
  @Roles('OWNER', 'ADMIN')
  rollback(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.deployments.rollback(id, user);
  }

  @Post(':id/inactive')
  @Roles('OWNER', 'ADMIN')
  setInactive(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.deployments.setInactive(id, user);
  }

  @Post(':id/predict')
  predict(@Param('id') id: string, @Body() body: { input: unknown }, @CurrentUser() user: AuthUser) {
    return this.deployments.predict(id, body.input, user);
  }

  @Post(':id/predict/batch')
  @Roles('OWNER', 'ADMIN', 'DEVELOPER')
  predictBatch(@Param('id') id: string, @Body() body: { storageKey: string; jobId: string }, @CurrentUser() user: AuthUser) {
    return this.deployments.predictBatch(id, body.storageKey, body.jobId, user);
  }
}
