import { Transform, Type } from 'class-transformer';
import {
    ArrayMaxSize,
    IsArray,
    IsBoolean,
    IsIn,
    IsInt,
    IsNotEmpty,
    IsNumber,
    IsObject,
    IsOptional,
    IsString,
    IsUUID,
    Matches,
    Max,
    MaxLength,
    Min,
    ValidateNested,
} from 'class-validator';
import {
    BROWSER_RELAY_EVENTS,
    PURCHASE_TRIGGERS,
    TRACKING_EVENT_STATUSES,
    TRACKING_EVENTS,
    TRACKING_PLATFORMS,
    type AdminTrackingEventQuery,
    type BrowserRelayEventName,
    type GoogleConversionLabels,
    type PurchaseTrigger,
    type TrackingAttribution,
    type TrackingBrowserEventPayload,
    type TrackingContent,
    type TrackingEventName,
    type TrackingEventStatus,
    type TrackingPixelPayload,
    type TrackingPixelSettings,
    type TrackingPlatform,
} from '@repo/types';

const trim = ({ value }: { value: unknown }): unknown => (typeof value === 'string' ? value.trim() : value);

export class TrackingPixelSettingsDto implements TrackingPixelSettings {
    @IsOptional()
    @IsObject()
    conversionLabels?: GoogleConversionLabels;

    @IsOptional()
    @Transform(trim)
    @IsString()
    @MaxLength(30)
    measurementId?: string;

    @IsOptional()
    @IsBoolean()
    enhancedConversions?: boolean;
}

export class TrackingPixelDto implements TrackingPixelPayload {
    @IsIn(TRACKING_PLATFORMS)
    platform: TrackingPlatform;

    @Transform(trim)
    @IsString()
    @IsNotEmpty()
    @MaxLength(100)
    name: string;

    @Transform(trim)
    @IsString()
    @IsNotEmpty()
    @MaxLength(100)
    pixelId: string;

    @IsOptional()
    @IsBoolean()
    enabled?: boolean;

    @IsOptional()
    @IsBoolean()
    browserEnabled?: boolean;

    @IsOptional()
    @IsBoolean()
    serverEnabled?: boolean;

    @IsOptional()
    @Transform(trim)
    @IsString()
    @MaxLength(1000)
    accessToken?: string;

    @IsOptional()
    @Transform(trim)
    @IsString()
    @MaxLength(100)
    testEventCode?: string | null;

    @IsOptional()
    @IsArray()
    @IsIn(TRACKING_EVENTS, { each: true })
    events?: TrackingEventName[];

    @IsOptional()
    @IsIn(PURCHASE_TRIGGERS)
    purchaseTrigger?: PurchaseTrigger;

    @IsOptional()
    @ValidateNested()
    @Type(() => TrackingPixelSettingsDto)
    settings?: TrackingPixelSettingsDto;
}

export class TrackingTestDto {
    @IsOptional()
    @IsIn(TRACKING_EVENTS)
    eventName?: TrackingEventName;
}

export class TrackingEventQueryDto implements AdminTrackingEventQuery {
    @IsOptional()
    @IsUUID('4')
    pixelId?: string;

    @IsOptional()
    @IsIn(TRACKING_EVENT_STATUSES)
    status?: TrackingEventStatus;

    @IsOptional()
    @IsIn(TRACKING_EVENTS)
    eventName?: TrackingEventName;

    @IsOptional()
    @Type(() => Number)
    @IsInt()
    @Min(1)
    page?: number;

    @IsOptional()
    @Type(() => Number)
    @IsInt()
    @Min(1)
    @Max(100)
    limit?: number;
}

export class TrackingContentDto implements TrackingContent {
    @IsString()
    @MaxLength(100)
    id: string;

    @IsOptional()
    @IsString()
    @MaxLength(200)
    name?: string;

    @Type(() => Number)
    @IsInt()
    @Min(1)
    @Max(10_000)
    quantity: number;

    @IsOptional()
    @Type(() => Number)
    @IsNumber()
    @Min(0)
    price?: number;
}

/** Cookies and click ids are opaque strings; only their size is bounded. */
export class TrackingAttributionDto implements TrackingAttribution {
    @IsOptional() @IsString() @MaxLength(200) fbp?: string;
    @IsOptional() @IsString() @MaxLength(500) fbc?: string;
    @IsOptional() @IsString() @MaxLength(200) ttp?: string;
    @IsOptional() @IsString() @MaxLength(500) ttclid?: string;
    @IsOptional() @IsString() @MaxLength(500) gclid?: string;
    @IsOptional() @IsString() @MaxLength(100) gaClientId?: string;
    @IsOptional() @IsString() @MaxLength(1000) @Matches(/^https?:\/\//) sourceUrl?: string;
    @IsOptional() @IsString() @MaxLength(1000) referrer?: string;
}

export class TrackingBrowserEventDto implements TrackingBrowserEventPayload {
    @IsIn(BROWSER_RELAY_EVENTS)
    name: BrowserRelayEventName;

    @IsString()
    @Matches(/^[A-Za-z0-9_.:-]{8,100}$/)
    eventId: string;

    @IsOptional()
    @Type(() => Number)
    @IsNumber()
    @Min(0)
    value?: number;

    @IsOptional()
    @IsArray()
    @ArrayMaxSize(50)
    @ValidateNested({ each: true })
    @Type(() => TrackingContentDto)
    contents?: TrackingContentDto[];

    @IsOptional()
    @IsString()
    @MaxLength(200)
    searchString?: string;

    @IsOptional()
    @ValidateNested()
    @Type(() => TrackingAttributionDto)
    attribution?: TrackingAttributionDto;
}
