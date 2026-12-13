import { NotFoundException } from '@nestjs/common';

// Mock baileys before importing controller dependencies that pull it in via
// the WhatsApp module import chain (it is an ESM-only package).
jest.mock('baileys', () => ({
  DisconnectReason: {},
  WAMessageStubType: {},
  proto: {},
}));

import { E2eController } from './e2e.controller';
import { MessageIngestionService } from '../whatsapp/message-ingestion.service';
import { WhatsAppAccountService } from '../accounts/account.service';
import { SimulateMessageDto } from './dto/simulate-message.dto';

describe('E2eController', () => {
  let controller: E2eController;
  let messageIngestionService: jest.Mocked<MessageIngestionService>;
  let accountService: jest.Mocked<WhatsAppAccountService>;

  const mockAccount = {
    id: 'account-1',
    userId: 'user-1',
    name: 'Test Account',
    phoneNumber: '1234567890',
    isActive: true,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  beforeEach(() => {
    messageIngestionService = {
      simulateMessage: jest.fn(),
    } as unknown as jest.Mocked<MessageIngestionService>;

    accountService = {
      getAccount: jest.fn(),
      listActiveAccounts: jest.fn(),
    } as unknown as jest.Mocked<WhatsAppAccountService>;

    controller = new E2eController(messageIngestionService, accountService);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it('should simulate a text message', async () => {
    accountService.getAccount.mockResolvedValue(mockAccount as any);
    messageIngestionService.simulateMessage.mockResolvedValue(undefined);

    const dto: SimulateMessageDto = {
      accountId: 'account-1',
      type: 'text',
      from: '12345@s.whatsapp.net',
      body: 'Hello world',
      pushName: 'Tester',
    };

    const result = await controller.simulateMessage(dto);

    expect(result.success).toBe(true);
    expect(result.messageId).toMatch(/^e2e-/);
    expect(accountService.getAccount).toHaveBeenCalledWith('account-1');
    expect(messageIngestionService.simulateMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        id: result.messageId,
        from: '12345@s.whatsapp.net',
        type: 'text',
        body: 'Hello world',
        pushName: 'Tester',
        fromMe: false,
        hasMedia: false,
        media: undefined,
      }),
      'account-1',
      'user-1',
      { skipRateLimit: true },
    );
  });

  it('should simulate an image message with base64 media', async () => {
    accountService.getAccount.mockResolvedValue(mockAccount as any);
    messageIngestionService.simulateMessage.mockResolvedValue(undefined);

    const base64Image = Buffer.from('fake-image-data').toString('base64');
    const dto: SimulateMessageDto = {
      accountId: 'account-1',
      type: 'image',
      from: '12345@s.whatsapp.net',
      body: 'Image caption',
      media: {
        data: base64Image,
        mimetype: 'image/png',
        filename: 'test.png',
      },
    };

    const result = await controller.simulateMessage(dto);

    expect(result.success).toBe(true);
    expect(messageIngestionService.simulateMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        id: result.messageId,
        type: 'image',
        body: 'Image caption',
        hasMedia: true,
        media: {
          data: Buffer.from(base64Image, 'base64'),
          mimetype: 'image/png',
          filename: 'test.png',
        },
      }),
      'account-1',
      'user-1',
      { skipRateLimit: true },
    );
  });

  it('should throw NotFoundException when account does not exist', async () => {
    accountService.getAccount.mockRejectedValue(new NotFoundException('Account not found'));

    const dto: SimulateMessageDto = {
      accountId: 'missing-account',
      type: 'text',
      from: '12345@s.whatsapp.net',
      body: 'Hello',
    };

    await expect(controller.simulateMessage(dto)).rejects.toThrow(NotFoundException);
    expect(messageIngestionService.simulateMessage).not.toHaveBeenCalled();
  });

  describe('accounts', () => {
    it('should return active accounts', async () => {
      const activeAccounts = [
        { id: 'account-1', name: 'Test Account', phoneNumber: '1234567890' },
        { id: 'account-2', name: 'Second Account', phoneNumber: '0987654321' },
      ];
      accountService.listActiveAccounts.mockResolvedValue(activeAccounts as any);

      const result = await controller.getAccounts();

      expect(result).toEqual({ accounts: activeAccounts });
      expect(accountService.listActiveAccounts).toHaveBeenCalledTimes(1);
    });

    it('should return empty array when no active accounts exist', async () => {
      accountService.listActiveAccounts.mockResolvedValue([]);

      const result = await controller.getAccounts();

      expect(result).toEqual({ accounts: [] });
      expect(accountService.listActiveAccounts).toHaveBeenCalledTimes(1);
    });
  });
});
