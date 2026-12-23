import { Controller, Get, Param, Version } from '@nestjs/common';

@Controller('users')
export class UsersController {
  @Version('1')
  @Get(':id')
  one(@Param('id') id: string): { id: string } {
    return { id };
  }

  @Version('2')
  @Get(':id')
  two(@Param('id') id: string): { user: { id: string } } {
    return { user: { id } };
  }
}
