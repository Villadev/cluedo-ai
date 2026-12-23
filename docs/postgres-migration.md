# INFRA-03 — Transició a PostgreSQL / Neon

Data: 2026-12-23. **Completat: PostgreSQL actiu a producció, tall verificat el 2026-12-23.**
Dependències: [INFRA-01](infrastructure-inventory.md), [INFRA-02](persistence-architecture.md), GAME-01. No modifica AUTH ni GAME-02.

## Infraestructura i decisió de dades

- Projecte Neon independent **Cluedo AI** (`royal-wave-20587874`), PostgreSQL 17, AWS Oregon (`aws-us-west-2`), organització en pla Free, compute inicial 0,25 CU.
- Branca arrel `production` (`br-restless-truth-bfq680m2`) i branca de validació `infra-03-validation` (`br-muddy-band-bfrvr9z7`), BD `cluedo`.
- La migració 001 s'ha aplicat a les branques de validació i production, aquesta darrera amb autorització explícita de l'Owner el 2026-12-23. Verificat checksum 4fe707c754aa4c92a390a3c25f6b7ee9e87ec3a6f73167513d9f0f503d0c662b i zero partides en ambdues branques abans del tall. Els secrets d’aplicació s'han desat a Render sense publicar-los al Git ni al xat.
- L'Owner ha confirmat començar de zero. No s'han llegit/copiat dades reals ni s'han eliminat fitxers, partides, secrets o recursos de producció. No cal importar les partides actuals, però l'importador opcional conserva compatibilitat del JSON legacy en proves i per una recuperació autoritzada.
- El backend de Render usa Neon production amb el rol `cluedo_app` (lectura/escriptura, no administrador ni permisos CREATE/TRUNCATE sobre games). No s'ha contractat cap pla de pagament. Les quotes reals, càrrega i latència de Neon encara s'han de validar.

## Fonaments implementats

- `apps/backend/migrations/001_games.sql`: games amb ID text estable, JSONB, estat validat, versió positiva i timestamps; índexs d'estat i d'actualització. Les restriccions comproven la coherència d'ID i estat amb el JSON. La versió és bigint i es representa com a string al TypeScript per evitar pèrdua de precisió.
- `src/persistence/`: repositori asíncron PostgreSQL amb create explícit, lectura, llistat, save i delete condicionats a la versió. Rebutja escriptures obsoletes i no recrea registres amb un UPDATE tardà. La capa de servei serialitza les mutacions curtes per partida en un únic procés; no és coordinació distribuïda ni un model de propietat.
- Pool limitat, timeout de connexió/consulta i TLS amb validació de certificat fora de loopback. URLs PostgreSQL separades de DATABASE_URL legacy. No hi ha fallback automàtic a SQLite.
- Migrador explícit, serialitzat amb lock transaccional, checksum per migració, rollback de tot el lot en error. No s'executa a l'arrencada ni contra producció automàticament.
- Importador offline opcional des de còpia SQLite de només lectura; valida ID, data de creació, estat i JSON, conserva payload/codis/checkpoints/seqüències, compara JSON semànticament i conserva updated_at de la fila. Reexecució idempotent; conflicte no sobreescriu, es reverteix tot el lot. No és un mecanisme de rèplica.
- No s'introdueixen usuaris, propietat, sessions ni estadístiques: correspon a AUTH/GAME. El contracte REST/Socket.IO i les UI no canvien.

## Integració del runtime

- `PERSISTENCE_DRIVER=sqlite` és el valor predeterminat: conserva fitxers legacy mitjançant una columna version additiva. La selecció `postgres` requereix `POSTGRES_URL`; no crea esquema ni canvia de motor automàticament si hi ha error.
- Engine, orquestrador, REST i Socket.IO esperen les escriptures. Operacions curtes per partida serialitzades, versions optimistes als dos adaptadors, barrera global només per l'acció existent d'esborrar totes les partides. La generació i preguntes IA no retenen el lock; relectura i comprovació de cancel·lació abans d'escriure checkpoints/resultats. La transició de ronda i les pistes es desen en una única escriptura abans d'emetre missatges. La reconnexió obté estat i historial del mateix snapshot.
- Startup comprova la persistència i /health respon 503 si no està disponible. Les fallades de DB no mostren URLs/SQL al client. Conflictes de versió es retornen com HTTP 409.
- La coordinació de comandes i tasques d'IA és local a **una sola instància backend**, com en Render actual. No habilitar rèpliques/addicional escriptor durant el tall. Autorització, aïllament per compte i escalat distribuït són GAME/SEC/INFRA-05. Les cues de Socket.IO existents no són duradores.

## Validació

- Typecheck i build del backend superats. GitHub Actions del canvi funcional [51366405114](https://github.com/Villadev/cluedo-ai/actions/runs/51366405114) superat.
- 39 proves de backend superades, incloses 36 originals, dues de configuració i persistència real i una de fallada d’escriptura sense emetre esdeveniments amb PostgreSQL 17.12 local. La prova comprova migracions repetibles, importació amb checkpoint fictici, equivalència, persistència entre instàncies de repositori, independència entre partides, col·lisió concurrent, rollback i no ressuscitar una partida eliminada.
- DDL 001 executat a Neon de validació i production, checksum registrat i zero files abans del tall. La validació de runtime real a Neon es documenta a l'apartat de producció. CI configura PostgreSQL 17 descartable en el workflow de backend.
- Prova addicional de runtime real (HTTP Express + Socket.IO client) amb els dos motors: base SQLite amb esquema antic, dos jocs independents, incorporacions concurrents, codi i reconnexió, recuperació després de fallada de ronda amb fixtures, pistes idempotents, pregunta IA simulada, acusació/resolució, reset i esborrat, lectura amb connexió nova, conflicte de versió i cancel·lació de generació pendent. Cap crida real OpenAI. UI sense canvis; compilacions Angular no executades, contractes verificats per les proves de runtime. CI ampliada a ambdós motors.

## Ús de validació

Des de `apps/backend`, amb credencial directa d'una base de proves autoritzada:
```sh
npm run db:migrate
npm run db:import-sqlite -- /path/to/authorized-snapshot.db  # opcional; no per al tall actual
npm test  # TEST_POSTGRES_URL en BD de proves dedicada; no usar la BD de producció
npm run test:runtime  # SQLite legacy temporal
TEST_RUNTIME_DRIVER=postgres npm run test:runtime  # TEST_POSTGRES_URL local, cluedo_test descartable
```
`POSTGRES_MIGRATION_URL` no és la variable actual del joc. No configurar-la a Render per activar el joc. URL directa per migracions i URL pooled (rol d’aplicació) per runtime. Conservar les credencials fora del Git i no publicar traces SQL amb payloads.

## Procediment de tall de producció (executat)

1. Verificar CI de la PR i establir una finestra sense partides actives abans de fusionar, ja que Render desplega automàticament i SQLite és efímer.
2. L'esquema 001 ja s'ha aplicat a production Neon amb autorització de l'Owner, checksum correcte i zero files. El rol d'aplicació separat `cluedo_app` té lectura i escriptura de dades al schema public de cluedo, no és propietari ni administrador. Secret exclusivament a Render, mai Git ni xat.
3. Amb el backend compatible a main, configurar `PERSISTENCE_DRIVER=postgres` i `POSTGRES_URL` simultàniament en Render backend, no a les UI. No configurar `POSTGRES_MIGRATION_URL` al runtime. El canvi de configuració pot provocar un desplegament; confirmar abans. Comprovar /health, crear partida sintètica autoritzada i verificar persistència/reconnexió i salut després del deploy. No fer crides OpenAI amb cost.
4. Si hi ha escriptures PostgreSQL noves, no tornar al fitxer SQLite antic: cal recuperació coherent i verificar versions. Abans d'activar, el rollback consisteix a continuar SQLite. No eliminar SQLite ni historial Git.

## Evidència del tall a producció (2026-12-23)

- [PR #194](https://github.com/Villadev/cluedo-ai/pull/194) fusionada a main (`52418918222778a6673e4e69c06ad56d68268282`). [CI final](https://github.com/Villadev/cluedo-ai/actions/runs/51366875611) superat.
- Variables `PERSISTENCE_DRIVER=postgres` i `POSTGRES_URL` configurades exclusivament a Render backend, sense eliminar les variables prèvies ni configurar credencial de migració. Connexió pooled xifrada del rol cluedo_app.
- Render backend, player-ui i master-ui en estat `live` amb el commit de fusió; desplegament backend `dep-dclug4bncjis73bj900g`. `/health` respon `success: true`, `status: ok`.
- Prova sintètica identificada com **PROVA INFRA-03 — persistència (sense IA)**: POST /game HTTP 200, lectura posterior de la mateixa partida; fila Neon a LOBBY versió 1. Incorporació d'un jugador fictici mitjançant player-ui; recàrrega de la UI recupera el lobby. Neon confirma versió 2 i un participant. No s'ha generat el cas, no hi ha crides OpenAI reals ni s'han eliminat partides de producció. La partida de prova queda identificada per a una neteja explícitament autoritzada.
- La validació de producció cobreix salut, escriptura, lectura, incorporació i recuperació de sessió. No és una partida completa d'IA, ni prova de restauració, càrrega o reinici forçat del servei. Les validacions de càrrega, monitoratge i recuperació queden a INFRA-05/06/07/08.

INFRA-03 completada; progrés proposat INFRA 3/8 (38%) i global 5/76 (7%) amb la fusió del tancament documental.
