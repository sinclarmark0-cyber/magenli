import { Injectable, Logger, NotFoundException, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createReadStream, createWriteStream } from 'fs';
import * as fs from 'fs/promises';
import * as path from 'path';
import { Readable } from 'stream';

@Injectable()
export class LocalMediaService implements OnModuleDestroy {
  private readonly logger = new Logger(LocalMediaService.name);
  private readonly storageDir: string;
  private cleanupTimer: NodeJS.Timeout | null = null;
  private readonly CLEANUP_INTERVAL_MS: number;
  private readonly MAX_FILE_AGE_DAYS: number;
  // Top-level directories excluded from age-based cleanup. Profile pictures
  // are kept as a permanent fallback for when WhatsApp fetches fail; their
  // lifecycle is managed by ProfilePictureStorageService (overwrite on refresh,
  // delete on account removal).
  private readonly CLEANUP_EXCLUDED_DIRS = ['profile-pictures'];

  constructor(private configService: ConfigService) {
    // Default to ./media for local dev, /app/media for Docker
    const defaultDir = process.env.NODE_ENV === 'production' ? '/app/media' : './media';
    this.storageDir = path.resolve(this.configService.get<string>('MEDIA_STORAGE_DIR') || defaultDir);

    // Cleanup configuration: default to daily cleanup of files older than 30 days
    this.CLEANUP_INTERVAL_MS = parseInt(
      this.configService.get<string>('MEDIA_CLEANUP_INTERVAL_HOURS') || '24',
      10
    ) * 60 * 60 * 1000;

    this.MAX_FILE_AGE_DAYS = parseInt(
      this.configService.get<string>('MEDIA_MAX_AGE_DAYS') || '30',
      10
    );

    this.logger.log(`Local media storage initialized at: ${this.storageDir}`);
    this.logger.log(
      `Media cleanup: every ${this.CLEANUP_INTERVAL_MS / (60 * 60 * 1000)}h, ` +
      `max age ${this.MAX_FILE_AGE_DAYS} days`
    );
  }

  onModuleDestroy() {
    if (this.cleanupTimer) {
      clearInterval(this.cleanupTimer);
      this.cleanupTimer = null;
      this.logger.debug('Stopped media cleanup timer');
    }
  }

  /**
   * Validate that a media key doesn't escape the storage directory
   * Prevents path traversal attacks
   */
  private validateMediaKey(mediaKey: string): void {
    // Check for null bytes (another attack vector)
    if (mediaKey.includes('\0')) {
      throw new Error(`Invalid media key: contains null byte`);
    }

    // Resolve the full path and normalize it
    const fullPath = path.resolve(this.storageDir, mediaKey);

    // Ensure the resolved path is within storageDir
    if (!fullPath.startsWith(this.storageDir + path.sep) && fullPath !== this.storageDir) {
      this.logger.error(
        `Path traversal attempt detected! mediaKey: ${mediaKey}, resolved to: ${fullPath}, storageDir: ${this.storageDir}`
      );
      throw new Error(`Invalid media key: path traversal detected`);
    }
  }

  /**
   * Initialize storage directory on module init
   */
  async onModuleInit() {
    try {
      await fs.mkdir(this.storageDir, { recursive: true });
      this.logger.log(`Storage directory ensured: ${this.storageDir}`);

      // Start periodic cleanup task
      this.startCleanupTask();

      // Run initial cleanup
      this.performCleanup().catch((error) => {
        this.logger.error(`Initial media cleanup failed: ${error.message}`);
      });
    } catch (error) {
      this.logger.error(`Failed to create storage directory: ${error.message}`, error.stack);
      throw error;
    }
  }

  /**
   * Start periodic cleanup task
   */
  private startCleanupTask() {
    if (this.cleanupTimer) {
      return; // Already started
    }

    this.cleanupTimer = setInterval(() => {
      this.performCleanup().catch((error) => {
        this.logger.error(`Scheduled media cleanup failed: ${error.message}`);
      });
    }, this.CLEANUP_INTERVAL_MS);

    this.logger.log('Started periodic media cleanup task');
  }

  /**
   * Perform cleanup of old media files
   */
  private async performCleanup(): Promise<void> {
    const startTime = Date.now();
    this.logger.log('Starting media cleanup task...');

    try {
      const maxAgeMs = this.MAX_FILE_AGE_DAYS * 24 * 60 * 60 * 1000;
      const cutoffTime = Date.now() - maxAgeMs;

      let deletedCount = 0;
      let scannedCount = 0;

      await this.cleanupDirectory(this.storageDir, cutoffTime, (deleted, scanned) => {
        deletedCount += deleted;
        scannedCount += scanned;
      });

      const duration = Date.now() - startTime;
      this.logger.log(
        `Media cleanup complete: scanned ${scannedCount} files, ` +
        `deleted ${deletedCount} old files (>${this.MAX_FILE_AGE_DAYS} days) ` +
        `in ${duration}ms`
      );
    } catch (error: any) {
      this.logger.error(`Media cleanup error: ${error.message}`, error.stack);
      throw error;
    }
  }

  /**
   * Recursively cleanup old files in a directory
   */
  private async cleanupDirectory(
    dirPath: string,
    cutoffTime: number,
    callback: (deleted: number, scanned: number) => void
  ): Promise<void> {
    try {
      const entries = await fs.readdir(dirPath, { withFileTypes: true });

      for (const entry of entries) {
        const fullPath = path.join(dirPath, entry.name);

        if (entry.isDirectory()) {
          // Skip excluded top-level directories (e.g. profile-pictures)
          if (dirPath === this.storageDir && this.CLEANUP_EXCLUDED_DIRS.includes(entry.name)) {
            this.logger.debug(`Skipping cleanup of excluded directory: ${entry.name}`);
            continue;
          }

          // Recursively cleanup subdirectories
          await this.cleanupDirectory(fullPath, cutoffTime, callback);

          // Remove empty directories
          try {
            const contents = await fs.readdir(fullPath);
            if (contents.length === 0) {
              await fs.rmdir(fullPath);
              this.logger.debug(`Removed empty directory: ${fullPath}`);
            }
          } catch (error: any) {
            // Ignore errors when checking/removing empty directories
          }
        } else if (entry.isFile()) {
          callback(0, 1); // Increment scanned count

          try {
            const stats = await fs.stat(fullPath);
            const fileAge = stats.mtimeMs;

            if (fileAge < cutoffTime) {
              await fs.unlink(fullPath);
              callback(1, 0); // Increment deleted count
              this.logger.debug(`Deleted old media file: ${fullPath} (age: ${Math.floor((Date.now() - fileAge) / (24 * 60 * 60 * 1000))} days)`);
            }
          } catch (error: any) {
            this.logger.warn(`Failed to process file ${fullPath}: ${error.message}`);
          }
        }
      }
    } catch (error: any) {
      this.logger.warn(`Failed to cleanup directory ${dirPath}: ${error.message}`);
    }
  }

  /**
   * Save media file to local storage
   * @param buffer File buffer
   * @param mediaKey Relative path for the file (e.g., media/userId/image/messageId-ts.jpg)
   * @param contentType MIME type
   * @returns mediaKey
   */
  async saveMedia(buffer: Buffer, mediaKey: string, contentType: string): Promise<string> {
    try {
      // SECURITY: Validate mediaKey to prevent path traversal
      this.validateMediaKey(mediaKey);

      const fullPath = path.join(this.storageDir, mediaKey);
      const dir = path.dirname(fullPath);

      // Ensure directory exists
      await fs.mkdir(dir, { recursive: true });

      // Write file
      await fs.writeFile(fullPath, buffer);

      this.logger.log(`Saved media to local storage: ${mediaKey} (${contentType})`);
      return mediaKey;
    } catch (error) {
      this.logger.error(`Failed to save media ${mediaKey}: ${error.message}`, error.stack);
      throw error;
    }
  }

  /**
   * Get media stream from local storage
   * @param mediaKey Relative path to the file
   * @returns Stream, content type, and content length
   */
  async getMediaStream(mediaKey: string): Promise<{ stream: Readable; contentType: string; contentLength: number }> {
    try {
      // SECURITY: Validate mediaKey to prevent path traversal
      this.validateMediaKey(mediaKey);

      const fullPath = path.join(this.storageDir, mediaKey);

      // Check if file exists
      try {
        await fs.access(fullPath);
      } catch {
        throw new NotFoundException(`Media file not found: ${mediaKey}`);
      }

      // Get file stats
      const stats = await fs.stat(fullPath);

      // Determine content type from extension
      const ext = path.extname(mediaKey).toLowerCase();
      const contentType = this.getContentTypeFromExtension(ext);

      // Create read stream
      const stream = createReadStream(fullPath);

      this.logger.debug(`Streaming media from local storage: ${mediaKey}`);

      return {
        stream,
        contentType,
        contentLength: stats.size,
      };
    } catch (error) {
      if (error instanceof NotFoundException) {
        throw error;
      }
      this.logger.error(`Failed to get media stream ${mediaKey}: ${error.message}`, error.stack);
      throw error;
    }
  }

  /**
   * Delete media file from local storage
   * @param mediaKey Relative path to the file
   */
  async deleteMedia(mediaKey: string): Promise<void> {
    try {
      // SECURITY: Validate mediaKey to prevent path traversal
      this.validateMediaKey(mediaKey);

      const fullPath = path.join(this.storageDir, mediaKey);

      try {
        await fs.unlink(fullPath);
        this.logger.log(`Deleted media from local storage: ${mediaKey}`);
      } catch (error) {
        // If file doesn't exist, consider it already deleted
        if (error.code === 'ENOENT') {
          this.logger.debug(`Media file already deleted or not found: ${mediaKey}`);
          return;
        }
        throw error;
      }
    } catch (error) {
      this.logger.error(`Failed to delete media ${mediaKey}: ${error.message}`, error.stack);
      throw error;
    }
  }

  /**
   * Delete multiple media files (batch operation)
   * @param mediaKeys Array of relative paths
   * @returns Number of successfully deleted files
   */
  async deleteMediaBatch(mediaKeys: string[]): Promise<number> {
    if (mediaKeys.length === 0) {
      return 0;
    }

    let deletedCount = 0;

    for (const key of mediaKeys) {
      try {
        await this.deleteMedia(key);
        deletedCount++;
      } catch (error) {
        // Log but continue with other deletions
        this.logger.warn(`Failed to delete media ${key}, continuing with others: ${error.message}`);
      }
    }

    this.logger.log(`Batch deleted ${deletedCount}/${mediaKeys.length} media files from local storage`);
    return deletedCount;
  }

  /**
   * Generate media key for a file
   * @param userId User ID
   * @param messageId Message ID
   * @param mediaType Media type (image, audio, video)
   * @param extension File extension
   * @returns Relative path for the media file
   */
  generateMediaKey(userId: string, messageId: string, mediaType: string, extension: string): string {
    const timestamp = Date.now();
    return `media/${userId}/${mediaType}/${messageId}-${timestamp}.${extension}`;
  }

  /**
   * Get media URL for storage
   * @param mediaKey Relative path
   * @returns URL with local:// protocol
   */
  getMediaUrl(mediaKey: string): string {
    return `local://${mediaKey}`;
  }

  /**
   * Check if a URL is a local storage URL
   * @param url URL to check
   * @returns boolean
   */
  isLocalUrl(url: string): boolean {
    return url.startsWith('local://');
  }

  /**
   * Extract media key from local:// URL
   * @param url Local storage URL
   * @returns Media key (relative path)
   */
  extractMediaKey(url: string): string {
    if (url.startsWith('local://')) {
      return url.replace('local://', '');
    }
    return url;
  }

  /**
   * Get content type from file extension
   */
  private getContentTypeFromExtension(ext: string): string {
    const mimeTypes: Record<string, string> = {
      '.jpg': 'image/jpeg',
      '.jpeg': 'image/jpeg',
      '.png': 'image/png',
      '.gif': 'image/gif',
      '.webp': 'image/webp',
      '.ogg': 'audio/ogg',
      '.opus': 'audio/opus',
      '.mp3': 'audio/mpeg',
      '.wav': 'audio/wav',
      '.mp4': 'video/mp4',
      '.webm': 'video/webm',
      '.avi': 'video/x-msvideo',
    };

    return mimeTypes[ext] || 'application/octet-stream';
  }
}

