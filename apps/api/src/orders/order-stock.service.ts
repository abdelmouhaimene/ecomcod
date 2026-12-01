import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, type EntityManager, type Repository } from 'typeorm';
import { CACHE_PREFIXES, checkoutKey, productKey, skuKey } from '../cache/cache-keys.js';
import { CacheService } from '../cache/cache.service.js';
import { LockService, type RedisLock } from '../cache/lock.service.js';
import { ProductSku } from '../products/entities/product-sku.entity.js';
import { Product } from '../products/entities/product.entity.js';
import { StockMovement } from '../stock/entities/stock-movement.entity.js';

const roundMoney = (value: number): number => Math.round((value + Number.EPSILON) * 100) / 100;

export interface StockTouch {
    skuIds: string[];
    productIds: string[];
}

/**
 * Moves an order's units out of and back into stock. Each move is one
 * stock movement per SKU (SALE out, RETURN back) linked to the order, so the
 * stock history always explains the current quantity.
 *
 * Lock order is always SKUs then products (by id) to avoid deadlocks.
 */
@Injectable()
export class OrderStockService {
    constructor(
        @InjectRepository(ProductSku) private readonly skus: Repository<ProductSku>,
        private readonly cache: CacheService,
        private readonly lock: LockService,
    ) { }

    /** Units needed per SKU; throws when one is missing, inactive or short. No lock, no change. */
    async assertAvailable(required: Map<string, number>): Promise<void> {
        const skuIds = [...required.keys()];
        if (skuIds.length === 0) return;
        const rows = await this.skus.find({ where: { id: In(skuIds) } });
        const byId = new Map(rows.map((sku) => [sku.id, sku]));
        for (const [skuId, quantity] of required) {
            const sku = byId.get(skuId);
            if (!sku) throw new NotFoundException('SKU not found');
            if (!sku.isActive) throw new BadRequestException(`${sku.label} is no longer available.`);
            if (sku.stockQuantity < quantity) {
                throw new BadRequestException(
                    `Insufficient stock for ${sku.label}: required ${quantity}, available ${sku.stockQuantity}.`,
                );
            }
        }
    }

    /**
     * Best-effort Redis guard around contending stock changes. Failing to get
     * a lock never blocks; PostgreSQL row locks inside the transaction decide.
     */
    async withSkuLocks<T>(skuIds: string[], task: () => Promise<T>): Promise<T> {
        const locks: RedisLock[] = [];
        for (const key of [...new Set(skuIds)].map(checkoutKey).sort()) {
            const acquired = await this.lock.acquire(key, 15);
            if (acquired) locks.push(acquired);
        }
        try {
            return await task();
        } finally {
            for (const held of locks.reverse()) await held.release();
        }
    }

    /** Inside a transaction: checks and removes the units, records SALE movements. */
    async deduct(manager: EntityManager, orderId: string, required: Map<string, number>): Promise<StockTouch> {
        const entries = [...required.entries()].filter(([, quantity]) => quantity > 0).sort(([a], [b]) => a.localeCompare(b));
        const skuIds = entries.map(([skuId]) => skuId);
        if (skuIds.length === 0) return { skuIds: [], productIds: [] };

        const locked = await manager.find(ProductSku, {
            where: { id: In(skuIds) },
            order: { id: 'ASC' },
            lock: { mode: 'pessimistic_write' },
        });
        const byId = new Map(locked.map((sku) => [sku.id, sku]));
        for (const [skuId, quantity] of entries) {
            const sku = byId.get(skuId);
            if (!sku) throw new NotFoundException('SKU not found');
            if (!sku.isActive) throw new BadRequestException(`${sku.label} is no longer available.`);
            if (sku.stockQuantity < quantity) {
                throw new BadRequestException(
                    `Insufficient stock for ${sku.label}: required ${quantity}, available ${sku.stockQuantity}.`,
                );
            }
        }

        const now = new Date();
        const soldByProduct = new Map<string, number>();
        for (const [skuId, quantity] of entries) {
            const sku = byId.get(skuId)!;
            await manager.update(ProductSku, skuId, { stockQuantity: sku.stockQuantity - quantity, updatedAt: now });
            soldByProduct.set(sku.productId, (soldByProduct.get(sku.productId) ?? 0) + quantity);
        }
        await manager.save(
            StockMovement,
            entries.map(([skuId, quantity]) =>
                manager.create(StockMovement, {
                    skuId,
                    productId: byId.get(skuId)!.productId,
                    sourceType: 'SALE' as const,
                    stockEntryId: null,
                    orderId,
                    quantity: -quantity,
                    unitPrice: byId.get(skuId)!.PMP,
                }),
            ),
        );

        const productIds = [...soldByProduct.keys()].sort();
        await this.refreshProducts(manager, productIds, soldByProduct);
        return { skuIds, productIds };
    }

    /**
     * Inside a transaction: puts back every unit the order took (SALE minus
     * RETURN movements), at the cost they left with, and records RETURN movements.
     */
    async restore(manager: EntityManager, orderId: string): Promise<StockTouch> {
        const movements = await manager.find(StockMovement, { where: { orderId } });
        const pending = new Map<string, { productId: string; quantity: number; cost: number }>();
        for (const movement of movements) {
            const entry = pending.get(movement.skuId) ?? { productId: movement.productId, quantity: 0, cost: 0 };
            if (movement.sourceType === 'SALE') {
                entry.quantity += -movement.quantity;
                entry.cost += -movement.quantity * movement.unitPrice;
            } else if (movement.sourceType === 'RETURN') {
                entry.quantity -= movement.quantity;
                entry.cost -= movement.quantity * movement.unitPrice;
            }
            pending.set(movement.skuId, entry);
        }
        const entries = [...pending.entries()].filter(([, entry]) => entry.quantity > 0).sort(([a], [b]) => a.localeCompare(b));
        if (entries.length === 0) return { skuIds: [], productIds: [] };

        const skuIds = entries.map(([skuId]) => skuId);
        const locked = await manager.find(ProductSku, {
            where: { id: In(skuIds) },
            order: { id: 'ASC' },
            lock: { mode: 'pessimistic_write' },
        });
        const byId = new Map(locked.map((sku) => [sku.id, sku]));
        const now = new Date();
        const returnedByProduct = new Map<string, number>();
        const created: StockMovement[] = [];
        for (const [skuId, entry] of entries) {
            const sku = byId.get(skuId);
            // A deleted SKU cascades its movements away; nothing to restore then.
            if (!sku) continue;
            const unitCost = roundMoney(entry.cost / entry.quantity);
            const stockAfter = sku.stockQuantity + entry.quantity;
            const PMP = roundMoney((sku.PMP * Math.max(sku.stockQuantity, 0) + unitCost * entry.quantity) / stockAfter);
            await manager.update(ProductSku, skuId, { stockQuantity: stockAfter, PMP, updatedAt: now });
            returnedByProduct.set(sku.productId, (returnedByProduct.get(sku.productId) ?? 0) - entry.quantity);
            created.push(
                manager.create(StockMovement, {
                    skuId,
                    productId: sku.productId,
                    sourceType: 'RETURN' as const,
                    stockEntryId: null,
                    orderId,
                    quantity: entry.quantity,
                    unitPrice: unitCost,
                }),
            );
        }
        if (created.length > 0) await manager.save(StockMovement, created);

        const productIds = [...returnedByProduct.keys()].sort();
        await this.refreshProducts(manager, productIds, returnedByProduct);
        return { skuIds: [...byId.keys()], productIds };
    }

    /** Product totals follow their active SKUs; `soldDelta` adjusts the real sales counter. */
    private async refreshProducts(
        manager: EntityManager,
        productIds: string[],
        soldDelta: Map<string, number>,
    ): Promise<void> {
        if (productIds.length === 0) return;
        const products = await manager.find(Product, {
            where: { id: In(productIds) },
            order: { id: 'ASC' },
            lock: { mode: 'pessimistic_write' },
        });
        const activeSkus = await manager.find(ProductSku, { where: { productId: In(productIds), isActive: true } });
        for (const product of products) {
            const productSkus = activeSkus.filter((sku) => sku.productId === product.id);
            const quantity = productSkus.reduce((sum, sku) => sum + sku.stockQuantity, 0);
            const weighted = productSkus.reduce((sum, sku) => sum + sku.PMP * sku.stockQuantity, 0);
            await manager.update(Product, product.id, {
                quantity,
                PMP: quantity > 0 ? roundMoney(weighted / quantity) : 0,
                realSolds: Math.max(0, product.realSolds + (soldDelta.get(product.id) ?? 0)),
            });
        }
    }

    /** Storefront caches show stock; refresh them after any move. */
    async invalidate(touch: StockTouch): Promise<void> {
        await this.cache.invalidatePrefix(CACHE_PREFIXES.catalog);
        await this.cache.invalidate(
            CACHE_PREFIXES.families,
            CACHE_PREFIXES.offersActive,
            CACHE_PREFIXES.stockAvailability,
            ...touch.productIds.map(productKey),
            ...touch.skuIds.map(skuKey),
        );
    }
}
