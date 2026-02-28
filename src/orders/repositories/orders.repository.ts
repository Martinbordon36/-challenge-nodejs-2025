import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/sequelize';
import { Transaction } from 'sequelize';
import { Order } from '../entities/order.entity';
import { OrderItem } from '../entities/order-item.entity';
import { OrderStatus } from '../enums/order-status.enum';
import { CreateOrderDto } from '../dto/create-order.dto';

@Injectable()
export class OrdersRepository {
  constructor(
    @InjectModel(Order) private readonly orderModel: typeof Order,
    @InjectModel(OrderItem) private readonly orderItemModel: typeof OrderItem,
  ) { }

  async findAllActive(): Promise<Order[]> {
    return this.orderModel.findAll({
      where: { status: [OrderStatus.INITIATED, OrderStatus.SENT] },
      include: [{ model: OrderItem }],
      order: [['created_at', 'DESC']],
    });
  }

  async findById(id: string): Promise<Order | null> {
    return this.orderModel.findByPk(id, {
      include: [{ model: OrderItem }],
    });
  }

  async create(dto: CreateOrderDto, transaction: Transaction): Promise<Order> {
    const totalAmount = dto.items.reduce(
      (sum, item) => sum + item.quantity * item.unitPrice,
      0,
    );

    // Step 1: create the order row inside the transaction
    const order = await this.orderModel.create(
      {
        clientName: dto.clientName,
        status: OrderStatus.INITIATED,
        totalAmount,
      },
      { transaction },
    );

    // Step 2: bulk-create items inside the same transaction
    await this.orderItemModel.bulkCreate(
      dto.items.map((item) => ({
        orderId: order.id,
        description: item.description,
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        subtotal: item.quantity * item.unitPrice,
      })),
      { transaction },
    );

    // Step 3: return a plain object built from what we already have
    // (no extra DB call needed — avoids querying inside/after a closed transaction)
    order.items = dto.items.map((item, index) => {
      const built = this.orderItemModel.build({
        orderId: order.id,
        description: item.description,
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        subtotal: item.quantity * item.unitPrice,
      });
      return built;
    }) as any;

    return order;
  }

  async updateStatus(id: string, status: OrderStatus, transaction?: Transaction): Promise<void> {
    await this.orderModel.update({ status }, { where: { id }, transaction });
  }

  async delete(id: string, transaction?: Transaction): Promise<void> {
    await this.orderModel.destroy({ where: { id }, transaction });
  }

  async findOlderThan(hours: number): Promise<Order[]> {
    const { Op } = await import('sequelize');
    const cutoffDate = new Date(Date.now() - hours * 60 * 60 * 1000);
    return this.orderModel.findAll({
      where: {
        createdAt: { [Op.lt]: cutoffDate },
        status: [OrderStatus.INITIATED, OrderStatus.SENT],
      },
    });
  }

  getSequelize() {
    return this.orderModel.sequelize;
  }
}