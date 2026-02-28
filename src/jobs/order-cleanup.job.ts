import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { ConfigService } from '@nestjs/config';
import { OrdersService } from '../orders/orders.service';

@Injectable()
export class OrderCleanupJob {
  private readonly logger = new Logger(OrderCleanupJob.name);
  private readonly maxAgeHours: number;

  constructor(
    private readonly ordersService: OrdersService,
    private readonly configService: ConfigService,
  ) {
    this.maxAgeHours = this.configService.get<number>('ORDER_MAX_AGE_HOURS', 24);
  }

  @Cron('0 * * * *')
  async handleCleanup(): Promise<void> {
    this.logger.log(`Running order cleanup job (max age: ${this.maxAgeHours}h)...`);
    try {
      const deleted = await this.ordersService.deleteOldOrders(this.maxAgeHours);
      this.logger.log(`Cleanup job completed. Deleted: ${deleted} order(s).`);
    } catch (error) {
      this.logger.error(`Cleanup job failed: ${error.message}`, error.stack);
    }
  }
}
