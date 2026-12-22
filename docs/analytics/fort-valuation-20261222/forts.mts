// Settlement value of the forts and the towns of a map (docs/analytics/fort-valuation-20261222.md).
// Usage (repo root): npx tsx <this> <map.fmg>
import { readFileSync } from "node:fs";
import { getWorldContext } from "../../../src/extensions/economy/economyContext";
import { getBurgSettlementValue, getStateSettlementValue } from "../../../src/extensions/economy/generators/settlementValuation";
import { createNodeSimulationHost, loadWorld } from "../../../src/simulation/adapters/node";
const host = createNodeSimulationHost(); const b = readFileSync(process.argv[2]);
await loadWorld(host, new Uint8Array(b.buffer, b.byteOffset, b.byteLength));
const w:any = getWorldContext();
const bs = w.pack.burgs.filter((x:any)=>x.i&&!x.removed); const val=(x:any)=>getBurgSettlementValue(x.i)?.total??0;
const f=bs.filter((x:any)=>x.group==="fort"); const t0=performance.now(); const fv=f.map(val).sort((a:number,c:number)=>a-c); const ms=performance.now()-t0;
const tv=bs.filter((x:any)=>x.group!=="fort").map(val); const sum=(a:number[])=>Math.round(a.reduce((s,v)=>s+v,0));
const t1=performance.now(); const st=w.pack.states.filter((s:any)=>s.i&&!s.removed).map((s:any)=>getStateSettlementValue(s.i)); 
console.log(process.argv[2].slice(-8),"forts",f.length,"min/med/max",fv[0],fv[fv.length>>1],fv[fv.length-1],"sum forts",sum(fv),"sum towns",sum(tv),"ms/fort",(ms/f.length).toFixed(2),"states ms",Math.round(performance.now()-t1),"states sum",sum(st));
process.exit(0);
