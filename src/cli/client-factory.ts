// shared: resolve profile and build a CraftClient for a command.
import { CraftClient, type CraftClientOptions } from "../lib/client.ts";
import { resolveProfile } from "./config.ts";
import { parseArgs, type FlagSpec, type ParsedArgs } from "./args.ts";

type ClientTuning = Pick<CraftClientOptions, "timeoutMs" | "retries" | "backoffBaseMs">;

export const HEALTHCHECK_CLIENT_OPTIONS: ClientTuning = {
  timeoutMs: 5000,
  retries: 1,
  backoffBaseMs: 250,
};

export async function buildClient(
  args: ParsedArgs,
  options: ClientTuning = {}
): Promise<{ client: CraftClient; profile: string }> {
  const explicitProfile = typeof args.flags.profile === "string" ? args.flags.profile : undefined;
  const resolved = await resolveProfile(explicitProfile);
  const client = new CraftClient({ url: resolved.url, key: resolved.key, ...options });
  return { client, profile: resolved.profileName };
}

export const GLOBAL_FLAGS: Record<string, FlagSpec> = {
  profile: { type: "string" },
  json: { type: "boolean" },
  quiet: { type: "boolean" },
  api: { type: "boolean" },
  source: { type: "string" },
  select: { type: "string" },
  "dry-run": { type: "boolean" },
};

export function parseWithGlobals(argv: string[], spec: Parameters<typeof parseArgs>[1] = {}) {
  return parseArgs(argv, { ...spec, flags: { ...(spec.flags ?? {}), ...GLOBAL_FLAGS } });
}
