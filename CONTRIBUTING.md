# Contributing

Thanks for helping. This guide covers what to send, how to check it and what you agree to. Everyone taking part follows the [code of conduct](CODE_OF_CONDUCT.md).

## What to send

| You want to                      | Do this                                           |
| -------------------------------- | ------------------------------------------------- |
| Fix a bug or make a small change | Open a pull request                               |
| Add a feature or a new game      | Open an issue first and agree the approach        |
| Suggest puzzles                  | Add them to the game's sample puzzles             |
| Report a security problem        | Follow the [security policy](SECURITY.md) instead |

Puzzles used on the live site are kept privately. Never post them here.

Large pull requests that nobody discussed may be closed.

## Set up

You need Node 24 (see `.nvmrc`) and pnpm (version pinned in `package.json`). No accounts or secrets are needed for local development.

```bash
git clone https://github.com/<your-username>/jaantrik.git
cd jaantrik
pnpm install
pnpm --filter @jaantrik/site dev
```

## Before you open a pull request

```bash
pnpm format
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

- Keep each pull request small and about one thing.
- Write commits as [Conventional Commits](https://www.conventionalcommits.org), scoped to the app or package: `fix(site): correct footer link`. Pull requests are merged by rebase, so every commit lands as written.
- Run your change yourself. For anything visible, attach a screenshot or short video.
- Add or update tests when behaviour changes.
- Bring your branch up to date with `main`.
- Follow the repository [conventions](README.md#conventions).

### AI-assisted code

It's welcome. You're responsible for it: understand every line, test it yourself and be ready to explain it. Pull requests that look generated and untested will be closed.

## What happens next

Automated checks run on your pull request. For first-time and other outside contributors, a maintainer approves the run before it starts. Preview deployments aren't created for pull requests from forks.

A maintainer then reviews the change. This is a small project, so replies may take a while.

## Releases

[release-please](https://github.com/googleapis/release-please) keeps a release pull request open for each app with unreleased features or fixes. Merging a change to `main` doesn't deploy it. A maintainer merges the release pull request when the batch is ready, which tags the app, publishes a GitHub release and deploys the app to production if it has a `deploy` script. Don't edit versions or changelogs by hand.

## License and contributor agreement

Code in `packages/` is [MIT](packages/tsconfig/LICENSE) licensed. Everything else is [AGPL-3.0-only](LICENSE). Names and logos are covered by [TRADEMARKS.md](TRADEMARKS.md).

Before a pull request can be merged, you must accept the [contributor license agreement](CLA.md) by ticking its box in the pull request description. You keep the copyright in your work. The agreement also lets the maintainer license it under other terms, including commercial ones.
