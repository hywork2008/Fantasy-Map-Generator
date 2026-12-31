/**
 * Default settings read from `VITE_CE_*` variables of the env files (`.env.sample` lists them). An unset or empty
 * variable keeps the default in the code, and so does a value the setting does not take, with a console warning.
 * The test setup removes the variables, so a developer's own `.env` never changes a test's result.
 */
export type EnvValues = Readonly<Record<string, unknown>>;

/** The page's env variables: none in a Node script, which keeps the defaults in the code. */
export const pageEnv = (): EnvValues => import.meta.env ?? {};

function envDefault<T>(
  env: EnvValues,
  key: string,
  fallback: T,
  parse: (text: string) => T | undefined,
  takes: string
) {
  const raw = env[key],
    text = typeof raw === "string" ? raw.trim() : "";
  if (!text) return fallback;
  const value = parse(text);
  if (value !== undefined) return value;
  console.warn(`${key}="${text}" is ignored: it takes ${takes}. Using "${fallback}".`);
  return fallback;
}

export function envChoice<T extends string>(env: EnvValues, key: string, choices: readonly T[], fallback: T): T {
  return envDefault(env, key, fallback, text => choices.find(choice => choice === text), choices.join(", "));
}

export function envInteger(env: EnvValues, key: string, min: number, max: number, fallback: number): number {
  const parse = (text: string) => {
    const value = Number(text);
    return Number.isInteger(value) && value >= min && value <= max ? value : undefined;
  };
  return envDefault(env, key, fallback, parse, `an integer from ${min} to ${max}`);
}

export function envFlag(env: EnvValues, key: string, fallback: boolean): boolean {
  const parse = (text: string) => (text === "true" ? true : text === "false" ? false : undefined);
  return envDefault(env, key, fallback, parse, "true or false");
}
