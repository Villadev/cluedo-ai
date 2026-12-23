import assert from 'node:assert/strict';
import { test, mock } from 'node:test';
import { z } from 'zod';
import { GameEngine } from '../engine/game-engine.js';
import { openaiClient } from '../config/openai.js';
import { env } from '../config/env.js';
import { requestCompletion } from '../ai/openai-gateway.js';
import { AIService } from '../services/AIService.js';
import { CaseOrchestratorService } from '../services/case-orchestrator.service.js';
import { createCaseSeed } from '../game/case-seed.js';
import { buildCanonicalTimeline, exactNames, validatePlan } from '../game/case-validation.js';
import { telemetryService } from '../services/telemetry.service.js';
import type { AIServiceCharacter, CaseFact, FullCase } from '../types/game.types.js';

import { gameFor, memoryStore } from './fixtures/generation-game.js';
import { fixture, jsonLine, type Call } from './fixtures/openai-fixture.js';

for (const count of [3, 8, 12, 15]) test(`full generation assigns ${count} complete characters with strict Luna contracts`, async () => {
  telemetryService.clear();
  const game = gameFor(count), store = memoryStore(game), ai = new AIService();
  const f = fixture(game.players.map(p => p.nickname));
  try {
    await new CaseOrchestratorService(ai, store).generateCase(game.id, 'hard', 3);
    const final = (await store.getById(game.id))!;
    assert.equal(final.state, 'PLAYER_INFO');
    assert.equal(final.characters.length, count);
    assert.equal(final.characters.filter(c => c.isAssassin).length, 1);
    assert.ok(final.players.every(p => p.characterId));
    const profileCalls = f.calls.filter(call => call.messages[1]!.content.startsWith('Redacta en català'));
    assert.equal(profileCalls.length, Math.ceil(count / env.GENERATION_CHARACTER_BATCH_SIZE));
    const plannedCharacters = profileCalls.flatMap(call =>
      jsonLine(call.messages[1]!.content, 'FITXES A REDACTAR: ') as AIServiceCharacter[]
    );
    assert.deepEqual(plannedCharacters.map(character => character.name), game.players.map(player => player.nickname));
    for (const planned of plannedCharacters) {
      const character = final.characters.find(entry => entry.name === planned.name)!;
      assert.equal(character.profession, `Ofici de ${planned.name}`);
      assert.equal(character.description, `Una persona del poble: ${planned.name}.`);
      assert.equal(character.personality, 'Observadora i reservada.');
      assert.equal(character.possibleMotive, planned.possibleMotive);
      assert.equal(character.secret, planned.secret);
      assert.equal(character.secretKnowledge, planned.secretKnowledge);
      assert.deepEqual(character.coartada, planned.coartada);
    }
    assert.equal(final.generationCheckpoint, undefined);
    assert.ok(f.calls.every(c => c.model === 'gpt-6-luna' && c.max_completion_tokens && !('max_tokens' in c) && !('temperature' in c) && !('frequency_penalty' in c)));
    assert.ok(f.calls.every(c => c.response_format?.type === 'json_schema' && c.response_format.json_schema?.strict));
    const clueCalls = f.calls.filter(call => call.messages[1]!.content.startsWith('Redacta les pistes'));
    assert.equal(clueCalls.length, 3);
    const authorisedFacts = clueCalls.flatMap(call =>
      jsonLine(call.messages[1]!.content, 'FETS AUTORITZATS D’AQUESTA RONDA: ') as CaseFact[]
    );
    assert.deepEqual(
      final.clues.map(clue => ({ round: clue.roundNumber, text: clue.text })),
      authorisedFacts.map(fact => ({ round: fact.revealRound, text: fact.text }))
    );
    for (const id of ['weapon', 'scene', 'trace']) {
      assert.equal(authorisedFacts.find(fact => fact.id === id)?.revealRound, 3);
    }
    const cluePrompt = clueCalls[1]!.messages[1]!.content;
    assert.ok(cluePrompt.includes('secretKnowledge') && cluePrompt.includes('coartada') && cluePrompt.includes('round1'));
    assert.equal(telemetryService.getForGame(game.id).summary.totalAttempts, f.calls.length);
  } finally { f.restore(); }
});

test('a lobby model change invalidates checkpoints and uses the selected model for the entire case', async () => {
  const game = gameFor(3), store = memoryStore(game), ai = new AIService();
  const f = fixture(game.players.map(player => player.nickname), { failRound: 2 });
  await new CaseOrchestratorService(ai, store).generateCase(game.id, 'hard', 3);
  f.restore();
  assert.ok((await store.getById(game.id))?.generationCheckpoint);
  assert.ok(f.calls.every(call => call.model === 'gpt-6-luna'));

  const engine = new GameEngine(store, ai);
  await engine.updateLobbySettings(game.id, { generationModel: 'gpt-6.2-sol' });
  assert.equal((await engine.getPublicState(game.id)).generationModel, 'gpt-6.2-sol');
  const restarting = (await store.getById(game.id))!;
  restarting.state = 'GENERATING'; await store.save(restarting);

  const retry = fixture(game.players.map(player => player.nickname));
  try {
    await engine.getOrchestrator().generateCase(game.id, 'hard', 3);
    assert.equal((await store.getById(game.id))?.state, 'PLAYER_INFO');
    assert.ok(retry.kinds.includes('basic'));
    assert.ok(retry.kinds.includes('review'));
    assert.ok(retry.calls.every(call => call.model === 'gpt-6.2-sol' && call.reasoning_effort === 'low'));
    assert.equal(env.OPENAI_MODEL, 'gpt-6-luna');
  } finally { retry.restore(); }
});

test('missing profile is rejected and retried, never replaced with a generic character', async () => {
  const game = gameFor(3), store = memoryStore(game), f = fixture(game.players.map(p => p.nickname), { omitProfileOnce: true });
  try {
    await new CaseOrchestratorService(new AIService(), store).generateCase(game.id, 'hard', 3);
    assert.equal((await store.getById(game.id))!.state, 'PLAYER_INFO');
    assert.equal(f.kinds.filter(k => k === 'profile').length, 2);
    assert.ok(f.calls.some(c => c.messages[1]!.content.includes('La resposta anterior no és vàlida')));
  } finally { f.restore(); }
});

test('failed round resumes from persistent checkpoints on a new orchestrator', async () => {
  const game = gameFor(15), store = memoryStore(game);
  let f = fixture(game.players.map(p => p.nickname), { failRound: 2 });
  await new CaseOrchestratorService(new AIService(), store).generateCase(game.id, 'hard', 3);
  f.restore();
  const failed = (await store.getById(game.id))!;
  assert.equal(failed.state, 'LOBBY');
  assert.ok(failed.generationCheckpoint?.steps.clues_round_v2_1);
  assert.equal(failed.generationCheckpoint?.steps.clues_round_v2_2, undefined);
  const seed = structuredClone(failed.solution);
  assert.equal(seed?.victimName, 'Aina Rovira');
  failed.state = 'GENERATING'; await store.save(failed);
  f = fixture(game.players.map(p => p.nickname));
  try {
    await new CaseOrchestratorService(new AIService(), store).generateCase(game.id, 'hard', 3);
    assert.deepEqual(f.kinds, ['round2', 'round3', 'review']);
    assert.equal((await store.getById(game.id))!.solution!.assassin, seed!.assassin);
    assert.equal((await store.getById(game.id))!.solution!.victimName, seed!.victimName);
  } finally { f.restore(); }
});

test('semantic audit regenerates only clues once and forwards repair feedback', async () => {
  const game = gameFor(8), store = memoryStore(game), f = fixture(game.players.map(p => p.nickname), { reviewFailures: 1 });
  try {
    await new CaseOrchestratorService(new AIService(), store).generateCase(game.id, 'hard', 3);
    assert.equal((await store.getById(game.id))!.state, 'PLAYER_INFO');
    assert.deepEqual(f.kinds, ['victim', 'basic', 'profile', 'profile', 'narratives',
      'round1', 'round2', 'round3', 'review', 'round1', 'round2', 'round3', 'review']);
    const repairedPrompt = f.calls.filter(call => call.messages[1]!.content.startsWith('Redacta les pistes de la ronda 1')).at(-1);
    assert.ok(repairedPrompt);
    const caseData = jsonLine(repairedPrompt.messages[1]!.content, 'CAS CANÒNIC I PISTES DE RONDES ANTERIORS: ');
    assert.equal(caseData.generationFeedback, 'Cal aclarir la connexió de les pistes amb la solució.');
  } finally { f.restore(); }
});

test('repeated audit failure never publishes an incoherent case', async () => {
  const game = gameFor(3), store = memoryStore(game), f = fixture(game.players.map(p => p.nickname), { reviewFailures: 5 });
  try {
    await new CaseOrchestratorService(new AIService(), store).generateCase(game.id, 'hard', 3);
    const final = (await store.getById(game.id))!;
    assert.equal(final.state, 'LOBBY'); assert.equal(final.generationPhase, 'FAILED');
    assert.equal(f.kinds.filter(k => k === 'review').length, 3);
    assert.equal(final.generationCheckpoint?.steps.case_review_v2, undefined);
    assert.deepEqual(final.clues, []);
  } finally { f.restore(); }
});

test('changing roster invalidates saved generation and prevents stale assignments', async () => {
  const game = gameFor(3), store = memoryStore(game);
  let f = fixture(game.players.map(p => p.nickname), { failRound: 2 });
  await new CaseOrchestratorService(new AIService(), store).generateCase(game.id, 'hard', 3); f.restore();
  const changed = (await store.getById(game.id))!; changed.players[0]!.nickname = 'Nou participant'; changed.state = 'GENERATING'; await store.save(changed);
  f = fixture(changed.players.map(p => p.nickname));
  try {
    await new CaseOrchestratorService(new AIService(), store).generateCase(game.id, 'hard', 3);
    assert.ok(f.kinds.includes('basic'));
    assert.ok((await store.getById(game.id))!.characters.some(c => c.name === 'Nou participant'));
  } finally { f.restore(); }
});

test('seed belongs to the backend and validates unique participant names', async () => {
  const names = ['Joan', 'Maria', 'Pere'];
  for (let i = 0; i < 30; i++) {
    const seed = createCaseSeed(names);
    assert.ok(names.includes(seed.assassin!));
  }
  assert.throws(() => createCaseSeed(['Joan', 'joan', 'Maria']));
  assert.equal(exactNames(['Joan', 'Joan'], ['Joan', 'Maria']), false);
});

test('victim name is generated in Catalan from the case location', async () => {
  const f = fixture([]);
  try {
    const name = await new AIService().generateVictimName('victim', 'Masia de Can Coll', ['Elvira Font']);
    assert.equal(name, 'Aina Rovira');
    assert.match(f.calls[0]!.messages[1]!.content, /en català.*Masia de Can Coll/);
    assert.match(f.calls[0]!.messages[1]!.content, /Elvira Font/);
  } finally { f.restore(); }
});

test('new case seeds vary every core fact across three recent cases', async () => {
  const names = ['Joan', 'Maria', 'Pere'];
  const recent = [createCaseSeed(names)];
  for (let i = 0; i < 3; i++) {
    const seed = createCaseSeed(names, recent);
    for (const previous of recent) {
      assert.notEqual(seed.location, previous.location);
      assert.notEqual(seed.weapon, previous.weapon);
      assert.notEqual(seed.crimeWindow.start, previous.crimeWindow.start);
    }
    assert.notEqual(seed.assassin, recent[0]!.assassin);
    recent.unshift(seed);
  }
});

test('plan validates witnesses and times while keeping disputed alibis unverified', async () => {
  const seed = { assassin: 'Joan', location: 'Font', crimeWindow: { start: '21:00', end: '21:30' } };
  const names = ['Joan', 'Maria', 'Pere'];
  const characters = names.map((name, i) => ({
    name, secret: 'Deute', secretKnowledge: `${names[(i + 1) % names.length]} té un deute`, rumor: 'Sospita',
    coartada: { location: 'Bar', timeStart: '20:00', timeEnd: '22:00', witness: 'Ningú', credibility: 'baixa' as const }
  }));
  assert.deepEqual(validatePlan(characters, seed, names), []);

  const withAlibi = (overrides: Partial<AIServiceCharacter['coartada']>) => characters.map(character =>
    character.name === seed.assassin ? { ...character, coartada: { ...character.coartada, ...overrides } } : character
  );
  for (const witness of ['Inventat', 'Joan']) {
    assert.ok(validatePlan(withAlibi({ witness }), seed, names).some(issue => issue.includes('Testimoni')));
  }
  assert.ok(validatePlan(withAlibi({ timeStart: '25:00' }), seed, names).some(issue => issue.includes('Horari')));

  const disputed = withAlibi({ witness: 'Maria', credibility: 'alta' });
  assert.deepEqual(validatePlan(disputed, seed, names), []);
  const timeline = buildCanonicalTimeline({ ...seed, characters: new AIService().normalizeCharacters(disputed, seed) });
  assert.deepEqual(timeline.presences, [{ characterName: 'Joan', location: 'Font', timeStart: '21:00', timeEnd: '21:30', source: 'crime' }]);
  assert.deepEqual(timeline.statements.map(({ characterName, verified, conflictsWithTruth }) =>
    ({ characterName, verified, conflictsWithTruth })), [
    { characterName: 'Joan', verified: false, conflictsWithTruth: true },
    { characterName: 'Maria', verified: false, conflictsWithTruth: false },
    { characterName: 'Pere', verified: false, conflictsWithTruth: false }
  ]);
});

test('legacy model transport retains sampling parameters without reasoning fields', async () => {
  const previous = env.OPENAI_MODEL; env.OPENAI_MODEL = 'gpt-4o-mini';
  let captured: Call | undefined;
  const transport = mock.method(openaiClient.chat.completions, 'create', async (call: Call) => { captured = call; return {}; });
  try {
    await requestCompletion('s', 'u', 100, undefined, z.object({ text: z.string() }));
    assert.equal(captured?.max_tokens, 100); assert.equal(captured?.max_completion_tokens, undefined);
    assert.equal(captured?.reasoning_effort, undefined); assert.equal(captured?.temperature, env.OPENAI_TEMPERATURE);
  } finally { env.OPENAI_MODEL = previous; transport.mock.restore(); }
});

test('reset cancels stale work and allows an immediate new generation', async () => {
  const game = gameFor(3), store = memoryStore(game), ai = new AIService();
  const orchestrator = new CaseOrchestratorService(ai, store);
  let release!: (value: []) => void;
  let started!: () => void;
  const entered = new Promise<void>(resolve => { started = resolve; });
  const victim = mock.method(ai, 'generateVictimName', async () => 'Aina Rovira');
  const basic = mock.method(ai, 'generateBasicCharacters', async () => { started(); return new Promise<[]>(resolve => { release = resolve; }); });
  const old = orchestrator.generateCase(game.id, 'hard', 3);
  await entered;
  orchestrator.cancel(game.id);
  const reset = (await store.getById(game.id))!; Object.assign(reset, gameFor(3), { generationCheckpoint: undefined }); await store.save(reset);
  basic.mock.restore();
  victim.mock.restore();
  const f = fixture(game.players.map(p => p.nickname));
  try {
    const fresh = orchestrator.generateCase(game.id, 'hard', 3);
    release([]);
    await old;
    assert.equal(orchestrator.isGenerating(game.id), true);
    await fresh;
    assert.equal((await store.getById(game.id))!.state, 'PLAYER_INFO');
    assert.equal(orchestrator.isGenerating(game.id), false);
  } finally { f.restore(); }
});

test('truncated response retries with a bounded larger budget and accounts for both calls', async () => {
  telemetryService.clear();
  const budgets: number[] = [];
  const transport = mock.method(openaiClient.chat.completions, 'create', async (call: Call) => {
    budgets.push(call.max_completion_tokens!);
    return { choices: [{ finish_reason: budgets.length === 1 ? 'length' : 'stop', message: { content: JSON.stringify({ characters: ['Joan', 'Maria', 'Pere'].map(name => ({ name, profession: 'Metge', possibleMotive: 'Deute' })) }) } }], usage: { prompt_tokens: 10, completion_tokens: 20, total_tokens: 30 } };
  });
  try {
    const result = await new AIService().generateBasicCharacters('truncated', { assassin: 'Joan' }, 3, ['Joan', 'Maria', 'Pere'], 'hard');
    assert.equal(result.length, 3);
    assert.deepEqual(budgets, [6000, 12000]);
    assert.equal(telemetryService.getForGame('truncated').summary.totalTokens, 60);
  } finally { transport.mock.restore(); }
});

test('abort during retry backoff stops requests immediately', async () => {
  const controller = new AbortController();
  let calls = 0;
  const transport = mock.method(openaiClient.chat.completions, 'create', async () => {
    calls++; setTimeout(() => controller.abort(), 10);
    throw Object.assign(new Error('Rate limit'), { status: 429 });
  });
  try {
    await assert.rejects(new AIService().generateBasicCharacters('abort', {}, 3, ['Joan', 'Maria', 'Pere'], 'hard', controller.signal));
    assert.equal(calls, 1);
  } finally { transport.mock.restore(); }
});

test('Swagger retains the start endpoint and documents resuming generation', async () => {
  const { swaggerSpec } = await import('../config/swagger.js');
  assert.ok(swaggerSpec.paths['/game/{id}/start'].post.description.includes('Reprèn'));
  assert.ok(swaggerSpec.paths['/game/{id}/start'].post.responses['429']);
  assert.ok(swaggerSpec.paths['/game/{id}/generation/cancel'].post.responses['200']);
});

test('backend schedules every evidence fact and keeps the culprit trace until the final round', async () => {
  const { buildCaseFacts } = await import('../game/case-facts.js');
  const ai = new AIService();
  const characters = ai.normalizeCharacters(['Joan', 'Maria', 'Pere'].map(name => ({ name, possibleMotive: 'Deute' })), { assassin: 'Joan' });
  for (const rounds of [1, 3, 5]) {
    const facts = buildCaseFacts({ ...createCaseSeed(['Joan', 'Maria', 'Pere']), characters } as FullCase, rounds);
    assert.equal(new Set(facts.map(f => f.id)).size, facts.length);
    assert.equal(facts.find(f => f.id === 'trace')!.revealRound, rounds);
    assert.ok(Array.from({ length: rounds }, (_, i) => facts.filter(f => f.revealRound === i + 1).length).every(n => n >= 2));
  }
});

test('queued game starts automatically after the first completes and interrupted queue can be resumed', { timeout: 10000 }, async () => {
  const limits = [env.GENERATION_MAX_CONCURRENT, env.GENERATION_MAX_QUEUED] as const;
  env.GENERATION_MAX_CONCURRENT = 1;
  env.GENERATION_MAX_QUEUED = 1;
  const first = { ...gameFor(4), id: 'fifo-first', state: 'LOBBY' as const };
  const second = { ...gameFor(4), id: 'fifo-second', state: 'LOBBY' as const };
  const store = memoryStore(first), ai = new AIService();
  await store.create(second);
  const engine = new GameEngine(store, ai);
  const entered: string[] = [];
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const victim = mock.method(ai, 'generateVictimName', async (gameId: string) => {
    entered.push(gameId);
    if (gameId === first.id) await gate;
    return 'Víctima fictícia';
  });
  const f = fixture(first.players.map(p => p.nickname));
  const until = async (predicate: () => boolean) => {
    const end = Date.now() + 5000;
    while (!predicate() && Date.now() < end) await new Promise(resolve => setTimeout(resolve, 5));
    assert.ok(predicate());
  };
  try {
    await engine.startGame(first.id);
    await until(() => entered.length === 1);
    await engine.startGame(second.id);
    assert.equal((await engine.getPublicState(second.id)).generationPhase, 'QUEUED');
    assert.deepEqual(entered.slice(), [first.id]);
    release();
    await until(() => !engine.getOrchestrator().isGenerating(second.id));
    assert.deepEqual(entered.slice(), [first.id, second.id]);
    assert.equal((await store.getById(first.id))?.state, 'PLAYER_INFO');
    assert.equal((await store.getById(second.id))?.state, 'PLAYER_INFO');

    // A restart loses only the in-memory admission; durable state allows explicit recovery.
    const orphan = { ...gameFor(4), id: 'fifo-orphan', generationPhase: 'QUEUED' as const };
    await store.create(orphan);
    const restarted = new GameEngine(store, ai);
    assert.equal((await restarted.getPublicState(orphan.id)).generationActive, false);
    await restarted.startGame(orphan.id);
    await until(() => !restarted.getOrchestrator().isGenerating(orphan.id));
    assert.equal((await store.getById(orphan.id))?.state, 'PLAYER_INFO');
  } finally {
    engine.getOrchestrator().cancelAll();
    release();
    victim.mock.restore();
    f.restore();
    [env.GENERATION_MAX_CONCURRENT, env.GENERATION_MAX_QUEUED] = limits;
  }
});
