import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

const envSchema = z.object({
  PERSISTENCE_DRIVER: z.enum(['sqlite', 'postgres']).default('sqlite'),
  POSTGRES_URL: z.string().optional(),
  PORT: z.coerce.number().int().positive().default(3000),
  CORS_ORIGIN: z.string().default('http://localhost:4200,http://localhost:4300,https://backend-veq8.onrender.com,https://player-ui.onrender.com,https://master-ui.onrender.com'),
  OPENAI_API_KEY: z.string().min(1, 'OPENAI_API_KEY és obligatori'),
  GENERATION_MAX_CONCURRENT: z.coerce.number().int().positive().default(1),
  GENERATION_MAX_QUEUED: z.coerce.number().int().nonnegative().default(3),
  GENERATION_STEP_TIMEOUT_MS: z.coerce.number().int().positive().default(90000),
  GENERATION_GLOBAL_TIMEOUT_MS: z.coerce.number().int().positive().default(600000),
  GENERATION_CHARACTER_BATCH_SIZE: z.coerce.number().int().positive().default(4),
  GENERATION_CHARACTER_CONCURRENCY: z.coerce.number().int().positive().default(2),
  OPENAI_MODEL: z.string().default('gpt-6-luna'),
  OPENAI_TEMPERATURE: z.coerce.number().default(0.4),
  OPENAI_FREQUENCY_PENALTY: z.coerce.number().default(0.2),
  OPENAI_MAX_TOKENS_JSON: z.coerce.number().int().positive().default(6000),
  OPENAI_MAX_TOKENS_CLUES: z.coerce.number().int().positive().default(4000),
  OPENAI_MAX_TOKENS_NARRATIVES: z.coerce.number().int().positive().default(5000),
  OPENAI_MAX_TOKENS_REVIEW: z.coerce.number().int().positive().default(4000),
  OPENAI_MAX_TOKENS_NARRATOR: z.coerce.number().int().positive().default(1500)
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  if (!process.env.OPENAI_API_KEY) {
    console.error("[CONFIG ERROR] OPENAI_API_KEY is missing");
  }
  throw new Error(`Variables d'entorn invàlides: ${parsed.error.message}`);
}

export const env = parsed.data;

if (env.OPENAI_API_KEY) {
  console.log("[CONFIG] OpenAI API key detected");
}

export const corsOrigins = env.CORS_ORIGIN.split(',').map((origin) => origin.trim());
