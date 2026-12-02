# Jaantrik

[![Latest site release](https://img.shields.io/github/v/release/jaantrik/jaantrik?filter=site-v*&label=release)](https://github.com/jaantrik/jaantrik/releases?q=site-v)
[![Latest wheel-of-nothing release](https://img.shields.io/github/v/release/jaantrik/jaantrik?filter=wheel-of-nothing-v*&label=release)](https://github.com/jaantrik/jaantrik/releases?q=wheel-of-nothing-v)
[![License: AGPL-3.0 apps, MIT packages](https://img.shields.io/badge/license-AGPL--3.0_apps_%7C_MIT_packages-blue)](#license)

Monorepo for [jaantrik.dev](https://jaantrik.dev): web apps and games now, native apps later.

Want to help? Read the [contributing guide](CONTRIBUTING.md).

## Layout

| Path                    | What it is                                                              |
| ----------------------- | ----------------------------------------------------------------------- |
| `apps/site`             | The `jaantrik.dev` homepage, `robots.txt` and sitemap index             |
| `apps/wheel-of-nothing` | [Wheel of Nothing](apps/wheel-of-nothing/README.md), a party word game  |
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

| Workflow      | Runs on                    | Does                                                              |
| ------------- | -------------------------- | ----------------------------------------------------------------- |
| `ci.yml`      | Pull requests              | Dependencies, commits, format, lint, types, tests, build, e2e     |
| `preview.yml` | Pull requests              | Preview of affected apps on every push; deleted on merge or close |
| `release.yml` | Push to `main`             | Release pull requests; tags, releases and deploys released apps   |
| `hotfix.yml`  | Manual                     | Releases and deploys chosen commits on top of an earlier release  |
| `deploy.yml`  | Called by releases, manual | Production deploy of one app's release tag                        |

`main` is protected by a repository ruleset. Changes arrive through pull requests, merged by rebase, once `checks`, `e2e` and the preview `deploy` job pass on a branch that is up to date with `main`.

The `e2e` job runs the `test:e2e` and `test:e2e:worker` scripts of affected apps. It reports in a pull request comment and on the run's summary page, and uploads the `playwright-report/` folders as the `e2e-reports` artifact.

Merging to `main` doesn't deploy. Merging an app's release pull request ships that app: see [releases](CONTRIBUTING.md#releases). Only apps with a `deploy` script reach production. Without one, releases and hotfixes are still published, and the deploy job warns that nothing was deployed.

### Hotfix

To ship a fix without the rest of `main`, merge it into `main` as usual, then run:

```bash
gh workflow run hotfix.yml -f app=apps/wheel-of-nothing -f commits="<sha> <sha>"
```

Use the commit SHAs as they appear on `main`. The workflow applies them to the app's latest release, runs its build, tests and type checks, publishes a release such as `wheel-of-nothing-v0.2.0+hotfix.1` and deploys it. There is nothing to merge back, and `package.json` and the changelog keep their versions.

- It also ships changes that open no release, such as dependency updates or changes only in `packages/`.
- If the commits conflict, the run fails and prints the commands to resolve them on a `release/*` branch.
- After a rollback, add `-f base=<tag that is live>`, or the fix goes on top of the release you rolled back.

### Rollback and retry

Deploy any release tag of an app. Use an earlier tag to roll back, or the same tag to retry a failed deploy:

```bash
gh release list
gh workflow run deploy.yml -f app=apps/wheel-of-nothing -f ref=wheel-of-nothing-v0.1.0
```

A rollback restores code, not Durable Object data, so check that the older code can read what is stored. It lasts until the next release or hotfix, so fix or revert the bad change on `main` first.

Automated review:

- **CodeRabbit** comments on pull requests (`.coderabbit.yaml`). It is advisory.
- **CodeQL** scans code through GitHub's default setup, configured in the repository settings.
- **Dependabot** opens grouped update pull requests monthly. They get no preview, since they can't read secrets.

Repository secrets: `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` and `RELEASE_APP_PRIVATE_KEY`. Variable: `RELEASE_APP_CLIENT_ID`, for the GitHub App that opens release pull requests.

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
