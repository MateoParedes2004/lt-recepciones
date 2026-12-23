import { Module } from '@nestjs/common';
import { CustomersController } from './customers.controller';
import { CustomersService } from './customers.service';
import { CustomerBackfill } from './customer-backfill.service';

@Module({
  controllers: [CustomersController],
  providers: [CustomersService, CustomerBackfill],
})
export class CustomersModule {}
