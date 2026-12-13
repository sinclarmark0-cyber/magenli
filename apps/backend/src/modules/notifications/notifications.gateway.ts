import {
  WebSocketGateway,
  WebSocketServer,
  OnGatewayInit,
  OnGatewayConnection,
  OnGatewayDisconnect,
  SubscribeMessage,
} from '@nestjs/websockets';
import { Logger } from '@nestjs/common';
import { Server, Socket } from 'socket.io';
import * as jwt from 'jsonwebtoken';

interface AuthenticatedSocket extends Socket {
  userId?: string;
}

interface DetectionPayload {
  id: string;
  category: string;
  confidence: number;
  senderName: string;
  chatName: string;
  accountId: string;
  accountName: string;
  timestamp: string;
}

@WebSocketGateway({
  cors: {
    origin: '*',
    credentials: true,
  },
  namespace: '/notifications',
})
export class NotificationsGateway
  implements OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect
{
  @WebSocketServer()
  private server: Server;

  private readonly logger = new Logger(NotificationsGateway.name);
  private readonly userSockets: Map<string, Set<string>> = new Map();

  afterInit() {
    this.logger.log('WebSocket Gateway initialized');
  }

  async handleConnection(client: AuthenticatedSocket) {
    try {
      // Extract token from cookie, query, auth object, or Authorization header (priority order)
      const cookies = client.handshake.headers.cookie as string;
      let token: string | undefined;

      // Priority 1: Read from httpOnly cookie (most secure)
      if (cookies) {
        const tokenMatch = cookies.match(/token=([^;]+)/);
        if (tokenMatch) {
          token = tokenMatch[1];
        }
      }

      // Priority 2: Fallback to query parameter
      if (!token) {
        token = client.handshake.query.token as string;
      }

      // Priority 3: Fallback to auth object (Socket.IO auth)
      if (!token) {
        token = client.handshake.auth?.token as string;
      }

      // Priority 4: Fallback to Authorization header (for backward compatibility)
      if (!token) {
        const authHeader = client.handshake.headers.authorization as string;
        if (authHeader) {
          token = authHeader.replace('Bearer ', '');
        }
      }

      if (!token || typeof token !== 'string') {
        this.logger.warn(`Client ${client.id} connected without token`);
        client.disconnect(true);
        return;
      }

      // Verify JWT
      const secret = process.env.JWT_SECRET;
      if (!secret) {
        this.logger.error('JWT_SECRET not configured');
        client.disconnect(true);
        return;
      }

      try {
        const payload = jwt.verify(token, secret) as { userId: string };
        client.userId = payload.userId;

        // Track socket by user
        if (!this.userSockets.has(payload.userId)) {
          this.userSockets.set(payload.userId, new Set());
        }
        this.userSockets.get(payload.userId)!.add(client.id);

        // Join user-specific room for targeted broadcasts
        client.join(`user:${payload.userId}`);

        this.logger.log(
          `Client ${client.id} connected for user ${payload.userId}`,
        );
      } catch {
        this.logger.warn(`Client ${client.id} provided invalid token`);
        client.disconnect(true);
      }
    } catch (error: any) {
      this.logger.error(`Connection error: ${error.message}`);
      client.disconnect(true);
    }
  }

  handleDisconnect(client: AuthenticatedSocket) {
    if (client.userId) {
      const userSocketSet = this.userSockets.get(client.userId);
      if (userSocketSet) {
        userSocketSet.delete(client.id);
        if (userSocketSet.size === 0) {
          this.userSockets.delete(client.userId);
        }
      }
      this.logger.log(
        `Client ${client.id} disconnected (user: ${client.userId})`,
      );
    }
  }

  @SubscribeMessage('ping')
  handlePing(client: AuthenticatedSocket): string {
    return 'pong';
  }

  /**
   * Send detection alert to all user's connected clients
   */
  emitDetectionToUser(userId: string, detection: DetectionPayload) {
    const room = `user:${userId}`;
    this.server.to(room).emit('detection', detection);
    this.logger.debug(`Emitted detection ${detection.id} to user ${userId}`);
  }

  /**
   * Send notification to all user's connected clients
   */
  emitNotificationToUser(
    userId: string,
    notification: {
      type: 'detection' | 'info' | 'warning' | 'success';
      title: string;
      message: string;
      data?: Record<string, unknown>;
    },
  ) {
    const room = `user:${userId}`;
    this.server.to(room).emit('notification', notification);
    this.logger.debug(`Emitted notification to user ${userId}: ${notification.title}`);
  }

  /**
   * Check if a user has any connected clients
   */
  isUserOnline(userId: string): boolean {
    const sockets = this.userSockets.get(userId);
    return sockets ? sockets.size > 0 : false;
  }

  /**
   * Get count of connected clients for a user
   */
  getUserConnectionCount(userId: string): number {
    const sockets = this.userSockets.get(userId);
    return sockets ? sockets.size : 0;
  }
}
