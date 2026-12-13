import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { FrameExtractionService } from './frame-extraction.service';

// Mock fluent-ffmpeg
jest.mock('fluent-ffmpeg', () => {
  const mockFfmpeg = jest.fn();
  const mockFfprobe = jest.fn();
  (mockFfmpeg as any).ffprobe = mockFfprobe;
  return { __esModule: true, default: mockFfmpeg, ffprobe: mockFfprobe };
});

jest.mock('fs/promises', () => ({
  stat: jest.fn(),
  mkdir: jest.fn(),
  unlink: jest.fn().mockResolvedValue(undefined),
  readdir: jest.fn().mockResolvedValue([]),
}));

describe('FrameExtractionService', () => {
  let service: FrameExtractionService;
  let mockConfigService: jest.Mocked<ConfigService>;

  const defaultConfig = {
    VIDEO_MAX_FRAMES: 5,
    VIDEO_FRAME_INTERVAL_SECONDS: 10,
    VIDEO_MAX_DURATION_SECONDS: 300,
    VIDEO_MAX_FILE_SIZE_MB: 50,
    VIDEO_FRAME_WIDTH: 854,
    VIDEO_KEYFRAME_HARD_CAP: 120,
  };

  const getMockFfmpeg = () => require('fluent-ffmpeg').default as jest.Mock;
  const getMockFfprobe = () => require('fluent-ffmpeg').ffprobe as jest.Mock;
  const getMockStat = () => require('fs/promises').stat as jest.Mock;
  const getMockReaddir = () => require('fs/promises').readdir as jest.Mock;

  /** Chainable ffmpeg builder mock that fires the 'end' handler on success. */
  const okBuilder = () => {
    const builder: any = {
      inputOptions: jest.fn().mockReturnThis(),
      seekInput: jest.fn().mockReturnThis(),
      noVideo: jest.fn().mockReturnThis(),
      outputOptions: jest.fn().mockReturnThis(),
      output: jest.fn().mockReturnThis(),
      on: jest.fn().mockImplementation((event: string, handler: any) => {
        if (event === 'end') handler();
        return builder;
      }),
      run: jest.fn(),
    };
    return builder;
  };

  const probeDuration = (seconds: number | null) =>
    getMockFfprobe().mockImplementation((_p: string, cb: any) =>
      cb(null, { format: { duration: seconds } }),
    );

  beforeEach(async () => {
    jest.clearAllMocks();
    getMockReaddir().mockResolvedValue([]);
    require('fs/promises').unlink.mockResolvedValue(undefined);

    mockConfigService = {
      get: jest.fn((key: string) => defaultConfig[key as keyof typeof defaultConfig]),
    } as any;

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        FrameExtractionService,
        { provide: ConfigService, useValue: mockConfigService },
      ],
    }).compile();
    service = module.get<FrameExtractionService>(FrameExtractionService);
  });

  describe('Input validation', () => {
    it('throws when the file size exceeds the max', async () => {
      getMockStat().mockResolvedValue({ size: 60 * 1024 * 1024 } as any);
      await expect(
        service.extractFrames({ videoPath: '/video.mp4', outputDir: '/tmp/frames' }),
      ).rejects.toThrow('exceeds maximum 50MB');
    });

    it('throws when the duration exceeds the max', async () => {
      getMockStat().mockResolvedValue({ size: 10 * 1024 * 1024 } as any);
      probeDuration(400);
      await expect(
        service.extractFrames({ videoPath: '/video.mp4', outputDir: '/tmp/frames' }),
      ).rejects.toThrow('exceeds maximum 300s');
    });

    it('throws for a missing/invalid video file', async () => {
      getMockStat().mockRejectedValue(new Error('ENOENT: no such file'));
      await expect(
        service.extractFrames({ videoPath: '/nope.mp4', outputDir: '/tmp/frames' }),
      ).rejects.toThrow('ENOENT');
    });
  });

  describe('Keyframe extraction (primary path)', () => {
    beforeEach(() => {
      getMockStat().mockResolvedValue({ size: 10 * 1024 * 1024 } as any);
      probeDuration(60);
    });

    it('extracts keyframes in a single -skip_frame nokey pass', async () => {
      getMockFfmpeg().mockReturnValue(okBuilder());
      getMockReaddir().mockResolvedValue(['video_kf_001.jpg', 'video_kf_002.jpg', 'video_kf_003.jpg']);

      const result = await service.extractFrames({ videoPath: '/video.mp4', outputDir: '/tmp/frames' });

      expect(result.frameCount).toBe(3);
      const builder = getMockFfmpeg().mock.results[0].value;
      expect(builder.inputOptions).toHaveBeenCalledWith(['-skip_frame nokey']);
      // Single pass — only one ffmpeg() invocation (no fallback).
      expect(getMockFfmpeg()).toHaveBeenCalledTimes(1);
    });

    it('subsamples evenly to VIDEO_MAX_FRAMES and deletes the rest', async () => {
      getMockFfmpeg().mockReturnValue(okBuilder());
      const produced = Array.from({ length: 12 }, (_, i) => `video_kf_${String(i + 1).padStart(3, '0')}.jpg`);
      getMockReaddir().mockResolvedValue(produced);

      const result = await service.extractFrames({ videoPath: '/video.mp4', outputDir: '/tmp/frames' });

      expect(result.frameCount).toBe(5);
      expect(require('fs/promises').unlink).toHaveBeenCalledTimes(7); // 12 - 5 dropped
    });

    it('honors VIDEO_MAX_FRAMES from config', async () => {
      mockConfigService.get.mockImplementation((key: string) =>
        key === 'VIDEO_MAX_FRAMES' ? 3 : defaultConfig[key as keyof typeof defaultConfig],
      );
      getMockFfmpeg().mockReturnValue(okBuilder());
      getMockReaddir().mockResolvedValue(
        Array.from({ length: 10 }, (_, i) => `video_kf_${String(i + 1).padStart(3, '0')}.jpg`),
      );

      const result = await service.extractFrames({ videoPath: '/video.mp4', outputDir: '/tmp/frames' });
      expect(result.frameCount).toBe(3);
    });
  });

  describe('Fallback to fixed-interval sampling', () => {
    beforeEach(() => {
      getMockStat().mockResolvedValue({ size: 10 * 1024 * 1024 } as any);
      probeDuration(60);
    });

    it('uses timestamp seeking when no keyframes are produced', async () => {
      getMockFfmpeg().mockReturnValue(okBuilder());
      getMockReaddir().mockResolvedValue([]); // keyframe pass yields nothing

      const result = await service.extractFrames({ videoPath: '/video.mp4', outputDir: '/tmp/frames' });

      // Fallback extracts maxFrames via per-timestamp seekInput.
      expect(result.frameCount).toBe(5);
      const builders = getMockFfmpeg().mock.results.map((r) => r.value);
      const usedSeek = builders.some((b) => b.seekInput.mock.calls.length > 0);
      expect(usedSeek).toBe(true);
    });
  });

  describe('Video metadata', () => {
    beforeEach(() => getMockStat().mockResolvedValue({ size: 10 * 1024 * 1024 } as any));

    it('returns the probed duration', async () => {
      probeDuration(45.5);
      getMockFfmpeg().mockReturnValue(okBuilder());
      getMockReaddir().mockResolvedValue(['video_kf_001.jpg']);
      const result = await service.extractFrames({ videoPath: '/video.mp4', outputDir: '/tmp/frames' });
      expect(result.duration).toBe(45.5);
    });

    it('throws when duration metadata is missing', async () => {
      probeDuration(null);
      await expect(
        service.extractFrames({ videoPath: '/video.mp4', outputDir: '/tmp/frames' }),
      ).rejects.toThrow('Could not determine video duration');
    });

    it('throws when ffprobe fails', async () => {
      getMockFfprobe().mockImplementation((_p: string, cb: any) => cb(new Error('bad input'), null));
      await expect(
        service.extractFrames({ videoPath: '/video.mp4', outputDir: '/tmp/frames' }),
      ).rejects.toThrow('Failed to probe video');
    });
  });

  describe('Audio track', () => {
    it('hasAudioStream reflects ffprobe stream types', async () => {
      getMockFfprobe().mockImplementation((_p: string, cb: any) =>
        cb(null, { streams: [{ codec_type: 'video' }, { codec_type: 'audio' }] }),
      );
      expect(await service.hasAudioStream('/video.mp4')).toBe(true);

      getMockFfprobe().mockImplementation((_p: string, cb: any) =>
        cb(null, { streams: [{ codec_type: 'video' }] }),
      );
      expect(await service.hasAudioStream('/video.mp4')).toBe(false);
    });

    it('hasAudioStream returns false when ffprobe errors', async () => {
      getMockFfprobe().mockImplementation((_p: string, cb: any) => cb(new Error('boom'), null));
      expect(await service.hasAudioStream('/video.mp4')).toBe(false);
    });

    it('extractAudioTrack returns null when there is no audio stream', async () => {
      getMockFfprobe().mockImplementation((_p: string, cb: any) => cb(null, { streams: [{ codec_type: 'video' }] }));
      expect(await service.extractAudioTrack('/video.mp4', '/tmp')).toBeNull();
    });

    it('extractAudioTrack writes an .m4a when audio is present', async () => {
      getMockFfprobe().mockImplementation((_p: string, cb: any) => cb(null, { streams: [{ codec_type: 'audio' }] }));
      getMockFfmpeg().mockReturnValue(okBuilder());

      const out = await service.extractAudioTrack('/video.mp4', '/tmp');

      expect(out).toBe('/tmp/video_audio.m4a');
      const builder = getMockFfmpeg().mock.results[0].value;
      expect(builder.noVideo).toHaveBeenCalled();
    });
  });
});
