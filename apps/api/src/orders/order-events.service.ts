import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { OrderEventType, OrderStatus } from '@repo/types';
import type { EntityManager, Repository } from 'typeorm';
import { OrderEvent } from './entities/order-event.entity.js';
import type { OrderActor } from './order-mapper.js';

export interface OrderEventInput {
    type: OrderEventType;
    actor: OrderActor;
    message?: string | null;
    fromStatus?: OrderStatus | null;
    toStatus?: OrderStatus | null;
}

/** Writes and reads the append-only order history. */
@Injectable()
export class OrderEventsService {
    constructor(@InjectRepository(OrderEvent) private readonly events: Repository<OrderEvent>) { }

    /** Pass the transaction's manager so the line commits with the change it describes. */
    async record(orderId: string, input: OrderEventInput, manager?: EntityManager): Promise<void> {
        const repo = manager ? manager.getRepository(OrderEvent) : this.events;
        await repo.insert({
            orderId,
            type: input.type,
            fromStatus: input.fromStatus ?? null,
            toStatus: input.toStatus ?? null,
            message: input.message?.trim() ? input.message.trim().slice(0, 2000) : null,
            actorType: input.actor.type,
            actorId: input.actor.id,
            actorName: input.actor.name,
        });
    }

    list(orderId: string): Promise<OrderEvent[]> {
        return this.events.find({ where: { orderId }, order: { createdAt: 'ASC' } });
    }
}
