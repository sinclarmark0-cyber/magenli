// baileys is ESM-only; stub it so jest can load the service
jest.mock('baileys', () => ({
  __esModule: true,
  default: jest.fn(() => ({
    ev: { on: jest.fn() },
    end: jest.fn(),
  })),
  Browsers: { ubuntu: jest.fn(() => ({})) },
  useMultiFileAuthState: jest.fn(async () => ({
    state: { creds: {}, keys: { get: jest.fn(), set: jest.fn() } },
    saveCreds: jest.fn(),
  })),
  fetchLatestBaileysVersion: jest.fn(async () => ({ version: [2, 3000, 0], isLatest: true })),
}));

import * as fs from 'fs/promises';
import * as os from 'os';
import * as path from 'path';
import makeWASocket, { useMultiFileAuthState } from 'baileys';
import { WhatsAppClientLifecycleService } from './whatsapp-client-lifecycle.service';
import { resolveAuthDir } from './whatsapp-auth-path';

describe('WhatsAppClientLifecycleService auth directory', () => {
  const accountId = '892daf3b-ad32-47b7-ac26-a11503d1e9c8';
  const userId = 'user-1';

  let tempRoot: string;
  let baileysAuthDir: string;

  beforeEach(async () => {
    tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'wa-lifecycle-spec-'));
    baileysAuthDir = path.join(tempRoot, 'baileys-auth');
  });

  afterEach(async () => {
    await fs.rm(tempRoot, { recursive: true, force: true });
    jest.clearAllMocks();
  });

  function createService(authDir?: string) {
    const configService = {
      get: jest.fn((key: string) => (key === 'BAILEYS_AUTH_DIR' ? authDir : undefined)),
    };
    const prisma = { whatsAppAccount: { findMany: jest.fn() } };
    const authStore = { deleteAuthState: jest.fn(), flushAll: jest.fn() };
    return new WhatsAppClientLifecycleService(configService as any, authStore as any, prisma as any);
  }

  it('writes auth state under BAILEYS_AUTH_DIR and creates the account directory', async () => {
    const service = createService(baileysAuthDir);
    const expectedDir = path.join(baileysAuthDir, accountId);

    const client = await service.createClientForAccount(accountId, userId, jest.fn());

    expect(client).not.toBeNull();
    expect(useMultiFileAuthState).toHaveBeenCalledWith(expectedDir);
    expect(makeWASocket).toHaveBeenCalledWith(expect.objectContaining({ auth: expect.any(Object) }));
    const stat = await fs.stat(expectedDir);
    expect(stat.isDirectory()).toBe(true);
  });

  it('finds creds.json under BAILEYS_AUTH_DIR during hasValidAuthFiles', async () => {
    const service = createService(baileysAuthDir);
    const expectedDir = path.join(baileysAuthDir, accountId);

    expect(await service.hasValidAuthFiles(accountId)).toBe(false);

    await fs.mkdir(expectedDir, { recursive: true });
    await fs.writeFile(path.join(expectedDir, 'creds.json'), '{}');

    expect(await service.hasValidAuthFiles(accountId)).toBe(true);
  });

  it('falls back to ./baileys-auth under process.cwd() when BAILEYS_AUTH_DIR is unset', () => {
    expect(resolveAuthDir({ get: () => undefined } as any, accountId)).toBe(
      path.join(process.cwd(), 'baileys-auth', accountId),
    );
  });
});
