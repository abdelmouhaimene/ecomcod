import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { ParcelDimensions } from '@repo/types';
import { In, type Repository } from 'typeorm';
import { ProductSku } from '../products/entities/product-sku.entity.js';
import { Product } from '../products/entities/product.entity.js';

/** cm³ per kg used by Algerian carriers for volumetric weight (L×W×H / 5000). */
export const VOLUMETRIC_DIVISOR = 5000;

export interface UnitSize {
    weight: number | null;
    length: number | null;
    width: number | null;
    height: number | null;
}

/**
 * Billable parcel for a set of units: the larger of the real weight and the
 * volumetric weight of all units together. Units without a known weight or
 * size add nothing; when no unit is known at all the result is `undefined`
 * and carriers apply their default (1 kg).
 */
export function parcelFor(units: Array<{ size: UnitSize; quantity: number }>): ParcelDimensions | undefined {
    let realWeight = 0;
    let volume = 0;
    let known = false;
    for (const { size, quantity } of units) {
        if (quantity <= 0) continue;
        if (size.weight) {
            realWeight += size.weight * quantity;
            known = true;
        }
        if (size.length && size.width && size.height) {
            volume += size.length * size.width * size.height * quantity;
            known = true;
        }
    }
    if (!known) return undefined;
    const weight = Math.max(realWeight, volume / VOLUMETRIC_DIVISOR);
    // Grams precision is plenty; never send 0 kg.
    return { weight: Math.max(0.1, Math.round(weight * 1000) / 1000) };
}

@Injectable()
export class ParcelService {
    constructor(
        @InjectRepository(Product) private readonly products: Repository<Product>,
        @InjectRepository(ProductSku) private readonly skus: Repository<ProductSku>,
    ) { }

    /** For order lines, which already know their product. */
    async forProducts(lines: Array<{ productId: string; quantity: number }>): Promise<ParcelDimensions | undefined> {
        const ids = [...new Set(lines.map((line) => line.productId))];
        if (ids.length === 0) return undefined;
        const products = await this.products.find({
            where: { id: In(ids) },
            select: { id: true, weight: true, length: true, width: true, height: true },
        });
        const byId = new Map(products.map((product) => [product.id, product]));
        return parcelFor(
            lines
                .map((line) => ({ size: byId.get(line.productId), quantity: line.quantity }))
                .filter((unit): unit is { size: Product; quantity: number } => !!unit.size),
        );
    }

    /** For a storefront bag, which only knows SKUs. Unknown SKUs are ignored. */
    async forSkus(items: Array<{ skuId: string; quantity: number }>): Promise<ParcelDimensions | undefined> {
        const ids = [...new Set(items.map((item) => item.skuId))];
        if (ids.length === 0) return undefined;
        const skus = await this.skus.find({ where: { id: In(ids) }, select: { id: true, productId: true } });
        const productBySku = new Map(skus.map((sku) => [sku.id, sku.productId]));
        return this.forProducts(
            items.flatMap((item) => {
                const productId = productBySku.get(item.skuId);
                return productId ? [{ productId, quantity: item.quantity }] : [];
            }),
        );
    }
}
