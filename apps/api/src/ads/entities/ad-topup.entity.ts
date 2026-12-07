import { Check, Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { numericTransformer } from '../../common/transformers.js';
import type { AdAccount } from './ad-account.entity.js';

/** Money put on an ad account: what was credited, and what it really cost in DZD. */
@Entity('ad_topups')
@Index('IDX_ad_topups_account', ['accountId'])
@Check('CHK_ad_topups_amounts', '"amount" > 0 AND "amountDzd" > 0')
export class AdTopUp {
    @PrimaryGeneratedColumn('uuid')
    id: string;

    @Column({ type: 'uuid' })
    accountId: string;

    @ManyToOne('AdAccount', { onDelete: 'CASCADE' })
    @JoinColumn({ name: 'accountId', foreignKeyConstraintName: 'FK_ad_topups_account' })
    account: AdAccount;

    /** `YYYY-MM-DD`. */
    @Column({ type: 'date' })
    date: string;

    @Column({ type: 'numeric', precision: 12, scale: 2, transformer: numericTransformer })
    amount: number;

    @Column({ type: 'numeric', precision: 14, scale: 2, transformer: numericTransformer })
    amountDzd: number;

    @Column({ type: 'varchar', length: 200, nullable: true })
    note: string | null;

    @CreateDateColumn({ type: 'timestamptz' })
    createdAt: Date;
}
