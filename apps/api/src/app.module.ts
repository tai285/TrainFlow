import { Module } from '@nestjs/common';
import { APP_FILTER, APP_INTERCEPTOR } from '@nestjs/core';
import { AuditModule } from './audit/audit.module.js';
import { AuthModule } from './auth/auth.module.js';
import { AllExceptionsFilter } from './common/http-exception.filter.js';
import { ResponseInterceptor } from './common/response.interceptor.js';
import { CompaniesModule } from './companies/companies.module.js';
import { CoursesModule } from './courses/courses.module.js';
import { PrismaModule } from './database/prisma.module.js';
import { EnrolmentsModule } from './enrolments/enrolments.module.js';
import { RequestsModule } from './requests/requests.module.js';
import { AttendanceModule } from './attendance/attendance.module.js';
import { CertificatesModule } from './certificates/certificates.module.js';
import { FinanceModule } from './finance/finance.module.js';
import { DashboardModule } from './dashboard/dashboard.module.js';
import { ReportsModule } from './reports/reports.module.js';
import { UsersModule } from './users/users.module.js';
import { NotificationsModule } from './notifications/notifications.module.js';
import { AiModule } from './ai/ai.module.js';
import { ActivityModule } from './activity/activity.module.js';
import { RealtimeModule } from './realtime/realtime.module.js';
import { RateLimitModule } from './common/rate-limit.module.js';
import { OpenApiModule } from './openapi/openapi.module.js';
import { HealthController } from './health/health.controller.js';
import { ParticipantsModule } from './participants/participants.module.js';
import { SessionsModule } from './sessions/sessions.module.js';
import { TrainersModule } from './trainers/trainers.module.js';

@Module({
  imports: [
    PrismaModule,
    RateLimitModule,
    AuditModule,
    AuthModule,
    CompaniesModule,
    CoursesModule,
    ParticipantsModule,
    TrainersModule,
    SessionsModule,
    EnrolmentsModule,
    RequestsModule,
    AttendanceModule,
    CertificatesModule,
    FinanceModule,
    DashboardModule,
    ReportsModule,
    UsersModule,
    NotificationsModule,
    AiModule,
    ActivityModule,
    RealtimeModule,
    OpenApiModule,
  ],
  controllers: [HealthController],
  providers: [
    { provide: APP_INTERCEPTOR, useClass: ResponseInterceptor },
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
  ],
})
export class AppModule {}
