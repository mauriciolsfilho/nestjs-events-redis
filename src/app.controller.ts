import { Controller, Get, HttpStatus, Res, Version } from '@nestjs/common';
import type { Response } from 'express';
import { AppService } from './app.service';

@Controller()
export class AppController {
  constructor(private readonly appService: AppService) {}

  @Get('health')
  @Version('v1')
  public healthCheck(@Res() res: Response): any {
    return res.status(HttpStatus.OK).json({ status: 'OK' });
  }
}
