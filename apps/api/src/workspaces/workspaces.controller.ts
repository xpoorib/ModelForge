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
import { WorkspacesService } from './workspaces.service';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard, Roles } from '../common/guards/roles.guard';
import { CurrentUser, AuthUser } from '../common/decorators/current-user.decorator';
import { Role } from '@modelforge/shared';

@Controller('workspaces')
@UseGuards(JwtAuthGuard, RolesGuard)
export class WorkspacesController {
  constructor(private readonly workspaces: WorkspacesService) {}

  @Get()
  list(@CurrentUser() user: AuthUser) {
    return this.workspaces.listForUser(user.userId);
  }

  @Get(':id')
  get(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.workspaces.get(id, user);
  }

  @Post()
  @Roles('OWNER', 'ADMIN')
  create(@CurrentUser() user: AuthUser, @Body() body: { organizationId: string; name: string; description?: string }) {
    return this.workspaces.create(body.organizationId, { name: body.name, description: body.description }, user);
  }

  @Post(':id/members')
  @Roles('OWNER', 'ADMIN')
  addMember(
    @Param('id') id: string,
    @Body() body: { email: string; role: Role },
    @CurrentUser() user: AuthUser,
  ) {
    return this.workspaces.addMember(id, body, user);
  }

  @Put(':id/members/:memberId')
  @Roles('OWNER', 'ADMIN')
  updateMember(
    @Param('id') id: string,
    @Param('memberId') memberId: string,
    @Body('role') role: Role,
    @CurrentUser() user: AuthUser,
  ) {
    return this.workspaces.updateMemberRole(id, memberId, role, user);
  }

  @Delete(':id/members/:memberId')
  @Roles('OWNER', 'ADMIN')
  removeMember(
    @Param('id') id: string,
    @Param('memberId') memberId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.workspaces.removeMember(id, memberId, user);
  }
}
