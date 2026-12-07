import { getConfig } from "../config";
import { createMemoryStorage } from "./memory";
import { createPostgresStorage } from "./postgres";
import type { Storage } from "./port";

/**
 * Storage selection happens once, here: DATABASE_URL set -> Postgres,
 * otherwise process-local memory (documented serverless limitation).
 */
export function makeStorage(): Storage {
  const url = getConfig().DATABASE_URL;
  if (url !== undefined && url !== "") return createPostgresStorage(url);
  return createMemoryStorage();
}
