import { Controller, Delete, Param, UseGuards, Logger } from '@nestjs/common';
import { LocalMediaService } from '../media-storage/local-media.service';
import { InternalApiGuard } from '../../guards/internal-api.guard';

/**
 * Internal API controller for media operations
 * Protected by InternalApiGuard - only accessible with valid x-internal-api-key header
 */
@Controller('api/internal/media')
@UseGuards(InternalApiGuard)
export class InternalMediaController {
  private readonly logger = new Logger(InternalMediaController.name);

  constructor(private localMediaService: LocalMediaService) {}

  /**
   * Delete a media file by its key
   * Called by worker when deleting non-harmful messages in privacy mode
   */
  @Delete(':mediaKey')
  async deleteMedia(@Param('mediaKey') mediaKey: string): Promise<{ success: boolean }> {
    this.logger.debug(`Internal API: Deleting media ${mediaKey}`);

    try {
      await this.localMediaService.deleteMedia(mediaKey);
      return { success: true };
    } catch (error) {
      this.logger.error(`Failed to delete media ${mediaKey}: ${error.message}`);
      throw error;
    }
  }
}
