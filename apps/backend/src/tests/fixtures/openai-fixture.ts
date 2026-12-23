import { mock } from 'node:test';
import { openaiClient } from '../../config/openai.js';
export const jsonLine = (text: string, prefix: string) => JSON.parse(text.split(prefix)[1]!.split('\n')[0]!);
export interface Call { model: string; messages: { content: string }[]; max_completion_tokens?: number; max_tokens?: number; temperature?: number; frequency_penalty?: number; reasoning_effort?: string; response_format?: { type: string; json_schema?: { strict: boolean } } }
export function fixture(names: string[], options: { failRound?: number; reviewFailures?: number; omitProfileOnce?: boolean } = {}) {
  const calls: Call[] = [];
  const kinds: string[] = [];
  let reviews = 0, omitted = false;
  const transport = mock.method(openaiClient.chat.completions, 'create', async (call: Call) => {
    calls.push(structuredClone(call));
    const prompt = call.messages[1]!.content;
    let kind: string, result: unknown;
    if (prompt.startsWith('Proposa un nom')) {
      kind = 'victim'; result = { name: 'Aina Rovira' };
    } else if (prompt.startsWith('Crea exactament')) {
      kind = 'basic'; result = { characters: names.map(name => ({ name, profession: `Ofici de ${name}`, possibleMotive: `Un deute de ${name} amb la víctima.` })) };
    } else if (prompt.startsWith('Redacta en català')) {
      kind = 'profile';
      const selected = jsonLine(prompt, 'FITXES A REDACTAR: ') as { name: string }[];
      const chars = selected.map(c => ({ name: c.name, description: `Una persona del poble: ${c.name}.`, personality: 'Observadora i reservada.' }));
      if (options.omitProfileOnce && !omitted) { chars.pop(); omitted = true; }
      result = { characters: chars };
    } else if (prompt.startsWith('Genera la introducció')) {
      kind = 'narratives'; result = { introductionNarrative: 'Una mort inesperada ha trasbalsat el poble. Tothom amaga alguna cosa i caldrà contrastar cada declaració amb molta atenció.', solutionNarrative: 'La investigació reconstrueix els moviments i els deutes. La solució del cas es basa en les contradiccions verificades.' };
    } else if (prompt.startsWith('Redacta les pistes')) {
      const round = Number(prompt.match(/ronda (\d+)/)![1]); kind = `round${round}`;
      if (options.failRound === round) { kinds.push(kind); throw Object.assign(new Error('Mock unavailable'), { status: 401 }); }
      const facts = jsonLine(prompt, 'FETS AUTORITZATS D’AQUESTA RONDA: ') as { id: string; text: string }[];
      result = { clues: facts.map(f => ({ factId: f.id, text: f.text })) };
    } else if (prompt.startsWith('Audita aquest')) {
      kind = 'review'; result = { issues: reviews++ < (options.reviewFailures || 0) ? [{ area: 'clues', reason: 'Cal aclarir la connexió de les pistes amb la solució.' }] : [] };
    } else throw new Error(`Unexpected request: ${prompt.slice(0, 60)}`);
    kinds.push(kind);
    return { choices: [{ message: { content: JSON.stringify(result) }, finish_reason: 'stop' }], usage: { prompt_tokens: 100, completion_tokens: 50, total_tokens: 150 } };
  });
  return { calls, kinds, restore: () => transport.mock.restore() };
}

