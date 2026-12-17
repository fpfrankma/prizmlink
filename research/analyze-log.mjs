// Reads a diagnostics log saved by the PrismLink receiver ("Save diagnostics") and reports what the camera
// actually saw: dead rows, missed and torn display frames, their rhythm, and how long each strip order in
// the layout lab would have taken under exactly these losses.
//
//   node research/analyze-log.mjs prismlink-log.bin
//
// The log holds, per camera frame, the screen rows read and the number of each strip. The sender's order
// is deterministic, so each strip number points back to the display frame and row it was shown in. The
// receiver never learns the sender's repair setting or version; both are inferred from the strips.
import {readFileSync} from 'node:fs';
import {LAYOUTS,shape,finish,groupOf} from './layout-lab.mjs';
const REPAIR=0x80000000;

export function parse(buf){
 const u8=new Uint8Array(buf.buffer,buf.byteOffset,buf.byteLength),dv=new DataView(u8.buffer,u8.byteOffset,u8.byteLength);
 if(dv.getUint32(0,true)!==0x474c5250)throw Error('Not a PrismLink diagnostics log');
 const hl=dv.getUint32(4,true),info=JSON.parse(new TextDecoder().decode(u8.subarray(8,8+hl)));
 const off=8+hl+(4-hl%4)%4,words=new Uint32Array(u8.slice(off).buffer),frames=[];
 for(let i=0;i<words.length;){
  const t=words[i++],h=words[i++],n=h>>>18,fr={t,status:h&3,ms:h>>>2&255,skipped:h>>>10&255,rows:[],ids:[]};
  if(n){const lo=words[i++],hi=words[i++];for(let r=0;r<64;r++)if((r<32?lo>>>r:hi>>>(r-32))&1)fr.rows.push(r);for(let j=0;j<n;j++)fr.ids.push(words[i++])}
  frames.push(fr)
 }
 return {info,frames}
}
const pct=x=>(100*x).toFixed(1)+'%',quant=(a,q)=>{const s=[...a].sort((x,y)=>x-y);return s[Math.min(s.length-1,Math.floor(q*s.length))]};

// Which order and repair setting explain the strips best: the share of strips that land in the row they
// were read from, in the display frame most of their camera frame points to.
export function infer(info,frames){
 const N=info.strips,R=info.rows,seen=frames.filter(f=>f.ids.length);
 if(!N||!seen.length)return null;
 let best=null;
 for(const kind of ['lattice','v1'])for(const share of [0,.25,.5,1]){
  const S=shape(N,share,R),make=LAYOUTS[kind],F0=make(S,0).length/R;
  const maxPass=Math.min(60,Math.ceil(frames.length/Math.max(1,F0))+3),cands=seen.map(()=>[]);
  for(let p=0;p<maxPass;p++){
   const out=make(S,p),src=new Int32Array(N).fill(-1),rep=new Map();
   for(let j=0;j<out.length;j++){const id=out[j];if(id>=REPAIR)rep.set(id,j);else if(src[id]<0)src[id]=j}
   seen.forEach((fr,i)=>{
    const votes=new Map();
    fr.ids.forEach((id,j)=>{const at=id>=REPAIR?rep.get(id):id<N?src[id]:-1;if(at===undefined||at<0||at%R!==fr.rows[j])return;const f=Math.floor(at/R);votes.set(f,(votes.get(f)||0)+1)});
    const top=[...votes].sort((a,b)=>b[1]-a[1]);
    if(top.length){const nb=top.find(([f])=>Math.abs(f-top[0][0])===1);cands[i].push({hits:top[0][1],p,f:top[0][0],second:nb?nb[0]:-1,shits:nb?nb[1]:0})}
   })
  }
  // A frame's strips can also sit together, in the same rows, in another pass. Among candidates with at
  // least half the best count, take the one that follows on from the frame before.
  let prev=null;
  const pick=cands.map(c=>{
   if(!c.length)return {hits:0,p:0,f:0,second:-1,shits:0};
   const most=Math.max(...c.map(x=>x.hits+x.shits)),ok=c.filter(x=>x.hits+x.shits>=most/2);
   const x=prev===null?ok.find(x=>x.hits+x.shits===most):ok.reduce((a,b)=>Math.abs(b.p*F0+b.f-prev-1)<Math.abs(a.p*F0+a.f-prev-1)?b:a);
   prev=x.p*F0+x.f;return x
  });
  const total=seen.reduce((s,f)=>s+f.ids.length,0),explained=pick.reduce((s,x)=>s+x.hits+x.shits,0)/total;
  if(!best||explained>best.explained+1e-9)best={kind,share,S,F:F0,explained,pick,seen}
 }
 return best
}

export function report({info,frames}){
 const out=[],say=s=>out.push(s);
 const dur=(frames.at(-1)?.t-frames[0]?.t)/1000||0,withM=frames.filter(f=>f.status>0),withS=frames.filter(f=>f.status===2);
 say(`# PrismLink diagnostics\n`);
 say(`${info.time??''} · ${info.agent??''}`);
 say(`Camera ${info.camera?.width??'?'} × ${info.camera?.height??'?'} at ${info.camera?.frameRate??'?'} fps requested; grid ${info.grid===4?640:info.grid===2?320:160} (${info.rows} strip rows)`);
 say(`File ${info.total?(info.total-160).toLocaleString()+' bytes, '+info.strips+' strips':'unknown (no transfer started)'}${info.done?', verified':''}${info.rebuilt?`, ${info.rebuilt} rebuilt from repairs`:''}${info.truncated?' · LOG TRUNCATED':''}\n`);
 say(`## Camera\n`);
 say(`${frames.length} frames in ${dur.toFixed(1)} s (${(frames.length/Math.max(dur,1e-9)).toFixed(1)} per second decoded); markers found in ${pct(withM.length/Math.max(1,frames.length))}, strips in ${pct(withS.length/Math.max(1,frames.length))}.`);
 const ms=frames.map(f=>f.ms),skipped=frames.reduce((s,f)=>s+f.skipped,0);
 say(`Reading a frame: median ${quant(ms,.5)} ms, 95th percentile ${quant(ms,.95)} ms. Camera frames skipped while reading: ${skipped} (${pct(skipped/Math.max(1,skipped+frames.length))}).`);
 if(withS.length)say(`Strips per frame with strips: median ${quant(withS.map(f=>f.ids.length),.5)} of ${info.rows}.\n`);
 // Rows on screen, counted from the top.
 if(withS.length){
  const R=info.rows,c=new Array(R).fill(0);for(const f of withS)for(const r of f.rows)c[r]++;
  const mid=quant(c,.5),weak=c.map((x,r)=>[x,r]).filter(([x])=>x<.5*mid);
  say(`## Screen rows\n\nShare of frames with strips in which each row was read, top to bottom:\n`);
  say('`'+c.map(x=>x/withS.length>.9?'█':x/withS.length>.6?'▓':x/withS.length>.3?'▒':'░').join('')+'`\n');
  say(weak.length?`Weak rows (under half the median): ${weak.map(([x,r])=>`${r+1} (${pct(x/withS.length)})`).join(', ')}.\n`:'No row is read less than half as often as the median.\n')
 }
 const inf=infer(info,frames);
 if(!inf){say('No transfer strips: nothing to place on the sender\'s display frames.');return out.join('\n')}
 const {kind,share,S,F,explained,pick,seen}=inf,R=info.rows;
 say(`## Display frames\n\nSender order: ${kind==='lattice'?'lattice (this version)':'v1 (0f04834 and earlier)'}, repair ${share*100}% (explains ${pct(explained)} of strips by position).`);
 // Absolute display frame A = pass × F + frame; rows read in each.
 const read=new Map(),add=(A,r)=>{let s=read.get(A);if(!s)read.set(A,s=new Set());s.add(r)};
 const points=[];let tears=0;
 seen.forEach((fr,i)=>{
  const x=pick[i];if(!x.hits)return;const A=x.p*F+x.f;points.push([fr.t,A]);if(x.second>=0)tears++;
  const out=LAYOUTS[kind](S,x.p),pos=new Map();
  for(let j=0;j<out.length;j++)if(!pos.has(out[j]))pos.set(out[j],j);
  fr.ids.forEach((id,j)=>{const at=pos.get(id);if(at!==undefined&&at%R===fr.rows[j]){const f=Math.floor(at/R);if(f===x.f||f===x.second)add(x.p*F+f,fr.rows[j])}})
 });
 if(!points.length){say('No strip could be placed.');return out.join('\n')}
 const As=[...read.keys()].sort((a,b)=>a-b),A0=As[0],A1=As.at(-1),span=A1-A0+1;
 // Display rate: least squares of display frame against camera time.
 const n=points.length,mt=points.reduce((s,p)=>s+p[0],0)/n,mA=points.reduce((s,p)=>s+p[1],0)/n;
 const slope=points.reduce((s,p)=>s+(p[0]-mt)*(p[1]-mA),0)/Math.max(1e-9,points.reduce((s,p)=>s+(p[0]-mt)**2,0));
 const missed=[];for(let A=A0;A<=A1;A++)if(!read.has(A))missed.push(A);
 say(`Display frames ${A0}–${A1} (${span}); ${pct(missed.length/span)} never captured. Display rate about ${(slope*1000).toFixed(1)} frames per second. Camera frames holding two display frames (a tear): ${pct(tears/Math.max(1,points.length))}.`);
 if(missed.length>=4){
  let top=null;
  for(let P=2;P<=40&&P<span/3;P++){const c=new Array(P).fill(0),all=new Array(P).fill(0);for(let A=A0;A<=A1;A++)all[A%P]++;for(const A of missed)c[A%P]++;
   const lift=Math.max(...c.map((x,i)=>x/Math.max(1,all[i])))/(missed.length/span);if(!top||lift>top.lift+.2)top={P,lift}}
  const runs=[];let run=0;for(let A=A0;A<=A1;A++){if(!read.has(A))run++;else if(run){runs.push(run);run=0}}
  say(`Missed frames come in runs of ${quant(runs,.5)} (median), longest ${Math.max(...runs)}.`+(top&&top.lift>2.5?` They follow a rhythm: every ${top.P}th frame is missed ${top.lift.toFixed(1)} times as often as average.`:' No fixed rhythm.'))
 }
 const rowMiss=new Array(R).fill(0);for(const s of read.values())for(let r=0;r<R;r++)if(!s.has(r))rowMiss[r]++;
 const bad=rowMiss.map((x,r)=>[x/read.size,r]).filter(([x])=>x>.3);
 say(bad.length?`In captured frames, rows lost more than 30% of the time: ${bad.map(([x,r])=>`${r+1} (${pct(x)})`).join(', ')}.\n`:'In captured frames, no row is lost more than 30% of the time.\n');
 // Replay: the measured losses repeat over and over while each order sends the file.
 const mask=new Uint8Array(span*R);for(let k=0;k<span;k++){const s=read.get(A0+k);for(let r=0;r<R;r++)mask[k*R+r]=s&&s.has(r)?0:1}
 const lost=(A,r)=>mask[(A%span)*R+r]===1;
 say(`## Replay\n\nThe same losses, repeated, applied to each strip order at repair ${share*100}%. Time is in display frames, then seconds at the measured rate; "stalled" = not complete after 10 passes.\n`);
 say('| Order | Display frames | Seconds |\n|---|---:|---:|');
 const ideal=Math.ceil(info.strips/R);
 for(const name of Object.keys(LAYOUTS)){
  const passes=[];for(let p=0;p<10;p++)passes.push(LAYOUTS[name](S,p));
  const t=finish(S,passes,lost);
  say(`| ${name}${name===kind?' (used)':''} | ${t===Infinity?'stalled':Math.round(t*ideal)} | ${t===Infinity?'–':(t*ideal/Math.max(slope*1000,1e-9)).toFixed(1)} |`)
 }
 return out.join('\n')
}

if(process.argv[1]?.endsWith('analyze-log.mjs')){
 if(!process.argv[2]){console.error('usage: node research/analyze-log.mjs prismlink-log.bin');process.exit(2)}
 console.log(report(parse(readFileSync(process.argv[2]))))
}
