# Wheel of Nothing

A party word game for a shared screen. The host opens a room on a TV or laptop, teams join on their phones, then spin the wheel, guess letters and solve the puzzle.

Pages are a static Next.js export. One Cloudflare Worker serves them and the room API, and each room is a Durable Object that talks to every device over WebSockets.

## Run it

From the repository root, after `pnpm install`:

```bash
cd apps/wheel-of-nothing
cp .dev.vars.example .dev.vars
pnpm build        # static pages into dist/
pnpm dev:worker   # wrangler dev on :8787
```

Open <http://localhost:8787/games/wheel-of-nothing/host/>, create a game and join it from another tab or window.

`dev:worker` serves the built pages, so run `pnpm build` again after changing a screen. To work on the screens with live reload and no Worker, run `pnpm dev:mock` instead.

`.dev.vars` allows localhost origins and `ALLOW_SPEED=1` (faster game timers; deployed Workers refuse any speed). Turnstile uses Cloudflare's always-pass test keys, which need network access.

Production uses a real Turnstile widget. [`deploy.yml`](../../.github/workflows/deploy.yml) builds its public site key into the pages as `NEXT_PUBLIC_TURNSTILE_SITE_KEY`; the matching secret is set once on the Worker with `wrangler secret put TURNSTILE_SECRET_KEY`. Local runs and previews keep the test keys.

## Rehearsal

Bot teams play full games against your local Worker while a referee checks every state the room sends: no leaked letters or hints, correct scoring and turn order, no stalls. It exits with an error on any violation. Start `pnpm dev:worker` first.

### Watch it on the host screen

1. Open the host screen and create a game.
2. In another terminal, run `pnpm rehearsal --code <ROOM CODE>`, using the code on that screen.
3. Press **Start** on the host screen once the bots have joined, and **Play Again** between games.

The game runs at real speed. Bots take 5 seats unless you set `--teams`; use fewer to leave seats for your own phones or tabs. A room holds 8 teams.

### Run it headless

```bash
pnpm rehearsal                       # one game, 5 teams, timers 20x faster
pnpm rehearsal --games 8 --teams 8
```

| Option      | Meaning                                               | Default                 |
| ----------- | ----------------------------------------------------- | ----------------------- |
| `--games N` | Games to play back to back                            | 1                       |
| `--teams N` | Bot teams, 1 to 8                                     | 5                       |
| `--speed N` | Divide game timers by N, up to 90 (not with `--code`) | 20                      |
| `--code C`  | Join a room opened on a host screen                   | create and host one     |
| `--url URL` | Where the Worker runs                                 | `http://localhost:8787` |

Bots work out answers from the sample puzzles, so the Worker must be using them (no `PUZZLES_FILE`). Don't edit files under `src/` during a run: `wrangler dev` reloads and drops the connections.

## Tests

| Command                | Covers                                                                       |
| ---------------------- | ---------------------------------------------------------------------------- |
| `pnpm test`            | Engine, client, referee and configuration, plus rooms in the Workers runtime |
| `pnpm typecheck`       | Pages, Worker and tests                                                      |
| `pnpm test:e2e`        | Browser tests against `next dev` and a mock room server                      |
| `pnpm test:e2e:worker` | A full game in browsers against `wrangler dev` (needs `.dev.vars`)           |

Browser tests use the installed Chrome. Set `PW_CHANNEL=chromium` to use Playwright's.

Each run writes an HTML report, with a trace, screenshot and screen recordings (one per host or phone window) for every failure. `E2E_VIDEO=on pnpm test:e2e` records passing tests too. Recording needs Playwright's ffmpeg, which these commands install. Open it with `pnpm exec playwright show-report playwright-report/mock` (or `playwright-report/worker`).

To open a report from CI, copy the two commands from the run's summary page or annotation. They need the [GitHub CLI](https://cli.github.com).

Without the CLI, download `e2e-reports` from the pull request's browser test comment (or the bottom of the run's summary page), unzip it, and run from the repository root, with `worker` for the other target. Use a full path, because pnpm runs the command inside the app folder:

```bash
pnpm --filter "./apps/wheel-of-nothing" exec playwright show-report "<full path of unzipped folder>/wheel-of-nothing/playwright-report/mock"
```

**Be careful:** comments, summaries and annotations are produced by the pull request's own code, and anything you run has your local access. Compare commands with this README on `main`, and treat reports from authors you don't know as untrusted.

Pull requests that affect this app run both targets in the `e2e` job of `ci.yml`. The run's summary page shows the totals and any failed or flaky tests; the `e2e-reports` artifact holds the HTML reports for 14 days.

## Analytics

Only the live site is counted; local runs, previews and forks aren't.

- **Page visits:** Cloudflare Web Analytics, on the landing, rules and privacy pages only, loaded by `src/client/analytics.ts`. The host and phone screens run no outside analytics code; keep links to them as plain `<a>`, so they load a fresh page. `e2e/analytics.spec.ts` (Worker target) checks this. The token is public. To use your own, replace it there and `SITE_URL` in `src/app/site.ts`.
- **Game events:** `room_created`, `game_started` and `game_finished`, written by the Worker to the Workers Analytics Engine dataset `wheel_of_nothing_events` (`src/worker/stats.ts`). `index1` is the event, `double1` the teams and `double2` the rounds played. No room codes, names or IP addresses are stored.

Count the last 7 days with an API token that has the `Account Analytics: Read` permission:

```bash
curl "https://api.cloudflare.com/client/v4/accounts/$CLOUDFLARE_ACCOUNT_ID/analytics_engine/sql" \
  --header "Authorization: Bearer $CLOUDFLARE_ANALYTICS_TOKEN" \
  --data "SELECT index1 AS event, SUM(_sample_interval) AS total
          FROM wheel_of_nothing_events
          WHERE timestamp > NOW() - INTERVAL '7' DAY
          GROUP BY event"
```

## Error logs

The Worker writes to Workers Logs (dashboard: the Worker's Observability tab). Uncaught exceptions are logged by the runtime, and `src/worker/log.ts` adds failures that would otherwise be silent. Log only fixed codes and error class names: never room codes, tokens, nicknames, guesses or IP addresses. Invocation logs are off because request URLs carry room codes. There is no browser error reporting yet (see the [roadmap](ROADMAP.md)).

## Layout

| Path                           | What it is                                                 |
| ------------------------------ | ---------------------------------------------------------- |
| `src/app`                      | Pages                                                      |
| `src/components`, `src/client` | Host and phone screens, room connection                    |
| `src/engine`                   | Game rules: pure, with no I/O or timers                    |
| `src/protocol`                 | Messages and public state shared by browser and Worker     |
| `src/worker`                   | Worker entry and the room Durable Object                   |
| `src/content`                  | Sample puzzles and their validator (never in page bundles) |
| `scripts`                      | Build helpers, mock server and rehearsal                   |

Room codes, tokens, origin checks and rate limits come from [`packages/room-kit`](../../packages/room-kit).

## Production

Publishing a release of this app deploys it to `jaantrik.dev/games/wheel-of-nothing` (see [releases](../../CONTRIBUTING.md#releases)). Before the first one, the owner sets up:

1. A private `jaantrik/content` repository with `wheel-of-nothing/puzzles.json`, at least 100 puzzles.
2. A read-only deploy key on that repository.
3. A GitHub environment named `production` on this repository, limited to `main`, with the private half of the key as its secret `CONTENT_DEPLOY_KEY`. Don't add it as a repository secret: pull request workflows could read it.

The deploy fails without them. The Worker also needs `TURNSTILE_SECRET_KEY` as a secret (`wrangler secret put`; it survives deploys), and Analytics Engine enabled on the Cloudflare account. Until the secret is set, no game can be created.

Deploys, retries and rollbacks fetch the current `main` of the content repository, not the deck as it was at the release, so a rollback ships the old code with today's deck.

## Puzzles

The repository ships sample puzzles only. `PUZZLES_FILE` points the Worker at another deck, a JSON array of `{category, phrase, hint}`; `REQUIRE_PRIVATE_CONTENT=true` makes a missing, invalid or short (under 100 entries) deck fail the build.
