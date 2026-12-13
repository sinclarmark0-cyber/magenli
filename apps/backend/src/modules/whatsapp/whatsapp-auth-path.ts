import { ConfigService } from '@nestjs/config';
import * as path from 'path';

export function resolveAuthDir(configService: ConfigService, accountId: string): string {
  const baseDir = configService.get<string>('BAILEYS_AUTH_DIR') || path.join(process.cwd(), 'baileys-auth');
  return path.resolve(baseDir, accountId);
}
