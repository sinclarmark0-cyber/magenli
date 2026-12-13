// baileys is ESM-only; stub it so jest can load modules that import its types
jest.mock('baileys', () => ({
  DisconnectReason: {},
  WAMessageStubType: {},
  proto: {},
}));

import { ProfilePictureService } from './profile-picture.service';

describe('ProfilePictureService LID fallback', () => {
  const accountId = 'acc-1';
  const userId = 'user-1';
  const lid = '99445806993549@lid';
  const pn = '972500000000@s.whatsapp.net';

  let whatsappManagerService: {
    resolveContact: jest.Mock;
    resolveLidToPn: jest.Mock;
    getClientForAccount: jest.Mock;
  };
  let whatsappMessageOperations: { fetchProfilePictureUrl: jest.Mock };
  let profilePictureStorage: {
    getBuffer: jest.Mock;
    save: jest.Mock;
    getRecord: jest.Mock;
    getRefreshCandidatesAllAccounts: jest.Mock;
  };
  let prisma: { message: { findFirst: jest.Mock } };
  let service: ProfilePictureService;

  const originalFetch = global.fetch;

  beforeEach(() => {
    whatsappManagerService = {
      resolveContact: jest.fn().mockReturnValue(undefined),
      resolveLidToPn: jest.fn(),
      getClientForAccount: jest.fn().mockResolvedValue({}),
    };
    whatsappMessageOperations = {
      fetchProfilePictureUrl: jest.fn(),
    };
    profilePictureStorage = {
      getBuffer: jest.fn().mockResolvedValue(null),
      save: jest.fn().mockResolvedValue({ version: 7 }),
      getRecord: jest.fn(),
      getRefreshCandidatesAllAccounts: jest.fn(),
    };
    prisma = {
      message: { findFirst: jest.fn().mockResolvedValue(null) },
    };

    service = new ProfilePictureService(
      whatsappManagerService as any,
      whatsappMessageOperations as any,
      profilePictureStorage as any,
      prisma as any,
    );
  });

  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it('resolves an unknown LID via lidMapping and fetches the picture by PN JID', async () => {
    whatsappManagerService.resolveLidToPn.mockResolvedValue(pn);
    whatsappMessageOperations.fetchProfilePictureUrl.mockResolvedValue('https://cdn.example/pic.jpg');
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      arrayBuffer: async () => new Uint8Array([1, 2, 3, 4]).buffer,
      headers: { get: () => 'image/jpeg' },
    } as any);

    const result = await service.getProfilePictureWithVersion(accountId, userId, lid);

    expect(whatsappManagerService.resolveLidToPn).toHaveBeenCalledWith(accountId, userId, lid);
    // Picture must be fetched via the resolved PN JID, never the raw LID
    expect(whatsappMessageOperations.fetchProfilePictureUrl).toHaveBeenCalledWith(pn, expect.anything());
    expect(profilePictureStorage.save).toHaveBeenCalledWith(
      accountId,
      pn,
      expect.any(Buffer),
      'image/jpeg',
    );
    expect(result).not.toBeNull();
    expect(result!.contentType).toBe('image/jpeg');
  });

  it('still returns null when the LID cannot be resolved anywhere', async () => {
    whatsappManagerService.resolveLidToPn.mockResolvedValue(null);

    const result = await service.getProfilePictureWithVersion(accountId, userId, lid);

    expect(result).toBeNull();
    // Raw LIDs must never reach Baileys
    expect(whatsappMessageOperations.fetchProfilePictureUrl).not.toHaveBeenCalled();
  });
});
