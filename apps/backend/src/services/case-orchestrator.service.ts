import { AIService } from './AIService.js';
import { GameStoreService } from './game-store.service.js';
import { telemetryService } from './telemetry.service.js';
import { errorLogger } from '../utils/error-logger.js';
import {
  FullCase,
  Difficulty,
  AIServiceCharacter,
  AIServiceClue,
  GenerationPhase,
  GenerationPhases,
  Game,
  GameStates,
  Character,
  Clue,
  RelationshipMatrix
} from '../types/game.types.js';
import { generateId } from '../utils/id.js';
import { buildCaseFacts } from '../game/case-facts.js';
import { buildCanonicalTimeline } from '../game/case-validation.js';
import { createHash } from 'node:crypto';
import { env } from '../config/env.js';
import { GenerationQueue } from './generation-queue.service.js';

const CLUE_STEP_PREFIX = 'clues_round_v2_';
const CASE_REVIEW_STEP = 'case_review_v2';

const nowIso = () => new Date().toISOString();

class CaseReviewError extends Error {
  constructor(public readonly areas: string[], message: string) { super(message); }
}

export class CaseOrchestratorService {
  private readonly queue = new GenerationQueue(env.GENERATION_MAX_CONCURRENT, env.GENERATION_MAX_QUEUED);
  public isGenerating(gameId: string): boolean { return this.queue.has(gameId); }
  public cancel(gameId: string): void { this.queue.cancel(gameId); }
  public cancelAll(): void { this.queue.cancelAll(); }

  public reserveGeneration(gameId: string) {
    const reservation = this.queue.reserve(gameId);
    return {
      cancel: reservation.cancel,
      start: (difficulty: Difficulty, maxRounds: number) => reservation.start(async signal => {
        try {
          await this.runGeneration(gameId, difficulty, maxRounds, signal, Date.now(), 0);
        } catch (error) {
          if (!signal.aborted) {
            await this.handleFailure(gameId, signal, 'No s’ha pogut completar la generació. Torna a iniciar per reprendre-la.');
            throw error;
          }
        }
      })
    };
  }

  public async generateCase(gameId: string, difficulty: Difficulty, maxRounds: number): Promise<void> {
    if (this.isGenerating(gameId)) return;
    await this.reserveGeneration(gameId).start(difficulty, maxRounds);
  }

  private readonly STEP_TIMEOUT_MS = env.GENERATION_STEP_TIMEOUT_MS;
  private readonly GLOBAL_TIMEOUT_MS = env.GENERATION_GLOBAL_TIMEOUT_MS;
  private readonly BATCH_SIZE = env.GENERATION_CHARACTER_BATCH_SIZE;
  private readonly CONCURRENCY = env.GENERATION_CHARACTER_CONCURRENCY;

  public onGenerationProgress?: (gameId: string, progress: { phase: GenerationPhase, attempt: number, elapsedMs: number, error?: string }) => void;
  public onGameStateChange?: (gameId: string, state: any) => void;

  constructor(
    private aiService: AIService,
    private store: GameStoreService
  ) {}

  public setGenerationProgressListener(listener: (gameId: string, progress: any) => void) {
    this.onGenerationProgress = listener;
  }

  public setGameStateChangeListener(listener: (gameId: string, gameInfo: any) => void) {
    this.onGameStateChange = listener;
  }

  private async runGeneration(gameId: string, difficulty: Difficulty, maxRounds: number, externalSignal: AbortSignal, globalStartTime: number, repairAttempt: number): Promise<void> {
    const game = await this.store.withGame(gameId, async () => {
      externalSignal.throwIfAborted();
      const game = await this.store.getById(gameId);
      externalSignal.throwIfAborted();
      if (!game || game.state !== GameStates.GENERATING) return undefined;
      const model = game.generationModel ?? env.OPENAI_MODEL;
      const signature = createHash('sha256').update(JSON.stringify({ version: 4,
        players: game.players.map(p => [p.id, p.nickname]), difficulty, maxRounds,
        model, batchSize: this.BATCH_SIZE,
        budgets: [env.OPENAI_MAX_TOKENS_JSON, env.OPENAI_MAX_TOKENS_CLUES, env.OPENAI_MAX_TOKENS_NARRATIVES, env.OPENAI_MAX_TOKENS_REVIEW]
      })).digest('hex');
      if (game.generationCheckpoint?.signature !== signature) {
        game.generationCheckpoint = { signature, steps: {} };
      }
      if (repairAttempt === 0) {
        game.generationPhase = GenerationPhases.SKELETON;
        game.generationStepStartedAt = Date.now();
        game.generationAttempts = 1;
      }
      await this.store.save(game);
      if (repairAttempt === 0) this.onGameStateChange?.(gameId, this.getGameStateInfo(game));
      return game;
    });
    if (!game || externalSignal.aborted) return;
    const model = game.generationModel ?? env.OPENAI_MODEL;
    const globalController = new AbortController();
    const cancel = () => globalController.abort();
    externalSignal.addEventListener('abort', cancel, { once: true });
    if (externalSignal.aborted) globalController.abort();
    const globalTimeout = setTimeout(() => {
        console.error(`[ORCHESTRATOR] Global generation timeout for game ${gameId}`);
        globalController.abort();
    }, Math.max(1, this.GLOBAL_TIMEOUT_MS - (Date.now() - globalStartTime)));

    try {
      let fullCase: Partial<FullCase> = {};

      const allowedPlayerNames = game.players.map(p => p.nickname).filter(Boolean);
      // 1. SKELETON
      const recent = (await this.store.list())
        .filter(previous => previous.id !== gameId && (previous.murder || previous.generationCheckpoint?.steps.skeleton))
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
        .slice(0, 3)
        .map(previous => {
          if (previous.murder) return { ...previous.murder, assassin: previous.solution?.assassin };
          const steps = previous.generationCheckpoint!.steps;
          const seed = steps.skeleton as Partial<FullCase>;
          return { ...seed, victim: typeof steps.victim_name === 'string' ? steps.victim_name : seed.victim };
        });
      const skeleton = await this.executeStep<Partial<FullCase>>(
        gameId, GenerationPhases.SKELETON, 'skeleton',
        sig => this.aiService.generateCaseSkeleton(gameId, allowedPlayerNames, difficulty, sig, recent),
        globalController.signal
      );
      if (!skeleton.assassin || !skeleton.location) {
        throw new Error('El cas necessita un culpable i un lloc del crim.');
      }
      const victim = skeleton.victim ?? await this.executeStep<string>(
        gameId, GenerationPhases.SKELETON, 'victim_name',
        sig => this.aiService.generateVictimName(
          gameId, skeleton.location!,
          [...allowedPlayerNames, ...recent.flatMap(seed => seed.victim ? [seed.victim] : [])], sig, model
        ),
        globalController.signal
      );
      fullCase = { ...skeleton, victim, characters: [], clues: {}, generationFeedback: game.generationCheckpoint?.feedback };

      // Immediate persistence of solution seed
      await this.persistPartialData(gameId, globalController.signal, {
        solution: {
          assassin: skeleton.assassin || '',
          weapon: skeleton.weapon || '',
          location: skeleton.location || '',
          victimName: victim,
          finalNarrative: ''
        },
        murder: {
            killerPlayerId: '',
            weapon: skeleton.weapon || '',
            location: skeleton.location || '',
            victim,
            crimeWindow: skeleton.crimeWindow
        }
      });

      // 2. CHARACTERS BASIC
      const expectedCount = game.players.length;

      const basicCharacters = await this.executeStep<Partial<AIServiceCharacter>[]>(
        gameId,
        GenerationPhases.CHARACTERS,
        "characters_basic",
        (sig) => this.aiService.generateBasicCharacters(gameId, fullCase, expectedCount, allowedPlayerNames, difficulty, sig, model),
        globalController.signal
      );

      fullCase.relationsMatrix = { relations: [] };
      fullCase.characters = basicCharacters as AIServiceCharacter[];
      const plannedCharacters = this.aiService.buildSimpleCasePlan(fullCase, basicCharacters);
      fullCase.characters = plannedCharacters as AIServiceCharacter[];

      const characterChunks = this.chunkArray(plannedCharacters, this.BATCH_SIZE);
      const enrichedChunks: Partial<AIServiceCharacter>[][] = [];

      for (let i = 0; i < characterChunks.length; i += this.CONCURRENCY) {
        const batch = characterChunks.slice(i, i + this.CONCURRENCY);
        const results = await Promise.allSettled(batch.map((chunk, batchIdx) => {
          const index = i + batchIdx;
          return this.executeStep<Partial<AIServiceCharacter>[]>(
              gameId,
              GenerationPhases.CHARACTERS,
              `characters_enrich_batch_${index}`,
              (sig) => this.aiService.enrichCharacterProfilesBatch(gameId, fullCase, chunk, difficulty, index, sig, model),
              globalController.signal
          );
        }));
        // Do not release the generation slot while sibling AI calls are still running.
        for (const result of results) {
          if (result.status === 'rejected') throw result.reason;
          enrichedChunks.push(result.value);
        }
      }

      const enrichedCharacters = enrichedChunks.flat();
      fullCase.characters = this.aiService.normalizeCharacters(enrichedCharacters, fullCase);

      // Post-generation safety validation
      const finalNames = fullCase.characters.map(c => c.name?.trim().toLowerCase());
      const normalizedAllowed = allowedPlayerNames.map(n => n.trim().toLowerCase());
      const allNamesValid = finalNames.every(name => normalizedAllowed.includes(name || ''));

      if (!allNamesValid) {
          throw new Error("Invalid character names generated: names do not match allowed player names");
      }

      // Validation: Victim must not be a participant
      if (fullCase.characters.some(c => c.name === fullCase.victim)) {
        console.warn(`[ORCHESTRATOR] Victim name (${fullCase.victim}) collision detected with character list. Applying fallback.`);
        fullCase.victim = `${fullCase.victim} (Víctima)`;
      }

      telemetryService.record({
        gameId, phase: GenerationPhases.CHARACTERS, stepLabel: 'characters_complete', stepName: 'orch:chars_done', attempt: 1,
        startAt: Date.now(), endAt: Date.now(), durationMs: 0, outcome: 'success', model: 'orchestrator'
      });

      fullCase.canonicalTimeline = buildCanonicalTimeline(fullCase as FullCase);
      fullCase.facts = buildCaseFacts(fullCase as FullCase, maxRounds);

      // 3. NARRATIVES
      const narratives = await this.executeStep<{ introductionNarrative: string, solutionNarrative: string }>(
        gameId,
        GenerationPhases.NARRATIVES,
        "narratives",
        (sig) => this.aiService.generateNarratives(gameId, fullCase as FullCase, difficulty, sig, model),
        globalController.signal
      );
      fullCase.introductionNarrative = narratives.introductionNarrative;
      fullCase.solutionNarrative = narratives.solutionNarrative;

      // Immediate persistence of introduction and final narrative
      const currentSolution = (await this.store.getById(gameId))?.solution;
      await this.persistPartialData(gameId, globalController.signal, {
        introNarrative: narratives.introductionNarrative,
        solution: currentSolution ? { ...currentSolution, finalNarrative: narratives.solutionNarrative } : null
      });

      // Persist each round separately; an interrupted generation resumes at its missing round.
      for (let round = 1; round <= maxRounds; round++) {
        fullCase.clues![`round${round}`] = await this.executeStep<AIServiceClue[]>(
          gameId, GenerationPhases.CLUES, `${CLUE_STEP_PREFIX}${round}`,
          sig => this.aiService.generateClueRound(gameId, fullCase as FullCase, round, maxRounds, difficulty, sig, model),
          globalController.signal
        );
      }
      const review = await this.executeStep<{ issues: { area: string; reason: string }[] }>(
        gameId, GenerationPhases.RECOVERY, CASE_REVIEW_STEP,
        sig => this.aiService.reviewCase(gameId, fullCase as FullCase, sig, model), globalController.signal
      );
      if (review.issues.length) throw new CaseReviewError(review.issues.map(i => i.area), review.issues.map(i => i.reason).join(' '));
      globalController.signal.throwIfAborted();
      await this.finalizeGame(gameId, globalController.signal, fullCase as FullCase);
      const totalTimeMs = Date.now() - globalStartTime;
      console.log("[GENERATION] Total time:", totalTimeMs, "ms");
      telemetryService.setTotalTime(gameId, totalTimeMs);

    } catch (error: any) {
      if (externalSignal.aborted) return;
      if (error instanceof CaseReviewError) {
        await this.store.withGame(gameId, async () => {
          if (externalSignal.aborted) return;
          const current = await this.store.getById(gameId);
          if (externalSignal.aborted) return;
          if (current?.state === GameStates.GENERATING && current.generationCheckpoint) {
            const checkpoint = current.generationCheckpoint;
            checkpoint.feedback = error.message;
            const invalidPlan = error.areas.includes('plan');
            for (const key of Object.keys(checkpoint.steps)) {
              if (key === CASE_REVIEW_STEP || key === 'case_review' ||
                  (invalidPlan && (key === 'characters_basic' || key === 'relations_matrix' || key === 'case_plan' || key.startsWith('characters_enrich'))) ||
                  ((invalidPlan || error.areas.includes('clues')) && key.startsWith('clues_round_')) ||
                  ((invalidPlan || error.areas.includes('narratives')) && key === 'narratives')) delete checkpoint.steps[key];
            }
            await this.store.save(current);
          }
        });
        if (externalSignal.aborted) return;
        if (repairAttempt < 2 && !globalController.signal.aborted) {
          clearTimeout(globalTimeout);
          return await this.runGeneration(gameId, difficulty, maxRounds, externalSignal, globalStartTime, repairAttempt + 1);
        }
      }
      globalController.abort();
      const totalTimeMs = Date.now() - globalStartTime;
      console.log("[GENERATION] Total time:", totalTimeMs, "ms");
      telemetryService.setTotalTime(gameId, totalTimeMs);

      console.error(`[ORCHESTRATOR ERROR] Game ${gameId}:`, error.message);
      errorLogger.push('ORCHESTRATOR_STEP_FAILURE', {
        gameId,
        phase: game.generationPhase,
        message: error.message || 'Error desconegut durant la generació',
        stack: error.stack
      });
      await this.handleFailure(gameId, externalSignal, error instanceof CaseReviewError ? 'El cas encara presenta incoherències. Torna a iniciar per recuperar la generació.' : 'No s’ha pogut completar la generació. Torna a iniciar per reprendre-la.');
    } finally {
      clearTimeout(globalTimeout);
      externalSignal.removeEventListener('abort', cancel);
    }
  }

  private async executeStep<T>(
    gameId: string,
    phase: GenerationPhase,
    stepName: string,
    task: (sig: AbortSignal) => T | Promise<T>,
    globalSignal: AbortSignal
  ): Promise<T> {
    globalSignal.throwIfAborted();
    const cached = (await this.store.getById(gameId))?.generationCheckpoint?.steps[stepName];
    globalSignal.throwIfAborted();
    if (cached !== undefined) return structuredClone(cached) as T;
    const startedAt = Date.now();
    await this.updateGenerationMetadata(gameId, globalSignal, phase, 1);

    if (this.onGenerationProgress) this.onGenerationProgress(gameId, {
      phase,
      attempt: 1,
      elapsedMs: 0
    });

    const stepController = new AbortController();
    const stepTimeout = setTimeout(() => {
        console.warn(`[ORCHESTRATOR] Step ${stepName} timeout reached for game ${gameId}`);
        stepController.abort();
    }, this.STEP_TIMEOUT_MS);

    // Link global signal to step controller
    const abortHandler = () => stepController.abort();
    globalSignal.addEventListener('abort', abortHandler, { once: true });
    if (globalSignal.aborted) stepController.abort();

    try {
      const pending = task(stepController.signal);
      const result = pending instanceof Promise ? await pending : pending;
      stepController.signal.throwIfAborted();
      await this.store.withGame(gameId, async () => {
        stepController.signal.throwIfAborted();
        const current = await this.store.getById(gameId);
        stepController.signal.throwIfAborted();
        if (!current || current.state !== GameStates.GENERATING || !current.generationCheckpoint) throw new Error('Generació cancel·lada.');
        current.generationCheckpoint.steps[stepName] = structuredClone(result);
        await this.store.save(current);
      });
      const endedAt = Date.now();

      telemetryService.record({
        gameId, phase, stepLabel: stepName, stepName: 'orch:' + stepName, attempt: 1,
        startAt: startedAt, endAt: endedAt, durationMs: endedAt - startedAt,
        outcome: 'success', model: 'orchestrator'
      });

      return result;
    } catch (err: any) {
      const endedAt = Date.now();
      const isAbort = globalSignal.aborted || stepController.signal.aborted;
      const outcome = isAbort ? 'aborted' : (err.message?.includes('timeout') ? 'timeout' : 'error');

      telemetryService.record({
        gameId, phase, stepLabel: stepName, stepName: 'orch:' + stepName, attempt: 1,
        startAt: startedAt, endAt: endedAt, durationMs: endedAt - startedAt,
        outcome, model: 'orchestrator', errorMessage: err.message
      });

      if (globalSignal.aborted) throw new Error('Global generation timeout exceeded');
      if (stepController.signal.aborted) throw new Error(`Step ${stepName} timeout`);
      throw err;
    } finally {
      clearTimeout(stepTimeout);
      globalSignal.removeEventListener('abort', abortHandler);
    }
  }

  private async updateGenerationMetadata(gameId: string, signal: AbortSignal, phase: GenerationPhase, attempt: number) {
    await this.store.withGame(gameId, async () => {
      signal.throwIfAborted();
      const game = await this.store.getById(gameId);
      signal.throwIfAborted();
      if (game?.state === GameStates.GENERATING) {
        game.generationPhase = phase;
        game.generationStepStartedAt = Date.now();
        game.generationAttempts = attempt;
        game.updatedAt = nowIso();
        await this.store.save(game);
      }
    });
  }

  private async persistPartialData(gameId: string, signal: AbortSignal, data: Partial<Game>) {
    await this.store.withGame(gameId, async () => {
      signal.throwIfAborted();
      const game = await this.store.getById(gameId);
      signal.throwIfAborted();
      if (game?.state === GameStates.GENERATING) {
        Object.assign(game, data);
        game.updatedAt = nowIso();
        await this.store.save(game);

        const gameInfo = this.getGameStateInfo(game);
        if (this.onGameStateChange) this.onGameStateChange(gameId, gameInfo);
      }
    });
  }

  private mapToCharacters(aiCharacters: AIServiceCharacter[], assassinName: string): Character[] {
    return aiCharacters.map(c => ({
      id: generateId(),
      ...c,
      isAssassin: c.name?.trim().toLowerCase() === assassinName?.trim().toLowerCase()
    }));
  }

  private chunkArray<T>(array: T[], size: number): T[][] {
    const chunks: T[][] = [];
    for (let i = 0; i < array.length; i += size) {
      chunks.push(array.slice(i, i + size));
    }
    return chunks;
  }

  private shuffle<T>(array: T[]): T[] {
    const newArray = [...array];
    for (let i = newArray.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [newArray[i], newArray[j]] = [newArray[j] as T, newArray[i] as T];
    }
    return newArray;
  }

  private async finalizeGame(gameId: string, signal: AbortSignal, caseData: FullCase) {
    await this.store.withGame(gameId, async () => {
      signal.throwIfAborted();
      const game = await this.store.getById(gameId);
      signal.throwIfAborted();
      if (!game || game.state !== GameStates.GENERATING) return;

      // Use already persisted solution/murder seed if available
      game.murder = {
        killerPlayerId: game.murder?.killerPlayerId || '',
        weapon: caseData.weapon,
        location: caseData.location,
        victim: caseData.victim,
        crimeWindow: caseData.crimeWindow
      };

      game.introNarrative = caseData.introductionNarrative;
      game.solution = {
        assassin: caseData.assassin,
        weapon: caseData.weapon,
        location: caseData.location,
        victimName: caseData.victim,
        finalNarrative: caseData.solutionNarrative
      };

      const characters = this.mapToCharacters(caseData.characters, caseData.assassin);
      game.characters = characters;

      // Logic character-to-player assignment by name
      game.players.forEach(p => {
        const char = characters.find(c => c.name.trim().toLowerCase() === p.nickname.trim().toLowerCase());
        if (char) {
          p.characterId = char.id;
          if (char.isAssassin) {
            game.assassinCharacterId = char.id;
            game.murder!.killerPlayerId = p.id;
            game.solution!.assassinId = p.id;
          }
        }
      });

      const allClues: Clue[] = [];
      Object.entries(caseData.clues).forEach(([roundKey, cluesForRound]) => {
        const roundNum = parseInt(roundKey.replace('round', ''));
        if (isNaN(roundNum)) return;

        cluesForRound.forEach((c: AIServiceClue) => {
          allClues.push({
            id: generateId(),
            type: c.type || 'rumor',
            text: c.text || 'Pista no disponible temporalment',
            isTrue: typeof c.isTrue === 'boolean' ? c.isTrue : true,
            roundNumber: roundNum,
            createdAt: nowIso()
          });
        });
      });
      game.clues = allClues;

      game.generationCheckpoint = undefined;
      game.generationError = undefined;
      game.generationPhase = GenerationPhases.DONE;
      game.state = GameStates.PLAYER_INFO;
      game.updatedAt = nowIso();
      await this.store.save(game);

      if (this.onGenerationProgress) this.onGenerationProgress(gameId, {
        phase: GenerationPhases.DONE,
        attempt: 1,
        elapsedMs: 0
      });

      const gameInfo = this.getGameStateInfo(game);
      if (this.onGameStateChange) this.onGameStateChange(gameId, gameInfo);
    });
  }

  private async handleFailure(gameId: string, signal: AbortSignal, error: string) {
    await this.store.withGame(gameId, async () => {
      if (signal.aborted) return;
      const game = await this.store.getById(gameId);
      if (signal.aborted) return;
      if (game?.state === GameStates.GENERATING) {
        game.state = GameStates.LOBBY;
        game.generationPhase = GenerationPhases.FAILED;
        game.generationError = error;
        game.updatedAt = nowIso();
        await this.store.save(game);

        const gameInfo = this.getGameStateInfo(game);
        if (this.onGameStateChange) this.onGameStateChange(gameId, gameInfo);

        if (this.onGenerationProgress) this.onGenerationProgress(gameId, {
          phase: GenerationPhases.FAILED,
          attempt: game.generationAttempts || 1,
          elapsedMs: 0,
          error
        });
      }
    });
  }

  private getGameStateInfo(game: Game) {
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
      winnerType: game.winnerType,
      generationActive: game.state === GameStates.GENERATING && this.isGenerating(game.id),
      generationPhase: game.generationPhase,
      generationAttempts: game.generationAttempts,
      generationError: game.generationError
    };
  }
}
