import type { AdImportRow } from '@repo/types';

/**
 * Reads an Ads Manager export (Meta, TikTok, Google; English or French
 * headers) into daily spend lines. A line covering several days (an export
 * not broken down by day) is spread evenly over them.
 */

type Column = 'date' | 'end' | 'campaignName' | 'campaignId' | 'amount' | 'impressions' | 'clicks' | 'purchases';

/** Header names, lower case, accents and "(USD)" suffixes removed. Earlier names win. */
const ALIASES: Record<Column, string[]> = {
    date: ['day', 'date', 'jour', 'reporting starts', 'debut des rapports', 'by day', 'stat_time_day', 'stat time day', 'time'],
    end: ['reporting ends', 'fin des rapports'],
    campaignName: ['campaign name', 'nom de la campagne', 'campaign', 'campagne'],
    campaignId: ['campaign id', 'id de la campagne', 'identifiant de la campagne', 'campaign_id'],
    amount: ['amount spent', 'montant depense', 'cost', 'spend', 'cout', 'total cost', 'depenses', 'montant'],
    impressions: ['impressions'],
    clicks: ['link clicks', 'clics sur un lien', 'clicks (all)', 'clics (tous)', 'clicks', 'clics'],
    purchases: ['purchases', 'achats', 'website purchases', 'achats sur le site web', 'complete payment', 'conversions', 'results', 'resultats'],
};

export interface ParsedImport {
    rows: AdImportRow[];
    /** Currency named in the amount header, e.g. "Amount spent (USD)". */
    currency: string | null;
    errors: string[];
    skipped: number;
    missing: Column[];
}

const normalize = (header: string): string =>
    header
        .normalize('NFD')
        .replace(/[̀-ͯ]/g, '')
        .replace(/\(([^)]*)\)\s*$/, (match, inner: string) => (/^[a-z]{3}$/i.test(inner.trim()) ? '' : match))
        .trim()
        .toLowerCase()
        .replace(/\s+/g, ' ');

function detectDelimiter(firstLine: string): string {
    const counts = [',', ';', '\t'].map((delimiter) => ({
        delimiter,
        count: firstLine.split(delimiter).length,
    }));
    return counts.sort((a, b) => b.count - a.count)[0]!.delimiter;
}

/** RFC 4180 style: quoted fields may hold delimiters, quotes ("") and line breaks. */
export function parseCsv(text: string): string[][] {
    const clean = text.replace(/^﻿/, '');
    const delimiter = detectDelimiter(clean.split(/\r?\n/, 1)[0] ?? '');
    const rows: string[][] = [];
    let row: string[] = [];
    let field = '';
    let quoted = false;
    for (let index = 0; index < clean.length; index += 1) {
        const char = clean[index]!;
        if (quoted) {
            if (char === '"' && clean[index + 1] === '"') {
                field += '"';
                index += 1;
            } else if (char === '"') quoted = false;
            else field += char;
        } else if (char === '"') quoted = true;
        else if (char === delimiter) {
            row.push(field);
            field = '';
        } else if (char === '\n' || char === '\r') {
            if (char === '\r' && clean[index + 1] === '\n') index += 1;
            row.push(field);
            rows.push(row);
            row = [];
            field = '';
        } else field += char;
    }
    if (field !== '' || row.length > 0) {
        row.push(field);
        rows.push(row);
    }
    return rows.filter((cells) => cells.some((cell) => cell.trim() !== ''));
}

/** "1,234.56", "1 234,56", "1234" → number; empty → null. */
export function parseNumber(raw: string | undefined): number | null {
    if (raw === undefined) return null;
    let value = raw.replace(/[\s  ]/g, '').replace(/[^\d.,-]/g, '');
    if (!value) return null;
    const lastComma = value.lastIndexOf(',');
    const lastDot = value.lastIndexOf('.');
    if (lastComma > -1 && lastDot > -1) {
        // The later separator is the decimal one.
        value = lastComma > lastDot ? value.replace(/\./g, '').replace(',', '.') : value.replace(/,/g, '');
    } else if (lastComma > -1) {
        value = /,\d{1,2}$/.test(value) ? value.replace(/\./g, '').replace(',', '.') : value.replace(/,/g, '');
    }
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
}

/** "2026-12-01", "2026-12-01 00:00:00", "01/12/2026" (day first, unless the second part is over 12). */
export function parseDay(raw: string | undefined): string | null {
    const value = raw?.trim() ?? '';
    const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
    if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
    const slashed = /^(\d{1,2})[/.](\d{1,2})[/.](\d{4})/.exec(value);
    if (!slashed) return null;
    let [day, month] = [Number(slashed[1]), Number(slashed[2])];
    if (month > 12 && day <= 12) [day, month] = [month, day];
    if (month < 1 || month > 12 || day < 1 || day > 31) return null;
    return `${slashed[3]}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function daysBetween(from: string, to: string): string[] {
    const days: string[] = [];
    const cursor = new Date(`${from}T00:00:00Z`);
    const end = new Date(`${to}T00:00:00Z`);
    while (cursor <= end && days.length <= 366) {
        days.push(cursor.toISOString().slice(0, 10));
        cursor.setUTCDate(cursor.getUTCDate() + 1);
    }
    return days;
}

export function readAdExport(text: string): ParsedImport {
    const table = parseCsv(text);
    const result: ParsedImport = { rows: [], currency: null, errors: [], skipped: 0, missing: [] };
    if (table.length < 2) {
        result.errors.push('empty');
        return result;
    }

    const headers = table[0]!;
    const normalized = headers.map(normalize);
    const index = {} as Record<Column, number>;
    for (const column of Object.keys(ALIASES) as Column[]) {
        index[column] = -1;
        for (const alias of ALIASES[column]) {
            const found = normalized.indexOf(alias);
            if (found > -1) {
                index[column] = found;
                break;
            }
        }
    }
    result.missing = (['date', 'campaignName', 'amount'] as Column[]).filter((column) => index[column] === -1);
    if (result.missing.length > 0) return result;
    result.currency = /\(([A-Z]{3})\)/.exec(headers[index.amount] ?? '')?.[1] ?? null;

    const cell = (cells: string[], column: Column): string | undefined =>
        index[column] > -1 ? cells[index[column]] : undefined;
    const count = (cells: string[], column: Column): number | null => {
        const value = parseNumber(cell(cells, column));
        return value === null ? null : Math.max(0, Math.round(value));
    };

    table.slice(1).forEach((cells, offset) => {
        const line = offset + 2;
        const campaignName = cell(cells, 'campaignName')?.trim() ?? '';
        const amount = parseNumber(cell(cells, 'amount'));
        // Totals and empty lines have no campaign or no amount.
        if (!campaignName || amount === null) {
            result.skipped += 1;
            return;
        }
        const from = parseDay(cell(cells, 'date'));
        const to = parseDay(cell(cells, 'end')) ?? from;
        if (!from || !to || to < from) {
            result.errors.push(`line ${line}`);
            return;
        }
        const days = daysBetween(from, to);
        const campaignExternalId = cell(cells, 'campaignId')?.trim() || null;
        if (days.length === 1) {
            result.rows.push({
                date: from,
                campaignName,
                campaignExternalId,
                amount: Math.round(amount * 100) / 100,
                impressions: count(cells, 'impressions'),
                clicks: count(cells, 'clicks'),
                reportedPurchases: count(cells, 'purchases'),
            });
            return;
        }
        // Spread a multi-day line to the cent; counts cannot be split fairly, so they are dropped.
        const total = Math.round(amount * 100);
        const base = Math.floor(total / days.length);
        days.forEach((date, position) => {
            result.rows.push({
                date,
                campaignName,
                campaignExternalId,
                amount: (base + (position < total - base * days.length ? 1 : 0)) / 100,
            });
        });
    });
    return result;
}
