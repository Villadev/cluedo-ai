# INFRA-06 — Salut, mètriques i alertes

## Abast i estat

Increment de monitoratge sense contractar serveis ni crear recursos; una sola instància backend amb PostgreSQL a Neon. No hi ha canvis a les regles, UI, Socket.IO, migracions, credencials o dades de partides. La configuració de producció **encara no està activada**; cal fer-la després de desplegar aquesta PR i verificar les sondes, en una finestra autoritzada sense partides actives.

## Sondes

| Servei | Ruta proposada a Render | Funció |
| --- | --- | --- |
| backend | `/health/live` | HTTP 200 si el procés respon; a l'arrencada el servidor ja exigeix que la persistència sigui accessible. |
| player-ui | `/` | Nginx serveix l'entrada SPA existent (no verifica el JavaScript ni el backend). |
| master-ui | `/` | Mateixa comprovació de Nginx. |

El contracte existent `GET /health` es manté: 200 amb `{success:true,data:{status:"ok"}}` o 503 amb error genèric, sense secrets. Comprova l'adaptador de persistència seleccionat, sense modificar dades ni consultar OpenAI. Resposta acotada a 4 s; una consulta lenta continua ocupant l'única plaça de sonda fins que acaba, i el resultat es reutilitza durant 2 s. Un cold start de Neon pot donar 503 transitori; reintentar manualment. Les dues sondes indiquen `Cache-Control: no-store`. No es consulta el proveïdor d'IA ni es garanteix la disponibilitat de totes les operacions de joc.

No configurar `/health` com a sonda contínua de Render: les consultes periòdiques poden evitar la suspensió de Neon i un incident de xarxa/BD podria reiniciar el procés innecessàriament, interrompent generacions i Socket.IO. Conservem la sonda de persistència per smoke test explícit i diagnòstic. Sense monitor extern periòdic ni keep-alive per no mantenir serveis Free artificialment desperts.

## Mètriques i criteris d'alerta

Render, workspace My Workspace, projecte Cluedo: consulta de només lectura el 23/12/2026. Els tres serveis són Free, una instància, healthCheckPath buit (sondes TCP per defecte), notificacions heretades (`notifyOnFail: default`). No s'ha verificat el valor heretat ni el lliurament de correus.

Backend, consulta de mètriques Render amb resolució de 300 s: límits 0,15 CPU i 512 MiB de memòria; dues mostres CPU, màxim 0,00364 CPU (~2,4% del límit), quatre mostres memòria (35,1–51,8 MiB, màxim ~10,1%). HTTP request count i p95 sense mostres; no equival a trànsit zero, ni a capacitat, disponibilitat o SLO mesurat.

| Indicador | Llindar inicial operatiu | Acció |
| --- | --- | --- |
| CPU/memòria Render | >= 80% durant 15 min amb mostres suficients | Revisar ús, errors i cua; no escalar automàticament. |
| HTTP 5xx | >= 5% amb >= 20 respostes en finestra de logs | Investigar errors i persistència; no augmentar reintents d'IA. |
| HTTP 503 / 429 | qualsevol en finestra de logs | Revisar connexió Neon o saturació d'admissió, respectivament. |
| REST sense IA, servei calent | p95 > 500 ms (quan hi hagi dades fiables) | Revisar per ruta a Render, separar cold start i operacions IA. |
| Quotes Render/Neon | 70% revisió, 90% urgent | Revisar dashboards de consum mensual i pressupost; no contractar res. |

El middleware nou agrega respostes REST completades sota `/game` (després del parser JSON) en finestres de 60 s iniciades amb trànsit, i escriu una línia JSON `http_game_minute` amb total, 5xx, 503, 429 i nombre superior a 500 ms. Emissió `warn` pels llindars HTTP de la taula, `info` altrament. Els >500 ms inclouen operacions amb IA i no són un percentil; no substituir el p95 sense IA. No inclou Socket.IO, peticions cancel·lades, errors al proxy ni al parser; no s'interpreten finestres absents com a zero. Comptadors acotats, temporitzador unref, cap ruta, ID, cos, missatge o secret, sense persistència addicional. El procés pot finalitzar abans de publicar l'última finestra. Els logs `[HEALTH] persistencia_no_disponible` i `persistencia_recuperada` indiquen transicions observades per les sondes explícites, no una alarma periòdica.

Els avisos de logs són senyals per a diagnòstic, **no notificacions push**. Els avisos natius de Render de fallada de desplegament o servei no saludable poden enviar correus segons configuració; la documentació no inclou llindars CPU/memòria ni errors HTTP com a notificacions natives. Els llindars de recursos, latència i quota continuen de revisió manual fins a monitoratge Owner o una integració futura aprovada. No generar incidents artificials en producció.

## Activació guiada i verificació

1. Revisar CI, autoritzar merge en finestra sense partides/generacions actives; esperar el desplegament automàtic a main i verificar el commit live dels tres serveis. No forçar un redeploy.
2. Comprovar una vegada les URL de [backend](https://backend-veq8.onrender.com/health/live), [persistència](https://backend-veq8.onrender.com/health), [Player](https://player-ui.onrender.com/) i [Master](https://master-ui.onrender.com/). Comptar cold start per separat; reintentar només si cal. No iniciar casos ni tocar dades.
3. Render > cadascun dels tres serveis > Settings > Health Checks: editar Health Check Path amb la ruta de la taula. Només activar /health/live quan la versió que el serveix sigui live. Verificar que la configuració queda desada i que cada servei continua saludable. Si es produeix un deploy, verificar-lo abans de continuar.
4. Render > Settings > Notifications de cadascun dels serveis: establir Only failure notifications i verificar que el destí de correu és el de l'Owner, sense alterar notificacions de projectes aliens. Si el destí és del workspace, revisar-lo amb l'Owner; no modificar la configuració global sense autorització. No utilitzar Slack sense connexió aprovada.
5. Revisar Metrics, Events i Logs de backend; a Neon revisar Monitoring i Usage del projecte Cluedo, sense consultar contingut de partides. Si no hi ha dades, marcar sense mostres. Correu d'alerta no validable sense incident real/funció de test suportada.
6. Registrar rutes efectives, estat dels desplegaments i configuració de notificacions; només aleshores tancar INFRA-06. Si cal rollback a la versió anterior, restaurar primer sonda TCP (ruta buida) del backend per no generar fallades sobre una ruta inexistent; després revertir amb una finestra segura.

Referències verificades: [Health checks](https://render.com/docs/health-checks), [Deploys](https://render.com/docs/deploys), [Notifications](https://render.com/docs/notifications). Panells: [backend](https://dashboard.render.com/web/srv-d6gnakpdrdic73caccqg), [Player](https://dashboard.render.com/web/srv-d6gs83bh46gs73dqsvbg), [Master](https://dashboard.render.com/web/srv-d6gsa08gjchc73cckv80).

## Validacions i pendents

Quatre proves unitàries de sonda i agregació executades amb Node 24 (strip-types), sense dependències remotes; totes correctes. [GitHub Actions](https://github.com/Villadev/cluedo-ai/actions/runs/51438580094) del commit 3da8950: typecheck, suite backend (incloent proves HTTP/Swagger), regressió runtime SQLite i PostgreSQL 17 i compilació correctes. L'accés local Git HTTPS no ha permès recuperar el repositori (error de certificat); s'ha treballat amb el connector GitHub i CI. Verificar el CI del head final abans de fusionar. No s'ha desplegat ni modificat Render/Neon; cap prova d'OpenAI amb cost. No es marca INFRA-06 completada fins a validar i activar les rutes i alertes.
