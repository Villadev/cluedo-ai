import { Router, Request, Response } from 'express';
import { GameController } from '../controllers/game.controller.js';
import { asyncHandler } from '../utils/async-handler.js';

const gameRouter = Router();
const controller = new GameController();

/**
 * @openapi
 * /game:
 *   post:
 *     summary: Crear partida
 *     description: Crea una nova partida amb ajustos opcionals. Si no s’indica cap model, s’aplica la configuració del servidor.
 *     requestBody:
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               name:
 *                 type: string
 *                 maxLength: 80
 *               maxRounds:
 *                 type: integer
 *                 minimum: 1
 *               difficulty:
 *                 type: string
 *                 enum: [easy, medium, hard, extreme]
 *               generationModel:
 *                 type: string
 *                 enum: [gpt-6-luna, gpt-6.2-sol]
 *     responses:
 *       200:
 *         description: Partida creada amb el model de generació efectiu.
 *       400:
 *         description: Ajustos de partida no vàlids.
 */
gameRouter.get('/resolve', asyncHandler((req: Request, res: Response) => controller.resolveSession(req, res)));
gameRouter.post('/', asyncHandler((req: Request, res: Response) => controller.createGame(req, res)));
/**
 * @openapi
 * /game/{id}/settings:
 *   patch:
 *     summary: Actualitzar ajustos de la sala d'espera
 *     description: Permet canviar el nombre de rondes, la dificultat i el model de generació a la sala d’espera.
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *         description: ID de la partida
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               maxRounds:
 *                 type: integer
 *                 minimum: 1
 *                 description: Nombre màxim de rondes
 *               difficulty:
 *                 type: string
 *                 enum: [easy, medium, hard, extreme]
 *                 description: Nivell de dificultat
 *               generationModel:
 *                 type: string
 *                 enum: [gpt-6-luna, gpt-6.2-sol]
 *                 description: Model que generarà el cas
 *     responses:
 *       200:
 *         description: Ajustos actualitzats correctament.
 *       400:
 *         description: Ajustos no vàlids.
 *       409:
 *         description: La partida ja no és a la sala d’espera.
 */
gameRouter.patch('/:id/settings', asyncHandler((req: Request, res: Response) => controller.updateSettings(req, res)));

gameRouter.delete('/', asyncHandler((req: Request, res: Response) => controller.deleteAllGames(req, res)));
gameRouter.get('/', asyncHandler((req: Request, res: Response) => controller.listAllGames(req, res)));

/**
 * @openapi
 * /game/{id}/join:
 *   post:
 *     summary: Unir-se a partida
 *     description: Permet a un nou jugador registrar-se a la partida.
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *         description: ID de la partida
 *     responses:
 *       200:
 *         description: Jugador unit correctament.
 */
gameRouter.post('/:id/join', asyncHandler((req: Request, res: Response) => controller.joinGame(req, res)));

/**
 * @openapi
 * /game/{id}/start:
 *   post:
 *     summary: Iniciar partida
 *     description: Genera el cas de manera asíncrona. Reprèn les fases pendents després d’una fallada o d’un reinici del servidor, conservant el cas si participants i configuració no han canviat. No inicia una segona generació concurrent. Les sol·licituds acceptades esperen en una cua FIFO amb capacitat limitada; si és plena, no es modifica la partida.
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *         description: ID de la partida
 *     responses:
 *       200:
 *         description: Generació acceptada (en cua o iniciada).
 *       409:
 *         description: La partida ja ha començat o està en generació.
 *       429:
 *         description: Cua de generació plena; es pot reintentar més endavant.
 */
gameRouter.post('/:id/start', asyncHandler((req: Request, res: Response) => controller.startGame(req, res)));
/**
 * @openapi
 * /game/{id}/generation/cancel:
 *   post:
 *     summary: Cancel·lar la generació
 *     description: Atura la generació en cua o activa, retorna al lobby i conserva els participants, els ajustos i els passos completats.
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *         description: ID de la partida
 *     responses:
 *       200:
 *         description: Generació cancel·lada.
 *       409:
 *         description: La partida no està en generació.
 */
gameRouter.post('/:id/generation/cancel', asyncHandler((req: Request, res: Response) => controller.cancelGeneration(req, res)));

/**
 * @openapi
 * /game/{id}/play:
 *   post:
 *     summary: Començar a jugar
 *     description: Canvia l'estat de la partida de PLAYER_INFO a PLAYING.
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *         description: ID de la partida
 *     responses:
 *       200:
 *         description: Partida en marxa.
 */
gameRouter.post('/:id/play', asyncHandler((req: Request, res: Response) => controller.playGame(req, res)));


/**
 * @openapi
 * /game/{id}/ask:
 *   post:
 *     summary: Fer una pregunta
 *     description: Envia una pregunta al narrador de la partida.
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *         description: ID de la partida
 *     responses:
 *       200:
 *         description: Resposta obtinguda.
 */
gameRouter.post('/:id/ask', asyncHandler((req: Request, res: Response) => controller.handleQuestion(req, res)));

/**
 * @openapi
 * /game/{id}/accuse:
 *   post:
 *     summary: Realitzar acusació
 *     description: Un jugador intenta resoldre el cas acusant un sospitós.
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *         description: ID de la partida
 *     responses:
 *       200:
 *         description: Resultat de l'acusació.
 */
gameRouter.post('/:id/accuse', asyncHandler((req: Request, res: Response) => controller.handleAccusation(req, res)));

/**
 * @openapi
 * /game/{id}/intro:
 *   get:
 *     summary: Obtenir introducció
 *     description: Retorna la narrativa inicial del cas.
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *         description: ID de la partida
 *     responses:
 *       200:
 *         description: Narrativa inicial.
 */
gameRouter.get('/:id/instructions', asyncHandler((req: Request, res: Response) => controller.getInstructions(req, res)));

gameRouter.get('/:id/intro', asyncHandler((req: Request, res: Response) => controller.getIntro(req, res)));

/**
 * @openapi
 * /game/{id}/clues/round/{roundNumber}:
 *   get:
 *     summary: Obtenir pistes per ronda
 *     description: Retorna les pistes generades per a una ronda específica.
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *       - in: path
 *         name: roundNumber
 *         required: true
 *         schema:
 *           type: integer
 *     responses:
 *       200:
 *         description: Llista de pistes de la ronda.
 */
gameRouter.get('/:id/clues/round/:roundNumber', asyncHandler((req: Request, res: Response) => controller.getCluesByRound(req, res)));

/**
 * @openapi
 * /game/{id}/clues/{clueId}/publish:
 *   post:
 *     summary: Enviar una pista ara
 *     description: Publica al xat una pista pendent durant la ronda actual, encara que estigui prevista per a una altra ronda. Repetir la petició no torna a publicar la pista.
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *         description: ID de la partida
 *       - in: path
 *         name: clueId
 *         required: true
 *         schema:
 *           type: string
 *         description: ID de la pista
 *     responses:
 *       200:
 *         description: La pista consta com a publicada.
 *       400:
 *         description: Identificadors no vàlids.
 *       404:
 *         description: Partida o pista no trobada.
 *       409:
 *         description: La partida no està en curs i la pista encara no s’ha publicat.
 */
gameRouter.post('/:id/clues/:clueId/publish', asyncHandler((req: Request, res: Response) => controller.publishClue(req, res)));

/**
 * @openapi
 * /game/{id}/players/{playerId}/secret:
 *   get:
 *     summary: Obtenir secret del jugador
 *     description: Retorna la informació secreta assignada a un jugador.
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *       - in: path
 *         name: playerId
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *     responses:
 *       200:
 *         description: Secret del jugador.
 */
gameRouter.get('/:id/players/:playerId/secret', asyncHandler((req: Request, res: Response) => controller.getPlayerSecret(req, res)));

/**
 * @openapi
 * /game/{id}/timeline/log:
 *   post:
 *     summary: Registrar esdeveniment al timeline
 *     description: Permet a la UI registrar esdeveniments personalitzats com TTS_PLAYED.
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               type:
 *                 type: string
 *               description:
 *                 type: string
 *     responses:
 *       200:
 *         description: Event registrat correctament.
 */
gameRouter.post('/:id/timeline/log', asyncHandler((req: Request, res: Response) => controller.logTimelineEvent(req, res)));

/**
 * @openapi
 * /game/{id}/debug:
 *   get:
 *     summary: Obtenir dades de depuració
 *     description: Retorna l’estat complet de la partida. Cada pista publicada inclou la ronda d’enviament i, si està disponible, el número de seqüència del missatge.
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *         description: ID de la partida
 *     responses:
 *       200:
 *         description: Dades de depuració obtingudes.
 */
gameRouter.get('/:id/debug', asyncHandler((req: Request, res: Response) => controller.debug(req, res)));

/**
 * @openapi
 * /game/{id}/options:
 *   get:
 *     summary: Obtenir opcions d'acusació
 *     description: Retorna les llistes d'armes i llocs vàlids per a la partida.
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *         description: ID de la partida
 *     responses:
 *       200:
 *         description: Llistes d'armes i llocs.
 */
gameRouter.get('/:id/options', asyncHandler((req: Request, res: Response) => controller.getOptions(req, res)));

/**
 * @openapi
 * /game/{id}/timeline:
 *   get:
 *     summary: Obtenir historial d'esdeveniments
 *     description: Retorna una llista cronològica de tots els esdeveniments de la partida.
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *         description: ID de la partida
 *     responses:
 *       200:
 *         description: Historial d'esdeveniments obtingut.
 */
gameRouter.get('/:id/timeline', asyncHandler((req: Request, res: Response) => controller.timeline(req, res)));

/**
 * @openapi
 * /game/{id}/chat:
 *   get:
 *     summary: Obtenir historial del xat
 *     description: Retorna tots els missatges enviats al xat.
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *         description: ID de la partida
 *     responses:
 *       200:
 *         description: Historial del xat obtingut.
 */
gameRouter.get('/:id/chat', asyncHandler((req: Request, res: Response) => controller.getChat(req, res)));

/**
 * @openapi
 * /game/{id}/questions:
 *   get:
 *     summary: Obtenir historial de preguntes
 *     description: Retorna totes les preguntes realitzades pels jugadors.
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *         description: ID de la partida
 *     responses:
 *       200:
 *         description: Historial de preguntes obtingut.
 */
gameRouter.get('/:id/questions', asyncHandler((req: Request, res: Response) => controller.getQuestions(req, res)));

/**
 * @openapi
 * /game/{id}/state:
 *   get:
 *     summary: Obtenir informació resumida de l'estat
 *     description: Retorna l'estat actual, nombre de jugadors, personatges i ronda.
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *         description: ID de la partida
 *     responses:
 *       200:
 *         description: Estat de la partida obtingut.
 */
/**
 * @openapi
 * /game/{id}/players:
 *   get:
 *     summary: Llistar participants
 *     description: Retorna la llista completa de participants amb els seus personatges (si estan assignats).
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *         description: ID de la partida
 *     responses:
 *       200:
 *         description: Llista de participants obtinguda.
 */
gameRouter.get('/:id/players', asyncHandler((req: Request, res: Response) => controller.getPlayers(req, res)));

/**
 * @openapi
 * /game/{id}/solution:
 *   get:
 *     summary: Obtenir solució
 *     description: Retorna la solució del cas (assassí, arma, lloc) si ja ha estat generada.
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *         description: ID de la partida
 *     responses:
 *       200:
 *         description: Solució del cas obtinguda.
 */
gameRouter.get('/:id/solution', asyncHandler((req: Request, res: Response) => controller.getSolution(req, res)));

/**
 * @openapi
 * /game/{id}/state:
 *   get:
 *     summary: Obtenir l’estat de la partida
 *     description: Retorna la fase, la ronda i els ajustos actuals, inclòs el model de generació efectiu. generationPhase pot ser QUEUED; generationActive indica si hi ha feina reservada, en cua o activa al procés actual.
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *         description: ID de la partida
 *     responses:
 *       200:
 *         description: Estat actual de la partida.
 */
gameRouter.get('/:id/state', asyncHandler((req: Request, res: Response) => controller.getState(req, res)));

/**
 * @openapi
 * /game/{id}:
 *   get:
 *     summary: Obtenir estat de la partida
 *     description: Retorna l'estat públic actual d'una partida.
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *         description: ID de la partida
 *       - in: query
 *         name: playerId
 *         schema:
 *           type: string
 *           format: uuid
 *         description: ID del jugador que fa la petició (opcional)
 *     responses:
 *       200:
 *         description: Estat de la partida obtingut.
 */
gameRouter.get('/:id', asyncHandler((req: Request, res: Response) => controller.getGame(req, res)));

/**
 * @openapi
 * /game/{id}/force-next-round:
 *   post:
 *     summary: Forçar següent ronda
 *     description: Avança immediatament a la següent ronda de la partida.
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *         description: ID de la partida
 *     responses:
 *       200:
 *         description: Ronda avançada correctament.
 */
gameRouter.post('/:id/force-next-round', asyncHandler((req: Request, res: Response) => controller.forceNextRound(req, res)));

/**
 * @openapi
 * /game/{id}/reset:
 *   post:
 *     summary: Reiniciar partida
 *     description: Reinicia completament la partida, eliminant jugadors i esborrant l'historial.
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *         description: ID de la partida
 *     responses:
 *       200:
 *         description: Partida reiniciada correctament.
 */
gameRouter.post('/:id/reset', asyncHandler((req: Request, res: Response) => controller.resetGame(req, res)));

/**
 * @openapi
 * /game/{id}/users:
 *   get:
 *     summary: Llistar jugadors
 *     description: Retorna la llista detallada dels jugadors (ID i nom) a la partida.
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *         description: ID de la partida
 *     responses:
 *       200:
 *         description: Llista de jugadors obtinguda.
 */
gameRouter.get('/:id/users', asyncHandler((req: Request, res: Response) => controller.getUsers(req, res)));

/**
 * @openapi
 * /game/{id}/users/{userId}:
 *   delete:
 *     summary: Eliminar jugador
 *     description: Elimina un jugador específic de la partida.
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *         description: ID de la partida
 *       - in: path
 *         name: userId
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *         description: ID del jugador a eliminar
 *     responses:
 *       200:
 *         description: Jugador eliminat correctament.
 */
gameRouter.delete('/:id/users/:userId', asyncHandler((req: Request, res: Response) => controller.deleteUser(req, res)));

export { gameRouter };
