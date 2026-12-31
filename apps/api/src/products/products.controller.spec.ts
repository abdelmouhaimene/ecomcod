import { Test, TestingModule } from '@nestjs/testing';
import { AdminRole, STOCK_ROLES } from '@repo/types';
import { ADMIN_ROLES_KEY } from '../admins/decorators/roles.decorator.js';
import { AdminGuard } from '../admins/guards/admin.guard.js';
import { FindProductsDto } from './dto/find-products.dto.js';
import { PublicProductsController } from './public-products.controller.js';
import { ProductsController } from './products.controller.js';
import { ProductsService } from './products.service.js';

describe('ProductsController', () => {
  let controller: ProductsController;
  const product = { id: 'product-1', ref: 'sku-1' };
  const service = {
    findAll: vi.fn(async () => [product]),
    findOne: vi.fn(async () => product),
    create: vi.fn(async () => product),
    update: vi.fn(async () => product),
    remove: vi.fn(async () => undefined),
  };

  beforeEach(async () => {
    vi.clearAllMocks();
    const module: TestingModule = await Test.createTestingModule({
      controllers: [ProductsController],
      providers: [{ provide: ProductsService, useValue: service }],
    })
      .overrideGuard(AdminGuard)
      .useValue({ canActivate: () => true })
      .compile();

    controller = module.get<ProductsController>(ProductsController);
  });

  it('delegates every route to the service', async () => {
    await expect(controller.findAll()).resolves.toEqual([product]);
    await expect(controller.findOne(product.id)).resolves.toEqual(product);
    await expect(controller.create({} as never)).resolves.toEqual(product);
    await expect(controller.update(product.id, {} as never)).resolves.toEqual(product);
    await controller.remove(product.id);

    expect(service.create).toHaveBeenCalledTimes(1);
    expect(service.update).toHaveBeenCalledWith(product.id, {});
    expect(service.remove).toHaveBeenCalledWith(product.id);
  });

  it('limits reads and writes to the stock management roles', () => {
    const writers = [controller.create, controller.update, controller.remove];
    for (const handler of writers) {
      expect(Reflect.getMetadata(ADMIN_ROLES_KEY, handler)).toEqual(STOCK_ROLES);
    }
    expect(Reflect.getMetadata(ADMIN_ROLES_KEY, ProductsController)).toEqual(STOCK_ROLES);
    expect(STOCK_ROLES).toContain(AdminRole.STOCK);
    expect(STOCK_ROLES).not.toContain(AdminRole.AGENT);
  });
});

describe('PublicProductsController', () => {
  let controller: PublicProductsController;
  const envelope = { items: [], total: 0, page: 1, limit: 9, totalPages: 0 };
  const service = {
    findPaginated: vi.fn(async () => envelope),
    findOne: vi.fn(async () => ({ id: 'product-1', PMP: 10 })),
    findOnePublic: vi.fn(async () => ({ id: 'product-1' })),
  };

  beforeEach(async () => {
    vi.clearAllMocks();
    const module: TestingModule = await Test.createTestingModule({
      controllers: [PublicProductsController],
      providers: [{ provide: ProductsService, useValue: service }],
    }).compile();
    controller = module.get<PublicProductsController>(PublicProductsController);
  });

  it('forwards query parameters to the paginated catalog service', async () => {
    const query = { page: 2, limit: 9, q: 'audio' } as FindProductsDto;
    await expect(controller.findAll(query)).resolves.toBe(envelope);
    expect(service.findPaginated).toHaveBeenCalledWith(query);
  });

  it('never serves the admin product, which carries purchase costs', async () => {
    await expect(controller.findOne('product-1')).resolves.toEqual({ id: 'product-1' });
    expect(service.findOnePublic).toHaveBeenCalledWith('product-1');
    expect(service.findOne).not.toHaveBeenCalled();
  });

  it('keeps both public routes free of admin role requirements', () => {
    expect(Reflect.getMetadata(ADMIN_ROLES_KEY, controller.findAll)).toBeUndefined();
  });
});
