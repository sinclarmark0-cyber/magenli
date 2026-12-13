import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import axios from 'axios';
import { createWriteStream } from 'fs';
import { copyFile } from 'fs/promises';
import * as path from 'path';

/**
 * Options for downloading media files
 */
export interface MediaDownloadOptions {
  /** The URL to download from (file://, local://, http://, https://) */
  url: string;
  /** Message ID for backend API calls and filename generation */
  messageId: string;
  /** Directory to save the downloaded file */
  tempDir: string;
  /** Default file extension if not extractable from URL */
  defaultExtension: string;
  /** Media type for logging purposes */
  mediaType: 'audio' | 'image' | 'video';
  /** Whether to extract extension from URL (default: false for audio, true for image) */
  extractExtension?: boolean;
}

/**
 * MediaDownloadService consolidates the media download logic that was
 * previously duplicated in audio-processor and image-processor services.
 *
 * Supports three download sources:
 * 1. file:// - Copies from local filesystem (for testing)
 * 2. local:// - Downloads from backend via internal API
 * 3. http(s):// - Downloads from external URLs
 *
 * This eliminates ~90 lines of duplicated code from each processor.
 */
@Injectable()
export class MediaDownloadService {
  private readonly logger = new Logger(MediaDownloadService.name);

  constructor(private configService: ConfigService) {}

  /**
   * Download media file from URL to local temp directory.
   *
   * @param options - Download options including URL, destination, and media type
   * @returns Path to downloaded file, or null on error
   */
  async downloadMedia(options: MediaDownloadOptions): Promise<string | null> {
    const {
      url,
      messageId,
      tempDir,
      defaultExtension,
      mediaType,
      extractExtension = false,
    } = options;

    try {
      this.logger.debug(`Downloading ${mediaType} from: ${url}`);

      // Determine file extension
      const ext = extractExtension
        ? this.extractExtensionFromUrl(url, defaultExtension)
        : defaultExtension;

      // Generate temp file path
      const fileName = `${messageId}_${Date.now()}${ext}`;
      const filePath = path.join(tempDir, fileName);

      // Route to appropriate download method
      if (url.startsWith('file://')) {
        return await this.downloadFromFile(url, filePath, mediaType);
      } else if (url.startsWith('local://')) {
        return await this.downloadFromBackend(url, messageId, filePath, mediaType);
      } else {
        return await this.downloadFromHttp(url, filePath, mediaType);
      }
    } catch (error) {
      this.logger.error(`Failed to download ${mediaType}: ${error.message}`, error.stack);
      return null;
    }
  }

  /**
   * Download from local filesystem (file:// URLs).
   * Used primarily for integration testing.
   */
  private async downloadFromFile(
    url: string,
    filePath: string,
    mediaType: string,
  ): Promise<string> {
    // Remove file:// prefix to get the actual path
    const sourcePath = url.replace(/^file:\/\//, '');

    this.logger.debug(`Copying ${mediaType} from local file: ${sourcePath} -> ${filePath}`);

    try {
      await copyFile(sourcePath, filePath);
      this.logger.debug(`${mediaType} file copied from local filesystem to: ${filePath}`);
      return filePath;
    } catch (error) {
      this.logger.error(`Failed to copy ${mediaType} from local file: ${error.message}`, {
        sourcePath,
        filePath,
        errorCode: error.code,
      });
      throw error;
    }
  }

  /**
   * Extract file extension from URL, with fallback to default.
   */
  private extractExtensionFromUrl(url: string, defaultExt: string): string {
    try {
      if (url.startsWith('file://')) {
        const filePath = url.replace(/^file:\/\//, '');
        return path.extname(filePath) || defaultExt;
      } else if (url.startsWith('local://')) {
        const localPath = url.replace('local://', '');
        return path.extname(localPath) || defaultExt;
      } else {
        const urlPath = new URL(url).pathname;
        return path.extname(urlPath) || defaultExt;
      }
    } catch {
      return defaultExt;
    }
  }

  /**
   * Download from backend via internal API (local:// URLs).
   */
  private async downloadFromBackend(
    url: string,
    messageId: string,
    filePath: string,
    mediaType: string,
  ): Promise<string> {
    const backendUrl =
      this.configService.get<string>('BACKEND_INTERNAL_URL') || 'http://localhost:3000';
    const internalApiKey = this.configService.get<string>('INTERNAL_API_KEY');

    this.logger.debug(`Downloading from backend: ${backendUrl}/api/messages/${messageId}/media`);

    try {
      const response = await axios.get(`${backendUrl}/api/messages/${messageId}/media`, {
        responseType: 'stream',
        timeout: 30000,
        headers: {
          'x-internal-api-key': internalApiKey,
        },
      });

      return await this.writeStreamToFile(response.data, filePath, mediaType, 'backend');
    } catch (error) {
      this.logger.error(`Failed to download from backend: ${error.message}`, {
        backendUrl,
        messageId,
        hasApiKey: !!internalApiKey,
        errorCode: error.code,
        errorStatus: error.response?.status,
      });
      throw error;
    }
  }

  /**
   * Download from HTTP/HTTPS URL.
   */
  private async downloadFromHttp(
    url: string,
    filePath: string,
    mediaType: string,
  ): Promise<string> {
    const response = await axios.get(url, {
      responseType: 'stream',
      timeout: 30000,
    });

    return await this.writeStreamToFile(response.data, filePath, mediaType, 'HTTP');
  }

  /**
   * Write a readable stream to file with proper error handling.
   */
  private writeStreamToFile(
    stream: NodeJS.ReadableStream,
    filePath: string,
    mediaType: string,
    source: string,
  ): Promise<string> {
    return new Promise((resolve, reject) => {
      const writer = createWriteStream(filePath);

      // Handle stream errors
      stream.on('error', (error: Error) => {
        this.logger.error(`Stream error while downloading ${mediaType} from ${source}: ${error.message}`);
        writer.destroy(error);
      });

      stream.pipe(writer);

      writer.on('finish', () => {
        this.logger.debug(`${mediaType} file downloaded from ${source} to: ${filePath}`);
        resolve(filePath);
      });

      writer.on('error', (error) => {
        this.logger.error(`Failed to write ${mediaType} file: ${error.message}`);
        reject(error);
      });
    });
  }
}
