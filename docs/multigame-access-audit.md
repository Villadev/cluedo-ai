# GAME-01 — Auditoria de multipartida i control d'accés

- Data: 2026-12-23. Èpica GAME, fase 1, P0.
- Base de revisió: `main` al commit [6df6cdb](https://github.com/Villadev/cluedo-ai/commit/6df6cdb48495265ac90176c04ef9d4c069b7a459).
- Dependència de disseny: [AUTH-01](authentication-architecture.md), Clerk independent per projecte. No hi ha autenticació Clerk activa.
- Abast: auditoria estàtica de codi i contractes; no s'han fet peticions contra producció, proves d'intrusió ni crides d'IA amb cost. No es modifica el comportament del joc.

## Veredicte

El joc ja és multipartida **a nivell d'identificador i persistència**, però no a nivell de propietat, autorització ni aïllament complet d'execució. El gameId selecciona un registre, no acredita cap permís. És una base aprofitable: no cal reescriure el motor. No s'ha de publicar el servei a usuaris nous fins a resoldre els bloquejos crítics. Les troballes són verificables per lectura de codi; l'exposició efectiva a Internet, configuració de Render, dades actives i capacitat real no s'han verificat.

## Estat actual i troballes

Els enllaços següents són relatius al repositori i remeten als fitxers revisats.

| ID / prioritat | Evidència i conseqüència | Tasques de resolució |
| --- | --- | --- |
| G01-A / crítica | [app.ts](../apps/backend/src/app.ts) munta /game sense autenticació; [game.routes.ts](../apps/backend/src/routes/game.routes.ts) no incorpora autorització. No hi ha propietat a [game.types.ts](../apps/backend/src/types/game.types.ts) ni a SQLite. Les operacions de Master no tenen identitat verificada. | AUTH-03/05, GAME-02/03, SEC-02 |
| G01-B / crítica | [game-engine.ts](../apps/backend/src/engine/game-engine.ts), getPublicState publica codis de tots els participants i isAssassin sense restricció; accepta playerId del client per retornar la fitxa sencera. getParticipants retorna caràcters complets i indicador d'assassí; getSolution no verifica FINISHED; getCluesForRound retorna pistes futures i isTrue; getDebugData inclou Game complet i checkpoints; listAllGames retorna payloads complets. getGameStateInfo inclou result sempre que hi hagi solution (getGameResult no exigeix FINISHED). | GAME-03/04/05, SEC-02 |
| G01-C / crítica | [socket.ts](../apps/backend/src/websocket/socket.ts): handshake.query governa socket.join sense credencial; resync_request, update_difficulty i question accepten identificadors del payload sense vincular-los a la connexió. L'accés a una sala no és autorització. L'estat compartit conté el result de l'engine; generation_progress difon errors a la mateixa sala. player_joined envia Player complet (incloent code si existeix). | AUTH-03, GAME-03/04/05, SEC-02 |
| G01-D / crítica | makeCode deriva codis de nom + prefix UUID (8/6 hex); resolveSession accepta codi o UUID i només retorna IDs; no hi ha sessió temporal, expiració, revocació ni secret independent. Els codis de participant no poden servir de credencial segura: també figuren a les vistes compartides. GET resolve duu els codis a la URL. | GAME-04, SEC-03/04 |
| G01-E / crítica | deleteAllGames cancel·la totes les generacions i trunca la taula. Master UI té deleteAllGames accessible i deleteGame(id) crida una ruta DELETE /game/:id que no existeix a main; el control-center esborra la selecció local fins i tot si aquesta petició falla. No hi ha eliminació individual efectiva, propietat, ni garantia d'una partida no terminal per Master. | GAME-02/03/06/07 |
| G01-F / alta | GameStoreService.save fa upsert del JSON sencer; appendChatMessage és una actualització SQL puntual per ID (no actualitza la columna updated_at). No hi ha versió de registre ni transacció que abraci les operacions de negoci. En un procés, les operacions síncrones i la relectura de l'engine després de la IA redueixen sobreescriptures; no són garantia entre processos, REST i Socket.IO o en cicles de reset. | GAME-02/03/09, INFRA-02/03 |
| G01-G / alta | socket.ts té cues de preguntes per gameId i una cua de sortida global amb waitForQueueToDrain global: una partida pot retardar el progrés d'una altra. REST ask/accuse i force-next-round no passen pel mateix serialitzador. askQuestion torna a comprovar estat, ronda i jugador després de la IA, encara sense revisió de cicle/sessió; makeAccusation ja avança el torn i el controlador torna a cridar nextTurn quan no ha acabat. No s'ha verificat concurrència efectiva amb proves. | GAME-03/06/09, INFRA-05 |
| G01-H / alta | [case-orchestrator.service.ts](../apps/backend/src/services/case-orchestrator.service.ts): active és un Map per gameId, AbortController i checkpoints privats al JSON; cancel i cancelAll existeixen. Però recent selecciona fins a tres registres de tota la BD (murder o checkpoint), incloent víctima, i ho usa per variar seeds i noms; no hi ha límit de propietari. El narrador rep getPublicState amb la fitxa del jugador i isAssassin i publica la resposta al xat compartit (risc de filtració per context). | GAME-03/06/07, SEC-01/02/04 |
| G01-I / alta | [error-logger.ts](../apps/backend/src/utils/error-logger.ts) manté els darrers 100 errors globals sense gameId al registre, getDebugData els retorna tots amb stack. [telemetry.service.ts](../apps/backend/src/services/telemetry.service.ts) filtra lectures per gameId, però events tenen límit global i gameTotalTimes no té expiració individual. Cues per partida no s'eliminen en acabar, reset/delete no invaliden les connexions ni tota la feina de narrador en curs. Logs de socket inclouen payloads i fragments del xat. | GAME-06/07/08, SEC-01/05, INFRA-05 |
| G01-J / alta | Les UI guarden gameId/playerId a sessionStorage, no credencials. El guard del Master comprova només gameId; el del Player admet una ruta amb gameId sense sessió. game-page pot combinar ID de ruta amb participant emmagatzemat. El quadern desat usa clau fixa cluedo_detective_notes; risc de barreja en canviar partida/participant. Les cues, estat, xat i resync s'han de buidar i vincular al context verificat, incloent respostes HTTP tardanes. | GAME-04/05, AUTH-05/06 |
| G01-K / alta | L'esquema [db.service.ts](../apps/backend/src/services/db.service.ts) és SQLite games(id PK, payload TEXT, updated_at TEXT). No hi ha compte, índex de propietari, sessió, caducitat, taula de mètriques mínimes ni migració versionada. FINISHED conserva el cas; reset reusa ID i elimina lògicament gran part del JSON, no és purga/retenció verificada. Docker Compose no declara volum; la durabilitat real a Render és desconeguda. | GAME-02/06/07/08, INFRA-01/02/03/07 |

### Fonaments que cal preservar

- Cada creació genera UUID nou; getById, save i appendChatMessage seleccionen per ID. Els jugadors es busquen dins del joc seleccionat. Només s'afegeixen a LOBBY; hi ha límits i comprovacions d'estat.
- La generació i checkpoints estan identificats per partida i signatura; recuperació després d'interrupció i cancel·lació es poden aprofitar. No hi ha un MAIN_GAME global. Hi ha un singleton del motor, no un únic objecte Game compartit.
- El transport emet a la sala amb gameId, la seqüència de xat és dins Game i la publicació de pistes té ID/idempotència. Preserveu la semàntica en substituir autorització, no els payloads privats actuals.
- CORS limita orígens de navegador, no acredita identitat ni substitueix els controls d'accés. Les UI separades tampoc són frontera de seguretat.

## Inventari REST i política objectiu (29 rutes)

Base /game. Actualment cap de les rutes següents té middleware d'identitat/rol; les validacions Zod i les regles d'estat no són verificacions de dret d'accés. La taula agrupa les rutes declarades a game.routes.ts i els mètodes a [game.controller.ts](../apps/backend/src/controllers/game.controller.ts).

| Rutes | Permís objectiu / resposta |
| --- | --- |
| GET /resolve | Preentrada limitada a informació mínima de partida incorporable; separar la recuperació amb credencial independent de participant i sense secrets en URL. Límit d'intents i errors no reveladors. |
| POST / | Master actiu autenticat, creació transaccional amb màxim una partida no terminal. |
| GET / | Master: només partida/es pròpies i resum mínim. Owner: mètriques/resum administratiu per API separada, no payloads complets. |
| DELETE / | Retirar operació global del recorregut normal; cap Master pot eliminar partides d'altres. Si cal administració excepcional, política Owner explícita, auditada, amb proteccions destructives. |
| PATCH /:id/settings; POST /:id/start, /:id/play, /:id/force-next-round, /:id/reset, /:id/clues/:clueId/publish | Master propietari + estat vàlid. Substituir reset/reutilització per cicle amb invalidació de sessions i feina antiga o nou ID. |
| POST /:id/join | Invitació de partida vàlida, LOBBY; emetre sessió de participant temporal i no revelar codis d'altres. Master propietari pot convidar/afegir segons flux definit, no suplantar identitats. |
| POST /:id/ask, /:id/accuse | Participant verificat de la partida; obtenir playerId de sessió (no del body), validar tipus real i regles del motor. Comanda unificada REST/WS. |
| GET /:id/instructions, /:id/intro, /:id/options, /:id/chat, /:id/state, /:id | Propietari o membre verificat, DTO segons rol i estat. Instruccions genèriques poden separar-se en un recurs públic sense dades del joc. ID de ruta mai tria actor. |
| GET /:id/clues/round/:roundNumber | Master propietari: planificades; Player: només publicades (també les publicades anticipadament), sense isTrue ni fets privats. |
| GET /:id/players/:playerId/secret | Master propietari o el mateix participant verificat; no per ID arbitrari. |
| POST /:id/timeline/log | Preferir esdeveniments interns derivats del motor; si hi ha necessitat del client, limitar actor, tipus i contingut. Revisar consumidor Player abans de retirar. |
| GET /:id/debug, /:id/timeline, /:id/questions | Master propietari amb projeccions mínimes segons ús; logs filtrats, checkpoints/secrets del servidor exclosos per defecte. |
| GET /:id/players, /:id/users | Propietari o membre verificat; rosters diferenciats, altres participants públics mínims, fitxa privada pròpia, sense codis ni culpable abans de resolució. |
| GET /:id/solution | Master propietari segons necessitat del control; Player només FINISHED i dins finestra final. |
| DELETE /:id/users/:userId | Master propietari segons estat, o el participant únicament per abandonar ell mateix segons política. Revocar sessió i connexions. |

Afegir eliminació/cancel·lació individual autoritzada (GAME-06); no substituir-la per DELETE global. Actualitzar Swagger i contractes de les dues UI en el canvi funcional. El servei Player també declara una crida /:id/question que no correspon a la ruta /ask; el camí de xat habitual usa Socket.IO. Verificar consumidors actius abans de canviar contractes.

## Política Socket.IO objectiu

| Esdeveniment / connexió actual | Contracte objectiu |
| --- | --- |
| handshake i sala gameId | Verificar token actual de Clerk per Master o credencial temporal Player; validar partida i afiliació abans de room join. Identitat server-side a socket.data, no query com a prova. |
| resync_request | Revalidar sessió, pertinença i cicle; generar DTO propi i xat autoritzat; rebutjar qualsevol ID discrepant. |
| update_difficulty | Només propietari autenticat i LOBBY, mateixa política que PATCH settings. |
| question | Només el participant verificat, validar missatge, revalidar abans d'encuar i executar; límits, idempotència, confirmació d'error; no acceptar actor del payload. |
| connected / disconnect / reconnexió | Reemetre credencial vigent, invalidar en logout/revocació/caducitat/bloqueig, expulsió, reset o purga; netejar treball/cues. |
| player_joined / game_state_update / game_started / chat_message / generation_progress | Separar sala comuna, de Master i canals privats de participant; payloads acotats, sense errors detallats ni secrets en sala comuna. Persistir abans d'emetre quan pertoqui; revisar emissors reals i consumidors. |

Fer comandes serialitzades per partida, compartides per REST i WS; ordenar persistència i emissió, protegir versions/cicle i deduplicar treball. Una partida lenta no ha d'impedir el progrés d'una altra. Si s'escala a més d'un procés, els maps i les sales locals no són suficients: coordinació duradora, locks/versions transaccionals, cues i distribució d'esdeveniments són decisions INFRA-02/03/05, no canvis d'aquesta auditoria.

## Model lògic proposat per GAME-02/04

Clerk aporta identitat d'account, no permisos del joc. Backend transforma la identitat verificable en users.id intern (AUTH-01) i comprova role/status; Player no es registra. Owner no és automàticament Master de totes les partides.

- games: ID, owner_user_id (FK users.id), estat/cicle i timestamps consultables, versió, caducitat; preservar payload JSON inicialment si INFRA-02/03 ho permeten. No inventar propietaris de partides antigues. Afegir camps de manera additiva.
- Invariant atòmic a la BD: una partida no terminal per owner_user_id, incloent LOBBY, GENERATING, PLAYER_INFO i PLAYING. Per exemple índex únic parcial sobre propietari per estats no terminals en el model relacional seleccionat; creació i transicions en transacció, conflicte 409 i retorn de l'activa al seu propietari. No fer únicament read-then-create al servei. FINISHED i abandonades són terminals; la finestra final no ocupa quota activa. Definir reset per no reobrir una partida terminal violant la restricció.
- participant_sessions: ID intern, gameId, participantId, cicle, credencial aleatòria independent del codi d'invitació amb digest al servidor, timestamps d'expiració/revocació; cap valor secret en llistats, URL, logs o payloads comuns. Validar gameId + participantId + cicle a cada acció. Recuperació amb credencial privada, rotació i invalidació; dissenyar UX i emmagatzematge de client amb SEC-03.
- Mètriques agregades mínimes abans de purgar, transacció/idempotència quan s'implementi GAME-07/08. Cap ús de casos privats d'altres Masters per evitar repeticions: variació amb aleatorietat, o senyal mínima no narrativa si s'aprova la retenció; revisar checkpoints i prompts.

SQLite és la realitat actual; no s'ha decidit PostgreSQL/Neon. Coordinar INFRA-02 abans del model físic i INFRA-03 abans del canvi de motor. Confirmar necessitat de durabilitat, suport a còpies, migració versionada, concurrència, capacitat real i cost. No assumir una base de dades diferent.

## Seqüència segura de lliurament

1. Aquesta PR: només document i seguiment GAME-01. Zero canvis executables. No resol encara les vulnerabilitats descrites.
2. INFRA-02: decisió de persistència coordinada amb AUTH/GAME; inventari de desplegament i durabilitat (INFRA-01). Preparar model i migracions additives, proves de rerelectura de JSON antic, transaccions i rollback. No activar ni substituir l'emmagatzematge.
3. Fondaments AUTH-02/03/05/06 + GAME-02/03/04/05: coordinar els lliurables inseparables. Es poden integrar additivament o darrere de bandera OFF, però no considerar complet un flux parcial. Implementar propietat, sessions Player, permisos i DTOs REST/WS, creació i recuperació, selectora de Master, invitar i jugar, cancel·lació individual i clients amb reconnexió. Incloure correccions essencials de GAME-06/09 si calen per al canvi segur. Preveure compatibilitat de versions sense deixar una ruta o event antic com a bypass.
4. Abans d'activar: verificar regressió íntegra amb fixtures i dues partides independents, CI; comprovar estat de partides actives amb Owner. Les partides legacy sense propietari ni credencial segura no es poden reclamar només sabent gameId o codi actual. No assignar-les automàticament. Si no hi ha mecanisme de transició verificable, mantenir el flux privat actual fins a una finestra autoritzada sense partides actives; congelar noves creacions durant tall acordat i verificar recuperació/còpia abans de canviar. Actualitzar backend i les dues UI coordinadament, exigir actualització segura de clients antics, verificar salut i recorregut complet. No activar si queda un bypass legacy.
5. Rollback: abans d'activar, desactivar fonaments additius o revertir la PR (preservant dades). Després d'activar, no reobrir rutes no autenticades ni tornar a assignar dades a partides anònimes: mantenir versió compatible segura, tancar temporalment creació/accés afectat si cal i recuperar amb Owner. GAME-06/07/08 completen caducitat, resolució i retenció verificable. No desplegar ni fusionar sense autorització.

## Matriu de verificació per a la implementació

| Escenari | Criteri |
| --- | --- |
| Identitat Master | Sessió Clerk absent/invàlida/revocada, compte bloquejat, rol canviat; negar HTTP i WS, sense escalada a Owner. |
| Propietat | Masters A i B creen jocs independents; dues creacions simultànies del mateix Master només deixen una activa; no llistar/llegir/modificar/cancel·lar B amb A, tampoc per ID conegut. |
| Player | Join amb invitació vàlida, sense Clerk; recuperació amb secret propi; IDs alienes, codi ambigu, caducitat, revocació i expulsió no donen accés. Reconnexió legítima conserva partida i xat. |
| Privacitat | Verificar tots els DTOs HTTP i esdeveniments (incloent estat inicial i resync) en LOBBY/GENERATING/PLAYER_INFO/PLAYING/FINISHED; no filtrar culpable, fitxes alienes, codis, pistes futures, checkpoints ni logs d'altres jocs. |
| Accions | Dues partides simultànies amb preguntes/accusacions/publicació/avanç via REST i WS; ordre, idempotència, sense doble torn ni bloqueig global. Una resposta antiga no modifica partida reset/refeta. |
| Persistència | Reinici/reconnexió, recuperació checkpoints, concurrència, migració de fixtures legacy, backup/restore; dades antigues no reclaman propietat insegura; cancel·lació/expiració/purga no ressuscita registres. |
| UI | Creació, registre, invitació enllaç/QR, reconnexió, canvi de partida, neteja de notes/xat/estat, respostes tardanes, resolució; mateix recorregut de producció abans d'activació, sense rutes alternatives després. |
| Operació | Límit i cancel·lació de generació/narrador, càrrega independent, resum idempotent abans de purga; testejar sense crides reals d'OpenAI. |

Cobertura existent revisada: generation.test.ts comprova generació amb fixtures, recuperació, reset/cancel·lació i Swagger; clue-publication.test.ts inclou idempotència, recuperació de pistes i resposta en vol mentre el Master publica. No s'ha identificat una suite d'integració REST/Socket.IO amb dos Masters i sessions reals, encara inexistents. No es dona per superada la suite de regressió, el typecheck ni les compilacions: no s'han executat en aquesta auditoria documental sense canvis de runtime. El workflow backend-generation.yml es dispara per paths de backend/config/CI i no per aquesta PR documental. Per qualsevol PR funcional posterior són porta de fusió.

PRs obertes revisades: #182 (pistes/seguiment) i #186 (UI de pistes, esborrany); no cobreixen la propietat ni autorització. Revalidar divergències de main abans de la implementació.

## Tancament GAME-01

Criteri d'auditoria: inventari de gameId, persistència/recuperació, estat compartit, sessions, REST i Socket.IO completat per lectura de codi; riscos, responsables, política objectiu, pla de transició i verificacions documentats. Les proves de funcionament i d'accés negatiu són pendents per les tasques d'implementació; no s'ha auditat la configuració efectiva de producció ni s'ha verificat cap explotació. Progrés proposat únicament GAME-01; resta de GAME i AUTH sense canvis.

Impacte operatiu de la PR: cap; documentació i roadmap. Revertir la PR reverteix només documents. No implica activació de Clerk, canvis de dades ni desplegament manual.
