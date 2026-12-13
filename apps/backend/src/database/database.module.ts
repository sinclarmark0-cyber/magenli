import { Module, Global } from '@nestjs/common';
import { PrismaService } from './prisma.service';
import { DatabaseController } from './database.controller';

@Global()
@Module({
  controllers: [DatabaseController],
  providers: [PrismaService],
  exports: [PrismaService],
})
export class DatabaseModule {}

