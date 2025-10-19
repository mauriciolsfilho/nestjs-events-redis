/* eslint-disable @typescript-eslint/no-unsafe-call */
import { IsString, IsOptional, IsEnum, IsObject } from 'class-validator';
import { NotificationType } from '../interfaces/notification.interface';

export class NotificationDto {
  @IsString()
  @IsOptional()
  userId?: string;

  @IsEnum(NotificationType)
  type: NotificationType;

  @IsString()
  title: string;

  @IsString()
  message: string;

  @IsObject()
  @IsOptional()
  data?: Record<string, any>;
}
