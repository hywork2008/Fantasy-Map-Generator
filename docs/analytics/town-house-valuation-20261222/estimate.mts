// Trial of docs/plan/town-house-valuation-1300.md §4-§5: a house by material, by culture, and the towns of four maps.
// Usage (repo root): npx tsx <this>
import { readFileSync } from "node:fs";
import { evaluatePhysicalBill } from "../../../src/buildings/materials/valuation";
import { getHousingRecipe, BASE_HOUSING_RECIPE_BY_CULTURE } from "../../../src/extensions/economy/generators/housingRecipes";
import { getWorldContext, getConstructionOperations } from "../../../src/extensions/economy/economyContext";
import { getBurgSettlementValue } from "../../../src/extensions/economy/generators/settlementValuation";
import { getHousingRecipeForBurg } from "../../../src/extensions/economy/generators/constructionEmployment";
import { createNodeSimulationHost, loadWorld } from "../../../src/simulation/adapters/node";
const bills:any={
 wood:{woodM3:10,stoneKg:8000,limeKg:270,nailsKg:30,ironKg:10,roofTileM2:31,laborPersonDays:200},
 stone:{woodM3:3+35*.1,stoneKg:35*2200,limeKg:35*75,nailsKg:9,ironKg:10+35,roofTileM2:31,laborPersonDays:35*8+100},
 brick:{woodM3:3+25*.1,brickM3:25,limeKg:25*90,nailsKg:9,ironKg:10+25,roofTileM2:31,laborPersonDays:25*6+100}};
const v:any={};for(const k in bills){const r=evaluatePhysicalBill(bills[k],{profile:"urban-market"});v[k]=r;console.log("HOUSE",k,"mat",r.materialsValueSp.toFixed(2),"lab",r.laborValueSp.toFixed(2),"tot",r.totalValueSp.toFixed(2),"£",(r.totalValueSp/1.62).toFixed(1),"labshare",(r.laborValueSp/r.totalValueSp).toFixed(2));}
const cost=(r:any)=>r.wood*v.wood.totalValueSp+r.stone*v.stone.totalValueSp+r.brick*v.brick.totalValueSp;
for(const [c,r] of Object.entries(BASE_HOUSING_RECIPE_BY_CULTURE) as any) console.log("CULT",c,cost(r).toFixed(1),"now",(r.wood*2+r.stone*1.6+r.brick*3.22).toFixed(2));
const host=createNodeSimulationHost();
for(const m of [2101,2103,2104,2113]){const b=readFileSync(`docs/analytics/raw/measurement-maps-20261222-bulk/world-${m}.fmg`);await loadWorld(host,new Uint8Array(b.buffer,b.byteOffset,b.byteLength));const w:any=getWorldContext();let now=0,next=0,d=0,fort=0,prem=0;const ops=new Map(getConstructionOperations().map((o:any)=>[o.burgId,o]));
for(const x of w.pack.burgs){if(!x?.i||x.removed)continue;const val=getBurgSettlementValue(x.i);if(!val)continue;if(x.group==="fort"){fort+=val.total;continue;}const u=cost(getHousingRecipeForBurg(x,(ops.get(x.i) as any).hasQuarryAccess));now+=val.total;prem+=val.total-val.housingValue;next+=u*val.dwellingStock*(1+val.fortificationPremium);d+=val.dwellingStock;}
console.log("MAP",m,"dwell",Math.round(d),"now",Math.round(now),"per",(now/d).toFixed(2),"premium",Math.round(prem),"next",Math.round(next),"per",(next/d).toFixed(2),"x",(next/now).toFixed(2),"fort",Math.round(fort),"state before/after",((fort+next)/(fort+now)).toFixed(2));}
process.exit(0);
