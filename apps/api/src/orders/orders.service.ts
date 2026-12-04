import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type {
    AppliedOfferPayload,
    AppliedOfferSelectionPayload,
    PublicOrder,
} from '@repo/types';
import { randomUUID } from 'node:crypto';
import { DataSource, In, type Repository } from 'typeorm';
import { ORDER_PENDING_STATUSES } from '@repo/types';
import { Offer } from '../offers/entities/offer.entity.js';
import { ProductSku } from '../products/entities/product-sku.entity.js';
import { ParcelService } from '../shipping/parcel.service.js';
import { ShippingQuotesService, type PricedShipping } from '../shipping/shipping-quotes.service.js';
import { ConversionsService } from '../tracking/conversions.service.js';
import { OrderDto } from './dto/order.dto.js';
import { OrderItem } from './entities/order-item.entity.js';
import { Order } from './entities/order.entity.js';
import { OrderEventsService } from './order-events.service.js';
import { SYSTEM_ACTOR, toPublicOrder, type OrderActor } from './order-mapper.js';
import { OrderStockService, type StockTouch } from './order-stock.service.js';

export type PublicOrderWithDates = PublicOrder<Date>;

const roundMoney = (value: number): number =>
    Math.round((value + Number.EPSILON) * 100) / 100;

interface LineDraft {
    skuId: string;
    productId: string;
    sku: string;
    productName: string;
    quantity: number;
    unitPrice: number;
    kind: 'REGULAR' | 'SINGLE_FREE' | 'PACK';
    offerId: string | null;
    offerName: string | null;
}

interface CheckoutPlan {
    lines: LineDraft[];
    required: Map<string, number>;
    productIds: string[];
    discount: number;
    freeShipping: boolean;
}

interface OfferChoice {
    productId: string;
    skuId: string;
    /** Already multiplied by the offer's `times`. */
    quantity: number;
}

type OfferChoices = Map<string, OfferChoice[]>;

/** Consumes `quantity` units from the ordered choices (paid units first). */
function takeUnits(choices: OfferChoice[], quantity: number): OfferChoice[] {
    const taken: OfferChoice[] = [];
    let remaining = quantity;
    while (remaining > 0 && choices.length > 0) {
        const choice = choices[0];
        const units = Math.min(choice.quantity, remaining);
        taken.push({ ...choice, quantity: units });
        remaining -= units;
        choice.quantity -= units;
        if (choice.quantity === 0) choices.shift();
    }
    if (remaining > 0) {
        throw new BadRequestException('The offer selection does not cover every unit.');
    }
    return taken;
}

/** Web orders need first and last name separately (carriers ask for both). */
function customerNames(dto: OrderDto): {
    firstName: string | null;
    lastName: string | null;
    fullName: string | null;
} {
    const firstName = dto.customerFirstName?.trim() || null;
    const lastName = dto.customerLastName?.trim() || null;
    if (dto.source === 'WEB' && (!firstName || !lastName)) {
        throw new BadRequestException('First name and last name are required.');
    }
    const joined = [firstName, lastName].filter(Boolean).join(' ');
    return { firstName, lastName, fullName: joined || dto.customerName?.trim() || null };
}

@Injectable()
export class OrdersService {
    constructor(
        @InjectRepository(Order) private readonly repo: Repository<Order>,
        @InjectRepository(Offer) private readonly offers: Repository<Offer>,
        @InjectRepository(ProductSku) private readonly skus: Repository<ProductSku>,
        private readonly dataSource: DataSource,
        private readonly stock: OrderStockService,
        private readonly history: OrderEventsService,
        private readonly shippingQuotes: ShippingQuotesService,
        private readonly parcels: ParcelService,
        private readonly conversions: ConversionsService,
    ) { }

    toPublic(order: Order): PublicOrderWithDates {
        return toPublicOrder(order);
    }

    /** Point-of-sale history (web orders live in the orders screen). */
    async findAll(): Promise<PublicOrderWithDates[]> {
        const orders = await this.repo.find({
            where: { source: 'POS' },
            relations: { items: true },
            order: { createdAt: 'DESC' },
        });
        return orders.map((order) => this.toPublic(order));
    }

    async findOne(id: string): Promise<PublicOrderWithDates> {
        const order = await this.repo.findOne({ where: { id }, relations: { items: true } });
        if (!order) throw new NotFoundException('Order not found');
        return this.toPublic(order);
    }

    /**
     * Customer access: an order placed from an account is visible only to that
     * account; a guest order only by its (unguessable) id, e.g. right after checkout.
     */
    async findForCustomer(id: string, userId: string | null): Promise<PublicOrderWithDates> {
        const order = await this.repo.findOne({ where: { id }, relations: { items: true } });
        if (!order || order.source !== 'WEB' || (order.userId && order.userId !== userId)) {
            throw new NotFoundException('Order not found');
        }
        return this.toPublic(order);
    }

    async listForUser(userId: string): Promise<PublicOrderWithDates[]> {
        const orders = await this.repo.find({
            where: { userId, source: 'WEB' },
            relations: { items: true },
            order: { createdAt: 'DESC' },
        });
        return orders.map((order) => this.toPublic(order));
    }

    /** A customer may cancel their own order until it is confirmed. */
    async cancelByCustomer(id: string, actor: OrderActor & { id: string }): Promise<PublicOrderWithDates> {
        await this.dataSource.transaction(async (manager) => {
            const order = await manager.findOne(Order, { where: { id }, lock: { mode: 'pessimistic_write' } });
            if (!order || order.userId !== actor.id) throw new NotFoundException('Order not found');
            if (!ORDER_PENDING_STATUSES.includes(order.status)) {
                throw new BadRequestException('This order is already confirmed; contact the store to cancel it.');
            }
            const from = order.status;
            await manager.update(Order, id, {
                status: 'CANCELLED',
                cancelledAt: new Date(),
                cancelReason: 'Cancelled by the customer',
            });
            await this.history.record(
                id,
                { type: 'STATUS', actor, fromStatus: from, toStatus: 'CANCELLED', message: 'Cancelled by the customer' },
                manager,
            );
        });
        return this.findOne(id);
    }

    /**
     * Web orders must choose a carrier among the checkout quotes, for their
     * commune; the price comes from the carrier, never from the client.
     */
    private async priceShipping(
        dto: OrderDto,
        plan: CheckoutPlan,
    ): Promise<(PricedShipping & { wilayaName: string; communeName: string }) | null> {
        if (!dto.shipping) {
            if (dto.source === 'WEB') throw new BadRequestException('Choose a delivery option.');
            return null;
        }
        if (!dto.wilayaCode || !dto.communeCode) {
            throw new BadRequestException('A wilaya and a commune are required for delivery.');
        }
        // Every shipped unit counts, free and pack units included.
        const parcel = await this.parcels.forProducts(plan.lines);
        const [names, priced] = await Promise.all([
            this.shippingQuotes.placeNames(dto.wilayaCode, dto.communeCode),
            this.shippingQuotes.price(
                { wilayaCode: dto.wilayaCode, communeCode: dto.communeCode },
                dto.shipping,
                parcel,
            ),
        ]);
        return { ...priced, ...names };
    }

    /**
     * - WEB: saved as NEW for the confirmation call. Stock is only checked;
     *   it leaves when an agent confirms the order.
     * - POS: a completed, paid sale; stock leaves immediately.
     */
    async create(dto: OrderDto, actor: OrderActor = SYSTEM_ACTOR, userId: string | null = null): Promise<PublicOrderWithDates> {
        const isPos = dto.source === 'POS';
        // The carrier needs a number to call; COD orders are confirmed by phone.
        if (!isPos && !dto.customerPhone) throw new BadRequestException('A phone number is required.');
        const plan = await this.buildPlan(dto);
        const orderNumber = `ORD-${Date.now().toString(36).toUpperCase()}-${randomUUID().slice(0, 6).toUpperCase()}`;

        const shipping = await this.priceShipping(dto, plan);
        const names = customerNames(dto);
        // Web orders pay the carrier's price; only the POS may type an amount.
        const baseShippingCost = shipping
            ? roundMoney(shipping.price)
            : isPos
              ? roundMoney(dto.baseShippingCost ?? 0)
              : 0;
        const shippingCost = plan.freeShipping ? 0 : baseShippingCost;
        // Only the point of sale may add tax; the storefront never sends one.
        const taxAmount = isPos ? roundMoney(dto.taxAmount ?? 0) : 0;
        const baseGoods = roundMoney(
            plan.lines.reduce((sum, line) => sum + line.quantity * line.unitPrice, 0),
        );
        const discount = roundMoney(Math.min(plan.discount, baseGoods));
        const total = roundMoney(baseGoods - discount + shippingCost + taxAmount);

        if (!isPos) await this.stock.assertAvailable(plan.required);

        const run = async () => {
            let touch: StockTouch = { skuIds: [], productIds: [] };
            const id = await this.dataSource.transaction(async (manager) => {
                const now = new Date();
                const order = await manager.save(
                    Order,
                    manager.create(Order, {
                        orderNumber,
                        source: dto.source,
                        status: isPos ? 'COMPLETED' : 'NEW',
                        userId: isPos ? null : userId,
                        paymentStatus: isPos ? 'PAID' : 'UNPAID',
                        stockState: 'NONE',
                        customerName: names.fullName,
                        customerFirstName: names.firstName,
                        customerLastName: names.lastName,
                        customerEmail: dto.customerEmail ?? null,
                        customerPhone: dto.customerPhone ?? null,
                        wilayaCode: dto.wilayaCode ?? null,
                        wilayaName: shipping?.wilayaName ?? dto.wilayaName ?? null,
                        communeCode: dto.communeCode ?? null,
                        communeName: shipping?.communeName ?? dto.communeName ?? null,
                        notes: dto.notes ?? null,
                        subtotal: baseGoods,
                        discount,
                        shippingCost,
                        taxAmount,
                        total,
                        freeShipping: plan.freeShipping,
                        shippingCarrierCode: shipping?.carrierCode ?? null,
                        shippingCarrierName: shipping?.carrierName ?? null,
                        deliveryType: shipping?.deliveryType ?? null,
                        stopDeskId: shipping?.stopDeskId ?? null,
                        stopDeskName: shipping?.stopDeskName ?? null,
                        confirmedAt: isPos ? now : null,
                        confirmedById: isPos && actor.type === 'ADMIN' ? actor.id : null,
                        attribution: isPos ? null : (dto.attribution ?? null),
                    }),
                );

                const items = await manager.save(
                    OrderItem,
                    plan.lines.map((line) =>
                        manager.create(OrderItem, {
                            orderId: order.id,
                            skuId: line.skuId,
                            productId: line.productId,
                            sku: line.sku,
                            productName: line.productName,
                            quantity: line.quantity,
                            unitPrice: line.unitPrice,
                            lineTotal: roundMoney(line.quantity * line.unitPrice),
                            kind: line.kind,
                            offerId: line.offerId,
                            offerName: line.offerName,
                        }),
                    ),
                );

                await this.history.record(
                    order.id,
                    {
                        type: 'CREATED',
                        actor,
                        toStatus: order.status,
                        message: isPos ? 'Point-of-sale sale' : 'Placed from the online store',
                    },
                    manager,
                );

                // Same transaction: the ad event exists exactly when the order does.
                if (!isPos) await this.conversions.onOrderPlaced(manager, order, items);

                if (isPos) {
                    touch = await this.stock.deduct(manager, order.id, plan.required);
                    await manager.update(Order, order.id, { stockState: 'DEDUCTED' });
                }
                return order.id;
            });
            if (touch.skuIds.length > 0) await this.stock.invalidate(touch);
            return this.findOne(id);
        };

        return isPos ? this.stock.withSkuLocks([...plan.required.keys()], run) : run();
    }

    /**
     * Normalizes client selections into one entry per SKU with the number of
     * units it covers. Several entries for the same product are allowed so a
     * buy-X / pack with repeated products can use a different variant per unit.
     */
    private normalizeSelections(offer: Offer, applied: AppliedOfferPayload): OfferChoices {
        const unitsPerProduct = new Map<string, number>();
        if (offer.type === 'SINGLE_PRODUCT') {
            const rule = offer.singleRule;
            if (!rule) throw new BadRequestException(`${offer.name} is missing its rule.`);
            const freeQuantity = rule.mode === 'BUY_X_GET_Y_FREE' ? rule.freeQuantity ?? 0 : 0;
            unitsPerProduct.set(rule.productId, rule.buyQuantity + freeQuantity);
        } else {
            for (const item of offer.packItems ?? []) {
                unitsPerProduct.set(item.productId, item.quantity);
            }
        }

        const grouped = new Map<string, AppliedOfferSelectionPayload[]>();
        for (const selection of applied.selections) {
            const group = grouped.get(selection.productId) ?? [];
            group.push(selection);
            grouped.set(selection.productId, group);
        }
        if (
            grouped.size !== unitsPerProduct.size ||
            [...unitsPerProduct.keys()].some((productId) => !grouped.has(productId))
        ) {
            throw new BadRequestException(
                `${offer.name} requires a variant choice for every product in the offer.`,
            );
        }

        const normalized: OfferChoices = new Map();
        for (const [productId, unitsPerInstance] of unitsPerProduct) {
            const group = grouped.get(productId)!;
            const expected = unitsPerInstance * applied.times;
            // A lone selection without a quantity is the legacy shape used by
            // the dashboard POS: that SKU covers all units of the product.
            const legacy = group.length === 1 && group[0].quantity === undefined;
            const choices = group.map((selection) => ({
                productId,
                skuId: selection.skuId,
                quantity: legacy ? expected : (selection.quantity ?? 1) * applied.times,
            }));
            const total = choices.reduce((sum, choice) => sum + choice.quantity, 0);
            if (total !== expected) {
                throw new BadRequestException(
                    `${offer.name} requires one variant choice for each unit of every product.`,
                );
            }
            normalized.set(productId, choices);
        }
        return normalized;
    }

    /**
     * Storefront offers are ordered on their own: one offer, and no product
     * besides the paid units that offer requires. Its free shipping, free
     * units or pack price must never apply to other bag items.
     */
    private assertStandaloneOffer(dto: OrderDto, offerPaidUnits: Map<string, number>): void {
        if ((dto.offers?.length ?? 0) > 1) {
            throw new BadRequestException('Limited offers are ordered one at a time.');
        }
        const sent = new Map<string, number>();
        for (const item of dto.items) {
            sent.set(item.skuId, (sent.get(item.skuId) ?? 0) + item.quantity);
        }
        const matches =
            sent.size === offerPaidUnits.size &&
            [...sent].every(([skuId, quantity]) => offerPaidUnits.get(skuId) === quantity);
        if (!matches) {
            throw new BadRequestException('A limited offer is ordered on its own, without other products.');
        }
    }

    private async buildPlan(dto: OrderDto): Promise<CheckoutPlan> {
        const appliedOffers = dto.offers ?? [];
        // Normalized choices per offer and product; each choice already carries
        // the number of units it covers (multiplied by the offer's `times`).
        const choicesByOffer = new Map<string, OfferChoices>();
        const freeChoicesByOffer = new Map<string, OfferChoice[]>();
        const offerIds = appliedOffers.map((offer) => offer.offerId);
        const offers = offerIds.length > 0
            ? await this.offers.find({
                  where: { id: In(offerIds), isActive: true },
                  relations: { singleRule: true, packItems: true },
              })
            : [];
        if (offers.length !== offerIds.length) {
            throw new NotFoundException('One or more offers were not found or are inactive.');
        }
        const now = new Date();
        const offerById = new Map(offers.map((offer) => [offer.id, offer]));
        const required = new Map<string, number>();
        const addRequired = (skuId: string, quantity: number): void => {
            required.set(skuId, (required.get(skuId) ?? 0) + quantity);
        };
        const lines: LineDraft[] = [];
        const productIds = new Set<string>();
        let discount = 0;
        let freeShipping = false;
        // Paid units each SINGLE_PRODUCT offer needs from `items`.
        const offerPaidUnits = new Map<string, number>();

        for (const item of dto.items) {
            addRequired(item.skuId, item.quantity);
        }

        for (const applied of appliedOffers) {
            const offer = offerById.get(applied.offerId);
            if (!offer) throw new NotFoundException('Offer not found');
            if (offer.startsAt && offer.startsAt > now) {
                throw new BadRequestException(`${offer.name} is not active yet.`);
            }
            if (offer.endsAt && offer.endsAt < now) {
                throw new BadRequestException(`${offer.name} has expired.`);
            }
            const times = applied.times;
            const choices = this.normalizeSelections(offer, applied);
            choicesByOffer.set(offer.id, choices);

            if (offer.type === 'SINGLE_PRODUCT') {
                const rule = offer.singleRule;
                if (!rule) throw new BadRequestException(`${offer.name} is missing its rule.`);
                const remainingChoices = (choices.get(rule.productId) ?? []).map((choice) => ({
                    ...choice,
                }));
                const paidChoices = takeUnits(remainingChoices, rule.buyQuantity * times);
                for (const choice of paidChoices) {
                    offerPaidUnits.set(choice.skuId, (offerPaidUnits.get(choice.skuId) ?? 0) + choice.quantity);
                }
                const freeChoices = takeUnits(remainingChoices, (rule.freeQuantity ?? 0) * times);

                // The qualifying paid units must already be in the cart for the
                // variants chosen by the client; the offer never adds paid units.
                for (const choice of paidChoices) {
                    const paidInCart = dto.items
                        .filter((item) => item.skuId === choice.skuId)
                        .reduce((sum, item) => sum + item.quantity, 0);
                    if (paidInCart < choice.quantity) {
                        throw new BadRequestException(
                            `${offer.name} requires ${choice.quantity} units of the selected variant in the cart.`,
                        );
                    }
                }

                if (rule.mode === 'BUY_X_GET_Y_FREE') {
                    freeChoicesByOffer.set(offer.id, freeChoices);
                    for (const choice of freeChoices) {
                        addRequired(choice.skuId, choice.quantity);
                    }
                } else if (rule.mode === 'BUY_X_GET_FREE_SHIPPING') {
                    freeShipping = true;
                }
                continue;
            }

            for (const productChoices of choices.values()) {
                for (const choice of productChoices) {
                    addRequired(choice.skuId, choice.quantity);
                }
            }
        }

        if (dto.source === 'WEB' && appliedOffers.length > 0) {
            this.assertStandaloneOffer(dto, offerPaidUnits);
        }

        const skuIds = [...required.keys()];
        const skuRows = skuIds.length > 0
            ? await this.skus.find({ where: { id: In(skuIds) }, relations: { product: true } })
            : [];
        if (skuRows.length !== skuIds.length) {
            throw new NotFoundException('One or more SKUs were not found.');
        }
        const skuById = new Map(skuRows.map((sku) => [sku.id, sku]));

        // Selections for free-shipping offers may not appear in `required`, so
        // load any remaining selected SKUs to validate the client's choices.
        const selectionPairs = appliedOffers.flatMap((applied) =>
            [...(choicesByOffer.get(applied.offerId) ?? new Map()).values()]
                .flatMap((productChoices) => productChoices)
                .map((choice) => ({ productId: choice.productId, skuId: choice.skuId })),
        );
        const missingSelectionIds = [...new Set(selectionPairs.map((pair) => pair.skuId))]
            .filter((skuId) => !skuById.has(skuId));
        if (missingSelectionIds.length > 0) {
            const extraSkus = await this.skus.find({
                where: { id: In(missingSelectionIds) },
                relations: { product: true },
            });
            if (extraSkus.length !== missingSelectionIds.length) {
                throw new NotFoundException('One or more selected SKUs were not found.');
            }
            for (const sku of extraSkus) skuById.set(sku.id, sku);
        }
        for (const { productId, skuId } of selectionPairs) {
            const sku = skuById.get(skuId);
            if (!sku) throw new NotFoundException('Selected SKU not found');
            if (sku.productId !== productId) {
                throw new BadRequestException('The selected variant does not belong to its offered product.');
            }
            if (!sku.isActive || sku.stockQuantity <= 0) {
                throw new BadRequestException(`${sku.label} is no longer available.`);
            }
        }

        const skuInfo = (skuId: string) => {
            const sku = skuById.get(skuId);
            if (!sku?.product) throw new NotFoundException('SKU product not found');
            if (!sku.isActive) throw new BadRequestException(`${sku.label} is no longer available.`);
            productIds.add(sku.productId);
            return {
                productId: sku.productId,
                sku: sku.sku,
                productName: sku.product.name,
                price: sku.product.price,
            };
        };

        for (const item of dto.items) {
            const info = skuInfo(item.skuId);
            lines.push({
                ...info,
                skuId: item.skuId,
                quantity: item.quantity,
                unitPrice: info.price,
                kind: 'REGULAR',
                offerId: null,
                offerName: null,
            });
        }

        for (const applied of appliedOffers) {
            const offer = offerById.get(applied.offerId);
            if (!offer) continue;
            const times = applied.times;
            if (offer.type === 'SINGLE_PRODUCT') {
                if (offer.singleRule?.mode !== 'BUY_X_GET_Y_FREE') continue;
                for (const choice of freeChoicesByOffer.get(offer.id) ?? []) {
                    const info = skuInfo(choice.skuId);
                    lines.push({
                        ...info,
                        skuId: choice.skuId,
                        quantity: choice.quantity,
                        unitPrice: 0,
                        kind: 'SINGLE_FREE',
                        offerId: offer.id,
                        offerName: offer.name,
                    });
                    discount = roundMoney(discount + choice.quantity * info.price);
                }
                continue;
            }

            let packBase = 0;
            for (const productChoices of choicesByOffer.get(offer.id)?.values() ?? []) {
                for (const choice of productChoices) {
                    const info = skuInfo(choice.skuId);
                    packBase = roundMoney(packBase + choice.quantity * info.price);
                    lines.push({
                        ...info,
                        skuId: choice.skuId,
                        quantity: choice.quantity,
                        unitPrice: info.price,
                        kind: 'PACK',
                        offerId: offer.id,
                        offerName: offer.name,
                    });
                }
            }
            const packPrice = roundMoney((offer.packPrice ?? 0) * times);
            if (packPrice > packBase) {
                throw new BadRequestException(
                    `${offer.name} fixed price exceeds the current product base prices.`,
                );
            }
            discount = roundMoney(discount + (packBase - packPrice));
        }

        return {
            lines,
            required,
            productIds: [...productIds],
            discount,
            freeShipping,
        };
    }
}
