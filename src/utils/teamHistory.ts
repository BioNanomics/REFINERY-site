/**
 * Merges a team's awards, robots, and season records into one row per year — what the
 * collapsible "Team History" accordion on a team's page renders one `<details>` per.
 *
 * Framework-free for the same reason as src/utils/teams.ts: the test suite runs on plain
 * Vite with no Astro plugin, so nothing here may import `astro:content` as a value. `TRobot`
 * is generic rather than a concrete type because a robot's `image` field is an Astro-specific
 * `ImageMetadata` at the call site — this file only ever reads `.year` off it. `TImage` is
 * generic for the same reason: a season's own photo is passed through untouched.
 */
import type { EventLevel, TeamAward } from './awards';

export interface SeasonEvent {
  name: string;
  eventLevel: EventLevel;
  source: string;
  /** Registered but not played yet — see the `upcoming` note in content.config.ts. */
  upcoming?: boolean;
  date?: Date;
  dateEnd?: Date;
}

export interface SeasonRecord {
  wins: number;
  losses: number;
  ties: number;
}

export interface TeamSeason<TImage = unknown> {
  year: number;
  events: SeasonEvent[];
  record?: SeasonRecord;
  districtRank?: number;
  districtPoints?: number;
  districtRankSource?: string;
  image?: TImage;
  imageAlt?: string;
}

export interface TeamYear<TRobot, TImage = unknown> {
  year: number;
  awards: TeamAward[];
  robots: TRobot[];
  events: SeasonEvent[];
  record?: SeasonRecord;
  districtRank?: number;
  districtPoints?: number;
  districtRankSource?: string;
  image?: TImage;
  imageAlt?: string;
}

/**
 * One row per year that has ANYTHING on record — an award, a named robot, or season data —
 * newest first. A year with, say, only a robot name and no award still gets a row, so the
 * accordion never silently drops a season a team actually played.
 */
export function groupTeamHistory<TRobot extends { year: number }, TImage = unknown>(
  awards: TeamAward[],
  robots: TRobot[],
  seasons: TeamSeason<TImage>[],
): TeamYear<TRobot, TImage>[] {
  const years = new Map<number, TeamYear<TRobot, TImage>>();
  const bucket = (year: number): TeamYear<TRobot, TImage> => {
    const existing = years.get(year);
    if (existing) return existing;
    const created: TeamYear<TRobot, TImage> = { year, awards: [], robots: [], events: [] };
    years.set(year, created);
    return created;
  };

  for (const award of awards) bucket(award.year).awards.push(award);
  for (const robot of robots) bucket(robot.year).robots.push(robot);
  for (const season of seasons) {
    const entry = bucket(season.year);
    entry.events = season.events;
    entry.record = season.record;
    entry.districtRank = season.districtRank;
    entry.districtPoints = season.districtPoints;
    entry.districtRankSource = season.districtRankSource;
    entry.image = season.image;
    entry.imageAlt = season.imageAlt;
  }

  return [...years.values()].sort((a, b) => b.year - a.year);
}

/** Splits a season's events into those already played and those the team is registered for. */
export function splitSeasonEvents<T extends { upcoming?: boolean }>(events: T[]): { played: T[]; upcoming: T[] } {
  return {
    played: events.filter((event) => !event.upcoming),
    upcoming: events.filter((event) => event.upcoming),
  };
}

/** "12-3-1" — the plain W-L-T shorthand FIRST results pages themselves use. */
export function formatRecord(record: SeasonRecord): string {
  return `${record.wins}-${record.losses}-${record.ties}`;
}

/**
 * FRC labels a season by the single calendar year it plays in ("2026"); FTC spans two
 * ("2024–2025") since its season runs across a school year. `year` is always the LATER of
 * the two — the convention this site already uses everywhere a season is stored (events,
 * awards, robots) and in SEASON_GAMES (games.ts). Note that FIRST's FTC Events and FTCScout
 * both key a season on its STARTING year instead (their "2025" is 2025–2026 DECODE), so a
 * season or award copied from either source needs +1 before it's stored here. This just
 * formats that one stored number back into the two-year label FTC actually publishes
 * seasons under; it doesn't change what's stored.
 */
export function formatSeasonYear(program: 'FRC' | 'FTC', year: number): string {
  return program === 'FTC' ? `${year - 1}–${year}` : String(year);
}
