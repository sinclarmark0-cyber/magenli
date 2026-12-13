import { Module, forwardRef } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { DatabaseModule } from '../database/database.module';
import { JwtAuthGuard } from './jwt.guard';
import { InternalApiGuard } from './internal-api.guard';
import { FlexibleAuthGuard } from './flexible-auth.guard';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { UserController } from './user.controller';
import { UserService } from './user.service';
import { WhatsAppModule } from '../modules/whatsapp/whatsapp.module';

@Module({
  imports: [ConfigModule, DatabaseModule, forwardRef(() => WhatsAppModule)],
  controllers: [AuthController, UserController],
  providers: [AuthService, UserService, JwtAuthGuard, InternalApiGuard, FlexibleAuthGuard],
  exports: [AuthService, JwtAuthGuard, InternalApiGuard, FlexibleAuthGuard],
})
export class AuthModule {}

