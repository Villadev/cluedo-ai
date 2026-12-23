# Cluedo AI — Project context

Cluedo AI is a multiplayer narrative mystery game. An AI narrator creates and narrates a fictional investigation; players must deduce the culprit, weapon and crime location. The master supervises the game from a separate UI.

## Commercial product direction (planned, not implemented)

See [ROADMAP.md](ROADMAP.md) for the approved commercial vision, ordered phases, stable task IDs, dependencies and live progress. Do not treat roadmap targets as existing functionality. The initial release prioritizes free adoption and no platform-funded user inference. It targets Master authentication (one active game per Master), anonymous/temporary participants, game isolation and deletion after completion/abandonment with minimal aggregate statistics, an Owner SPA through protected backend APIs, Catalan/Spanish/English localization, a town-based automatic creation wizard and a public website. ChatGPT plan usage is the final feasibility/integration phase and is not guaranteed. Monetization and advanced personalization are deferred until after adoption. Consult and update the roadmap as part of each applicable PR (see AGENTS.md).

## Authentication architecture (approved design, not implemented)

See [AUTH-01 — Authentication architecture](docs/authentication-architecture.md). Clerk is the selected identity provider, with a dedicated application and separate development/production instances for Cluedo AI; no user or session sharing with other products. Master and Owner have accounts; Player stays anonymous with temporary game sessions. Business user IDs, roles, permissions and game ownership are controlled by the backend and its own database. Existing gameplay remains unchanged; the production persistence is now PostgreSQL on Neon. Authentication and ownership implementation remain separate tasks.

## Persistence architecture (PostgreSQL active in production)

See [INFRA-02 — Persistence architecture](docs/persistence-architecture.md). PostgreSQL managed by Neon is the selected target, with an independent project for Cluedo AI and isolated environments. Keep game payloads in JSONB alongside relational ownership, lifecycle and version fields; accounts, participant sessions and minimal statistics are introduced by their respective tasks. Use versioned SQL migrations and an asynchronous persistence layer. Coordinate INFRA-01/03 before GAME-02. INFRA-03 was merged and the authorized production transition to Neon verified on 2026-12-23; SQLite remains the default for local/legacy compatibility. INFRA-03 wires an asynchronous version-checked repository into the game engine, case orchestration, HTTP and WebSocket paths. The selected driver is explicit (SQLite by default; PostgreSQL via PERSISTENCE_DRIVER=postgres and POSTGRES_URL). Migrations are explicit; no automatic fallback. See [migration status and validation](docs/postgres-migration.md). The Neon connector is an operational aid, not a substitute for repository migrations.

## Backup and recovery (INFRA-07)

See [INFRA-07](docs/backup-recovery-retention.md): Neon Free has a verified six-hour configured PITR window, with no scheduled backups or snapshots currently configured. This is not a disaster recovery guarantee. Restore to an isolated branch before considering production recovery, and coordinate expiration and purging with GAME-06/07/08 and SEC-01/06. No automatic purge or new backup service is enabled; restoration exercise pending.

## Environment separation (design approved, not active)

See [INFRA-04](docs/environment-separation.md). Development, staging and production have a defined configuration, database and credential isolation contract; staging activation is deferred by Owner decision. Current UI REST/Socket.IO and Master invitation URLs are hard-coded to production even in local builds: do not exercise live games as tests. Actual configuration separation and staging validation remain pending; production on Render/Neon is unchanged.

## Workspace

This is a pnpm monorepo with packages under `apps/*`:

| Application | Responsibility |
| --- | --- |
| `apps/backend` | Express API, authoritative game engine, case generation, SQLite/PostgreSQL persistence, Socket.IO transport and Swagger |
| `apps/player-ui` | Angular player experience: join/recover a session, private character information, chats, clues, detective notebook, accusations and final solution |
| `apps/master-ui` | Angular control center: lobby settings, generation progress, participants, game tracking, manual clue publication, timelines, solution and debugging |

The frontend applications use Angular 21, RxJS, PrimeNG and Socket.IO Client. TypeScript contracts are defined in the applications (backend domain contracts: `apps/backend/src/types/game.types.ts`), not in a `libs/types` workspace.

## Game rules and lifecycle

* The backend is the source of truth. Different game IDs can be stored, created and retrieved; do not assume one global `MAIN_GAME`. This is not a claim that account-based multi-tenancy or authorization has been implemented.
* The engine accepts up to 17 lobby players and requires at least two players to start a new game. It adds NPCs as necessary to reach four suspects. The separate live-generation benchmark supports 3–15 participants.
* Players may join only in `LOBBY`. The master can set rounds, difficulty (`easy`, `medium`, `hard`, `extreme`) and generation model before generation.
* Main lifecycle: `LOBBY → GENERATING → PLAYER_INFO → PLAYING → FINISHED`. Failed or interrupted generation can be retried; reset is a separate operation.
* Each participant receives a character. The case includes an external victim, culprit, weapon, crime location, crime window, motives and alibis. Clues reveal authorized facts as rounds advance.
* The master can publish a clue early while playing. Publication is tied to the clue ID; automatic disclosure skips already-published clues.
* Questions, turns, accusations, cooldowns and final resolution are enforced by the engine, not by frontend state.

## Persistence and communication

`DbService` uses SQLite via `better-sqlite3`. `GameStoreService` coordinates per-game mutations over an async repository with optimistic versions. SQLite stores JSON, PostgreSQL JSONB; both use game IDs as keys. `DATABASE_URL` remains a SQLite filesystem path (default: `game.db`); PostgreSQL uses `POSTGRES_URL`. Run only one active backend writer process until distributed coordination is implemented (GAME-03/INFRA-05).

Game and player recovery codes allow session resolution (UUIDs are also supported). REST endpoints are mounted under `/game`; Swagger is at `/api-docs`. Socket.IO provides game-scoped events, question queues, synchronization and chat delivery. Keep private data and generation diagnostics out of player-facing views.

## AI generation

See [INFRA-05](docs/generation-concurrency.md): process-local bounded FIFO admission (default one executing case and three additional waiting places), HTTP 429 on saturation, cancellation that retains executing slots until settled, and explicit recovery of persisted interrupted work. Still run one backend writer process; distributed coordination, owner authorization and measured load capacity remain pending.

The backend selects case facts and avoids recent repetitions where possible. AI generates the victim name and character text; the current orchestrator builds a simplified deterministic character plan, then generates narratives and round clues. A semantic review and deterministic checks precede finalization.

Case generation supports a per-game selection of `gpt-6-luna` or `gpt-6.2-sol`, falling back to the server's `OPENAI_MODEL`. The live narrator uses the server setting. See [generation documentation](docs/generation-luna.md) for detailed behavior, recovery and testing.

## Development

See [AGENTS.md](AGENTS.md) for engineering standards and Git workflow and [README.md](README.md) for local setup and validation. User-facing content currently defaults to Catalan; new work must be localization-ready, with Catalan, Spanish and English planned in the I18N epic. Source identifiers are English. Confirm current behavior in the source before modifying any rule.
