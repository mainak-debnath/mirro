import { z } from 'zod';

/**
 * All runtime configuration comes from environment variables and is validated
 * once at startup, so a missing or malformed value fails fast with a clear
 * message instead of surfacing later as a confusing runtime error.
 */
const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  HOST: z.string().default('0.0.0.0'),
  /** Postgres connection string. When unset, an in-process database is used (dev/test only). */
  DATABASE_URL: z.string().optional(),
  JWT_SECRET: z.string().min(16).default('dev-only-secret-change-me'),
  /** Shared secret the AI worker sends to claim jobs. Defaults to JWT_SECRET in production. */
  WORKER_SECRET: z.string().min(16).default('dev-only-worker-secret'),
  /** Folder holding the built web app. Served when it exists; the API still works without it. */
  WEB_DIST: z.string().default('../web/dist/web/browser'),
  /** AssemblyAI key for streaming voice notes. When unset, the board falls back to the browser's own speech engine. */
  ASSEMBLYAI_API_KEY: z.string().optional(),
  /** Enables the /api/eval/* test hooks. Must stay off in normal deployments. */
  EVAL_MODE: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
});

export type Config = z.infer<typeof envSchema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`);
    throw new Error(`Invalid configuration:\n  ${problems.join('\n  ')}`);
  }
  const config = parsed.data;
  if (config.NODE_ENV === 'production' && config.JWT_SECRET === 'dev-only-secret-change-me') {
    throw new Error('Invalid configuration:\n  JWT_SECRET must be set in production');
  }
  if (config.NODE_ENV === 'production' && config.WORKER_SECRET === 'dev-only-worker-secret') {
    // Not set explicitly: reuse the signing secret rather than leave the worker door on a known password.
    // start.sh does the same for the worker, so the two always agree.
    return { ...config, WORKER_SECRET: config.JWT_SECRET };
  }
  return config;
}
