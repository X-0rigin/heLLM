const db = require('../db');

// IANA timezone names come from the browser; only names Postgres knows are used.
// Resolves the name, 'UTC' when absent, or null when invalid.
const TZ_SHAPE = /^[A-Za-z][A-Za-z0-9_+\-]*(\/[A-Za-z0-9_+\-]+){0,2}$/;

// Browsers (ICU) still report these superseded names, for example Chrome in
// India sends Asia/Calcutta, but newer Postgres builds (18 in production) no
// longer ship them. Each maps to its current IANA name. The list is every name
// in Intl.supportedValuesOf('timeZone') that production Postgres rejected.
const LEGACY_ZONES = {
  'Africa/Asmera':        'Africa/Asmara',
  'America/Buenos_Aires': 'America/Argentina/Buenos_Aires',
  'America/Catamarca':    'America/Argentina/Catamarca',
  'America/Cordoba':      'America/Argentina/Cordoba',
  'America/Godthab':      'America/Nuuk',
  'America/Indianapolis': 'America/Indiana/Indianapolis',
  'America/Jujuy':        'America/Argentina/Jujuy',
  'America/Louisville':   'America/Kentucky/Louisville',
  'America/Mendoza':      'America/Argentina/Mendoza',
  'Asia/Calcutta':        'Asia/Kolkata',
  'Asia/Katmandu':        'Asia/Kathmandu',
  'Asia/Rangoon':         'Asia/Yangon',
  'Asia/Saigon':          'Asia/Ho_Chi_Minh',
  'Atlantic/Faeroe':      'Atlantic/Faroe',
  'Europe/Kiev':          'Europe/Kyiv',
  'Pacific/Enderbury':    'Pacific/Kanton',
  'Pacific/Ponape':       'Pacific/Pohnpei',
  'Pacific/Truk':         'Pacific/Chuuk',
};

async function resolveTimezone(raw) {
  if (raw === undefined || raw === '') return 'UTC';
  if (typeof raw !== 'string' || raw.length > 64 || !TZ_SHAPE.test(raw)) return null;
  const name = LEGACY_ZONES[raw] ?? raw;
  const { rows } = await db.query('SELECT 1 FROM pg_timezone_names WHERE name = $1', [name]);
  return rows.length ? name : null;
}

module.exports = { resolveTimezone, LEGACY_ZONES };
