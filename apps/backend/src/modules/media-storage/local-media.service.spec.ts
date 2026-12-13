import * as fs from 'fs/promises';
import * as os from 'os';
import * as path from 'path';
import { LocalMediaService } from './local-media.service';

describe('LocalMediaService cleanup', () => {
  let service: LocalMediaService;
  let storageDir: string;

  const OLD_MTIME = new Date(Date.now() - 60 * 24 * 60 * 60 * 1000); // 60 days ago

  const mockConfigService = {
    get: jest.fn((key: string) => {
      if (key === 'MEDIA_STORAGE_DIR') return storageDir;
      return undefined; // defaults: 24h interval, 30 days max age
    }),
  };

  async function createFile(relativePath: string, mtime?: Date): Promise<string> {
    const fullPath = path.join(storageDir, relativePath);
    await fs.mkdir(path.dirname(fullPath), { recursive: true });
    await fs.writeFile(fullPath, Buffer.from('test-image-data'));
    if (mtime) {
      await fs.utimes(fullPath, mtime, mtime);
    }
    return fullPath;
  }

  async function fileExists(relativePath: string): Promise<boolean> {
    try {
      await fs.access(path.join(storageDir, relativePath));
      return true;
    } catch {
      return false;
    }
  }

  beforeEach(async () => {
    storageDir = await fs.mkdtemp(path.join(os.tmpdir(), 'local-media-spec-'));
    service = new LocalMediaService(mockConfigService as any);
  });

  afterEach(async () => {
    service.onModuleDestroy();
    await fs.rm(storageDir, { recursive: true, force: true });
    jest.clearAllMocks();
  });

  it('deletes old files under media/ but keeps profile-pictures/ regardless of age', async () => {
    await createFile('media/user1/image/old.jpg', OLD_MTIME);
    await createFile('media/user1/image/fresh.jpg');
    await createFile('profile-pictures/account1/12345_s.whatsapp.net-v0.jpg', OLD_MTIME);
    await createFile('profile-pictures/account1/67890_s.whatsapp.net-v2.jpg', OLD_MTIME);

    await (service as any).performCleanup();

    expect(await fileExists('media/user1/image/old.jpg')).toBe(false);
    expect(await fileExists('media/user1/image/fresh.jpg')).toBe(true);
    expect(await fileExists('profile-pictures/account1/12345_s.whatsapp.net-v0.jpg')).toBe(true);
    expect(await fileExists('profile-pictures/account1/67890_s.whatsapp.net-v2.jpg')).toBe(true);
  });

  it('still cleans old files in other top-level directories', async () => {
    await createFile('media/user2/video/ancient.mp4', OLD_MTIME);

    await (service as any).performCleanup();

    expect(await fileExists('media/user2/video/ancient.mp4')).toBe(false);
  });
});
