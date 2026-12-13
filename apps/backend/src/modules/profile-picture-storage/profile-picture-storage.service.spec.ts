import { Test, TestingModule } from '@nestjs/testing';
import { NotFoundException } from '@nestjs/common';
import { Readable } from 'stream';
import { ProfilePictureStorageService } from './profile-picture-storage.service';
import { PrismaService } from '../../database/prisma.service';
import { LocalMediaService } from '../media-storage/local-media.service';

describe('ProfilePictureStorageService', () => {
  let service: ProfilePictureStorageService;

  const mockPrismaService = {
    profilePicture: {
      findUnique: jest.fn(),
      findMany: jest.fn(),
      upsert: jest.fn(),
      delete: jest.fn(),
    },
  };

  const mockLocalMediaService = {
    saveMedia: jest.fn(),
    getMediaStream: jest.fn(),
    deleteMedia: jest.fn(),
  };

  const accountId = 'account-1';
  const jid = '12345@s.whatsapp.net';
  const existingRecord = {
    id: 'pp-1',
    accountId,
    jid,
    version: 3,
    mediaKey: 'profile-pictures/account-1/12345_s.whatsapp.net-v3.jpg',
    contentType: 'image/jpeg',
    fileSize: 1234,
    fetchedAt: new Date('2026-01-01'),
    updatedAt: new Date('2026-01-01'),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ProfilePictureStorageService,
        { provide: PrismaService, useValue: mockPrismaService },
        { provide: LocalMediaService, useValue: mockLocalMediaService },
      ],
    }).compile();

    service = module.get<ProfilePictureStorageService>(ProfilePictureStorageService);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  describe('save', () => {
    const buffer = Buffer.from('new-image');

    it('writes the new file and updates the record before deleting the old file', async () => {
      mockPrismaService.profilePicture.findUnique.mockResolvedValue(existingRecord);
      mockPrismaService.profilePicture.upsert.mockImplementation(({ update }) =>
        Promise.resolve({ ...existingRecord, ...update }),
      );
      mockLocalMediaService.saveMedia.mockResolvedValue(undefined);
      mockLocalMediaService.deleteMedia.mockResolvedValue(undefined);

      const record = await service.save(accountId, jid, buffer, 'image/jpeg');

      expect(record.version).toBe(4);
      expect(mockLocalMediaService.deleteMedia).toHaveBeenCalledWith(existingRecord.mediaKey);

      // Ordering: new file written and DB updated before the old file is removed
      const saveOrder = mockLocalMediaService.saveMedia.mock.invocationCallOrder[0];
      const upsertOrder = mockPrismaService.profilePicture.upsert.mock.invocationCallOrder[0];
      const deleteOrder = mockLocalMediaService.deleteMedia.mock.invocationCallOrder[0];
      expect(saveOrder).toBeLessThan(upsertOrder);
      expect(upsertOrder).toBeLessThan(deleteOrder);
    });

    it('keeps the previous file and record when writing the new file fails', async () => {
      mockPrismaService.profilePicture.findUnique.mockResolvedValue(existingRecord);
      mockLocalMediaService.saveMedia.mockRejectedValue(new Error('disk full'));

      await expect(service.save(accountId, jid, buffer, 'image/jpeg')).rejects.toThrow('disk full');

      expect(mockLocalMediaService.deleteMedia).not.toHaveBeenCalled();
      expect(mockPrismaService.profilePicture.upsert).not.toHaveBeenCalled();
    });

    it('does not attempt to delete an old file for a first-time save', async () => {
      mockPrismaService.profilePicture.findUnique.mockResolvedValue(null);
      mockPrismaService.profilePicture.upsert.mockImplementation(({ create }) =>
        Promise.resolve({ ...existingRecord, ...create, version: 0 }),
      );
      mockLocalMediaService.saveMedia.mockResolvedValue(undefined);

      const record = await service.save(accountId, jid, buffer, 'image/jpeg');

      expect(record.version).toBe(0);
      expect(mockLocalMediaService.deleteMedia).not.toHaveBeenCalled();
    });
  });

  describe('getBuffer', () => {
    it('returns the stored image', async () => {
      mockPrismaService.profilePicture.findUnique.mockResolvedValue(existingRecord);
      mockLocalMediaService.getMediaStream.mockResolvedValue({
        stream: Readable.from([Buffer.from('image-bytes')]),
        contentType: 'image/jpeg',
        contentLength: 11,
      });

      const result = await service.getBuffer(accountId, jid);

      expect(result).not.toBeNull();
      expect(result!.data.toString()).toBe('image-bytes');
      expect(result!.version).toBe(3);
    });

    it('keeps the record and returns null when the file is missing', async () => {
      mockPrismaService.profilePicture.findUnique.mockResolvedValue(existingRecord);
      mockLocalMediaService.getMediaStream.mockRejectedValue(
        new NotFoundException(`Media file not found: ${existingRecord.mediaKey}`),
      );

      const result = await service.getBuffer(accountId, jid);

      expect(result).toBeNull();
      // The record must survive a missing file so the profile-picture endpoint
      // can fall through to a fresh WhatsApp fetch instead of giving up forever.
      expect(mockPrismaService.profilePicture.delete).not.toHaveBeenCalled();
    });

    it('keeps the record on transient read errors', async () => {
      mockPrismaService.profilePicture.findUnique.mockResolvedValue(existingRecord);
      mockLocalMediaService.getMediaStream.mockRejectedValue(new Error('EIO: i/o error'));

      const result = await service.getBuffer(accountId, jid);

      expect(result).toBeNull();
      expect(mockPrismaService.profilePicture.delete).not.toHaveBeenCalled();
    });

    it('returns null when no record exists', async () => {
      mockPrismaService.profilePicture.findUnique.mockResolvedValue(null);

      const result = await service.getBuffer(accountId, jid);

      expect(result).toBeNull();
      expect(mockLocalMediaService.getMediaStream).not.toHaveBeenCalled();
    });
  });

  describe('deleteAllForAccount', () => {
    it('deletes every stored file for the account', async () => {
      mockPrismaService.profilePicture.findMany.mockResolvedValue([
        { mediaKey: 'profile-pictures/account-1/a-v0.jpg' },
        { mediaKey: 'profile-pictures/account-1/b-v2.jpg' },
      ]);
      mockLocalMediaService.deleteMedia.mockResolvedValue(undefined);

      const deleted = await service.deleteAllForAccount(accountId);

      expect(deleted).toBe(2);
      expect(mockLocalMediaService.deleteMedia).toHaveBeenCalledWith('profile-pictures/account-1/a-v0.jpg');
      expect(mockLocalMediaService.deleteMedia).toHaveBeenCalledWith('profile-pictures/account-1/b-v2.jpg');
    });

    it('continues past individual file deletion failures', async () => {
      mockPrismaService.profilePicture.findMany.mockResolvedValue([
        { mediaKey: 'profile-pictures/account-1/a-v0.jpg' },
        { mediaKey: 'profile-pictures/account-1/b-v2.jpg' },
      ]);
      mockLocalMediaService.deleteMedia
        .mockRejectedValueOnce(new Error('EACCES'))
        .mockResolvedValueOnce(undefined);

      const deleted = await service.deleteAllForAccount(accountId);

      expect(deleted).toBe(1);
      expect(mockLocalMediaService.deleteMedia).toHaveBeenCalledTimes(2);
    });
  });
});
