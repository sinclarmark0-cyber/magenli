import { Controller, Delete, Patch, Body, UseGuards } from '@nestjs/common';
import { UserService } from './user.service';
import { JwtAuthGuard } from './jwt.guard';
import { CurrentUser } from './user.decorator';
import { UpdateLanguageDto } from './dto/update-language.dto';

@Controller('user')
export class UserController {
  constructor(private readonly userService: UserService) {}

  @Patch('language')
  @UseGuards(JwtAuthGuard)
  async updateLanguage(@CurrentUser() user: any, @Body() dto: UpdateLanguageDto) {
    return this.userService.updateLanguage(user.userId, dto.language);
  }

  @Delete()
  @UseGuards(JwtAuthGuard)
  async deleteUser(@CurrentUser() user: any) {
    return this.userService.deleteUser(user.userId);
  }
}
