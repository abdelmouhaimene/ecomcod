import type { ConfigService } from '@nestjs/config';
import type { ShipmentStatusEvent } from '@repo/types';
import { MAX_ATTEMPTS, retryDelayMs, ShipmentEventsNotifier } from './shipment-events.notifier.js';
import type { PendingApiEvent } from './entities/pending-api-event.entity.js';

/** In-memory stand-in for the pending-events table. */
function fakeRepo() {
  const rows = new Map<string, PendingApiEvent>();
  return {
    rows,
    upsert: vi.fn(async (row: PendingApiEvent) => {
      rows.set(row.shipmentId, { ...row, createdAt: new Date() });
    }),
    update: vi.fn(async ({ shipmentId }: { shipmentId: string }, patch: Partial<PendingApiEvent>) => {
      const row = rows.get(shipmentId);
      if (row) rows.set(shipmentId, { ...row, ...patch });
    }),
    delete: vi.fn(async ({ shipmentId }: { shipmentId: string }) => {
      rows.delete(shipmentId);
    }),
    find: vi.fn(async () => [...rows.values()].filter((row) => row.nextAttemptAt <= new Date())),
    // Delivered: removes the row only if it still holds the sent version.
    createQueryBuilder: () => {
      let id = '';
      let version: { at: string; status: string } = { at: '', status: '' };
      const builder = {
        delete: () => builder,
        where: (_sql: string, params: { id: string }) => {
          id = params.id;
          return builder;
        },
        andWhere: (_sql: string, params: { at: string; status: string }) => {
          version = params;
          return builder;
        },
        execute: async () => {
          const row = rows.get(id);
          if (row && row.payload.occurredAt === version.at && row.payload.status === version.status) rows.delete(id);
        },
      };
      return builder;
    },
  };
}

const config = {
  get: (key: string) => (key === 'API_EVENTS_URL' ? 'http://api/v1/internal/shipping/events' : 'key'),
} as unknown as ConfigService;

const event = (status: ShipmentStatusEvent['status'], occurredAt = '2026-12-04T10:00:00.000Z') =>
  ({ shipmentId: 's1', orderId: 'o1', orderNumber: 'ORD-1', status, occurredAt }) as ShipmentStatusEvent;

describe('ShipmentEventsNotifier', () => {
  let repo: ReturnType<typeof fakeRepo>;
  let notifier: ShipmentEventsNotifier;
  const fetchMock = vi.fn();

  beforeEach(() => {
    repo = fakeRepo();
    notifier = new ShipmentEventsNotifier(config, repo as never);
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => vi.unstubAllGlobals());

  it('forgets the event once the API accepts it', async () => {
    fetchMock.mockResolvedValueOnce({ ok: true, status: 200 });

    await expect(notifier.deliver(event('DELIVERED'))).resolves.toBe(true);
    expect(repo.rows.size).toBe(0);
  });

  it('keeps the event for a later try when the API is down', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('fetch failed'));

    await expect(notifier.deliver(event('IN_TRANSIT'))).resolves.toBe(false);
    const row = repo.rows.get('s1')!;
    expect(row.attempts).toBe(1);
    expect(row.lastError).toContain('fetch failed');
    expect(row.nextAttemptAt.getTime()).toBeGreaterThan(Date.now());
  });

  it('sends waiting events again once their delay has passed', async () => {
    fetchMock.mockResolvedValueOnce({ ok: false, status: 503 });
    await notifier.deliver(event('IN_TRANSIT'));
    repo.rows.get('s1')!.nextAttemptAt = new Date(Date.now() - 1000);
    fetchMock.mockResolvedValueOnce({ ok: true, status: 200 });

    await expect(notifier.retryDue()).resolves.toBe(1);
    expect(repo.rows.size).toBe(0);
  });

  it('keeps only the latest status of a shipment', async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 503 });
    await notifier.deliver(event('IN_TRANSIT', '2026-12-04T10:00:00.000Z'));
    await notifier.deliver(event('DELIVERED', '2026-12-04T12:00:00.000Z'));

    expect(repo.rows.size).toBe(1);
    expect(repo.rows.get('s1')!.payload.status).toBe('DELIVERED');
  });

  it('gives up after the last try', async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 400 });
    await notifier.deliver(event('DELIVERED'));
    const row = repo.rows.get('s1')!;
    row.attempts = MAX_ATTEMPTS - 1;
    row.nextAttemptAt = new Date(0);

    await notifier.retryDue();
    expect(repo.rows.size).toBe(0);
  });

  it('waits longer after each failure, at most an hour', () => {
    expect(retryDelayMs(1)).toBe(60_000);
    expect(retryDelayMs(3)).toBe(4 * 60_000);
    expect(retryDelayMs(20)).toBe(60 * 60_000);
  });
});
