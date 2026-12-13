import { Test, TestingModule } from '@nestjs/testing';
import axios from 'axios';
import { EmailService, EmailAlertContext } from './email.service';
import { HarmCategory } from '../shared/prisma-types';

jest.mock('axios');
const mockedAxios = axios as jest.Mocked<typeof axios>;

describe('EmailService', () => {
  let service: EmailService;

  const mockContext: EmailAlertContext = {
    detectionId: 'det-123',
    messageId: 'msg-123',
    accountId: 'account-123',
    accountName: 'Test Account',
    category: HarmCategory.HARASSMENT,
    confidence: 85,
    reasoning: 'Detected harassment patterns',
    senderName: 'Test Sender',
    chatName: 'Test Chat',
    chatId: 'chat-123@c.us',
    timestamp: new Date('2024-01-01T12:00:00Z'),
    contentPreview: 'Harmful message content',
    messageType: 'TEXT',
    language: 'en',
  };

  beforeEach(async () => {
    process.env.BACKEND_INTERNAL_URL = 'http://localhost:3000';
    process.env.INTERNAL_API_KEY = 'test-api-key';

    mockedAxios.post.mockResolvedValue({ status: 200, data: { sent: true } });

    const module: TestingModule = await Test.createTestingModule({
      providers: [EmailService],
    }).compile();

    service = module.get<EmailService>(EmailService);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  describe('sendAlert', () => {
    it('should send an HTML email with a plain text fallback', async () => {
      await service.sendAlert('parent@example.com', mockContext);

      expect(mockedAxios.post).toHaveBeenCalledTimes(1);

      const [url, payload] = mockedAxios.post.mock.calls[0];
      const body = payload as Record<string, unknown>;

      expect(url).toBe('http://localhost:3000/api/email/send');
      expect(body).toMatchObject({
        accountId: 'account-123',
        to: 'parent@example.com',
        subject: expect.stringContaining('Harmful Content'),
        fromName: 'Magenli App',
      });

      expect(body.html).toMatch(/^<!DOCTYPE html>/i);
      expect(body.text).toEqual(expect.stringContaining('HARMFUL CONTENT DETECTED'));
      expect(body.text).toEqual(expect.stringContaining('Category: Harassment'));
    });
  });
});
