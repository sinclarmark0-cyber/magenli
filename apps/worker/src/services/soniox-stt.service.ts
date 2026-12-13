import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as fs from 'fs';
import * as path from 'path';
import axios from 'axios';
import FormData from 'form-data';

/**
 * Direct Soniox STT client driving Soniox's async REST API:
 *   1. Upload file → file_id
 *   2. Create transcription job → tx_id
 *   3. Poll until completed
 *   4. Fetch transcript (join tokens)
 *   5. Cleanup (best-effort DELETE)
 *
 * Auth: Authorization: Bearer {SONIOX_API_KEY}
 */
@Injectable()
export class SonioxSttService {
  private readonly logger = new Logger(SonioxSttService.name);

  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly languageHints: string[];
  private readonly pollIntervalMs: number;
  private readonly pollTimeoutMs: number;
  private readonly enableLanguageId: boolean;

  constructor(private readonly configService: ConfigService) {
    this.apiKey = this.configService.get<string>('SONIOX_API_KEY') ?? '';

    this.baseUrl = (
      this.configService.get<string>('SONIOX_API_BASE') ?? 'https://api.soniox.com'
    ).replace(/\/+$/, '');

    const hintsRaw =
      this.configService.get<string>('SONIOX_LANGUAGE_HINTS') ?? 'he,en,ar,ru';
    this.languageHints = hintsRaw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    this.pollIntervalMs =
      (Number(this.configService.get<string>('SONIOX_POLL_INTERVAL_SECONDS')) || 1) * 1000;
    this.pollTimeoutMs =
      (Number(this.configService.get<string>('SONIOX_POLL_TIMEOUT_SECONDS')) || 120) * 1000;

    const enableIdRaw =
      this.configService.get<string>('SONIOX_ENABLE_LANGUAGE_ID') ?? 'true';
    this.enableLanguageId = ['true', '1'].includes(enableIdRaw.toLowerCase());

    if (this.apiKey) {
      this.logger.log(
        `Soniox STT initialized (base=${this.baseUrl}, hints=${this.languageHints.join(',')}, ` +
        `pollInterval=${this.pollIntervalMs}ms, pollTimeout=${this.pollTimeoutMs}ms, langId=${this.enableLanguageId})`,
      );
    } else {
      this.logger.warn('Soniox STT loaded without SONIOX_API_KEY — transcription calls will fail');
    }
  }

  /** Authorization headers for all Soniox API calls. */
  private get headers(): Record<string, string> {
    return { Authorization: `Bearer ${this.apiKey}` };
  }

  /**
   * Transcribe an audio file via the Soniox async REST API.
   * @returns The transcribed text (empty string if no speech detected).
   */
  async transcribe(filePath: string): Promise<string> {
    if (!this.apiKey) {
      throw new Error(
        'SONIOX_API_KEY environment variable is required. ' +
        'Get yours at https://console.soniox.com',
      );
    }

    let fileId: string | undefined;
    let txId: string | undefined;

    try {
      // Step 1: Upload file
      fileId = await this.uploadFile(filePath);
      this.logger.debug(`Soniox file uploaded: ${fileId}`);

      // Step 2: Create transcription job
      txId = await this.createTranscription(fileId);
      this.logger.debug(`Soniox transcription created: ${txId}`);

      // Step 3: Poll until complete
      await this.pollUntilComplete(txId);
      this.logger.debug(`Soniox transcription completed: ${txId}`);

      // Step 4: Fetch transcript
      const text = await this.fetchTranscript(txId);
      this.logger.debug(`Soniox transcript: ${text.length} characters`);
      return text;
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      this.logger.error(`Soniox STT failed: ${msg}`);
      throw new Error(`Soniox API error: ${msg}`);
    } finally {
      // Step 5: Best-effort cleanup
      await this.safeDelete(
        txId ? `${this.baseUrl}/v1/transcriptions/${txId}` : '',
        'transcription',
      );
      await this.safeDelete(
        fileId ? `${this.baseUrl}/v1/files/${fileId}` : '',
        'file',
      );
    }
  }

  /** Upload an audio file and return the file_id. */
  private async uploadFile(filePath: string): Promise<string> {
    const stream = fs.createReadStream(filePath);
    const fileName = path.basename(filePath);

    const form = new FormData();
    form.append('file', stream, fileName);

    try {
      const response = await axios.post<{ id: string }>(
        `${this.baseUrl}/v1/files`,
        form,
        {
          headers: { ...this.headers, ...form.getHeaders() },
          timeout: 60_000,
          maxContentLength: Infinity,
          maxBodyLength: Infinity,
        },
      );

      const id = response.data?.id;
      if (!id) {
        throw new Error('Soniox upload returned no file id');
      }
      return id;
    } finally {
      stream.destroy();
    }
  }

  /** Create an async transcription job and return the transcription id. */
  private async createTranscription(fileId: string): Promise<string> {
    const body: Record<string, unknown> = {
      model: 'stt-async-v4',
      file_id: fileId,
      language_hints: this.languageHints,
      enable_language_identification: this.enableLanguageId,
    };

    const response = await fetch(`${this.baseUrl}/v1/transcriptions`, {
      method: 'POST',
      headers: {
        ...this.headers,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });

    if (!response.ok) {
      const text = await response.text().catch(() => '');
      throw new Error(
        `Soniox create transcription failed (${response.status}): ${text}`,
      );
    }

    const data = (await response.json()) as { id?: string };
    const id = data.id;
    if (!id) {
      throw new Error('Soniox create transcription returned no id');
    }
    return id;
  }

  /** Poll the transcription status until completed or error. */
  private async pollUntilComplete(txId: string): Promise<void> {
    const deadline = Date.now() + this.pollTimeoutMs;

    while (Date.now() < deadline) {
      const response = await fetch(
        `${this.baseUrl}/v1/transcriptions/${txId}`,
        { headers: this.headers },
      );

      if (!response.ok) {
        const text = await response.text().catch(() => '');
        throw new Error(
          `Soniox poll failed (${response.status}): ${text}`,
        );
      }

      const data = (await response.json()) as {
        status: string;
        error_message?: string;
      };

      if (data.status === 'completed') {
        return;
      }

      if (data.status === 'error') {
        throw new Error(
          `Soniox transcription error: ${data.error_message ?? 'unknown'}`,
        );
      }

      // Still processing — wait and retry
      await new Promise((resolve) => setTimeout(resolve, this.pollIntervalMs));
    }

    throw new Error(
      `Soniox transcription timed out after ${this.pollTimeoutMs / 1000}s`,
    );
  }

  /** Fetch the completed transcript and join token text. */
  private async fetchTranscript(txId: string): Promise<string> {
    const response = await fetch(
      `${this.baseUrl}/v1/transcriptions/${txId}/transcript`,
      { headers: this.headers },
    );

    if (!response.ok) {
      const text = await response.text().catch(() => '');
      throw new Error(
        `Soniox fetch transcript failed (${response.status}): ${text}`,
      );
    }

    const data = (await response.json()) as {
      tokens?: Array<{ text: string }>;
    };

    if (!data.tokens || !Array.isArray(data.tokens)) {
      return '';
    }

    return data.tokens.map((t) => t.text).join('').trim();
  }

  /** Best-effort DELETE — logs warning on failure but never throws. */
  private async safeDelete(url: string, label: string): Promise<void> {
    if (!url) return;
    try {
      const response = await fetch(url, {
        method: 'DELETE',
        headers: this.headers,
      });
      if (!response.ok) {
        this.logger.warn(
          `Soniox cleanup: failed to delete ${label} (${response.status})`,
        );
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      this.logger.warn(`Soniox cleanup: failed to delete ${label}: ${msg}`);
    }
  }
}
