# 🍽️ Restaurant Orders API

> OlaClick Backend Challenge — NestJS + TypeScript + Sequelize + PostgreSQL + Redis

## 🚀 Levantar con Docker 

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
    "clientName": "Martin Bordon",
    "items": [
      { "description": "Lomito", "quantity": 2, "unitPrice": 50 },
      { "description": "Pizza ", "quantity": 1, "unitPrice": 10 }
    ]
  }'
```

### Prueba en Swagger 
<img width="1465" height="457" alt="Screenshot 2026-02-28 at 22 55 12" src="https://github.com/user-attachments/assets/e68ed005-aa6c-47e1-b5fc-6e936e93a7ed" />

```
GET /orders
No requiere params y obtenemos todas las ordenes

POST /orders
Body 

{
  "clientName": "Ana López",
  "items": [
    {
      "description": "Ceviche",
      "quantity": 2,
      "unitPrice": 50
    }
  ]
}

RESPONSE OK 

{
  "success": true,
  "data": {
    "id": "8001da68-832a-4025-9e0d-4558e0ccda95",
    "clientName": "Josefina Lopez",
    "status": "initiated",
    "totalAmount": 100,
    "items": [
      {
        "description": "Pizza",
        "quantity": 2,
        "unitPrice": 50,
        "subtotal": 100
      }
    ],
    "createdAt": "2026-03-01T01:57:44.702Z",
    "updatedAt": "2026-03-01T01:57:44.702Z"
  },
  "timestamp": "2026-03-01T01:57:44.725Z"
}

GET /orders/{id] 

Enviamos como params el ID de la orden
EJ: 
id: 8001da68-832a-4025-9e0d-4558e0ccda95

RESPONSE OK 

{
  "id": "string",
  "clientName": "string",
  "status": "initiated",
  "totalAmount": 0,
  "items": [
    {
      "id": "string",
      "description": "string",
      "quantity": 0,
      "unitPrice": 0,
      "subtotal": 0
    }
  ],
  "createdAt": "2026-03-01T02:28:48.310Z",
  "updatedAt": "2026-03-01T02:28:48.310Z"
}

POST /orders/{id]/advance cambia el estado de la orden

Enviamos como params el ID de la orden
id: 6c2598fb-05bf-47d3-995b-6de51b95a1c1

RESPOPNSE OK:

{
  "success": true,
  "data": {
    "deleted": true,
    "id": "6c2598fb-05bf-47d3-995b-6de51b95a1c1"
  },
  "timestamp": "2026-03-01T01:15:36.445Z"
}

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

### Preguntas adicionales

### ¿Cómo desacoplarías la lógica de negocio del framework NestJS?

Un problema central que observo es que hoy OrdersService conoce NestJS: usa @Injectable(), NotFoundException, Logger — todo del framework. Si se realiza la migracion a otro framework, hay que realizar un analisis profundo.
Mi solución es utliziar una Arquitectura Hexagonal (Ports & Adapters) por ende el controller de NestJS solo orquesta: recibe el request, llama el use case, devuelve la respuesta. No sabe nada del negocio.

### ¿Cómo escalarías esta API para soportar miles de órdenes concurrentes?

Lo abordaría en capas, de menor a mayor complejidad:

### Nivel 1 — Optimizaciones inmediatas (sin cambiar arquitectura):

Índices en PostgreSQL sobre status y created_at en la tabla orders. Hoy un findAll con WHERE status IN (...) hace un full scan.
Connection pooling con PgBouncer entre la API y Postgres. Cada instancia de Node abre conexiones; sin pooler, Postgres se puede llegar a saturar rápido.
Ajustar el TTL de Redis según el patrón de uso real. Si las órdenes cambian cada 5 segundos, 30s de caché es demasiado; si el tráfico es de lectura masiva, podría subirse.

### Nivel 2 — Escala horizontal:

Múltiples instancias de la API detrás de un load balancer (Nginx, AWS ALB). Node es single-threaded; la forma más directa de aprovechar múltiples cores es correr varias instancias.
Redis compartido entre todas las instancias. Ya esta implementado, entonces — el caché es distribuido por diseño. Cualquier instancia que invalide orders:all lo invalida para todas.
Read replicas en Postgres para GET /orders y GET /orders/:id. Las escrituras van al primary, las lecturas a las réplicas.

Nivel 3 — Desacoplamiento asíncrono:

El endpoint POST /orders/:id/advance hoy es síncrono: recibe el request, escribe en DB, invalida caché, responde. Con miles de requests concurrentes, esto genera contención en las filas de la tabla.

La solución es una cola de mensajes (RabbitMQ o Kafka): el endpoint encola el evento ORDER_ADVANCED y responde 202 Accepted inmediatamente. Un worker consume la cola y ejecuta la transición. Esto desacopla la latencia del cliente del tiempo de procesamiento real.

Nivel 4 — Si el volumen es extremo:

CQRS: separar el modelo de escritura (commands) del modelo de lectura (queries). Las lecturas de órdenes podrían servirse desde una proyección desnormalizada en Redis o Elasticsearch, sin tocar Postgres.
Particionado de la tabla orders por fecha o por estado en Postgres, para mantener el rendimiento de queries cuando la tabla crece a millones de filas.

### ¿Qué ventajas ofrece Redis en este caso y qué alternativas considerarías?

El patrón de acceso de esta API es read-heavy y write-invalidate: GET /orders se llama con mucha frecuencia, los datos cambian poco (solo cuando se crea o avanza una orden), y cuando cambian hay que invalidar inmediatamente. Redis es ideal para esto por tres razones:

TTL nativo por clave — SETEX orders:all 30 <data> es atómico. No hay que implementar lógica de expiración.
Latencia sub-milisegundo — una consulta a Postgres con JOIN tarda 5-20ms; Redis responde en menos de 1ms. Con alto tráfico, la diferencia es enorme.
Operaciones atómicas — DEL orders:all invalida instantáneamente para todas las instancias de la API sin condiciones de carrera

Una alternativa podria ser In-memory cache o Elasticsearch si se necesitara búsqueda full-text, filtros complejos o agregaciones sobre órdenes. No reemplazaria Redis, lo complementa.
