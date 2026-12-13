import { Injectable, UnauthorizedException, ConflictException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../database/prisma.service';
import * as bcrypt from 'bcryptjs';
import * as jwt from 'jsonwebtoken';
import * as crypto from 'crypto';
import { RegisterDto, LoginDto } from './dto/auth.dto';

export interface AuthResponse {
  accessToken: string;
  user: {
    id: string;
    username: string;
    email: string;
    language: string;
  };
}

@Injectable()
export class AuthService {
  private readonly jwtSecret: string;
  private readonly jwtExpiresIn: string;
  private readonly MAX_FAILED_ATTEMPTS = 5;
  private readonly LOCKOUT_DURATION_MINUTES = 15;

  constructor(
    private prisma: PrismaService,
    private configService: ConfigService,
  ) {
    this.jwtSecret = this.configService.get<string>('JWT_SECRET') || 'your-secret-key';
    this.jwtExpiresIn = this.configService.get<string>('JWT_EXPIRES_IN') || '7d';
  }

  async register(data: RegisterDto): Promise<AuthResponse> {
    // Single-user system: Check if any users already exist
    const userCount = await this.prisma.user.count();

    if (userCount > 0) {
      throw new ConflictException('Only 1 account is allowed per system');
    }

    // Check if user already exists
    const whereClause: any = {
      username: data.username,
    };

    // Only check email uniqueness if email is provided
    if (data.email) {
      whereClause.email = data.email;
    }

    const existingUser = await this.prisma.user.findFirst({
      where: {
        OR: [whereClause],
      },
    });

    if (existingUser) {
      throw new ConflictException('Username or email already exists');
    }

    // Hash password
    const hashedPassword = await bcrypt.hash(data.password, 10);

    // Create user with generated ID
    const userId = crypto.randomUUID();
    const user = await this.prisma.user.create({
      data: {
        id: userId,
        username: data.username,
        email: data.email || null,
        password: hashedPassword,
        updatedAt: new Date(),
      },
    });

    // Generate JWT token
    const accessToken = this.generateToken(user.id, user.username, user.email);

    return {
      accessToken,
      user: {
        id: user.id,
        username: user.username,
        email: user.email,
        language: user.language,
      },
    };
  }

  async login(data: LoginDto): Promise<AuthResponse> {
    // Find user by username
    const user = await this.prisma.user.findUnique({
      where: { username: data.username },
    });

    if (!user) {
      throw new UnauthorizedException('Invalid credentials');
    }

    // Check if account is locked
    const now = new Date();
    if (user.accountLockedUntil && user.accountLockedUntil > now) {
      const remainingMinutes = Math.ceil(
        (user.accountLockedUntil.getTime() - now.getTime()) / (1000 * 60)
      );
      throw new UnauthorizedException(
        `Account is locked due to too many failed login attempts. Try again in ${remainingMinutes} minute(s).`
      );
    }

    // If lockout period has expired, automatically unlock the account
    if (user.accountLockedUntil && user.accountLockedUntil <= now) {
      await this.prisma.user.update({
        where: { id: user.id },
        data: {
          failedLoginAttempts: 0,
          accountLockedUntil: null,
          lastFailedLoginAt: null,
        },
      });
    }

    // Verify password
    const isPasswordValid = await bcrypt.compare(data.password, user.password);

    if (!isPasswordValid) {
      // Increment failed attempts
      const newFailedAttempts = (user.failedLoginAttempts || 0) + 1;
      const updateData: any = {
        failedLoginAttempts: newFailedAttempts,
        lastFailedLoginAt: now,
      };

      // Lock account if max attempts reached
      if (newFailedAttempts >= this.MAX_FAILED_ATTEMPTS) {
        const lockoutUntil = new Date(
          now.getTime() + this.LOCKOUT_DURATION_MINUTES * 60 * 1000
        );
        updateData.accountLockedUntil = lockoutUntil;
      }

      await this.prisma.user.update({
        where: { id: user.id },
        data: updateData,
      });

      // Provide helpful error message
      if (newFailedAttempts >= this.MAX_FAILED_ATTEMPTS) {
        throw new UnauthorizedException(
          `Invalid credentials. Account has been locked for ${this.LOCKOUT_DURATION_MINUTES} minutes due to too many failed attempts.`
        );
      } else {
        const remainingAttempts = this.MAX_FAILED_ATTEMPTS - newFailedAttempts;
        throw new UnauthorizedException(
          `Invalid credentials. ${remainingAttempts} attempt(s) remaining before account lockout.`
        );
      }
    }

    // Successful login - reset failed attempts
    if (user.failedLoginAttempts > 0 || user.accountLockedUntil || user.lastFailedLoginAt) {
      await this.prisma.user.update({
        where: { id: user.id },
        data: {
          failedLoginAttempts: 0,
          accountLockedUntil: null,
          lastFailedLoginAt: null,
        },
      });
    }

    // Generate JWT token
    const accessToken = this.generateToken(user.id, user.username, user.email);

    return {
      accessToken,
      user: {
        id: user.id,
        username: user.username,
        email: user.email,
        language: user.language,
      },
    };
  }

  async getMe(userId: string) {
    return this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, username: true, email: true, language: true },
    });
  }

  private generateToken(userId: string, username: string, email: string): string {
    const payload = {
      sub: userId,
      username,
      email,
    };

    return jwt.sign(payload, this.jwtSecret, {
      expiresIn: this.jwtExpiresIn as string,
    } as jwt.SignOptions);
  }

  async validateToken(token: string): Promise<any> {
    try {
      return jwt.verify(token, this.jwtSecret);
    } catch (error) {
      throw new UnauthorizedException('Invalid token');
    }
  }
}

