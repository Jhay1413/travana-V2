// Pure catalogue of real countries / territories sold as travel destinations.
// No DB, no Express. Used by the Import Deal mapper so scraped (or AI-inferred)
// junk such as "Booking" or "Times Square" is never inserted as a country, and
// spelling variants ("United States of America") collapse onto one canonical row.

const MAX_INPUT_LENGTH = 60;

// [canonical display name, ...aliases]. Canonical names match what production
// already stores. Aliases are matched after normalisation (see normaliseKey).
const COUNTRY_ENTRIES: ReadonlyArray<readonly string[]> = [
  ['Afghanistan'],
  ['Albania'],
  ['Algeria'],
  ['Andorra'],
  ['Angola'],
  ['Antigua and Barbuda', 'Antigua'],
  ['Argentina'],
  ['Armenia'],
  ['Australia'],
  ['Austria'],
  ['Azerbaijan'],
  ['Bahamas', 'The Bahamas'],
  ['Bahrain'],
  ['Bangladesh'],
  ['Barbados'],
  ['Belarus'],
  ['Belgium'],
  ['Belize'],
  ['Benin'],
  ['Bhutan'],
  ['Bolivia'],
  ['Bosnia and Herzegovina', 'Bosnia'],
  ['Botswana'],
  ['Brazil'],
  ['Brunei', 'Brunei Darussalam'],
  ['Bulgaria'],
  ['Burkina Faso'],
  ['Burundi'],
  ['Cambodia'],
  ['Cameroon'],
  ['Canada'],
  ['Cape Verde', 'Cabo Verde'],
  ['Central African Republic'],
  ['Chad'],
  ['Chile'],
  ['China', "People's Republic of China"],
  ['Colombia'],
  ['Comoros'],
  ['Congo', 'Republic of the Congo'],
  ['Democratic Republic of the Congo', 'DR Congo', 'DRC'],
  ['Costa Rica'],
  ['Ivory Coast', "Cote d'Ivoire"],
  ['Croatia'],
  ['Cuba'],
  ['Cyprus'],
  ['Czech Republic', 'Czechia'],
  ['Denmark'],
  ['Djibouti'],
  ['Dominica'],
  ['Dominican Republic'],
  ['Ecuador'],
  ['Egypt'],
  ['El Salvador'],
  ['Equatorial Guinea'],
  ['Eritrea'],
  ['Estonia'],
  ['Eswatini', 'Swaziland'],
  ['Ethiopia'],
  ['Fiji'],
  ['Finland'],
  ['France'],
  ['Gabon'],
  ['Gambia', 'The Gambia'],
  ['Georgia'], // knowingly ambiguous with the US state; the country reading wins
  ['Germany'],
  ['Ghana'],
  ['Greece'],
  ['Grenada'],
  ['Guatemala'],
  ['Guinea'],
  ['Guinea-Bissau'],
  ['Guyana'],
  ['Haiti'],
  ['Honduras'],
  ['Hungary'],
  ['Iceland'],
  ['India'],
  ['Indonesia'],
  ['Iran'],
  ['Iraq'],
  ['Ireland', 'Republic of Ireland', 'Eire'],
  ['Israel'],
  ['Italy'],
  ['Jamaica'],
  ['Japan'],
  ['Jordan'],
  ['Kazakhstan'],
  ['Kenya'],
  ['Kiribati'],
  ['Kosovo'],
  ['Kuwait'],
  ['Kyrgyzstan'],
  ['Laos'],
  ['Latvia'],
  ['Lebanon'],
  ['Lesotho'],
  ['Liberia'],
  ['Libya'],
  ['Liechtenstein'],
  ['Lithuania'],
  ['Luxembourg'],
  ['Madagascar'],
  ['Malawi'],
  ['Malaysia'],
  ['Maldives', 'Maldive', 'The Maldives'],
  ['Mali'],
  ['Malta'],
  ['Marshall Islands'],
  ['Mauritania'],
  ['Mauritius'],
  ['Mexico'],
  ['Micronesia'],
  ['Moldova'],
  ['Monaco'],
  ['Mongolia'],
  ['Montenegro'],
  ['Morocco'],
  ['Mozambique'],
  ['Myanmar', 'Burma'],
  ['Namibia'],
  ['Nauru'],
  ['Nepal'],
  ['Netherlands', 'The Netherlands', 'Holland'],
  ['New Zealand'],
  ['Nicaragua'],
  ['Niger'],
  ['Nigeria'],
  ['North Korea'],
  ['North Macedonia'],
  ['Norway'],
  ['Oman'],
  ['Pakistan'],
  ['Palau'],
  ['Palestine'],
  ['Panama'],
  ['Papua New Guinea'],
  ['Paraguay'],
  ['Peru'],
  ['Philippines', 'The Philippines'],
  ['Poland'],
  ['Portugal'],
  ['Qatar'],
  ['Romania'],
  ['Russia', 'Russian Federation'],
  ['Rwanda'],
  ['St Kitts and Nevis', 'St Kitts'],
  ['St Lucia'],
  ['St Vincent and the Grenadines', 'St Vincent'],
  ['Samoa'],
  ['San Marino'],
  ['Sao Tome and Principe'],
  ['Saudi Arabia'],
  ['Senegal'],
  ['Serbia'],
  ['Seychelles'],
  ['Sierra Leone'],
  ['Singapore'],
  ['Slovakia'],
  ['Slovenia'],
  ['Solomon Islands'],
  ['Somalia'],
  ['South Africa'],
  ['South Korea', 'Korea', 'Republic of Korea'],
  ['South Sudan'],
  ['Spain'],
  ['Sri Lanka'],
  ['Sudan'],
  ['Suriname'],
  ['Sweden'],
  ['Switzerland'],
  ['Syria'],
  ['Taiwan'],
  ['Tajikistan'],
  ['Tanzania'],
  ['Thailand'],
  ['Timor-Leste', 'East Timor'],
  ['Togo'],
  ['Tonga'],
  ['Trinidad and Tobago', 'Trinidad'],
  ['Tunisia'],
  ['Turkey', 'Turkiye'],
  ['Turkmenistan'],
  ['Tuvalu'],
  ['Uganda'],
  ['Ukraine'],
  ['United Arab Emirates', 'UAE'],
  ['United Kingdom', 'UK', 'Great Britain', 'Britain', 'England', 'Scotland', 'Wales', 'Northern Ireland'],
  ['USA', 'US', 'United States', 'United States of America', 'America'],
  ['Uruguay'],
  ['Uzbekistan'],
  ['Vanuatu'],
  ['Vatican City', 'Vatican'],
  ['Venezuela'],
  ['Vietnam', 'Viet Nam'],
  ['Yemen'],
  ['Zambia'],
  ['Zimbabwe'],
  // Commonly sold territories
  ['Jersey'],
  ['Guernsey'],
  ['Isle of Man'],
  ['Gibraltar'],
  ['Puerto Rico'],
  ['Aruba'],
  ['Curacao'],
  ['Bermuda'],
  ['Cayman Islands', 'Cayman'],
  ['Turks and Caicos', 'Turks and Caicos Islands'],
  ['British Virgin Islands', 'BVI'],
  ['US Virgin Islands', 'United States Virgin Islands'],
  ['Hong Kong'],
  ['Macau', 'Macao'],
  ['Greenland'],
  ['Faroe Islands', 'Faroes'],
  ['French Polynesia'],
  ['Guadeloupe'],
  ['Martinique'],
  ['Reunion', 'La Reunion'],
  ['St Maarten', 'Sint Maarten', 'St Martin'],
  ['Anguilla'],
  ['Montserrat'],
];

// Well-known non-country places scrapers put in the country slot. Unambiguous only.
const REGION_ENTRIES: ReadonlyArray<readonly [string, string]> = [
  ['Balearics', 'Spain'],
  ['Balearic Islands', 'Spain'],
  ['Canary Islands', 'Spain'],
  ['Canaries', 'Spain'],
  ['Algarve', 'Portugal'],
  ['Madeira', 'Portugal'],
  ['Dubai', 'United Arab Emirates'],
  ['Abu Dhabi', 'United Arab Emirates'],
  ['Monte Carlo', 'Monaco'],
  ['Crete', 'Greece'],
  ['Greek Islands', 'Greece'],
  ['Sicily', 'Italy'],
  ['Sardinia', 'Italy'],
  ['Bali', 'Indonesia'],
  ['Zanzibar', 'Tanzania'],
];

export interface ResolvedCountry {
  canonical: string;
  // Canonical name first, then its aliases (to find legacy rows stored under an alias).
  lookupNames: string[];
  via: 'exact' | 'alias' | 'region';
}

// Lower-case, strip diacritics and surrounding quotes, drop a trailing bracketed
// suffix ("Spain (Mainland)"), drop periods, hyphens -> spaces, "&" -> "and",
// leading "saint " -> "st ", collapse whitespace, strip trailing punctuation.
function normaliseKey(raw: string): string {
  const key = raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .trim()
    .replace(/^["']+|["']+$/g, '')
    .replace(/\s*[([][^)\]]*[)\]]\s*$/, '')
    .replace(/&/g, ' and ')
    .replace(/\./g, '')
    .replace(/-/g, ' ')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[,;:!?\s]+$/g, '')
    .trim();
  return key.replace(/^saint /, 'st ');
}

interface CountryRecord {
  canonical: string;
  aliases: string[];
}

const CANONICAL_BY_KEY = new Map<string, CountryRecord>();
const ALIAS_BY_KEY = new Map<string, CountryRecord>();
const RECORD_BY_CANONICAL = new Map<string, CountryRecord>();
const REGION_BY_KEY = new Map<string, string>();

for (const [canonical, ...aliases] of COUNTRY_ENTRIES) {
  const record: CountryRecord = { canonical, aliases };
  RECORD_BY_CANONICAL.set(canonical, record);
  CANONICAL_BY_KEY.set(normaliseKey(canonical), record);
  for (const alias of aliases) {
    const key = normaliseKey(alias);
    if (!CANONICAL_BY_KEY.has(key)) ALIAS_BY_KEY.set(key, record);
  }
}
for (const [region, country] of REGION_ENTRIES) REGION_BY_KEY.set(normaliseKey(region), country);

// Data-quality audit used by tests: any key that appears twice (canonical,
// alias or region) is a collision that would silently shadow another entry.
export function auditCatalogueKeys(): string[] {
  const seen = new Map<string, string>();
  const problems: string[] = [];
  const add = (key: string, owner: string) => {
    const prev = seen.get(key);
    if (prev !== undefined) problems.push(`"${key}" used by both ${prev} and ${owner}`);
    else seen.set(key, owner);
  };
  for (const [canonical, ...aliases] of COUNTRY_ENTRIES) {
    add(normaliseKey(canonical), `canonical ${canonical}`);
    for (const alias of aliases) add(normaliseKey(alias), `alias ${alias} of ${canonical}`);
  }
  for (const [region] of REGION_ENTRIES) add(normaliseKey(region), `region ${region}`);
  for (const [, country] of REGION_ENTRIES) {
    if (!RECORD_BY_CANONICAL.has(country)) problems.push(`region target "${country}" is not a country`);
  }
  return problems;
}

// canonical first, then the input as typed (when different), then the other
// aliases. Region text is never a lookup name: a stored "Canary Islands" row
// must not be matched.
function buildLookupNames(record: CountryRecord, typed: string | null): string[] {
  const names: string[] = [];
  const seen = new Set<string>();
  for (const n of [record.canonical, typed, ...record.aliases]) {
    if (!n) continue;
    const k = n.trim().toLowerCase();
    if (!k || seen.has(k)) continue;
    seen.add(k);
    names.push(n.trim());
  }
  return names;
}

// Returns null for anything not recognised. Exact table lookups only: no
// fuzzy or substring matching.
export function resolveCountryName(raw: string): ResolvedCountry | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_INPUT_LENGTH) return null;
  const key = normaliseKey(trimmed);
  if (!key) return null;

  const exact = CANONICAL_BY_KEY.get(key);
  if (exact) return { canonical: exact.canonical, lookupNames: buildLookupNames(exact, trimmed), via: 'exact' };

  const alias = ALIAS_BY_KEY.get(key);
  if (alias) return { canonical: alias.canonical, lookupNames: buildLookupNames(alias, trimmed), via: 'alias' };

  const regionCountry = REGION_BY_KEY.get(key);
  if (regionCountry) {
    const record = RECORD_BY_CANONICAL.get(regionCountry);
    if (record) return { canonical: record.canonical, lookupNames: buildLookupNames(record, null), via: 'region' };
  }
  return null;
}
