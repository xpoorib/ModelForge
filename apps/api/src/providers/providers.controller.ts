import {
  Controller,
  Get,
  Post,
  Put,
  Delete,
  Param,
  Body,
  UseGuards,
} from '@nestjs/common';
import { ProvidersService } from './providers.service';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard, Roles } from '../common/guards/roles.guard';
import { CurrentUser, AuthUser } from '../common/decorators/current-user.decorator';
import { AiProviderId } from '@modelforge/shared';

@Controller('providers')
@UseGuards(JwtAuthGuard, RolesGuard)
export class ProvidersController {
  constructor(private readonly providers: ProvidersService) {}

  @Get('descriptors')
  descriptors() {
    return this.providers.listDescriptors();
  }

  @Get()
  list(@CurrentUser() user: AuthUser) {
    return this.providers.listConnections(user.workspaceId);
  }

  @Post()
  @Roles('OWNER', 'ADMIN', 'DATA_SCIENTIST', 'DEVELOPER')
  create(@CurrentUser() user: AuthUser, @Body() body: Record<string, unknown>) {
    return this.providers.createConnection(user.workspaceId, body as never, user);
  }

  @Post(':id/rotate')
  @Roles('OWNER', 'ADMIN')
  rotate(@Param('id') id: string, @Body('apiKey') apiKey: string, @CurrentUser() user: AuthUser) {
    return this.providers.rotateKey(id, apiKey, user);
  }

  @Put(':id/active')
  @Roles('OWNER', 'ADMIN')
  setActive(@Param('id') id: string, @Body('isActive') isActive: boolean) {
    return this.providers.setActive(id, isActive);
  }

  @Delete(':id')
  @Roles('OWNER', 'ADMIN')
  delete(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.providers.deleteConnection(id, user);
  }

  @Post(':id/health')
  health(@Param('id') id: string) {
    return this.providers.healthCheck(id);
  }

  @Get(':id/models')
  models(@Param('id') id: string) {
    return this.providers.listModels(id);
  }
}

// re-export for type inference in route decorators
export type _ProviderId = AiProviderId;
