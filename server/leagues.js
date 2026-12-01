// Leagues available from ESPN's public scoreboard API.
// `query` adds extra params (NCAA needs a group filter or it only returns ranked games).
export const LEAGUES = {
  nfl:   { label: 'NFL',   sport: 'football',   path: 'football/nfl' },
  ncaaf: { label: 'NCAAF', sport: 'football',   path: 'football/college-football', query: 'groups=80&limit=300' },
  nba:   { label: 'NBA',   sport: 'basketball', path: 'basketball/nba' },
  wnba:  { label: 'WNBA',  sport: 'basketball', path: 'basketball/wnba' },
  ncaab: { label: 'NCAAB', sport: 'basketball', path: 'basketball/mens-college-basketball', query: 'groups=50&limit=300' },
  mlb:   { label: 'MLB',   sport: 'baseball',   path: 'baseball/mlb' },
  nhl:   { label: 'NHL',   sport: 'hockey',     path: 'hockey/nhl' },
  mls:   { label: 'MLS',   sport: 'soccer',     path: 'soccer/usa.1' },
  epl:   { label: 'EPL',   sport: 'soccer',     path: 'soccer/eng.1' },
};

// Common US channels, shown in the GUI even before any game data loads.
export const COMMON_CHANNELS = [
  'ABC', 'CBS', 'FOX', 'NBC', 'ESPN', 'ESPN2', 'ESPNU', 'ESPN+', 'TNT', 'TBS', 'truTV',
  'FS1', 'NFL Network', 'NBA TV', 'MLB Network', 'NHL Network', 'Peacock', 'Prime Video',
  'Netflix', 'CBSSN', 'Big Ten Network', 'SEC Network', 'ACC Network', 'Max',
];

// ESPN is inconsistent about casing ("Fox" vs "FOX"); fold to one canonical spelling.
const CANONICAL = new Map(COMMON_CHANNELS.map((c) => [c.toLowerCase(), c]));
CANONICAL.set('fox', 'FOX');
CANONICAL.set('nfl net', 'NFL Network');
CANONICAL.set('nhl net', 'NHL Network');
CANONICAL.set('btn', 'Big Ten Network');
CANONICAL.set('secn', 'SEC Network');
CANONICAL.set('accn', 'ACC Network');
CANONICAL.set('amazon prime video', 'Prime Video');

export function canonicalChannel(name) {
  const trimmed = String(name || '').trim();
  return CANONICAL.get(trimmed.toLowerCase()) || trimmed;
}
