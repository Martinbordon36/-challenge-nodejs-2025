import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsString,
  IsNotEmpty,
  IsArray,
  ValidateNested,
  ArrayMinSize,
  IsNumber,
  IsPositive,
  MinLength,
  MaxLength,
  Min,
} from 'class-validator';

export class CreateOrderItemDto {
  @ApiProperty({ example: 'Ceviche', description: 'Descripción del ítem' })
  @IsString()
  @IsNotEmpty()
  @MinLength(1)
  @MaxLength(255)
  description: string;

  @ApiProperty({ example: 2, description: 'Cantidad del ítem' })
  @IsNumber()
  @IsPositive()
  @Min(1)
  quantity: number;

  @ApiProperty({ example: 50, description: 'Precio unitario' })
  @IsNumber()
  @IsPositive()
  unitPrice: number;
}

export class CreateOrderDto {
  @ApiProperty({ example: 'Ana López', description: 'Nombre del cliente' })
  @IsString()
  @IsNotEmpty()
  @MinLength(2)
  @MaxLength(100)
  clientName: string;

  @ApiProperty({ type: [CreateOrderItemDto], description: 'Ítems de la orden' })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => CreateOrderItemDto)
  items: CreateOrderItemDto[];
}
