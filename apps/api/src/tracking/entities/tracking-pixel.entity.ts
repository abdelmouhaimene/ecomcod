import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import type { PurchaseTrigger, TrackingEventName, TrackingPixelSettings, TrackingPlatform } from '@repo/types';

/** One ad platform pixel/tag connected to the store (several per platform allowed). */
@Entity('tracking_pixels')
@Index('UQ_tracking_pixels_platform_pixel', ['platform', 'pixelId'], { unique: true })
export class TrackingPixel {
    @PrimaryGeneratedColumn('uuid')
    id: string;

    @Column({ type: 'varchar', length: 20 })
    platform: TrackingPlatform;

    @Column({ type: 'varchar', length: 100 })
    name: string;

    /** Meta pixel id, TikTok pixel code, or Google tag id. */
    @Column({ type: 'varchar', length: 100 })
    pixelId: string;

    @Column({ type: 'boolean', default: true })
    enabled: boolean;

    /** Load the pixel script on the storefront. */
    @Column({ type: 'boolean', default: true })
    browserEnabled: boolean;

    /** Send events from the server (CAPI / Events API / Measurement Protocol). */
    @Column({ type: 'boolean', default: false })
    serverEnabled: boolean;

    /** Encrypted with SecretsCipher; never returned by the API. */
    @Column({ type: 'text', nullable: true })
    accessTokenEncrypted: string | null;

    /** Routes server events to the platform's "Test events" screen while set. */
    @Column({ type: 'varchar', length: 100, nullable: true })
    testEventCode: string | null;

    @Column({ type: 'jsonb', default: () => `'[]'` })
    events: TrackingEventName[];

    @Column({ type: 'varchar', length: 20, default: 'PLACED' })
    purchaseTrigger: PurchaseTrigger;

    @Column({ type: 'jsonb', default: () => `'{}'` })
    settings: TrackingPixelSettings;

    @Column({ type: 'timestamptz', nullable: true })
    lastSentAt: Date | null;

    @Column({ type: 'text', nullable: true })
    lastError: string | null;

    @Column({ type: 'timestamptz', nullable: true })
    lastErrorAt: Date | null;

    @CreateDateColumn({ type: 'timestamptz' })
    createdAt: Date;

    @UpdateDateColumn({ type: 'timestamptz' })
    updatedAt: Date;
}
