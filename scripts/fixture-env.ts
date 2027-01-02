// Only propagate OS and test settings to offline replays. In particular,
// provider credentials and live database URLs must not reach a fixture.
const allowed = new Set([
  'PATH',
  'PATHEXT',
  'HOME',
  'USERPROFILE',
  'SYSTEMROOT',
  'WINDIR',
  'TEMP',
  'TMP',
  'TMPDIR',
  'APPDATA',
  'LOCALAPPDATA',
  'LANG',
  'LC_ALL',
  'TZ',
  'CI',
  'NODE_ENV',
  'NODE_NO_WARNINGS',
  'HF_HUB_OFFLINE',
]);
export function fixtureEnv(): NodeJS.ProcessEnv {
  return Object.fromEntries(
    Object.entries(process.env).filter(([key]) => allowed.has(key.toUpperCase())),
  );
}
