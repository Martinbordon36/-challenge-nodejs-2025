import { Test, TestingModule } from '@nestjs/testing';
import { NotFoundException, ConflictException } from '@nestjs/common';
import { OrdersService } from '../orders.service';
import { OrdersRepository } from '../repositories/orders.repository';
import { CacheService } from '../../cache/cache.service';
import { OrderStatus } from '../enums/order-status.enum';
import { CreateOrderDto } from '../dto/create-order.dto';

const mockTransaction = { commit: jest.fn(), rollback: jest.fn() };
const mockSequelize = { transaction: jest.fn().mockResolvedValue(mockTransaction) };

const mockOrdersRepository = {
  findAllActive: jest.fn(),
  findById: jest.fn(),
  create: jest.fn(),
  updateStatus: jest.fn(),
  delete: jest.fn(),
  findOlderThan: jest.fn(),
  getSequelize: jest.fn().mockReturnValue(mockSequelize),
};

const mockCacheService = {
  get: jest.fn(),
  set: jest.fn(),
  del: jest.fn(),
  delByPattern: jest.fn(),
};

const mockOrder = {
  id: 'uuid-1234',
  clientName: 'Ana López',
  status: OrderStatus.INITIATED,
  totalAmount: 110,
  items: [
    { id: 'item-1', description: 'Ceviche', quantity: 2, unitPrice: 50, subtotal: 100 },
    { id: 'item-2', description: 'Chicha morada', quantity: 1, unitPrice: 10, subtotal: 10 },
  ],
  createdAt: new Date('2025-01-01'),
  updatedAt: new Date('2025-01-01'),
};

const createOrderDto: CreateOrderDto = {
  clientName: 'Ana López',
  items: [
    { description: 'Ceviche', quantity: 2, unitPrice: 50 },
    { description: 'Chicha morada', quantity: 1, unitPrice: 10 },
  ],
};

describe('OrdersService', () => {
  let service: OrdersService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        OrdersService,
        { provide: OrdersRepository, useValue: mockOrdersRepository },
        { provide: CacheService, useValue: mockCacheService },
      ],
    }).compile();

    service = module.get<OrdersService>(OrdersService);
    jest.clearAllMocks();
    mockSequelize.transaction.mockResolvedValue(mockTransaction);
  });

  describe('findAll()', () => {
    it('should return cached orders when cache is warm', async () => {
      const cached = [mockOrder];
      mockCacheService.get.mockResolvedValue(cached);
      const result = await service.findAll();
      expect(mockCacheService.get).toHaveBeenCalledWith('orders:all');
      expect(mockOrdersRepository.findAllActive).not.toHaveBeenCalled();
      expect(result).toEqual(cached);
    });

    it('should query DB and populate cache on cache miss', async () => {
      mockCacheService.get.mockResolvedValue(null);
      mockOrdersRepository.findAllActive.mockResolvedValue([mockOrder]);
      const result = await service.findAll();
      expect(mockOrdersRepository.findAllActive).toHaveBeenCalledTimes(1);
      expect(mockCacheService.set).toHaveBeenCalledWith('orders:all', expect.any(Array));
      expect(result).toHaveLength(1);
      expect(result[0].clientName).toBe('Ana López');
    });
  });

  describe('findOne()', () => {
    it('should return a single order from cache', async () => {
      mockCacheService.get.mockResolvedValue(mockOrder);
      const result = await service.findOne('uuid-1234');
      expect(mockCacheService.get).toHaveBeenCalledWith('orders:uuid-1234');
      expect(mockOrdersRepository.findById).not.toHaveBeenCalled();
      expect(result).toEqual(mockOrder);
    });

    it('should throw NotFoundException when order does not exist', async () => {
      mockCacheService.get.mockResolvedValue(null);
      mockOrdersRepository.findById.mockResolvedValue(null);
      await expect(service.findOne('nonexistent-id')).rejects.toThrow(NotFoundException);
    });
  });

  describe('create()', () => {
    it('should create order, invalidate list cache, and return response', async () => {
      mockOrdersRepository.create.mockResolvedValue(mockOrder);
      const result = await service.create(createOrderDto);
      expect(mockOrdersRepository.create).toHaveBeenCalledWith(createOrderDto, expect.any(Object));
      expect(mockCacheService.del).toHaveBeenCalledWith('orders:all');
      expect(result.clientName).toBe('Ana López');
      expect(result.status).toBe(OrderStatus.INITIATED);
    });
  });

  describe('advance()', () => {
    it('should advance order from INITIATED to SENT', async () => {
      const sentOrder = { ...mockOrder, status: OrderStatus.SENT };
      mockCacheService.get.mockResolvedValue(null);
      mockOrdersRepository.findById
        .mockResolvedValueOnce(mockOrder)
        .mockResolvedValueOnce(sentOrder);
      const result = await service.advance('uuid-1234') as any;
      expect(mockOrdersRepository.updateStatus).toHaveBeenCalledWith('uuid-1234', OrderStatus.SENT, expect.any(Object));
      expect(result.status).toBe(OrderStatus.SENT);
    });

    it('should delete order when advancing from SENT to DELIVERED', async () => {
      const sentOrder = { ...mockOrder, status: OrderStatus.SENT };
      mockCacheService.get.mockResolvedValue(null);
      mockOrdersRepository.findById.mockResolvedValue(sentOrder);
      const result = await service.advance('uuid-1234') as any;
      expect(mockOrdersRepository.delete).toHaveBeenCalledWith('uuid-1234', expect.any(Object));
      expect(result.deleted).toBe(true);
      expect(result.id).toBe('uuid-1234');
    });

    it('should throw ConflictException when order is already in final state', async () => {
      const deliveredOrder = { ...mockOrder, status: OrderStatus.DELIVERED };
      mockCacheService.get.mockResolvedValue(null);
      mockOrdersRepository.findById.mockResolvedValue(deliveredOrder);
      await expect(service.advance('uuid-1234')).rejects.toThrow(ConflictException);
    });

    it('should throw NotFoundException when order does not exist', async () => {
      mockCacheService.get.mockResolvedValue(null);
      mockOrdersRepository.findById.mockResolvedValue(null);
      await expect(service.advance('nonexistent')).rejects.toThrow(NotFoundException);
    });
  });

  describe('deleteOldOrders()', () => {
    it('should delete old orders and return count', async () => {
      const oldOrders = [mockOrder, { ...mockOrder, id: 'uuid-5678' }];
      mockOrdersRepository.findOlderThan.mockResolvedValue(oldOrders);
      mockSequelize.transaction.mockResolvedValue({ commit: jest.fn(), rollback: jest.fn() });
      const deleted = await service.deleteOldOrders(24);
      expect(deleted).toBe(2);
    });

    it('should return 0 when no old orders found', async () => {
      mockOrdersRepository.findOlderThan.mockResolvedValue([]);
      const deleted = await service.deleteOldOrders(24);
      expect(deleted).toBe(0);
      expect(mockOrdersRepository.delete).not.toHaveBeenCalled();
    });
  });
});
