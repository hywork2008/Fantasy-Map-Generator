import { Zip, ZipDeflate } from "fflate";

/**
 * The memory-lean half of a `.fmg` save. A save used to hold three more copies of the world at once (a clone, an
 * encoded tree and its JSON text), which more than doubled the heap. Here the JSON is written straight from the
 * source values as short pieces of UTF-8, and those pieces are released as they are compressed.
 */

/** Containers nested deeper than this are stringified whole; shallower ones are written member by member. */
const PIECEWISE_DEPTH = 5;
const PIECE_LENGTH = 1 << 18;
const COMPRESSION_LEVEL = 6;
/** Compression gives the host a turn after this long, so the page keeps responding. */
const TURN_MS = 40;

export interface ArchiveEntry {
  readonly path: string;
  /** Emptied while the archive is written. */
  readonly pieces: Uint8Array[];
}

/**
 * Writes `value` as UTF-8 JSON, synchronously. `replace` sees every value first, as in JSON.stringify, and
 * returns what to write in its place; what it returns for a value is not passed to it again.
 */
export function encodeJsonPieces(value: unknown, replace: (value: unknown) => unknown): Uint8Array[] {
  const encoder = new TextEncoder();
  const pieces: Uint8Array[] = [];
  let text = "";
  const emit = (part: string) => {
    text += part;
    if (text.length < PIECE_LENGTH) return;
    pieces.push(encoder.encode(text));
    text = "";
  };
  // The object a replacement returned holds only plain values, so passing over them again changes nothing.
  const replacer = (_key: string, entry: unknown) => replace(entry);
  const write = (entry: unknown, depth: number): void => {
    const isContainer = typeof entry === "object" && entry !== null && !ArrayBuffer.isView(entry);
    if (!isContainer || depth >= PIECEWISE_DEPTH) {
      emit(JSON.stringify(entry, replacer));
      return;
    }
    let separator = "";
    if (Array.isArray(entry)) {
      emit("[");
      for (const item of entry) {
        emit(separator);
        write(item, depth + 1);
        separator = ",";
      }
      emit("]");
      return;
    }
    emit("{");
    for (const [key, item] of Object.entries(entry)) {
      emit(`${separator}${JSON.stringify(key)}:`);
      write(item, depth + 1);
      separator = ",";
    }
    emit("}");
  };
  write(value, 0);
  if (text) pieces.push(encoder.encode(text));
  return pieces;
}

/** Compresses the entries into one ZIP, releasing each piece once it is read. */
export async function zipEntries(entries: readonly ArchiveEntry[]): Promise<Blob> {
  const output: BlobPart[] = [];
  let failure: Error | null = null;
  const zip = new Zip((error, data) => {
    if (error) failure = error;
    else output.push(data as Uint8Array<ArrayBuffer>);
  });
  let turnStart = performance.now();
  for (const { path, pieces } of entries) {
    const file = new ZipDeflate(path, { level: COMPRESSION_LEVEL });
    zip.add(file);
    pieces.reverse();
    for (let piece = pieces.pop(); piece; piece = pieces.pop()) {
      file.push(piece);
      if (performance.now() - turnStart < TURN_MS) continue;
      await nextTurn();
      turnStart = performance.now();
    }
    file.push(new Uint8Array(0), true);
  }
  zip.end();
  if (failure) throw failure;
  return new Blob(output, { type: "application/zip" });
}

/**
 * The next macrotask. Not `yieldToHost()`, which waits for an animation frame, nor a timer: a hidden tab stops the
 * first and slows the second, and an autosave there has to finish.
 */
function nextTurn(): Promise<void> {
  const { setImmediate } = globalThis as { setImmediate?: (callback: () => void) => unknown };
  if (typeof setImmediate === "function") return new Promise(resolve => setImmediate(resolve));
  return new Promise(resolve => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => {
      port1.close();
      resolve();
    };
    port2.postMessage(null);
  });
}
