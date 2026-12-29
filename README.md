![Apinasaari Slack Suite](docs/banner.jpg)

# apinasaari-slack-suite

Cloudflare Workers Slack bot suite for `#apinasaari` (scheduled bots, slash commands, and reaction-triggered Slack Events).

## Stack

- **Runtime:** TypeScript 7, Hono 5, Zod 4, Pino 10, Drizzle ORM + Cloudflare D1, Cloudflare Workers AI (`@cf/cloudflare/clef-flash`, `@cf/zai-org/glm-4.7-flash`, `@cf/google/gemma-4-26b-a4b-it`), `imagescript`, `@slack/types`
- **Quality:** pnpm 12 (supply-chain hardened, exact pins), Biome 2, Fallow 4, Lefthook + Commitlint, GitHub Actions

## Architecture

Single Cloudflare Worker per environment (`-dev` / `-prod`), each with its own D1 database, Workers AI binding, Slack App, and channel routing.

```mermaid
flowchart LR
  subgraph Triggers
    Cron["Cloudflare Cron\n0 * * * * (hourly)"]
    SlackIn["Slack Webhooks\n/slack/commands, /slack/interactions, /slack/events"]
    Http["HTTP & Dev Admin\n/health, /dev/jobs/:id"]
  end

  subgraph Worker["Cloudflare Worker (Hono + Drizzle)"]
    App["WorkerApp\nHMAC Verifier + Router"]
    CmdReg["CommandRegistry\n/si (/dev-si): status, pomputin, vince, partytin, liipaistuminen, haiku, aanestys"]
    EventReg["EventRegistry\nreaction_added (:si-daddari:)"]
    Matcher["ScheduleMatcher\nEurope/Helsinki"]
    Runner["JobRunner\nRun history + Failure/Recovery alerts"]

    subgraph Bots["Scheduled Bots (BaseScheduledJob)"]
      GP["GamepassJob\n09:00, 15:00, 21:00"]
      Epic["EpicJob\n18:00, 19:00"]
    end

    SlackClient["SlackClient + Block Kit\nMessages, Threads, Files, Emojis"]
  end

  subgraph Storage["Cloudflare D1 (EU)"]
    JobRuns[("job_runs")]
    GpTable[("gamepass_seen_games")]
    EpicTable[("epic_seen_offers")]
    MsgTable[("message_analysis_processed")]
    PollTable[("poll_polls / poll_votes")]
  end

  subgraph External["Cloudflare AI, External APIs & Slack"]
    WorkersAi["Cloudflare Workers AI\nClef-flash + GLM-4.7-Flash + Gemma 4"]
    WikiApi["Fact-Check Sources\nWikipedia, Wikidata & CrossRef"]
    MsApi["Xbox SIGL &\nDisplayCatalog API"]
    EpicApi["Epic Games Store\nFree Promotions API"]
    SlackApi["Slack Workspace\nChannels, Threads, Files & Alerts"]
  end

  Cron --> Matcher --> Runner
  SlackIn --> App
  App --> CmdReg
  App --> EventReg
  Http --> App
  App -. "dev trigger" .-> Runner

  Runner --> GP
  Runner --> Epic
  Runner --> JobRuns
  Runner --> SlackClient

  GP --> MsApi
  GP --> GpTable
  GP --> SlackClient

  Epic --> EpicApi
  Epic --> EpicTable
  Epic --> SlackClient

  CmdReg --> WorkersAi
  CmdReg --> SlackClient

  EventReg --> MsgTable
  EventReg --> WorkersAi
  EventReg --> WikiApi
  EventReg --> SlackClient

  SlackClient --> SlackApi
```

## Local Development

```bash
cp .env.example .env.dev
# Optional: set DRY_RUN=true in .env.local to log Slack calls locally without posting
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

_(Note: `.github/workflows/deploy-dev.yml` and `.github/workflows/deploy-prod.yml` also re-apply these tags to both the Worker and its D1 database on every deploy.)_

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

### 4. Initial Worker Bootstrap & Secrets

| Secret                 | Environments  | Purpose                                                                                                         | Where to get it                                                                              |
| :--------------------- | :------------ | :-------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------- |
| `SLACK_BOT_TOKEN`      | `dev`, `prod` | Outbound auth (`chat.postMessage`, `chat.postEphemeral`, `conversations.history`, files, emojis)                | Slack App → **OAuth & Permissions → Bot User OAuth Token** (`xoxb-...`)                      |
| `SLACK_SIGNING_SECRET` | `dev`, `prod` | Verifies Slack HMAC-SHA256 signatures on incoming `/slack/commands`, `/slack/interactions`, and `/slack/events` | Slack App → **Basic Information → App Credentials → Signing Secret**                         |
| `DEV_ADMIN_TOKEN`      | `dev` only    | Bearer token protecting `POST /dev/jobs/:id` manual job triggers (route is disabled in `prod`)                  | Generate any random secret (`node -e "console.log(crypto.randomBytes(32).toString('hex'))"`) |

Because `cloudflare.config.ts` declares `bindings.secret()`, each Worker must be created once with its secrets via `--secrets-file` before GitHub Actions can deploy updates. Keep **only** secret bindings in `.env.dev` / `.env.prod` (do not include plain env vars like `DRY_RUN`, or `cf deploy --secrets-file` will upload them as remote secrets and conflict with `cloudflare.config.ts` on later deploys).

```bash
# Dev Worker (uses gitignored .env.dev: SLACK_BOT_TOKEN, SLACK_SIGNING_SECRET, DEV_ADMIN_TOKEN)
pnpm run build:dev
pnpm exec cf deploy --prebuilt --mode dev --secrets-file .env.dev

# Prod Worker (uses gitignored .env.prod: SLACK_BOT_TOKEN, SLACK_SIGNING_SECRET)
pnpm run build:prod
pnpm exec cf deploy --prebuilt --mode prod --secrets-file .env.prod
```

To rotate or update a secret after the Worker exists, use the Cloudflare Dashboard (**Workers & Pages → `<worker>` → Settings → Variables and Secrets**) or `cf`:

```bash
pnpm exec cf workers secrets update SLACK_BOT_TOKEN --worker apinasaari-slack-suite-dev --type secret_text --text "<new-value>"
```

_(Tip: Updating secrets in the Dashboard avoids leaving token values in local shell history.)_

### 5. GitHub Environments (Trunk-Based Deploy)

Configure two GitHub Environments (`dev` and `prod`) under **Settings → Environments**:

- **`dev`** (auto-deploys on push to `main` via **Deploy Dev**):
  - Secrets: `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`
  - Variables: `D1_DATABASE_ID` (`21d807ba-8cd2-4b75-8c79-87b09fc86f3c`)
- **`prod`** (promoted manually via **Actions → Deploy Prod → Run workflow**):
  - Secrets: `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`
  - Variables: `D1_DATABASE_ID` (`885673f9-9ea9-4de2-92d7-a548bf81781e`)
