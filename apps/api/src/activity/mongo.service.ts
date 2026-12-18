import { Injectable, Logger, OnModuleDestroy, ServiceUnavailableException } from '@nestjs/common';
import { MongoClient, type Db } from 'mongodb';

/**
 * Lazily connects to MongoDB, the read-side store for the activity feed. It is optional: without MONGO_URL the
 * rest of the API works as before and only the feed answers "unavailable". Postgres stays the source of truth.
 */
@Injectable()
export class MongoService implements OnModuleDestroy {
  private readonly log = new Logger(MongoService.name);
  private client: MongoClient | null = null;
  private connecting: Promise<Db> | null = null;

  get configured(): boolean {
    return !!process.env.MONGO_URL;
  }

  async db(): Promise<Db> {
    const url = process.env.MONGO_URL;
    if (!url) throw this.unavailable('The activity feed is not configured');
    this.connecting ??= (async () => {
      const client = new MongoClient(url, { serverSelectionTimeoutMS: 3000 });
      await client.connect();
      this.client = client;
      return client.db();
    })().catch((e: unknown) => {
      this.connecting = null; // try again on the next request
      this.log.warn(`MongoDB connection failed: ${(e as Error).message}`);
      throw this.unavailable('The activity feed is temporarily unavailable');
    });
    return this.connecting;
  }

  private unavailable(message: string) {
    return new ServiceUnavailableException({ code: 'ACTIVITY_UNAVAILABLE', message });
  }

  async onModuleDestroy() {
    await this.client?.close();
  }
}
