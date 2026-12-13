import { Test, TestingModule } from '@nestjs/testing';
import { AuthService } from './auth.service';
import { PrismaService } from '../database/prisma.service';
import { ConfigService } from '@nestjs/config';
import { UnauthorizedException, ConflictException } from '@nestjs/common';
import * as bcrypt from 'bcryptjs';

// Mock bcrypt module
jest.mock('bcryptjs', () => ({
  hash: jest.fn(),
  compare: jest.fn(),
}));

describe('AuthService', () => {
  let service: AuthService;
  let prismaService: PrismaService;
  let configService: ConfigService;

  const mockUser = {
    id: 'user-1',
    username: 'testuser',
    email: 'test@example.com',
    password: '$2a$10$hashedpassword',
    failedLoginAttempts: 0,
    accountLockedUntil: null,
    lastFailedLoginAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const mockPrismaService = {
    user: {
      count: jest.fn(),
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    },
  };

  const mockConfigService = {
    get: jest.fn((key: string) => {
      if (key === 'JWT_SECRET') return 'test-secret';
      if (key === 'JWT_EXPIRES_IN') return '7d';
      return null;
    }),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuthService,
        {
          provide: PrismaService,
          useValue: mockPrismaService,
        },
        {
          provide: ConfigService,
          useValue: mockConfigService,
        },
      ],
    }).compile();

    service = module.get<AuthService>(AuthService);
    prismaService = module.get<PrismaService>(PrismaService);
    configService = module.get<ConfigService>(ConfigService);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  describe('register', () => {
    it('should create a new user successfully', async () => {
      mockPrismaService.user.count.mockResolvedValue(0);
      mockPrismaService.user.findFirst.mockResolvedValue(null);
      mockPrismaService.user.create.mockResolvedValue(mockUser);

      const result = await service.register({
        username: 'testuser',
        email: 'test@example.com',
        password: 'password123',
      });

      expect(result).toHaveProperty('accessToken');
      expect(result.user).toEqual({
        id: mockUser.id,
        username: mockUser.username,
        email: mockUser.email,
      });
      expect(mockPrismaService.user.create).toHaveBeenCalled();
    });

    it('should throw ConflictException when system already has a user', async () => {
      mockPrismaService.user.count.mockResolvedValue(1);

      await expect(
        service.register({
          username: 'testuser',
          email: 'test@example.com',
          password: 'password123',
        }),
      ).rejects.toThrow(ConflictException);
      await expect(
        service.register({
          username: 'testuser',
          email: 'test@example.com',
          password: 'password123',
        }),
      ).rejects.toThrow('Only 1 account is allowed per system');
    });

    it('should throw ConflictException when username already exists', async () => {
      mockPrismaService.user.count.mockResolvedValue(0);
      mockPrismaService.user.findFirst.mockResolvedValue(mockUser);

      await expect(
        service.register({
          username: 'testuser',
          email: 'new@example.com',
          password: 'password123',
        }),
      ).rejects.toThrow(ConflictException);
    });

    it('should hash password before storing', async () => {
      mockPrismaService.user.count.mockResolvedValue(0);
      mockPrismaService.user.findFirst.mockResolvedValue(null);
      mockPrismaService.user.create.mockResolvedValue(mockUser);
      (bcrypt.hash as jest.Mock).mockResolvedValue('$2a$10$hashedpassword');

      await service.register({
        username: 'testuser',
        email: 'test@example.com',
        password: 'plainpassword',
      });

      const createCall = mockPrismaService.user.create.mock.calls[0][0];
      expect(createCall.data.password).not.toBe('plainpassword');
      expect(typeof createCall.data.password).toBe('string');
    });

    it('should allow registration without email', async () => {
      mockPrismaService.user.count.mockResolvedValue(0);
      mockPrismaService.user.findFirst.mockResolvedValue(null);
      const userWithoutEmail = { ...mockUser, email: null };
      mockPrismaService.user.create.mockResolvedValue(userWithoutEmail);

      const result = await service.register({
        username: 'testuser',
        password: 'password123',
      });

      expect(result.user.email).toBeNull();
    });

    it('should generate a valid JWT token', async () => {
      mockPrismaService.user.count.mockResolvedValue(0);
      mockPrismaService.user.findFirst.mockResolvedValue(null);
      mockPrismaService.user.create.mockResolvedValue(mockUser);

      const result = await service.register({
        username: 'testuser',
        email: 'test@example.com',
        password: 'password123',
      });

      expect(result.accessToken).toBeDefined();
      expect(typeof result.accessToken).toBe('string');
      expect(result.accessToken.split('.').length).toBe(3); // JWT format
    });
  });

  describe('login', () => {
    it('should login successfully with correct credentials', async () => {
      (bcrypt.compare as jest.Mock).mockResolvedValue(true);
      mockPrismaService.user.findUnique.mockResolvedValue(mockUser);

      const result = await service.login({
        username: 'testuser',
        password: 'password123',
      });

      expect(result).toHaveProperty('accessToken');
      expect(result.user).toEqual({
        id: mockUser.id,
        username: mockUser.username,
        email: mockUser.email,
      });
    });

    it('should throw UnauthorizedException when user not found', async () => {
      mockPrismaService.user.findUnique.mockResolvedValue(null);

      await expect(
        service.login({
          username: 'nonexistent',
          password: 'password123',
        }),
      ).rejects.toThrow(UnauthorizedException);
      await expect(
        service.login({
          username: 'nonexistent',
          password: 'password123',
        }),
      ).rejects.toThrow('Invalid credentials');
    });

    it('should throw UnauthorizedException when password is incorrect', async () => {
      (bcrypt.compare as jest.Mock).mockResolvedValue(false);
      mockPrismaService.user.findUnique.mockResolvedValue(mockUser);
      mockPrismaService.user.update.mockResolvedValue(mockUser);

      await expect(
        service.login({
          username: 'testuser',
          password: 'wrongpassword',
        }),
      ).rejects.toThrow(UnauthorizedException);
    });

    it('should increment failed login attempts on wrong password', async () => {
      (bcrypt.compare as jest.Mock).mockResolvedValue(false);
      mockPrismaService.user.findUnique.mockResolvedValue(mockUser);
      mockPrismaService.user.update.mockResolvedValue(mockUser);

      try {
        await service.login({
          username: 'testuser',
          password: 'wrongpassword',
        });
      } catch (error) {
        // Expected to throw
      }

      expect(mockPrismaService.user.update).toHaveBeenCalledWith({
        where: { id: mockUser.id },
        data: expect.objectContaining({
          failedLoginAttempts: 1,
          lastFailedLoginAt: expect.any(Date),
        }),
      });
    });

    it('should lock account after 5 failed attempts', async () => {
      (bcrypt.compare as jest.Mock).mockResolvedValue(false);
      const userWithFailedAttempts = {
        ...mockUser,
        failedLoginAttempts: 4,
      };
      mockPrismaService.user.findUnique.mockResolvedValue(userWithFailedAttempts);
      mockPrismaService.user.update.mockResolvedValue(mockUser);

      await expect(
        service.login({
          username: 'testuser',
          password: 'wrongpassword',
        }),
      ).rejects.toThrow(UnauthorizedException);

      expect(mockPrismaService.user.update).toHaveBeenCalledWith({
        where: { id: mockUser.id },
        data: expect.objectContaining({
          failedLoginAttempts: 5,
          accountLockedUntil: expect.any(Date),
        }),
      });
    });

    it('should prevent login when account is locked', async () => {
      const lockedUser = {
        ...mockUser,
        failedLoginAttempts: 5,
        accountLockedUntil: new Date(Date.now() + 15 * 60 * 1000),
      };
      mockPrismaService.user.findUnique.mockResolvedValue(lockedUser);

      await expect(
        service.login({
          username: 'testuser',
          password: 'password123',
        }),
      ).rejects.toThrow(UnauthorizedException);
      await expect(
        service.login({
          username: 'testuser',
          password: 'password123',
        }),
      ).rejects.toThrow(/Account is locked/);
    });

    it('should auto-unlock account when lockout period expires', async () => {
      (bcrypt.compare as jest.Mock).mockResolvedValue(true);
      const expiredLockUser = {
        ...mockUser,
        failedLoginAttempts: 5,
        accountLockedUntil: new Date(Date.now() - 1000),
      };
      mockPrismaService.user.findUnique.mockResolvedValue(expiredLockUser);
      mockPrismaService.user.update.mockResolvedValue(mockUser);

      const result = await service.login({
        username: 'testuser',
        password: 'password123',
      });

      expect(result).toHaveProperty('accessToken');
      expect(mockPrismaService.user.update).toHaveBeenCalledWith({
        where: { id: mockUser.id },
        data: expect.objectContaining({
          failedLoginAttempts: 0,
          accountLockedUntil: null,
          lastFailedLoginAt: null,
        }),
      });
    });

    it('should reset failed attempts on successful login', async () => {
      (bcrypt.compare as jest.Mock).mockResolvedValue(true);
      const userWithFailedAttempts = {
        ...mockUser,
        failedLoginAttempts: 3,
        lastFailedLoginAt: new Date(),
      };
      mockPrismaService.user.findUnique.mockResolvedValue(userWithFailedAttempts);
      mockPrismaService.user.update.mockResolvedValue(mockUser);

      const result = await service.login({
        username: 'testuser',
        password: 'password123',
      });

      expect(result).toHaveProperty('accessToken');
      expect(mockPrismaService.user.update).toHaveBeenCalledWith({
        where: { id: mockUser.id },
        data: expect.objectContaining({
          failedLoginAttempts: 0,
          accountLockedUntil: null,
          lastFailedLoginAt: null,
        }),
      });
    });

    it('should provide remaining attempts message', async () => {
      (bcrypt.compare as jest.Mock).mockResolvedValue(false);
      const userWithSomeFailedAttempts = {
        ...mockUser,
        failedLoginAttempts: 2,
      };
      mockPrismaService.user.findUnique.mockResolvedValue(userWithSomeFailedAttempts);
      mockPrismaService.user.update.mockResolvedValue(mockUser);

      await expect(
        service.login({
          username: 'testuser',
          password: 'wrongpassword',
        }),
      ).rejects.toThrow(/2 attempt\(s\) remaining/);
    });
  });

  describe('validateToken', () => {
    it('should validate a correct token', async () => {
      mockPrismaService.user.count.mockResolvedValue(0);
      mockPrismaService.user.findFirst.mockResolvedValue(null);
      mockPrismaService.user.create.mockResolvedValue(mockUser);

      const { accessToken } = await service.register({
        username: 'testuser',
        email: 'test@example.com',
        password: 'password123',
      });

      const payload = await service.validateToken(accessToken);

      expect(payload).toHaveProperty('sub');
      expect(payload).toHaveProperty('username');
      expect(payload.username).toBe('testuser');
    });

    it('should throw UnauthorizedException for invalid token', async () => {
      await expect(service.validateToken('invalid-token')).rejects.toThrow(
        UnauthorizedException,
      );
      await expect(service.validateToken('invalid-token')).rejects.toThrow('Invalid token');
    });

    it('should throw UnauthorizedException for expired token', async () => {
      const expiredToken = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkpvaG4gRG9lIiwiaWF0IjoxNTE2MjM5MDIyLCJleHAiOjE1MTYyMzkwMjJ9.invalid';

      await expect(service.validateToken(expiredToken)).rejects.toThrow(
        UnauthorizedException,
      );
    });
  });

  describe('security', () => {
    it('should not expose password in user response', async () => {
      (bcrypt.compare as jest.Mock).mockResolvedValue(true);
      mockPrismaService.user.findUnique.mockResolvedValue(mockUser);

      const result = await service.login({
        username: 'testuser',
        password: 'password123',
      });

      expect(result.user).not.toHaveProperty('password');
    });

    it('should use secure JWT configuration', () => {
      expect(configService.get('JWT_SECRET')).toBeDefined();
      expect(configService.get('JWT_EXPIRES_IN')).toBeDefined();
    });

    it('should have a lockout duration of 15 minutes', async () => {
      (bcrypt.compare as jest.Mock).mockResolvedValue(false);
      const userWithFailedAttempts = {
        ...mockUser,
        failedLoginAttempts: 4,
      };
      mockPrismaService.user.findUnique.mockResolvedValue(userWithFailedAttempts);
      mockPrismaService.user.update.mockResolvedValue(mockUser);

      try {
        await service.login({
          username: 'testuser',
          password: 'wrongpassword',
        });
      } catch (error) {
        // Expected to throw
      }

      const updateCall = mockPrismaService.user.update.mock.calls[0][0];
      const lockoutTime = updateCall.data.accountLockedUntil as Date;
      const expectedLockoutDuration = 15 * 60 * 1000; // 15 minutes in milliseconds
      const actualDuration = lockoutTime.getTime() - Date.now();

      expect(actualDuration).toBeGreaterThanOrEqual(expectedLockoutDuration - 1000); // Allow 1s tolerance
      expect(actualDuration).toBeLessThanOrEqual(expectedLockoutDuration + 1000);
    });
  });
});
