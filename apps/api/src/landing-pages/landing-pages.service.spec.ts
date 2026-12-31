import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Offer } from '../offers/entities/offer.entity.js';
import { Product } from '../products/entities/product.entity.js';
import type { LandingPageDto } from './dto/landing-page.dto.js';
import { LandingPage } from './entities/landing-page.entity.js';
import { LandingPagesService } from './landing-pages.service.js';

const PRODUCT_ID = '11111111-1111-4111-8111-111111111111';
const OFFER_ID = '22222222-2222-4222-8222-222222222222';

const dates = {
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-02T00:00:00.000Z'),
};

function page(overrides: Partial<LandingPage> = {}): LandingPage {
    return {
        id: 'page-1',
        slug: 'buytshirt',
        title: 'Summer t-shirt',
        targetType: 'PRODUCT',
        productId: PRODUCT_ID,
        offerId: null,
        images: ['/uploads/a.jpg', '/uploads/b.jpg'],
        isActive: true,
        ...dates,
        ...overrides,
    } as LandingPage;
}

function dto(overrides: Partial<LandingPageDto> = {}): LandingPageDto {
    return {
        slug: 'buytshirt',
        title: 'Summer t-shirt',
        targetType: 'PRODUCT',
        productId: PRODUCT_ID,
        offerId: OFFER_ID,
        images: ['/uploads/a.jpg'],
        isActive: true,
        ...overrides,
    } as LandingPageDto;
}

describe('LandingPagesService', () => {
    let service: LandingPagesService;
    let pages: Record<string, ReturnType<typeof vi.fn>>;
    let products: Record<string, ReturnType<typeof vi.fn>>;
    let offers: Record<string, ReturnType<typeof vi.fn>>;

    beforeEach(async () => {
        pages = {
            find: vi.fn(async () => [page()]),
            findOneBy: vi.fn(async () => page()),
            create: vi.fn((value: Record<string, unknown>) => ({ ...value })),
            save: vi.fn(async (value: Record<string, unknown>) => ({ id: 'page-1', ...dates, ...value })),
            delete: vi.fn(async () => ({ affected: 1 })),
        };
        products = { existsBy: vi.fn(async () => true) };
        offers = { existsBy: vi.fn(async () => true) };

        const module: TestingModule = await Test.createTestingModule({
            providers: [
                LandingPagesService,
                { provide: getRepositoryToken(LandingPage), useValue: pages },
                { provide: getRepositoryToken(Product), useValue: products },
                { provide: getRepositoryToken(Offer), useValue: offers },
            ],
        }).compile();
        service = module.get(LandingPagesService);
    });

    it('keeps only the target id that matches the type', async () => {
        const created = await service.create(dto());
        expect(created).toMatchObject({ targetType: 'PRODUCT', productId: PRODUCT_ID, offerId: null });
        expect(offers.existsBy).not.toHaveBeenCalled();

        const offerPage = await service.create(dto({ targetType: 'OFFER' }));
        expect(offerPage).toMatchObject({ targetType: 'OFFER', productId: null, offerId: OFFER_ID });
    });

    it('rejects reserved links, missing targets and unknown targets', async () => {
        await expect(service.create(dto({ slug: 'products' }))).rejects.toBeInstanceOf(BadRequestException);
        await expect(service.create(dto({ productId: null }))).rejects.toBeInstanceOf(BadRequestException);

        offers.existsBy.mockResolvedValueOnce(false);
        await expect(service.create(dto({ targetType: 'OFFER' }))).rejects.toBeInstanceOf(BadRequestException);
        expect(pages.save).not.toHaveBeenCalled();
    });

    it('reports a link already used by another page', async () => {
        pages.save.mockRejectedValueOnce(Object.assign(new Error('duplicate'), { code: '23505' }));
        await expect(service.create(dto())).rejects.toBeInstanceOf(ConflictException);
    });

    it('serves only active pages whose target still exists', async () => {
        await expect(service.findPublished('BuyTShirt')).resolves.toMatchObject({ slug: 'buytshirt' });
        expect(pages.findOneBy).toHaveBeenCalledWith({ slug: 'buytshirt', isActive: true });

        pages.findOneBy.mockResolvedValueOnce(page({ productId: null }));
        await expect(service.findPublished('buytshirt')).rejects.toBeInstanceOf(NotFoundException);

        pages.findOneBy.mockResolvedValueOnce(null);
        await expect(service.findPublished('buytshirt')).rejects.toBeInstanceOf(NotFoundException);
    });

    it('lists only the address and date of published pages', async () => {
        await expect(service.listPublished()).resolves.toEqual([
            { slug: 'buytshirt', updatedAt: dates.updatedAt },
        ]);
        const { where } = pages.find.mock.calls[0]![0] as { where: Array<{ isActive: boolean }> };
        expect(where.every((condition) => condition.isActive)).toBe(true);
    });

    it('updates an existing page and reports missing ones', async () => {
        const updated = await service.update('page-1', dto({ title: 'New title', images: ['/uploads/c.jpg'] }));
        expect(updated).toMatchObject({ title: 'New title', images: ['/uploads/c.jpg'] });

        pages.findOneBy.mockResolvedValueOnce(null);
        await expect(service.update('missing', dto())).rejects.toBeInstanceOf(NotFoundException);

        pages.delete.mockResolvedValueOnce({ affected: 0 });
        await expect(service.remove('missing')).rejects.toBeInstanceOf(NotFoundException);
    });
});
