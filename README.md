# apinasaari-slack-suite

Cloudflare Workers Slack bot suite for `#apinasaari` (scheduled bots and extensible slash commands).

## Stack

- **Runtime:** TypeScript 7, Hono 5, Zod 4, Pino 10, Drizzle ORM + Cloudflare D1, native Temporal API
- **Cloudflare:** `cf` CLI v1 (`cloudflare.config.ts`), Vite 8 (`@cloudflare/vite-plugin`), Vitest 5 (`@cloudflare/vitest-plugin`)
- **Quality:** pnpm 12 (supply-chain hardened, exact pins), Biome 2, Fallow 4, Lefthook + Commitlint, GitHub Actions

## Local Development

```bash
cp .dev.vars.example .dev.vars
pnpm install
pnpm run dev
```

Run the full verification suite:

```bash
pnpm run check
pnpm run build:dev
pnpm run build:prod
```

Apply Drizzle migrations to your **local** D1 simulation (`--local` is required because `cf d1 migrations apply` targets remote by default):

```bash
pnpm exec cf d1 migrations apply 21d807ba-8cd2-4b75-8c79-87b09fc86f3c --local --mode dev
```

Trigger a job manually in local/dev (append `?seed=true` on first run to populate state without posting):

```bash
curl -X POST "http://localhost:8787/dev/jobs/gamepass?seed=true" \
  -H "Authorization: Bearer local-dev-secret-token"
```

## One-Time Provisioning Checklist

### 1. Cloudflare D1 Databases & Resource Tagging

Create separate `dev` and `prod` D1 databases (EU jurisdiction for Finland) and paste their UUIDs into `cloudflare.config.ts`:

```bash
pnpm exec cf auth login
pnpm exec cf d1 create --name apinasaari-slack-suite-db-dev --jurisdiction eu
pnpm exec cf d1 create --name apinasaari-slack-suite-db-prod --jurisdiction eu
```

Group all Workers and D1 databases under a single project tag via Cloudflare Resource Tagging (`Manage Account → Resource Tagging`):

```bash
pnpm exec cf tags account-resources update --body '{"resource_type":"d1_database","resource_id":"<DEV_D1_UUID>","tags":{"project":"apinasaari-slack-suite","environment":"dev","managed_by":"github-actions"}}'
pnpm exec cf tags account-resources update --body '{"resource_type":"d1_database","resource_id":"<PROD_D1_UUID>","tags":{"project":"apinasaari-slack-suite","environment":"prod","managed_by":"github-actions"}}'
```

_(Note: `.github/workflows/deploy.yml` also re-applies these tags to both the Worker and its D1 database on every deploy.)_

### 2. Cloudflare Account API Token (for GitHub Actions)

Cloudflare does not yet support native inbound GitHub Actions OIDC federation, so CI deploys authenticate using a least-privilege **Account API Token** (Account Owned Token, required for Resource Tagging and tied to the account rather than a personal user):

1. Open the Cloudflare Dashboard → **Manage Account → Account API Tokens → Create token**.
2. Set **Token name** (e.g. `apinasaari-slack-suite-ci-dev` / `apinasaari-slack-suite-ci-prod`, or one shared token if preferred).
3. Under **Permission policies**, choose **Start from scratch (Custom)** and grant these **Account** permissions:
   - **Workers** → **`Admin`** (if CI will perform the initial Worker creation), **or** **`Individual Workers`** → **`Editor`** (scoped to `apinasaari-slack-suite-dev` / `apinasaari-slack-suite-prod` once the Workers have been deployed once via `cf deploy`).
   - **D1** → **`Edit`**
   - **App Security → Tag Management** → **`Edit`**
4. _(Optional)_ Choose a **Token expiration** (e.g. `90 days` or `1 year`) for periodic rotation, then click **Review token** and create it.
5. Copy the generated token value (shown once) and note your **Account ID** from the dashboard URL/sidebar (`CLOUDFLARE_ACCOUNT_ID`).

### 3. Slack Apps (`dev` and `prod`)

Create two Slack Apps from the version-controlled manifests (replace `<your-subdomain>` with your `workers.dev` subdomain first):

- Dev: `slack/manifest.dev.yaml`
- Prod: `slack/manifest.prod.yaml`

Install both apps to the `#apinasaari` workspace, invite the bots to their target channels, and configure channel IDs in `cloudflare.config.ts`:

- In **`dev`**, set `channels.default` (with optional per-bot overrides).
- In **`prod`**, `default` is forbidden — set every channel (`gamepass`, `epic`, `alert`) explicitly.

### 4. Worker Secrets

After each Worker is deployed the first time, set its secrets (never commit secrets). You can add them in the Cloudflare Dashboard (**Workers & Pages → `<worker>` → Settings → Variables and Secrets**) or via `cf` CLI:

```bash
# Dev Worker
pnpm exec cf workers secrets update SLACK_BOT_TOKEN --worker apinasaari-slack-suite-dev --type secret_text --text "<xoxb-dev-token>"
pnpm exec cf workers secrets update SLACK_SIGNING_SECRET --worker apinasaari-slack-suite-dev --type secret_text --text "<dev-signing-secret>"
pnpm exec cf workers secrets update DEV_ADMIN_TOKEN --worker apinasaari-slack-suite-dev --type secret_text --text "<random-dev-admin-token>"

# Prod Worker
pnpm exec cf workers secrets update SLACK_BOT_TOKEN --worker apinasaari-slack-suite-prod --type secret_text --text "<xoxb-prod-token>"
pnpm exec cf workers secrets update SLACK_SIGNING_SECRET --worker apinasaari-slack-suite-prod --type secret_text --text "<prod-signing-secret>"
```

_(Tip: Setting secrets in the Dashboard avoids leaving token values in local shell history.)_

### 5. GitHub Environments (Trunk-Based Deploy)

Configure two GitHub Environments (`dev` and `prod`) under **Settings → Environments**:

- **`dev`** (auto-deploys on push to `main`):
  - Secrets: `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`
  - Variables: `D1_DATABASE_ID` (`21d807ba-8cd2-4b75-8c79-87b09fc86f3c`)
- **`prod`** (add **Required reviewers** manual approval gate):
  - Secrets: `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`
  - Variables: `D1_DATABASE_ID` (`885673f9-9ea9-4de2-92d7-a548bf81781e`)
