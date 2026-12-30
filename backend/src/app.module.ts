import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { PrismaModule } from './prisma/prisma.module';
import { AuthModule } from './auth/auth.module';
import { ProductsModule } from './products/products.module';
import { CategoriesModule } from './categories/categories.module';
import { RentalsModule } from './rentals/rentals.module';
import { AnalyticsModule } from './analytics/analytics.module';
import { GalleryModule } from './gallery/gallery.module';
import { CitiesModule } from './cities/cities.module';
import { AvailabilityModule } from './availability/availability.module';
import { InvoicesModule } from './invoices/invoices.module';
import { RoutingModule } from './routing/routing.module';
import { UsersModule } from './users/users.module';
import { CustomersModule } from './customers/customers.module';
import { CalendarModule } from './calendar/calendar.module';
import { QuotesModule } from './quotes/quotes.module';
import { GoalsModule } from './goals/goals.module';
import { AppController } from './app.controller';

@Module({
  imports: [
    // Límite general: 100 requests por minuto por IP. Los endpoints sensibles
    // (login, register) tienen un límite más estricto vía @Throttle().
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 100 }]),
    PrismaModule,
    AuthModule,
    ProductsModule,
    CategoriesModule,
    RentalsModule,
    AnalyticsModule,
    GalleryModule,
    CitiesModule,
    AvailabilityModule,
    InvoicesModule,
    RoutingModule,
    UsersModule,
    CustomersModule,
    CalendarModule,
    QuotesModule,
    GoalsModule,
  ],
  controllers: [AppController],
  providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
})
export class AppModule {}
