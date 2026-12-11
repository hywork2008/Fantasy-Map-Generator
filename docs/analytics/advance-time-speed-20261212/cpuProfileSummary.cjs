// Summarises a V8 .cpuprofile (node --cpu-prof): top functions by self time, and with a third argument also by
// inclusive time (repo code only). Usage: node <this> <file.cpuprofile> [rows] [incl]
const p=JSON.parse(require('fs').readFileSync(process.argv[2],'utf8'));const N=+process.argv[3]||40;
const byId=new Map(p.nodes.map(n=>[n.id,n]));const parent=new Map();
for(const n of p.nodes)for(const c of n.children||[])parent.set(c,n.id);
const dt=new Map();for(let i=0;i<p.samples.length;i++)dt.set(p.samples[i],(dt.get(p.samples[i])||0)+(p.timeDeltas[i]||0));
const key=n=>{const f=n.callFrame;return `${f.functionName||'(anon)'} ${f.url.replace(/.*fmg-2\//,'')}:${f.lineNumber+1}`};
const self=new Map(),incl=new Map();let total=0;
for(const [id,t] of dt){total+=t;const n=byId.get(id);self.set(key(n),(self.get(key(n))||0)+t);
 const seen=new Set();let cur=id;while(cur!==undefined){const k=key(byId.get(cur));if(!seen.has(k)){seen.add(k);incl.set(k,(incl.get(k)||0)+t)}cur=parent.get(cur)}}
const fmt=m=>[...m].sort((a,b)=>b[1]-a[1]).slice(0,N).map(([k,v])=>`${(v/1000).toFixed(0).padStart(7)}ms ${(100*v/total).toFixed(1).padStart(5)}% ${k}`).join('\n');
console.log('total',(total/1e6).toFixed(1),'s\n== SELF ==\n'+fmt(self));if(process.argv[4])console.log('== INCL ==\n'+fmt(new Map([...incl].filter(([k])=>!k.includes('node_modules')&&!k.startsWith('(')))));
