import { compileRaceCatalog, raceCsvPath, raceRelationsCsvPath } from "./scripts/lib/raceCatalog.ts";
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import fs from 'fs';
import path from 'path';
export default defineConfig({
    root: './src',
    envDir: '../',
    resolve: { alias: { '@': path.resolve(import.meta.dirname, 'src') } },
    base: process.env.NETLIFY ? '/' : '/Fantasy-Map-Generator/',
    build: {
        outDir: '../dist',
        assetsDir: './',
        emptyOutDir: false,
        rollupOptions: {
            input: {
                // World map (default). Explicit `input` disables Vite's implicit
                // `<root>/index.html`, so it must be listed alongside the city page.
                main: path.resolve(import.meta.dirname, 'src/index.html'),
                // Standalone City Generator page — see docs/city-generator/design.md
                city: path.resolve(import.meta.dirname, 'src/city/index.html'),
                // Manual City Editor — deliberately isolated from the world map.
                cityEditor: path.resolve(import.meta.dirname, 'src/city-editor/index.html'),
                // Indoor / courtyard plans, independent of the world map.
                dungeonEditor: path.resolve(import.meta.dirname, 'src/dungeon-editor/index.html'),
                // Model Viewer: buildings, vehicles, ships, weapons, trees and props.
                modelViewer: path.resolve(import.meta.dirname, 'src/model-viewer/index.html'),
                // Former Building Viewer URL; forwards to the Model Viewer with its query.
                buildingViewer: path.resolve(import.meta.dirname, 'src/building-viewer/index.html'),
                // Regional map editor (Sword Coast / Perilous Shores style), between World and City.
                regionEditor: path.resolve(import.meta.dirname, 'src/region-editor/index.html'),
                // City Simulator prototype: shop coverage, comfort, and pedestrian road flow.
                citySimulator: path.resolve(import.meta.dirname, 'src/city-simulator/index.html'),
            },
        },
    },
    // Opt-in: FMG_MAP_SERVER=http://127.0.0.1:8787 npm run dev forwards the shared map API (npm run map:server).
    // FMG_SIM_SERVER=http://127.0.0.1:8788 forwards the simulation channel API (npm run sim:server).
    server: {
        // Listen on all network interfaces so the dev server is reachable from the LAN (e.g. http://192.168.1.16:5173/).
        host: true,
        proxy: process.env.FMG_MAP_SERVER || process.env.FMG_SIM_SERVER ? {
            ...(process.env.FMG_MAP_SERVER ? Object.fromEntries(['/api/map', '/api/burgs', '/api/health', '/api/events']
                .map(route => [route, { target: process.env.FMG_MAP_SERVER, changeOrigin: true }])) : {}),
            ...(process.env.FMG_SIM_SERVER ? { '/api/sim': { target: process.env.FMG_SIM_SERVER, changeOrigin: true } } : {}),
        } : undefined,
    },
    publicDir: '../public',
    plugins: [
        {
            name: 'race-csv-catalog',
            buildStart() { compileRaceCatalog(); },
            configureServer(server) {
                server.watcher.add([raceCsvPath, raceRelationsCsvPath]);
                server.watcher.on('change', file => {
                    if (file !== raceCsvPath && file !== raceRelationsCsvPath) return;
                    try { compileRaceCatalog(); }
                    catch (error) {
                        const message = String(error);
                        server.config.logger.error(message);
                        server.ws.send({ type: 'error', err: { message, stack: '' } });
                    }
                });
            }
        },
        react(),
        VitePWA({
            strategies: 'injectManifest',
            srcDir: '.',
            filename: 'sw.ts',
            // Keep manual navigator.serviceWorker.register() in main.ts
            injectRegister: null,
            // Do not generate a web app manifest
            manifest: false,
            injectManifest: {
                // Skip precache manifest injection (runtime-only caching)
                injectionPoint: undefined,
            },
        }),
        {
            name: 'dev-dump-state',
            configureServer(server) {
                server.middlewares.use('/api/dev/dump-state', (req, res) => {
                    if (req.method === 'POST') {
                        let body = '';
                        req.on('data', chunk => {
                            body += chunk.toString();
                        });
                        req.on('end', () => {
                            try {
                                const dataDir = path.resolve(import.meta.dirname, 'temp/debug');
                                if (!fs.existsSync(dataDir)) {
                                    fs.mkdirSync(dataDir, { recursive: true });
                                }
                                // Use timestamp if single export, or allow client to name it
                                const filename = `fmg_state_dump_${Date.now()}.json`;
                                fs.writeFileSync(path.join(dataDir, filename), body);
                                // Always overwrite latest.json so AI tooling can read the most
                                // recent export without comparing in-map `year` values (year resets
                                // on every new map generation, so it cannot signal recency).
                                fs.writeFileSync(path.join(dataDir, 'latest.json'), body);
                                res.statusCode = 200;
                                res.setHeader('Content-Type', 'application/json');
                                res.end(JSON.stringify({ success: true, file: filename }));
                            } catch (e) {
                                res.statusCode = 500;
                                res.setHeader('Content-Type', 'application/json');
                                res.end(JSON.stringify({ success: false, error: String(e) }));
                            }
                        });
                    } else {
                        res.statusCode = 405;
                        res.end('Method Not Allowed');
                    }
                });
            }
        },
    ],
});
