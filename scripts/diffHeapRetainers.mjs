#!/usr/bin/env node
/**
 * Diffs two V8 heap snapshots by retaining path, to find what holds memory after a world swap
 * (docs/plan/upstream-architecture-adoption.md, U4). Each node's self size is attributed to the
 * labels (property, variable and element edges, with the object's constructor) along its shortest
 * path from the root, cut at <depth> labels. Weak and shortcut edges are not followed.
 *
 * Usage: node --max-old-space-size=14000 scripts/diffHeapRetainers.mjs <before.heapsnapshot> <after.heapsnapshot> [depth=3]
 *        (TOP=40 sets the number of rows). Snapshots come from scripts/measureWorldHeap.mjs --snapshots.
 */
import { createReadStream } from "node:fs";

async function parse(path) {
  let state = "header";
  let header = "";
  const arrays = { nodes: new Uint32Array(1 << 22), edges: new Uint32Array(1 << 23) };
  const counts = { nodes: 0, edges: 0 };
  let current = null;
  let number = "";
  const strings = [];
  let token = null;
  let escaped = false;
  let pending = "";
  const push = value => {
    let arr = arrays[current];
    if (counts[current] === arr.length) {
      const grown = new Uint32Array(arr.length * 2);
      grown.set(arr);
      arrays[current] = arr = grown;
    }
    arr[counts[current]++] = value;
  };
  for await (const raw of createReadStream(path, { encoding: "utf8", highWaterMark: 1 << 22 })) {
    let chunk = raw;
    let i = 0;
    if (state === "header") {
      header += chunk;
      const at = header.indexOf('"nodes":[');
      if (at < 0) continue;
      chunk = header.slice(at + 9);
      header = header.slice(0, at);
      state = "array";
      current = "nodes";
    }
    for (; i < chunk.length; i++) {
      const c = chunk.charCodeAt(i);
      if (state === "array") {
        if (c >= 48 && c <= 57) number += chunk[i];
        else {
          if (number) {
            push(Number(number));
            number = "";
          }
          if (c === 93) state = current === "nodes" ? "seek-edges" : "seek-strings";
        }
      } else if (state === "seek-edges" || state === "seek-strings") {
        const key = state === "seek-edges" ? '"edges":[' : '"strings":[';
        const text = pending + chunk.slice(i);
        const at = text.indexOf(key);
        if (at < 0) {
          pending = chunk.slice(-16);
          break;
        }
        i = i + at - pending.length + key.length - 1;
        pending = "";
        if (state === "seek-edges") {
          state = "array";
          current = "edges";
        } else state = "strings";
      } else if (state === "strings") {
        if (token === null) {
          if (c === 34) token = '"';
          else if (c === 93) state = "done";
        } else {
          const start = i;
          for (; i < chunk.length; i++) {
            const d = chunk.charCodeAt(i);
            if (escaped) escaped = false;
            else if (d === 92) escaped = true;
            else if (d === 34) break;
          }
          token += chunk.slice(start, i);
          if (i < chunk.length) {
            strings.push(JSON.parse(`${token}"`));
            token = null;
          }
        }
      } else break;
    }
  }
  const { meta } = JSON.parse(`${header.replace(/,\s*$/, "")}}`).snapshot;
  return { meta, nodes: arrays.nodes.subarray(0, counts.nodes), edges: arrays.edges.subarray(0, counts.edges), strings };
}

function attribute({ meta, nodes, edges, strings }, depth) {
  const nf = meta.node_fields;
  const nw = nf.length;
  const ef = meta.edge_fields;
  const ew = ef.length;
  const nTypes = meta.node_types[0];
  const eTypes = meta.edge_types[0];
  const iType = nf.indexOf("type");
  const iName = nf.indexOf("name");
  const iSize = nf.indexOf("self_size");
  const iEdges = nf.indexOf("edge_count");
  const eType = ef.indexOf("type");
  const eName = ef.indexOf("name_or_index");
  const eTo = ef.indexOf("to_node");
  const count = nodes.length / nw;
  const firstEdge = new Uint32Array(count + 1);
  for (let n = 0, e = 0; n < count; n++) {
    firstEdge[n] = e;
    e += nodes[n * nw + iEdges] * ew;
  }
  firstEdge[count] = edges.length;
  const keyOf = new Int32Array(count).fill(-1);
  const labels = new Int32Array(count); // number of labels in the key
  const keys = [""];
  const keyIndex = new Map([["", 0]]);
  const intern = k => {
    let id = keyIndex.get(k);
    if (id === undefined) {
      id = keys.length;
      keys.push(k);
      keyIndex.set(k, id);
    }
    return id;
  };
  const queue = new Uint32Array(count);
  let head = 0;
  let tail = 0;
  queue[tail++] = 0;
  keyOf[0] = 0;
  while (head < tail) {
    const n = queue[head++];
    for (let e = firstEdge[n]; e < firstEdge[n + 1]; e += ew) {
      const type = eTypes[edges[e + eType]];
      if (type === "weak" || type === "shortcut") continue;
      const to = edges[e + eTo] / nw;
      if (keyOf[to] !== -1) continue;
      let key = keyOf[n];
      let len = labels[n];
      if (len < depth && (type === "property" || type === "context" || type === "element")) {
        const toType = nTypes[nodes[to * nw + iType]];
        const label = type === "element" ? "[]" : strings[edges[e + eName]];
        const ctor = toType === "object" ? `:${strings[nodes[to * nw + iName]]}` : "";
        key = intern(`${keys[key]}/${label}${ctor}`);
        len++;
      }
      keyOf[to] = key;
      labels[to] = len;
      queue[tail++] = to;
    }
  }
  const sizes = new Map();
  for (let n = 0; n < count; n++) {
    if (keyOf[n] < 0) continue;
    const k = keys[keyOf[n]];
    sizes.set(k, (sizes.get(k) ?? 0) + nodes[n * nw + iSize]);
  }
  return sizes;
}

const [a, b, depthArg] = process.argv.slice(2);
const depth = Number(depthArg ?? 3);
const sa = attribute(await parse(a), depth);
const sb = attribute(await parse(b), depth);
const rows = [...new Set([...sa.keys(), ...sb.keys()])].map(k => ({
  k,
  a: (sa.get(k) ?? 0) / 1048576,
  b: (sb.get(k) ?? 0) / 1048576
}));
rows.sort((x, y) => y.b - y.a - (x.b - x.a));
console.log("delta MB | a MB | b MB | path");
for (const r of rows.slice(0, Number(process.env.TOP ?? 40))) console.log(`${(r.b - r.a).toFixed(2).padStart(8)} ${r.a.toFixed(2).padStart(8)} ${r.b.toFixed(2).padStart(8)}  ${r.k.slice(0, 160)}`);
