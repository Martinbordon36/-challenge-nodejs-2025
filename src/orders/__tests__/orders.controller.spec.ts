import { Test, TestingModule } from '@nestjs/testing';
import { OrdersController } from '../orders.controller';
import { OrdersService } from '../orders.service';
import { OrderStatus } from '../enums/order-status.enum';
import { OrderResponseDto } from '../dto/order-response.dto';

const mockOrderResponse: OrderResponseDto = {
  id: 'uuid-1234',
  clientName: 'Ana López',
  status: OrderStatus.INITIATED,
  totalAmount: 110,
  items: [
    { id: 'item-1', description: 'Ceviche', quantity: 2, unitPrice: 50, subtotal: 100 },
    { id: 'item-2', description: 'Chicha morada', quantity: 1, unitPrice: 10, subtotal: 10 },
  ],
  createdAt: new Date(),
  updatedAt: new Date(),
};

const mockOrdersService = {
  findAll: jest.fn(),
  findOne: jest.fn(),
  create: jest.fn(),
  advance: jest.fn(),
};

describe('OrdersController', () => {
  let controller: OrdersController;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [OrdersController],
      providers: [{ provide: OrdersService, useValue: mockOrdersService }],
    }).compile();
    controller = module.get<OrdersController>(OrdersController);
    jest.clearAllMocks();
  });

  describe('GET /orders', () => {
    it('should return list of active orders', async () => {
      mockOrdersService.findAll.mockResolvedValue([mockOrderResponse]);
      const result = await controller.findAll();
      expect(result).toHaveLength(1);
      expect(result[0].id).toBe('uuid-1234');
    });
  });

  describe('GET /orders/:id', () => {
    it('should return a single order', async () => {
      mockOrdersService.findOne.mockResolvedValue(mockOrderResponse);
      const result = await controller.findOne('uuid-1234');
      expect(result.id).toBe('uuid-1234');
      expect(result.clientName).toBe('Ana López');
    });
  });

  describe('POST /orders', () => {
    it('should create a new order with status initiated', async () => {
      mockOrdersService.create.mockResolvedValue(mockOrderResponse);
      const dto = {
        clientName: 'Ana López',
        items: [{ description: 'Ceviche', quantity: 2, unitPrice: 50 }],
      };
      const result = await controller.create(dto);
      expect(mockOrdersService.create).toHaveBeenCalledWith(dto);
      expect(result.status).toBe(OrderStatus.INITIATED);
    });
  });

  describe('POST /orders/:id/advance', () => {
    it('should advance order status to SENT', async () => {
      const advanced = { ...mockOrderResponse, status: OrderStatus.SENT };
      mockOrdersService.advance.mockResolvedValue(advanced);
      const result = await controller.advance('uuid-1234') as any;
      expect(mockOrdersService.advance).toHaveBeenCalledWith('uuid-1234');
      expect(result.status).toBe(OrderStatus.SENT);
    });

    it('should return deleted flag when order reaches delivered', async () => {
      mockOrdersService.advance.mockResolvedValue({ deleted: true, id: 'uuid-1234' });
      const result = await controller.advance('uuid-1234') as any;
      expect(result.deleted).toBe(true);
      expect(result.id).toBe('uuid-1234');
    });
  });
});
