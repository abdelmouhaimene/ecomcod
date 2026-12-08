import { Transform } from 'class-transformer';
import {
    ArrayMaxSize,
    ArrayMinSize,
    IsArray,
    IsBoolean,
    IsIn,
    IsOptional,
    IsString,
    IsUUID,
    Matches,
    MaxLength,
    MinLength,
} from 'class-validator';
import {
    LANDING_SLUG_MAX_LENGTH,
    LANDING_SLUG_PATTERN,
    LANDING_TARGET_TYPES,
    MAX_LANDING_IMAGES,
    type LandingPagePayload,
    type LandingTargetType,
} from '@repo/types';

const trim = ({ value }: { value: unknown }): unknown =>
    typeof value === 'string' ? value.trim() : value;

/** `/BuyTShirt/` and `buytshirt` both become `buytshirt`. */
const normalizeSlug = ({ value }: { value: unknown }): unknown =>
    typeof value === 'string' ? value.trim().replace(/^\/+|\/+$/g, '').toLowerCase() : value;

const trimImages = ({ value }: { value: unknown }): unknown =>
    Array.isArray(value) ? value.map((item) => (typeof item === 'string' ? item.trim() : item)) : value;

export class LandingPageDto implements LandingPagePayload {
    @Transform(normalizeSlug)
    @IsString()
    @MaxLength(LANDING_SLUG_MAX_LENGTH)
    @Matches(LANDING_SLUG_PATTERN, {
        message: 'slug may only contain lowercase letters, digits and hyphens',
    })
    slug: string;

    @Transform(trim)
    @IsString()
    @MinLength(1)
    @MaxLength(150)
    title: string;

    @IsIn(LANDING_TARGET_TYPES)
    targetType: LandingTargetType;

    @IsOptional()
    @IsUUID()
    productId?: string | null;

    @IsOptional()
    @IsUUID()
    offerId?: string | null;

    @Transform(trimImages)
    @IsArray()
    @ArrayMinSize(1)
    @ArrayMaxSize(MAX_LANDING_IMAGES)
    @IsString({ each: true })
    @MinLength(1, { each: true })
    @MaxLength(500, { each: true })
    images: string[];

    @IsBoolean()
    isActive: boolean;
}
