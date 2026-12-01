import type { ShipmentPaymentStatus, ShipmentStatus } from '@repo/types';
import { localPhone, statusFromShipment } from './order-lifecycle.service.js';

const state = (status: ShipmentStatus, paymentStatus: ShipmentPaymentStatus = 'UNPAID') => ({
    shipmentId: 's1',
    trackingNumber: 'yal-1',
    status,
    rawStatus: null,
    paymentStatus,
    deliveryFee: null,
    message: null,
});

describe('statusFromShipment', () => {
    it('keeps a confirmed order confirmed until the parcel leaves', () => {
        expect(statusFromShipment('CONFIRMED', state('READY'))).toBeNull();
        expect(statusFromShipment('CONFIRMED', state('PENDING'))).toBeNull();
    });

    it('marks the order shipped once the carrier has it', () => {
        for (const status of ['PICKED_UP', 'IN_TRANSIT', 'OUT_FOR_DELIVERY', 'AT_STOP_DESK', 'DELIVERY_FAILED', 'RETURNING'] as const) {
            expect(statusFromShipment('CONFIRMED', state(status))).toBe('SHIPPED');
            expect(statusFromShipment('SHIPPED', state(status))).toBeNull();
        }
    });

    it('follows delivery and return', () => {
        expect(statusFromShipment('SHIPPED', state('DELIVERED'))).toBe('DELIVERED');
        expect(statusFromShipment('SHIPPED', state('RETURNED'))).toBe('RETURNED');
        expect(statusFromShipment('CONFIRMED', state('RETURNED'))).toBe('RETURNED');
    });

    it('treats collected cash as delivered even if the status lags', () => {
        expect(statusFromShipment('SHIPPED', state('OUT_FOR_DELIVERY', 'COLLECTED'))).toBe('DELIVERED');
    });

    it('never moves orders that are not with the carrier', () => {
        for (const current of ['NEW', 'NO_ANSWER', 'POSTPONED', 'CANCELLED', 'DELIVERED', 'RETURNED', 'COMPLETED'] as const) {
            expect(statusFromShipment(current, state('DELIVERED', 'PAID'))).toBeNull();
        }
    });
});

describe('localPhone', () => {
    it('normalizes Algerian mobiles to the local form carriers expect', () => {
        expect(localPhone('0555123456')).toBe('0555123456');
        expect(localPhone('+213555123456')).toBe('0555123456');
        expect(localPhone('00213 555 12 34 56')).toBe('0555123456');
        expect(localPhone('021123456')).toBeNull();
        expect(localPhone(null)).toBeNull();
    });
});
