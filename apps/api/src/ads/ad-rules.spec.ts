import { accountRate, campaignKey, daysOf, mergeImportRows, spreadAmount } from './ad-rules.js';

describe('accountRate', () => {
    it('uses what top-ups really cost on average', () => {
        expect(accountRate({ currency: 'USD', defaultRate: 240, toppedUp: 300, toppedUpDzd: 75_600 })).toEqual({
            rate: 252,
            source: 'TOPUPS',
        });
    });

    it('falls back to the default rate, then to nothing', () => {
        expect(accountRate({ currency: 'USD', defaultRate: 245, toppedUp: 0, toppedUpDzd: 0 })).toEqual({ rate: 245, source: 'DEFAULT' });
        expect(accountRate({ currency: 'EUR', defaultRate: null, toppedUp: 0, toppedUpDzd: 0 })).toEqual({ rate: null, source: 'NONE' });
    });

    it('needs no rate for DZD accounts', () => {
        expect(accountRate({ currency: 'DZD', defaultRate: null, toppedUp: 0, toppedUpDzd: 0 })).toEqual({ rate: 1, source: 'DZD' });
    });
});

describe('spreadAmount', () => {
    it('splits to the cent and keeps the total', () => {
        const days = spreadAmount('2026-12-01', '2026-12-03', 10);
        expect(days).toEqual([
            { date: '2026-12-01', amount: 3.34 },
            { date: '2026-12-02', amount: 3.33 },
            { date: '2026-12-03', amount: 3.33 },
        ]);
        expect(days.reduce((sum, day) => sum + day.amount, 0)).toBeCloseTo(10);
    });

    it('crosses months and handles one day', () => {
        expect(daysOf('2026-11-30', '2026-12-01')).toEqual(['2026-11-30', '2026-12-01']);
        expect(spreadAmount('2026-12-05', '2026-12-05', 12.5)).toEqual([{ date: '2026-12-05', amount: 12.5 }]);
    });
});

describe('import rows', () => {
    it('matches campaigns by platform id, else by name', () => {
        expect(campaignKey({ campaignName: 'Watch', campaignExternalId: ' 123 ' })).toBe('id:123');
        expect(campaignKey({ campaignName: ' Watch  ' })).toBe('name:watch');
    });

    it('adds up ad sets of one campaign on one day', () => {
        const merged = mergeImportRows([
            { date: '2026-12-01', campaignName: 'Watch', campaignExternalId: '1', amount: 4.1, impressions: 100, clicks: 3 },
            { date: '2026-12-01', campaignName: 'Watch', campaignExternalId: '1', amount: 5.2, impressions: 50, clicks: null },
            { date: '2026-12-02', campaignName: 'Watch', campaignExternalId: '1', amount: 1 },
        ]);
        expect(merged).toHaveLength(2);
        expect(merged[0]).toMatchObject({ amount: 9.3, impressions: 150, clicks: 3 });
    });
});
