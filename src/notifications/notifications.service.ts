import { Injectable, Logger } from '@nestjs/common';
import { NotificationsGateway } from './notifications.gateway';

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  private readonly CACHE_TTL = 60 * 60 * 24 * 7; // 7 days

  constructor(private readonly notificationsGatewa: NotificationsGateway) {}
}
