import "server-only";

import path from "node:path";
import { z } from "zod";

const serverEnvSchema = z.object({
  DATABASE_URL: z.string().min(1, "DATABASE_URL est requis."),
  XKT_STORAGE_ROOT: z.string().default("storage/xkt-projects"),
});

let cachedEnv: z.infer<typeof serverEnvSchema> | null = null;

export function getServerEnv() {
  if (cachedEnv) {
    return cachedEnv;
  }

  const parsed = serverEnvSchema.parse({
    DATABASE_URL: process.env.DATABASE_URL,
    XKT_STORAGE_ROOT: process.env.XKT_STORAGE_ROOT,
  });

  cachedEnv = {
    ...parsed,
    XKT_STORAGE_ROOT: path.resolve(
      /* turbopackIgnore: true */ process.cwd(),
      parsed.XKT_STORAGE_ROOT,
    ),
  };

  return cachedEnv;
}