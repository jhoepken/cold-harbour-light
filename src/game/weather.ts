/** Visual sea/sky preset for the harbour view (rolled per Storm Shift). */
export interface Weather {
  id: string;
  name: string;
  /** Sky gradient top → horizon. */
  sky: [string, string, string];
  /** Sea gradient horizon → foreground. */
  sea: [string, string, string];
  /** Fog density 0..1. */
  fog: number;
  /** Rain/snow density multiplier (0 = none). */
  precipitation: number;
  /** Snowflakes instead of rain streaks. */
  snow: boolean;
  /** Wave height multiplier. */
  waves: number;
  /** Lighthouse beam brightness multiplier. */
  beam: number;
  /** Extra rocks in mid-channel. */
  narrows: boolean;
  /** Drifting ice floes. */
  ice: boolean;
}

/** The normal watch (non-shift) look. */
export const HARBOUR: Weather = {
  id: 'harbour',
  name: 'Cold Harbour',
  sky: ['#050b12', '#0c1b29', '#152938'],
  sea: ['#0c1d2b', '#07131e', '#040a10'],
  fog: 0,
  precipitation: 1,
  snow: false,
  waves: 1,
  beam: 1,
  narrows: false,
  ice: false,
};

export const BIOMES: readonly Weather[] = [
  {
    id: 'fog_bank',
    name: 'Dense Fog Bank',
    sky: ['#1a2530', '#24333f', '#2f3f4b'],
    sea: ['#1a2a36', '#111d27', '#0a131b'],
    fog: 0.55,
    precipitation: 0.3,
    snow: false,
    waves: 0.6,
    beam: 1.4,
    narrows: false,
    ice: false,
  },
  {
    id: 'midnight_squall',
    name: 'Midnight Squall',
    sky: ['#020408', '#060c14', '#0b1622'],
    sea: ['#08131d', '#040b12', '#020509'],
    fog: 0.1,
    precipitation: 2.2,
    snow: false,
    waves: 1.8,
    beam: 0.9,
    narrows: false,
    ice: false,
  },
  {
    id: 'rocky_narrows',
    name: 'Rocky Narrows',
    sky: ['#070c10', '#111c24', '#1c2a33'],
    sea: ['#0e1e27', '#08141c', '#040a0f'],
    fog: 0.15,
    precipitation: 0.8,
    snow: false,
    waves: 1.2,
    beam: 1,
    narrows: true,
    ice: false,
  },
  {
    id: 'arctic_ice',
    name: 'Arctic Pack Ice',
    sky: ['#0d1824', '#1f3346', '#3a5368'],
    sea: ['#16303f', '#0e2230', '#07141d'],
    fog: 0.2,
    precipitation: 0.7,
    snow: true,
    waves: 0.5,
    beam: 1.1,
    narrows: false,
    ice: true,
  },
];
