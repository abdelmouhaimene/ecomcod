import {
    BadRequestException,
    ConflictException,
    Injectable,
    NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { isReservedLandingSlug, type PublicLandingLink, type PublicLandingPage } from '@repo/types';
import { IsNull, Not, Repository } from 'typeorm';
import { Offer } from '../offers/entities/offer.entity.js';
import { Product } from '../products/entities/product.entity.js';
import { LandingPageDto } from './dto/landing-page.dto.js';
import { LandingPage } from './entities/landing-page.entity.js';

export type PublicLandingPageWithDates = PublicLandingPage<Date>;

function isUniqueViolation(error: unknown): boolean {
    return (error as { code?: string } | null)?.code === '23505';
}

@Injectable()
export class LandingPagesService {
    constructor(
        @InjectRepository(LandingPage) private readonly pages: Repository<LandingPage>,
        @InjectRepository(Product) private readonly products: Repository<Product>,
        @InjectRepository(Offer) private readonly offers: Repository<Offer>,
    ) { }

    toPublic(page: LandingPage): PublicLandingPageWithDates {
        return {
            id: page.id,
            slug: page.slug,
            title: page.title,
            targetType: page.targetType,
            productId: page.productId,
            offerId: page.offerId,
            images: Array.isArray(page.images) ? page.images : [],
            isActive: page.isActive,
            createdAt: page.createdAt,
            updatedAt: page.updatedAt,
        };
    }

    async findAll(): Promise<PublicLandingPageWithDates[]> {
        const pages = await this.pages.find({ order: { createdAt: 'DESC' } });
        return pages.map((page) => this.toPublic(page));
    }

    async findOne(id: string): Promise<PublicLandingPageWithDates> {
        const page = await this.pages.findOneBy({ id });
        if (!page) throw new NotFoundException('Landing page not found');
        return this.toPublic(page);
    }

    /**
     * Storefront lookup: only active pages whose product or offer still
     * exists. Anything else is a plain 404, like an unknown address.
     */
    async findPublished(slug: string): Promise<PublicLandingPageWithDates> {
        const page = await this.pages.findOneBy({ slug: slug.toLowerCase(), isActive: true });
        const targetId = page?.targetType === 'PRODUCT' ? page.productId : page?.offerId;
        if (!page || !targetId) throw new NotFoundException('Landing page not found');
        return this.toPublic(page);
    }

    /** Addresses of every page `findPublished` would serve, for the sitemap. */
    async listPublished(): Promise<PublicLandingLink<Date>[]> {
        const pages = await this.pages.find({
            where: [
                { isActive: true, targetType: 'PRODUCT', productId: Not(IsNull()) },
                { isActive: true, targetType: 'OFFER', offerId: Not(IsNull()) },
            ],
            order: { createdAt: 'DESC' },
        });
        return pages.map(({ slug, updatedAt }) => ({ slug, updatedAt }));
    }

    async create(dto: LandingPageDto): Promise<PublicLandingPageWithDates> {
        const values = await this.validated(dto);
        try {
            const saved = await this.pages.save(this.pages.create(values));
            return this.toPublic(saved);
        } catch (error) {
            if (isUniqueViolation(error)) throw this.slugTaken();
            throw error;
        }
    }

    async update(id: string, dto: LandingPageDto): Promise<PublicLandingPageWithDates> {
        const page = await this.pages.findOneBy({ id });
        if (!page) throw new NotFoundException('Landing page not found');

        Object.assign(page, await this.validated(dto));
        try {
            return this.toPublic(await this.pages.save(page));
        } catch (error) {
            if (isUniqueViolation(error)) throw this.slugTaken();
            throw error;
        }
    }

    async remove(id: string): Promise<void> {
        const result = await this.pages.delete({ id });
        if (!result.affected) throw new NotFoundException('Landing page not found');
    }

    private slugTaken(): ConflictException {
        return new ConflictException('Another landing page already uses this link.');
    }

    /** Checks the slug and target, and keeps only the id that matches the type. */
    private async validated(
        dto: LandingPageDto,
    ): Promise<Pick<LandingPage, 'slug' | 'title' | 'targetType' | 'productId' | 'offerId' | 'images' | 'isActive'>> {
        if (isReservedLandingSlug(dto.slug)) {
            throw new BadRequestException('This link is already used by the store. Choose another one.');
        }

        let productId: string | null = null;
        let offerId: string | null = null;
        if (dto.targetType === 'PRODUCT') {
            if (!dto.productId) throw new BadRequestException('Choose the product this page leads to.');
            if (!(await this.products.existsBy({ id: dto.productId }))) {
                throw new BadRequestException('The selected product does not exist.');
            }
            productId = dto.productId;
        } else {
            if (!dto.offerId) throw new BadRequestException('Choose the offer this page leads to.');
            if (!(await this.offers.existsBy({ id: dto.offerId }))) {
                throw new BadRequestException('The selected offer does not exist.');
            }
            offerId = dto.offerId;
        }

        return {
            slug: dto.slug,
            title: dto.title,
            targetType: dto.targetType,
            productId,
            offerId,
            images: dto.images,
            isActive: dto.isActive,
        };
    }
}
