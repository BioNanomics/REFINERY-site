import { defineCollection, reference, z } from 'astro:content';
import { glob } from 'astro/loaders';
import { NEWS_CATEGORY_SLUGS } from './utils/news-categories';
import { AWARD_TYPE_KEYS, EVENT_LEVELS } from './utils/awards';

// A story can belong to more than one category. Frontmatter accepts any of:
//   category: teams
//   category: partnerships, teams        (bare YAML scalar, split on commas)
//   category: [partnerships, teams]      (explicit YAML list)
// All three normalize to an array, deduped, with order preserved — the first
// entry is the story's primary category.
//
// The allowed values come from src/utils/news-categories.ts — add new categories
// there, not here.
const newsCategory = z.enum(NEWS_CATEGORY_SLUGS);
const newsCategories = z.preprocess(
  (value) => {
    const list = typeof value === 'string' ? value.split(',') : value;
    if (!Array.isArray(list)) return list;
    const trimmed = list.map((entry) => (typeof entry === 'string' ? entry.trim() : entry));
    return [...new Set(trimmed)];
  },
  z.array(newsCategory).nonempty(),
);

const news = defineCollection({
  loader: glob({ pattern: '**/*.{md,mdx}', base: './src/content/news' }),
  schema: ({ image }) =>
    z.object({
      title: z.string(),
      summary: z.string().max(280),
      // Overrides `summary` for the <meta name="description"> and the Article schema on a
      // detail page. `summary` is sized for a news card (280 is a comfortable blurb), but
      // search results cut off near 160 — so a summary long enough to read well on the grid
      // gets visibly truncated in the SERP. Optional: entries whose summary is already short
      // need nothing, and the 25 curated external entries have no detail page at all.
      metaDescription: z.string().max(160).optional(),
      pubDate: z.coerce.date(),
      author: z.string().default('The REFINERY'),
      // Only meaningful for a first-party post (no sourceUrl): its Article JSON-LD types
      // `author` from this, since "The REFINERY" and a staffer's byline aren't the same
      // schema.org type. Curated external entries never reach that builder, so this is a
      // no-op for them regardless of what's set. Defaults to 'organization' to match the
      // one first-party entry that exists today without needing a frontmatter change.
      authorType: z.enum(['organization', 'person']).default('organization'),
      heroImage: image().optional(),
      heroImageAlt: z.string().optional(),
      category: newsCategories,
      teamRefs: z.array(z.string()).default([]),
      // External curated stories link straight to the original publisher
      // instead of getting an internal detail page.
      sourceUrl: z.string().url().optional(),
      sourceName: z.string().optional(),
      // The publisher's own share thumbnail (its og:image), loaded straight from their CDN
      // rather than downloaded into src/assets/ — an exception to the download-never-hotlink
      // rule in docs/placeholder-images.md, which is about photography we display as our
      // own. This is the same preview a link unfurl shows, next to a visible "via
      // {sourceName}" credit. `npm run news:thumbnails` finds these; review each before
      // committing, since some publishers' og:image is only a logo or stock art.
      //
      // No alt field: NewsCard renders it as decorative (alt=""). The card's title already
      // names the story inside the same link, and a description we wrote could go stale if
      // the publisher swaps the image behind this URL.
      sourceImage: z.string().url().startsWith('https://').optional(),
      draft: z.boolean().default(false),
    })
    // heroImage/heroImageAlt are two independently-optional fields, not the single optional
    // GROUP pattern `banner` uses above — this is the hole that comment warns about, closed
    // without reshaping frontmatter: a hero photo with no alt text fails the build instead of
    // silently rendering alt="" (see NewsCard.astro/ArticleLayout.astro's `?? ''` fallback).
    .superRefine((data, ctx) => {
      if (data.heroImage && !data.heroImageAlt) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['heroImageAlt'],
          message: 'heroImageAlt is required whenever heroImage is set.',
        });
      }
      if (data.sourceImage && !data.sourceUrl) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['sourceImage'],
          message: 'sourceImage is only for curated external stories: set sourceUrl, or use heroImage.',
        });
      }
    }),
});

const teams = defineCollection({
  loader: glob({ pattern: '**/*.{md,mdx}', base: './src/content/teams' }),
  schema: ({ image }) =>
    z.object({
      number: z.string(),
      name: z.string(),
      program: z.enum(['FRC', 'FTC']),
      // The team's parent organization — a school for most teams, but also 4-H clubs,
      // nonprofits, libraries, and other community groups.
      organization: z.string(),
      community: z.string(),
      // Where this team's pin lands on the service-area map (About page). Geocoded from
      // `organization` + `community` against OpenStreetMap Nominatim — not derived
      // automatically at build time, so it's absent rather than wrong for a team that hasn't
      // been geocoded yet, and ServiceAreaMap.astro simply skips a team with no location.
      location: z.object({ lat: z.number(), lng: z.number() }).optional(),
      logo: image().optional(),
      // Describes the logo's actual imagery for screen readers — falls back to "{name} logo"
      // wherever it's unset, so it's optional rather than required alongside `logo`.
      logoAlt: z.string().optional(),
      description: z.string(),
      highlight: z.string().optional(),
      links: z.array(z.object({ label: z.string(), url: z.string().url() })).default([]),

      // The exact label this team's donation "fund" carries in the org's shared Zeffy
      // donation form's dropdown — e.g. "1501 - T.H.R.U.S.T." — verbatim from Zeffy's own
      // form_getFormFunds API, not derived from `name`/`number`. Zeffy's fund names dropped
      // their "FRC Team"/"FTC Team" prefix after FIRST's request that partner sites never
      // display those abbreviations (see src/utils/first.ts) — the site's own DonateButton
      // and FirstText still expand FRC/FTC defensively if a value ever carries one again.
      // Zeffy's embed has no supported way to pre-select a fund from a URL or postMessage
      // (confirmed against their production JS, which reads only `?amount=` from the query
      // string), so a team's detail page instead shows a Donate button plus this exact
      // string as a hint for which dropdown option to pick. Three East Noble teams
      // (8103/8431/8432) share one combined fund and so share this same value. Absent for a
      // team with no fund set up yet (e.g. a brand-new team) — the Donate button simply
      // doesn't render for those.
      zeffyFundName: z.string().optional(),

      // Hides the Donate card even when `zeffyFundName` is set, without deleting that
      // value — e.g. a team's fund is temporarily paused, or its window this season has
      // closed. Distinct from omitting `zeffyFundName`: that means "no fund exists yet";
      // this means "a fund exists but donations are off for now." The Get Involved card
      // expands to fill the row either way — see the grid in src/pages/teams/[slug].astro.
      hideDonation: z.boolean().default(false),
      socials: z
        .object({
          instagram: z.string().url().optional(),
          facebook: z.string().url().optional(),
          twitter: z.string().url().optional(),
          tiktok: z.string().url().optional(),
          youtube: z.string().url().optional(),
          flickr: z.string().url().optional(),
          github: z.string().url().optional(),
          linkedin: z.string().url().optional(),
          tumblr: z.string().url().optional(),
          website: z.string().url().optional(),
        })
        .optional(),
      featured: z.boolean().default(false),
      newTeam: z.boolean().default(false),

      // Search-facing copy. `description` is sized for a card blurb and several entries run
      // past the ~160 characters a search result shows, so a long one gets visibly cut off.
      // Optional: an entry whose description is already short needs nothing. Mirrors the
      // same field on the news collection above.
      metaDescription: z.string().max(160).optional(),

      // A single optional GROUP rather than three loose optional keys, so zod can make
      // `alt` and `credit` mandatory GIVEN an image — which a flat optional set cannot
      // express. The news collection's heroImage/heroImageAlt pair has exactly that hole,
      // and a masthead this large silently shipping alt="" is worse than a card thumbnail
      // doing it. Same shape argument as `venueAddress` on the events collection below.
      //
      // `credit` is required, not optional: The REFINERY's permission to use FIRST Indiana's
      // photography is conditional on attribution near the image (see
      // docs/placeholder-images.md), and a team- or REFINERY-shot photo should say so too.
      // Download into src/assets/teams/ — never hotlink Flickr.
      banner: z
        .object({
          image: image(),
          alt: z.string(),
          credit: z.object({ text: z.string(), url: z.string().url().optional() }),
          // The band shows the photo at its own aspect ratio down to a floor of 5:3 (see
          // TeamMasthead.astro), centering on the source photo by default. A photo shot at
          // 5:3 or wider, with its subject already centered, needs nothing here. A photo
          // taller than that (a group shot is the common case: subjects run nearly its full
          // height) gets clamped to the floor and cropped, and centering isn't always right
          // for it — this overrides where that crop centers. Any valid CSS `object-position`
          // value (e.g. "center 20%", "center bottom"); passed through unvalidated, so
          // preview it before committing.
          focalPoint: z.string().optional(),
          // For the rare banner that already carries the team's logo baked into the image
          // itself (a pit banner graphic, say, rather than event photography) — set so
          // TeamMasthead skips its own logo plaque instead of showing the mark twice.
          // `logo` above stays populated regardless: it still feeds the page's schema.org
          // metadata, which has nothing to do with what the masthead renders on top of it.
          logoInBanner: z.boolean().optional(),
        })
        .optional(),

      // FIRST's own term, and the field The Blue Alliance / FTC Events / FTCScout publish —
      // which is where these values come from. Deliberately not "foundingYear": a 4-H club
      // or a school may predate its robotics team by decades, so rookie year is the only
      // claim the sources actually support. The upper bound floats with the clock so next
      // season's rookies validate without a code change.
      rookieYear: z
        .number()
        .int()
        .gte(1992)
        .lte(new Date().getFullYear() + 1)
        .optional(),

      // An award is a public factual claim about someone else's team, so `source` is
      // REQUIRED — the same standard as the sourcing comments already in every team body,
      // and the same instinct as src/utils/schema.ts's "absent beats wrong".
      //
      // `typeKey` and `eventLevel` come from src/utils/awards.ts, which is the source of
      // truth for both vocabularies — add an award type there, not here. That file also
      // explains why classification never reads `name`: FIRST renamed the Chairman's Award
      // to the FIRST Impact Award for 2023, and both wordings appear in real records.
      //
      // `banner` is an explicit override of src/utils/banners.ts, not the normal path. It
      // requires `bannerNote` saying where the correction came from, so an unsourced banner
      // claim can never reach a page.
      awards: z
        .array(
          z.object({
            name: z.string(),
            typeKey: z.enum(AWARD_TYPE_KEYS),
            year: z.number().int().gte(1992),
            event: z.string(),
            eventLevel: z.enum(EVENT_LEVELS),
            // For a judged award this is a rank (1st/2nd/3rd). For Winner/Finalist it is the
            // team's SEAT on the alliance and has no display meaning. Recording which one it
            // means is what stops "3rd place Winner" ever reaching a page.
            placement: z.number().int().positive().optional(),
            placementMeaning: z.enum(['rank', 'alliance-seat']).optional(),
            source: z.string().url(),
            banner: z.boolean().optional(),
            bannerNote: z.string().optional(),
          })
          .superRefine((award, ctx) => {
            if (award.banner !== undefined && !award.bannerNote) {
              ctx.addIssue({
                code: z.ZodIssueCode.custom,
                path: ['bannerNote'],
                message:
                  'Overriding banner eligibility requires bannerNote explaining the source of the correction.',
              });
            }
            if (award.placement !== undefined && !award.placementMeaning) {
              ctx.addIssue({
                code: z.ZodIssueCode.custom,
                path: ['placementMeaning'],
                message:
                  "placement is ambiguous on its own: set placementMeaning to 'rank' for a judged award or 'alliance-seat' for Winner/Finalist.",
              });
            }
          }),
        )
        .default([]),

      // Entry ids via reference(), NOT team numbers. Astro resolves these at build, so a
      // typo fails the build instead of rendering a dead link — and a number would reopen
      // the cross-program ambiguity the URL slug closed. (news.teamRefs stays on numbers for
      // a different reason: a story may name a team with no entry at all, which is harmless
      // there and unacceptable here.)
      //
      // Authoring one side is enough — relatedTeamsFor() in src/utils/teams.ts unions a
      // team's list with everyone who lists it, so a half-declared pairing is impossible.
      relatedTeams: z.array(reference('teams')).default([]),

      // One entry per season the team has a robot worth naming. `year` rather than a
      // free-text season so the list sorts.
      robots: z
        .array(
          z.object({
            name: z.string(),
            year: z.number().int().gte(1992),
            // The season's official game name/mark lives once in src/utils/games.ts —
            // keyed by the team's own `program` plus this `year` — rather than repeated
            // (and risking drift) across every team that played it. This just opts a
            // specific robot into showing whatever that shared directory has on file for
            // its year; a team whose robot predates the directory being populated for that
            // season, or one that deliberately shouldn't show it, simply leaves this false.
            showGame: z.boolean().default(false),
            description: z.string().max(280).optional(),
            image: image().optional(),
            imageAlt: z.string().optional(),
          })
          // Same hole as news.heroImage/heroImageAlt above, closed the same way: a robot
          // photo with no alt text fails the build instead of TeamHistoryYears.astro
          // silently rendering alt="" for both the thumbnail and the lightbox image.
          .superRefine((robot, ctx) => {
            if (robot.image && !robot.imageAlt) {
              ctx.addIssue({
                code: z.ZodIssueCode.custom,
                path: ['imageAlt'],
                message: 'imageAlt is required whenever image is set.',
              });
            }
          }),
        )
        .default([]),

      // One entry per season with event participation on record — separate from `awards`
      // and `robots` because it's a different claim: not "the team won X" or "the team named
      // its robot Y" but "the team showed up and played." `events` is every event attended
      // that year, award-winning or not, so a season with only a district win in the awards
      // array can still show the two events that produced no award. `record` is this site's
      // own sum of that season's QUALIFICATION match results across every event in `events`
      // — deliberately not a per-event figure, since TBA/FTCScout already show those, and not
      // scoped to say so in the type: playoff results are wins/losses on their own alliance,
      // which is what `awards`' WINNER/FINALIST entries already represent, so folding them in
      // here would double-count the same result two different ways.
      seasons: z
        .array(
          z
            .object({
              year: z.number().int().gte(1992),
              events: z
                .array(
                  z
                    .object({
                      name: z.string(),
                      eventLevel: z.enum(EVENT_LEVELS),
                      source: z.string().url(),
                      // A registered event the team hasn't played yet. It renders under its
                      // own "Upcoming" heading with its date and is left out of the season's
                      // event count; `record` covers played events only. When the event has
                      // been played, drop `upcoming` (and keep or drop the dates) and add its
                      // qualification matches to `record`. `date` is required so the page can
                      // say when, and so a stale flag shows "results pending" once the date
                      // has passed instead of still calling a finished event upcoming.
                      upcoming: z.boolean().default(false),
                      date: z.coerce.date().optional(),
                      dateEnd: z.coerce.date().optional(),
                    })
                    .superRefine((event, ctx) => {
                      if (event.upcoming && !event.date) {
                        ctx.addIssue({
                          code: z.ZodIssueCode.custom,
                          path: ['date'],
                          message: 'An upcoming event needs its date.',
                        });
                      }
                    }),
                )
                .default([]),
              record: z
                .object({
                  wins: z.number().int().nonnegative(),
                  losses: z.number().int().nonnegative(),
                  ties: z.number().int().nonnegative(),
                })
                .optional(),
              // FRC-only: a team's standing within its district that season, from points
              // earned across its district events — what determines district championship
              // qualification. Unlike `record`, this isn't derivable by summing the already-
              // sourced `events` entries, so it carries its own citation requirement below,
              // same reasoning as an award's `source`.
              districtRank: z.number().int().positive().optional(),
              districtPoints: z.number().int().nonnegative().optional(),
              districtRankSource: z.string().url().optional(),
              // A photo of the team from that season (a group or award shot). A photo of the
              // robot belongs on its `robots` entry instead.
              image: image().optional(),
              imageAlt: z.string().optional(),
            })
            .superRefine((season, ctx) => {
              if (season.image && !season.imageAlt) {
                ctx.addIssue({
                  code: z.ZodIssueCode.custom,
                  path: ['imageAlt'],
                  message: 'imageAlt is required whenever image is set.',
                });
              }
              if (season.districtRank !== undefined && !season.districtRankSource) {
                ctx.addIssue({
                  code: z.ZodIssueCode.custom,
                  path: ['districtRankSource'],
                  message: 'districtRank requires districtRankSource citing where it was published.',
                });
              }
            }),
        )
        .default([]),

      draft: z.boolean().default(false),
    }),
});

const audienceEnum = z.enum(['students', 'mentors', 'teams', 'volunteers', 'public']);

const programs = defineCollection({
  loader: glob({ pattern: '**/*.{md,mdx}', base: './src/content/programs' }),
  schema: () =>
    z.object({
      title: z.string(),
      summary: z.string(),
      audience: z.array(audienceEnum).default([]),
      draft: z.boolean().default(false),
    }),
});

const events = defineCollection({
  loader: glob({ pattern: '**/*.{md,mdx}', base: './src/content/events' }),
  schema: ({ image }) =>
    z.object({
      title: z.string(),
      // A short, punchy hook for promotional placements like the homepage banner, where the
      // plain-spoken `summary` alone doesn't sell the event. Optional — the banner simply
      // leads with the summary when it's unset.
      tagline: z.string().optional(),
      summary: z.string(),
      dateStart: z.coerce.date(),
      dateEnd: z.coerce.date().optional(),
      // Local wall-clock times at the venue, 24-hour "HH:MM". Optional: an event with no
      // published hours leaves these off and its Event schema stays date-only rather than
      // inventing a time. Only feed the structured data; say the hours in the body copy.
      startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use 24-hour HH:MM').optional(),
      endTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use 24-hour HH:MM').optional(),
      // Display name of the venue, shown on the card and the detail page.
      location: z.string(),
      // Structured street address for the venue. Optional, but Google requires a full
      // address under Event.location before it will consider an event for rich results, so
      // an event without this gets no Event schema at all — see src/utils/schema.ts.
      // `location` above supplies the venue name, so it is deliberately not repeated here.
      venueAddress: z
        .object({
          streetAddress: z.string(),
          addressLocality: z.string(),
          addressRegion: z.string(),
          postalCode: z.string(),
        })
        .optional(),
      audience: z.array(audienceEnum).default([]),
      featured: z.boolean().default(false),
      registrationUrl: z.string().url().optional(),
      // Set true for a free event. Left undefined when admission terms aren't known — the
      // detail page then says nothing about cost and the Event schema omits `offers`, rather
      // than either of them guessing. See src/utils/schema.ts.
      isFree: z.boolean().optional(),
      // The call to action beside `registrationUrl`. An event pitched at spectators still
      // needs a way for teams, volunteers, and exhibitors to find their sign-up, so the
      // page can frame that link for them instead of a bare "Register" that reads as if
      // the public needs to sign up too. Both fall back to the plain Register button.
      registrationLabel: z.string().optional(),
      registrationNote: z.string().optional(),
      // Organizations that put the event on alongside The REFINERY. Shown in their own
      // "Co-hosted with" section above the sponsors, in listed order: a co-host shares the
      // work of running the event, which a sponsor's financial support doesn't. Most
      // co-hosts have no logo to use, so they render as a text link (or plain text with no
      // `url`); add a `logo` (in src/assets/events/<event-id>/cohosts/) when one exists.
      coHosts: z
        .array(
          z.object({
            name: z.string(),
            url: z.string().url().optional(),
            logo: image().optional(),
            // Describes the logo's imagery for screen readers; falls back to `name`.
            logoAlt: z.string().optional(),
            logoHeight: z.number().int().positive().optional(),
          }),
        )
        .default([]),
      // Event-specific sponsors, separate from the org-wide `partners` collection: a
      // business that sponsors one event isn't a REFINERY partner. Listed in display
      // order. `tier` is free text ("Presenting Sponsor", "Candy Sponsor") and groups the
      // logos under a heading in the order each tier first appears; untiered sponsors
      // share one unheaded group. Logos go in src/assets/events/<event-id>/sponsors/.
      sponsors: z
        .array(
          z.object({
            name: z.string(),
            logo: image(),
            // Describes the logo's imagery for screen readers; falls back to `name`.
            logoAlt: z.string().optional(),
            // Same override as partners.logoHeight, for a logo that reads too big or small
            // at the shared height.
            logoHeight: z.number().int().positive().optional(),
            url: z.string().url().optional(),
            tier: z.string().optional(),
          }),
        )
        .default([]),
      // Shows the sponsor section, with a "sponsors coming soon" line, before any sponsor
      // has signed on. Sponsorship sign-up itself lives on the event's registration site.
      seekingSponsors: z.boolean().default(false),
      // Header photo, shown full width under the title and used as the social share card.
      // Same alt-text rule as news.heroImage. `heroCredit` renders as a visible caption:
      // required in practice for FIRST Indiana Flickr photos (see docs/placeholder-images.md),
      // optional here because a REFINERY-shot photo may not need one.
      heroImage: image().optional(),
      heroImageAlt: z.string().optional(),
      heroCredit: z.object({ text: z.string(), url: z.string().url().optional() }).optional(),
      draft: z.boolean().default(false),
    })
    .superRefine((data, ctx) => {
      if (data.heroImage && !data.heroImageAlt) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['heroImageAlt'],
          message: 'heroImageAlt is required whenever heroImage is set.',
        });
      }
    }),
});

const partners = defineCollection({
  loader: glob({ pattern: '**/*.{md,mdx}', base: './src/content/partners' }),
  schema: ({ image }) =>
    z.object({
      name: z.string(),
      logo: image(),
      // Describes the logo's actual imagery for screen readers — falls back to the partner's
      // bare name wherever it's unset, so it's optional rather than required alongside `logo`.
      logoAlt: z.string().optional(),
      // Every partner logo renders at the same shared height by default; this overrides it
      // for the rare logo (e.g. one with almost no built-in padding) that reads noticeably
      // larger or smaller than the rest at that height.
      logoHeight: z.number().int().positive().optional(),
      url: z.string().url().optional(),
      description: z.string().optional(),
      draft: z.boolean().default(false),
    }),
});

const people = defineCollection({
  loader: glob({ pattern: '**/*.{md,mdx}', base: './src/content/people' }),
  schema: ({ image }) =>
    z.object({
      name: z.string(),
      role: z.string(),
      photo: image().optional(),
      bio: z.string().optional(),
      quote: z.string().optional(),
      // A bare URL for one person, or one {name, url} per person when a single entry
      // covers more than one (a founding couple sharing a card). PeopleBios normalizes
      // both to an array, so existing single-URL entries need no change.
      linkedin: z
        .union([
          z.string().url(),
          z.array(z.object({ name: z.string(), url: z.string().url() })).nonempty(),
        ])
        .optional(),
      order: z.number().default(0),
      featured: z.boolean().default(false),
      // Marks an entry as a founder of The REFINERY, which the homepage's Organization schema
      // reads to fill its `founder` property. Deliberately explicit rather than inferred from
      // `role` or `order`: role is display copy that can be reworded, and order is display
      // position, so neither is a safe stand-in for "this person founded the organization".
      founder: z.boolean().default(false),
      draft: z.boolean().default(false),
    }),
});

export const collections = { news, teams, programs, events, partners, people };
