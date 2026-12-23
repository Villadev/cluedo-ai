# Generació de casos amb IA

## Models i configuració

Els models seleccionables al lobby són `gpt-6-luna` i `gpt-6.2-sol` (`GENERATION_MODELS`). L'orquestrador resol el model de generació amb `game.generationModel ?? env.OPENAI_MODEL`; el valor predeterminat del servidor és `gpt-6-luna`. El narrador interactiu utilitza `env.OPENAI_MODEL`, que pot ser diferent del model seleccionat per al cas. La subscripció de ChatGPT no configura ni les credencials ni els models del backend.

## Flux actual

1. El backend selecciona culpable, arma, lloc i finestra del crim amb `createCaseSeed`, evitant repeticions dels casos recents quan hi ha opcions disponibles. La IA genera un nom català per a una víctima externa, evitant els participants i les víctimes recents.
2. La IA genera les fitxes bàsiques. L'orquestrador inicialitza una matriu de relacions buida i aplica `buildSimpleCasePlan` per fixar de manera determinista motius, secrets i coartades. Els mètodes antics de matriu de relacions i planificació global existeixen al servei, però no formen part del flux actiu.
3. Les fitxes s'enriqueixen en lots (quatre personatges i dos lots concurrents per defecte); la IA redacta descripció i personalitat preservant els fets fixats. Es normalitzen les fitxes i es construeixen la cronologia canònica i els fets del cas.
4. Es generen introducció i solució. Les pistes es generen per ronda amb els fets autoritzats pel backend i el context del cas. Cada pista ha d'identificar el fet autoritzat corresponent.
5. Una auditoria semàntica revisa contradiccions, filtracions i deduïbilitat. Es poden invalidar i regenerar les fases afectades fins a dues vegades, dins del pressupost temporal global. Si no es supera la revisió, la partida no passa a `PLAYER_INFO`.

Les respostes estructurades utilitzen contractes estrictes. Un JSON vàlid no garanteix coherència narrativa; la validació determinista i la revisió semàntica són complementàries.

## Recuperació i revelació

Els passos completats es persisteixen al punt de recuperació privat del JSON de la partida. Tornar a iniciar una generació fallida o interrompuda reprèn els passos vàlids pendents. La signatura de recuperació incorpora participants, dificultat, rondes, model, mida de lot, pressupostos i versió; si canvia, s'invalida el punt de recuperació. Reiniciar o eliminar partides cancel·la les generacions afectades.

No exposeu checkpoints, solucions anticipades ni dades de depuració a la vista pública. Durant `PLAYING`, el backend publica pistes automàticament per ronda o manualment a petició del mestre; les pistes publicades s'identifiquen per ID per evitar duplicacions.

## Temps, reintents i cost

Consulteu `apps/backend/.env.example` i `apps/backend/src/config/env.ts`. Es poden configurar límits de tokens per fase, mida i concurrència de lots i timeouts per pas i globals. Per defecte són 90 segons per pas i 600 segons globals.

Per defecte el backend admet un cas en execució i fins a tres en espera (`GENERATION_MAX_CONCURRENT` / `GENERATION_MAX_QUEUED`). L'espera és `QUEUED` dins de `GENERATING`, no consumeix el timeout global, i una cua plena respon 429 sense modificar la partida. El Master pot aturar la generació conservant el lobby i reprendre una generació interrompuda. Consulteu [INFRA-05](generation-concurrency.md) per als contractes, riscos i límits operatius.

La IA utilitza reintents acotats (fins a tres en les fases que ho especifiquen) i pot ampliar el pressupost davant una resposta truncada. L'SDK no afegeix reintents ocults. Els errors d'autenticació/configuració no s'han de tractar com a errors transitoris. El límit de reparacions globals és independent dels reintents per petició.

La telemetria suma peticions reals sense duplicar mesures de l'orquestrador. El consum inclou intents fallits quan l'API retorna usage; si no hi ha usage, el consum queda indeterminat.

## Validació automàtica

Des de l'arrel:

```sh
pnpm --filter @cluedo/backend typecheck
pnpm --filter @cluedo/backend test
pnpm --filter @cluedo/backend build
```

Les proves substitueixen el transport d'OpenAI amb credencials fictícies i comproven contractes, generació, recuperació, reparació, cancel·lació i Swagger. No mesuren la qualitat real del model. GitHub Actions també executa aquestes comprovacions per a canvis de backend rellevants.

### Prova real opcional

Només amb autorització explícita pel consum d'API, configureu `OPENAI_API_KEY` en un entorn segur i executeu, des de `apps/backend`:

```sh
BENCHMARK_PLAYERS=3,8,12,15 BENCHMARK_RUNS=3 npm run test:live
```

El benchmark permet 3–15 participants i 1–10 repeticions. Utilitza l'orquestrador real amb emmagatzematge de prova a memòria, sense tocar les partides del servidor. Informa d'èxit, durada, intents i tokens. Per estimar el cost, definiu `BENCHMARK_INPUT_USD_PER_MILLION` i `BENCHMARK_OUTPUT_USD_PER_MILLION` amb les tarifes vigents; estima tota l'entrada com a no emmagatzemada en memòria cau.

Compareu models repetint la mateixa prova amb `OPENAI_MODEL=gpt-6-luna` i `OPENAI_MODEL=gpt-6.2-sol`, sempre que el compte tingui accés. Això compara models sobre el flux actual, no sobre versions antigues de l'orquestrador.

Abans de fusionar canvis de generació significatius, reviseu també la deduïbilitat de casos grans i els costos observats amb proves reals autoritzades. La fusió i el desplegament són passos separats.
