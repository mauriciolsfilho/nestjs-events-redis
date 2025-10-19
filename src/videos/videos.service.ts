import { InjectQueue } from '@nestjs/bullmq';
import { Injectable } from '@nestjs/common';
import { Queue } from 'bullmq';

@Injectable()
export class VideosService {
  constructor(@InjectQueue('video') private readonly videoQueue: Queue) {}

  public async processVideo(body: { fileName: string; fileType: string }) {
    return await this.videoQueue.add('process', {
      fileName: body.fileName,
      fileType: body.fileType,
    });
  }
}
