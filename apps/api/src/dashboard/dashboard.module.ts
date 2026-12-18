import { Module } from '@nestjs/common';
import { RequestsModule } from '../requests/requests.module.js';
import { DashboardController } from './dashboard.controller.js';
import { DashboardService } from './dashboard.service.js';

@Module({ imports: [RequestsModule], controllers: [DashboardController], providers: [DashboardService] })
export class DashboardModule {}
