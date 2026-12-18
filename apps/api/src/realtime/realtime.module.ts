import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { RealtimeService } from './realtime.service.js';

@Module({ imports: [AuthModule], providers: [RealtimeService] })
export class RealtimeModule {}
