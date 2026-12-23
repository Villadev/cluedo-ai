# AUTH-01 — Arquitectura d'autenticació i identitat

- Decisió: 2026-12-23.
- Èpica: AUTH, fase 1, P0.
- Estat: decisió de disseny; no és una implementació ni una activació en producció.
- Proveïdor escollit: Clerk, independent de l'autorització futura del consum d'IA (èpica AI).

## Context verificat a main

- Backend Express/TypeScript, amb `apps/backend/src/app.ts` muntant `/game` sense middleware d'identitat a nivell d'aplicació; `apps/backend/src/routes/game.routes.ts` conté accions de creació, llistat, eliminació, configuració i joc.
- `apps/master-ui/src/app/guards/auth.guard.ts` comprova un `gameId` de sessionStorage, no una sessió d'usuari. Master UI Angular 21, Player UI Angular; no hi ha login de Google a substituir.
- `apps/backend/src/services/db.service.ts` crea amb better-sqlite3 una taula games (id, payload JSON, updated_at); `game-store.service.ts` fa persistència per gameId. No hi ha taula de comptes en aquest esquema. No s'ha de suposar una migració prèvia a Neon.
- `apps/backend/src/websocket/socket.ts` utilitza gameId/playerId de handshake i payloads; la simple pertinença a una sala no és prova d'autorització. Cal completar l'auditoria GAME-01 i protegir REST, esdeveniments i reconnexió abans d'activar el nou control d'accés.
- No hi ha comptes Master existents a migrar segons l'esquema revisat; sí partides i recuperació de participants que s'han de preservar durant la transició.

## Decisió de proveïdor

Una aplicació pròpia de Clerk per Cluedo AI, amb instàncies de desenvolupament i producció separades. Master UI i futura Owner UI pertanyen a la mateixa aplicació Clerk de Cluedo AI. **No es compartiran comptes, sessions, claus, directoris d'usuaris, ni domini d'autenticació amb receptes o cap altre producte Villadev.** Es pot utilitzar el mateix dashboard administratiu de Clerk, però cada producte té el seu projecte independent. No utilitzar una instància de desenvolupament en producció.

Clerk gestiona identitat, registre, verificació de correu, recuperació, inici/tancament de sessió i renovació/revocació. Google i correu electrònic inicialment; Apple i Microsoft es podran configurar en el futur, no ara. No gestionar contrasenyes ni OAuth de Google directament. No utilitzar Clerk com a base de dades de negoci ni afegir Sign in with ChatGPT en aquesta fase.

Alternatives considerades: reutilitzar directament OAuth per proveïdor (més manteniment), autenticació pròpia (major responsabilitat de seguretat i operació) i un únic directori Clerk transversal (descartat explícitament per l'Owner, perquè aïlla els productes). Es prioritza un proveïdor gestionat, components de login personalitzables i SDKs oficials. La integració Angular específica està mantinguda per la comunitat; es prefereix el SDK oficial JavaScript sense wrapper comunitari, encapsulat en un servei Angular i components standalone. Validar versions compatibles amb Angular 21 i Express 4 amb una prova en desenvolupament abans d'activar-lo.

## Arquitectura i contractes proposats

- Master UI i futura Owner UI: `@clerk/clerk-js` per inicialització, sessió i components de login/perfil; configuració visual reutilitzable amb els assets reals. `@clerk/localizations` per ca/es/en (localització experimental; provar cobertura, fallback i accessibilitat). Català per defecte.
- API Express: `@clerk/express`, verificació de token de sessió via middleware/SDK oficial i comprovació d'orígens autoritzats. En el desplegament actual amb orígens separats, enviar el token de sessió actual com Bearer només a l'origen API configurat, sense guardar-lo manualment en localStorage ni incloure'l en URL/logs. CORS explícit, redirects aprovats, expiració i revocació. 401 quan no hi ha identitat vàlida, 403 quan no hi ha permís. Cap confiança en rols, IDs o correus aportats pel client.
- Socket.IO: verificar la identitat al handshake, associar-la a la connexió i autoritzar cada acció i cada sala contra el propietari/participant verificat del joc. Establir renovació/reconnexió i revocació (inclosa invalidació de connexions obertes); no confiar en gameId/playerId del payload. Reutilitzar el verificador de backend oficial de Clerk i la mateixa política de permisos de REST. Les sessions Player són independents de Clerk i s'han de verificar al backend.
- Clau pública de client per Master UI/Owner UI, secret de Clerk només al backend (`CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY`); si s'afegeixen webhooks, `CLERK_WEBHOOK_SIGNING_SECRET`. Noms definitius, configuració Angular de build/runtime i .env.example en la implementació. Cap secret real al repositori.
- Verificar domini propi, DNS/Frontend API, redirects, CORS i credencials OAuth de producció de Google al dashboard i a Render; no crear/desplegar recursos ni contractar serveis sense autorització. No s'han verificat encara els dominis actius ni les credencials.

## Identitat, rols i dades de negoci

Només Master i Owner tenen compte Clerk. Player accedeix sense registre mitjançant una sessió temporal de participant, no és un tercer rol de compte. Master és el rol per defecte dels registres públics. Owner s'assigna exclusivament mitjançant un procediment privilegiat verificat del backend (bootstrap administratiu segur i auditable, mai un paràmetre de registre ni metadades editables pel client). Owner administra plataforma, comptes i mètriques mínimes; no rep automàticament secrets narratius ni accés a partides privades. Master només gestiona les seves partides; una no terminal per Master, límit atòmic a GAME-02. Bloqueig o revocació ha d'impedir accions i invalidar connexions; no confondre sessió vàlida amb permís.

Model lògic de `users` (no és encara una migració):
- `id`: UUID intern, PK estable, independent de Clerk.
- `clerk_user_id`: identificador extern estable, UNIQUE i NOT NULL per als comptes vinculats; no utilitzar email com a clau ni fer vinculació automàtica per email.
- `email`: correu verificat quan sigui necessari; `display_name`, `avatar_url`: perfil opcional i còpia mínima si ho requereix la UI.
- `role`: master/owner; `status`: active/blocked; `preferred_language`: ca/es/en amb ca predeterminat.
- `created_at`, `updated_at`, `last_login_at` (nullable): timestamps; definir caducitat, minimització i política de supressió amb SEC-01/06.
- Les relacions de negoci (games.owner_user_id, preferències, mètriques autoritzades) apunten a users.id, no a Clerk ni email. Les migracions i constraints físics es decideixen amb GAME-02 i INFRA-02/03; preservar SQLite ara, sense crear una BD paral·lela ni migrar a PostgreSQL sense decisió.

Provisionament: primera petició autenticada del compte, obtenint dades fiables i upsert transaccional per clerk_user_id amb restricció UNIQUE; no sobreescriure rol/status en sincronitzar perfil. Els registres simultanis no poden duplicar usuaris. Incorporar webhooks signats per actualització/supressió si necessaris, idempotents, amb deduplicació i gestió d'ordre/reintents; aplicar revocació i retenció de plataforma abans de completar SEC-06. No dependre dels webhooks per al primer accés (consistència eventual). No persistir tokens. No vincular partides preexistents per simple coneixement del gameId ni inventar propietaris.

## Cost i operació

El pla Hobby publicat anuncia fins a 50.000 usuaris recurrents mensuals per aplicació, fins a tres connexions socials, una durada de sessió fixa i marca Clerk visible. La MFA de Clerk i l'eliminació de la marca no estan incloses en Hobby segons la tarifa consultada; definir protecció reforçada d'Owner abans de publicar Owner UI i aprovar qualsevol cost amb l'Owner. Els jugadors no necessiten compte Clerk. Els límits i preus s'han de verificar abans d'activar serveis; no hi ha cap compra en aquesta decisió.

Referències oficials consultades el 2026-12-23:
- [SDKs i integracions](https://clerk.com/docs/reference/overview)
- [SDK JavaScript](https://clerk.com/docs/reference/javascript/overview)
- [Middleware Express](https://clerk.com/docs/expressjs/reference/clerk-middleware)
- [Peticions autenticades entre orígens](https://clerk.com/docs/guides/development/making-requests)
- [Localització](https://clerk.com/docs/guides/customizing-clerk/localization)
- [Sincronització de perfils](https://clerk.com/docs/guides/development/webhooks/syncing)
- [Instàncies i entorns](https://clerk.com/docs/guides/development/managing-environments)
- [Desplegament](https://clerk.com/docs/guides/development/deployment/production)
- [Google](https://clerk.com/docs/guides/configure/auth-strategies/social-connections/google)
- [Tarifes](https://clerk.com/pricing)

## Lliurament incremental i criteris de validació

1. AUTH-01: decisió documentada (aquest fitxer) i roadmap. No canvia cap contracte ni fitxer executable. Es valida la correspondència amb el codi revisat, la decisió de l'Owner i la coherència de les referències/progrés; cap prova d'integració es dona per feta.
2. GAME-01: auditoria completa de gameId, recuperació, persistència, Socket.IO i accés creuat. Coordinar INFRA-02 abans d'una migració que afecti comptes/propietat.
3. AUTH-02/03/05/06 + GAME-02/03: lliurar conjuntament els increments inseparables per assegurar un flux funcional, o fonaments additius desactivats per defecte. No marcar cap tasca fins a complir els criteris. Abans d'activar autenticació, garantir accés Master complet, propietat, una partida activa, sessions Player, API, Socket.IO i compatibilitat de versions. No deixar rutes antigues obertes que anul·lin l'autorització. Avaluar les partides existents sense propietari: mantenir flux actual fins a una finestra segura acordada si no es pot garantir la transició. Cap assignació automàtica insegura.
4. AUTH-04: perfil i preferències, amb preparació per i18n. Owner UI protegida en fase 3; AI del Master a fase 8.

Proves futures mínimes: Google i email/recuperació, peticions sense token/invàlides/expirades, emissors/orígens incorrectes, sessió vàlida, logout i revocació HTTP/Socket.IO, comptes bloquejats, no escalada a Owner, upsert concurrent, separació de dos Masters, límit atòmic d'una partida activa, Player sense compte i reconnexió, accés creuat negat, migracions compatibles i regressió del flux de joc complet amb fixtures sense cost. Executar typecheck, builds de les UI afectades i backend, proves i CI. Bloquejar fusió si falla una verificació crítica.

Impacte de la PR de disseny: només documentació; zero canvis d'execució, dades, entorn o banderes. Reversió documental amb revert de la PR. L'activació futura requerirà pla de migració progressiva, compatibilitat, verificació de salut i rollback que no reobri rutes protegides; si no es pot preservar partida activa, finestra autoritzada. No fusionar, desplegar ni activar fins a autorització explícita.
