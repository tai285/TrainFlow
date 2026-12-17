import { Global, Module } from '@nestjs/common';
import { RateLimiter } from './rate-limit.js';

@Global()
@Module({ providers: [RateLimiter], exports: [RateLimiter] })
export class RateLimitModule {}
