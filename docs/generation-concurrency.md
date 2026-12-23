# INFRA-05 — Concurrència, cua i backpressure de generació

## Decisió i abast

El backend actual de Render és un únic procés escriptor amb PostgreSQL a Neon. Fins a implementar coordinació distribuïda i autorització per Master (GAME-02/03), una cua FIFO local al procés és suficient per controlar l'admissió de generacions sense afegir serveis, dependències ni cost d'infraestructura.

| Configuració | Valor inicial | Significat |
| --- | ---: | --- |
| `GENERATION_MAX_CONCURRENT` | 1 | Nombre màxim de casos en execució (incloses les cancel·lacions encara no liquidades). |
| `GENERATION_MAX_QUEUED` | 3 | Places addicionals d'admissió, a banda de les places d'execució. 0 elimina l'espera addicional. |
| `GENERATION_CHARACTER_CONCURRENCY` | 2 | Lots de personatges concurrents dins de cada cas (no és la cua de casos). |
| `GENERATION_GLOBAL_TIMEOUT_MS` | 600000 | Pressupost de generació propi de cada cas des que comença a executar-se. No inclou l'espera a la cua. |

Els límits són valors inicials conservadors, no una mesura de capacitat ni un SLA. Amb els valors predeterminats un cas s'executa, fins a tres esperen i les peticions addicionals es rebutgen. En configuracions amb múltiples places d'execució, la cua reserva un màxim total de places d'execució + espera; una reserva que encara no ha confirmat la persistència o una cancel·lació en liquidació pot retardar el despatx FIFO. No hi ha estimació d'ETA ni posició pública.

## Contracte i comportament

- `POST /game/{id}/start`: reserva una plaça de manera síncrona abans de persistir `GENERATING`. Només després de desar correctament s'inicia/despatxa el treball. Si falla el desament es retira la reserva i no es consumeix IA. La resposta continua sent 200 per a generació acceptada. Retorna 409 per a una partida ja iniciada o en cua i 429 amb missatge català quan no hi ha plaça; el lobby rebutjat no es modifica.
- `generationPhase: QUEUED` dins de l'estat existent `GENERATING` indica espera. `generationActive` (camp additiu a REST i Socket.IO) indica feina admesa al procés actual. En iniciar-se el cas es passa a les fases existents; no comptem l'espera en el timeout d'IA. Les UI antigues poden continuar interpretant GENERATING sense un estat de joc nou.
- `POST /game/{id}/generation/cancel`: torna a LOBBY sense eliminar participants, configuració ni checkpoints. També funcionen el reset i l'eliminació global existents; una escriptura de cancel·lació/reset fallida no cancel·la una feina que encara correspon a l'estat persistent.
- La cancel·lació elimina una feina que espera. Si ja s'executa, s'envia el senyal d'avortament i no se n'allibera la plaça fins que totes les tasques iniciades hagin acabat. Un cas reemplaçat no pot solapar-se amb la seva execució cancel·lada. Els lots paral·lels esperen tots els resultats (també quan un falla) abans d'alliberar la plaça. El límit de caràcters continua separat.
- Els checkpoints privats i la signatura de recuperació existents es mantenen. En reiniciar el procés es perd la cua i el seu ordre, no la partida ni els checkpoints desats. La UI permet reprendre explícitament una generació persistent sense feina activa; no s'inicia automàticament per evitar consum inesperat.
- La cua limita generacions de casos, no peticions del narrador, sessions, abús per usuari o quota global de tokens. Aquestes responsabilitats continuen a SEC-04, GAME-03 i AI-06. L'endpoint de cancel·lació segueix el model d'accés existent; l'autorització per propietari encara està pendent.

## Operació i transició

No es requereixen migracions SQL, ni canvis a Neon o Render. Una sola instància backend és requisit; els límits no són globals entre rèpliques. Abans d'escalar horitzontalment caldrà una cua/admissió distribuïda, leases i recuperació de propietat per partida. Si una crida no respecta el senyal d'avortament, la plaça continua ocupada per no superar la concurrència. Una cua aturada pot rebutjar noves peticions; cal investigar el transport abans de reiniciar.

Deploy només en una finestra sense generacions actives o en cua: el reinici interromp treball en memòria; el joc persistent es conserva i es pot reprendre. Backend primer; Master UI nova pot interpretar els camps additius, i manté el flux preexistent si no hi són. Revertir la PR torna a l'admissió anterior sense migrar dades; drenar la cua abans del rollback i reprendre explícitament qualsevol cas interromput. No modificar els límits de producció sense valorar les mètriques i quotes reals.

No canvia la selecció de model, la lògica del joc, els contractes de generació, ni la persistència. La prova de càrrega amb recursos reals, observabilitat i alertes (INFRA-06/08) són treballs separats. No s'han fet peticions reals d'OpenAI.

## Validació (2026-12-23)

- Typecheck i compilació del backend correctes; suite de 44 proves amb PostgreSQL 17.12 local: 44 correctes, 0 fallades.
- Regresió integral REST + Socket.IO amb SQLite i amb PostgreSQL local: ambdues correctes, incloent creació, incorporació, reconnexió, recuperació amb fixtures, pistes, pregunta, acusació, resolució i reset, així com saturació, cancel·lació en cua i rebuig sense mutació.
- Proves FIFO: admissió i confirmació, 409/429, capacitat configurable, promoció automàtica, fallades, cancel·lació de reserva, cancel·lació global, drenatge de feina en execució i recuperació explícita després de reinici.
- Typecheck i compilació de producció de Master UI correctes; no s'ha realitzat prova visual/AXE en navegador. Player UI no canvia el seu contracte de GameState.
- CI de la PR s'ha de revisar abans de fusionar. Les proves locals no constitueixen una prova de capacitat de Render/Neon ni de latència real del model.
