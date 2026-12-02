import {
  Controller,
  Get,
  Post,
  Delete,
  Param,
  Body,
  UseGuards,
  Req,
  Res,
} from '@nestjs/common';
import { DatasetsService } from './datasets.service';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard, Roles } from '../common/guards/roles.guard';
import { CurrentUser, AuthUser } from '../common/decorators/current-user.decorator';
import { Request, Response } from 'express';
import { DatasetSource } from '@modelforge/shared';

@Controller('datasets')
@UseGuards(JwtAuthGuard, RolesGuard)
export class DatasetsController {
  constructor(private readonly datasets: DatasetsService) {}

  @Get()
  list(@CurrentUser() user: AuthUser) {
    return this.datasets.list(user.workspaceId);
  }

  @Get(':id')
  get(@Param('id') id: string) {
    return this.datasets.get(id);
  }

  @Post(':id/profile')
  @Roles('OWNER', 'ADMIN', 'DATA_SCIENTIST')
  profile(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.datasets.profile(id, user);
  }

  @Post('upload')
  @Roles('OWNER', 'ADMIN', 'DATA_SCIENTIST')
  async upload(
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
    @Body() body: { name: string; description?: string; source: DatasetSource; tags?: string[] },
  ) {
    // File content is sent as raw body (application/octet-stream) so we can
    // stream large files without multipart overhead.
    const contentType = (req.headers['content-type'] as string) || 'application/octet-stream';
    const raw = req.body as unknown;
    if (!raw || !Buffer.isBuffer(raw) || raw.length === 0) {
      // Some clients send JSON with a base64 field; support that too.
      if (raw && typeof raw === 'object' && (raw as { content?: string }).content) {
        return this.datasets.upload(user.workspaceId, {
          name: body.name,
          description: body.description,
          source: body.source,
          content: Buffer.from((raw as { content: string }).content, 'base64'),
          tags: body.tags,
        }, user);
      }
      return Promise.reject(new (require('@nestjs/common').BadRequestException)('No file content provided'));
    }
    return this.datasets.upload(user.workspaceId, {
      name: body.name,
      description: body.description,
      source: body.source,
      content: raw,
      contentType,
      tags: body.tags,
    }, user);
  }

  @Get(':id/content')
  async download(@Param('id') id: string, @Res() res: Response) {
    const content = await this.datasets.getContent(id);
    res.setHeader('Content-Type', 'application/octet-stream');
    res.send(content);
  }

  @Delete(':id')
  @Roles('OWNER', 'ADMIN')
  delete(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.datasets.delete(id, user);
  }
}
