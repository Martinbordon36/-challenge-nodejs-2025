import {
  Table,
  Column,
  Model,
  DataType,
  HasMany,
  CreatedAt,
  UpdatedAt,
  Default,
  PrimaryKey,
} from 'sequelize-typescript';
import { OrderItem } from './order-item.entity';
import { OrderStatus } from '../enums/order-status.enum';

@Table({ tableName: 'orders', timestamps: true })
export class Order extends Model {
  @PrimaryKey
  @Default(DataType.UUIDV4)
  @Column(DataType.UUID)
  id: string;

  @Column({ type: DataType.STRING, allowNull: false, field: 'client_name' })
  clientName: string;

  @Default(OrderStatus.INITIATED)
  @Column({ type: DataType.ENUM(...Object.values(OrderStatus)), allowNull: false })
  status: OrderStatus;

  @Column({ type: DataType.DECIMAL(10, 2), allowNull: false, defaultValue: 0, field: 'total_amount' })
  totalAmount: number;

  @HasMany(() => OrderItem, { onDelete: 'CASCADE' })
  items: OrderItem[];

  @CreatedAt
  @Column({ field: 'created_at' })
  createdAt: Date;

  @UpdatedAt
  @Column({ field: 'updated_at' })
  updatedAt: Date;
}
