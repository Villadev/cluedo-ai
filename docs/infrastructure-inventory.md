# INFRA-01 — Inventari d'infraestructura i recursos

- Data de l'inventari: 2026-12-23. Èpica INFRA, P0.
- Base revisada: [main, be0494a](https://github.com/Villadev/cluedo-ai/commit/be0494a45fd5e03ec24bbaf238c8a09795637ab6).
- Evidència: lectura del repositori, consulta només de lectura a Render (workspace My Workspace confirmat per l'Owner, projecte Cluedo), consulta de metadades de Neon i documentació oficial. No s'han llegit valors de secrets, dades de partides ni logs de converses.
- Decisions prèvies: [AUTH-01](authentication-architecture.md), [GAME-01](multigame-access-audit.md), [INFRA-02](persistence-architecture.md). La infraestructura actual continua activa; aquesta tasca no modifica recursos, funcionalitat, secrets ni desplegaments.

## 1. Recursos i desplegaments reals

Render, projecte Cluedo, un únic environment retornat pel connector; nom formal d'entorn no exposat. Els tres serveis són web services Docker, regió Oregon, una instància configurada per servei, pla de compute Free, build plan Starter, no suspesos, amb context de build a l'arrel. El darrer deploy de cadascun consta com live i coincideix amb main be0494a. No equival a una prova de salut HTTP ni a un SLA.

| Servei | URL / panell | Dockerfile | Estat del darrer deploy (CET) |
| --- | --- | --- | --- |
| backend | [API](https://backend-veq8.onrender.com), [Render](https://dashboard.render.com/web/srv-d6gnakpdrdic73caccqg) | apps/backend/Dockerfile | live 23/12 15:35:39 |
| player-ui | [Player](https://player-ui.onrender.com), [Render](https://dashboard.render.com/web/srv-d6gs83bh46gs73dqsvbg) | apps/player-ui/Dockerfile | live 23/12 15:35:52 |
| master-ui | [Master](https://master-ui.onrender.com), [Render](https://dashboard.render.com/web/srv-d6gsa08gjchc73cckv80) | apps/master-ui/Dockerfile | live 23/12 15:36:03 |

- Auto-deploy per commit a main als tres serveis; PR previews desactivades; healthCheckPath buit; mode de manteniment desactivat. Els tres tenen exposició pública per la configuració observada. No hi ha Render PostgreSQL ni Key Value retornats en aquest workspace. Hi ha altres serveis aliens al projecte: no s'han inspeccionat.
- Les dues UI són SPA Angular construïdes amb Node 24.22.1 i pnpm 9.15.2, servides per Nginx (fallback index.html). REST i Socket.IO de totes dues apunten a l'URL de backend codificada als serveis Angular. El backend usa Node 24.22.1, pnpm latest i el directori /app/apps/backend; PORT predeterminat al codi 3000, EXPOSE 10000 al Dockerfile (no s'ha llegit el port efectiu).
- El backend és l'única font de veritat i comunica REST, Swagger /api-docs i Socket.IO. /health retorna estat ok però no prova persistència/IA; Render no té una ruta HTTP de health configurada. CORS té defaults locals i dominis de Render; la configuració efectiva pot diferir.
- No hi ha blueprint render.yaml, declaració d'infraestructura remota versionada ni entorn de preproducció Cluedo verificat. Docker Compose és només referència local i no declara volum ni injecta la clau requerida.
- GitHub Actions: .github/workflows/backend-generation.yml valida typecheck, tests i build del backend amb Node 22, filtrant canvis de backend/config; no valida automàticament les UI ni smoke tests de desplegament i un canvi exclusivament documental pot no activar-lo. Render desplega directament per commit, fins i tot si només canvia documentació (confirmat per l'històric dels tres serveis). No fusionar durant partides actives sense transició segura.
- Els Dockerfiles específics instal·len sense lockfile congelat, el backend usa pnpm latest i el lockfile està ignorat. Dockerfile arrel antic referencia libs i lockfile no presents a main. No és la ruta emprada pels serveis verificats. Reproduïbilitat i filtratge de deploys: INFRA-08.

## 2. Persistència, secrets i proveïdors

- [DbService](../apps/backend/src/services/db.service.ts) obre SQLite, DATABASE_URL com a camí de fitxer i default game.db al directori de treball (/app/apps/backend en el contenidor del repo). [GameStoreService](../apps/backend/src/services/game-store.service.ts) desa payload JSON, updated_at i ID, sense migracions ni versió. No es pot adjuntar disc persistent a un servei Free de Render: les escriptures locals no sobreviuen de manera fiable a deploy, restart o aturada per inactivitat. No és una inferència d'un test destructiu: és una limitació documentada del pla verificat. No s'ha comprovat l'estat de partides en viu ni s'ha inspeccionat el contingut de SQLite. Abans d'INFRA-03 comprovar necessitat de conservar partides i acordar una finestra segura; si cal recuperar dades del runtime efímer, cal dissenyar exportació segura (Free no ofereix SSH/shell).
- El repositori conté dos fitxers game.db versionats (arrel i apps/backend) i .gitignore no els exclou. No s'ha llegit el contingut binari; verificar amb dades autoritzades, evitar versionar partides i artefactes i definir purga/retenció i tractament de l'historial Git amb SEC-01/05 i INFRA-03/07. No esborrem fitxers ni historial en aquesta tasca.
- Només noms de variables directes retornats per Render: backend OPENAI_API_KEY, GENERATION_GLOBAL_TIMEOUT_MS, GENERATION_STEP_TIMEOUT_MS; player-ui cap; master-ui OPENAI_API_KEY. El connector no inclou grups vinculats ni valors. No pressuposem els valors efectius ni publiquem secrets. La clau de Master UI és un risc innecessari: el codi revisat crida el backend, no OpenAI; investigar si s'usa o es pot injectar a la build i retirar/rotar amb SEC-03, sense alterar producció ara. No s'ha constatat cap filtració.
- OpenAI: clau del servidor; model de generació seleccionable, narrador usa default gpt-6-luna si no hi ha override. Defaults de codi: pas 90 s, global 600 s, lot 4/concurrència 2 i límits de tokens per fase. Són configuracions de codi, no límits productius; els dos timeouts poden estar modificats a Render. Quota i factura OpenAI no consultades; no hi haurà cost d'inferència de plataforma en llançament públic segons roadmap.
- Neon: inicialment la connexió estava limitada a RemenaApp, no s'han consultat dades. Després de reconnectar, la cerca de projectes per cluedo no en retorna cap. L'Owner confirma que cal crear un projecte nou propi de Cluedo durant INFRA-03, no reutilitzar l'altre. Seleccionar regió pròxima a Oregon si és disponible i verificar latència; entorns aïllats segons INFRA-04.
- Clerk aprovat però no implementat; cap credencial directa Clerk a Render ni integració al codi. No s'ha creat cap recurs Clerk en aquest inventari. Cloudinary i altres serveis no són dependències d'execució verificades de Cluedo.

## 3. Límits i consum

Pla Free Render: cost base de compute 0 USD/mes per servei; no és factura real, atès que les quotes i possibles extres de workspace no estan disponibles al connector. Límit públic de 750 hores de compute gratuït per workspace/mes, compartit entre serveis Free. Es consumeixen mentre estan en execució; si els tres Cluedo estiguessin actius simultàniament, 750/3 = 250 h (10,4 dies) sense comptar altres serveis. Pausa per 15 min d'inactivitat, arrencada aproximada d'1 min, aturada dels serveis Free en esgotar les hores; transferència i minuts de build també tenen quotes compartides i poden comportar càrrecs o suspensió/aturada de builds. Render pot limitar trànsit sortint elevat, incloent Neon/OpenAI. No mantindrem els serveis artificialment desperts.

Mètriques de Render del backend, consulta del 16/12 14:00 UTC al 23/12 14:00 UTC, resolució 1 h: cpu_limit 0,15 CPU, memory_limit aproximadament 512 MiB; quatre mostres de memòria 33,2–51,0 MiB (màxim aproximat 10% del límit); no hi ha mostres CPU usage, latència, HTTP count ni instance count en aquesta finestra. Consulta més fina 23/12 12–14 UTC, resolució 5 min: 7 mostres CPU usage aproximadament 0,00014–0,00049 CPU i 11 mostres memòria 31,7–38,6 MiB; cap mostra HTTP ni latència. Hi ha 9 punts de bandwidth_usage en la consulta setmanal, no una factura ni el consum mensual total. Mostres disperses; no permeten afirmar capacitat, disponibilitat, càrrega habitual ni nombre de partides simultànies. No s'han executat proves de càrrega ni peticions de cost.

Referències de tarifa/limitació consultades el 23/12/2026: [Render Free](https://render.com/docs/free), [discos](https://render.com/docs/disks), [tarifes](https://render.com/pricing). Neon Free és l'opció inicial a verificar durant INFRA-03 segons [INFRA-02](persistence-architecture.md); no s'ha contractat ni creat.

## 4. Pressupost i objectius operatius

**Pressupost aprovat per l'Owner: mantenir la despesa actual, sense noves contractacions ni ampliacions sense aprovació.** Els tres serveis tenen cost base gratuït verificat; factura i consum compartit (hores, build, amplada de banda, impostos o extres) són desconeguts, no assumir que el cost real total sigui 0. No consultar valors de pagament. Abans de qualsevol canvi de pla, verificar Monthly Included Usage/Billing al dashboard i obtenir aprovació explícita. Distingir infraestructura i IA; no executar benchmarks reals de pagament.

Objectius inicials proposats (no SLO mesurats ni compromís comercial; validar/ajustar amb Owner, INFRA-05/06/07/08):

| Indicador | Objectiu inicial / alerta | Validació |
| --- | --- | --- |
| Durabilitat | Cap pèrdua d'escriptura confirmada per deploy/restart; RPO 0 per canvi planificat | migració, exportació/importació i restart en entorn de prova |
| Recuperació | RTO de servei després d'incident <= 30 min com a objectiu beta; RPO de desastre a definir segons retenció i restauració real de Neon | prova de restauració INFRA-07 |
| Latència REST | p95 <= 500 ms per operacions sense IA amb serveis calents; mesurar cold start per separat | fixtures i mètriques INFRA-06/08 |
| Reconnexió | recuperar sessió i estat en <= 10 s després que el backend torni a estar disponible | GAME-09, INFRA-08 |
| Capacitat | primer objectiu de prova: dues partides amb 17 participants cadascuna; cap filtració ni pèrdua d'escriptures | GAME-09, INFRA-05/08, sense OpenAI real |
| Saturació | revisar CPU/memòria >= 80% durant 15 min, errors 5xx i cues pendents; no augmentar instàncies automàticament | INFRA-05/06 |
| Pressupost | revisar consum al 70% i 90% de cada quota i abans de qualsevol despesa | INFRA-06/OWNER-06 |
| Generació | conservar timeouts/reintents/checkpoints; mesurar p95 i errors sense prometre temps d'IA no provat | INFRA-05, UX-04 |

No hi ha SLA de producció ofert al pla Free. Disponibilitat comercial queda condicionada per les proves i una decisió explícita de cost. Valorar UI com a static sites per alliberar hores de compute, conservar Nginx/SPA fallback/URLs i reconnectar clients si es canvien; qualsevol canvi d'allotjament requereix pla de compatibilitat (INFRA-04/08), no és part d'aquesta PR.

## 5. Riscos i següent increment

| Prioritat | Risc | Acció |
| --- | --- | --- |
| Crítica | SQLite efímer i desplegament automàtic en qualsevol merge | INFRA-03: adaptador asíncron + migració segura a Neon; no activar sense còpia/validació, compatibilitat i finestra autoritzada |
| Alta | Pla Free, hores compartides, cold starts, sortides a Neon/OpenAI | INFRA-04/05/06/08: mesurar, alertar, valorar static sites i revisar pressupost |
| Alta | Estat i cues del motor, orquestrador i Socket.IO en memòria; una sola instància | No escalar horitzontalment fins a resoldre aïllament i coordinació, GAME-03/06/09 i INFRA-05 |
| Alta | Health HTTP no configurat, CI parcial, deploy directe, lockfile absent | INFRA-06/08; health/readiness sense exposar dades ni disparar IA |
| Alta | Clau OpenAI al servei Master UI, fitxers DB versionats | SEC-01/03/05, INFRA-03/07; inventari i correccions en PR separades |
| Alta | Sense proves de restauració ni política de caducitat, active games desconegut | INFRA-07 i migració: confirmar dades a conservar i validar recuperació sense exposar payloads |

Porta abans d'activar PostgreSQL: projecte Neon Cluedo independent, pla/quotes i regió verificats, export coherent si hi ha partides a conservar, prova d'import idempotent i equivalència, compatibilitat de REST/Socket.IO/UI, comprovacions de reinici i rollback, i autorització de finestra sense partides. Si no es pot garantir la continuïtat, no fusionar/activar el canvi funcional. GAME-02 implementarà propietat i invariant sobre la nova persistència coordinadament. No obrir accés públic fins a resoldre bloquejos de GAME/SEC i model de cost d'IA.

## 6. Validació del lliurable

Inventari contrastat amb configuració real dels tres serveis, desplegaments i mètriques disponibles, codi i límits oficials; pressupost acordat, objectius operatius inicials proposats i responsables identificats. Limitacions explícites: factura/ús mensual efectiu i entorns/grups secrets no exposats pel connector; no s'han comprovat partides actives, resposta HTTP en viu, ni restauració, càrrega real o SLO. Són comprovacions operatives abans d'activar INFRA-03/04/06/07/08, no evidència inventada de salut ni proves de migració. No hi ha codi executable modificat, de manera que typecheck, build i suites funcionals no són aplicables al lliurable documental; no es fan proves reals d'IA. Impacte funcional nul, però merge a main pot reconstruir els tres serveis i perdre dades SQLite: fusionar només quan l'Owner confirmi que és segur. Rollback documental per revert, que també pot provocar redeploy. Cap fusió ni desplegament manual autoritzat.
