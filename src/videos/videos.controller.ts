import {
  Body,
  Controller,
  HttpStatus,
  Post,
  Res,
  UseGuards,
  Version,
} from '@nestjs/common';

import type { Response } from 'express';
import { VideosService } from './videos.service';
import { ThrottlerGuard } from '@nestjs/throttler';

@Controller('videos')
@UseGuards(ThrottlerGuard)
export class VideosController {
  constructor(private readonly videosService: VideosService) {}

  @Post('process')
  @Version(['v1', 'v2'])
  public async processVideo(
    @Body() body: { fileName: string; fileType: string },
    @Res() res: Response,
  ) {
    return res
      .status(HttpStatus.OK)
      .json(await this.videosService.processVideo(body));
  }
}
