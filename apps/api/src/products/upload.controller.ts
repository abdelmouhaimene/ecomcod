import {
  BadRequestException,
  CallHandler,
  Controller,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  NestInterceptor,
  Post,
  Query,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { AdminRole, STOCK_ROLES, type UploadImageResponse } from '@repo/types';
import { FileInterceptor } from '@nestjs/platform-express';
import multer from 'multer';
import { catchError, from, switchMap, type Observable } from 'rxjs';
import { CurrentAdmin } from '../admins/decorators/current-admin.decorator.js';
import type { Admin } from '../admins/entities/admin.entity.js';
import { Roles } from '../admins/decorators/roles.decorator.js';
import { AdminGuard } from '../admins/guards/admin.guard.js';
import { IMAGE_EXTENSIONS, MAX_IMAGE_BYTES, UploadService } from './upload.service.js';

/** Normalizes multer's own errors into the API's 400 responses. */
@Injectable()
class ImageUploadInterceptor implements NestInterceptor {
  private readonly fileInterceptor = new (FileInterceptor('file', {
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_IMAGE_BYTES, files: 1 },
    fileFilter: (_request, file, callback) => {
      if (!IMAGE_EXTENSIONS[file.mimetype]) {
        callback(new BadRequestException('Only JPEG, PNG, WebP and GIF images are allowed.'), false);
        return;
      }
      callback(null, true);
    },
  }))();

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    return from(this.fileInterceptor.intercept(context, next)).pipe(
      switchMap((result) => result),
      catchError((error: unknown) => {
        if (error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE') {
          throw new BadRequestException('Image must be 5 MB or smaller.');
        }
        throw error;
      }),
    );
  }
}

const STOCK_UPLOAD_KINDS = new Set(['', 'product', 'category-icon']);

@Controller({ path: 'admin/uploads', version: '1' })
@UseGuards(AdminGuard)
@Roles(...STOCK_ROLES)
export class UploadController {
  constructor(private readonly uploads: UploadService) { }

  @Post()
  @UseInterceptors(ImageUploadInterceptor)
  async upload(
    @UploadedFile() file: Express.Multer.File,
    @Query('kind') kind?: string,
    @CurrentAdmin() admin?: Admin,
  ): Promise<UploadImageResponse> {
    // Stock keepers only upload catalog images (products and category icons).
    if (admin?.role === AdminRole.STOCK && !STOCK_UPLOAD_KINDS.has(kind ?? 'product')) {
      throw new ForbiddenException('Insufficient permissions');
    }
    return this.uploads.save(file, kind);
  }
}
