import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { AlertProcessorService } from './processors/alert-processor.service';
import { CleanupService } from './services/cleanup.service';
import { Logger } from '@nestjs/common';
import { ValidationPipe } from '@nestjs/common';
import { json } from 'express';

async function bootstrap() {
  const logger = new Logger('Worker');

  try {
    // Configure log levels based on environment
    // Production: error, warn, log only (exclude debug)
    // Development: all levels including debug
    const isProduction = process.env.NODE_ENV === 'production';
    const logLevels: ('error' | 'warn' | 'log' | 'debug')[] = isProduction
      ? ['error', 'warn', 'log']
      : ['error', 'warn', 'log', 'debug'];

    const app = await NestFactory.create(AppModule, {
      logger: logLevels,
    });

    // Raise JSON body limit: /worker/analyze-user-insights receives up to 500
    // full messages from the backend, which exceeds the ~100KB default.
    app.use(json({ limit: '5mb' }));

    // Enable global validation pipe
    app.useGlobalPipes(new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }));

    // Get services for graceful shutdown
    const alertProcessor = app.get(AlertProcessorService);
    const cleanupService = app.get(CleanupService);

    // Start HTTP server for worker endpoints
    const port = process.env.WORKER_PORT || 3001;
    await app.listen(port, '0.0.0.0');
    logger.log(`Worker HTTP server running on http://localhost:${port}`);
    logger.log('All processors registered and running via pg-boss');

    // Handle graceful shutdown
    const shutdown = async () => {
      logger.log('Shutdown signal received, shutting down gracefully...');
      alertProcessor.stopProcessing();
      cleanupService.stopCleanupTask();
      await app.close();
      process.exit(0);
    };

    process.on('SIGTERM', shutdown);
    process.on('SIGINT', shutdown);

    // Keep process alive
    await new Promise(() => {});
  } catch (error) {
    logger.error(`Failed to start worker: ${error.message}`, error.stack);
    process.exit(1);
  }
}

bootstrap();

