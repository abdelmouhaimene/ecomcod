import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import type { CarrierAccountSettings, CarrierAccountSummary, CarrierSummary } from '@repo/types';
import { randomBytes } from 'node:crypto';
import { Repository } from 'typeorm';
import { CredentialsCipher } from '../common/crypto/credentials-cipher.service.js';
import { safeEqual } from '../common/crypto/safe-equal.js';
import { ProviderRegistry } from '../providers/provider-registry.service.js';
import { normalizeCredentials } from '../providers/carrier-catalog.js';
import type { CarrierDefinition, ShippingProvider } from '../providers/shipping-provider.js';
import type { UpsertCarrierAccountDto } from './dto/carrier-account.dto.js';
import { CarrierAccount } from './entities/carrier-account.entity.js';

export const DEFAULT_ACCOUNT_SETTINGS: CarrierAccountSettings = {
  originWilayaCode: null,
  homeDeliveryEnabled: true,
  stopDeskEnabled: true,
  baseUrl: null,
};

/** An enabled account with its adapter, ready to call the carrier. */
export interface CarrierConnection {
  account: CarrierAccount;
  definition: CarrierDefinition;
  provider: ShippingProvider;
}

@Injectable()
export class CarriersService {
  private readonly publicBaseUrl: string;

  constructor(
    @InjectRepository(CarrierAccount)
    private readonly accounts: Repository<CarrierAccount>,
    private readonly registry: ProviderRegistry,
    private readonly cipher: CredentialsCipher,
    config: ConfigService,
  ) {
    this.publicBaseUrl = (config.get<string>('PUBLIC_BASE_URL') ?? 'http://localhost:3003').replace(
      /\/+$/,
      '',
    );
  }

  /** Whole catalog with the store's account state for each carrier. */
  async list(): Promise<CarrierSummary<Date>[]> {
    const accounts = await this.accounts.find();
    const byCode = new Map(accounts.map((account) => [account.carrierCode, account]));
    return this.registry.catalog().map((definition) => {
      const account = byCode.get(definition.code);
      return this.toSummary(definition, account ?? null);
    });
  }

  async get(code: string): Promise<CarrierSummary<Date>> {
    const definition = this.registry.definition(code);
    const account = await this.accounts.findOne({ where: { carrierCode: code } });
    return this.toSummary(definition, account);
  }

  async upsert(code: string, dto: UpsertCarrierAccountDto): Promise<CarrierSummary<Date>> {
    const definition = this.registry.definition(code);
    let account = await this.accounts.findOne({ where: { carrierCode: code } });
    if (!account) {
      account = this.accounts.create({
        carrierCode: code,
        enabled: false,
        settings: { ...DEFAULT_ACCOUNT_SETTINGS },
        webhookToken: randomBytes(24).toString('hex'),
      });
    }

    if (dto.credentials) {
      const allowed = new Set(definition.credentialFields.map((field) => field.key));
      const unknown = Object.keys(dto.credentials).filter((key) => !allowed.has(key));
      if (unknown.length > 0) {
        throw new BadRequestException(`Unknown credential fields: ${unknown.join(', ')}`);
      }
      const merged = { ...this.decryptCredentials(account) };
      for (const [key, value] of Object.entries(dto.credentials)) {
        if (typeof value !== 'string') {
          throw new BadRequestException(`Credential "${key}" must be a string`);
        }
        // Empty string clears a value; omitted keys keep the saved one.
        if (value.trim()) merged[key] = value.trim();
        else delete merged[key];
      }
      let cleaned: Record<string, string>;
      try {
        cleaned = normalizeCredentials(definition, merged);
      } catch (error) {
        throw new BadRequestException((error as Error).message);
      }
      account.credentialsEncrypted =
        Object.keys(cleaned).length > 0 ? this.cipher.encrypt(cleaned) : null;
      // New credentials have not been verified yet.
      account.lastVerifiedAt = null;
    }

    // Always store complete settings; DTO instances carry `undefined` for
    // fields the client did not send, which must not erase saved values.
    const changes = Object.fromEntries(
      Object.entries(dto.settings ?? {}).filter(([, value]) => value !== undefined),
    ) as Partial<CarrierAccountSettings>;
    account.settings = { ...DEFAULT_ACCOUNT_SETTINGS, ...account.settings, ...changes };
    if (dto.displayName !== undefined) account.displayName = dto.displayName?.trim() || null;
    if (dto.sortOrder !== undefined) account.sortOrder = dto.sortOrder;
    if (dto.enabled !== undefined) account.enabled = dto.enabled;

    if (account.enabled) this.assertReady(definition, account);

    const saved = await this.accounts.save(account);
    return this.toSummary(definition, saved);
  }

  async remove(code: string): Promise<void> {
    this.registry.definition(code);
    await this.accounts.delete({ carrierCode: code });
  }

  /** Calls the carrier with the saved credentials. */
  async test(code: string): Promise<CarrierSummary<Date>> {
    const { account, definition, provider } = await this.connect(code, { requireEnabled: false });
    await provider.verifyCredentials();
    account.lastVerifiedAt = new Date();
    const saved = await this.accounts.save(account);
    return this.toSummary(definition, saved);
  }

  /** Builds the adapter for one account. */
  async connect(
    code: string,
    { requireEnabled = true }: { requireEnabled?: boolean } = {},
  ): Promise<CarrierConnection> {
    const definition = this.registry.definition(code);
    const account = await this.accounts.findOne({ where: { carrierCode: code } });
    if (!account) throw new NotFoundException(`${definition.name} is not configured`);
    if (requireEnabled && !account.enabled) {
      throw new BadRequestException(`${definition.name} is not enabled`);
    }
    return { account, definition, provider: this.providerFor(account) };
  }

  /** Enabled accounts in display order, optionally restricted to some codes. */
  async connectEnabled(codes?: string[]): Promise<CarrierConnection[]> {
    const accounts = await this.accounts.find({
      where: { enabled: true },
      order: { sortOrder: 'ASC', carrierCode: 'ASC' },
    });
    return accounts
      .filter((account) => !codes || codes.includes(account.carrierCode))
      .map((account) => ({
        account,
        definition: this.registry.definition(account.carrierCode),
        provider: this.providerFor(account),
      }));
  }

  /** Resolves a webhook URL; returns null when the token does not match. */
  async connectByWebhookToken(code: string, token: string): Promise<CarrierConnection | null> {
    const account = await this.accounts.findOne({ where: { carrierCode: code } });
    if (!account || !safeEqual(account.webhookToken, token)) return null;
    return {
      account,
      definition: this.registry.definition(code),
      provider: this.providerFor(account),
    };
  }

  async markSynced(account: CarrierAccount): Promise<void> {
    await this.accounts.update({ id: account.id }, { lastSyncedAt: new Date() });
  }

  webhookUrl(account: CarrierAccount): string {
    return `${this.publicBaseUrl}/v1/webhooks/${account.carrierCode}/${account.webhookToken}`;
  }

  private providerFor(account: CarrierAccount): ShippingProvider {
    return this.registry.create(account.carrierCode, {
      credentials: this.decryptCredentials(account),
      settings: { ...DEFAULT_ACCOUNT_SETTINGS, ...account.settings },
    });
  }

  private decryptCredentials(account: CarrierAccount): Record<string, string> {
    return account.credentialsEncrypted ? this.cipher.decrypt(account.credentialsEncrypted) : {};
  }

  private assertReady(definition: CarrierDefinition, account: CarrierAccount): void {
    if (!definition.implemented) {
      throw new BadRequestException(`${definition.name} integration is not available yet`);
    }
    const credentials = this.decryptCredentials(account);
    const missing = definition.credentialFields
      .filter((field) => field.required && !credentials[field.key])
      .map((field) => field.label);
    if (missing.length > 0) {
      throw new BadRequestException(`Missing credentials: ${missing.join(', ')}`);
    }
    if (!account.settings.originWilayaCode) {
      throw new BadRequestException('Set the origin wilaya before enabling this carrier');
    }
    if (!account.settings.homeDeliveryEnabled && !account.settings.stopDeskEnabled) {
      throw new BadRequestException('Enable home delivery, stop-desk, or both');
    }
  }

  private toSummary(
    definition: CarrierDefinition,
    account: CarrierAccount | null,
  ): CarrierSummary<Date> {
    return {
      code: definition.code,
      name: definition.name,
      platform: definition.platform,
      implemented: definition.implemented,
      capabilities: definition.capabilities,
      credentialFields: definition.credentialFields,
      account: account ? this.toAccountSummary(definition, account) : null,
    };
  }

  private toAccountSummary(
    definition: CarrierDefinition,
    account: CarrierAccount,
  ): CarrierAccountSummary<Date> {
    const credentials = this.decryptCredentials(account);
    const visible: Record<string, string> = {};
    const configuredSecrets: string[] = [];
    for (const field of definition.credentialFields) {
      const value = credentials[field.key];
      if (!value) continue;
      if (field.secret) configuredSecrets.push(field.key);
      else visible[field.key] = value;
    }
    return {
      enabled: account.enabled,
      displayName: account.displayName,
      settings: { ...DEFAULT_ACCOUNT_SETTINGS, ...account.settings },
      credentials: visible,
      configuredSecrets,
      webhookUrl: this.webhookUrl(account),
      lastVerifiedAt: account.lastVerifiedAt,
      lastSyncedAt: account.lastSyncedAt,
      sortOrder: account.sortOrder,
    };
  }
}
