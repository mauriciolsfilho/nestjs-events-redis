# Plano de Implementação: Sistema de Notificações Push via WebSocket

## Fase 1: Estrutura Base (Sem Autenticação)

### 1.1 Estrutura de Pastas e Arquivos

```
src/
├── notifications/
│   ├── notifications.module.ts          (existente - atualizar)
│   ├── notifications.service.ts         (existente - atualizar)
│   ├── notifications.controller.ts      (existente - manter)
│   ├── notifications.gateway.ts         (CRIAR)
│   ├── dto/
│   │   ├── notification.dto.ts          (CRIAR)
│   │   └── send-notification.dto.ts     (CRIAR)
│   └── interfaces/
│       └── notification.interface.ts    (CRIAR)
└── videos/
    └── videos.worker.ts                 (existente - atualizar)
```

### 1.2 Implementação dos Arquivos

#### **notifications.gateway.ts** (CRIAR)

Gateway WebSocket usando Socket.io para gerenciar conexões e emitir notificações.

```typescript
import {
  WebSocketGateway,
  WebSocketServer,
  OnGatewayConnection,
  OnGatewayDisconnect,
  SubscribeMessage,
  MessageBody,
  ConnectedSocket,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import { Logger } from '@nestjs/common';

@WebSocketGateway({
  cors: {
    origin: '*', // Ajustar para produção
    credentials: true,
  },
  namespace: 'notifications',
})
export class NotificationsGateway
  implements OnGatewayConnection, OnGatewayDisconnect
{
  @WebSocketServer()
  server: Server;

  private readonly logger = new Logger(NotificationsGateway.name);
  private connectedClients = new Map<string, Socket>();

  handleConnection(client: Socket) {
    this.logger.log(`Client connected: ${client.id}`);
    this.connectedClients.set(client.id, client);
  }

  handleDisconnect(client: Socket) {
    this.logger.log(`Client disconnected: ${client.id}`);
    this.connectedClients.delete(client.id);
  }

  @SubscribeMessage('join-room')
  handleJoinRoom(
    @MessageBody() data: { userId: string },
    @ConnectedSocket() client: Socket,
  ) {
    const room = `user-${data.userId}`;
    client.join(room);
    this.logger.log(`Client ${client.id} joined room: ${room}`);
    return { event: 'joined-room', data: { room } };
  }

  // Enviar notificação para usuário específico
  sendToUser(userId: string, notification: any) {
    const room = `user-${userId}`;
    this.server.to(room).emit('notification', notification);
    this.logger.log(`Notification sent to user ${userId}`);
  }

  // Broadcast para todos
  broadcast(notification: any) {
    this.server.emit('notification', notification);
    this.logger.log('Notification broadcasted to all clients');
  }

  getConnectedClients(): number {
    return this.connectedClients.size;
  }
}
```

#### **interfaces/notification.interface.ts** (CRIAR)

Interface para tipagem das notificações.

```typescript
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
```

#### **dto/notification.dto.ts** (CRIAR)

DTO para validação de notificações.

```typescript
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
```

#### **notifications.service.ts** (ATUALIZAR)

Serviço para gerenciar notificações com cache Redis.

```typescript
import { Injectable, Logger, Inject } from '@nestjs/common';
import { NotificationsGateway } from './notifications.gateway';
import { INotification, NotificationType } from './interfaces/notification.interface';
import { InjectRedis } from '@nestjs-modules/ioredis';
import Redis from 'ioredis';
import { randomUUID } from 'crypto';

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);
  private readonly CACHE_TTL = 60 * 60 * 24 * 7; // 7 dias

  constructor(
    private readonly notificationsGateway: NotificationsGateway,
    @InjectRedis() private readonly redis: Redis,
  ) {}

  async sendToUser(userId: string, notification: Omit<INotification, 'id' | 'timestamp' | 'read'>) {
    const fullNotification: INotification = {
      id: randomUUID(),
      userId,
      timestamp: new Date(),
      read: false,
      ...notification,
    };

    // Tentar enviar via WebSocket
    const sent = await this.trySendViaWebSocket(userId, fullNotification);

    // Se não foi entregue, salvar no Redis
    if (!sent) {
      await this.cacheNotification(userId, fullNotification);
      this.logger.warn(`Notification cached for user ${userId}`);
    }

    return fullNotification;
  }

  async broadcast(notification: Omit<INotification, 'id' | 'timestamp' | 'read' | 'userId'>) {
    const fullNotification: INotification = {
      id: randomUUID(),
      timestamp: new Date(),
      read: false,
      ...notification,
    };

    this.notificationsGateway.broadcast(fullNotification);
    return fullNotification;
  }

  private async trySendViaWebSocket(userId: string, notification: INotification): Promise<boolean> {
    try {
      this.notificationsGateway.sendToUser(userId, notification);
      return true;
    } catch (error) {
      this.logger.error(`Failed to send notification via WebSocket: ${error.message}`);
      return false;
    }
  }

  private async cacheNotification(userId: string, notification: INotification): Promise<void> {
    const key = `notifications:pending:${userId}`;
    await this.redis.lpush(key, JSON.stringify(notification));
    await this.redis.expire(key, this.CACHE_TTL);
  }

  async getPendingNotifications(userId: string): Promise<INotification[]> {
    const key = `notifications:pending:${userId}`;
    const notifications = await this.redis.lrange(key, 0, -1);

    if (notifications.length > 0) {
      await this.redis.del(key);
    }

    return notifications.map(n => JSON.parse(n));
  }
}
```

#### **notifications.module.ts** (ATUALIZAR)

Registrar gateway e configurar Redis.

```typescript
import { Module } from '@nestjs/common';
import { NotificationsService } from './notifications.service';
import { NotificationsController } from './notifications.controller';
import { NotificationsGateway } from './notifications.gateway';

@Module({
  providers: [NotificationsService, NotificationsGateway],
  controllers: [NotificationsController],
  exports: [NotificationsService], // Exportar para uso em outros módulos
})
export class NotificationsModule {}
```

#### **notifications.controller.ts** (ATUALIZAR)

Adicionar endpoint para recuperar notificações pendentes.

```typescript
import { Controller, Get, Query, Post, Body } from '@nestjs/common';
import { NotificationsService } from './notifications.service';
import { NotificationDto } from './dto/notification.dto';

@Controller('notifications')
export class NotificationsController {
  constructor(private readonly notificationsService: NotificationsService) {}

  @Get('pending')
  async getPending(@Query('userId') userId: string) {
    return this.notificationsService.getPendingNotifications(userId);
  }

  @Post('send')
  async send(@Body() notification: NotificationDto) {
    if (notification.userId) {
      return this.notificationsService.sendToUser(notification.userId, notification);
    }
    return this.notificationsService.broadcast(notification);
  }
}
```

#### **videos.worker.ts** (ATUALIZAR)

Integrar NotificationsService no worker para enviar notificações.

```typescript
import { OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import { Job } from 'bullmq';
import { NotificationsService } from '../notifications/notifications.service';
import { NotificationType } from '../notifications/interfaces/notification.interface';

@Processor('video', { concurrency: 2 })
export class VideosWorker extends WorkerHost {
  constructor(private readonly notificationsService: NotificationsService) {
    super();
  }

  async process(job: Job): Promise<any> {
    const totalSteps = 5;
    const userId = job.data.userId; // Assumindo que userId vem no job data

    for (let step = 1; step <= totalSteps; step++) {
      await new Promise((resolve) => setTimeout(resolve, 2500));
      const progress = Math.round((step / totalSteps) * 100);
      await job.updateProgress(progress);
    }
  }

  @OnWorkerEvent('active')
  async onActive(job: Job) {
    const userId = job.data.userId;
    await this.notificationsService.sendToUser(userId, {
      type: NotificationType.VIDEO_PROCESSING_STARTED,
      title: 'Processamento Iniciado',
      message: `Vídeo ${job.id} começou a ser processado`,
      data: { jobId: job.id },
    });
  }

  @OnWorkerEvent('progress')
  async onProgress(job: Job) {
    const userId = job.data.userId;
    await this.notificationsService.sendToUser(userId, {
      type: NotificationType.VIDEO_PROCESSING_PROGRESS,
      title: 'Processamento em Andamento',
      message: `Vídeo ${job.id}: ${job.progress}% concluído`,
      data: { jobId: job.id, progress: job.progress },
    });
  }

  @OnWorkerEvent('completed')
  async onCompleted(job: Job) {
    const userId = job.data.userId;
    await this.notificationsService.sendToUser(userId, {
      type: NotificationType.VIDEO_PROCESSING_COMPLETED,
      title: 'Processamento Concluído',
      message: `Vídeo ${job.id} foi processado com sucesso!`,
      data: { jobId: job.id },
    });
  }

  @OnWorkerEvent('failed')
  async onFailed(job: Job) {
    const userId = job.data.userId;
    await this.notificationsService.sendToUser(userId, {
      type: NotificationType.VIDEO_PROCESSING_FAILED,
      title: 'Processamento Falhou',
      message: `Erro ao processar vídeo ${job.id}`,
      data: { jobId: job.id, error: job.failedReason },
    });
  }
}
```

#### **videos.module.ts** (ATUALIZAR)

Importar NotificationsModule.

```typescript
import { Module } from '@nestjs/common';
import { VideosController } from './videos.controller';
import { VideosService } from './videos.service';
import { BullModule } from '@nestjs/bullmq';
import { VideosWorker } from './videos.worker';
import { VideoQueueEventsListener } from './video.queue.events';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard } from '@nestjs/throttler';
import { NotificationsModule } from '../notifications/notifications.module';

@Module({
  imports: [
    BullModule.registerQueue({ name: 'video' }),
    NotificationsModule, // Adicionar
  ],
  controllers: [VideosController],
  providers: [
    VideosService,
    VideosWorker,
    VideoQueueEventsListener,
    { provide: APP_GUARD, useClass: ThrottlerGuard },
  ],
})
export class VideosModule {}
```

#### **package.json** (ATUALIZAR)

Adicionar dependência do Redis client (ioredis já está disponível via BullMQ, mas vamos usar um módulo específico).

```bash
pnpm add @nestjs-modules/ioredis ioredis
pnpm add -D @types/ioredis
```

#### **app.module.ts** (ATUALIZAR)

Configurar Redis para cache de notificações.

```typescript
import { Module } from '@nestjs/common';
import { RedisModule } from '@nestjs-modules/ioredis';
// ... outros imports

@Module({
  imports: [
    ConfigModule.forRoot(),
    RedisModule.forRoot({
      type: 'single',
      url: `redis://${process.env.REDIS_HOST}:${process.env.REDIS_PORT}`,
      options: {
        password: process.env.REDIS_PASSWORD,
        db: parseInt(process.env.REDIS_DB ?? '2'),
      },
    }),
    // ... outros módulos
  ],
  // ...
})
export class AppModule {}
```

---

## Fase 2: Evolução com Autenticação JWT

### 2.1 Arquivos Adicionais

```
src/
├── notifications/
│   ├── guards/
│   │   └── ws-jwt-auth.guard.ts     (CRIAR)
│   └── notifications.gateway.ts     (ATUALIZAR)
└── auth/
    └── auth.module.ts                (verificar exports)
```

### 2.2 Implementação com Autenticação

#### **guards/ws-jwt-auth.guard.ts** (CRIAR)

Guard para validar JWT em conexões WebSocket.

```typescript
import { CanActivate, ExecutionContext, Injectable, Logger } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { WsException } from '@nestjs/websockets';
import { Socket } from 'socket.io';

@Injectable()
export class WsJwtAuthGuard implements CanActivate {
  private readonly logger = new Logger(WsJwtAuthGuard.name);

  constructor(private readonly jwtService: JwtService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    try {
      const client: Socket = context.switchToWs().getClient();
      const token = this.extractTokenFromHandshake(client);

      if (!token) {
        throw new WsException('Token não fornecido');
      }

      const payload = await this.jwtService.verifyAsync(token, {
        secret: process.env.JWT_SECRET,
      });

      // Anexar dados do usuário ao socket
      client.data.user = payload;

      this.logger.log(`User ${payload.sub} authenticated via WebSocket`);
      return true;
    } catch (error) {
      this.logger.error(`WebSocket authentication failed: ${error.message}`);
      throw new WsException('Token inválido ou expirado');
    }
  }

  private extractTokenFromHandshake(client: Socket): string | null {
    // Tentar extrair do handshake auth
    const token = client.handshake?.auth?.token;
    if (token) return token;

    // Tentar extrair dos headers
    const authHeader = client.handshake?.headers?.authorization;
    if (authHeader?.startsWith('Bearer ')) {
      return authHeader.substring(7);
    }

    // Tentar extrair de query params (menos seguro, mas útil para alguns casos)
    return client.handshake?.query?.token as string || null;
  }
}
```

#### **notifications.gateway.ts** (ATUALIZAR COM AUTENTICAÇÃO)

Adicionar guard e usar dados do usuário autenticado.

```typescript
import {
  WebSocketGateway,
  WebSocketServer,
  OnGatewayConnection,
  OnGatewayDisconnect,
  SubscribeMessage,
  MessageBody,
  ConnectedSocket,
  UseGuards,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import { Logger } from '@nestjs/common';
import { WsJwtAuthGuard } from './guards/ws-jwt-auth.guard';

@WebSocketGateway({
  cors: {
    origin: process.env.CORS_ORIGIN || '*',
    credentials: true,
  },
  namespace: 'notifications',
})
@UseGuards(WsJwtAuthGuard) // Aplicar guard globalmente no gateway
export class NotificationsGateway
  implements OnGatewayConnection, OnGatewayDisconnect
{
  @WebSocketServer()
  server: Server;

  private readonly logger = new Logger(NotificationsGateway.name);
  private userSockets = new Map<string, Set<string>>(); // userId -> Set<socketId>

  async handleConnection(client: Socket) {
    try {
      // O guard já validou o token e anexou user em client.data.user
      const userId = client.data.user?.sub;

      if (!userId) {
        client.disconnect();
        return;
      }

      // Registrar socket do usuário
      if (!this.userSockets.has(userId)) {
        this.userSockets.set(userId, new Set());
      }
      this.userSockets.get(userId).add(client.id);

      // Automaticamente juntar o usuário à sua room
      const room = `user-${userId}`;
      client.join(room);

      this.logger.log(`User ${userId} connected with socket ${client.id}`);

      // Enviar notificações pendentes
      client.emit('connected', { userId, socketId: client.id });
    } catch (error) {
      this.logger.error(`Connection error: ${error.message}`);
      client.disconnect();
    }
  }

  handleDisconnect(client: Socket) {
    const userId = client.data.user?.sub;

    if (userId && this.userSockets.has(userId)) {
      this.userSockets.get(userId).delete(client.id);

      if (this.userSockets.get(userId).size === 0) {
        this.userSockets.delete(userId);
      }
    }

    this.logger.log(`Client ${client.id} disconnected`);
  }

  @SubscribeMessage('ping')
  handlePing(@ConnectedSocket() client: Socket) {
    const userId = client.data.user?.sub;
    return { event: 'pong', data: { userId, timestamp: new Date() } };
  }

  sendToUser(userId: string, notification: any) {
    const room = `user-${userId}`;
    this.server.to(room).emit('notification', notification);
    this.logger.log(`Notification sent to user ${userId}`);
  }

  broadcast(notification: any) {
    this.server.emit('notification', notification);
    this.logger.log('Notification broadcasted to all clients');
  }

  isUserConnected(userId: string): boolean {
    return this.userSockets.has(userId) && this.userSockets.get(userId).size > 0;
  }

  getConnectedUsers(): number {
    return this.userSockets.size;
  }
}
```

#### **notifications.module.ts** (ATUALIZAR COM JWT)

Importar JwtModule para uso no guard.

```typescript
import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { NotificationsService } from './notifications.service';
import { NotificationsController } from './notifications.controller';
import { NotificationsGateway } from './notifications.gateway';
import { WsJwtAuthGuard } from './guards/ws-jwt-auth.guard';

@Module({
  imports: [
    JwtModule.registerAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        secret: config.get('JWT_SECRET'),
        signOptions: { expiresIn: '7d' },
      }),
    }),
  ],
  providers: [NotificationsService, NotificationsGateway, WsJwtAuthGuard],
  controllers: [NotificationsController],
  exports: [NotificationsService],
})
export class NotificationsModule {}
```

#### **notifications.service.ts** (ATUALIZAR)

Verificar se usuário está conectado antes de cachear.

```typescript
// Adicionar ao método sendToUser:
async sendToUser(userId: string, notification: Omit<INotification, 'id' | 'timestamp' | 'read'>) {
  const fullNotification: INotification = {
    id: randomUUID(),
    userId,
    timestamp: new Date(),
    read: false,
    ...notification,
  };

  // Verificar se usuário está conectado
  const isConnected = this.notificationsGateway.isUserConnected(userId);

  if (isConnected) {
    this.notificationsGateway.sendToUser(userId, fullNotification);
    this.logger.log(`Notification sent to connected user ${userId}`);
  } else {
    await this.cacheNotification(userId, fullNotification);
    this.logger.warn(`User ${userId} offline - notification cached`);
  }

  return fullNotification;
}
```

---

## Documentação de Exemplo: Integração React Native

### Instalação no React Native

```bash
npm install socket.io-client
```

### Cliente React Native (Exemplo)

```typescript
// services/websocket.service.ts
import { io, Socket } from 'socket.io-client';
import AsyncStorage from '@react-native-async-storage/async-storage';

class WebSocketService {
  private socket: Socket | null = null;
  private listeners: Map<string, Function[]> = new Map();

  async connect() {
    const token = await AsyncStorage.getItem('auth_token');

    if (!token) {
      throw new Error('Token não encontrado');
    }

    this.socket = io('http://localhost:3000/notifications', {
      auth: { token },
      transports: ['websocket'],
      reconnection: true,
      reconnectionDelay: 1000,
      reconnectionAttempts: 5,
    });

    this.socket.on('connect', () => {
      console.log('WebSocket conectado:', this.socket?.id);
      this.loadPendingNotifications();
    });

    this.socket.on('disconnect', () => {
      console.log('WebSocket desconectado');
    });

    this.socket.on('notification', (data) => {
      console.log('Notificação recebida:', data);
      this.emit('notification', data);
    });

    this.socket.on('connect_error', (error) => {
      console.error('Erro de conexão:', error.message);
    });
  }

  async loadPendingNotifications() {
    try {
      const token = await AsyncStorage.getItem('auth_token');
      const userId = this.getUserIdFromToken(token);

      const response = await fetch(
        `http://localhost:3000/notifications/pending?userId=${userId}`,
        { headers: { Authorization: `Bearer ${token}` } }
      );

      const notifications = await response.json();

      notifications.forEach((notif: any) => {
        this.emit('notification', notif);
      });
    } catch (error) {
      console.error('Erro ao carregar notificações pendentes:', error);
    }
  }

  disconnect() {
    if (this.socket) {
      this.socket.disconnect();
      this.socket = null;
    }
  }

  on(event: string, callback: Function) {
    if (!this.listeners.has(event)) {
      this.listeners.set(event, []);
    }
    this.listeners.get(event)?.push(callback);
  }

  off(event: string, callback: Function) {
    const callbacks = this.listeners.get(event);
    if (callbacks) {
      const index = callbacks.indexOf(callback);
      if (index > -1) {
        callbacks.splice(index, 1);
      }
    }
  }

  private emit(event: string, data: any) {
    const callbacks = this.listeners.get(event);
    if (callbacks) {
      callbacks.forEach(callback => callback(data));
    }
  }

  private getUserIdFromToken(token: string | null): string {
    if (!token) return '';
    const payload = JSON.parse(atob(token.split('.')[1]));
    return payload.sub;
  }
}

export default new WebSocketService();
```

### Uso em Componente React Native

```typescript
// App.tsx ou componente principal
import React, { useEffect } from 'react';
import { Alert } from 'react-native';
import WebSocketService from './services/websocket.service';
import PushNotification from 'react-native-push-notification';

function App() {
  useEffect(() => {
    // Conectar ao WebSocket
    WebSocketService.connect();

    // Escutar notificações
    const handleNotification = (notification: any) => {
      console.log('Nova notificação:', notification);

      // Mostrar notificação local
      PushNotification.localNotification({
        title: notification.title,
        message: notification.message,
        data: notification.data,
      });
    };

    WebSocketService.on('notification', handleNotification);

    // Cleanup
    return () => {
      WebSocketService.off('notification', handleNotification);
      WebSocketService.disconnect();
    };
  }, []);

  return (
    // Seu app aqui
  );
}
```

### Exemplo de Envio Manual de Notificação

```typescript
// Enviar para usuário específico
const response = await fetch('http://localhost:3000/notifications/send', {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'Authorization': `Bearer ${token}`,
  },
  body: JSON.stringify({
    userId: '123',
    type: 'general',
    title: 'Teste',
    message: 'Mensagem de teste',
    data: { custom: 'data' },
  }),
});

// Broadcast para todos
const response = await fetch('http://localhost:3000/notifications/send', {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'Authorization': `Bearer ${token}`,
  },
  body: JSON.stringify({
    type: 'general',
    title: 'Anúncio',
    message: 'Mensagem para todos',
  }),
});
```

---

## Variáveis de Ambiente (.env)

```env
# Existing Redis config
REDIS_HOST=localhost
REDIS_PORT=6379
REDIS_USER=
REDIS_PASSWORD=
REDIS_DB=2

# JWT
JWT_SECRET=your-secret-key

# CORS
CORS_ORIGIN=http://localhost:3000,http://localhost:19000
```

---

## Testes Manuais

### Testar WebSocket com Postman/Insomnia

1. Criar conexão WebSocket: `ws://localhost:3000/notifications`
2. Enviar no handshake: `{ "auth": { "token": "seu-jwt-token" } }`
3. Escutar evento: `notification`
4. Enviar evento: `ping` (deve receber `pong`)

### Testar com curl

```bash
# Enviar notificação para usuário
curl -X POST http://localhost:3000/notifications/send \
  -H "Content-Type: application/json" \
  -d '{
    "userId": "123",
    "type": "general",
    "title": "Teste",
    "message": "Mensagem de teste"
  }'

# Buscar notificações pendentes
curl http://localhost:3000/notifications/pending?userId=123
```