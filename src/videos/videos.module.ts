import { Module } from '@nestjs/common';
import { VideosController } from './videos.controller';
import { VideosService } from './videos.service';
import { BullModule } from '@nestjs/bullmq';
import { VideosWorker } from './videos.worker';
import { VideoQueueEventsListener } from './video.queue.events';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard } from '@nestjs/throttler';

@Module({
  imports: [BullModule.registerQueue({ name: 'video' })],
  controllers: [VideosController],
  providers: [
    VideosService,
    VideosWorker,
    VideoQueueEventsListener,
    { provide: APP_GUARD, useClass: ThrottlerGuard },
  ],
})
export class VideosModule {}
