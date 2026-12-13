import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { LocalMediaService } from '../media-storage/local-media.service';
import { Readable } from 'stream';

/** Sanitize JID for use in filesystem paths (no @ or path separators) */
function sanitizeJidForPath(jid: string): string {
  return jid.replace(/@/g, '_').replace(/[^a-zA-Z0-9_.-]/g, '-');
}

/** Extension from content type */
function extensionFromContentType(contentType: string): string {
  const map: Record<string, string> = {
    'image/jpeg': 'jpg',
    'image/jpg': 'jpg',
    'image/png': 'png',
    'image/gif': 'gif',
    'image/webp': 'webp',
  };
  const base = contentType.split(';')[0].trim().toLowerCase();
  return map[base] || 'jpg';
}

export interface ProfilePictureRecord {
  id: string;
  accountId: string;
  jid: string;
  version: number;
  mediaKey: string;
  contentType: string;
  fileSize: number;
  fetchedAt: Date;
  updatedAt: Date;
}

/**
 * Persistent storage for WhatsApp profile pictures.
 * Saves to local filesystem via LocalMediaService and tracks metadata in ProfilePicture table.
 */
@Injectable()
export class ProfilePictureStorageService {
  private readonly logger = new Logger(ProfilePictureStorageService.name);
  private readonly PREFIX = 'profile-pictures';

  constructor(
    private readonly prisma: PrismaService,
    private readonly localMedia: LocalMediaService,
  ) {}

  /**
   * Generate a unique media key for a profile picture
   */
  generateMediaKey(accountId: string, jid: string, version: number, contentType: string): string {
    const ext = extensionFromContentType(contentType);
    const safe = sanitizeJidForPath(jid);
    return `${this.PREFIX}/${accountId}/${safe}-v${version}.${ext}`;
  }

  /**
   * Save or update profile picture. Writes the new file and updates the record
   * before deleting the old file, so a failure mid-way never loses the last
   * good image (versioned filenames guarantee old/new keys differ).
   */
  async save(
    accountId: string,
    jid: string,
    buffer: Buffer,
    contentType: string,
  ): Promise<ProfilePictureRecord> {
    const existing = await this.prisma.profilePicture.findUnique({
      where: { accountId_jid: { accountId, jid } },
    });

    const version = existing ? existing.version + 1 : 0;
    const mediaKey = this.generateMediaKey(accountId, jid, version, contentType);
    const fileSize = buffer.length;

    await this.localMedia.saveMedia(buffer, mediaKey, contentType);

    const record = await this.prisma.profilePicture.upsert({
      where: { accountId_jid: { accountId, jid } },
      create: {
        accountId,
        jid,
        version,
        mediaKey,
        contentType,
        fileSize,
      },
      update: {
        version,
        mediaKey,
        contentType,
        fileSize,
      },
    });

    if (existing?.mediaKey && existing.mediaKey !== mediaKey) {
      try {
        await this.localMedia.deleteMedia(existing.mediaKey);
      } catch (e: any) {
        this.logger.warn(`Failed to delete old profile picture file ${existing.mediaKey}: ${e.message}`);
      }
    }

    this.logger.debug(`Saved profile picture for ${jid} (account ${accountId}) version ${version}`);
    return record as ProfilePictureRecord;
  }

  /**
   * Get profile picture record by account and JID. Returns null if not found.
   */
  async getRecord(accountId: string, jid: string): Promise<ProfilePictureRecord | null> {
    const record = await this.prisma.profilePicture.findUnique({
      where: { accountId_jid: { accountId, jid } },
    });
    return record as ProfilePictureRecord | null;
  }

  /**
   * Get profile picture stream and metadata. Throws NotFoundException if not found.
   */
  async getStream(
    accountId: string,
    jid: string,
  ): Promise<{ stream: Readable; contentType: string; contentLength: number; version: number }> {
    const record = await this.getRecord(accountId, jid);
    if (!record) {
      throw new NotFoundException(`Profile picture not found for ${jid}`);
    }
    const { stream, contentType, contentLength } = await this.localMedia.getMediaStream(record.mediaKey);
    return { stream, contentType, contentLength, version: record.version };
  }

  /**
   * Get profile picture buffer and metadata. Returns null if not found.
   */
  async getBuffer(
    accountId: string,
    jid: string,
  ): Promise<{ data: Buffer; contentType: string; version: number } | null> {
    const record = await this.getRecord(accountId, jid);
    if (!record) return null;
    try {
      const { stream, contentType } = await this.localMedia.getMediaStream(record.mediaKey);
      const chunks: Buffer[] = [];
      for await (const chunk of stream) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      }
      return { data: Buffer.concat(chunks), contentType, version: record.version };
    } catch (e: any) {
      this.logger.warn(`Failed to read profile picture file ${record.mediaKey}: ${e.message}`);
      // Keep the DB record even when the file is missing. The profile-picture
      // endpoint will fall through to a fresh WhatsApp fetch instead of giving
      // up, and the record acts as a signal that this JID previously had a
      // picture (so refresh candidates still include it). Deleting the record
      // here made avatars vanish permanently whenever the underlying storage
      // was transient or the file was temporarily unavailable.
      return null;
    }
  }

  /**
   * Delete profile picture record and file. No-op if not found.
   */
  async delete(accountId: string, jid: string): Promise<void> {
    const record = await this.getRecord(accountId, jid);
    if (!record) return;
    try {
      await this.localMedia.deleteMedia(record.mediaKey);
    } catch (e: any) {
      this.logger.warn(`Failed to delete profile picture file ${record.mediaKey}: ${e.message}`);
    }
    await this.prisma.profilePicture.delete({
      where: { accountId_jid: { accountId, jid } },
    });
    this.logger.debug(`Deleted profile picture for ${jid} (account ${accountId})`);
  }

  /**
   * Find JIDs that need refresh (oldest updated first), limited by count.
   */
  async getRefreshCandidates(accountId: string, limit: number, olderThanHours: number): Promise<string[]> {
    const cutoff = new Date(Date.now() - olderThanHours * 60 * 60 * 1000);
    const rows = await this.prisma.profilePicture.findMany({
      where: { accountId, updatedAt: { lt: cutoff } },
      orderBy: { updatedAt: 'asc' },
      take: limit,
      select: { jid: true },
    });
    return rows.map((r) => r.jid);
  }

  /**
   * Get refresh candidates across all accounts (for scheduler), ordered by recent activity.
   * Uses updatedAt ascending so oldest get refreshed first.
   */
  async getRefreshCandidatesAllAccounts(limit: number, olderThanHours: number): Promise<{ accountId: string; jid: string }[]> {
    const cutoff = new Date(Date.now() - olderThanHours * 60 * 60 * 1000);
    const rows = await this.prisma.profilePicture.findMany({
      where: { updatedAt: { lt: cutoff } },
      orderBy: { updatedAt: 'asc' },
      take: limit,
      select: { accountId: true, jid: true },
    });
    return rows.map((r) => ({ accountId: r.accountId, jid: r.jid }));
  }

  /**
   * Delete all profile pictures (files) for an account. Called on account deletion;
   * the DB rows are removed by the ProfilePicture -> WhatsAppAccount cascade.
   */
  async deleteAllForAccount(accountId: string): Promise<number> {
    const rows = await this.prisma.profilePicture.findMany({
      where: { accountId },
      select: { mediaKey: true },
    });
    let deleted = 0;
    for (const row of rows) {
      try {
        await this.localMedia.deleteMedia(row.mediaKey);
        deleted++;
      } catch (e: any) {
        this.logger.warn(`Failed to delete profile picture file ${row.mediaKey}: ${e.message}`);
      }
    }
    if (deleted > 0) {
      this.logger.log(`Deleted ${deleted} profile picture file(s) for account ${accountId}`);
    }
    return deleted;
  }
}
