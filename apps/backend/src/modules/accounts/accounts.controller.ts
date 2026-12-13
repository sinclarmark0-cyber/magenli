import {
  Controller,
  Get,
  Post,
  Put,
  Delete,
  Body,
  Param,
  UseGuards,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { JwtAuthGuard } from '../../auth/jwt.guard';
import { CurrentUser } from '../../auth/user.decorator';
import { WhatsAppAccountService, CreateAccountDto, UpdateAccountDto } from './account.service';

@Controller('accounts')
@UseGuards(JwtAuthGuard)
export class AccountsController {
  constructor(private accountService: WhatsAppAccountService) {}

  /**
   * Get all accounts for the authenticated user
   */
  @Get()
  async getAccounts(@CurrentUser() user: any) {
    return this.accountService.getAccountsForUser(user.userId);
  }

  /**
   * Get a specific account by ID
   */
  @Get(':accountId')
  async getAccount(
    @CurrentUser() user: any,
    @Param('accountId') accountId: string,
  ) {
    // Validate ownership
    await this.accountService.validateOwnership(user.userId, accountId);
    return this.accountService.getAccount(accountId);
  }

  /**
   * Create a new WhatsApp account
   */
  @Post()
  @HttpCode(HttpStatus.CREATED)
  async createAccount(
    @CurrentUser() user: any,
    @Body() dto: CreateAccountDto,
  ) {
    return this.accountService.createAccount(user.userId, dto, user.email);
  }

  /**
   * Update an account (e.g., rename)
   */
  @Put(':accountId')
  async updateAccount(
    @CurrentUser() user: any,
    @Param('accountId') accountId: string,
    @Body() dto: UpdateAccountDto,
  ) {
    // Validate ownership
    await this.accountService.validateOwnership(user.userId, accountId);
    return this.accountService.updateAccount(accountId, dto);
  }

  /**
   * Delete an account and all associated data
   */
  @Delete(':accountId')
  @HttpCode(HttpStatus.NO_CONTENT)
  async deleteAccount(
    @CurrentUser() user: any,
    @Param('accountId') accountId: string,
  ) {
    // Validate ownership
    await this.accountService.validateOwnership(user.userId, accountId);
    await this.accountService.deleteAccount(accountId);
  }
}
