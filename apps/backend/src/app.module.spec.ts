import { MiddlewareConsumer, RequestMethod } from '@nestjs/common';
import { HttpLoggerMiddleware } from './middleware/http-logger.middleware';
import { XssProtectionMiddleware } from './middleware/xss-protection.middleware';

jest.mock('baileys', () => ({}));
jest.mock('@prisma/client', () => ({
  PrismaClient: jest.fn().mockImplementation(() => ({
    $connect: jest.fn(),
    $disconnect: jest.fn(),
  })),
}));

// eslint-disable-next-line import/first
import { AppModule } from './app.module';

describe('AppModule', () => {
  it('should exclude the internal email relay from XSS sanitization', () => {
    const excludeMock = jest.fn().mockReturnThis();
    const forRoutesMock = jest.fn().mockReturnThis();
    const applyMock = jest.fn().mockReturnValue({
      exclude: excludeMock,
      forRoutes: forRoutesMock,
    });
    const consumer = {
      apply: applyMock,
    } as unknown as MiddlewareConsumer;

    new AppModule().configure(consumer);

    expect(applyMock).toHaveBeenCalledWith(
      HttpLoggerMiddleware,
      XssProtectionMiddleware,
    );
    expect(excludeMock).toHaveBeenCalledWith(
      { path: 'email/send', method: RequestMethod.POST },
      { path: 'api/email/send', method: RequestMethod.POST },
    );
    expect(forRoutesMock).toHaveBeenCalledWith('*');
  });
});
