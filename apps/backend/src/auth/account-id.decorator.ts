import { createParamDecorator, ExecutionContext, BadRequestException } from '@nestjs/common';

/**
 * Extracts the WhatsApp Account ID from the X-WhatsApp-Account-ID header
 * Throws BadRequestException if header is missing
 */
export const AccountId = createParamDecorator(
  (data: unknown, ctx: ExecutionContext): string => {
    const request = ctx.switchToHttp().getRequest();
    const accountId = request.headers['x-whatsapp-account-id'];

    if (!accountId) {
      throw new BadRequestException('X-WhatsApp-Account-ID header is required');
    }

    return accountId;
  },
);
