// ISO 3166-1 alpha-2 country list, named by the browser (Intl.DisplayNames): no data file to
// maintain. Codes that are not countries (EU, UN, Eurozone, private-use…) are excluded.
const NOT_COUNTRIES = new Set([
  'EU',
  'EZ',
  'UN',
  'QO',
  'XA',
  'XB',
  'ZZ',
  'AC',
  'CP',
  'DG',
  'EA',
  'IC',
  'TA',
]);

let cache;

/** @returns {Array<{ code: string, name: string }>} sorted by name */
export function countryOptions(locale = 'en') {
  if (cache) return cache;
  const names = new Intl.DisplayNames([locale], { type: 'region', fallback: 'none' });
  const list = [];
  for (let a = 65; a <= 90; a += 1) {
    for (let b = 65; b <= 90; b += 1) {
      const code = String.fromCharCode(a, b);
      if (NOT_COUNTRIES.has(code)) continue;
      const name = names.of(code);
      if (name && name !== code) list.push({ code, name });
    }
  }
  cache = list.sort((x, y) => x.name.localeCompare(y.name, locale));
  return cache;
}

export const countryName = (code) => countryOptions().find((c) => c.code === code)?.name ?? code;
