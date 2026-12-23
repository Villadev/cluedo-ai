# INFRA-03 — Transició a PostgreSQL / Neon

Data: 2026-12-23. **En curs, primer increment no connectat al runtime.**
Dependències: [INFRA-01](infrastructure-inventory.md), [INFRA-02](persistence-architecture.md), GAME-01. No modifica AUTH ni GAME-02.

## Infraestructura i decisió de dades

- Projecte Neon independent **Cluedo AI** (`royal-wave-20587874`), PostgreSQL 17, AWS Oregon (`aws-us-west-2`), organització en pla Free, compute inicial 0,25 CU.
- Branca arrel `production` (`br-restless-truth-bfq680m2`) i branca de validació `infra-03-validation` (`br-muddy-band-bfrvr9z7`), BD `cluedo`.
- Només s'ha aplicat la migració 001 a la branca de validació, en transacció, amb registre del checksum i recompte inicial de zero partides. No s'ha recuperat ni exposat cap credencial.
- L'Owner ha confirmat començar de zero. No s'han llegit/copiat dades reals ni s'han eliminat fitxers, partides, secrets o recursos de producció. No cal importar les partides actuals, però l'importador opcional conserva compatibilitat del JSON legacy en proves i per una recuperació autoritzada.
- No s'ha modificat Render, no s'ha contractat cap pla de pagament i cap branca de Neon s'ha connectat al joc. Les quotes reals i la latència de Neon encara s'han de validar.

## Fonaments implementats

- `apps/backend/migrations/001_games.sql`: games amb ID text estable, JSONB, estat validat, versió positiva i timestamps; índexs d'estat i d'actualització. Les restriccions comproven la coherència d'ID i estat amb el JSON. La versió és bigint i es representa com a string al TypeScript per evitar pèrdua de precisió.
- `src/persistence/`: repositori asíncron PostgreSQL amb create explícit, lectura, llistat, save i delete condicionats a la versió. Rebutja escriptures obsoletes i no recrea registres amb un UPDATE tardà. Encara no és un serialitzador de comandes de negoci ni un model de propietat.
- Pool limitat, timeout de connexió/consulta i TLS amb validació de certificat fora de loopback. URLs PostgreSQL separades de DATABASE_URL legacy. No hi ha fallback automàtic a SQLite.
- Migrador explícit, serialitzat amb lock transaccional, checksum per migració, rollback de tot el lot en error. No s'executa a l'arrencada ni contra producció automàticament.
- Importador offline opcional des de còpia SQLite de només lectura; valida ID, data de creació, estat i JSON, conserva payload/codis/checkpoints/seqüències, compara JSON semànticament i conserva updated_at de la fila. Reexecució idempotent; conflicte no sobreescriu, es reverteix tot el lot. No és un mecanisme de rèplica.
- No s'introdueixen usuaris, propietat, sessions ni estadístiques: correspon a AUTH/GAME. Cap canvi a REST o Socket.IO, ni a les UI.

## Validació

- Typecheck i build del backend superats.
- 38 proves de backend superades, incloses 36 originals i les dues noves de configuració i persistència real amb PostgreSQL 17.12 local. La prova comprova migracions repetibles, importació amb checkpoint fictici, equivalència, persistència entre instàncies de repositori, independència entre partides, col·lisió concurrent, rollback i no ressuscitar una partida eliminada.
- DDL 001 executat a Neon de validació, checksum registrat. No equival a executar el backend contra Neon. CI configura PostgreSQL 17 descartable en el workflow de backend.
- Cap crida real OpenAI. UI sense canvis; no s'han executat les compilacions Angular ni proves integrades REST/Socket.IO contra PostgreSQL.

## Ús de validació

Des de `apps/backend`, amb credencial directa d'una base de proves autoritzada:
```sh
npm run db:migrate
npm run db:import-sqlite -- /path/to/authorized-snapshot.db  # opcional; no per al tall actual
npm test  # TEST_POSTGRES_URL en BD de proves dedicada; no usar la BD de producció
```
`POSTGRES_MIGRATION_URL` no és la variable actual del joc. No configurar-la a Render per activar el joc. Conservar les credencials fora del Git i no publicar traces SQL amb payloads.

## Treball pendent (bloqueja tancar INFRA-03)

1. Adaptar el motor, orquestrador, controllers, dependències i esdeveniments Socket.IO de síncrons a asíncrons, mantenint un adaptador SQLite compatible per defecte. El repositori PostgreSQL preparat no s'utilitza al runtime. Fer el canvi amb serialització de mutacions i relectura/versionat, especialment els checkpoints concurrents i respostes d'IA en vol. Emissió després de persistència; no mantenir transaccions durant la IA. Tractar reset/cancel·lació/esborrat i evitar escriptures tardanes.
2. Provar tot el flux amb els dos motors, fixtures d'IA, concurrència, reinici i reconnexió; CI, contractes d'API/WS i compilacions de les UI si s'afecten. Comprovar errors de connexió sense fallback, i preparar credencial d'aplicació amb privilegis mínims.
3. Preparar la branca de producció buida, finestra acordada sense partides actives, configuració segura de Render i health/smoke tests. Crear i validar esquema abans d'activar. No fusionar una activació parcial ni desplegar manualment sense autorització. No eliminar SQLite ni historial Git.
4. Si hi ha escriptures PostgreSQL noves, no tornar al fitxer SQLite antic: cal recuperació coherent i verificar versions. Abans d'activar, el rollback consisteix a continuar SQLite (invariable).

El progrés de l'èpica INFRA es manté en 2/8 (25%): aquest increment no compleix encara tots els criteris INFRA-03. No desbloqueja GAME-02 fins completar la transició funcional.
