import { DEFAULT_ACCOUNT_SETTINGS } from '../../carriers/carriers.service.js';
import { ProviderRegistry } from '../provider-registry.service.js';
import type { ConfigService } from '@nestjs/config';

const registry = new ProviderRegistry({ get: () => 1000 } as unknown as ConfigService);
const make = (code: string) => registry.create(code, { credentials: { apiId: 'a', apiToken: 't' }, settings: DEFAULT_ACCOUNT_SETTINGS });

describe('payment mapping', () => {
  it('reads Yalidine payment codes', () => {
    const yalidine = make('yalidine');
    expect(yalidine.mapPayment('not-ready')).toBe('UNPAID');
    expect(yalidine.mapPayment('ready')).toBe('COLLECTED');
    expect(yalidine.mapPayment('receivable')).toBe('COLLECTED');
    expect(yalidine.mapPayment('payed')).toBe('PAID');
    // Delivery statuses say nothing about payment.
    expect(yalidine.mapPayment('Livré')).toBeNull();
  });

  it('derives Ecotrack payment from its statuses', () => {
    const anderson = make('anderson');
    expect(anderson.mapPayment('livre_non_encaisse')).toBe('UNPAID');
    expect(anderson.mapPayment('encaisse_non_paye')).toBe('COLLECTED');
    expect(anderson.mapPayment('paye_et_archive')).toBe('PAID');
    expect(anderson.mapPayment('en_livraison')).toBeNull();
  });

  it('turns Yalidine payment webhooks into payment updates', async () => {
    const result = await make('yalidine').handleWebhook({
      method: 'POST',
      headers: {},
      query: {},
      body: {
        type: 'parcel_payment_updated',
        events: [
          { event_id: 'p1', occurred_at: '2026-12-01 10:00:00', data: { tracking: 'yal-1', status: 'payed', payment_id: 'pmt-1' } },
        ],
      },
    });
    expect(result.updates).toEqual([]);
    expect(result.payments).toEqual([
      { trackingNumber: 'yal-1', rawPaymentStatus: 'payed', occurredAt: new Date('2026-12-01T09:00:00.000Z') },
    ]);
  });
});
