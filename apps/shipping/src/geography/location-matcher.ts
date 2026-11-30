import type { ReferenceCommune, ReferenceWilaya } from './reference-geo.js';

/**
 * Matching carrier place names to the store's codes. Carriers spell the same
 * commune many ways ("El Harrach", "Harrach", "EL-HARRACH", "الحراش"), so we
 * compare normalized keys, first strictly then loosely, always inside one
 * wilaya to keep collisions rare. Anything not unique is left for a human.
 */

const ARTICLES = new Set(['el', 'al', 'les', 'la', 'le', 'de', 'des', 'du', 'd', 'l']);

/** Kabyle/Arabic "sons of" prefixes carriers use interchangeably (Aït Yenni = Béni Yenni). */
const TRIBE_PREFIXES = new Set(['ait', 'ath', 'at', 'beni', 'bni', 'ben']);

/** Tokens shorter than this can't identify a commune on their own. */
const MIN_DISTINCT_TOKEN = 5;

/** Lowercase, accent-free tokens; Arabic letters folded to a base form. */
export function nameTokens(value: string): string[] {
  return value
    // Qualifiers such as "Boumia (Batna)" are not part of the name.
    .replace(/\([^)]*\)/g, ' ')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[ً-ٰٟـ]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .toLowerCase()
    .replace(/[^a-z0-9ء-ي]+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean);
}

/** Strict key: every token kept, spacing and punctuation ignored. */
export function strictKey(value: string): string {
  return nameTokens(value).join('');
}

/** Tokens without articles, with tribe prefixes and transliteration folded. */
function looseTokens(value: string): string[] {
  return nameTokens(value)
    .filter((token) => !ARTICLES.has(token))
    .map((token) => (token.startsWith('ال') && token.length > 3 ? token.slice(2) : token))
    .map((token) => (TRIBE_PREFIXES.has(token) ? 'beni' : token))
    .map((token) =>
      token
        .replace(/ou/g, 'u')
        .replace(/y/g, 'i')
        .replace(/q/g, 'k')
        // Darguina / Darghina, Dhalaa / Dalaa, Thenia / Tenia.
        .replace(/gh/g, 'g')
        .replace(/gu(?=[aeio])/g, 'g')
        .replace(/([dt])h/g, '$1')
        .replace(/([a-z])\1+/g, '$1'),
    );
}

/**
 * Loose key: drops articles (Latin and the Arabic "ال" prefix), treats
 * Aït/Ath/Ben as Béni, and folds ou/u, y/i and doubled letters.
 */
export function looseKey(value: string): string {
  return looseTokens(value).join('');
}

/**
 * Consonant skeleton of the loose key (H'raoua / Heraoua, Foudhala /
 * Fedhala). Too short a skeleton is meaningless, so it returns ''.
 */
export function skeletonKey(value: string): string {
  const skeleton = looseKey(value).replace(/[aeiou]/g, '');
  return skeleton.length >= 3 ? skeleton : '';
}

/** Word order ignored: "Azil Abdelkader" = "Abdelkader Azil". */
export function sortedKey(value: string): string {
  const tokens = looseTokens(value);
  return tokens.length > 1 ? [...tokens].sort().join(' ') : '';
}

/** Some carriers cut names at a fixed length ("Zmalet El Emir Abdelkade"). */
const MIN_TRUNCATED_LENGTH = 15;

function prefixMatch(
  names: string[],
  candidates: Array<{ code: string; names: string[] }>,
): string[] {
  const wanted = names.map(looseKey).filter((key) => key.length >= MIN_TRUNCATED_LENGTH);
  if (wanted.length === 0) return [];
  return candidates
    .filter((candidate) =>
      candidate.names.some((name) => {
        const key = looseKey(name);
        return wanted.some((prefix) => key.startsWith(prefix) && key.length > prefix.length);
      }),
    )
    .map((candidate) => candidate.code);
}

export type MatchResult =
  | { status: 'AUTO'; code: string }
  | { status: 'AMBIGUOUS'; candidates: string[] }
  | { status: 'UNMATCHED' };

function communeNames(commune: ReferenceCommune): string[] {
  return [commune.name_fr, commune.name_ar, ...commune.aliases].filter(Boolean);
}

function uniqueMatch(
  names: string[],
  candidates: Array<{ code: string; names: string[] }>,
  key: (value: string) => string,
): string[] {
  const wanted = new Set(names.map(key).filter(Boolean));
  if (wanted.size === 0) return [];
  return candidates
    .filter((candidate) => candidate.names.some((name) => wanted.has(key(name))))
    .map((candidate) => candidate.code);
}

/**
 * Candidates whose name contains every significant carrier token, e.g.
 * "Belouizdad" inside "Mohamed Belouizdad".
 */
function tokenSubsetMatch(
  names: string[],
  candidates: Array<{ code: string; names: string[] }>,
): string[] {
  const wanted = names
    .map((name) => looseTokens(name))
    .filter((tokens) => tokens.some((token) => token.length >= MIN_DISTINCT_TOKEN));
  if (wanted.length === 0) return [];
  return candidates
    .filter((candidate) =>
      candidate.names.some((name) => {
        const have = new Set(looseTokens(name));
        return wanted.some((tokens) => tokens.every((token) => have.has(token)));
      }),
    )
    .map((candidate) => candidate.code);
}

function resolve(names: string[], candidates: Array<{ code: string; names: string[] }>): MatchResult {
  const passes: Array<() => string[]> = [
    () => uniqueMatch(names, candidates, strictKey),
    () => uniqueMatch(names, candidates, looseKey),
    () => uniqueMatch(names, candidates, sortedKey),
    () => prefixMatch(names, candidates),
    () => uniqueMatch(names, candidates, skeletonKey),
    () => tokenSubsetMatch(names, candidates),
  ];
  for (const pass of passes) {
    const found = pass();
    if (found.length === 1) return { status: 'AUTO', code: found[0] };
    if (found.length > 1) return { status: 'AMBIGUOUS', candidates: found };
  }
  return { status: 'UNMATCHED' };
}

/** Matches a carrier commune against the store communes of its 58-split wilaya. */
export function matchCommune(
  names: Array<string | null | undefined>,
  communesOfWilaya: ReferenceCommune[],
): MatchResult {
  return resolve(
    names.filter((name): name is string => !!name),
    communesOfWilaya.map((commune) => ({ code: commune.code, names: communeNames(commune) })),
  );
}

/**
 * Matches a carrier wilaya to a 58-split wilaya code: by name first, then by
 * its official number (most carriers number wilayas 1..58).
 */
export function matchWilaya(
  wilaya: { externalId: string; name: string; nameAr?: string | null; officialCode?: string | null },
  wilayas58: ReferenceWilaya[],
): MatchResult {
  const byName = resolve(
    [wilaya.name, wilaya.nameAr].filter((name): name is string => !!name),
    wilayas58.map((ref) => ({ code: ref.code, names: [ref.name_fr, ref.name_ar] })),
  );
  if (byName.status === 'AUTO') return byName;

  const number = wilaya.officialCode ?? wilaya.externalId;
  if (/^\d{1,2}$/.test(number)) {
    const code = number.padStart(2, '0');
    if (wilayas58.some((ref) => ref.code === code)) return { status: 'AUTO', code };
  }
  return byName;
}
