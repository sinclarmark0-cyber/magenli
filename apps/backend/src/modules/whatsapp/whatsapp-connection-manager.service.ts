import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EventEmitter } from 'events';
import { UserClient, WHATSAPP_CONSTANTS } from './whatsapp-client.types';

/**
 * Manages WhatsApp connection state: reconnection, keepalive, and disconnect handling
 * Extracted from WhatsAppManagerService to follow single responsibility principle
 */
@Injectable()
export class WhatsAppConnectionManagerService {
  private readonly logger = new Logger(WhatsAppConnectionManagerService.name);

  // Track reconnection failures for monitoring and alerting
  private readonly reconnectionFailures = new Map<string, number>();

  // Keepalive interval from config
  private readonly KEEPALIVE_INTERVAL: number;

  constructor(
    private configService: ConfigService,
  ) {
    const keepaliveMinutes = parseInt(
      this.configService.get<string>('WHATSAPP_KEEPALIVE_MINUTES') || '5',
      10,
    );
    this.KEEPALIVE_INTERVAL = keepaliveMinutes * 60 * 1000;
    this.logger.debug(`WhatsApp keepalive interval set to ${keepaliveMinutes} minutes`);
  }

  /**
   * Attempt to reconnect a disconnected client
   */
  async attemptReconnection(
    accountId: string,
    userId: string,
    reason: string,
    userClient: UserClient | undefined,
    getClientForAccount: (accountId: string, userId: string) => Promise<any>,
    accountClients: Map<string, UserClient>,
    emitter: EventEmitter,
  ): Promise<void> {
    if (!userClient) {
      this.logger.warn(`No client found for user ${userId} to reconnect`);
      return;
    }

    // Prevent multiple simultaneous reconnection attempts
    if (userClient.isReconnecting) {
      this.logger.debug(`Reconnection already in progress for user ${userId}`);
      return;
    }

    // Check if we've exceeded max reconnect attempts
    if (userClient.reconnectAttempts >= WHATSAPP_CONSTANTS.MAX_RECONNECT_ATTEMPTS) {
      this.logger.error(
        `Max reconnection attempts (${WHATSAPP_CONSTANTS.MAX_RECONNECT_ATTEMPTS}) reached for user ${userId}. ` +
        `Scheduling periodic retry attempts for automatic recovery...`,
      );

      this.schedulePeriodicReconnectRetry(accountId, userId, accountClients, getClientForAccount, emitter);
      emitter.emit('reconnect_failed', { accountId, userId, reason, attempts: userClient.reconnectAttempts });
      return;
    }

    // Calculate exponential backoff delay
    const delay = Math.min(
      WHATSAPP_CONSTANTS.RECONNECT_BASE_DELAY * Math.pow(2, userClient.reconnectAttempts),
      WHATSAPP_CONSTANTS.RECONNECT_MAX_DELAY,
    );

    userClient.isReconnecting = true;
    userClient.reconnectAttempts++;
    userClient.lastReconnectAttempt = Date.now();

    this.logger.debug(
      `Attempting reconnection ${userClient.reconnectAttempts}/${WHATSAPP_CONSTANTS.MAX_RECONNECT_ATTEMPTS} ` +
      `for user ${userId} after ${delay}ms delay (reason: ${reason})`,
    );

    await new Promise((resolve) => setTimeout(resolve, delay));

    const currentAttempts = userClient.reconnectAttempts;

    try {
      // Close old socket if exists
      if (userClient.socket) {
        try {
          userClient.socket.end(undefined);
        } catch (error: any) {
          this.logger.warn(`Error closing old socket for user ${userId}: ${error.message}`);
        }
        userClient.socket = null;
      }

      // Remove from map before creating new client
      accountClients.delete(accountId);

      // Get/create new client
      await getClientForAccount(accountId, userId);

      const newClient = accountClients.get(accountId);
      if (newClient) {
        newClient.reconnectAttempts = currentAttempts;
        this.logger.debug(`Reconnected client for user ${userId}. Waiting for authentication...`);
        emitter.emit('reconnected', { accountId, userId, attempts: currentAttempts });
        this.resetReconnectionFailures(accountId, userId);
      } else {
        throw new Error('Failed to create new client');
      }
    } catch (error: any) {
      this.logger.error(
        `Reconnection attempt ${currentAttempts} failed for user ${userId}: ${error.message}`,
      );

      // If we haven't exceeded max attempts, schedule another retry
      if (currentAttempts < WHATSAPP_CONSTANTS.MAX_RECONNECT_ATTEMPTS) {
        const nextDelay = Math.min(
          WHATSAPP_CONSTANTS.RECONNECT_BASE_DELAY * Math.pow(2, currentAttempts),
          WHATSAPP_CONSTANTS.RECONNECT_MAX_DELAY,
        );
        this.logger.log(`Will retry reconnection for user ${userId} after ${nextDelay}ms delay`);

        // Create placeholder for retry tracking
        const existingClient = accountClients.get(accountId);
        if (existingClient) {
          existingClient.reconnectAttempts = currentAttempts;
          existingClient.isReconnecting = false;

          this.cancelReconnectRetryTimer(accountId, existingClient);

          existingClient.reconnectRetryTimer = setTimeout(() => {
            existingClient.reconnectRetryTimer = null;
            this.attemptReconnection(
              accountId,
              userId,
              reason,
              existingClient,
              getClientForAccount,
              accountClients,
              emitter,
            ).catch((retryError) => {
              this.handleReconnectionError(accountId, userId, retryError, 'RETRY_TIMEOUT', emitter);
            });
          }, nextDelay);
        }
      } else {
        this.logger.error(`All reconnection attempts exhausted for user ${userId}`);
        emitter.emit('reconnect_failed', { accountId, userId, reason, attempts: currentAttempts });
      }
    }
  }

  /**
   * Handle reconnection errors with tracking and alerting
   */
  handleReconnectionError(
    accountId: string,
    userId: string,
    error: Error,
    context: string,
    emitter: EventEmitter,
  ): void {
    this.logger.error(`Reconnection failed for user ${userId} (${context}): ${error.message}`, error.stack);

    const currentFailures = (this.reconnectionFailures.get(userId) || 0) + 1;
    this.reconnectionFailures.set(userId, currentFailures);

    emitter.emit('reconnection_error', {
      accountId,
      userId,
      context,
      error: error.message,
      failureCount: currentFailures,
      timestamp: new Date().toISOString(),
    });

    if (currentFailures >= WHATSAPP_CONSTANTS.MAX_RECONNECTION_FAILURES_BEFORE_ALERT) {
      this.logger.error(
        `CRITICAL: User ${userId} has failed reconnection ${currentFailures} times. ` +
        `Manual intervention may be required. Context: ${context}`,
      );

      emitter.emit('reconnection_critical', {
        accountId,
        userId,
        failureCount: currentFailures,
        lastContext: context,
      });
    }
  }

  /**
   * Reset reconnection failure counter
   */
  private resetReconnectionFailures(accountId: string, userId: string): void {
    const previousFailures = this.reconnectionFailures.get(userId) || 0;
    if (previousFailures > 0) {
      this.logger.log(`Reconnection succeeded for user ${userId} after ${previousFailures} failures`);
      this.reconnectionFailures.delete(userId);
    }
  }

  /**
   * Reset reconnect attempts for an account
   */
  resetReconnectAttempts(userClient: UserClient): void {
    userClient.reconnectAttempts = 0;
    userClient.isReconnecting = false;
    userClient.lastReconnectAttempt = null;
    this.logger.log(`Reset reconnect attempts for account ${userClient.accountId}`);
  }

  /**
   * Schedule periodic reconnection retries for users who have exhausted immediate attempts
   */
  private schedulePeriodicReconnectRetry(
    accountId: string,
    userId: string,
    accountClients: Map<string, UserClient>,
    getClientForAccount: (accountId: string, userId: string) => Promise<any>,
    emitter: EventEmitter,
  ): void {
    const userClient = accountClients.get(accountId);
    if (!userClient) {
      this.logger.warn(`Cannot schedule periodic retry for user ${userId}: client not found`);
      return;
    }

    this.cancelReconnectRetryTimer(accountId, userClient);

    const retryIntervalMs = parseInt(
      this.configService.get<string>('WHATSAPP_PERIODIC_RETRY_INTERVAL_MS') || '900000',
      10,
    );

    this.logger.log(
      `Scheduling periodic reconnection retries for user ${userId} ` +
      `(interval: ${retryIntervalMs / 60000} minutes)`,
    );

    const timer = setInterval(async () => {
      const currentClient = accountClients.get(accountId);

      if (!currentClient || currentClient.isAuthenticated) {
        clearInterval(timer);
        if (currentClient) {
          currentClient.reconnectRetryTimer = null;
        }
        this.logger.debug(
          `Stopping periodic retries for user ${userId}: ${currentClient ? 'authenticated' : 'client removed'}`,
        );
        return;
      }

      this.resetReconnectAttempts(currentClient);
      this.logger.log(`Attempting periodic reconnection for user ${userId}`);

      try {
        await this.attemptReconnection(
          accountId,
          userId,
          'PERIODIC_RETRY',
          currentClient,
          getClientForAccount,
          accountClients,
          emitter,
        );
      } catch (error: any) {
        this.logger.warn(`Periodic reconnection attempt failed for user ${userId}: ${error.message}`);
      }
    }, retryIntervalMs);

    userClient.reconnectRetryTimer = timer as any;
  }

  // ========== Keepalive Management ==========

  /**
   * Start keepalive mechanism for a user's WhatsApp session
   */
  startKeepalive(accountId: string, userClient: UserClient): void {
    if (!userClient) {
      this.logger.warn(`Cannot start keepalive for account ${accountId}: client not found`);
      return;
    }

    this.stopKeepalive(accountId, userClient);

    this.logger.debug(`Starting keepalive for account ${accountId} (interval: ${this.KEEPALIVE_INTERVAL / 1000}s)`);

    userClient.keepaliveTimer = setInterval(async () => {
      try {
        await this.performKeepalive(accountId, userClient);
      } catch (error: any) {
        this.logger.error(`Keepalive error for account ${accountId}: ${error.message}`);
      }
    }, this.KEEPALIVE_INTERVAL);

    // Perform initial keepalive immediately
    this.performKeepalive(accountId, userClient).catch((error) => {
      this.logger.error(`Initial keepalive failed for account ${accountId}: ${error.message}`, error.stack);
    });
  }

  /**
   * Stop keepalive mechanism
   */
  stopKeepalive(accountId: string, userClient: UserClient | undefined): void {
    if (!userClient) return;

    if (userClient.keepaliveTimer) {
      clearInterval(userClient.keepaliveTimer);
      userClient.keepaliveTimer = null;
      this.logger.debug(`Stopped keepalive for account ${accountId}`);
    }
  }

  /**
   * Perform a keepalive activity
   */
  private async performKeepalive(accountId: string, userClient: UserClient): Promise<void> {
    if (!userClient.isAuthenticated || !userClient.socket) {
      this.logger.debug(`Skipping keepalive for account ${accountId}: not authenticated`);
      return;
    }

    try {
      const timeoutPromise = new Promise((_, reject) => {
        setTimeout(() => reject(new Error('Keepalive timeout')), WHATSAPP_CONSTANTS.KEEPALIVE_TIMEOUT);
      });

      const keepalivePromise = (async () => {
        // Refreshes linked-device presence as 'unavailable' so WhatsApp Mobile
        // keeps pushing notifications to the user's phone. Also acts as a real
        // socket probe — if the call hangs or throws, we treat the socket as
        // dead and let the caller trigger reconnect.
        await userClient.socket!.sendPresenceUpdate('unavailable');
        userClient.lastKeepaliveActivity = Date.now();
        this.logger.debug(`Keepalive: refreshed 'unavailable' presence for account ${accountId}`);
      })();

      await Promise.race([keepalivePromise, timeoutPromise]);
    } catch (error: any) {
      this.logger.warn(`Keepalive check failed for account ${accountId}: ${error.message}`);
      // Mark for reconnection - caller handles this
      throw error;
    }
  }

  /**
   * Cancel reconnect retry timer
   */
  cancelReconnectRetryTimer(accountId: string, userClient: UserClient | undefined): void {
    if (!userClient) return;

    if (userClient.reconnectRetryTimer) {
      clearTimeout(userClient.reconnectRetryTimer);
      userClient.reconnectRetryTimer = null;
      this.logger.debug(`Cancelled reconnect retry timer for account ${accountId}`);
    }
  }
}
