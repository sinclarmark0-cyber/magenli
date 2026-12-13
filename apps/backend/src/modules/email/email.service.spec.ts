import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException } from '@nestjs/common';
import nodemailer from 'nodemailer';
import { encrypt } from '@magenli/shared';
import { EmailService } from './email.service';
import { PrismaService } from '../../database/prisma.service';

jest.mock('nodemailer');

describe('EmailService', () => {
  let service: EmailService;
  let prisma: { appConfig: { findUnique: jest.Mock } };
  let sendMail: jest.Mock;
  let verify: jest.Mock;
  let createTransport: jest.Mock;
  const originalEncryptionKey = process.env.CONFIG_ENCRYPTION_KEY;

  beforeEach(async () => {
    process.env.CONFIG_ENCRYPTION_KEY = Buffer.alloc(32, 9).toString('base64');
    sendMail = jest.fn().mockResolvedValue({ messageId: 'msg-1' });
    verify = jest.fn().mockResolvedValue(true);
    createTransport = jest.fn().mockReturnValue({ sendMail, verify });
    (nodemailer.createTransport as jest.Mock) = createTransport;

    prisma = {
      appConfig: {
        findUnique: jest.fn(),
      },
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        EmailService,
        { provide: PrismaService, useValue: prisma },
      ],
    }).compile();

    service = module.get<EmailService>(EmailService);
  });

  afterEach(() => {
    jest.clearAllMocks();
    if (originalEncryptionKey === undefined) {
      delete process.env.CONFIG_ENCRYPTION_KEY;
    } else {
      process.env.CONFIG_ENCRYPTION_KEY = originalEncryptionKey;
    }
  });

  it('sends raw email via Gmail SMTP using the decrypted per-account app password', async () => {
    const passwordEnc = encrypt('abcdefghijklmnop');
    prisma.appConfig.findUnique.mockResolvedValue({
      gmailSenderEmail: 'user@gmail.com',
      gmailAppPasswordEnc: passwordEnc,
    });

    const sent = await service.sendRawEmail({
      accountId: 'acc-1',
      to: 'parent@example.com',
      subject: 'Alert',
      html: '<p>Alert</p>',
      fromName: 'Magenli App',
    });

    expect(sent).toBe(true);
    expect(createTransport).toHaveBeenCalledWith({
      host: 'smtp.gmail.com',
      port: 465,
      secure: true,
      auth: {
        user: 'user@gmail.com',
        pass: 'abcdefghijklmnop',
      },
      connectionTimeout: 10_000,
      socketTimeout: 15_000,
    });
    expect(sendMail).toHaveBeenCalledWith({
      from: '"Magenli App" <user@gmail.com>',
      to: 'parent@example.com',
      subject: 'Alert',
      html: '<p>Alert</p>',
      text: undefined,
    });
  });

  it('caches the transporter per account until credentials change', async () => {
    const passwordEnc = encrypt('abcdefghijklmnop');
    prisma.appConfig.findUnique.mockResolvedValue({
      gmailSenderEmail: 'user@gmail.com',
      gmailAppPasswordEnc: passwordEnc,
    });

    await service.sendTestEmail('acc-1', 'parent@example.com');
    await service.sendTestEmail('acc-1', 'parent@example.com');

    expect(createTransport).toHaveBeenCalledTimes(1);
    expect(sendMail).toHaveBeenCalledTimes(2);
  });

  it('skips raw email when Gmail sender is not configured', async () => {
    prisma.appConfig.findUnique.mockResolvedValue(null);

    const sent = await service.sendRawEmail({
      accountId: 'acc-1',
      to: 'parent@example.com',
      subject: 'Alert',
      html: '<p>Alert</p>',
    });

    expect(sent).toBe(false);
    expect(createTransport).not.toHaveBeenCalled();
    expect(sendMail).not.toHaveBeenCalled();
  });

  it('throws BadRequestException for test email when Gmail sender is not configured', async () => {
    prisma.appConfig.findUnique.mockResolvedValue(null);

    await expect(service.sendTestEmail('acc-1', 'parent@example.com')).rejects.toThrow(
      BadRequestException,
    );
    expect(sendMail).not.toHaveBeenCalled();
  });

  it('verifies Gmail SMTP credentials via transporter.verify()', async () => {
    await service.verifyGmailCredentials('user@gmail.com', 'abcdefghijklmnop');

    expect(createTransport).toHaveBeenCalledWith(
      expect.objectContaining({
        host: 'smtp.gmail.com',
        auth: { user: 'user@gmail.com', pass: 'abcdefghijklmnop' },
      }),
    );
    expect(verify).toHaveBeenCalledTimes(1);
    expect(sendMail).not.toHaveBeenCalled();
  });

  it('throws BadRequestException when Gmail SMTP verification fails', async () => {
    verify.mockRejectedValueOnce(new Error('535-5.7.8 Username and Password not accepted'));

    await expect(
      service.verifyGmailCredentials('user@gmail.com', 'wrong-password'),
    ).rejects.toThrow(BadRequestException);
    expect(sendMail).not.toHaveBeenCalled();
  });
});
