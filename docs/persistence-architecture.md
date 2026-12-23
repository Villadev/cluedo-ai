# INFRA-02 — Decisió de persistència: PostgreSQL amb Neon

- Data: 2026-12-23. Èpica INFRA, P0, decisió aprovada per l'Owner.
- Base revisada: [main, 8413cbd](https://github.com/Villadev/cluedo-ai/commit/8413cbd50e616ebb07f4a725b3805ab5b0d48931).
- Dependències: [AUTH-01](authentication-architecture.md), [GAME-01](multigame-access-audit.md); coordinar inventari INFRA-01 i migració INFRA-03 abans de GAME-02.
- Estat: decisió de disseny; cap recurs creat, cap migració aplicada, cap canvi executable ni d'entorn. SQLite continua sent la persistència actual.

## Context i criteris

[DbService](../apps/backend/src/services/db.service.ts) inicialitza SQLite (better-sqlite3) amb games(id TEXT PK, payload TEXT, updated_at TEXT). DATABASE_URL és un camí de fitxer, game.db per defecte. [GameStoreService](../apps/backend/src/services/game-store.service.ts) desa el JSON sencer amb upsert, llegeix per ID, llista registres i afegeix missatges amb una operació JSON SQL; no té versió ni transaccions de comanda de negoci. No hi ha taules de comptes, propietat, sessions ni migracions versionades. El motor i l'orquestrador depenen de crides síncrones. Docker Compose no declara volum; la durabilitat efectiva del fitxer a Render no s'ha verificat. No s'ha pressupostat que es pugui reiniciar producció per comprovar-ho.

La decisió ha de preservar els casos i checkpoints, garantir una única partida no terminal per Master, permetre múltiples Masters, facilitar còpies/recuperació i purga, evitar dues migracions de model de comptes, i contenir el cost inicial. No es pressuposa una capacitat real sense mesures.

## Alternatives

| Criteri | SQLite | PostgreSQL gestionat |
| --- | --- | --- |
| Concurrència | Transaccions ACID i índexs únics parcials; un escriptor per fitxer; WAL millora concurrència lectura/escriptura, no habilita escriptors simultanis ni un fitxer compartit entre hosts | MVCC, bloqueig de fila, restriccions i transaccions; diferents partides poden progressar sense serialitzar totes les escriptures |
| Integritat | FK i índexs parcials disponibles; cal habilitar/verificar FK en la connexió | FK, CHECK, UNIQUE parcial i transaccions; útil per propietat i sessió |
| Persistència | Fitxer local; backups coherents i restauració a càrrec nostre. Render requereix disc persistent per conservar fitxers | BD separada del procés, còpies/recuperació segons pla, connexions remotes i credencials |
| Desplegament | Disc persistent de Render força una instància i deshabilita deploy sense interrupció | Independència del disc del backend; no elimina talls de Socket.IO, requisits de coordinació ni riscos de xarxa |
| Model | Compatible amb JSON actual; reestructuració posterior si cal canviar motor | JSONB per contingut temporal + relacions indexades de negoci |
| Migracions | Possible amb eines SQL versionades; menor canvi immediat però risc de duplicar desenvolupament quan es migri | Cost inicial del canvi a I/O asíncrona; migracions versionades i esquema definit abans de comptes |
| Cost | Motor gratuït, disc i servei de pagament a Render si cal durabilitat | Pla gestionat gratuït limitat o cost de compute/emmagatzematge; latència i connexions a mesurar |

SQLite seria suficient en un desplegament petit i d'una instància si les transaccions i el disc fossin correctes. No és incapaç d'imposar la unicitat d'una partida activa. PostgreSQL es tria per la combinació d'operació, separació de persistència, concurrència i trajectòria comercial, no per una comparativa de rendiment executada.

## Decisió aprovada

PostgreSQL gestionat per Neon, projecte propi de Cluedo AI, sense bases de dades, credencials o dades de negoci compartides amb el projecte de receptes o cap altre producte. Entorns separats i secrets independents (INFRA-04); la branca de proves mai ha de copiar dades privades de producció sense justificació i proteccions acordades. Render manté el backend i les UI; Clerk manté la identitat. Les SPA no accedeixen a PostgreSQL directament. Una única BD de negoci per entorn, no una arquitectura híbrida amb dos motors permanents.

Driver proposat: pg (pool acotat i TLS), SQL versionat amb eina lleugera de migracions a seleccionar a INFRA-03. No introduir ORM ni Redis per defecte. Usar una connexió adequada a migracions (directa quan calgui), credencials d'aplicació amb privilegis mínims i variables d'entorn validades amb configuració explícita: no confondre el DATABASE_URL de fitxer SQLite amb una URL PostgreSQL. No adoptar silenciosament el motor si la connexió falla. No executar migracions destructives a l'arrencada ni mantenir dues fonts de veritat.

### Model lògic (no és encara DDL desplegat)

- users: UUID intern, clerk_user_id UNIQUE NOT NULL, rol/status, perfil mínim, idioma i timestamps segons AUTH-01. No guardar tokens de Clerk ni vincular comptes per email; provisionament idempotent.
- games: ID estable, owner_user_id FK, estat, versió, cicle, timestamps/caducitat i payload JSONB compatible amb Game. Mantenir sincronització de camps consultables i payload dins la mateixa operació; definir la font autoritativa de cada camp. Migrar primer l'estat i payload legacy sense inventar propietaris; només permetre propietari nullable per flux legacy controlat i transitori. Quan s'activi GAME-02/03 exigir propietari verificat per a noves partides; retirar bypass legacy.
- participant_sessions: gameId, participantId, cicle, digest de credencial aleatòria independent, expiració i revocació; sense comptes Clerk per a participants. GAME-04.
- game_statistics: resum mínim sense narrativa, noms ni secrets. Escriure abans de purgar de manera idempotent i transaccional (GAME-07/08); no conservar història narrativa. Definir retenció i agregació, accés i minimització amb SEC-01/06 i INFRA-07, incloent còpies i branques.

Exemple d'invariant físic de GAME-02 (cal FK, estat validat, propietari obligatori en flux nou i prova real de concurrència):

```sql
CREATE UNIQUE INDEX one_active_game_per_master
ON games (owner_user_id)
WHERE state IN ('LOBBY', 'GENERATING', 'PLAYER_INFO', 'PLAYING');
```

Dues creacions concorrents del mateix Master: una sola activa, conflicte controlat (HTTP 409) i recuperació del seu joc. Una altra identitat no es bloqueja. FINISHED i abandonades són terminals; no reobrir un joc després de tancar-lo violant l'invariant. Serialitzar comandes per partida REST/WS; actualitzacions de versió, transaccions curtes i revalidació del cicle després de la IA; prohibir upserts tardans que ressuscitin registres eliminats. No retenir transaccions durant peticions OpenAI. PostgreSQL no resol per si sol les cues locals, broadcasts, locks lògics o reintents: INFRA-05 i GAME-03/06/09.

## Cost i operació

Referències de tarifa pública consultades el 2026-12-23: Render disc persistent 0,25 USD/GB/mes a més del servei de pagament; Render Postgres gratuït temporal (caducitat 30 dies), pagament des de 6 USD/mes més emmagatzematge segons tarifa. Neon Free 0 USD dins quotes publicades (100 CU-hours de compute i 1 GB de storage per projecte, amb límits totals i transferència; 6 h de restauració subjectes a quota). No és una oferta contractada ni cost verificat del compte. Es prefereix començar dins d'un pla gratuït viable, sense prometre capacitat: validar regió respecte al backend, cold start, latència, transferència, volum JSON i creixement/write amplification, connexions, consum, alertes, retenció real i pressupost amb INFRA-01/06/07/08. Si no compleix els objectius, revisar pla i pressupost amb l'Owner abans de qualsevol despesa. Render PostgreSQL gestionat resta alternativa si la latència/cost de Neon no resulta acceptable.

El connector de Neon disponible facilita inventari, branques de prova, inspecció/comparació d'esquema, consultes SQL/transaccions, i mètriques de consum. No substitueix GitHub com a font de veritat de migracions ni el procés de CI. Les eines s'utilitzaran només amb l'entorn i projecte correctes, dades sintètiques o autoritzades, i privilegis mínims; confirmar operacions destructives, producció i costos abans d'executar-les. No s'ha verificat encara la connexió al projecte nou ni se n'ha creat cap en aquesta tasca.

Fonts oficials:
- [SQLite: usos adequats i concurrència](https://www.sqlite.org/whentouse.html), [WAL](https://www.sqlite.org/wal.html), [índexs parcials](https://www.sqlite.org/partialindex.html).
- [PostgreSQL: índexs parcials](https://www.postgresql.org/docs/current/indexes-partial.html).
- [Render: discos persistents](https://render.com/docs/disks), [desplegaments](https://render.com/docs/deploys), [tarifes](https://render.com/pricing).
- [Neon: plans](https://neon.com/docs/introduction/plans), [pooling](https://neon.com/docs/connect/connection-pooling).

## Transició segura i portes de validació

1. INFRA-01: verificar serveis, disc/mount i ruta de SQLite sense exposar secrets, instàncies, regió, versions, consum, límits i partides actives, pressupost i objectius operatius/recuperació. El connector Render ha requerit reautenticació en l'estudi; inventari efectiu pendent.
2. INFRA-03: definir repositori asíncron i adaptadors, migracions additives i importador idempotent de SQLite cap a PostgreSQL. Preservar ID, codis, timestamps, seqüències, checkpoints, estat i JSON; validar registres amb recompte, identificadors i equivalència semàntica, no publicar el contingut privat. Provar fixtures legacy i recuperació. Primer fer-ho en local/preproducció amb l'adaptador antic per defecte; no activar un flux parcial.
3. Proves: recorregut de creació, incorporació/reconnexió, generació amb fixtures (sense consum OpenAI), rondes, pistes, acusacions, resolució, reset/cancel·lació, reinici i checkpoints; concurrència i no pèrdua d'escriptures en diferents partides; errors/transaccions, equivalència de migració i restauració, versions de client, typecheck, builds, CI. Un test crític no executat o fallit bloqueja fusió funcional. Unicitat concurrent i autorització es validen amb GAME-02/03/09 quan hi hagi comptes.
4. Activació posterior autoritzada: si no hi ha mecanisme de transició provat amb jocs actius, acordar finestra sense partides, congelar noves creacions/escriptures, obtenir còpia coherent SQLite, migrar/validar, canviar configuració i comprovar salut i flux de les UI. No assignar partides legacy per codi ni inventar propietaris. Controlar coexistència temporal de versions del backend; no mantenir dues escriptures independents.
5. Rollback abans d'activar: continuar SQLite sense canvis, revertir PR o banderes. Un cop PostgreSQL hagi rebut dades noves, no tornar al fitxer antic sense recuperar escriptures i verificar coherència; preservar PostgreSQL amb una versió compatible segura, o congelar i restaurar/exportar/importar amb pla autoritzat. Després d'activar autorització no reobrir endpoints legacy. Verificar còpies, recuperació i purga a INFRA-07. Cap fusió, desplegament manual, despesa o activació de producció implícita.
6. GAME-02 i AUTH/GAME relacionats: implementar sobre persistència nova quan INFRA-03 estigui validada; coordinar increments inseparables de comptes, propietat, sessions, REST, Socket.IO i UI perquè el joc segueixi utilitzable. No comptar tasques futures com a completes.

## Tancament INFRA-02

Comparativa documentada de concurrència, integritat, migracions, persistència i cost; decisió PostgreSQL/Neon aprovada per l'Owner. Progrés proposat únicament INFRA-02. INFRA-01 (inventari de producció), INFRA-03 (implementació), mesures, còpies/recuperació i proves funcionals pendents. Validació d'aquest lliurable: concordança documental amb el codi i decisions anteriors, abast/percentatges del roadmap i referències. No s'han executat benchmarks, tests de runtime ni compilacions perquè no canvia cap fitxer executable. Impacte operatiu nul; rollback documental amb revert de la PR.
