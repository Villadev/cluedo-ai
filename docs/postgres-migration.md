# INFRA-03 — Transició a PostgreSQL / Neon

Data: 2026-12-23. **En curs: implementació funcional i validació local completades; tall de producció pendent.**
Dependències: [INFRA-01](infrastructure-inventory.md), [INFRA-02](persistence-architecture.md), GAME-01. No modifica AUTH ni GAME-02.

## Infraestructura i decisió de dades

- Projecte Neon independent **Cluedo AI** (`royal-wave-20587874`), PostgreSQL 17, AWS Oregon (`aws-us-west-2`), organització en pla Free, compute inicial 0,25 CU.
- Branca arrel `production` (`br-restless-truth-bfq680m2`) i branca de validació `infra-03-validation` (`br-muddy-band-bfrvr9z7`), BD `cluedo`.
- La migració 001 s'ha aplicat a les branques de validació i production, aquesta darrera amb autorització explícita de l'Owner el 2026-12-23. Verificat checksum 4fe707c754aa4c92a390a3c25f6b7ee9e87ec3a6f73167513d9f0f503d0c662b i zero partides en ambdues branques. No s'ha recuperat ni exposat cap credencial.
- L'Owner ha confirmat començar de zero. No s'han llegit/copiat dades reals ni s'han eliminat fitxers, partides, secrets o recursos de producció. No cal importar les partides actuals, però l'importador opcional conserva compatibilitat del JSON legacy en proves i per una recuperació autoritzada.
- No s'ha modificat Render, no s'ha contractat cap pla de pagament i cap branca de Neon s'ha connectat al joc. Les quotes reals i la latència de Neon encara s'han de validar.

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
- DDL 001 executat a Neon de validació i production, checksum registrat i zero files. No equival a executar el backend contra Neon. CI configura PostgreSQL 17 descartable en el workflow de backend.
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

## Tall de producció (pendent d'autorització)

1. Verificar CI de la PR i establir una finestra sense partides actives abans de fusionar, ja que Render desplega automàticament i SQLite és efímer.
2. L'esquema 001 ja s'ha aplicat a production Neon amb autorització de l'Owner, checksum correcte i zero files. Pendent crear el rol d'aplicació separat amb CONNECT a cluedo, USAGE a public i SELECT/INSERT/UPDATE/DELETE sobre games; no propietari ni rol de migració. Secret exclusivament a Render, mai Git ni xat.
3. Amb el backend compatible a main, configurar `PERSISTENCE_DRIVER=postgres` i `POSTGRES_URL` simultàniament en Render backend, no a les UI. No configurar `POSTGRES_MIGRATION_URL` al runtime. El canvi de configuració pot provocar un desplegament; confirmar abans. Comprovar /health, crear partida sintètica autoritzada i verificar persistència/reconnexió i salut després del deploy. No fer crides OpenAI amb cost.
4. Si hi ha escriptures PostgreSQL noves, no tornar al fitxer SQLite antic: cal recuperació coherent i verificar versions. Abans d'activar, el rollback consisteix a continuar SQLite. No eliminar SQLite ni historial Git.

El progrés de l'èpica INFRA es manté en 2/8 (25%) fins a validar el tall. El codi i les proves locals permeten preparar la PR, però no s'ha activat PostgreSQL al backend de Render.
