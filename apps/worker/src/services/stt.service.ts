import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as fs from 'fs';
import { SonioxSttService } from './soniox-stt.service';

const DEFAULT_MAX_FILE_SIZE_MB = 25;

@Injectable()
export class SttService {
  private readonly logger = new Logger(SttService.name);
  private readonly maxFileSize: number;

  constructor(
    private readonly sonioxSttService: SonioxSttService,
    private readonly configService: ConfigService,
  ) {
    const rawSize =
      this.configService.get<string>('STT_MAX_FILE_SIZE_MB') ??
      this.configService.get<string>('GROQ_STT_MAX_FILE_SIZE_MB') ??
      String(DEFAULT_MAX_FILE_SIZE_MB);
    const maxFileSizeMb = Number.parseInt(rawSize, 10);
    const resolvedSizeMb = Number.isFinite(maxFileSizeMb) && maxFileSizeMb > 0
      ? maxFileSizeMb
      : DEFAULT_MAX_FILE_SIZE_MB;
    this.maxFileSize = resolvedSizeMb * 1024 * 1024;
  }

  /**
   * Transcribe an audio file directly via the Soniox async REST API.
   * Language hints and language identification come from SONIOX_LANGUAGE_HINTS
   * and SONIOX_ENABLE_LANGUAGE_ID.
   */
  async transcribeAudio(
    filePath: string,
    _accountId: string,
    _language?: string,
  ): Promise<string> {
    const stats = await fs.promises.stat(filePath);
    if (stats.size > this.maxFileSize) {
      throw new Error(
        `Audio file exceeds maximum size limit (${stats.size} bytes, max ${this.maxFileSize} bytes)`,
      );
    }

    this.logger.debug(`Starting STT transcription: file=${filePath} (${stats.size} bytes)`);
    const text = await this.sonioxSttService.transcribe(filePath);
    this.logger.debug(`STT transcription completed: ${text.length} characters`);
    return text;
  }
}
