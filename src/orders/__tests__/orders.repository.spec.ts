import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/sequelize';
import { OrdersRepository } from '../repositories/orders.repository';
import { Order } from '../entities/order.entity';
import { OrderItem } from '../entities/order-item.entity';
import { OrderStatus } from '../enums/order-status.enum';
import { CreateOrderDto } from '../dto/create-order.dto';

// ─── Fixtures ─────────────────────────────────────────────────────────────────

const mockTransaction = { commit: jest.fn(), rollback: jest.fn() };

const mockSequelizeInstance = {
    transaction: jest.fn().mockResolvedValue(mockTransaction),
};

const mockCreatedOrder = {
    id: 'uuid-1111',
    clientName: 'Ana López',
    status: OrderStatus.INITIATED,
    totalAmount: 110,
    items: [] as any[],
    createdAt: new Date(),
    updatedAt: new Date(),
};

const mockOrderModel = {
    findAll: jest.fn(),
    findByPk: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    destroy: jest.fn(),
    sequelize: mockSequelizeInstance,
};

const mockOrderItemModel = {
    bulkCreate: jest.fn(),
};

const dto: CreateOrderDto = {
    clientName: 'Ana López',
    items: [
        { description: 'Ceviche', quantity: 2, unitPrice: 50 },
        { description: 'Chicha morada', quantity: 1, unitPrice: 10 },
    ],
};

// ─── Tests ────────────────────────────────────────────────────────────────────

describe('OrdersRepository', () => {
    let repository: OrdersRepository;

    beforeEach(async () => {
        const module: TestingModule = await Test.createTestingModule({
            providers: [
                OrdersRepository,
                { provide: getModelToken(Order), useValue: mockOrderModel },
                { provide: getModelToken(OrderItem), useValue: mockOrderItemModel },
            ],
        }).compile();

        repository = module.get<OrdersRepository>(OrdersRepository);
        jest.clearAllMocks();

        // Default: create returns a mutable mock order
        mockOrderModel.create.mockResolvedValue({ ...mockCreatedOrder, items: [] });
        mockOrderItemModel.bulkCreate.mockResolvedValue([]);
    });

    // ─── findAllActive ──────────────────────────────────────────────────────────

    describe('findAllActive()', () => {
        it('should return orders with status initiated and sent', async () => {
            mockOrderModel.findAll.mockResolvedValue([mockCreatedOrder]);

            const result = await repository.findAllActive();

            expect(mockOrderModel.findAll).toHaveBeenCalledWith(
                expect.objectContaining({
                    where: { status: [OrderStatus.INITIATED, OrderStatus.SENT] },
                }),
            );
            expect(result).toHaveLength(1);
            expect(result[0].id).toBe('uuid-1111');
        });

        it('should return empty array when no active orders exist', async () => {
            mockOrderModel.findAll.mockResolvedValue([]);
            const result = await repository.findAllActive();
            expect(result).toHaveLength(0);
        });

        it('should include OrderItem in the query', async () => {
            mockOrderModel.findAll.mockResolvedValue([]);
            await repository.findAllActive();
            expect(mockOrderModel.findAll).toHaveBeenCalledWith(
                expect.objectContaining({
                    include: expect.arrayContaining([expect.objectContaining({ model: OrderItem })]),
                }),
            );
        });

        it('should order results by created_at DESC', async () => {
            mockOrderModel.findAll.mockResolvedValue([]);
            await repository.findAllActive();
            expect(mockOrderModel.findAll).toHaveBeenCalledWith(
                expect.objectContaining({ order: [['created_at', 'DESC']] }),
            );
        });
    });

    // ─── findById ───────────────────────────────────────────────────────────────

    describe('findById()', () => {
        it('should return order with items when found', async () => {
            mockOrderModel.findByPk.mockResolvedValue(mockCreatedOrder);

            const result = await repository.findById('uuid-1111');

            expect(mockOrderModel.findByPk).toHaveBeenCalledWith(
                'uuid-1111',
                expect.objectContaining({ include: [{ model: OrderItem }] }),
            );
            expect(result.id).toBe('uuid-1111');
        });

        it('should return null when order not found', async () => {
            mockOrderModel.findByPk.mockResolvedValue(null);
            const result = await repository.findById('nonexistent');
            expect(result).toBeNull();
        });
    });

    // ─── create ─────────────────────────────────────────────────────────────────

    describe('create()', () => {
        it('should create order and bulk-create items', async () => {
            const result = await repository.create(dto, mockTransaction as any);

            expect(mockOrderModel.create).toHaveBeenCalledWith(
                expect.objectContaining({
                    clientName: 'Ana López',
                    status: OrderStatus.INITIATED,
                    totalAmount: 110,
                }),
                { transaction: mockTransaction },
            );
            expect(mockOrderItemModel.bulkCreate).toHaveBeenCalledWith(
                expect.arrayContaining([
                    expect.objectContaining({ description: 'Ceviche', subtotal: 100 }),
                    expect.objectContaining({ description: 'Chicha morada', subtotal: 10 }),
                ]),
                { transaction: mockTransaction },
            );
            expect(result).toBeDefined();
            expect(result.items).toHaveLength(2);
        });

        it('should calculate totalAmount correctly', async () => {
            const dtoMulti: CreateOrderDto = {
                clientName: 'Test',
                items: [
                    { description: 'A', quantity: 3, unitPrice: 20 }, // 60
                    { description: 'B', quantity: 2, unitPrice: 15 }, // 30
                    { description: 'C', quantity: 1, unitPrice: 5 },  // 5
                ],
            };

            await repository.create(dtoMulti, mockTransaction as any);

            expect(mockOrderModel.create).toHaveBeenCalledWith(
                expect.objectContaining({ totalAmount: 95 }),
                expect.any(Object),
            );
        });

        it('should calculate subtotal per item correctly', async () => {
            await repository.create(dto, mockTransaction as any);

            expect(mockOrderItemModel.bulkCreate).toHaveBeenCalledWith(
                expect.arrayContaining([
                    expect.objectContaining({ description: 'Ceviche', quantity: 2, unitPrice: 50, subtotal: 100 }),
                    expect.objectContaining({ description: 'Chicha morada', quantity: 1, unitPrice: 10, subtotal: 10 }),
                ]),
                expect.any(Object),
            );
        });

        it('should attach items to the order from memory (no extra DB call)', async () => {
            const result = await repository.create(dto, mockTransaction as any);

            // findByPk should NOT be called — items come from memory
            expect(mockOrderModel.findByPk).not.toHaveBeenCalled();
            expect(result.items).toHaveLength(2);
            expect(result.items[0].description).toBe('Ceviche');
            expect(result.items[0].subtotal).toBe(100);
        });

        it('should work without a transaction (optional param)', async () => {
            await expect(repository.create(dto)).resolves.not.toThrow();
            expect(mockOrderModel.create).toHaveBeenCalledWith(
                expect.any(Object),
                { transaction: undefined },
            );
        });
    });

    // ─── updateStatus ────────────────────────────────────────────────────────────

    describe('updateStatus()', () => {
        it('should update order status with transaction', async () => {
            mockOrderModel.update.mockResolvedValue([1]);

            await repository.updateStatus('uuid-1111', OrderStatus.SENT, mockTransaction as any);

            expect(mockOrderModel.update).toHaveBeenCalledWith(
                { status: OrderStatus.SENT },
                { where: { id: 'uuid-1111' }, transaction: mockTransaction },
            );
        });

        it('should update status without transaction', async () => {
            mockOrderModel.update.mockResolvedValue([1]);

            await repository.updateStatus('uuid-1111', OrderStatus.DELIVERED);

            expect(mockOrderModel.update).toHaveBeenCalledWith(
                { status: OrderStatus.DELIVERED },
                { where: { id: 'uuid-1111' }, transaction: undefined },
            );
        });
    });

    // ─── delete ──────────────────────────────────────────────────────────────────

    describe('delete()', () => {
        it('should destroy order with transaction', async () => {
            mockOrderModel.destroy.mockResolvedValue(1);

            await repository.delete('uuid-1111', mockTransaction as any);

            expect(mockOrderModel.destroy).toHaveBeenCalledWith({
                where: { id: 'uuid-1111' },
                transaction: mockTransaction,
            });
        });

        it('should destroy order without transaction', async () => {
            mockOrderModel.destroy.mockResolvedValue(1);

            await repository.delete('uuid-1111');

            expect(mockOrderModel.destroy).toHaveBeenCalledWith({
                where: { id: 'uuid-1111' },
                transaction: undefined,
            });
        });
    });

    // ─── getSequelize ────────────────────────────────────────────────────────────

    describe('getSequelize()', () => {
        it('should return the sequelize instance from the model', () => {
            const sequelize = repository.getSequelize();
            expect(sequelize).toBe(mockSequelizeInstance);
        });
    });
});