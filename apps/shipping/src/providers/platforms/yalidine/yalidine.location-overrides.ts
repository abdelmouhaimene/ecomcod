/**
 * Yalidine communes whose spelling the name matcher cannot resolve on its
 * own, found during the first live sync (Nov 2026). Yalidine commune id ->
 * store commune code. Kept here, not in the store's reference files.
 */
export const YALIDINE_COMMUNE_OVERRIDES: Record<string, string> = {
  '1539': '1539', // Aït Aïssa Mimoun = Djebel Aïssa Mimoun
  '1641': '1641', // H'raoua = Heraoua
  '1912': '1922', // Aït Wertilan = Beni Ourtilane
  '2409': '2421', // Bordj Sabath = Bordj Sabat
  '2655': '2626', // Sidi Naamanez = Sidi Naamane
  '2707': '2731', // Blad Touahria = Touahria
  // The reference data lists "Aïn Fras" as an alias of Aïn Farès (2924), but
  // Aïn Fras is its own commune (2925, "Aïn Frass").
  '2901': '2924', // Aïn Fares
  '2904': '2925', // Aïn Fras
};
