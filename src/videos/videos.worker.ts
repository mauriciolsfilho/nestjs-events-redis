/* eslint-disable @typescript-eslint/restrict-template-expressions */
/* eslint-disable @typescript-eslint/no-base-to-string */
/* eslint-disable @typescript-eslint/require-await */
/* eslint-disable @typescript-eslint/no-unused-vars */
import { OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import { Job } from 'bullmq';

@Processor('video', { concurrency: 2 })
export class VideosWorker extends WorkerHost {
  public async process(job: Job, token?: string): Promise<any> {
    const totalSteps = 5;

    for (let step = 1; step <= totalSteps; step++) {
      await new Promise((resolve) => setTimeout(resolve, 2500));

      const progress = Math.round((step / totalSteps) * 100);
      await job.updateProgress(progress);
    }
  }

  @OnWorkerEvent('active')
  public async onAdded(job: Job) {
    console.log('---------------------------');
    console.log('Video processing started', job.id);
    console.log('---------------------------');
  }

  @OnWorkerEvent('progress')
  public async onProgress(job: Job) {
    console.log('---------------------------');
    console.log(`Processing job ${job.id} progress: ${job.progress}%`);
    console.log(new Date().toISOString());

    console.log('---------------------------');
  }

  @OnWorkerEvent('completed')
  public async onCompleted(job: Job) {
    console.log('---------------------------');
    console.log('Video processing completed', job.id, job.progress);
    console.log('---------------------------');
  }

  @OnWorkerEvent('failed')
  public async onFailed(job: Job) {
    console.log('---------------------------');
    console.log('Video processing failed', job.id, job.failedReason);
    console.log('---------------------------');
  }
}
