# 🍽️ Restaurant Orders API

> OlaClick Backend Challenge — NestJS + TypeScript + Sequelize + PostgreSQL + Redis

## 🚀 Levantar con Docker (recomendado)

```bash
# 1. Copiar variables de entorno
cp .env.example .env

# 2. Levantar todos los servicios
docker compose up --build

# API:    http://localhost:3000
# Swagger: http://localhost:3000/api/docs
```

## 🧪 Correr tests

```bash
npm install
npm run test
npm run test:cov
```

## 📌 Endpoints

| Método | Ruta | Descripción |
|---|---|---|
| `GET` | `/orders` | Lista órdenes activas (cached 30s) |
| `POST` | `/orders` | Crea nueva orden |
| `GET` | `/orders/:id` | Detalle de orden |
| `POST` | `/orders/:id/advance` | Avanza estado |

### Crear orden — ejemplo cURL

```bash
curl -X POST http://localhost:3000/orders \
  -H "Content-Type: application/json" \
  -d '{
    "clientName": "Ana López",
    "items": [
      { "description": "Ceviche", "quantity": 2, "unitPrice": 50 },
      { "description": "Chicha morada", "quantity": 1, "unitPrice": 10 }
    ]
  }'
```

### Estado de transiciones

```
initiated → sent → delivered (se elimina de DB y caché)
```

## 🏗 Arquitectura

- **NestJS modular** con Controllers, Services, Repositories (SRP)
- **SOLID**: cada capa con única responsabilidad, DI via constructores
- **Redis** caché con TTL 30s, invalidación en cada mutación
- **Transacciones Sequelize** en create, advance y delete
- **Global filters + interceptors**: errores estructurados, logging, response wrapping
- **@nestjs/schedule** cleanup job (elimina órdenes antiguas cada hora)
- **Swagger** en `/api/docs`
