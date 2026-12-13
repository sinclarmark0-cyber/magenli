import { Controller, Post, Get, Body, UseGuards, Request, Res, HttpStatus } from '@nestjs/common';
import { Response } from 'express';
import { AuthService } from './auth.service';
import { RegisterDto, LoginDto } from './dto/auth.dto';
import { JwtAuthGuard } from './jwt.guard';

@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('register')
  async register(@Body() data: RegisterDto, @Res() res: Response) {
    const result = await this.authService.register(data);

    // Set httpOnly cookie with JWT token
    res.cookie('token', result.accessToken, {
      httpOnly: true,          // JavaScript cannot read the cookie
      secure: process.env.NODE_ENV === 'production',  // HTTPS only in production
      sameSite: 'strict',      // CSRF protection
      maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days
      path: '/',
    });

    // Return user info (without token in body)
    return res.status(HttpStatus.CREATED).json({
      user: result.user,
    });
  }

  @Post('login')
  async login(@Body() data: LoginDto, @Res() res: Response) {
    const result = await this.authService.login(data);

    // Set httpOnly cookie with JWT token
    res.cookie('token', result.accessToken, {
      httpOnly: true,          // JavaScript cannot read the cookie
      secure: process.env.NODE_ENV === 'production',  // HTTPS only in production
      sameSite: 'strict',      // CSRF protection
      maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days
      path: '/',
    });

    // Return user info (without token in body)
    return res.status(HttpStatus.OK).json({
      user: result.user,
    });
  }

  @Post('logout')
  async logout(@Res() res: Response) {
    // Clear the auth cookie
    res.clearCookie('token', {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'strict',
      path: '/',
    });

    return res.status(HttpStatus.OK).json({ message: 'Logged out successfully' });
  }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  async getMe(@Request() req: any) {
    // Return fresh user info from the DB (includes language preference)
    return this.authService.getMe(req.user.sub);
  }
}

