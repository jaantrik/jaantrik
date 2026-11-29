# Jaantrik

Monorepo for [jaantrik.dev](https://jaantrik.dev): web apps and games now, native apps later.

Want to help? Read the [contributing guide](CONTRIBUTING.md).

## Layout

| Path                    | What it is                                                              |
| ----------------------- | ----------------------------------------------------------------------- |
| `apps/site`             | The `jaantrik.dev` homepage, `robots.txt` and sitemap index             |
| `apps/wheel-of-nothing` | Wheel of Nothing: static pages plus the room Worker and Durable Object  |
| `packages/room-kit`     | Room codes, tokens, Origin/Turnstile checks, rate limits, alarm helpers |
| `packages/tsconfig`     | Shared strict TypeScript presets                                        |

## Getting started

Requires Node 24 (see `.nvmrc`) and pnpm (version pinned in `package.json`).

```bash
pnpm install                            # also installs the git hooks
pnpm --filter @jaantrik/site dev        # run one app
```

| Command                             | Does                                |
| ----------------------------------- | ----------------------------------- |
| `pnpm build`                        | Build everything                    |
| `pnpm test`                         | Run tests                           |
| `pnpm typecheck`                    | Type-check packages and root config |
| `pnpm lint` / `pnpm lint:fix`       | Oxlint, including type-aware rules  |
| `pnpm format` / `pnpm format:check` | Oxfmt                               |

## Conventions

- **TypeScript only**, in strict mode. Extend a preset from `@jaantrik/tsconfig`.
- **Commits** follow [Conventional Commits](https://www.conventionalcommits.org), with the app or package as scope: `feat(site): add footer`. A git hook and CI enforce this.
- **Dependencies** are declared by the package that imports them. Shared versions live in the catalog in `pnpm-workspace.yaml`. Internal packages use `workspace:*`.
- **Secrets** never go in git. Use ignored `.env` or `.dev.vars` files and commit `.example` templates.

### Wheel of Nothing rooms locally

```bash
cp apps/wheel-of-nothing/.dev.vars.example apps/wheel-of-nothing/.dev.vars
pnpm --filter @jaantrik/wheel-of-nothing build      # static pages into dist/
pnpm --filter @jaantrik/wheel-of-nothing dev:worker # wrangler dev on :8787
```

`.dev.vars` allows localhost origins and `ALLOW_SPEED=1` (faster timers for rehearsals; deployed Workers refuse any speed). Turnstile uses Cloudflare's always-pass test keys: send `{"turnstileToken": "XXXX.DUMMY.TOKEN.XXXX"}` to `POST /games/wheel-of-nothing/api/rooms`. Browser tests: `pnpm --filter @jaantrik/wheel-of-nothing test:e2e` runs against `next dev` and a mock room server; `test:e2e:worker` runs against `wrangler dev` (needs `.dev.vars`). Both use the installed Chrome; set `PW_CHANNEL=chromium` to use Playwright's. To work on the screens without a Worker, run `dev:mock`.

`PUZZLES_FILE` points the bundle at another deck; `REQUIRE_PRIVATE_CONTENT=true` makes a missing, invalid or short (< 100) deck fail.

## Adding an app

Create `apps/<name>`, named `@jaantrik/<name>`. Turborepo and CI pick it up through these scripts:

| Script              | Purpose                                      |
| ------------------- | -------------------------------------------- |
| `dev`, `build`      | Local development and production build       |
| `test`, `typecheck` | Run in CI and before every deploy            |
| `deploy`            | Production deploy, usually `wrangler deploy` |
| `deploy:preview`    | `node ../../scripts/deploy-preview.ts`       |
| `delete:preview`    | `node ../../scripts/delete-preview.ts`       |

Each app is its own Cloudflare Worker, served under a path:

- Route `jaantrik.dev/<area>/<app>` and `jaantrik.dev/<area>/<app>/*` to it.
- Set the framework's base path to match, and use `https://jaantrik.dev/...` canonical URLs.
- Add its sitemap to `apps/site/public/sitemap.xml`.
- Send `X-Robots-Tag: noindex` on `workers.dev` and preview hostnames.
- All paths share one origin, including cookies and storage. Namespace storage keys, and use a subdomain for anything with sensitive logins or third-party code.

## CI and deployment

| Workflow      | Runs on                | Does                                                              |
| ------------- | ---------------------- | ----------------------------------------------------------------- |
| `ci.yml`      | Pull requests          | Dependencies, commits, format, lint, types, tests, build          |
| `preview.yml` | Pull requests          | Preview of affected apps on every push; deleted on merge or close |
| `deploy.yml`  | Push to `main`, manual | Production deploy of affected apps; a manual run deploys all      |

`main` is protected by a repository ruleset. Changes arrive through pull requests, merged by rebase, once `checks` and the preview `deploy` job pass on a branch that is up to date with `main`.

If a production deploy fails, run `deploy.yml` manually: the next push only considers its own changes.

Automated review:

- **CodeRabbit** comments on pull requests (`.coderabbit.yaml`). It is advisory.
- **CodeQL** scans code through GitHub's default setup, configured in the repository settings.
- **Dependabot** opens grouped update pull requests monthly. They get no preview, since they can't read secrets.

Repository secrets: `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`.

Each pull request gets previews at `https://pr-<number>-<worker>.<subdomain>.workers.dev`, updated on every push and deleted when it is merged or closed. A comment on the pull request lists the links.

### Domain

`apps/site` owns the `jaantrik.dev` custom domain. The previous `jaantrik-coming-soon` Worker remains as a fallback: reassign the domain to it in the Cloudflare dashboard if needed.

## License

Copyright © 2026 Soham Mondal.

| Code            | License                                                                      |
| --------------- | ---------------------------------------------------------------------------- |
| `packages/*`    | [MIT](packages/tsconfig/LICENSE), as stated in each package's `LICENSE` file |
| Everything else | [GNU AGPL v3.0 only](LICENSE)                                                |

A new package under `packages/` needs its own MIT `LICENSE` file and `"license": "MIT"`; a new app needs `"license": "AGPL-3.0-only"`.

Names and logos are not covered: see [TRADEMARKS.md](TRADEMARKS.md).
