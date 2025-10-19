export interface INotification {
  id: string;
  userId?: string;
  type: NotificationType;
  title: string;
  message: string;
  data?: Record<string, any>;
  timestamp: Date;
  read: boolean;
}

export enum NotificationType {
  VIDEO_PROCESSING_STARTED = 'video_processing_started',
  VIDEO_PROCESSING_PROGRESS = 'video_processing_progress',
  VIDEO_PROCESSING_COMPLETED = 'video_processing_completed',
  VIDEO_PROCESSING_FAILED = 'video_processing_failed',
  GENERAL = 'general',
}
