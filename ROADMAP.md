# Roadmap comercial de Cluedo AI

Actualització inicial: 2026-12-23. Document viu i font de veritat del progrés comercial; el codi de `main` és la font de veritat de la implementació actual.

## Visió i principis acordats

- Prioritzar adopció i qualitat abans que ingressos. Versió 1.0 gratuïta, sense publicitat ni pagaments propis.
- Només Master i Owner tenen compte; els participants juguen sense registre i amb sessió temporal. Clerk serà el proveïdor d'identitat, amb una aplicació independent per Cluedo AI, sense comptes ni sessions compartits amb altres productes. Vegeu [AUTH-01](docs/authentication-architecture.md).
- Una sola partida activa per Master, múltiples Masters simultanis. Finalització o abandonament implica cancel·lar feina pendent i eliminar les dades detallades de la partida; conservar només mètriques mínimes (sense noms de participants, narrativa, missatges ni secrets).
- La UI gratuïta permet seleccionar una població i opcions habituals; el backend obté els indrets necessaris i decideix armes i narrativa. Personalització avançada reservada a una futura fase premium.
- Català, castellà i anglès: la UI de cada usuari és independent de l’idioma narratiu compartit de la partida. Preparar les noves funcionalitats per a i18n des de la fase 1.
- Owner UI pròpia dins del monorepo, amb API d’administració protegida; mai accés directe de la SPA a la base de dades.
- No assumir el cost d’inferència dels usuaris en el llançament públic. Estudiar Sign in with ChatGPT a la fase 8; disponibilitat i ús delegat pendents de verificació. Fins llavors, proves locals/fixtures o ús privat amb autorització de cost.
- Construir un producte original amb identitat pròpia. La monetització posterior requerirà nova decisió.

## Seguiment obligatori

1. Llegir la versió de `ROADMAP.md` a `main` i el codi afectat abans d’abordar qualsevol tasca. Identificar èpica, ID de tasca, dependències, estat i següent pas. Si l’usuari demana «anem a fer una tasca», resumir progrés, bloquejos i fruit de la següent tasca viable; si no n’ha triat cap, proposar la prioritària que tingui dependències resoltes.
2. Els IDs d’èpica i tasca són estables. Etiquetes GitHub proposades: `epic:<nom>`. Si existeix issue, enllaçar-la al costat de la tasca amb `#n`; si no existeix, no inventar números. La categoria de conversa (`[INFRA]`, `[FUNC]`, `[TEC]`, `[FIX]`, `[SPIKE]`) és independent de l’èpica.
3. Estat de tasca: `[ ]` pendent; `[ ] ... — En curs`; `[ ] ... — Bloquejada: motiu`; `[x]` completada i validada. Afegir referència a issue/PR o evidència verificable en completar-la. No marcar com a completada una tasca parcial ni una prova no executada. Desglossar tasques si cal, mantenint IDs previs i documentant canvis d’abast.
4. Percentatge d’èpica = arrodonir a l’enter més proper (100 × tasques completades / tasques totals). Totes les tasques pesen igual; és progrés de lliurables, **no** estimació d’esforç/temps. En curs i bloquejades no sumen. Actualitzar la fila de l’èpica i el recompte global sempre que canviïn tasques. Progrés 1.0 exclou MON; el progrés de monetització es mostra per separat.
5. Cada PR de desenvolupament ha d’incloure el canvi de roadmap corresponent, amb validacions i referències disponibles, o justificar que no afecta cap tasca. El canvi de checklist de la PR és una proposta; només es considera consolidat en fusionar a `main`. Revisar `main` i PRs obertes per no duplicar feina o sobreescriure progrés. No cal fusionar ni desplegar per actualitzar el document a la branca.
6. Si una tasca existent queda coberta pel codi de `main`, validar-la contra els criteris i proves abans de marcar-la. Els 0% inicials són una línia base conservadora de les tasques comercials encara no verificades, no una afirmació que no hi hagi funcionalitats existents. No duplicar implementació ja present.
7. Si apareix una tasca nova, vincular-la a l’èpica adequada; si canvia la visió, l’ordre o el model comercial, acordar-ho abans d’alterar el roadmap. SPIKE i planificació no autoritzen implementacions; respectar el flux de `AGENTS.md`.
8. En lliurar una PR, comunicar tasques abordades, validacions, progrés anterior i proposat, bloquejos, següent tasca i URL de la PR.

## Desenvolupament incremental i continuïtat en producció (obligatori)

L'aplicació ja està en ús. Segons el flux de desplegament actual, una fusió a `main` pot arribar directament a producció. El llançament comercial no és el primer desplegament del joc. Cada tasca s'ha de planificar i lliurar com un increment complet, verificable, independentment desplegable i compatible amb el joc existent.

- Cap PR pot deixar cap flux de joc actual inutilitzable, ni exigir que una altra PR futura estigui fusionada. Si diverses tasques són inseparables per oferir un flux funcional, lliurar-les juntes, mantenint els IDs i els criteris de cadascuna.
- Si cal introduir fonaments d'una funcionalitat encara incompleta, fer-ho de forma additiva i no observable o darrere d'una bandera desactivada per defecte. No activar una funcionalitat parcial ni marcar-la completada si no compleix els seus criteris.
- Preservar el recorregut actual de Master i Player mentre el nou recorregut no sigui complet i validat. L'autenticació nova, per exemple, no pot impedir crear o gestionar partides abans que el flux alternatiu estigui llest. No deixar vies antigues sense autorització quan s'activi el nou control d'accés; fer el canvi de forma coordinada i segura.
- Mantenir compatibilitat de contractes REST, Socket.IO i dades entre versions durant el desplegament, incloent clients amb una versió anterior. Fer migracions de dades de manera progressiva, amb verificació, recuperació i una estratègia de rollback segura; no eliminar dades necessàries ni substituir persistència fins que el nou flux estigui preparat.
- Valorar l'impacte en partides actives abans de fusionar. Quan no es pugui garantir una transició segura, bloquejar la fusió fins a acordar una finestra sense partides i un pla de recuperació amb l'Owner.
- Criteri d'acceptació de cada PR aplicable: proves de regressió del flux de creació, incorporació/reconnexió, generació (fixtures sense cost), desenvolupament, pistes, acusacions i resolució, typecheck, compilacions i CI de les aplicacions afectades. Si una verificació crítica no es pot executar, la PR no es considera preparada per fusionar; informar-ne explícitament. No fer proves d'IA amb cost sense autorització.
- Incloure a la PR l'impacte en producció, compatibilitat, ordre de desplegament si escau, riscos, comprovacions i com revertir o desactivar el canvi. No fusionar, activar banderes en producció ni desplegar manualment sense autorització. Després d'una fusió autoritzada, comprovar l'estat i la salut del desplegament quan sigui possible.

Aquest requisit és transversal a totes les èpiques i no és una tasca nova que sumi al percentatge.

## Situació inicial

La documentació actual descriu SQLite, backend + player-ui + master-ui, game IDs i recuperació, Socket.IO per partida, selecció de model i telemetria. Aquests són punts de partida, no equivalen a comptes multi-tenant, autorització comercial, retenció mínima o monitoratge Owner verificats. Fer auditories de fase 1 abans de consolidar el progrés.

## Quadre de progrés

| Fase | Èpica | Etiqueta | Prioritat | Completades | Progrés | Estat |
| --- | --- | --- | --- | ---: | ---: | --- |
| 1 | AUTH — Autenticació del Master | `epic:auth` | P0 | 1/6 | 17% | Disseny completat; implementació pendent |
| 1 | GAME — Multipartida i cicle de vida | `epic:multigame` | P0 | 1/9 | 11% | Auditoria completada; implementació pendent |
| 2 | INFRA — Infraestructura i persistència | `epic:infrastructure` | P0 | 4/8 | 50% | PostgreSQL actiu; cua acotada; monitoratge i separació operativa pendents |
| 2 | SEC — Seguretat i privacitat | `epic:security` | P0 | 0/8 | 0% | Pendent de verificació |
| 3 | OWNER — Owner UI i monitoratge | `epic:owner` | P0 | 0/8 | 0% | Pendent de verificació |
| 4 | I18N — Internacionalització | `epic:i18n` | P1 | 0/8 | 0% | Pendent de verificació |
| 5 | WIZ — Assistent de creació de partides | `epic:customization` | P1 | 0/7 | 0% | Pendent de verificació |
| 6 | UX — Qualitat i experiència de joc | `epic:game-experience` | P1 | 0/7 | 0% | Pendent de verificació |
| 7 | WEB — Web comercial i captació | `epic:website` | P1 | 0/7 | 0% | Pendent de verificació |
| 8 | AI — Integració i consum d’IA del Master | `epic:ai-usage` | P0 de llançament | 0/8 | 0% | Pendent de verificació |
| Posterior | MON — Monetització futura | `epic:monetization` | Futur | 0/7 | 0% | Ajornada |

**Progrés 1.0:** 6/76 tasques (8%). **Monetització futura:** 0/7 tasques (0%, ajornada).

La seqüència és orientativa: seguretat, persistència, qualitat i i18n s’han d’atendre des del primer canvi que els afecti. No cal esperar una fase completa per resoldre dependències imprescindibles. AI és deliberadament l’última fase abans del llançament públic.

## Èpiques i tasques

### AUTH — Autenticació del Master

- Fase: 1 · Prioritat: P0 · Etiqueta: `epic:auth`
- Dependències: Cap.
- Objectiu i criteri de tancament: El Master té un compte segur i pot gestionar la seva identitat i preferències; els participants no necessiten compte.

- [x] **AUTH-01** — Dissenyar identitat, rols Master/Owner i model de compte; decidir proveïdor d’autenticació sense dependre de ChatGPT. Evidència: [decisió d'arquitectura i validació documental](docs/authentication-architecture.md), 2026-12-23. Clerk independent per projecte; cap integració activa encara.
- [ ] **AUTH-02** — Implementar registre, inici i tancament de sessió i recuperació de compte.
- [ ] **AUTH-03** — Implementar sessions segures, renovació, revocació i verificació al backend.
- [ ] **AUTH-04** — Afegir perfil i preferències del Master (incloent idioma de la interfície quan estigui disponible).
- [ ] **AUTH-05** — Protegir rutes REST i accions del Master; adaptar la navegació del master-ui.
- [ ] **AUTH-06** — Afegir proves de registre, recuperació, sessions, permisos i compatibilitat.

### GAME — Multipartida i cicle de vida

- Fase: 1 · Prioritat: P0 · Etiqueta: `epic:multigame`
- Dependències: AUTH (identitat i permisos).
- Objectiu i criteri de tancament: Cada Master pot tenir com a màxim una partida no terminal; diferents Masters poden jugar simultàniament. La partida és temporal.

- [x] **GAME-01** — Auditar el suport existent de gameId, recuperació, persistència i Socket.IO; detectar estat compartit i accessos sense autoritzar. Evidència: [auditoria estàtica i pla de transició](docs/multigame-access-audit.md), 2026-12-23; resolució i validació funcional pendents.
- [ ] **GAME-02** — Associar cada partida al Master propietari i garantir atòmicament una única partida activa per Master (incloent lobby i generació). Dependència tècnica: coordinar INFRA-01/03 abans d'implementar el model físic.
- [ ] **GAME-03** — Adaptar REST i Socket.IO a l’aïllament per partida, autorització del propietari i concurrència.
- [ ] **GAME-04** — Crear/validar l’accés per codi, enllaç i QR, nom temporal de participant i recuperació de sessió sense compte.
- [ ] **GAME-05** — Adaptar master-ui i player-ui a la selecció de la partida i la reconnexió; evitar filtracions entre partides.
- [ ] **GAME-06** — Definir finalització, cancel·lació i caducitat per abandonament; aturar generacions i connexions afectades.
- [ ] **GAME-07** — Permetre consultar la resolució durant una finestra final breu definida i purgar després la narrativa, participants, xat, pistes, personatges, acusacions i checkpoints; no conservar historial narratiu.
- [ ] **GAME-08** — Persistir, abans de purgar i de manera idempotent, un resum estadístic mínim sense noms ni converses.
- [ ] **GAME-09** — Afegir proves d’aïllament, dues partides simultànies, límit d’una partida per Master, reconnexió, eliminació i errors.

### INFRA — Infraestructura i persistència

- Fase: 2 · Prioritat: P0 · Etiqueta: `epic:infrastructure`
- Dependències: AUTH, GAME (disseny de dades; coordinació des de fase 1).
- Objectiu i criteri de tancament: Infraestructura operable i amb costos controlats, apta per a múltiples Masters.

- [x] **INFRA-01** — Inventariar recursos, desplegaments i límits actuals; establir pressupost i objectius operatius. Evidència: [inventari de Render, Neon, límits i pressupost](docs/infrastructure-inventory.md), 2026-12-23. Tres serveis Free; SQLite efímer; pressupost actual sense ampliacions no aprovades. Objectius operatius inicials proposats; verificacions de migració, càrrega, factura/quotes reals i recuperació pendents.
- [x] **INFRA-02** — Comparar SQLite i PostgreSQL, incloent concurrència, migracions, cost i persistència; documentar la decisió. Evidència: [decisió PostgreSQL/Neon i comparativa](docs/persistence-architecture.md), 2026-12-23. Aprovada per l'Owner; inventari completat a INFRA-01 i migració pendent.
- [x] **INFRA-03** — Implementar l’estratègia de persistència seleccionada amb migracions i compatibilitat amb les partides existents. Evidència: [migració i validació](docs/postgres-migration.md), [PR #194](https://github.com/Villadev/cluedo-ai/pull/194), 2026-12-23. PostgreSQL actiu a Render; salut, creació/lectura de partida, incorporació i reconnexió de jugador verificades i escriptures confirmades a Neon. Adaptador SQLite legacy validat; no s'han importat dades reals per decisió de l’Owner.
- [ ] **INFRA-04** — Definir entorns local, preproducció i producció; separar configuració, dades i secrets. En curs: [disseny i matriu d’entorns](docs/environment-separation.md), 2026-12-23. Owner aprova només definir ara; preproducció inactiva, separació efectiva de configuració i secrets i validació pendents.
- [x] **INFRA-05** — Fer robusta la concurrència de generació, cues i backpressure, sense prometre una capacitat no mesurada. Evidència: [cua FIFO acotada, contractes i validació](docs/generation-concurrency.md), 2026-12-23. 44 proves correctes amb PostgreSQL 17 local, regressió REST/Socket.IO amb SQLite i PostgreSQL, typecheck i builds backend/Master correctes; capacitat real i coordinació distribuïda pendents.
- [ ] **INFRA-06** — Configurar health checks, mètriques d’infraestructura i alertes bàsiques. En curs: [sondes, mètriques, alertes i activació](docs/infrastructure-monitoring.md), 2026-12-23. Sonda HTTP lleugera, diagnòstic de persistència acotat i mètriques REST agregades implementades a la PR; [CI de codi correcte](https://github.com/Villadev/cluedo-ai/actions/runs/51438580094) (typecheck, proves, regressió SQLite/PostgreSQL i build). Configuració efectiva de Render i verificació de notificacions pendents.
- [ ] **INFRA-07** — Definir còpies de seguretat, recuperació i caducitat alineades amb la política de dades; testar restauració. En curs: [política i runbook](docs/backup-recovery-retention.md), 2026-12-23. Neon Free: PITR configurat a 6 h; cap snapshot ni calendari. Exercici de restauració sintètic pendent d’autorització; purga funcional coordinada amb GAME-06/07/08 i SEC-01/06.
- [ ] **INFRA-08** — Actualitzar CI/CD i documentació; executar proves de concurrència i desplegament en entorn autoritzat.

### SEC — Seguretat i privacitat

- Fase: 2 · Prioritat: P0 · Etiqueta: `epic:security`
- Dependències: AUTH, GAME; transversal des del primer canvi.
- Objectiu i criteri de tancament: Protegir comptes, partides i dades; minimitzar la informació emmagatzemada.

- [ ] **SEC-01** — Definir model d’amenaces, inventari de dades i política de retenció (incloent logs, mètriques, còpies i proveïdors externs).
- [ ] **SEC-02** — Revisar control d’accés REST/WebSocket i separació Master/Owner/Player; provar accés creuat prohibit.
- [ ] **SEC-03** — Protegir credencials, tokens, cookies/sessions i configuració; establir rotació i revocació.
- [ ] **SEC-04** — Aplicar límits de peticions i de generació, validació d’entrades i protecció contra abusos i injeccions de prompts.
- [ ] **SEC-05** — Redactar i aplicar anonimització/minimització dels logs i errors; excloure prompts, secrets i narrativa dels registres persistents.
- [ ] **SEC-06** — Implementar supressió de compte i dades associades, amb verificació de política de retenció.
- [ ] **SEC-07** — Revisar dependències, vulnerabilitats i configuració; afegir proves de seguretat.
- [ ] **SEC-08** — Validar política de privacitat i condicions abans de llançar, amb revisió adequada i segons els serveis reals.

### OWNER — Owner UI i monitoratge

- Fase: 3 · Prioritat: P0 · Etiqueta: `epic:owner`
- Dependències: AUTH, GAME, INFRA, SEC.
- Objectiu i criteri de tancament: Administració de plataforma mitjançant una SPA pròpia, sense accés directe a la base de dades.

- [ ] **OWNER-01** — Crear apps/owner-ui (Angular) amb rutes protegides, perfil Owner i convencions de l’arquitectura actual.
- [ ] **OWNER-02** — Crear endpoints d’administració autoritzats i documentats a Swagger amb DTOs mínims.
- [ ] **OWNER-03** — Implementar dashboard de Masters, partides actives, completades i abandonades; gestió, bloqueig i revocació d’accés.
- [ ] **OWNER-04** — Registrar resums de partides: nombre de participants, dificultat, durada, resultat, model i mètriques de generació.
- [ ] **OWNER-05** — Mesurar tokens d’entrada/sortida, intents, narrador i generació; representar usage desconegut com a tal i evitar duplicats.
- [ ] **OWNER-06** — Estimar costos amb tarifes versionades i separar estimacions, consum de quota i càrrecs reals; monitorar infraestructura.
- [ ] **OWNER-07** — Implementar errors anonimitzats, taxes d’èxit, latència, filtres i alertes operatives sense guardar el contingut del joc.
- [ ] **OWNER-08** — Afegir proves de permisos, consistència de mètriques, accessibilitat i compilació; valorar monitoratge extern gratuït només si complementa necessitats.

### I18N — Internacionalització

- Fase: 4 · Prioritat: P1 · Etiqueta: `epic:i18n`
- Dependències: AUTH (preferències), OWNER; transversal des de fase 1.
- Objectiu i criteri de tancament: Català (ca), castellà (es) i anglès (en); interfície independent de l’idioma narratiu de la partida.

- [ ] **I18N-01** — Seleccionar estratègia i18n compatible amb Angular i el monorepo; establir català per defecte i fallback.
- [ ] **I18N-02** — Externalitzar i traduir textos de master-ui, player-ui i owner-ui; incloure validacions, errors i accessibilitat.
- [ ] **I18N-03** — Implementar selector d’idioma de la interfície, detecció del navegador i preferència persistent del Master; participants amb preferència temporal/local.
- [ ] **I18N-04** — Definir contracte d’idioma suportat al backend i errors estructurats traduïbles; mantenir Swagger en català mentre no s’acordi una altra política.
- [ ] **I18N-05** — Afegir idioma narratiu a la configuració de partida i persistència temporal; validar-lo al backend.
- [ ] **I18N-06** — Adaptar generació, noms de personatges, narrador, pistes, errors i validacions a l’idioma narratiu compartit (no traduir fets ni revelar pistes).
- [ ] **I18N-07** — Preparar la web comercial per als tres idiomes; completar les seves traduccions durant WEBSITE.
- [ ] **I18N-08** — Afegir proves de cobertura de claus, fallback, canvi d’idioma de la UI i generació coherent en ca/es/en amb fixtures.

### WIZ — Assistent de creació de partides

- Fase: 5 · Prioritat: P1 · Etiqueta: `epic:customization`
- Dependències: GAME, I18N.
- Objectiu i criteri de tancament: El Master gratuït tria una població i opcions habituals; el sistema decideix els llocs, armes i narrativa.

- [ ] **WIZ-01** — Dissenyar flux curt de creació amb població, idioma narratiu, dificultat, participants i configuració de joc existent.
- [ ] **WIZ-02** — Investigar fonts geogràfiques, cobertura, llicències, quotes i costos; aprovar una font abans d’integrar-la.
- [ ] **WIZ-03** — Implementar cerca/selecció de població inequívoca i validació al backend.
- [ ] **WIZ-04** — Obtenir els N indrets necessaris segons les regles del joc, amb normalització, deduplicació i fallback segur si la cobertura és insuficient.
- [ ] **WIZ-05** — Integrar indrets i armes seleccionats automàticament amb el seed i validacions existents, preservant coherència i varietat.
- [ ] **WIZ-06** — Implementar wizard a master-ui, resum, errors, reintents i cancel·lació; sense editors de narrativa, llocs, armes o personatges personalitzats en el pla gratuït.
- [ ] **WIZ-07** — Afegir proves de cerca, falta de cobertura, coherència de generació i navegació; documentar Swagger i contractes.

### UX — Qualitat i experiència de joc

- Fase: 6 · Prioritat: P1 · Etiqueta: `epic:game-experience`
- Dependències: Transversal; no espera fins a fase 6.
- Objectiu i criteri de tancament: Millorar la fidelització, fiabilitat i qualitat deductiva sense augmentar innecessàriament el cost.

- [ ] **UX-01** — Definir indicadors de qualitat (deduïbilitat, coherència, varietat, errors i durada) i establir una línia base amb fixtures.
- [ ] **UX-02** — Millorar varietat de víctimes, culpables, armes, indrets, hores i narratives amb control de repeticions compatible amb la minimització de dades.
- [ ] **UX-03** — Millorar pistes, preguntes del narrador, dificultat i absència de revelacions prematures.
- [ ] **UX-04** — Optimitzar tokens, temps de generació, reintents, recuperació, cancel·lació i concurrència sense regressions.
- [ ] **UX-05** — Revisar onboarding, tutorial del Master, invitacions, reconnexió i resolució final.
- [ ] **UX-06** — Revisar experiència responsive, accessibilitat i coherència entre aplicacions i idiomes.
- [ ] **UX-07** — Executar proves end-to-end/fixtures i preparar beta; proves reals d’IA només amb autorització de cost.

### WEB — Web comercial i captació

- Fase: 7 · Prioritat: P1 · Etiqueta: `epic:website`
- Dependències: AUTH, I18N, SEC.
- Objectiu i criteri de tancament: Una web pública pròpia permet descobrir el producte i entrar com a Master.

- [ ] **WEB-01** — Definir proposta de valor i identitat comercial pròpia; revisar nom, marca i permisos abans de publicar.
- [ ] **WEB-02** — Dissenyar una landing responsive amb explicació del joc, visuals originals, demostració i preguntes freqüents.
- [ ] **WEB-03** — Integrar accés i registre de Masters; no exigir compte als participants.
- [ ] **WEB-04** — Localitzar la web en català, castellà i anglès; SEO i metadades localitzades.
- [ ] **WEB-05** — Publicar política de privacitat i condicions validades; definir consentiments i analítica mínima.
- [ ] **WEB-06** — Preparar beta amb usuaris externs, recollida de feedback i criteris de llançament; sense publicitat ni pagament a l’MVP.
- [ ] **WEB-07** — Validar navegació, accessibilitat, rendiment i entorns de publicació.

### AI — Integració i consum d’IA del Master

- Fase: 8 · Prioritat: P0 de llançament · Etiqueta: `epic:ai-usage`
- Dependències: AUTH, GAME, OWNER, SEC; estudiar al final.
- Objectiu i criteri de tancament: Tota la IA atribuïda al Master, sense cost d’inferència assumit per la plataforma en ús públic; viabilitat no garantida.

- [ ] **AI-01** — Fer SPIKE final amb documentació oficial actualitzada: disponibilitat comercial de Sign in with ChatGPT, elegibilitat, permisos i ús multijugador delegat.
- [ ] **AI-02** — Validar explícitament si l’autorització del Master cobreix generació i peticions de participants al narrador; comprovar models/Responses API, límits i termes.
- [ ] **AI-03** — Decidir integració aprovada o alternatives legítimes si la via no és viable; no utilitzar credencials compartides, tokens no autoritzats ni assumir pagament nostre.
- [ ] **AI-04** — Si és viable, integrar autorització de l’usuari separada de la sessió pròpia; emmagatzemar i revocar credencials de forma segura.
- [ ] **AI-05** — Adaptar gateway i orquestrador perquè la generació i el narrador d’una partida usin exclusivament el compte autoritzat del seu Master, sense fallback a una clau de la plataforma.
- [ ] **AI-06** — Gestionar quota, errors, expiració i revocació; aturar o recuperar el joc sense costos inesperats.
- [ ] **AI-07** — Registrar mètriques realment disponibles a Owner UI i distingir quota pròpia de cost facturat.
- [ ] **AI-08** — Validar aïllament entre comptes i participants sense autenticació; proves reals només autoritzades.

### MON — Monetització futura

- Fase: Posterior · Prioritat: Futur · Etiqueta: `epic:monetization`
- Dependències: Llançament i adopció recurrent; aprovació explícita.
- Objectiu i criteri de tancament: No forma part de la versió 1.0; explorar ingressos sense penalitzar la partida gratuïta.

- [ ] **MON-01** — Analitzar adopció, recurrència, abandonament i feedback abans de definir monetització.
- [ ] **MON-02** — Definir producte premium, drets d’accés i model de preus validat; no assumir imports ni subscripció encara.
- [ ] **MON-03** — Estudiar publicitat no intrusiva i requisits de privacitat, consentiment i experiència de joc.
- [ ] **MON-04** — Estudiar pagament per eliminar publicitat i/o accedir a funcionalitats avançades.
- [ ] **MON-05** — Permetre, només en premium, context narratiu, indrets, armes i eventualment personatges personalitzats, amb validació deductiva.
- [ ] **MON-06** — Afegir ambientacions temàtiques i plantilles reutilitzables premium.
- [ ] **MON-07** — Si s’aprova, implementar pagaments, autorització al backend, proves, facturació i controls de cost.

## Porta de llançament 1.0

- Èpiques 1–8 completades o canvis d’abast explícitament acordats; validacions i beta revisades.
- Verificar aïllament, límit d’una partida activa per Master, purga efectiva i seguretat; UI i narrativa en els tres idiomes acordats.
- Validar el model de consum d’IA del Master, incloent narrador i denegació quan no hi hagi quota. Si Sign in with ChatGPT no és viable, mantenir el llançament públic bloquejat fins que s’acordi una alternativa sostenible.
- Pressupost d’infraestructura, operació, marca i preparació comercial revisats. Cap desplegament manual, despesa o publicació sense autorització.
- Monetització (MON) queda fora de la 1.0. No obrir fase premium fins a acordar-la amb l’Owner.

## Registre de decisions

- 2026-12-23 — INFRA-01: Inventari de Render verificat; tres serveis Docker Free a Oregon amb autodesplegament per commit a main. SQLite no és durable en aquest entorn. Pressupost aprovat: mantenir despesa actual, sense contractacions noves no autoritzades. Neon Cluedo independent pendent de crear a INFRA-03; les proves de capacitat, restauració i quotes/factura queden pendents. [Inventari](docs/infrastructure-inventory.md).

- 2026-12-23 — INFRA-02: PostgreSQL gestionat amb Neon, projecte independent per Cluedo AI; model relacional + JSONB, migracions versionades i connector com a suport operatiu, no font de veritat. Inventari INFRA-01 i migració INFRA-03 abans de GAME-02; SQLite continua actiu fins a transició segura autoritzada. [Decisió](docs/persistence-architecture.md).

- 2026-12-23 — AUTH-01: Clerk com a proveïdor gestionat de Cluedo AI amb directori d'usuaris i sessions propi; Google i correu inicialment, Apple/Microsoft futurs. Identitat de compte interna independent; SQLite es manté fins a INFRA-02/03. Activació posterior coordinada amb GAME-01/02/03 i proves; no canvia el joc actual.

- 2026-12-23 — Continuïtat en producció: cada increment ha de preservar el joc existent i ser desplegable de manera independent; els fonaments no actius no compten com a funcionalitats acabades.

- 2026-12-23 — Roadmap inicial: 11 èpiques, 8 fases de desenvolupament + monetització futura. Priorització i criteris de progrés descrits en aquest document. No s’han creat features ni s’ha auditat tota la base de codi en aquesta PR de documentació.

- 2026-12-23 — INFRA-03 (increment de fonaments): projecte Neon Cluedo AI creat en pla Free, migració verificada a la branca de validació i repositori PostgreSQL provat localment. SQLite segueix actiu; no es migren dades reals per decisió de l’Owner. [Detalls i portes de tancament](docs/postgres-migration.md). No suma progrés fins completar i validar el flux.

- 2026-12-23 — INFRA-03 (segon increment): motor asíncron i selector explícit de persistència, regressió REST/Socket.IO amb SQLite legacy i PostgreSQL 17 local, recuperació i cancel·lació. Esquema 001 aplicat a Neon production amb autorització explícita i zero partides verificades. Mantenim SQLite per defecte; credencial d’aplicació, activació de Neon a Render i comprovacions operatives encara pendents.
- 2026-12-23 — INFRA-03 (tancament): PR #194 fusionada per l’Owner; backend, player i master desplegats correctament a Render. PostgreSQL 17/Neon actiu amb rol d’aplicació separat. /health correcte, partida sintètica creada i llegida, incorporació i reconnexió des de player-ui i canvi de versió 1 a 2 verificat a Neon. No s'ha iniciat la generació d'IA. Les proves de càrrega, alertes i recuperació operativa continuen a INFRA-05/06/07/08.

- 2026-12-23 — INFRA-04 (disseny): definits desenvolupament, preproducció i producció, contractes d’URL, persistència, secrets i portes d’activació. L’Owner decideix ajornar activació de staging; no es creen serveis ni es modifica producció. [Disseny i riscos](docs/environment-separation.md). El percentatge no canvia fins a completar la separació efectiva.

- 2026-12-23 — INFRA-05: cua de generació acotada local al procés (1 execució i 3 places addicionals per defecte); HTTP 429 sense alterar el lobby, espera i recuperació visibles al Master, cancel·lació conservant checkpoints i places ocupades fins al drenatge real. Sense serveis nous ni proves reals d’IA, amb regressió SQLite/PostgreSQL local. [Decisió i evidència](docs/generation-concurrency.md).

- 2026-12-23 — INFRA-07 (disseny): verificats pla Free i finestra de recuperació Neon de 6 h; cap snapshot o calendari registrat. Definits límits, runbook i proposta de caducitat; sense canvis a production ni nous serveis. [Política i prova pendent](docs/backup-recovery-retention.md). No suma progrés fins validar la restauració.
