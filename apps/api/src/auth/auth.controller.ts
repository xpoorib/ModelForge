import {
  Controller,
  Post,
  Body,
  UseGuards,
  Get,
  Put,
  Query,
  Req,
} from '@nestjs/common';
import { AuthService, RegisterInput, LoginInput } from './auth.service';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { CurrentUser, AuthUser } from '../common/decorators/current-user.decorator';
import { Request } from 'express';

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Post('register')
  register(@Body() body: RegisterInput) {
    return this.auth.register(body);
  }

  @Post('login')
  login(@Body() body: LoginInput) {
    return this.auth.login(body);
  }

  @Post('refresh')
  refresh(@Body('refreshToken') refreshToken: string) {
    return this.auth.refresh(refreshToken);
  }

  @Post('logout')
  @UseGuards(JwtAuthGuard)
  async logout(@Req() req: Request, @CurrentUser() user: AuthUser) {
    const refreshToken = (req.body?.refreshToken as string) || '';
    await this.auth.logout(refreshToken, user.userId);
    return { success: true };
  }

  @Post('password/forgot')
  requestPasswordReset(@Body('email') email: string, @Req() req: Request) {
    return this.auth.requestPasswordReset(email, req.ip ?? undefined);
  }

  @Post('password/reset')
  resetPassword(
    @Body('token') token: string,
    @Body('password') password: string,
    @Req() req: Request,
  ) {
    return this.auth.resetPassword(token, password, req.ip ?? undefined);
  }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  me(@CurrentUser() user: AuthUser) {
    return this.auth.getProfile(user.userId);
  }

  @Put('me')
  @UseGuards(JwtAuthGuard)
  updateMe(@CurrentUser() user: AuthUser, @Body() body: { displayName?: string; avatarUrl?: string | null }) {
    return this.auth.updateProfile(user.userId, body);
  }
}
