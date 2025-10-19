import {
  OnQueueEvent,
  QueueEventsHost,
  QueueEventsListener,
} from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';

@QueueEventsListener('video')
export class VideoQueueEventsListener extends QueueEventsHost {
  logger = new Logger('QueueEventsListener');

  @OnQueueEvent('added')
  private onAdded(job: { jobId: string; name: string }) {
    this.logger.log(`-- Job ${job.jobId} has been added to the video queue`);
  }

  @OnQueueEvent('completed')
  private onCompleted(job: { jobId: string; name: string }) {
    this.logger.log(`-- Job ${job.jobId} has been completed`);
  }
}
