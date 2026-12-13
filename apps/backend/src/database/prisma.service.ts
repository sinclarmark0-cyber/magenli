import { Injectable, OnModuleInit, OnModuleDestroy, Logger } from '@nestjs/common';
import { PrismaClient, Prisma } from '@prisma/client';
import { ConfigService } from '@nestjs/config';

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PrismaService.name);

  constructor(private configService: ConfigService) {
    // SQLite doesn't need connection pooling - it's file-based and synchronous
    super({
      log: [
        { emit: 'event', level: 'query' },
        { emit: 'event', level: 'error' },
        { emit: 'event', level: 'warn' },
      ],
    });

    this.logger.log('Prisma configured for SQLite');
  }

  async onModuleInit() {
    await this.$connect();
    
    // Log slow queries (>1s) for debugging
    // Note: Query timeouts are handled via statement_timeout in DATABASE_URL
    (this.$on as any)('query', (e: Prisma.QueryEvent) => {
      if (e.duration > 1000) {
        this.logger.warn(`Slow query detected (${e.duration}ms): ${e.query.substring(0, 200)}...`);
      }
    });

    (this.$on as any)('error', (e: Prisma.LogEvent) => {
      this.logger.error(`Prisma error: ${e.message}`);
    });

    (this.$on as any)('warn', (e: Prisma.LogEvent) => {
      this.logger.warn(`Prisma warning: ${e.message}`);
    });

    this.logger.debug('Prisma client initialized with query logging');
    
    // Warm up the Neon database to prevent cold start delays
    try {
      await this.$queryRaw`SELECT 1`;
    } catch (error: any) {
      this.logger.warn(`Database warm-up query failed: ${error.message}`);
    }
  }

  async onModuleDestroy() {
    this.logger.debug('PrismaService onModuleDestroy called - waiting for pending queries...');
    
    try {
      // Give pending queries a chance to complete
      await new Promise(resolve => setTimeout(resolve, 1000));
      
      await this.$disconnect();
      this.logger.debug('Prisma client disconnected successfully');
    } catch (error: any) {
      this.logger.error(`Error during Prisma disconnect: ${error.message}`, error.stack);
      // Don't throw - we're shutting down anyway
    }
  }
}

