import { looseKey, matchCommune, matchWilaya, strictKey } from './location-matcher.js';
import { ReferenceGeo, type ReferenceCommune } from './reference-geo.js';

const geo = ReferenceGeo.fromBundledData();

describe('name keys', () => {
  it('ignores case, accents, spacing and punctuation', () => {
    expect(strictKey('EL-HARRACH')).toBe(strictKey('El Harrach'));
    expect(strictKey('Aïn Témouchent')).toBe(strictKey('ain temouchent'));
  });

  it('folds Arabic variants', () => {
    expect(strictKey('أدرار')).toBe(strictKey('ادرار'));
    expect(strictKey('عين الزرقاء')).toBe(strictKey('عين الزرقاء'));
  });

  it('loose key drops articles and transliteration noise', () => {
    expect(looseKey('El Harrach')).toBe(looseKey('Harrach'));
    expect(looseKey('Bab Ezzouar')).toBe(looseKey('Bab Ezuar'));
  });
});

describe('matchCommune', () => {
  const algiers = geo.communesIn58('16');

  it('matches the French name inside the wilaya', () => {
    expect(matchCommune(['EL HARRACH'], algiers)).toEqual({ status: 'AUTO', code: '1613' });
  });

  it('matches the Arabic name', () => {
    expect(matchCommune(['باب الزوار'], algiers)).toEqual({ status: 'AUTO', code: '1621' });
  });

  it('falls back to the loose key', () => {
    expect(matchCommune(['Harrach'], algiers)).toEqual({ status: 'AUTO', code: '1613' });
  });

  it('uses aliases', () => {
    const batna = geo.communesIn58('05');
    expect(matchCommune(['Aïn Djassar'], batna)).toEqual({ status: 'AUTO', code: '0519' });
  });

  it('finds communes of new wilayas through their 58-split wilaya', () => {
    // Ksar El Boukhari is wilaya 67 today but was in Médéa (26).
    expect(matchCommune(['Ksar El Boukhari'], geo.communesIn58('26'))).toEqual({
      status: 'AUTO',
      code: '2635',
    });
    expect(geo.commune('2635')?.wilaya_code).toBe('67');
  });

  // Real Yalidine spellings seen during the first sync.
  it.each([
    ['06', 'Aït Ksila', '0635'], // Béni Ksila: Aït = Béni
    ['15', 'Ath Zikki', '1546'], // Béni Ziki: Ath = Béni, doubled letters
    ['05', 'Boumia (Batna)', '0559'], // qualifier in parentheses
    ['05', 'Ben Foudhala El Hakania', '0532'], // Béni Fedhala: consonant skeleton
    ['16', 'Belouizdad', '1604'], // alias "Mohamed Belouizdad": token subset
    ['10', 'Sour El Ghouzlane', '1038'],
  ])('matches carrier spelling in wilaya %s: %s', (wilaya, name, code) => {
    expect(matchCommune([name], geo.communesIn58(wilaya))).toEqual({ status: 'AUTO', code });
  });

  it('reports unknown and ambiguous names instead of guessing', () => {
    expect(matchCommune(['Nowhere'], algiers)).toEqual({ status: 'UNMATCHED' });
    const twins: ReferenceCommune[] = [
      { code: '9901', wilaya_code: '99', wilaya_code_58: '99', name_fr: 'Sidi Ali', name_ar: '', aliases: [] },
      { code: '9902', wilaya_code: '99', wilaya_code_58: '99', name_fr: 'Sidi-Ali', name_ar: '', aliases: [] },
    ];
    expect(matchCommune(['SIDI ALI'], twins)).toEqual({
      status: 'AMBIGUOUS',
      candidates: ['9901', '9902'],
    });
  });
});

describe('matchWilaya', () => {
  const wilayas = geo.wilayas58();

  it('only offers the 58 historical wilayas', () => {
    expect(wilayas).toHaveLength(58);
  });

  it('matches by name, then by number', () => {
    expect(matchWilaya({ externalId: 'x', name: 'ALGER' }, wilayas)).toEqual({ status: 'AUTO', code: '16' });
    expect(matchWilaya({ externalId: '16', name: 'Alger' }, wilayas)).toEqual({
      status: 'AUTO',
      code: '16',
    });
    expect(matchWilaya({ externalId: '5', name: 'Batna' }, wilayas)).toEqual({
      status: 'AUTO',
      code: '05',
    });
  });
});
