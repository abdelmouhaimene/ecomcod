import { parcelFor } from './parcel.service.js';

const size = (weight: number | null, l: number | null = null, w: number | null = null, h: number | null = null) => ({
    weight,
    length: l,
    width: w,
    height: h,
});

describe('parcelFor', () => {
    it('adds real weights of every unit', () => {
        expect(parcelFor([
            { size: size(1.2), quantity: 2 },
            { size: size(0.5), quantity: 1 },
        ])).toEqual({ weight: 2.9 });
    });

    it('uses volumetric weight when the parcel is bulky', () => {
        // 2 x (50 x 40 x 30 cm) = 120000 cm3 -> 24 kg volumetric > 2 kg real.
        expect(parcelFor([{ size: size(1, 50, 40, 30), quantity: 2 }])).toEqual({ weight: 24 });
    });

    it('ignores unknown units and returns nothing when no size is known', () => {
        expect(parcelFor([{ size: size(null), quantity: 3 }])).toBeUndefined();
        expect(parcelFor([
            { size: size(null), quantity: 3 },
            { size: size(0.02), quantity: 1 },
        ])).toEqual({ weight: 0.1 });
    });
});
