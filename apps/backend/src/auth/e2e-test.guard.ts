import {
  Injectable,
  CanActivate,
  ExecutionContext,
  UnauthorizedException,
  Logger,
} from '@nestjs/common';

/**
 * Guard for E2E test endpoints.
 * Validates the x-api-key header against the E2E_TEST_API_KEY environment variable.
 * When E2E_TEST_API_KEY is not configured, all requests are rejected.
 */
@Injectable()
export class E2eTestGuard implements CanActivate {
  private readonly logger = new Logger(E2eTestGuard.name);
  private readonly apiKey: string | undefined;
  private warnedMissing = false;

  constructor() {
    this.apiKey = process.env.E2E_TEST_API_KEY;

    if (!this.apiKey) {
      this.logger.warn(
        'E2E_TEST_API_KEY is not configured - E2E simulation endpoints will reject all requests',
      );
    }
  }

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest();
    const apiKey = request.headers['x-api-key'];

    if (!this.apiKey) {
      if (!this.warnedMissing) {
        this.logger.warn('E2E request rejected because E2E_TEST_API_KEY is not configured');
        this.warnedMissing = true;
      }
      throw new UnauthorizedException('E2E test API is not configured');
    }

    if (!apiKey || apiKey !== this.apiKey) {
      this.logger.warn('E2E request rejected due to missing or invalid x-api-key header');
      throw new UnauthorizedException('Invalid or missing E2E API key');
    }

    return true;
  }
}
