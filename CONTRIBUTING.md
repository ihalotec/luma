# Contributing to Luma

Thanks for helping improve Luma. Search the existing issues first, keep each pull request focused, and explain the user-visible behavior you are changing. Use the bug and feature forms for ordinary requests. For a security problem, start with [SECURITY.md](SECURITY.md) rather than posting details publicly.

## Local setup

Use Bun `1.4.5` for the locked install and the default Elysia runtime; the project manifest declares Node `>=22.14.0` for Node-based scripts (CI uses Node 24).

```sh
bun install --frozen-lockfile
bun run dev
```

Keep any real provider keys server-side and outside Git. Do not use real provider credentials or private chat content for tests or issue attachments. For browser verification, the existing test harness starts Luma against synthetic local provider fixtures.

## Verify changes

```sh
bun run lint
bun run build
bun run test
bun run test:bun
```

For browser changes (attachment handling, Activity/Sources, citation mapping, Stop/Retry, chat titles, or Studio UI), run the Chromium E2E suite. Install the same Playwright CLI version used in CI into a temporary directory rather than changing the repository lockfile:

```sh
cli_dir="$(mktemp -d)"
npm install --prefix "$cli_dir" --no-audit --no-fund --no-save --package-lock=false @playwright/cli@0.1.21
export PATH="$cli_dir/node_modules/.bin:$PATH"
playwright-cli install-browser chromium
npm run test:e2e
```

The existing [Luma CI workflow](.github/workflows/luma-streamed-grounding.yml) checks same-repository pull requests targeting `main`; PRs submitted from external forks do not run the job automatically. Include the checks you ran and any limits in the PR. Maintainers can repeat checks on a trusted branch after reviewing external changes.

Reviewers should call out changes to the browser/server message contract, provider compatibility, local history, or source attribution separately. A green synthetic suite does not certify a production deployment or a live model provider.

## Draft release notes

Maintainers can run **Draft release notes** from the canonical `ihalotec/luma` repository on `main` only. Supply the full commit SHA to start collecting changes **after** in `from_commit`. For the first draft, select an existing earlier commit before the work you want included. For later drafts, use the commit of the previous published release (for example, obtain it with `git rev-list -n 1 <previous-tag>`). Check **Create or update an unpublished release draft** explicitly; it is off by default. Review the draft before any separate publication decision. This workflow does not publish a release or create a Git tag.
