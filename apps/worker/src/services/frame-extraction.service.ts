import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import ffmpeg from 'fluent-ffmpeg';
import * as path from 'path';
import { stat, readdir, unlink } from 'fs/promises';

export interface FrameExtractionResult {
  framePaths: string[];
  duration: number;
  frameCount: number;
}

export interface FrameExtractionOptions {
  /** Path to the video file */
  videoPath: string;
  /** Directory to save extracted frames */
  outputDir: string;
  /** Maximum number of frames to extract (default: 5) */
  maxFrames?: number;
  /** Interval in seconds between frames (default: 10) */
  frameIntervalSeconds?: number;
  /** Maximum video duration to process in seconds (default: 300 = 5 minutes) */
  maxDurationSeconds?: number;
  /** Maximum file size in MB (default: 50) */
  maxFileSizeMB?: number;
  /** Output frame width (default: 1280 for 720p) */
  frameWidth?: number;
}

/**
 * FrameExtractionService handles video frame extraction using ffmpeg.
 * It probes video metadata and extracts sample frames at specified intervals.
 */
@Injectable()
export class FrameExtractionService {
  private readonly logger = new Logger(FrameExtractionService.name);

  constructor(private configService: ConfigService) {}

  /**
   * Extract sample frames from a video file
   * @param options Frame extraction configuration
   * @returns Array of extracted frame file paths with metadata
   */
  async extractFrames(options: FrameExtractionOptions): Promise<FrameExtractionResult> {
    const {
      videoPath,
      outputDir,
      maxFrames = Number(this.configService.get<number>('VIDEO_MAX_FRAMES') ?? 5),
      frameIntervalSeconds = Number(this.configService.get<number>('VIDEO_FRAME_INTERVAL_SECONDS') ?? 10),
      maxDurationSeconds = Number(this.configService.get<number>('VIDEO_MAX_DURATION_SECONDS') ?? 300),
      maxFileSizeMB = Number(this.configService.get<number>('VIDEO_MAX_FILE_SIZE_MB') ?? 50),
      frameWidth = Number(this.configService.get<number>('VIDEO_FRAME_WIDTH') ?? 1280),
    } = options;

    try {
      this.logger.debug(`Starting frame extraction for video: ${videoPath}`);

      // Check file size
      const stats = await stat(videoPath);
      const fileSizeMB = stats.size / (1024 * 1024);
      if (fileSizeMB > maxFileSizeMB) {
        throw new Error(
          `Video file size ${fileSizeMB.toFixed(2)}MB exceeds maximum ${maxFileSizeMB}MB`,
        );
      }

      // Probe video to get duration
      const duration = await this.getVideoDuration(videoPath);
      this.logger.debug(`Video duration: ${duration.toFixed(2)}s`);

      // Check duration limit
      if (duration > maxDurationSeconds) {
        throw new Error(
          `Video duration ${duration.toFixed(2)}s exceeds maximum ${maxDurationSeconds}s`,
        );
      }

      // Primary path (accuracy plan P2): sample KEYFRAMES instead of a fixed
      // time grid. `-skip_frame nokey` makes the decoder skip non-keyframes, so
      // this is a cheap single pass on the 1-vCPU family box (no full decode),
      // and keyframes track the encoder's own scene cuts — distinct visual
      // content rather than arbitrary 10s marks. We then subsample evenly to
      // maxFrames. Caveat: very long, keyframe-dense clips are front-biased by
      // the hard cap; videos are capped at maxDurationSeconds anyway.
      let framePaths = await this.extractKeyframes(
        videoPath,
        outputDir,
        maxFrames,
        frameWidth,
      );

      // Fallback: some containers/codecs expose no usable keyframes to the
      // skip_frame path. Fall back to the original fixed-interval extraction so
      // we never silently analyze zero frames.
      if (framePaths.length === 0) {
        this.logger.warn(
          'Keyframe extraction produced no frames; falling back to fixed-interval sampling',
        );
        const timestamps = this.calculateFrameTimestamps(
          duration,
          frameIntervalSeconds,
          maxFrames,
        );
        if (timestamps.length === 0) {
          this.logger.warn('No frames to extract (video too short)');
          return { framePaths: [], duration, frameCount: 0 };
        }
        framePaths = await this.extractFramesAtTimestamps(
          videoPath,
          outputDir,
          timestamps,
          frameWidth,
        );
      }

      this.logger.log(
        `Successfully extracted ${framePaths.length} frames from video (duration: ${duration.toFixed(2)}s)`,
      );

      return {
        framePaths,
        duration,
        frameCount: framePaths.length,
      };
    } catch (error) {
      this.logger.error(`Failed to extract frames from video: ${error.message}`, error.stack);
      throw error;
    }
  }

  /**
   * Extract keyframes in a single cheap pass, then subsample evenly to
   * maxFrames. `-skip_frame nokey` tells the decoder to skip non-keyframes
   * (no full decode) and `-vsync vfr` writes one image per kept frame. A hard
   * cap bounds disk/CPU for pathological keyframe-dense clips.
   */
  private async extractKeyframes(
    videoPath: string,
    outputDir: string,
    maxFrames: number,
    frameWidth: number,
  ): Promise<string[]> {
    const hardCap = Number(
      this.configService.get<number>('VIDEO_KEYFRAME_HARD_CAP') ?? 120,
    );
    const videoBasename = path.basename(videoPath, path.extname(videoPath));
    const prefix = `${videoBasename}_kf_`;
    const outputPattern = path.join(outputDir, `${prefix}%03d.jpg`);

    await new Promise<void>((resolve, reject) => {
      ffmpeg(videoPath)
        .inputOptions(['-skip_frame nokey']) // decode keyframes only (cheap)
        .outputOptions([
          '-an', // ignore audio in this pass
          '-vsync vfr', // one output image per kept (key)frame
          `-vf scale=${frameWidth}:-2`,
          '-q:v 2',
          `-frames:v ${hardCap}`,
        ])
        .output(outputPattern)
        .on('end', () => resolve())
        .on('error', (err) => reject(new Error(`ffmpeg keyframe error: ${err.message}`)))
        .run();
    }).catch((err) => {
      this.logger.warn(`Keyframe extraction failed: ${err.message}`);
    });

    // Collect produced frames (sorted by the %03d index baked into the name).
    const produced = (await readdir(outputDir))
      .filter((f) => f.startsWith(prefix) && f.endsWith('.jpg'))
      .sort()
      .map((f) => path.join(outputDir, f));

    if (produced.length <= maxFrames) {
      return produced;
    }

    // Subsample evenly across the produced keyframes (keep first & last),
    // deleting the rest so the caller only sees maxFrames.
    const keepIdx = new Set<number>();
    for (let i = 0; i < maxFrames; i++) {
      keepIdx.add(Math.round((i * (produced.length - 1)) / (maxFrames - 1)));
    }
    const kept: string[] = [];
    await Promise.all(
      produced.map(async (framePath, idx) => {
        if (keepIdx.has(idx)) {
          kept.push(framePath);
        } else {
          await unlink(framePath).catch(() => undefined);
        }
      }),
    );
    return kept.sort();
  }

  /**
   * Whether the video carries an audio stream worth transcribing.
   */
  hasAudioStream(videoPath: string): Promise<boolean> {
    return new Promise((resolve) => {
      ffmpeg.ffprobe(videoPath, (err, metadata) => {
        if (err) {
          this.logger.warn(`ffprobe (audio check) failed: ${err.message}`);
          resolve(false);
          return;
        }
        const hasAudio = (metadata.streams ?? []).some(
          (s) => s.codec_type === 'audio',
        );
        resolve(hasAudio);
      });
    });
  }

  /**
   * Extract the audio track to a small mono file for transcription
   * (accuracy plan P2 — a video's harm is often in the speech, which the
   * frame path never sees). Re-encodes with the native AAC encoder (always
   * available, no external lib) at 16 kHz mono — cheap on CPU and tiny on
   * disk. Returns the output path, or null if there is no audio stream.
   */
  async extractAudioTrack(videoPath: string, outputDir: string): Promise<string | null> {
    if (!(await this.hasAudioStream(videoPath))) {
      this.logger.debug(`No audio stream in ${videoPath}; skipping audio extraction`);
      return null;
    }
    const videoBasename = path.basename(videoPath, path.extname(videoPath));
    const outputPath = path.join(outputDir, `${videoBasename}_audio.m4a`);

    return new Promise<string | null>((resolve, reject) => {
      ffmpeg(videoPath)
        .noVideo() // -vn
        .outputOptions(['-ac 1', '-ar 16000', '-c:a aac', '-q:a 4'])
        .output(outputPath)
        .on('end', () => resolve(outputPath))
        .on('error', (err) => reject(new Error(`ffmpeg audio extract error: ${err.message}`)))
        .run();
    });
  }

  /**
   * Get video duration using ffprobe
   * @param videoPath Path to the video file
   * @returns Duration in seconds
   */
  private getVideoDuration(videoPath: string): Promise<number> {
    return new Promise((resolve, reject) => {
      ffmpeg.ffprobe(videoPath, (err, metadata) => {
        if (err) {
          this.logger.error(`ffprobe error: ${err.message}`);
          reject(new Error(`Failed to probe video: ${err.message}`));
          return;
        }

        const duration = metadata.format.duration;
        if (!duration || duration <= 0) {
          reject(new Error('Could not determine video duration'));
          return;
        }

        resolve(duration);
      });
    });
  }

  /**
   * Calculate frame extraction timestamps distributed evenly across the video.
   *
   * For videos longer than maxFrames * intervalSeconds, frames are taken at
   * fixed intervals starting from a small offset (0.5s) to avoid black/opening
   * frames while still capturing early content.
   *
   * For shorter videos, timestamps are distributed evenly to ensure at least
   * one frame is always extracted (unless duration is effectively zero).
   *
   * @param duration Total video duration in seconds
   * @param intervalSeconds Desired interval between frames
   * @param maxFrames Maximum number of frames to extract
   * @returns Array of timestamps in seconds
   */
  private calculateFrameTimestamps(
    duration: number,
    intervalSeconds: number,
    maxFrames: number,
  ): number[] {
    const timestamps: number[] = [];
    const startOffset = 0.5; // skip very first frame to avoid black screens

    if (duration <= startOffset) {
      return timestamps; // video too short to extract anything
    }

    const usableDuration = duration - startOffset;

    if (usableDuration <= maxFrames * intervalSeconds) {
      // Short video: distribute frames evenly across usable duration
      const numFrames = Math.min(maxFrames, Math.ceil(usableDuration / 2));
      const step = usableDuration / numFrames;

      for (let i = 1; i <= numFrames; i++) {
        const timestamp = Math.min(startOffset + i * step, duration - 0.1);
        if (timestamp >= startOffset) {
          timestamps.push(parseFloat(timestamp.toFixed(2)));
        }
      }
    } else {
      // Long video: use fixed intervals from startOffset
      let currentTime = startOffset;

      while (currentTime < duration && timestamps.length < maxFrames) {
        const timestamp = Math.min(currentTime, duration - 0.1);
        if (timestamp >= startOffset) {
          timestamps.push(parseFloat(timestamp.toFixed(2)));
        }
        currentTime += intervalSeconds;
      }
    }

    return timestamps;
  }

  /**
   * Extract frames at specific timestamps
   * @param videoPath Path to the video file
   * @param outputDir Directory to save frames
   * @param timestamps Array of timestamps in seconds
   * @param frameWidth Output frame width
   * @returns Array of extracted frame file paths
   */
  private async extractFramesAtTimestamps(
    videoPath: string,
    outputDir: string,
    timestamps: number[],
    frameWidth: number,
  ): Promise<string[]> {
    const framePaths: string[] = [];
    const videoBasename = path.basename(videoPath, path.extname(videoPath));

    // Extract each frame sequentially to avoid memory spikes
    for (let i = 0; i < timestamps.length; i++) {
      const timestamp = timestamps[i];
      const framePath = path.join(outputDir, `${videoBasename}_frame_${i + 1}.jpg`);

      try {
        await this.extractSingleFrame(videoPath, timestamp, framePath, frameWidth);
        framePaths.push(framePath);
        this.logger.debug(`Extracted frame ${i + 1}/${timestamps.length} at ${timestamp}s`);
      } catch (error) {
        this.logger.warn(
          `Failed to extract frame ${i + 1} at ${timestamp}s: ${error.message}`,
        );
        // Continue with next frame instead of failing completely
      }
    }

    return framePaths;
  }

  /**
   * Extract a single frame at a specific timestamp
   * @param videoPath Path to the video file
   * @param timestamp Timestamp in seconds
   * @param outputPath Output file path
   * @param frameWidth Output frame width
   */
  private extractSingleFrame(
    videoPath: string,
    timestamp: number,
    outputPath: string,
    frameWidth: number,
  ): Promise<void> {
    return new Promise((resolve, reject) => {
      ffmpeg(videoPath)
        .seekInput(timestamp)
        .outputOptions([
          '-frames:v 1', // Extract only one frame
          '-q:v 1', // JPEG quality (1 = highest quality, ~95%+)
          `-vf scale=${frameWidth}:-2`, // Scale width, height auto (divisible by 2 for codec compat)
        ])
        .output(outputPath)
        .on('end', () => {
          resolve();
        })
        .on('error', (err) => {
          reject(new Error(`ffmpeg error: ${err.message}`));
        })
        .run();
    });
  }
}
