import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { json, type RequestHandler } from 'express';
import { CustomValidationPipe } from './common/pipes/validation.pipe';
import { helmetConfig } from './common/utils/helmet.config';
import { generalRateLimiter, authRateLimiter } from './common/utils/rate-limit.config';

// Import cookie-parser with require for better compatibility
const cookieParser = require('cookie-parser');

const logger = new Logger('Bootstrap');

/**
 * Setup global error handlers to catch unhandled exceptions and promise rejections
 */
function setupGlobalErrorHandlers() {
  // Handle uncaught exceptions
  process.on('uncaughtException', (error: Error) => {
    logger.error(
      `UNCAUGHT EXCEPTION - Application will exit: ${error.message}`,
      error.stack,
      'GlobalErrorHandler'
    );
    
    // Give time for logs to flush, then exit
    setTimeout(() => {
      process.exit(1);
    }, 1000);
  });

  // Handle unhandled promise rejections
  process.on('unhandledRejection', (reason: any) => {
    const errorMessage = reason?.message || String(reason);
    const errorStack = reason?.stack || 'No stack trace available';
    
    logger.error(
      `UNHANDLED PROMISE REJECTION: ${errorMessage}`,
      errorStack,
      'GlobalErrorHandler'
    );
  });

  // Handle SIGTERM (Docker stop signal)
  process.on('SIGTERM', async () => {
    logger.warn('SIGTERM received - Starting graceful shutdown...');
    try {
      await new Promise(resolve => setTimeout(resolve, 2000));
    } catch (error: any) {
      logger.error(`Error during shutdown delay: ${error.message}`);
    }
  });

  // Handle SIGINT (Ctrl+C)
  process.on('SIGINT', async () => {
    logger.warn('SIGINT received - Starting graceful shutdown...');
    try {
      await new Promise(resolve => setTimeout(resolve, 2000));
    } catch (error: any) {
      logger.error(`Error during shutdown delay: ${error.message}`);
    }
  });
}

/**
 * Setup periodic memory monitoring
 */
function setupMemoryMonitoring() {
  const MONITOR_INTERVAL = 5 * 60 * 1000; // Every 5 minutes
  
  setInterval(() => {
    const memUsage = process.memoryUsage();
    const formatBytes = (bytes: number) => Math.round(bytes / 1024 / 1024 * 100) / 100;
    
    logger.debug(
      `Memory usage - RSS: ${formatBytes(memUsage.rss)}MB, ` +
      `Heap Used: ${formatBytes(memUsage.heapUsed)}MB, ` +
      `Heap Total: ${formatBytes(memUsage.heapTotal)}MB, ` +
      `External: ${formatBytes(memUsage.external)}MB`
    );

    // Warn if memory usage is high (> 80% of heap)
    const heapUsagePercent = (memUsage.heapUsed / memUsage.heapTotal) * 100;
    if (heapUsagePercent > 80) {
      logger.warn(
        `High memory usage detected: ${heapUsagePercent.toFixed(2)}% of heap used ` +
        `(${formatBytes(memUsage.heapUsed)}MB / ${formatBytes(memUsage.heapTotal)}MB)`
      );
    }

    // Warn if RSS is very high (> 1GB)
    if (memUsage.rss > 1024 * 1024 * 1024) {
      logger.warn(
        `High RSS memory: ${formatBytes(memUsage.rss)}MB - Consider investigating memory leaks`
      );
    }
  }, MONITOR_INTERVAL);

  logger.debug('Memory monitoring enabled (every 5 minutes)');
}

/**
 * Validate that all required secrets are present and meet security standards
 * Fails fast to prevent insecure deployments from starting
 */
function validateRequiredSecrets(): void {
  // Critical secrets that are ALWAYS required
  const requiredSecrets = [
    'JWT_SECRET',
    'INTERNAL_API_KEY',
    'DATABASE_URL',
  ];

  const missing = requiredSecrets.filter(secret => !process.env[secret]);

  if (missing.length > 0) {
    logger.error('❌ FATAL: Missing required environment variables:');
    missing.forEach(secret => logger.error(`   - ${secret}`));
    logger.error('\nApplication cannot start without these secrets.');
    logger.error('Please check your .env file or environment configuration.');
    process.exit(1);
  }

  // Validate secret strength for JWT_SECRET
  const jwtSecret = process.env.JWT_SECRET;
  if (jwtSecret && jwtSecret.length < 32) {
    logger.error('❌ FATAL: JWT_SECRET must be at least 32 characters long for security.');
    logger.error(`Current length: ${jwtSecret.length} characters`);
    logger.error('\nGenerate a strong secret using: node -e "console.log(require(\'crypto\').randomBytes(64).toString(\'base64\'))"');
    process.exit(1);
  }

  // Validate secret strength for INTERNAL_API_KEY
  const internalApiKey = process.env.INTERNAL_API_KEY;
  if (internalApiKey && internalApiKey.length < 32) {
    logger.error('❌ FATAL: INTERNAL_API_KEY must be at least 32 characters long for security.');
    logger.error(`Current length: ${internalApiKey.length} characters`);
    logger.error('\nGenerate a strong secret using: node -e "console.log(require(\'crypto\').randomBytes(64).toString(\'base64\'))"');
    process.exit(1);
  }

  logger.log('✅ All required secrets validated');
}

/**
 * Cleanup zombie processes on startup (placeholder).
 * Chromium/Puppeteer has been removed from production image to save ~700MB.
 */
async function cleanupZombieProcesses() {
  logger.debug('Zombie process cleanup: no Chromium in container, skipping.');
}

async function bootstrap() {
  try {
    // Validate required secrets FIRST - fail fast if configuration is insecure
    validateRequiredSecrets();

    // Clean up zombie processes
    await cleanupZombieProcesses();

    // Setup global error handlers
    setupGlobalErrorHandlers();

    // Setup memory monitoring
    setupMemoryMonitoring();

    logger.debug('Starting NestJS application bootstrap...');

    // Configure log levels based on environment
    // Production: error, warn, log only (exclude debug, verbose)
    // Development: all levels including debug and verbose
    const isProduction = process.env.NODE_ENV === 'production';
    const logLevels: ('error' | 'warn' | 'log' | 'debug' | 'verbose')[] = isProduction
      ? ['error', 'warn', 'log']
      : ['error', 'warn', 'log', 'debug', 'verbose'];

    const app = await NestFactory.create(AppModule, {
      logger: logLevels,
    });

    const preventApiCaching: RequestHandler = (_request, response, next) => {
      response.setHeader('Cache-Control', 'private, no-store');
      next();
    };
    app.use('/api', preventApiCaching);

    // Raise body limit for E2E simulate-message endpoint so base64 media
    // (images/audio/video) does not hit the default ~100KB Express limit.
    // Register the scoped parser first so the global parser below does not
    // swallow large E2E payloads with its default limit.
    app.use('/api/e2e/simulate-message', json({ limit: '30mb' }));

    // Standard JSON body parser for all other API routes.
    app.use(json());

    // Apply security headers (Helmet)
    app.use(helmetConfig);

    // Enable cookie parser for httpOnly cookie support
    app.use(cookieParser());

    // Get ConfigService for rate limiting configuration
    const configService = app.get(ConfigService);

    // Configure CORS with environment-based origin restrictions
    // IMPORTANT: CORS must be configured BEFORE rate limiting so that
    // 429 responses also include proper CORS headers
    const corsAllowedOrigins = process.env.CORS_ALLOWED_ORIGINS
      ? process.env.CORS_ALLOWED_ORIGINS.split(',').map(origin => origin.trim())
      : ['http://localhost:5173', 'http://localhost:5174'];

    // Log CORS configuration for debugging
    logger.log(`CORS Allowed Origins: ${corsAllowedOrigins.join(', ')}`);

    app.enableCors({
      origin: (origin: string | undefined, callback: (err: Error | null, allow?: boolean) => void) => {
        // Allow requests with no origin (mobile apps, curl, etc.)
        if (!origin) return callback(null, true);

        // Log incoming origin for debugging
        logger.debug(`CORS check for origin: ${origin}`);

        // Check if origin is in allowed list
        if (corsAllowedOrigins.indexOf(origin) !== -1) {
          logger.debug(`CORS allowed: ${origin}`);
          callback(null, true);
        } else {
          // In development, also allow common local variations
          const isDevelopment = process.env.NODE_ENV !== 'production';
          if (isDevelopment) {
            // Allow localhost and 127.0.0.1 on any port for development
            const isLocalhost = origin.match(/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/);
            if (isLocalhost) {
              logger.debug(`CORS allowed (localhost dev bypass): ${origin}`);
              return callback(null, true);
            }
          }

          logger.warn(`CORS blocked: ${origin} - Not in allowed list`);
          callback(new Error('Not allowed by CORS policy'));
        }
      },
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'Accept', 'Origin', 'X-WhatsApp-Account-Id'],
      exposedHeaders: ['Authorization'],
      maxAge: 86400, // 24 hours
    });

    // Apply general rate limiting AFTER CORS
    // This ensures 429 responses include proper CORS headers
    app.use(generalRateLimiter(configService));

    // Apply global validation pipe
    app.useGlobalPipes(new CustomValidationPipe());

    // Global prefix for API routes (exclude root)
    app.setGlobalPrefix('api', { exclude: ['/'] });

    // Enable graceful shutdown
    app.enableShutdownHooks();

    const port = process.env.PORT || 3000;
    await app.listen(port, '0.0.0.0'); // Listen on all interfaces for remote access
    
    logger.log(`✅ Backend API running on http://localhost:${port}`);
    
    // Notify PM2 that the application is ready
    if (process.send) {
      process.send('ready');
    }

  } catch (error: any) {
    logger.error(
      `Failed to bootstrap application: ${error.message}`,
      error.stack,
      'Bootstrap'
    );
    process.exit(1);
  }
}

// Wrap bootstrap in try-catch for extra safety
bootstrap().catch((error) => {
  logger.error(
    `Bootstrap promise rejected: ${error.message}`,
    error.stack,
    'Bootstrap'
  );
  process.exit(1);
});

