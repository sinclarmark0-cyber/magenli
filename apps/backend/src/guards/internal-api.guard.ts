import {
  Injectable,
  CanActivate,
  ExecutionContext,
  UnauthorizedException,
  Logger,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

/**
 * Guard that protects internal API endpoints
 * Validates x-internal-api-key header against INTERNAL_API_KEY environment variable
 */
@Injectable()
export class InternalApiGuard implements CanActivate {
  private readonly logger = new Logger(InternalApiGuard.name);
  private readonly internalApiKey: string;

  constructor(private configService: ConfigService) {
    this.internalApiKey = this.configService.get<string>('INTERNAL_API_KEY') || '';

    if (!this.internalApiKey) {
      this.logger.warn(
        'INTERNAL_API_KEY not configured - internal API endpoints will reject all requests',
      );
    }
  }

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest();
    const apiKey = request.headers['x-internal-api-key'];

    if (!apiKey) {
      this.logger.warn('Internal API request missing x-internal-api-key header');
      throw new UnauthorizedException('Missing internal API key');
    }

    if (apiKey !== this.internalApiKey) {
      this.logger.warn('Internal API request with invalid key');
      throw new UnauthorizedException('Invalid internal API key');
    }

    return true;
  }
}
