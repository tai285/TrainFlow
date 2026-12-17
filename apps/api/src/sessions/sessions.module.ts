import { Module } from '@nestjs/common';
import { CompaniesModule } from '../companies/companies.module.js';
import { CoursesModule } from '../courses/courses.module.js';
import { TrainersModule } from '../trainers/trainers.module.js';
import { SessionsController } from './sessions.controller.js';
import { SessionsService } from './sessions.service.js';

@Module({
  imports: [CoursesModule, TrainersModule, CompaniesModule],
  controllers: [SessionsController],
  providers: [SessionsService],
  exports: [SessionsService],
})
export class SessionsModule {}
