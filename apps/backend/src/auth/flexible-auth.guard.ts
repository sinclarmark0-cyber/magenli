import {
  Injectable,
  CanActivate,
  ExecutionContext,
  UnauthorizedException,
  Logger,
} from '@nestjs/common';
import * as jwt from 'jsonwebtoken';

/**
 * Flexible guard that accepts either JWT token OR internal API key
 * Useful for endpoints that need to be called by both users and internal services
 */
@Injectable()
export class FlexibleAuthGuard implements CanActivate {
  private readonly logger = new Logger(FlexibleAuthGuard.name);

  constructor() {
    this.logger.log(`FlexibleAuthGuard initialized`);
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();

    // Get values from environment directly
    const internalApiKey = process.env.INTERNAL_API_KEY;
    const jwtSecret = process.env.JWT_SECRET;

    if (!internalApiKey) {
      throw new Error('FATAL: INTERNAL_API_KEY environment variable is required but not set.');
    }
    if (!jwtSecret) {
      throw new Error('FATAL: JWT_SECRET environment variable is required but not set.');
    }
    
    // Check if request has internal API key header
    const apiKey = request.headers['x-internal-api-key'];
    
    // Try internal API key first if present
    if (apiKey) {
      if (!internalApiKey) {
        this.logger.error('[canActivate] Internal API key not configured on server');
        throw new UnauthorizedException('Internal API key not configured on server');
      }
      
      if (apiKey !== internalApiKey) {
        this.logger.error('[canActivate] Invalid internal API key');
        throw new UnauthorizedException('Invalid internal API key');
      }
      
      // Set a dummy user object for internal requests
      request.user = {
        userId: 'internal-service',
        type: 'internal',
      };
      
      return true;
    }
    
    // Otherwise, try JWT auth
    const token = this.extractToken(request);
    
    if (!token) {
      throw new UnauthorizedException('No token provided');
    }
    
    try {
      const decoded = jwt.verify(token, jwtSecret);
      request.user = decoded;
      return true;
    } catch (error) {
      this.logger.error('[canActivate] Invalid token');
      throw new UnauthorizedException('Invalid token');
    }
  }
  
  private extractToken(request: any): string | null {
    // Priority 1: Read from httpOnly cookie (most secure)
    if (request.cookies?.token) {
      return request.cookies.token;
    }

    // Priority 2: Fallback to signed cookies
    if (request.signedCookies?.token) {
      return request.signedCookies.token;
    }

    // Priority 3: Fallback to Authorization header
    const authHeader = request.headers.authorization;
    if (authHeader) {
      return authHeader.replace('Bearer ', '');
    }

    return null;
  }
}


