import {
  Injectable,
  CanActivate,
  ExecutionContext,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

/**
 * Guard for internal service-to-service API calls (e.g., worker -> backend)
 * Checks for X-Internal-API-Key header matching INTERNAL_API_KEY env var
 */
@Injectable()
export class InternalApiGuard implements CanActivate {
  private readonly internalApiKey: string;

  constructor(private configService: ConfigService) {
    this.internalApiKey = this.configService.get<string>('INTERNAL_API_KEY');
    if (!this.internalApiKey) {
      throw new Error('FATAL: INTERNAL_API_KEY environment variable is required but not set. Application cannot start.');
    }
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const apiKey = request.headers['x-internal-api-key'];

    if (!apiKey) {
      throw new UnauthorizedException('No internal API key provided');
    }

    if (!this.internalApiKey) {
      throw new UnauthorizedException('Internal API key not configured on server');
    }

    if (apiKey !== this.internalApiKey) {
      throw new UnauthorizedException('Invalid internal API key');
    }

    // Set a dummy user object for internal requests
    // This allows the endpoint to work with @CurrentUser() decorator
    request.user = {
      userId: 'internal-service',
      type: 'internal',
    };

    return true;
  }
}


