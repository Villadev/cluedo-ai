# Cluedo AI

A real-time multiplayer narrative mystery game with AI-generated cases and a human master control center. Player-facing content currently defaults to Catalan; Catalan, Spanish and English are planned in the commercial roadmap.

## Stack and workspace

- pnpm workspaces (`apps/*`); TypeScript.
- `apps/backend`: Node.js, Express, SQLite (`better-sqlite3`), Socket.IO, Zod, OpenAI SDK and Swagger.
- `apps/player-ui`: Angular 21 player app.
- `apps/master-ui`: Angular 21 master dashboard.

Use a supported Node version for Angular 21 and native SQLite dependencies (Node 22 is used in backend CI; the application Dockerfiles use Node 24), and pnpm 9.15.2. Native SQLite installation may require Python, make and a C++ compiler.

## Local setup

From the repository root:

```sh
corepack enable
pnpm install
cp apps/backend/.env.example apps/backend/.env
```

Edit `apps/backend/.env` locally. Set `OPENAI_API_KEY` to an authorized API key and configure `CORS_ORIGIN=http://localhost:4200,http://localhost:4300`. Never commit credentials. The backend creates its SQLite table automatically; no Prisma migration or seed is required. Set `DATABASE_URL` to a persistent SQLite file path if needed; otherwise the backend uses `game.db` relative to its working directory.

Start the applications in separate terminals at the repository root:

```sh
pnpm --filter @cluedo/backend dev
pnpm --filter @cluedo/player-ui start
pnpm --filter @cluedo/master-ui start
```

| Service | Local address |
| --- | --- |
| API | http://localhost:3000 |
| Swagger | http://localhost:3000/api-docs |
| Persistence health check | http://localhost:3000/health |
| HTTP process health check | http://localhost:3000/health/live |
| Player | http://localhost:4200 |
| Master | http://localhost:4300 |

**Important:** The current frontend REST/Socket.IO and Master invitation URLs are hard-coded to production, including local Angular runs. Do not exercise local UIs against live games for testing. Use fixture-based tests or explicitly isolated configurations until INFRA-04 is implemented. See [environment separation](docs/environment-separation.md).

## Validation

From the root:

```sh
pnpm typecheck
pnpm --filter @cluedo/backend test
pnpm build
```

The backend CI workflow runs typecheck, fixture-based tests and build using Node 22. Lint scripts are currently placeholders, not actual configured linters. Run affected Angular production builds to validate frontend template compilation.

Live model benchmarks consume API credits and are not part of the default test suite. See [generation documentation](docs/generation-luna.md).

## PostgreSQL persistence (INFRA-03)

The asynchronous game engine supports both SQLite (default, including existing databases) and PostgreSQL. The live Render backend uses PostgreSQL on Neon following the verified INFRA-03 cutover (2026-12-23); SQLite remains the local default and legacy-compatible adapter. Do not set SQLite's `DATABASE_URL` to a PostgreSQL connection string. Set `PERSISTENCE_DRIVER=postgres` and `POSTGRES_URL` to an authorized application connection only after migrations. Startup checks the selected repository; a failed connection never falls back to SQLite.

From `apps/backend`, configure `POSTGRES_MIGRATION_URL` with the direct connection to an authorized, empty test database. Then run:

```sh
npm run db:migrate
# Optional, offline SQLite snapshot only:
npm run db:import-sqlite -- /path/to/authorized-snapshot.db
# With TEST_POSTGRES_URL set to a dedicated disposable test database:
npm test
# REST + Socket.IO runtime tests (SQLite fixture and dedicated local PostgreSQL cluedo_test)
npm run test:runtime
TEST_RUNTIME_DRIVER=postgres npm run test:runtime
```

See [INFRA-03](docs/postgres-migration.md) for workflow, status and production safeguards. Production cutover started with an empty database by Owner decision; these commands alone do not authorize any future production configuration change or data import. The migration URL is direct and should not be configured on Render; the application URL should use a least-privilege role.

## Docker and deployment

The root `docker-compose.yml` is a local reference for the three services. Supply backend credentials and allowed frontend origins via a secure environment configuration before starting; the compose file does not inject the required API key by default. Persist the SQLite database outside the ephemeral container filesystem.

Each service has an app-specific Dockerfile using the repository root as the build context. Frontend containers serve the built Angular applications through Nginx. Configure each deployment's backend URL, CORS origins, port, secure OpenAI credentials and durable database path. The current backend environment defaults include Render frontend domains; confirm live service settings with the deployment provider instead of assuming the defaults.

## Project documentation

- [ROADMAP.md](ROADMAP.md): commercial product direction, epics, tasks, dependencies and progress tracking (update the relevant tasks and percentages in development PRs).

- [PROJECT_CONTEXT.md](PROJECT_CONTEXT.md): architecture, state machine and game rules.
- [AGENTS.md](AGENTS.md): engineering conventions and mandatory Git/PR workflow.
- [Infrastructure inventory (INFRA-01)](docs/infrastructure-inventory.md): verified Render resources, Free plan limitations, current budget and operational targets.
- [Persistence decision (INFRA-02)](docs/persistence-architecture.md): selected PostgreSQL/Neon architecture and production-safe migration plan; cutover completed under INFRA-03.
- [PostgreSQL migration (INFRA-03)](docs/postgres-migration.md): versioned schema, adapter, tooling, validation and production cutover evidence.
- [Environment separation (INFRA-04)](docs/environment-separation.md): approved environment design, current local-to-production risk, isolation requirements and deferred staging activation.
- [Generation concurrency (INFRA-05)](docs/generation-concurrency.md): bounded FIFO admission, cancellation, backpressure and operational limits.
- [Infrastructure monitoring (INFRA-06)](docs/infrastructure-monitoring.md): health endpoints, metrics, alert thresholds and activation runbook.
- [Backup, recovery and data retention (INFRA-07)](docs/backup-recovery-retention.md): verified Neon recovery window, restore runbook and lifecycle coordination; recovery exercise pending.
- [AI generation](docs/generation-luna.md): model selection, generation pipeline, recovery, cost and validation.

Changes should be made on dedicated branches from `main` and submitted through pull requests.
