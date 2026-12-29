# AGENTS.md — apinasaari-slack-suite

Canonical instructions for AI coding agents (Antigravity, Claude Code, Codex, etc.) working in this repository.

## Project Overview

`apinasaari-slack-suite` is a single Cloudflare Worker (modular monolith) powering scheduled Slack bots and slash commands for the `#apinasaari` Slack workspace, running on Cloudflare's free tier.

- **Runtime:** TypeScript (strict, extending `@tsconfig/strictest`), Hono v5, Zod v4, Pino v10, Drizzle ORM on Cloudflare D1, native Temporal API (`src/lib/time.ts`).
- **Cloudflare tooling:** `cf` CLI v1.x with typed `cloudflare.config.ts`, Vite 8 (`@cloudflare/vite-plugin`), and Vitest 5 (`@cloudflare/vitest-plugin`).
- **Environments:** Always suffixed with `-dev` and `-prod` (`apinasaari-slack-suite-dev`, `apinasaari-slack-suite-prod`), each with its own D1 database, Slack App, and explicit per-bot channel IDs.

## Coding Style & Enforcement

- **Object-oriented + arrow-function style** is enforced via `biome.json` and `.fallowrc.json`:
  - Prefer classes (`BaseScheduledJob`, `BaseSlashCommand`, `JobRunner`, `SlackClient`, `SlackRequestVerifier`, `ScheduleMatcher`, `WorkerApp`) for stateful/domain components, clients, and formatters.
  - Inside class modules, keep helper logic on the class as `private` (or `private static`) methods — **never** declare module-private standalone helper functions in a file that defines a class (enforced via Biome GritQL plugin `biome-plugins/no-private-helpers-in-class-files.grit`).
  - Prefer early returns and explicit `if` statements over ternary expressions, especially for multi-line or complex conditions.
  - Use **Pino** (`createLogger` from `src/lib/logger.ts`) for structured logging and native **Temporal** utilities (`src/lib/time.ts`) for all date/time handling.
  - **Defensive & explicit configuration:** Never silently fall back to default values when configuration or required inputs are missing—fail loudly via Zod validation or explicit constructor/runtime guards.
  - One class per file (`noExcessiveClassesPerFile`).
  - Explicit `public` / `protected` / `private` modifiers and `readonly` class properties (`useConsistentMemberAccessibility`, `useReadonlyClassProperties`).
  - Use arrow functions (`const fn = (...) => { ... }`) instead of `function` declarations/expressions (`useConsistentFunctionStyle`, `useArrowFunction`). Prefer explicit block bodies `{ return ...; }` unless the arrow function is very short and fits cleanly on one line.
  - Prefer `interface` for object shapes (`useConsistentTypeDefinitions`) and property-style function signatures in interfaces (`useConsistentMethodSignatures`).
  - Respect architectural module boundaries defined in `.fallowrc.json` (no circular imports; lower layers like `lib`/`config`/`db`/`slack` must never import higher layers like `jobs`/`commands`/`app`).
  - **Testing & co-location:** Unit tests MUST live right next to the source file they test using the `*.spec.ts` suffix (e.g., `src/slack/client.ts` → `src/slack/client.spec.ts`), enforced by `tests/unit-test-colocation.test.ts`. Reserve `tests/*.test.ts` strictly for cross-cutting/end-to-end integration tests, repo policy tests, and shared fixtures/setup.

## Free-Tier Constraints to Respect

- **Workers Free:** 10 ms CPU time & 50 outbound subrequests per invocation; no headless browser; no automatic cron retries.
- **Cron Triggers:** Account limit is 5 total across all Workers. Keep **1 hourly Cron Trigger per Worker** (`0 * * * *`, 2 of 5 used across `dev` + `prod`) driving the internal `Europe/Helsinki` `ScheduleMatcher`.
- **Idempotency & cold start:** Scheduled jobs must be idempotent state-differs and support `ctx.seed` (persisting current items without posting to Slack on initial bootstrap).
- **Database modularity:** Keep `src/db/schema.ts` limited to cross-cutting infrastructure tables (`job_runs`). Each bot or stateful command owns its own prefixed tables in its own module (`src/jobs/<bot>/schema.ts` or `src/commands/<cmd>/schema.ts`), re-exported from `src/db/schema.ts`.
- **Channel routing (`CHANNELS` JSON binding):** In `dev`, `CHANNELS.default` may be used with optional per-bot overrides. In `prod`, `default` is forbidden and every bot must have an explicit channel ID.

## User-Facing Copy Guidelines

- **Language:** Write all bot-authored user-facing texts (slash command replies, help/usage text, error messages, file upload comments) in **Finnish**. Content fetched from external sources (e.g., game titles, descriptions, store metadata) may remain in its original language.
- **Tone:** Polite, helpful, and professional.
- **Punctuation & visual restraint:** Avoid exclamation marks (`!`) and avoid emojis in message copy.

## Commands

```bash
pnpm install              # Install dependencies (enforces pnpm 12 supply-chain rules)
pnpm run dev              # Local Cloudflare Workers dev server via `cf dev`
pnpm run typecheck        # TypeScript 7 check (`tsc --noEmit`)
pnpm run lint             # Biome lint & format check
pnpm run lint:fix         # Biome autofix
pnpm run dead-code        # Fallow dead code, duplication, complexity & boundary check
pnpm run test             # Vitest inside local workerd/Miniflare via @cloudflare/vitest-plugin
pnpm run check            # Full local gate (typecheck + lint + dead-code + test)
pnpm run build:dev        # Build dev Worker bundle
pnpm run build:prod       # Build prod Worker bundle
pnpm run db:generate      # Generate Drizzle SQL migrations into migrations/
```

> **Warning (`cf d1 migrations apply`):** Unlike legacy Wrangler, `cf d1 migrations apply <DATABASE_UUID>` targets **remote by default**. Always pass `--local` when applying migrations locally.

## Adding a New Scheduled Bot

1. Add its channel key to `EnvironmentSettings["channels"]` in `cloudflare.config.ts` and `envSchema` in `src/config/env.ts` + `JobChannelKey` in `src/jobs/types.ts`.
2. Create `src/jobs/<bot>/schema.ts` (if stateful) with `<bot>_*` table names, re-export it from `src/db/schema.ts`, and run `pnpm run db:generate`.
3. Create `src/jobs/<bot>/job.ts` extending `BaseScheduledJob` and validate external API responses with `zod`.
4. Register the job in `createDefaultJobRegistry()` in `src/jobs/registry.ts`.
5. Add co-located unit tests (`src/jobs/<bot>/<file>.spec.ts`) using mocked fixture payloads (never depend on live external APIs in CI).

## Adding a New Slash Command

1. Create `src/commands/<name>-command.ts` extending `BaseSlashCommand`.
2. Register it in `createDefaultCommandRegistry()` in `src/commands/registry.ts`.
3. Update `slack/manifest.dev.yaml` and `slack/manifest.prod.yaml` if adding a new top-level command (umbrella `/si <subcommand>` requires no manifest change).
4. For slow operations (>2s), return an immediate ack and use `ctx.waitUntil(ctx.slack.respondToUrl(...))`.

## Git & Workflow Conventions

- **Trunk-based development:** Short-lived branches off `main`, squash-merged via PR.
- **Conventional Commits:** Enforced locally via Lefthook + commitlint and in CI via semantic PR title check (`feat:`, `fix:`, `chore:`, `ci:`, `refactor:`, `test:`, `docs:`).
- **Exact dependency pinning:** `pnpm-workspace.yaml` sets `saveExact: true`, `savePrefix: ""`, 24h `minimumReleaseAge`, `blockExoticSubdeps`, and `strictDepBuilds` (pnpm 12 ignores non-auth settings in `.npmrc`). Always pass `-E` when running `pnpm add` and verify `package.json` has no range prefixes (`^`, `~`, `*`, `>`, `<`).
- Always run `pnpm run check`, `pnpm run build:dev`, and `pnpm run build:prod` before finishing a task.
