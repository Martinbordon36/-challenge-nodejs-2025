import {
  Injectable,
  NotFoundException,
  ConflictException,
  Logger,
} from '@nestjs/common';
import { CacheService } from '../cache/cache.service';
import { OrdersRepository } from './repositories/orders.repository';
import { CreateOrderDto } from './dto/create-order.dto';
import { OrderResponseDto } from './dto/order-response.dto';
import { Order } from './entities/order.entity';
import { ORDER_STATUS_TRANSITIONS, OrderStatus } from './enums/order-status.enum';

const CACHE_KEYS = {
  ALL_ORDERS: 'orders:all',
  ORDER_BY_ID: (id: string) => `orders:${id}`,
};

@Injectable()
export class OrdersService {
  private readonly logger = new Logger(OrdersService.name);

  constructor(
    private readonly ordersRepository: OrdersRepository,
    private readonly cacheService: CacheService,
  ) {}

  async findAll(): Promise<OrderResponseDto[]> {
    const cached = await this.cacheService.get<OrderResponseDto[]>(CACHE_KEYS.ALL_ORDERS);
    if (cached) {
      this.logger.debug('Cache HIT: orders:all');
      return cached;
    }
    this.logger.debug('Cache MISS: orders:all — querying database');
    const orders = await this.ordersRepository.findAllActive();
    const result = orders.map(this.toResponseDto);
    await this.cacheService.set(CACHE_KEYS.ALL_ORDERS, result);
    return result;
  }

  async findOne(id: string): Promise<OrderResponseDto> {
    const cached = await this.cacheService.get<OrderResponseDto>(CACHE_KEYS.ORDER_BY_ID(id));
    if (cached) {
      this.logger.debug(`Cache HIT: ${CACHE_KEYS.ORDER_BY_ID(id)}`);
      return cached;
    }
    const order = await this.findOrderOrFail(id);
    const result = this.toResponseDto(order);
    await this.cacheService.set(CACHE_KEYS.ORDER_BY_ID(id), result);
    return result;
  }

  async create(dto: CreateOrderDto): Promise<OrderResponseDto> {
    const sequelize = this.ordersRepository.getSequelize();
    const transaction = await sequelize.transaction();
    try {
      const order = await this.ordersRepository.create(dto, transaction);
      await transaction.commit();
      await this.cacheService.del(CACHE_KEYS.ALL_ORDERS);
      this.logger.log(`Order created: ${order.id} for client "${dto.clientName}"`);
      return this.toResponseDto(order);
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  }

  async advance(id: string): Promise<OrderResponseDto | { deleted: true; id: string }> {
    const order = await this.findOrderOrFail(id);
    const nextStatus = ORDER_STATUS_TRANSITIONS[order.status];

    if (!nextStatus) {
      throw new ConflictException(
        `Order "${id}" is already in final state "${order.status}" and cannot be advanced.`,
      );
    }

    const sequelize = this.ordersRepository.getSequelize();
    const transaction = await sequelize.transaction();

    try {
      if (nextStatus === OrderStatus.DELIVERED) {
        await this.ordersRepository.delete(id, transaction);
        await transaction.commit();
        await this.cacheService.del(CACHE_KEYS.ORDER_BY_ID(id));
        await this.cacheService.del(CACHE_KEYS.ALL_ORDERS);
        this.logger.log(`Order ${id} delivered and removed from DB`);
        return { deleted: true, id };
      }

      await this.ordersRepository.updateStatus(id, nextStatus, transaction);
      await transaction.commit();
      await this.cacheService.del(CACHE_KEYS.ORDER_BY_ID(id));
      await this.cacheService.del(CACHE_KEYS.ALL_ORDERS);
      this.logger.log(`Order ${id} advanced to "${nextStatus}"`);
      const updated = await this.ordersRepository.findById(id);
      return this.toResponseDto(updated);
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  }

  async deleteOldOrders(maxAgeHours: number): Promise<number> {
    const old = await this.ordersRepository.findOlderThan(maxAgeHours);
    if (!old.length) return 0;
    const sequelize = this.ordersRepository.getSequelize();
    for (const order of old) {
      const t = await sequelize.transaction();
      try {
        await this.ordersRepository.delete(order.id, t);
        await t.commit();
        await this.cacheService.del(CACHE_KEYS.ORDER_BY_ID(order.id));
      } catch (e) {
        await t.rollback();
        this.logger.error(`Failed to delete old order ${order.id}: ${e.message}`);
      }
    }
    await this.cacheService.del(CACHE_KEYS.ALL_ORDERS);
    this.logger.log(`Cleanup job: deleted ${old.length} old order(s)`);
    return old.length;
  }

  private async findOrderOrFail(id: string): Promise<Order> {
    const order = await this.ordersRepository.findById(id);
    if (!order) throw new NotFoundException(`Order with id "${id}" not found`);
    return order;
  }

  private toResponseDto(order: Order): OrderResponseDto {
    return {
      id: order.id,
      clientName: order.clientName,
      status: order.status,
      totalAmount: Number(order.totalAmount),
      items: (order.items || []).map((item) => ({
        id: item.id,
        description: item.description,
        quantity: item.quantity,
        unitPrice: Number(item.unitPrice),
        subtotal: Number(item.subtotal),
      })),
      createdAt: order.createdAt,
      updatedAt: order.updatedAt,
    };
  }
}
