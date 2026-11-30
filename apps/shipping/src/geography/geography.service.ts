import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type {
  CarrierLocationKind,
  CarrierLocationSummary,
  LocationMatchStatus,
  LocationSyncReport,
  StopDeskOption,
} from '@repo/types';
import { In, Repository } from 'typeorm';
import { CarriersService } from '../carriers/carriers.service.js';
import type { CarrierRef } from '../providers/shipping-provider.js';
import { CarrierLocation } from './entities/carrier-location.entity.js';
import { looseKey, matchCommune, matchWilaya, type MatchResult } from './location-matcher.js';
import { ReferenceGeo } from './reference-geo.js';

export interface ResolvedDestination {
  wilaya: CarrierRef;
  commune: CarrierRef;
  location: CarrierLocation;
}

const SAVE_CHUNK = 500;

@Injectable()
export class GeographyService {
  private readonly logger = new Logger(GeographyService.name);
  readonly reference = ReferenceGeo.fromBundledData();

  constructor(
    @InjectRepository(CarrierLocation)
    private readonly locations: Repository<CarrierLocation>,
    private readonly carriers: CarriersService,
  ) {}

  /**
   * Downloads the carrier's wilayas, communes and stop-desks and matches them
   * to store codes. Manual matches survive re-syncs; places the carrier no
   * longer returns are deactivated, not deleted (old shipments point to them).
   */
  async sync(carrierCode: string): Promise<LocationSyncReport> {
    const { account, provider } = await this.carriers.connect(carrierCode, {
      requireEnabled: false,
    });
    const data = await provider.fetchLocations();

    const existing = await this.locations.find({ where: { carrierCode } });
    const byKey = new Map(existing.map((row) => [`${row.kind}:${row.externalId}`, row]));
    const seen = new Set<string>();

    const upsert = (
      kind: CarrierLocationKind,
      externalId: string,
      fields: Partial<CarrierLocation>,
      match: MatchResult | null,
    ): CarrierLocation => {
      const key = `${kind}:${externalId}`;
      seen.add(key);
      const row =
        byKey.get(key) ?? this.locations.create({ carrierCode, kind, externalId, candidates: [] });
      Object.assign(row, fields, { active: true });
      if (match && row.matchStatus !== 'MANUAL') applyMatch(row, match, this.reference);
      byKey.set(key, row);
      return row;
    };

    // Wilayas: our 58-split code per carrier wilaya id.
    const wilaya58ByExternal = new Map<string, string | null>();
    const wilayas58 = this.reference.wilayas58();
    for (const wilaya of data.wilayas) {
      const row = upsert(
        'WILAYA',
        wilaya.externalId,
        { name: wilaya.name, nameAr: wilaya.nameAr ?? null, externalParentId: null, raw: wilaya.raw ?? null },
        null,
      );
      if (row.matchStatus !== 'MANUAL') {
        const match = matchWilaya(wilaya, wilayas58);
        row.matchStatus = match.status;
        row.wilayaCode = match.status === 'AUTO' ? match.code : null;
        row.candidates = match.status === 'AMBIGUOUS' ? match.candidates : [];
      }
      wilaya58ByExternal.set(wilaya.externalId, row.wilayaCode);
    }

    // Communes: matched inside their 58-split wilaya.
    const communeCodeByExternal = new Map<string, string | null>();
    for (const commune of data.communes) {
      const wilaya58 = wilaya58ByExternal.get(commune.wilayaExternalId) ?? null;
      const override = data.communeOverrides?.[commune.externalId];
      const match: MatchResult = override && this.reference.commune(override)
        ? { status: 'AUTO', code: override }
        : wilaya58
        ? matchCommune([commune.name, commune.nameAr], this.reference.communesIn58(wilaya58))
        : ({ status: 'UNMATCHED' } as const);
      const row = upsert(
        'COMMUNE',
        commune.externalId,
        {
          name: commune.name,
          nameAr: commune.nameAr ?? null,
          externalParentId: commune.wilayaExternalId,
          homeAvailable: commune.homeAvailable,
          stopDeskAvailable: commune.stopDeskAvailable,
          raw: commune.raw ?? null,
        },
        match,
      );
      // Unmatched: keep the carrier's (58-split) wilaya so admins can pick the commune.
      if (!row.communeCode && row.matchStatus !== 'MANUAL') row.wilayaCode = wilaya58;
      communeCodeByExternal.set(commune.externalId, row.communeCode);
    }

    // Two carrier communes on one store commune means one of them is wrong
    // (usually a bad alias): flag both for review instead of guessing.
    const claims = new Map<string, CarrierLocation[]>();
    for (const row of byKey.values()) {
      if (row.kind !== 'COMMUNE' || !seen.has(`COMMUNE:${row.externalId}`)) continue;
      if (row.matchStatus !== 'AUTO' || !row.communeCode) continue;
      claims.set(row.communeCode, [...(claims.get(row.communeCode) ?? []), row]);
    }
    let duplicates = 0;
    for (const [communeCode, rows] of claims) {
      if (rows.length < 2) continue;
      // Same name spelled twice by the carrier ("Larba"/"Larbaa Nath Irathen"): not a conflict.
      if (new Set(rows.map((row) => looseKey(row.name))).size === 1) continue;
      duplicates += 1;
      for (const row of rows) {
        row.matchStatus = 'AMBIGUOUS';
        row.candidates = [communeCode];
        row.communeCode = null;
        communeCodeByExternal.set(row.externalId, null);
      }
    }

    // Stop-desks: inherit the commune match of the commune they sit in.
    for (const desk of data.stopDesks) {
      const communeCode = desk.communeExternalId
        ? (communeCodeByExternal.get(desk.communeExternalId) ?? null)
        : null;
      const row = upsert(
        'STOP_DESK',
        desk.externalId,
        {
          name: desk.name,
          address: desk.address ?? null,
          externalParentId: desk.communeExternalId ?? desk.wilayaExternalId,
          raw: { ...(desk.raw as object | undefined), wilayaExternalId: desk.wilayaExternalId },
        },
        communeCode ? { status: 'AUTO', code: communeCode } : null,
      );
      if (!communeCode && row.matchStatus !== 'MANUAL') {
        // Usable by wilaya even without a commune.
        const wilaya58 = wilaya58ByExternal.get(desk.wilayaExternalId) ?? null;
        row.matchStatus = 'UNMATCHED';
        row.communeCode = null;
        row.wilayaCode = wilaya58;
      }
    }

    for (const [key, row] of byKey) {
      if (!seen.has(key)) row.active = false;
    }

    const rows = [...byKey.values()];
    for (let i = 0; i < rows.length; i += SAVE_CHUNK) {
      await this.locations.save(rows.slice(i, i + SAVE_CHUNK));
    }
    await this.carriers.markSynced(account);

    const active = rows.filter((row) => row.active);
    const report: LocationSyncReport = {
      carrierCode,
      wilayas: data.wilayas.length,
      communes: data.communes.length,
      stopDesks: data.stopDesks.length,
      unmatched: active.filter((row) => row.kind !== 'STOP_DESK' && row.matchStatus === 'UNMATCHED')
        .length,
      ambiguous: active.filter((row) => row.matchStatus === 'AMBIGUOUS').length,
      duplicates,
    };
    this.logger.log(`Synced ${carrierCode}: ${JSON.stringify(report)}`);
    return report;
  }

  async list(
    carrierCode: string,
    filter: { kind?: CarrierLocationKind; matchStatus?: LocationMatchStatus },
  ): Promise<CarrierLocationSummary[]> {
    const rows = await this.locations.find({
      where: {
        carrierCode,
        active: true,
        // Query DTO instances carry `undefined` for absent filters; TypeORM rejects those.
        ...(filter.kind ? { kind: filter.kind } : {}),
        ...(filter.matchStatus ? { matchStatus: filter.matchStatus } : {}),
      },
      order: { kind: 'ASC', wilayaCode: 'ASC', name: 'ASC' },
    });
    return rows.map(toSummary);
  }

  /** Manual fix from the dashboard; `null` marks the place as unserved. */
  async setMatch(id: string, communeCode: string | null): Promise<CarrierLocationSummary> {
    const row = await this.locations.findOne({ where: { id } });
    if (!row) throw new NotFoundException('Location not found');
    if (row.kind === 'WILAYA') {
      throw new BadRequestException('Wilayas are matched by code; fix the commune instead');
    }
    if (communeCode === null) {
      row.communeCode = null;
      row.matchStatus = 'MANUAL';
    } else {
      const commune = this.reference.commune(communeCode);
      if (!commune) throw new BadRequestException(`Unknown commune "${communeCode}"`);
      row.communeCode = commune.code;
      row.wilayaCode = commune.wilaya_code;
      row.matchStatus = 'MANUAL';
    }
    row.candidates = [];
    return toSummary(await this.locations.save(row));
  }

  assertCommuneInWilaya(communeCode: string, wilayaCode: string): void {
    const commune = this.reference.commune(communeCode);
    if (!commune || commune.wilaya_code !== wilayaCode) {
      throw new BadRequestException(`Commune ${communeCode} is not in wilaya ${wilayaCode}`);
    }
  }

  /** Carrier ids for a store commune; fails when the carrier does not serve it. */
  async resolveDestination(carrierCode: string, communeCode: string): Promise<ResolvedDestination> {
    const location = await this.locations.findOne({
      where: { carrierCode, kind: 'COMMUNE', communeCode, active: true },
    });
    if (!location || !location.externalParentId) {
      throw new UnprocessableEntityException(
        `Carrier "${carrierCode}" does not deliver to commune ${communeCode}`,
      );
    }
    const wilaya = await this.locations.findOne({
      where: { carrierCode, kind: 'WILAYA', externalId: location.externalParentId },
    });
    if (!wilaya) {
      throw new UnprocessableEntityException(`Carrier "${carrierCode}" locations are out of date`);
    }
    return {
      wilaya: { externalId: wilaya.externalId, name: wilaya.name },
      commune: { externalId: location.externalId, name: location.name },
      location,
    };
  }

  /** Carrier wilaya for the store's origin wilaya (any of the 69 codes). */
  async resolveWilaya(carrierCode: string, wilayaCode: string): Promise<CarrierRef> {
    const wilaya58 = this.reference.wilaya58Of(wilayaCode) ?? wilayaCode;
    const row = await this.locations.findOne({
      where: { carrierCode, kind: 'WILAYA', wilayaCode: wilaya58, active: true },
    });
    if (!row) {
      throw new UnprocessableEntityException(
        `Carrier "${carrierCode}" has no wilaya ${wilaya58}; sync its locations first`,
      );
    }
    return { externalId: row.externalId, name: row.name };
  }

  /** Stop-desks in the commune, or in its wilaya when the commune has none. */
  async stopDesks(carrierCode: string, communeCode: string): Promise<StopDeskOption[]> {
    let rows = await this.locations.find({
      where: { carrierCode, kind: 'STOP_DESK', communeCode, active: true },
      order: { name: 'ASC' },
    });
    if (rows.length === 0) {
      const commune = this.reference.commune(communeCode);
      if (commune) {
        const sameWilaya = this.reference.communes
          .filter((ref) => ref.wilaya_code === commune.wilaya_code)
          .map((ref) => ref.code);
        rows = await this.locations.find({
          where: { carrierCode, kind: 'STOP_DESK', communeCode: In(sameWilaya), active: true },
          order: { name: 'ASC' },
        });
      }
    }
    return rows.map((row) => ({
      id: row.externalId,
      name: row.name,
      address: row.address,
      communeCode: row.communeCode,
    }));
  }

  async resolveStopDesk(carrierCode: string, externalId: string): Promise<CarrierRef> {
    const row = await this.locations.findOne({
      where: { carrierCode, kind: 'STOP_DESK', externalId, active: true },
    });
    if (!row) throw new UnprocessableEntityException(`Unknown stop-desk "${externalId}"`);
    return { externalId: row.externalId, name: row.name };
  }
}

function applyMatch(row: CarrierLocation, match: MatchResult, reference: ReferenceGeo): void {
  row.matchStatus = match.status;
  if (match.status === 'AUTO') {
    row.communeCode = match.code;
    row.wilayaCode = reference.commune(match.code)?.wilaya_code ?? null;
    row.candidates = [];
  } else {
    row.communeCode = null;
    row.candidates = match.status === 'AMBIGUOUS' ? match.candidates : [];
  }
}

function toSummary(row: CarrierLocation): CarrierLocationSummary {
  return {
    id: row.id,
    carrierCode: row.carrierCode,
    kind: row.kind,
    externalId: row.externalId,
    name: row.name,
    wilayaCode: row.wilayaCode,
    communeCode: row.communeCode,
    matchStatus: row.matchStatus,
    candidates: row.candidates,
    active: row.active,
  };
}
