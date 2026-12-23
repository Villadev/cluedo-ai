import { AIService } from '../services/AIService.js';
import { GameStoreService } from '../services/game-store.service.js';
import { CaseOrchestratorService } from '../services/case-orchestrator.service.js';
import {
  Game,
  GameState,
  GameStates,
  Player,
  Character,
  ChatMessage,
  Clue,
  ClueType,
  Turn,
  Question,
  AskQuestionInput,
  AccusationInput,
  PublicGameView,
  PublicPlayerView,
  PublicClueView,
  TimelineEvent,
  Difficulty,
  WinnerType,
  GameSolution,
  AIServiceClue,
DebugData,
  GameResult,
  GenerationPhases,
  GenerationModel
} from '../types/game.types.js';
import { generateId, nowIso } from '../utils/id.js';
import { HttpError } from '../utils/http-error.js';
import { telemetryService } from "../services/telemetry.service.js";
import { errorLogger } from '../utils/error-logger.js';
import { WEAPONS, LOCATIONS } from '../config/game-options.js';
import { env } from '../config/env.js';

const MAX_PLAYERS = 17;
const MIN_SUSPECTS = 4;

export class GameEngine {
  private onSystemEvent?: (gameId: string, message: string, type?: ChatMessage['type'], roundNumber?: number, sequenceId?: number, timestamp?: number) => void;
  private onGameStateChange?: (gameId: string, state: GameState, info: ReturnType<GameEngine['stateInfo']>) => void;
  private orchestrator: CaseOrchestratorService;

  constructor(
    private readonly store: GameStoreService,
    private readonly aiService: AIService
  ) {
    this.orchestrator = new CaseOrchestratorService(aiService, store);
  }

  public setSystemEventListener(listener: (gameId: string, message: string, type?: ChatMessage['type'], roundNumber?: number, sequenceId?: number, timestamp?: number) => void): void {
    this.onSystemEvent = listener;
  }
  private pushSystemMessage(game: Game, message: string, type: ChatMessage['type'] = 'system', clueId?: string): { seq: number, timestamp: number } {
    const timestamp = Date.now();
    const sequenceId = game.nextSequenceId++;
    const playerName = type === 'clue' || type === 'narrator' ? 'Narrador 🕵️‍♂️' : 'Sistema ⚙️';

    game.chatHistory.push({
      type,
      message,
      timestamp,
      roundNumber: game.roundNumber,
      sequenceId,
      clueId,
      playerName
    } as any);

    return { seq: sequenceId, timestamp };
  }


  public setGameStateChangeListener(listener: (gameId: string, state: GameState, info: ReturnType<GameEngine['stateInfo']>) => void): void {
    this.onGameStateChange = listener;
  }

  private emitStateChange(game: Game): void {
    this.onGameStateChange?.(game.id, game.state, this.stateInfo(game));
  }

  private async commitAndEmit(game: Game, previousSequenceId: number, previousState: GameState): Promise<void> {
    await this.store.save(game);
    for (const message of game.chatHistory) {
      if (message.sequenceId !== undefined && message.sequenceId >= previousSequenceId) {
        this.onSystemEvent?.(game.id, message.message, message.type, message.roundNumber, message.sequenceId, message.timestamp);
      }
    }
    if (game.state !== previousState) this.emitStateChange(game);
  }

  public async createGame(maxRounds: number = 5, name: string = 'Misteri', difficulty: Difficulty = 'hard', generationModel?: GenerationModel): Promise<Game> {
    const timestamp = nowIso();
    const game: Game = {
      id: generateId(),
      name: name.trim() || 'Misteri',
      state: 'LOBBY',
      players: [],
      characters: [],
      assassinCharacterId: null,
      murder: null,
      introNarrative: null,
      solution: null,
      clues: [],
      turns: [],
      currentTurnIndex: 0,
      roundNumber: 1,
      maxRounds,
      tensionLevel: 0,
      difficulty,
      generationModel,
      winnerPlayerId: null,
      winnerType: null,
      timeline: [],
      chatHistory: [],
      questionHistory: [],
      nextSequenceId: 1,
      createdAt: timestamp,
      updatedAt: timestamp,
      generationPhase: GenerationPhases.IDLE
    };

    game.code = this.makeCode(game.name!, game.id, 8);
    await this.store.withGame(game.id, () => this.store.create(game));
    return game;
  }

  private makeCode(name: string, id: string, length: number): string {
    const slug = name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 16) || 'JOC';
    return `${slug}-${id.replace(/-/g, '').slice(0, length).toUpperCase()}`;
  }

  public async resolveSession(gameCode: string, playerCode?: string): Promise<{ gameId: string; playerId?: string }> {
    const games = (await this.store.list()).filter(g => g.id.toLowerCase() === gameCode.toLowerCase() || (g.code || this.makeCode(g.name || 'Misteri', g.id, 8)).toLowerCase() === gameCode.toLowerCase());
    if (games.length !== 1) throw new Error('Partida no trobada o codi ambigu');
    const game = games[0]!;
    if (!playerCode) return { gameId: game.id };
    const players = game.players.filter(p => p.type === 'real' && (p.id.toLowerCase() === playerCode.toLowerCase() || (p.code || this.makeCode(p.nickname, p.id, 6)).toLowerCase() === playerCode.toLowerCase()));
    if (players.length !== 1) throw new Error('Participant no trobat en aquesta partida');
    return { gameId: game.id, playerId: players[0]!.id };
  }

  public async addPlayer(gameId: string, nickname: string): Promise<Game> {
    return this.store.withGame(gameId, async () => {
      const game = await this.getGameOrThrow(gameId);
      if (game.state === GameStates.GENERATING) {
        throw new Error("No es poden afegir jugadors mentre s'està generant el cas.");
      }
      if (game.state !== GameStates.LOBBY) {
        throw new Error("La partida no està en fase de registre.");
      }

      const normalizedNickname = nickname.trim().toLowerCase();
      if (game.players.some(p => p.nickname.trim().toLowerCase() === normalizedNickname)) {
        throw new Error("Aquest sobrenom ja està en ús.");
      }
      if (game.players.length >= MAX_PLAYERS) {
        throw new Error("S'ha assolit el límit de jugadors.");
      }

      const player: Player = {
        id: generateId(),
        nickname,
        characterId: null,
        isReady: false,
        isEliminated: false,
        hasAccused: false,
        askedThisRound: false,
        accusedThisRound: false,
        accusationCooldown: 0,
        type: "real"
      };

      player.code = this.makeCode(nickname, player.id, 6);
      game.players.push(player);
      game.updatedAt = nowIso();
      this.recordTimelineEvent(game, {
        type: 'PLAYER_JOIN',
        playerId: player.id,
        description: `Jugador afegit: ${nickname}`
      });
      await this.store.save(game);

      return game;
    });
  }

  public async startGame(gameId: string): Promise<Game> {
    return this.store.withGame(gameId, async () => {
      const game = await this.getGameOrThrow(gameId);

      if (game.state !== GameStates.LOBBY && !(game.state === GameStates.GENERATING && !this.orchestrator.isGenerating(gameId))) {
        throw new HttpError(409, "La partida ja ha començat o està en cua de generació.");
      }

      if (game.players.length < 2) {
        throw new Error("Es necessiten almenys 2 jugadors reals.");
      }

      if (game.players.length < MIN_SUSPECTS) {
        const npcCount = MIN_SUSPECTS - game.players.length;
        let npcIndex = 1;
        for (let i = 0; i < npcCount; i++) {
          let npcNickname = `Sospitós ${npcIndex}`;
          while (game.players.some(p => p.nickname.trim().toLowerCase() === npcNickname.toLowerCase())) {
            npcIndex++;
            npcNickname = `Sospitós ${npcIndex}`;
          }

          const npc: Player = {
            id: generateId(),
            nickname: npcNickname,
            characterId: null,
            isReady: true,
            isEliminated: false,
            hasAccused: false,
            askedThisRound: false,
            accusedThisRound: false,
            accusationCooldown: 0,
            type: "npc"
          };
          game.players.push(npc);
          npcIndex++;
        }
      }

      const reservation = this.orchestrator.reserveGeneration(gameId);
      try {
        game.state = GameStates.GENERATING;
        game.generationPhase = GenerationPhases.QUEUED;
        game.generationStepStartedAt = Date.now();
        game.generationAttempts = 0;
        game.generationError = undefined;
        await this.store.save(game);
      } catch (error) {
        reservation.cancel();
        throw error;
      }

      // Dispatch only once durable state has been committed; never hold the game lock during AI work.
      void reservation.start(game.difficulty, game.maxRounds).catch(err => {
        console.error("[GAME ENGINE] Async generation error:", err);
      });
      this.emitStateChange(game);

      return game;
    });
  }

  public async cancelGeneration(gameId: string): Promise<Game> {
    return this.store.withGame(gameId, async () => {
      const game = await this.getGameOrThrow(gameId);
      if (game.state !== GameStates.GENERATING) {
        throw new HttpError(409, 'La partida no està en generació.');
      }
      // Preserve the lobby, settings and completed checkpoints; abort only once
      // the new state is durable, so a failed write cannot orphan a generation.
      game.state = GameStates.LOBBY;
      game.generationPhase = GenerationPhases.IDLE;
      game.generationError = undefined;
      game.generationStepStartedAt = undefined;
      game.generationAttempts = undefined;
      game.updatedAt = nowIso();
      await this.store.save(game);
      this.orchestrator.cancel(gameId);
      this.emitStateChange(game);
      return game;
    });
  }

  public async playGame(gameId: string): Promise<Game> {
    return this.store.withGame(gameId, async () => {
      const game = await this.getGameOrThrow(gameId);
      if (game.state !== GameStates.PLAYER_INFO) {
        throw new Error("La partida no està en fase de revelació de personatges.");
      }

      const previousState = game.state;
      const previousSequenceId = game.nextSequenceId;
      game.state = GameStates.PLAYING;
      game.roundNumber = 1;
      game.updatedAt = nowIso();

      const firstRealPlayerIndex = game.players.findIndex(p => p.type === 'real');
      game.currentTurnIndex = firstRealPlayerIndex >= 0 ? firstRealPlayerIndex : 0;

      this.recordTimelineEvent(game, {
        type: 'STATE_CHANGE',
        description: "L'investigació ha començat."
      });

      const msg = `Comença la ronda ${game.roundNumber}.`;
      console.log("[ROUND START DETECTED]", game.roundNumber);
      this.pushSystemMessage(game, msg);
      // Reveal Round 1 clues in the same durable state transition.
      this.revealCluesForRound(game, 1);
      await this.commitAndEmit(game, previousSequenceId, previousState);

      return game;
    });
  }

  public async getGame(gameId: string, playerId?: string): Promise<PublicGameView> {
    return await this.getPublicState(gameId, playerId);
  }

  public async getPublicState(gameId: string, playerId?: string): Promise<PublicGameView> {
    const game = await this.getGameOrThrow(gameId);
    return this.publicState(game, playerId);
  }

  private publicState(game: Game, playerId?: string): PublicGameView {
    const player = playerId ? game.players.find(p => p.id === playerId) : undefined;
    const publishedClueIds = new Set(game.chatHistory.filter(message => message.type === 'clue').map(message => message.clueId));

    return {
      id: game.id,
      name: game.name || 'Misteri',
      code: game.code || this.makeCode(game.name || 'Misteri', game.id, 8),
      state: game.state,
      players: game.players.map(p => ({
        id: p.id,
        code: p.code || this.makeCode(p.nickname, p.id, 6),
        nickname: p.nickname,
        character: p.id === playerId || game.state === GameStates.FINISHED
          ? game.characters.find(c => c.id === p.characterId)
          : undefined,
        isReady: p.isReady,
        isEliminated: p.isEliminated,
        hasAccused: p.hasAccused,
        askedThisRound: p.askedThisRound,
        accusedThisRound: p.accusedThisRound,
        accusationCooldown: p.accusationCooldown,
        isAssassin: p.characterId === game.assassinCharacterId,
        type: p.type
      })),
      clues: game.clues
        .filter(c => c.roundNumber <= game.roundNumber || publishedClueIds.has(c.id))
        .map(c => ({
          id: c.id,
          text: c.text,
          type: c.type,
          roundNumber: c.roundNumber,
          createdAt: c.createdAt
        })),
      currentTurnPlayerId: game.players[game.currentTurnIndex]?.id || null,
      roundNumber: game.roundNumber,
      maxRounds: game.maxRounds,
      tensionLevel: game.tensionLevel,
      difficulty: game.difficulty,
      generationModel: game.generationModel ?? env.OPENAI_MODEL,
      winnerPlayerId: game.winnerPlayerId,
      winnerType: game.winnerType,
      createdAt: game.createdAt,
      updatedAt: game.updatedAt,
      nextSequenceId: game.nextSequenceId,
      generationActive: game.state === GameStates.GENERATING && this.orchestrator.isGenerating(game.id),
      generationPhase: game.generationPhase,
      generationStepStartedAt: game.generationStepStartedAt,
      generationAttempts: game.generationAttempts,
      generationError: game.generationError
    };
  }

  public async getResyncData(gameId: string, playerId?: string): Promise<{ gameState: PublicGameView; chatHistory: ChatMessage[] }> {
    const game = await this.getGameOrThrow(gameId);
    return { gameState: this.publicState(game, playerId), chatHistory: game.chatHistory };
  }

  public async getChatHistory(gameId: string): Promise<ChatMessage[]> {
    const game = await this.getGameOrThrow(gameId);
    return game.chatHistory;
  }

  public async recordChatMessage(gameId: string, message: ChatMessage): Promise<void> {
    return this.store.withGame(gameId, async () => {
      const game = await this.getGameOrThrow(gameId);

      // Check for duplicates
      if (message.sequenceId !== undefined) {
          const exists = game.chatHistory.some(m => m.sequenceId === message.sequenceId && m.type === message.type);
          if (exists) return;
      }

      game.chatHistory.push(message);
      game.updatedAt = nowIso();
      await this.store.save(game);
    });
  }

  public async askQuestion(gameId: string, input: AskQuestionInput): Promise<{ game: Game, response: string }> {
    let game = await this.getGameOrThrow(gameId);
    let player = this.getPlayerOrThrow(game, input.playerId);

    if (game.state !== GameStates.PLAYING) {
      throw new Error('La partida no està en curs');
    }



    this.assertActivePlayer(player);

    if (player.askedThisRound) {
      throw new Error('Ja has fet una pregunta en aquesta ronda');
    }

    const roundNumber = game.roundNumber;
    const publicStateStr = JSON.stringify(this.publicState(game, player.id));

    const aiResult = await this.aiService.respondToQuestion(game.id, publicStateStr, input.question, game.difficulty);

    // Re-read and serialize the write, without holding a lock during AI.
    return this.store.withGame(gameId, async () => {
      game = await this.getGameOrThrow(gameId);
      if (game.state !== GameStates.PLAYING || game.roundNumber !== roundNumber) {
        throw new HttpError(409, 'La ronda ha canviat mentre es preparava la resposta.');
      }
      player = this.getPlayerOrThrow(game, input.playerId);
      this.assertActivePlayer(player);
      if (player.askedThisRound) {
        throw new HttpError(409, 'Ja has fet una pregunta en aquesta ronda');
      }

      const questionMsg: ChatMessage = {
        type: 'player',
        playerId: player.id,
        playerName: player.nickname,
        message: input.question,
        timestamp: Date.now(),
        roundNumber: game.roundNumber,
        sequenceId: game.nextSequenceId++
      };
      game.chatHistory.push(questionMsg);

      const narratorMsg: ChatMessage = {
        type: 'narrator',
        playerName: 'Narrador 🕵️‍♂️',
        message: aiResult.response,
        timestamp: Date.now(),
        roundNumber: game.roundNumber,
        sequenceId: game.nextSequenceId++
      };
      game.chatHistory.push(narratorMsg);

      player.askedThisRound = true;
      game.updatedAt = nowIso();
      await this.store.save(game);

      return { game, response: aiResult.response };
    });
  }

  public async makeAccusation(gameId: string, input: AccusationInput): Promise<{ game: Game, success: boolean }> {
    return this.store.withGame(gameId, async () => {
      const game = await this.getGameOrThrow(gameId);
      const player = this.getPlayerOrThrow(game, input.playerId);

      if (game.state !== GameStates.PLAYING) {
        throw new Error('La partida no està en curs');
      }




      this.assertActivePlayer(player);

      if (player.accusedThisRound) {
        throw new Error('Ja has fet una acusació en aquesta ronda');
      }

      if (player.accusationCooldown > 0) {
        throw new Error(`Has d'esperar ${player.accusationCooldown} rondes per tornar a acusar`);
      }

      const previousSequenceId = game.nextSequenceId;
      const previousState = game.state;
      const isCorrect =
        input.accusedPlayerId === game.murder?.killerPlayerId &&
        input.weapon.toLowerCase() === game.murder?.weapon.toLowerCase() &&
        input.location.toLowerCase() === game.murder?.location.toLowerCase();

      if (isCorrect) {
        game.state = GameStates.FINISHED;
        game.winnerPlayerId = player.id;
        game.winnerType = 'INVESTIGATORS';

        const msg = `¡Felicitats! En ${player.nickname} ha resolt el cas. L'assassí era ${game.solution?.assassin}.`;
        this.recordTimelineEvent(game, {
          type: 'GAME_END',
          playerId: player.id,
          description: msg
        });

        this.pushSystemMessage(game, msg);

      } else {
        player.accusationCooldown = 2;
        player.accusedThisRound = true;

        const msg = `L'acusació d'en ${player.nickname} ha estat incorrecta. Haurà d'esperar 2 rondes.`;
        this.recordTimelineEvent(game, {
          type: 'ACCUSATION',
          playerId: player.id,
          success: false,
          description: msg
        });

        this.pushSystemMessage(game, msg);
      }

      game.updatedAt = nowIso();
      this.advanceTurn(game);
      await this.commitAndEmit(game, previousSequenceId, previousState);

      return { game, success: isCorrect };
    });
  }

  public async removePlayer(gameId: string, playerId: string): Promise<Game> {
    return this.store.withGame(gameId, async () => {
      const game = await this.getGameOrThrow(gameId);
      if (game.state === GameStates.GENERATING) throw new HttpError(409, 'No es poden eliminar participants durant la generació.');
      game.players = game.players.filter(p => p.id !== playerId);
      game.updatedAt = nowIso();
      await this.store.save(game);
      return game;
    });
  }

  public async nextTurn(gameId: string, expectedRound?: number, expectedPlayerId?: string): Promise<void> {
    return this.store.withGame(gameId, async () => {
      const game = await this.getGameOrThrow(gameId);
      if (game.state !== GameStates.PLAYING || (expectedRound !== undefined && game.roundNumber !== expectedRound) ||
          (expectedPlayerId !== undefined && !game.players.some(player => player.id === expectedPlayerId && player.askedThisRound))) return;
      const previousSequenceId = game.nextSequenceId;
      const previousState = game.state;
      this.advanceTurn(game);
      await this.commitAndEmit(game, previousSequenceId, previousState);
    });
  }

  private advanceTurn(game: Game): void {
    if (game.state !== GameStates.PLAYING) return;
    const realPlayers = game.players.filter(p => p.type === 'real');
    const allPlayersActed = realPlayers.every((p) => p.askedThisRound || p.accusedThisRound || p.isEliminated);

    if (allPlayersActed) {
      this.advanceRound(game);
    } else {
      let nextIndex = game.currentTurnIndex;
      let count = 0;
      do {
        nextIndex = (nextIndex + 1) % game.players.length;
        count++;
      } while (
        (game.players[nextIndex]?.type === 'npc' ||
        game.players[nextIndex]?.isEliminated ||
        game.players[nextIndex]?.askedThisRound ||
        game.players[nextIndex]?.accusedThisRound) &&
        count < game.players.length
      );
      game.currentTurnIndex = nextIndex;
    }

    game.updatedAt = nowIso();
  }

  private getCluePublications(game: Game): Map<string, ChatMessage> {
    const publications = new Map<string, ChatMessage>();
    const legacy: ChatMessage[] = [];
    for (const message of game.chatHistory) {
      if (message.type !== 'clue') continue;
      if (message.clueId) {
        if (!publications.has(message.clueId)) publications.set(message.clueId, message);
      } else {
        legacy.push(message);
      }
    }

    // Older games stored only the message text and the round for automatic clues.
    for (const message of legacy) {
      const clue = game.clues.find(entry =>
        !publications.has(entry.id) && entry.roundNumber === message.roundNumber &&
        (entry.text || 'Pista no disponible temporalment') === message.message
      );
      if (clue) publications.set(clue.id, message);
    }
    return publications;
  }

  private revealCluesForRound(game: Game, roundNumber: number): void {
    const publications = this.getCluePublications(game);
    this.publishClues(game, game.clues.filter(clue =>
      clue.roundNumber === roundNumber && !publications.has(clue.id)
    ));
  }

  public async publishClue(gameId: string, clueId: string): Promise<void> {
    return this.store.withGame(gameId, async () => {
      const game = await this.store.getById(gameId);
      if (!game) throw new HttpError(404, 'Partida no trobada.');
      const clue = game.clues.find(entry => entry.id === clueId);
      if (!clue) throw new HttpError(404, 'Pista no trobada en aquesta partida.');
      if (this.getCluePublications(game).has(clueId)) return;
      if (game.state !== GameStates.PLAYING) {
        throw new HttpError(409, 'Només es poden enviar pistes quan la partida està en curs.');
      }
      const previousSequenceId = game.nextSequenceId;
      this.publishClues(game, [clue]);
      await this.commitAndEmit(game, previousSequenceId, game.state);
    });
  }

  private publishClues(game: Game, clues: Clue[]): void {
    if (!clues.length) return;
    for (const clue of clues) {
      const text = clue.text || 'Pista no disponible temporalment';
      this.pushSystemMessage(game, text, 'clue', clue.id);
      this.recordTimelineEvent(game, {
        type: 'CLUE',
        roundNumber: game.roundNumber,
        text,
        isTrue: clue.isTrue,
        description: `Pista revelada: ${text}`
      });
    }
    game.updatedAt = nowIso();
  }

  public async updateDifficulty(gameId: string, difficulty: Difficulty): Promise<Game> {
    return this.store.withGame(gameId, async () => {
      const game = await this.getGameOrThrow(gameId);
      if (game.state !== 'LOBBY') {
         throw new Error("Només es pot canviar la dificultat a la sala d'espera");
      }

      game.difficulty = difficulty;
      game.updatedAt = nowIso();

      this.recordTimelineEvent(game, {
        type: 'DIFFICULTY_CHANGED',
        description: `S'ha canviat la dificultat a: ${difficulty}`
      });

      await this.store.save(game);
      return game;
    });
  }

  public async updateLobbySettings(gameId: string, settings: { maxRounds?: number, difficulty?: Difficulty, generationModel?: GenerationModel }): Promise<Game> {
    return this.store.withGame(gameId, async () => {
      const game = await this.getGameOrThrow(gameId);
      if (game.state !== "LOBBY") {
         throw new HttpError(409, "Només es poden canviar els ajustos a la sala d’espera.");
      }

      if (settings.maxRounds !== undefined) {
        if (!Number.isInteger(settings.maxRounds) || settings.maxRounds < 1) {
          throw new Error("El nombre de rondes ha de ser un enter major o igual a 1");
        }
        game.maxRounds = settings.maxRounds;
      }

      if (settings.difficulty !== undefined) {
        const oldDifficulty = game.difficulty;
        game.difficulty = settings.difficulty;
        if (oldDifficulty !== settings.difficulty) {
          this.recordTimelineEvent(game, {
            type: "DIFFICULTY_CHANGED",
            description: `Su0027ha canviat la dificultat a: ${settings.difficulty}`
          });
        }
      }

      if (settings.generationModel !== undefined) {
        game.generationModel = settings.generationModel;
      }

      game.updatedAt = nowIso();
      await this.store.save(game);
      return game;
    });
  }

  public getOptions(gameId: string): { weapons: string[], locations: string[] } {
    return {
      weapons: WEAPONS,
      locations: LOCATIONS
    };
  }

  public async getParticipants(gameId: string): Promise<PublicPlayerView[]> {
    const game = await this.getGameOrThrow(gameId);
    return game.players.map(p => ({
      id: p.id,
      code: p.code || this.makeCode(p.nickname, p.id, 6),
      nickname: p.nickname,
      character: game.characters.find(c => c.id === p.characterId),
      isReady: p.isReady,
      isEliminated: p.isEliminated,
      hasAccused: p.hasAccused,
      askedThisRound: p.askedThisRound,
      accusedThisRound: p.accusedThisRound,
      accusationCooldown: p.accusationCooldown,
      isAssassin: p.characterId === game.assassinCharacterId,
      type: p.type
    }));
  }

  public getInstructions(): string {
    return this.aiService.getInstructionsContext();
  }

  private shuffle<T>(array: T[]): T[] {
    const newArray = [...array];
    for (let i = newArray.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [newArray[i], newArray[j]] = [newArray[j] as T, newArray[i] as T];
    }
    return newArray;
  }

  private async getGameOrThrow(gameId: string): Promise<Game> {
    const game = await this.store.getById(gameId);
    if (!game) {
      throw new Error('Partida no trobada');
    }
    if (game.maxRounds === undefined) {
      game.maxRounds = 5;
    }
    if (game.winnerType === undefined) {
      game.winnerType = null;
    }
    if (game.difficulty === undefined) {
      game.difficulty = 'hard';
    }
    return game;
  }

  private getPlayerOrThrow(game: Game, playerId: string): Player {
    const player = game.players.find((entry) => entry.id === playerId);
    if (!player) {
      throw new Error('Jugador no trobat');
    }
    return player;
  }

  private getCurrentTurnPlayer(game: Game): Player | undefined {
    return game.players[game.currentTurnIndex];
  }

  private assertActivePlayer(player: Player): void {
    if (player.isEliminated) {
      throw new Error('Un jugador eliminat no pot actuar');
    }
  }

  public async getDebugData(gameId: string): Promise<DebugData> {
    const game = await this.getGameOrThrow(gameId);
    const publications = this.getCluePublications(game);
    return {
      game,
      players: game.players,
      characters: game.characters,
      clues: game.clues.map(clue => {
        const message = publications.get(clue.id);
        return message ? {
          ...clue,
          text: message.message,
          publication: { roundNumber: message.roundNumber ?? clue.roundNumber, sequenceId: message.sequenceId }
        } : clue;
      }),
      roundNumber: game.roundNumber,
      nextSequenceId: game.nextSequenceId,
      state: game.state,
      generationPhase: game.generationPhase,
      generationError: game.generationError,
      generationAttempts: game.generationAttempts,
      errors: errorLogger.getLogs(), generationTelemetry: telemetryService.getForGame(gameId)
    };
  }

  public async getTimeline(gameId: string): Promise<TimelineEvent[]> {
    const game = await this.getGameOrThrow(gameId);
    return [...game.timeline].sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
  }

  private validateGameStateTransition(currentState: string, nextState: string): void {
    const allowedTransitions: Record<string, string[]> = {
      [GameStates.LOBBY]: [GameStates.PLAYER_INFO, GameStates.LOBBY, GameStates.GENERATING],
      [GameStates.GENERATING]: [GameStates.PLAYER_INFO, GameStates.LOBBY],
      [GameStates.PLAYER_INFO]: [GameStates.PLAYING, GameStates.LOBBY],
      [GameStates.PLAYING]: [GameStates.FINISHED, GameStates.LOBBY],
      [GameStates.FINISHED]: [GameStates.LOBBY]
    };
  }

  private recordTimelineEvent(game: Game, event: Omit<TimelineEvent, 'timestamp'>): void {
    game.timeline.push({
      ...event,
      timestamp: nowIso()
    });
  }

  private getGameResult(game: Game): GameResult | undefined {
    if (!game.solution) {
      return undefined;
    }

    return {
      winner: game.winnerType || 'ASSASSIN', // Fallback for debug view
      killer: game.solution.assassin,
      weapon: game.solution.weapon,
      location: game.solution.location,
      finalNarrative: game.solution.finalNarrative
    };
  }

  public async forceNextRound(gameId: string): Promise<Game> {
    return this.store.withGame(gameId, async () => {
      const game = await this.getGameOrThrow(gameId);
      if (game.state !== GameStates.PLAYING) {
        throw new Error('Només es pot forçar la ronda si la partida està en curs');
      }
      const previousSequenceId = game.nextSequenceId;
      const previousState = game.state;
      this.advanceRound(game);
      await this.commitAndEmit(game, previousSequenceId, previousState);
      return game;
    });
  }

  private advanceRound(game: Game): void {
    if (game.roundNumber >= game.maxRounds) {
      game.state = GameStates.FINISHED;
      game.winnerType = 'ASSASSIN';
      game.updatedAt = nowIso();

      const msg = "El temps s'ha acabat. L'assassí ha aconseguit escapar.";
      this.recordTimelineEvent(game, {
        type: 'GAME_END',
        description: msg
      });

      this.pushSystemMessage(game, msg);

      return;
    }

    game.roundNumber += 1;
    game.tensionLevel = Math.min(100, game.tensionLevel + 10);

    const msg = `Comença la ronda ${game.roundNumber}.`;
    console.log("[ROUND START DETECTED]", game.roundNumber);
    this.recordTimelineEvent(game, {
      type: 'ROUND_START',
      roundNumber: game.roundNumber,
      description: `Ronda ${game.roundNumber} iniciada`
    });

    this.pushSystemMessage(game, msg);

    this.revealCluesForRound(game, game.roundNumber);

    game.players.forEach((p) => {
      p.askedThisRound = false;
      p.accusedThisRound = false;
      if (p.accusationCooldown > 0) {
        p.accusationCooldown -= 1;
      }
    });

    const firstRealPlayerIndex = game.players.findIndex(p => p.type === 'real');
    game.currentTurnIndex = firstRealPlayerIndex >= 0 ? firstRealPlayerIndex : 0;
    game.updatedAt = nowIso();
  }


  public getOrchestrator(): CaseOrchestratorService {
    return this.orchestrator;
  }

  public async getGameStateInfo(gameId: string): Promise<any> {
    const game = await this.getGameOrThrow(gameId);
    return this.stateInfo(game);
  }

  private stateInfo(game: Game) {
    return {
      gameId: game.id,
      state: game.state,
      status: game.state,
      playersCount: game.players.length,
      charactersCount: game.characters.length,
      roundNumber: game.roundNumber,
      nextSequenceId: game.nextSequenceId,
      maxRounds: game.maxRounds,
      difficulty: game.difficulty,
      generationModel: game.generationModel ?? env.OPENAI_MODEL,
      winnerType: game.winnerType,
      result: this.getGameResult(game),
      generationActive: game.state === GameStates.GENERATING && this.orchestrator.isGenerating(game.id),
      generationPhase: game.generationPhase,
      generationAttempts: game.generationAttempts,
      generationError: game.generationError,
      playerStatus: game.players.filter(p => p.type === 'real').map(p => ({
        nickname: p.nickname,
        askedThisRound: p.askedThisRound
      }))
    };
  }

  public async getSolution(gameId: string): Promise<GameSolution | { message: string }> {
    const game = await this.getGameOrThrow(gameId);
    if (!game.solution) {
      return { message: 'La solució encara no està disponible' };
    }

    return game.solution;
  }

  public async getCluesForRound(gameId: string, roundNumber: number): Promise<AIServiceClue[]> {
    const game = await this.getGameOrThrow(gameId);
    return game.clues
      .filter(c => c.roundNumber === roundNumber)
      .map(c => ({
        type: c.type,
        text: c.text,
        isTrue: c.isTrue
      }));
  }
  public async listAllGames(): Promise<Game[]> { return await this.store.list(); }

  public async getQuestionHistory(gameId: string): Promise<Question[]> {
    const game = await this.getGameOrThrow(gameId);
    return game.questionHistory;
  }

  public async getPlayerSecret(gameId: string, playerId: string): Promise<string> {
    const game = await this.getGameOrThrow(gameId);
    const player = this.getPlayerOrThrow(game, playerId);
    const character = game.characters.find(c => c.id === player.characterId);
    if (!character) {
      throw new Error('Personatge no trobat');
    }
    return character.secret;
  }

  public async getIntro(gameId: string): Promise<string | null> {
    const game = await this.getGameOrThrow(gameId);
    return game.introNarrative;
  }

  public async logTimelineEvent(gameId: string, type: string, description: string): Promise<void> {
    return this.store.withGame(gameId, async () => {
      const game = await this.getGameOrThrow(gameId);
      this.recordTimelineEvent(game, {
        type: type as any,
        description
      });
      await this.store.save(game);
    });
  }

  public async deleteAllGames(): Promise<void> {
    return this.store.withAll(async () => {
      await this.store.clear();
      this.orchestrator.cancelAll();
    });
  }

  public async resetGame(gameId: string): Promise<Game> {
    return this.store.withGame(gameId, async () => {
      const game = await this.getGameOrThrow(gameId);
      game.state = GameStates.LOBBY;
      game.players = [];
      game.characters = [];
      game.clues = [];
      game.turns = [];
      game.chatHistory = [];
      game.questionHistory = [];
      game.timeline = [];
      game.murder = null;
      game.introNarrative = null;
      game.solution = null;
      game.winnerPlayerId = null;
      game.winnerType = null;
      game.roundNumber = 1;
      game.currentTurnIndex = 0;
      game.tensionLevel = 0;
      game.nextSequenceId = 1;
      game.updatedAt = nowIso();
      game.generationCheckpoint = undefined;
      game.generationPhase = GenerationPhases.IDLE;
      game.generationError = undefined;

      await this.store.save(game);
      this.orchestrator.cancel(gameId);
      this.emitStateChange(game);
      return game;
    });
  }

  public async deletePlayer(gameId: string, playerId: string): Promise<Game> {
    return await this.removePlayer(gameId, playerId);
  }
}
