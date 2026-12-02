import {
  Controller,
  Get,
  Post,
  Put,
  Param,
  Body,
  Query,
  UseGuards,
} from '@nestjs/common';
import { RegistryService } from './registry.service';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard, Roles } from '../common/guards/roles.guard';
import { CurrentUser, AuthUser } from '../common/decorators/current-user.decorator';

@Controller('models')
@UseGuards(JwtAuthGuard, RolesGuard)
export class RegistryController {
  constructor(private readonly registry: RegistryService) {}

  @Get()
  list(@CurrentUser() user: AuthUser, @Query('modelId') modelId?: string) {
    return this.registry.list(user.workspaceId, modelId);
  }

  @Get('compare')
  compare(@CurrentUser() user: AuthUser, @Query('modelId') modelId?: string) {
    return this.registry.compare(user.workspaceId, modelId);
  }

  @Get(':id')
  get(@Param('id') id: string) {
    return this.registry.get(id);
  }

  @Get(':id/card')
  card(@Param('id') id: string) {
    return this.registry.getModelCard(id);
  }

  @Get(':id/code')
  code(@Param('id') id: string) {
    return this.registry.getCode(id);
  }

  @Post(':id/card/generate')
  @Roles('OWNER', 'ADMIN', 'DATA_SCIENTIST')
  generateCard(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.registry.generateModelCard(id, user);
  }

  @Post(':id/approve')
  @Roles('OWNER', 'ADMIN')
  approve(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.registry.approve(id, user);
  }

  @Post(':id/reject')
  @Roles('OWNER', 'ADMIN')
  reject(@Param('id') id: string, @Body('reason') reason: string, @CurrentUser() user: AuthUser) {
    return this.registry.reject(id, reason, user);
  }
}
