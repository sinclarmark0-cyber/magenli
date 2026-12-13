import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import { parseLanguage } from '../utils/language.utils';
import { Language } from '../types/language.types';

export const CurrentLanguage = createParamDecorator(
  (data: unknown, ctx: ExecutionContext): Language => {
    const request = ctx.switchToHttp().getRequest();
    return parseLanguage(request.headers['accept-language']);
  },
);
