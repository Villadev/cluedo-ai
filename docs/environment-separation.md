# INFRA-04 — Separació d’entorns

Data: 2026-12-23. Èpica INFRA, P0. Increment de disseny aprovat per l’Owner: **definir els tres entorns ara; activar preproducció més endavant**. No es creen serveis, no es canvien secrets ni es desplega. La separació operativa encara no és completa.

Dependències: [INFRA-01](infrastructure-inventory.md), [INFRA-02](persistence-architecture.md), [INFRA-03](postgres-migration.md). No requereix Clerk ara. AUTH, SEC i INFRA-08 hauran de respectar aquesta separació.

## 1. Estat verificat i riscos

- Base de revisió: main `15ee0d1baf4286a9ce9897f80a20599aea326c16`. Render, workspace My Workspace: continuen existint els tres serveis backend, player-ui i master-ui del projecte, sense serveis Cluedo addicionals identificats. L'inventari INFRA-01 documenta el desplegament automàtic de main i les quotes Free compartides. No s'ha consultat la factura ni s'han llegit secrets.
- Neon Cluedo AI (`royal-wave-20587874`): branca production (`br-restless-truth-bfq680m2`) i branca infra-03-validation (`br-muddy-band-bfrvr9z7`), PostgreSQL 17. Consulta de només lectura a la branca de validació: BD cluedo, 0 partides i 1 migració registrada. No és una preproducció activada ni s'ha verificat el seu rol d'aplicació. No s'han consultat dades de producció.
- Les apps Angular no tenen configuració d'URL per entorn. REST i Socket.IO, a les quatre classes de servei corresponents, apunten a https://backend-veq8.onrender.com. Els enllaços d'invitació generats a Control Center i Participants de master-ui apunten a https://player-ui.onrender.com. Una UI executada localment pot afectar producció: **no executar accions locals contra el backend publicat per fer proves**, fins corregir aquestes rutes.
- El backend usa `PERSISTENCE_DRIVER` (SQLite per defecte), `DATABASE_URL` (fitxer SQLite), `POSTGRES_URL` (runtime PostgreSQL), `POSTGRES_MIGRATION_URL` (migrador explícit, connexió directa) i `CORS_ORIGIN`. El valor CORS per defecte inclou orígens locals i publicats, i l'exemple .env només inclou Player local. No és una política aïllada per entorn. No s'ha verificat el valor efectiu a Render.
- Docker Compose local és una referència de tres contenidors, no injecta totes les variables ni resol els endpoints d'Angular. Els Dockerfiles de les UI compilen la configuració production i el backend requereix OPENAI_API_KEY. No hi ha un mode de runtime d'IA desactivat explícitament al gateway; les proves de backend sí que usen fixtures. Els contenidors fan COPY . .; revisar exclusions de .env, fitxers DB i secrets abans de builds amb context local.

## 2. Matriu d'entorns objectiu

| | Desenvolupament (local) | Preproducció (definida, inactiva) | Producció (activa) |
| --- | --- | --- | --- |
| Propòsit | Canvis ràpids, fixtures, depuració | Validació d'un candidat de lliurament amb fluxos reals sense dades reals | Joc actual |
| Codi | Branca de feina | SHA candidat fixat, abans de fusionar | main; continua el mecanisme actual fins INFRA-08 |
| Backend | http://localhost:3000 | URL pròpia, pendent de triar allotjament | https://backend-veq8.onrender.com |
| Player | http://localhost:4200 | URL pròpia | https://player-ui.onrender.com |
| Master | http://localhost:4300 | URL pròpia | https://master-ui.onrender.com |
| Dades | SQLite local descartable; PostgreSQL 17 de prova dedicat per paritat i CI | PostgreSQL 17, branca/BD aïllada amb dades sintètiques | Neon Cluedo AI, production, cluedo |
| Accés | Loopback per defecte; accés LAN només conscient i controlat | Privat/restringit; no publicar fins controlar accés | Accés actual; reforç AUTH/GAME/SEC pendent |
| IA | Fixtures; proves reals només amb clau de desenvolupament i autorització de cost | Fixtures per defecte; clau exclusiva i cost autoritzat si s'aprova prova real | Configuració actual; no s'amplia consum |
| Clerk (futur) | Instància de desenvolupament | Instància no productiva i credencials separades; validar model de Clerk a AUTH | Instància productiva independent |
| Desplegament | Manual local | Manual i explícit del candidat; sense autodesplegar totes les branques | Actual Render; no fusionar durant partides actives sense transició segura |
| Cost | Sense nou allotjament contractat | No contractat; validar pla i quotes abans d'activar | Pressupost existent sense ampliació |

No es decideix ara si preproducció serà local amb Docker o allotjada. Si s'utilitza Render Free, les hores de compute i altres quotes són compartides amb producció i altres serveis del workspace; cal contrastar consum real abans de crear serveis. Si es fa local, proposar ports diferenciats (p. ex. 13000/14200/14300) per no barrejar orígens i sessions amb desenvolupament. No mantenir serveis artificialment desperts. La branca Neon de validació és una candidata no productiva, subjecta a confirmar aïllament i rols, no una rèplica que s'ha de sincronitzar amb production.

## 3. Contracte de configuració i secrets (objectiu, no implementat)

- **Backend:** identificar explícitament l'entorn amb un valor proposat `APP_ENV=development|staging|production`, independent de NODE_ENV (staging també pot usar un build de producció). Introduir-lo de manera compatible amb el runtime actual; no inferir que ja existeix. La configuració de cada entorn ha de ser explícita i validada a l'arrencada, sense fallback entre bases de dades ni orígens.
- **UI:** centralitzar per aplicació les URL públiques de backend i Player, amb una única URL per REST i Socket.IO. Configuracions Angular diferenciades; producció conserva les URL actuals, desenvolupament usa localhost, staging exigeix la seva URL no productiva. Migrar també els enllaços d'invitació de Master. No desar secrets en cap fitxer compilat ni JavaScript del navegador. La prova d'acceptació ha d'inspeccionar configuració i trànsit real de les tres compilacions. Origen propi per entorn evita reutilitzar sessions del navegador.
- **CORS:** permetre només els orígens Player/Master de l'entorn corresponent (i Owner quan existeixi). Validar REST i Socket.IO per separat. CORS no és autenticació; preproducció allotjada necessita barrera d'accés real perquè les rutes actuals encara no tenen l'autorització comercial completa.
- **Persistència:** SQLite local en fitxer no versionat; PostgreSQL de desenvolupament/CI descartable, staging amb schema versionat i dades sintètiques; producció conserva l'endpoint i rol actuals. Usar rols/credencials diferents per entorn, amb privilegis mínims. Configurar POSTGRES_URL únicament al backend; POSTGRES_MIGRATION_URL directe únicament a l'operació de migració autoritzada. Verificar de forma explícita destinació (host/branch/BD) i entorn abans de migrar o executar proves; prohibir URL productiva en configuracions i tests no productius. No clonar/restaurar dades o secrets productius a staging.
- **Secrets:** .env local ignorat, exemples només amb placeholders, secrets per entorn a magatzem segur; no copiar secrets amb Docker ni versionar-los. GitHub Actions només fixtures/credencials de la BD descartable i sense secrets productius. Render backend és l'únic servei que necessita credencial d'IA i DB; revisar la clau històrica a Master UI durant SEC-03, sense tocar-la ara. Separar credencial d'IA de producció de les proves; proposar un bloqueig explícit de transport real per defecte a desenvolupament/staging, verificat amb fixtures. No executar crides amb cost sense permís.
- **Clerk:** quan s'implementi AUTH, separar credencials, URL de callback, orígens i usuaris entre producció i no producció, sense compartir amb Remena ni cap altra app. Determinar amb AUTH si preproducció necessita una instància addicional; no crear-la ara.

## 4. Activació posterior i portes de validació

1. Acordar allotjament i pressupost de staging amb l'Owner (sense canviar la quota o el pla actual). Confirmar que no s'afecta la disponibilitat de producció. Definir URLs i barrera d'accés.
2. En PR a main, centralitzar URLs, convidats, configuració CORS i secrets des de valors separats per entorn; conservar els endpoints i comportament productius. Afegir plantilles sense secrets i exclusió del context de build; bloquejar connexions no productives a producció. No activar ni desplegar manualment sense autorització.
3. Preparar PostgreSQL no productiu. Validar l'endpoint i rol de la branca infra-03-validation si es reutilitza, o crear entorn nou sense dades productives amb aprovació si comporta cost. Aplicar migracions versionades i verificar schema; no reutilitzar credencials de production.
4. Compilar Player i Master per cada configuració i validar typecheck, proves de backend amb SQLite i PG, build, REST i Socket.IO. A staging privat, provar creació, incorporació, invitacions, reconnexió, generació amb fixtures, pistes, acusacions i resolució; comprovar que les peticions i les escriptures van únicament a staging. Verificar que la configuració incorrecta falla de forma segura.
5. Validar promoció del SHA candidat i compatibilitat de migració. INFRA-08 definirà automatització CI/CD; mentre main desplegui directament a Render, fusionar només amb autorització i finestra segura. En cas d'error de staging, aturar exclusivament els serveis de staging; no reconfigurar producció. Mantenir preproducció inactiva fins aprovació.

## 5. Estat del lliurable

Disseny dels tres entorns i contracte d'aïllament documentats; comprovació del repositori, inventari de serveis i consulta de metadades i recompte a Neon de validació. No s'han modificat codi executable, dades, claus, recursos o desplegaments; typecheck/build/tests de joc no són aplicables a aquest increment de documentació. La separació efectiva de configuració, dades i secrets continua pendent, així com proves i activació de staging. **INFRA-04 en curs**, no suma al percentatge fins validar els criteris. INFRA-05 es pot abordar independentment amb fixtures i PostgreSQL local descartable; INFRA-08 no podrà donar per validat un desplegament de staging sense entorn autoritzat.

Atenció: malgrat ser una PR documental, el mecanisme actual de Render pot reconstruir els serveis en fusionar a main. No fusionar durant partides actives sense acordar una finestra segura; el rollback documental mitjançant revert també pot provocar redeploy. Cap fusió ni desplegament manual en aquest increment.
