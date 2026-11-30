/**
 * Ecotrack commune spellings the name matcher cannot resolve, found on the
 * Anderson instance (Nov 2026). Ecotrack companies share the platform's
 * commune list, so this applies to all of them. Key: `<wilaya id>|<nom>`
 * (the adapter's commune id) -> store commune code. Kept with the adapter,
 * never in the store's reference files.
 */
export const ECOTRACK_COMMUNE_OVERRIDES: Record<string, string> = {
  '3|El Haouaita': '0323', // El Haouita
  '5|Azil Abedelkader': '0515', // Abdelkader Azil
  '6|Dra El Caid': '0645', // Draa El Kaïd
  '6|Taourit Ighil': '0604', // Taourirt Ighil
  '8|Mechraa H.boumediene': '0809', // Mechraa Houari Boumediène
  '15|Ouadhias': '1536', // Ouadhia
  '16|Douira': '1654', // Douéra
  '18|Kouas': '1814', // Kaous
  '18|Ziama Mansouria': '1804', // Ziamah Mansouriah
  '21|El Arrouch': '2116', // El Harrouch
  '21|Emjez Edchich': '2120', // Emdjez Edchich
  '24|Bouhamra Ahmed': '2431', // Boumahra Ahmed
  '24|Sidi Sandel': '2407', // Aïn Sandel (only "Sandel" in Guelma)
  '25|Messaoud Boujeriou': '2511', // Messaoud Boudjeriou
  '26|Chabounia': '2638', // Chahbounia
  '26|Tletat Ed Douair': '2645', // Eddouair
  '28|Khettouti Sed El Jir': '2832', // Khetouti Sed El Djir
  '29|Makhda': '2915', // Makdha
  '38|Tamellalet': '3819', // Tamalaht
  '41|Quillen': '4119', // Ouillen
  '43|Derrahi Bousselah': '4320', // Derradji Bousselah
};
