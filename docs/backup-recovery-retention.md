# INFRA-07 — Còpies, recuperació i caducitat

Data de verificació: 2026-12-23. Àmbit: infraestructura de PostgreSQL a Neon. No canvia el cicle de vida del joc, ni desplega res a Render. En producció s'utilitza PostgreSQL des d'INFRA-03; SQLite queda com a adaptador local/legacy i no és un mecanisme de recuperació de les escriptures noves.

## Estat verificat i decisió

- Projecte Neon Cluedo AI (`royal-wave-20587874`), PostgreSQL 17, branca `production` (`br-restless-truth-bfq680m2`), BD `cluedo`. Retenció configurada: 21.600 s (6 h); cap snapshot registrat i cap calendari automàtic de snapshots. Branca de prova existent `infra-03-validation` (`br-muddy-band-bfrvr9z7`): zero partides i una migració en la consulta inicial. No s'ha llegit el contingut de production.
- Pla Free: historial PITR màxim de 6 h i 1 GB de canvis per projecte; snapshots manuals limitats i calendaris de snapshots no disponibles. Vegeu [plans de Neon](https://neon.com/docs/introduction/plans), [Instant restore](https://neon.com/docs/postgres/backup-restore/branch-restore) i [branching](https://neon.com/docs/introduction/branching). L'historial és intern al proveïdor i pot ser inferior a la finestra nominal si s'esgota el límit de canvis; no és una còpia independent.
- Estratègia actual: mantenir PITR natiu, no ampliar pla ni crear serveis permanents. No programar exports amb dades personals o narratives a GitHub Actions, Git, logs o emmagatzematge públic. No hi ha actualment garantia de recuperació fora d'aquesta finestra o davant pèrdua completa del projecte/proveïdor.
- Abans d'una migració destructiva, identificar punt recuperable, aturar escriptures amb finestra autoritzada i verificar recuperació. Si el risc no es cobreix amb PITR, no executar el canvi fins que l'Owner aprovi una còpia independent protegida o una ampliació. Qualsevol snapshot excepcional amb dades reals necessita aprovació, inventari, accés restringit i caducitat; no crear snapshots indefinits. Si es requereix backup extern en el futur, preferir una còpia lògica xifrada, accés separat, verificació de restauració i eliminació automàtica; destí, cost, període i secrets s'han d'acordar abans d'activar-la.

## Objectius operatius (beta, no SLA)

| Escenari | Objectiu / límit |
| --- | --- |
| Reinici o desplegament planificat | RPO 0 per escriptures confirmades; no és un PITR ni una garantia de desastre. |
| Error humà o corrupció de dades | Recuperar el darrer punt coherent disponible anterior a l'incident. La separació entre el punt i la darrera escriptura determina la pèrdua real; no confondre 6 h de finestra amb un RPO garantit. |
| Detecció i resposta | Revisar alertes INFRA-06 immediatament; aspirar a una hora per detectar incidents de dades per poder actuar dins la finestra disponible. No hi ha cobertura 24/7 validada. |
| Recuperació del servei | Objectiu RTO <= 30 min des de l'incident segons INFRA-01; mesurar en exercici complet, incloent verificació i recuperació del backend. |
| Fora de finestra o pèrdua del projecte | Sense còpia independent configurada: recuperació no garantida; escalar a l'Owner i suport Neon. |

## Caducitat i minimització

La política operativa ha de ser coherent amb GAME-06/07/08 i SEC-01/06. No és una autorització per esborrar dades. Proposta de treball a validar amb l'Owner abans de codificar: 24 h sense activitat significativa per a abandonament i 2 h de consulta de resolució després de finalitzar. No s'apliquen ara i poden ajustar-se segons el joc.

| Dada | Tractament objectiu |
| --- | --- |
| Partida en ús (JSONB, estat, versió, personatges, xat, pistes, acusacions, checkpoints, codis i sessions) | Conservar només mentre sigui necessària; la purga i el venciment han de coordinar-se amb l'engine, cancel·lació de generació, sessions i connexions. |
| Partida finalitzada o abandonada | GAME-06/07 defineixen activitat vàlida, terminis i purga transaccional; GAME-08 desa prèviament mètriques mínimes idempotents, sense noms, missatges, codis ni narratives. |
| Historial intern PITR | Una purga a la base activa no elimina immediatament la versió històrica: pot continuar accessible durant la finestra real de Neon. No ampliar-la ni duplicar dades sense política aprovada. |
| Branques de proves/recuperació | Només fixtures a proves habituals; caducitat màxima proposada de 24 h per exercicis de restauració. Branques amb dades reals només en incident autoritzat, accés restringit i eliminació en tancar-lo. Mai connectar staging o els frontends de prova a producció. |
| Logs, mètriques i proveïdors | No registrar contingut de joc, identificadors secrets o credencials; SEC-01 en fixarà inventari, períodes i verificació incloent OpenAI, Clerk quan s'activi i Render. |

El camp `updated_at` de `games` reflecteix escriptures, no és per si sol un indicador fiable d'activitat humana. No executar un DELETE global basat en aquest camp: el magatzem actual té cues per partida i control optimista de versió; l'expiració ha de coordinar-se amb el flux i impedir reaparicions per escriptures tardanes. Un rollback de tota la branca pot ressuscitar dades caducades, sessions revocades o estadístiques: abans de reobrir el servei, reconciliar purgues i revocacions amb un registre mínim separat, sense duplicar narrativa; disseny i prova pendents a GAME/SEC. Els fitxers `game.db` versionats identificats a INFRA-01 són un risc pendent d'inventari; no usar-los com a còpia de Neon ni reescriure historial Git sense autorització.

## Runbook de recuperació

1. Owner registra incident, hora en UTC, darrera escriptura coneguda correcta, versió desplegada, abast i partides potencialment afectades. No copiar payload, codis, claus ni URL de connexió als tickets.
2. Consultar salut, mètriques i operacions Neon; no canviar d'endpoint per un error transitori. Per corrupció o pèrdua, decidir amb Owner una finestra d'aturada de noves mutacions i generacions; verificar que no queda cap escriptor actiu. No reiniciar arbitràriament el procés mentre hi hagi una generació en curs.
3. Identificar punt anterior a l'incident dins de la finestra efectiva, usant metadades o consultes històriques restringides. Crear una branca de restauració **nova i aïllada** des del punt escollit, mai restaurar production in situ com a primera acció. Si conté dades reals, limitar accés i tractar-la com a producció, no com a staging.
4. Verificar esquema i checksums de migracions, recompte per estat, consistència de JSONB/ID/estat/versió, timestamps i les dades que s'esperaven recuperar sense revelar payloads. Comprovar rol de mínim privilegi i compatibilitat de la versió de backend. No executar OpenAI real ni usar UIs locals amb endpoints productius.
5. Preferir recuperar selectivament les files necessàries amb control de versions i aprovació, no sobreescriure canvis posteriors correctes. Si cal canviar tota la branca, acordar pèrdua de dades potencial, reconciliar caducitat, sessions i estadístiques; confirmar l'absència d'escriptors i obtenir autorització explícita. Canviar la connexió protegida del backend de Render només amb l'Owner; no utilitzar SQLite com a fallback. Conservar l'original aïllat temporalment per rollback aprovat.
6. Verificar salut de procés i BD, lectura/escriptura sintètica autoritzada, reconnexió i REST/Socket.IO amb versió compatible; reobrir gradualment. Si falla, mantenir el servei tancat o tornar a l'original només si és coherent i no s'han creat noves escriptures divergents. Registrar RPO/RTO reals, resultat, decisions i hora. Netejar la branca temporal segons política; no eliminar la branca original automàticament.

## Exercici de restauració

Prova pendent d'autorització de l'Owner per consumir quota gratuïta en una branca temporal. Procediment sense cap còpia de production: partir d'una branca de validació buida, inserir una fixture fictícia, obtenir un punt de recuperació UTC o LSN **després del commit**, inserir un segon marcador fictici, restaurar una nova branca al primer punt i verificar que hi ha el primer marcador però no el segon, que l'esquema i migracions són coherents i que la branca font encara conté els dos marcadors. Usar TTL per la branca temporal; no eliminar la font ni dades preexistents. Si el connector/pla no admet la recuperació en una branca aïllada, aturar i documentar el bloqueig, no provar sobre production.

### Verificació i tancament

Verificades metadades del projecte, pla Free de l'organització, historial de sis hores, absència de snapshots/calendari i esquema de la branca no productiva (games amb id, payload JSONB, state, version i timestamps; schema_migrations amb nom, checksum i applied_at). No s'ha mesurat RPO/RTO, ni executat restauració, ni validat reconnexió del runtime recuperat. Cap codi executable modificat: typecheck, builds i tests de joc no són aplicables a aquest increment. INFRA-07 segueix en curs fins a superar l'exercici i documentar evidència. La recuperació completa del servei, la política SEC i la purga GAME no s'han activat. No es fan canvis a Render, ni a production, ni proves reals d'IA; el merge de documentació igualment pot disparar autodesplegament, per tant requereix finestra segura autoritzada.
