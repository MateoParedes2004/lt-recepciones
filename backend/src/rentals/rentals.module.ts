import { Module } from '@nestjs/common';
import { RentalsService } from './rentals.service';
import { RentalsController } from './rentals.controller';
import { RentalNumbersBackfill } from './rental-numbers-backfill.service';
import { PrismaModule } from '../prisma/prisma.module';
import { AvailabilityModule } from '../availability/availability.module';

@Module({
  imports: [PrismaModule, AvailabilityModule],
  controllers: [RentalsController],
  providers: [RentalsService, RentalNumbersBackfill],
})
export class RentalsModule {}
