/**
 * Checkpoints for long month-by-month measurement runs, so a run stopped part-way (a killed process,
 * a reboot) continues from its last checkpoint instead of starting again.
 *
 * Every `FMG_CHECKPOINT_MONTHS` months (default 3) the run writes the world (`host.saveArchive()`)
 * and the probe's own state (the snapshots so far and anything it carries between months) next to its
 * output: `<output>.ckpt-<month>.fmg` and `<output>.ckpt.json`. Started again with the same arguments,
 * the probe loads that world and state and continues with the next month. A finished run removes its
 * checkpoints. A saved world continues exactly like an unbroken run (docs/plan/simulation-core-separation.md
 * §23, src/simulation/reloadReproducibility.node.test.ts).
 *
 *   const run = openCheckpoint<State>(output);
 *   await host.loadArchive(run.archive ?? new Uint8Array(readFileSync(input)));
 *   ... prepare, settings, observers ...
 *   const state = run.state ?? { snaps: [] };
 *   for (let month = run.nextMonth; month <= months; month++) { ...; await run.save(host, month, state); }
 *   writeFileSync(output, ...); run.finish();
 *
 * FMG_CHECKPOINT=off starts from the input every time and writes no checkpoints.
 */
import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";

interface CheckpointFile<S> {
  month: number;
  archive: string;
  state: S;
}

interface SavableHost {
  saveArchive(): Promise<Uint8Array>;
}

export interface Checkpoint<S> {
  /** The saved world to load, or null to load the input. */
  readonly archive: Uint8Array | null;
  /** The probe state saved with it, or null on a fresh start. */
  readonly state: S | null;
  /** First month still to run (1 on a fresh start). */
  readonly nextMonth: number;
  /** Writes a checkpoint after `month` when it falls on the interval (or `force`). */
  save(host: SavableHost, month: number, state: S, force?: boolean): Promise<void>;
  /** Removes the checkpoint files once the output is written. */
  finish(): void;
}

const enabled = () => process.env.FMG_CHECKPOINT !== "off";
const everyMonths = () => Math.max(1, Math.floor(Number(process.env.FMG_CHECKPOINT_MONTHS ?? 3)) || 3);

function writeAtomic(path: string, data: string | Uint8Array): void {
  const tmp = `${path}.tmp`;
  writeFileSync(tmp, data);
  renameSync(tmp, path);
}

export function openCheckpoint<S>(output: string): Checkpoint<S> {
  const metaPath = `${output}.ckpt.json`;
  let meta: CheckpointFile<S> | null = null;
  if (enabled() && existsSync(metaPath)) {
    meta = JSON.parse(readFileSync(metaPath, "utf8")) as CheckpointFile<S>;
    if (!existsSync(join(dirname(output), meta.archive))) meta = null;
  }
  if (meta) console.log(`resuming from checkpoint after month ${meta.month}`);
  let current = meta?.archive ?? null;
  return {
    archive: meta ? new Uint8Array(readFileSync(join(dirname(output), meta.archive))) : null,
    state: meta?.state ?? null,
    nextMonth: meta ? meta.month + 1 : 1,
    async save(host, month, state, force = false) {
      if (!enabled() || (!force && month % everyMonths() !== 0)) return;
      const archive = `${basename(output)}.ckpt-${month}.fmg`;
      writeAtomic(join(dirname(output), archive), await host.saveArchive());
      // The state names its world, so a stop between the two writes leaves the older pair intact.
      writeAtomic(metaPath, JSON.stringify({ month, archive, state } satisfies CheckpointFile<S>));
      if (current && current !== archive) rmSync(join(dirname(output), current), { force: true });
      current = archive;
    },
    finish() {
      if (current) rmSync(join(dirname(output), current), { force: true });
      rmSync(metaPath, { force: true });
      current = null;
    }
  };
}
