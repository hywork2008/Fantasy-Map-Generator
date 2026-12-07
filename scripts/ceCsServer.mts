#!/usr/bin/env tsx
/**
 * Headless CE meshless city generation & CS import verification REST API server.
 *
 *   npm run ce:server -- [--port 8789] [--host 127.0.0.1] [--out-dir temp/ce-api]
 *
 * Endpoints:
 *   GET  /health                     Server status & stored city count
 *   GET  /api/cities                 List generated cities
 *   POST /api/cities/generate        Generate a CE meshless city (body: CeMeshlessGenerateOptions & { verify?: boolean })
 *   GET  /api/cities/:id/json        Download the generated VectorCityDocument JSON file
 *   GET  /api/cities/:id/verify      Run CS import fidelity verification on a stored city
 *   POST /api/verify                 Run CS import fidelity verification on a posted VectorCityDocument JSON
 */
import crypto from "node:crypto";
import fs from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import path from "node:path";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import { type CeImportVerificationReport, verifyCeImportFidelity } from "@/city-simulator/core/ceImportVerify";
import {
  type CeMeshlessGenerateOptions,
  generateCeMeshlessCity,
  type ResolvedCeMeshlessParams
} from "./lib/ceVectorGenerator";

const args = process.argv.slice(2);
const flag = (name: string) => {
  const idx = args.indexOf(`--${name}`);
  return idx < 0 ? undefined : args[idx + 1];
};

if (args.includes("--help") || args.includes("-h")) {
  console.log("Usage: npm run ce:server -- [--port 8789] [--host 127.0.0.1] [--out-dir temp/ce-api]");
  process.exit(0);
}

const port = Number(flag("port") ?? process.env.FMG_CE_PORT ?? 8789);
const host = flag("host") ?? "127.0.0.1";
const outDir = path.resolve(flag("out-dir") ?? process.env.FMG_CE_OUT_DIR ?? "temp/ce-api");
const MAX_BODY_BYTES = 128 * 1024 * 1024;

fs.mkdirSync(outDir, { recursive: true });

interface StoredCityMeta {
  id: string;
  createdAt: string;
  resolvedParams: ResolvedCeMeshlessParams;
  generationMs: number;
  jsonBytes: number;
  filePath: string;
  lastVerification?: {
    ok: boolean;
    missingRoads: number;
    phantomEdges: number;
    unbridgedRiverCrossings: number;
    importedShops: number;
  };
}

const store = new Map<string, StoredCityMeta>();

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  const text = JSON.stringify(body, null, 2);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type"
  });
  res.end(text);
}

async function readBodyText(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > MAX_BODY_BYTES) {
      throw Object.assign(new Error("Request body too large"), { status: 413 });
    }
    chunks.push(buf);
  }
  return Buffer.concat(chunks).toString("utf8");
}

function summarizeVerification(report: CeImportVerificationReport): StoredCityMeta["lastVerification"] {
  return {
    ok: report.ok,
    missingRoads: report.missingRoads.count,
    phantomEdges: report.phantomEdges.count,
    unbridgedRiverCrossings: report.unbridgedRiverCrossings.length,
    importedShops: report.facilities.importedShops
  };
}

function makeCityId(seed: string): string {
  const cleanSeed = seed.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 20) || "city";
  const suffix = crypto.randomBytes(3).toString("hex");
  return `ce-${cleanSeed}-${suffix}`;
}

const server = createServer(async (req, res) => {
  try {
    const method = req.method ?? "GET";
    const url = new URL(req.url ?? "/", `http://${host}:${port}`);
    const pathname = url.pathname;

    if (method === "OPTIONS") {
      res.writeHead(204, {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type"
      });
      res.end();
      return;
    }

    if (method === "GET" && pathname === "/health") {
      sendJson(res, 200, { ok: true, host, port, outDir, storedCities: store.size });
      return;
    }

    if (method === "GET" && pathname === "/api/cities") {
      const items = [...store.values()].map(m => ({
        id: m.id,
        createdAt: m.createdAt,
        resolvedParams: m.resolvedParams,
        generationMs: m.generationMs,
        jsonBytes: m.jsonBytes,
        downloadUrl: `/api/cities/${m.id}/json`,
        verifyUrl: `/api/cities/${m.id}/verify`,
        lastVerification: m.lastVerification
      }));
      sendJson(res, 200, { cities: items });
      return;
    }

    if (method === "POST" && pathname === "/api/cities/generate") {
      const raw = (await readBodyText(req)).trim();
      const body = raw ? (JSON.parse(raw) as CeMeshlessGenerateOptions & { verify?: boolean }) : {};
      const shouldVerify = body.verify === true || url.searchParams.get("verify") === "true";

      const generated = generateCeMeshlessCity(body);
      const id = makeCityId(generated.resolvedParams.seed);
      const jsonText = JSON.stringify(generated.document);
      const filePath = path.join(outDir, `${id}.json`);
      fs.writeFileSync(filePath, jsonText, "utf8");

      const verification = shouldVerify ? verifyCeImportFidelity(generated.document) : undefined;
      const meta: StoredCityMeta = {
        id,
        createdAt: new Date().toISOString(),
        resolvedParams: generated.resolvedParams,
        generationMs: generated.generationMs,
        jsonBytes: Buffer.byteLength(jsonText, "utf8"),
        filePath,
        ...(verification ? { lastVerification: summarizeVerification(verification) } : {})
      };
      store.set(id, meta);

      sendJson(res, 201, {
        id,
        resolvedParams: meta.resolvedParams,
        generationMs: meta.generationMs,
        jsonBytes: meta.jsonBytes,
        downloadUrl: `/api/cities/${id}/json`,
        verifyUrl: `/api/cities/${id}/verify`,
        ...(verification ? { verification } : {})
      });
      return;
    }

    const downloadMatch = /^\/api\/cities\/([a-zA-Z0-9_-]+)\/json$/.exec(pathname);
    if (method === "GET" && downloadMatch) {
      const id = downloadMatch[1];
      const meta = store.get(id);
      const filePath = meta?.filePath ?? path.join(outDir, `${id}.json`);
      if (!fs.existsSync(filePath)) {
        sendJson(res, 404, { error: `City '${id}' not found` });
        return;
      }
      const data = fs.readFileSync(filePath);
      res.writeHead(200, {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="${id}.json"`,
        "Content-Length": String(data.length),
        "Access-Control-Allow-Origin": "*"
      });
      res.end(data);
      return;
    }

    const verifyMatch = /^\/api\/cities\/([a-zA-Z0-9_-]+)\/verify$/.exec(pathname);
    if (method === "GET" && verifyMatch) {
      const id = verifyMatch[1];
      const meta = store.get(id);
      const filePath = meta?.filePath ?? path.join(outDir, `${id}.json`);
      if (!fs.existsSync(filePath)) {
        sendJson(res, 404, { error: `City '${id}' not found` });
        return;
      }
      const doc = JSON.parse(fs.readFileSync(filePath, "utf8")) as VectorCityDocument;
      const report = verifyCeImportFidelity(doc);
      if (meta) meta.lastVerification = summarizeVerification(report);
      sendJson(res, 200, { id, verification: report });
      return;
    }

    if (method === "POST" && pathname === "/api/verify") {
      const raw = await readBodyText(req);
      const parsed = JSON.parse(raw) as Partial<VectorCityDocument>;
      if (parsed.format !== "fmg-vector-city") {
        sendJson(res, 400, { error: `Unsupported document format: ${String(parsed.format)}` });
        return;
      }
      const report = verifyCeImportFidelity(parsed as VectorCityDocument);
      sendJson(res, 200, { verification: report });
      return;
    }

    sendJson(res, 404, { error: `Not found: ${method} ${pathname}` });
  } catch (err) {
    const status = (err as { status?: number })?.status ?? 500;
    const message = err instanceof Error ? err.message : String(err);
    sendJson(res, status, { error: message });
  }
});

server.listen(port, host, () => {
  console.log(`[ce:server] Listening on http://${host}:${port} (outDir: ${outDir})`);
});
