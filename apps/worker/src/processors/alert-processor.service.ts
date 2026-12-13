import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ForwardingService } from '../services/forwarding.service';
import { PrismaService } from '../database/prisma.service';
import { RateLimitService } from '../services/rate-limit.service';

@Injectable()
export class AlertProcessorService implements OnModuleInit {
  private readonly logger = new Logger(AlertProcessorService.name);
  private isProcessing = false;
  private processingInterval: NodeJS.Timeout | null = null;

  constructor(
    private forwardingService: ForwardingService,
    private rateLimitService: RateLimitService,
    private prisma: PrismaService,
  ) {}

  onModuleInit() {
    // Start processing alerts
    this.startProcessing();
  }

  /**
   * Start the alert processing loop
   */
  startProcessing() {
    this.logger.log('Starting alert processor...');

    // Process immediately on start
    this.processAlerts();

    // Then check every 30 seconds
    this.processingInterval = setInterval(() => {
      this.processAlerts();
    }, 30000); // 30 seconds
  }

  /**
   * Stop the alert processing loop
   */
  stopProcessing() {
    if (this.processingInterval) {
      clearInterval(this.processingInterval);
      this.processingInterval = null;
      this.logger.log('Alert processor stopped');
    }
  }

  /**
   * Process pending alerts
   */
  async processAlerts() {
    if (this.isProcessing) {
      this.logger.debug('Alert processing already in progress, skipping...');
      return;
    }

    this.isProcessing = true;

    try {
      // Get unforwarded detections
      const unforwarded = await this.prisma.detection.findMany({
        where: {
          isForwarded: false,
        },
        orderBy: {
          createdAt: 'asc',
        },
        take: 10, // Process up to 10 at a time
      });

      if (unforwarded.length === 0) {
        this.logger.debug('No pending alerts to process');
        return;
      }

      this.logger.log(`Processing ${unforwarded.length} pending alert(s)`);

      let successCount = 0;
      let rateLimitedCount = 0;
      let errorCount = 0;

      for (const detection of unforwarded) {
        try {
          const result = await this.forwardingService.forwardDetection(detection.id);

          if (result.success) {
            successCount++;
          } else if (result.rateLimited) {
            rateLimitedCount++;
            // If rate limited, stop processing more alerts
            this.logger.warn('Rate limit reached, stopping alert processing for this cycle');
            break;
          } else {
            errorCount++;
          }

          // Small delay between forwards to avoid overwhelming the system
          await this.sleep(1000);
        } catch (error) {
          this.logger.error(
            `Error processing detection ${detection.id}: ${error.message}`,
            error.stack
          );
          errorCount++;
        }
      }

      this.logger.log(
        `Alert processing complete: ${successCount} sent, ${rateLimitedCount} rate-limited, ${errorCount} errors`
      );

      // Cleanup old forward logs every hour (approximately)
      if (Math.random() < 0.05) { // 5% chance each cycle (30s * 20 = 10 min average)
        this.logger.log('Running forward log cleanup...');
        await this.rateLimitService.cleanupOldLogs();
      }
    } catch (error) {
      this.logger.error(`Error in alert processing loop: ${error.message}`, error.stack);
    } finally {
      this.isProcessing = false;
    }
  }

  /**
   * Manual trigger for alert processing (useful for testing)
   */
  async triggerProcessing() {
    this.logger.log('Manual alert processing triggered');
    await this.processAlerts();
  }

  /**
   * Sleep helper
   */
  private sleep(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }
}

