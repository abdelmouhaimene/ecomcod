import { readFileSync } from 'node:fs';

/**
 * Store reference geography (same files as `apps/api/data`): 69 wilayas and
 * their communes. Communes keep their 58-wilaya code (`wilaya_code_58`)
 * because carriers still use the 58-wilaya split.
 */
export interface ReferenceWilaya {
  code: string;
  name_fr: string;
  name_ar: string;
}

export interface ReferenceCommune {
  code: string;
  wilaya_code: string;
  wilaya_code_58: string;
  name_fr: string;
  name_ar: string;
  aliases: string[];
}

function load<T>(file: string): T {
  return JSON.parse(readFileSync(new URL(`./data/${file}`, import.meta.url), 'utf8')) as T;
}

export class ReferenceGeo {
  readonly wilayas: ReferenceWilaya[];
  readonly communes: ReferenceCommune[];
  private readonly communeByCode: Map<string, ReferenceCommune>;
  private readonly wilayaByCode: Map<string, ReferenceWilaya>;
  private readonly wilaya58ByWilaya = new Map<string, string>();

  constructor(wilayas: ReferenceWilaya[], communes: ReferenceCommune[]) {
    this.wilayas = wilayas;
    this.communes = communes;
    this.communeByCode = new Map(communes.map((commune) => [commune.code, commune]));
    this.wilayaByCode = new Map(wilayas.map((wilaya) => [wilaya.code, wilaya]));
    for (const commune of communes) {
      if (!this.wilaya58ByWilaya.has(commune.wilaya_code)) {
        this.wilaya58ByWilaya.set(commune.wilaya_code, commune.wilaya_code_58);
      }
    }
  }

  static fromBundledData(): ReferenceGeo {
    return new ReferenceGeo(
      load<ReferenceWilaya[]>('wilayas.json'),
      load<ReferenceCommune[]>('communes.json'),
    );
  }

  commune(code: string): ReferenceCommune | undefined {
    return this.communeByCode.get(code);
  }

  wilaya(code: string): ReferenceWilaya | undefined {
    return this.wilayaByCode.get(code);
  }

  /** Wilayas of the 58-wilaya split, the one carriers use. */
  wilayas58(): ReferenceWilaya[] {
    return this.wilayas.filter((wilaya) => Number(wilaya.code) <= 58);
  }

  /** 58-wilaya code a current wilaya belongs to (identity for 01..58). */
  wilaya58Of(wilayaCode: string): string | undefined {
    return this.wilaya58ByWilaya.get(wilayaCode);
  }

  /** Communes that belonged to a 58-split wilaya. */
  communesIn58(wilaya58: string): ReferenceCommune[] {
    return this.communes.filter((commune) => commune.wilaya_code_58 === wilaya58);
  }
}
