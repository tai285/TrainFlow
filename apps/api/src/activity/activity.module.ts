import { Module } from '@nestjs/common';
import { ActivityController } from './activity.controller.js';
import { ActivityService } from './activity.service.js';
import { MongoService } from './mongo.service.js';

@Module({ controllers: [ActivityController], providers: [ActivityService, MongoService] })
export class ActivityModule {}
