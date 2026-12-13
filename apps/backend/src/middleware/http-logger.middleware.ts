import { Injectable, NestMiddleware, Logger } from '@nestjs/common';

@Injectable()
export class HttpLoggerMiddleware implements NestMiddleware {
  private logger = new Logger('HTTP');

  use(req: any, res: any, next: () => void) {
    const { method, originalUrl } = req;
    const startTime = Date.now();

    // Only log errors and slow requests (>1s)
    res.on('finish', () => {
      const { statusCode } = res;
      const responseTime = Date.now() - startTime;
      
      // Log errors (4xx, 5xx) or slow requests
      if (statusCode >= 400 || responseTime > 1000) {
        this.logger.warn(
          `${method} ${originalUrl} ${statusCode} - ${responseTime}ms`
        );
      }
    });

    next();
  }
}

