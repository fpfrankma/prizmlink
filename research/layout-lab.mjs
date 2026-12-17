// PrismLink layout lab: scores strip orders against screen and camera faults.
//
//   node research/layout-lab.mjs            full run, a few minutes
//   node research/layout-lab.mjs --quick    fewer file sizes
//
// A pass shows every source strip once plus fresh repair strips, F frames of R strip rows each. A group
// (about 128 source strips) is rebuilt once the strips received from it, sources and repairs alike,
// reach its source count. The receiver reads a strip's number from its header, so the order of strips
// on screen is the sender's free choice.
//
// "lattice" is the order index.html uses, loaded from that file, so the lab scores the code that ships.
// The others are baselines kept here: v1 (shipped in 0f04834), skew, shuffle and jittered.
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
const REPAIR=0x80000000,root=fileURLToPath(new URL('..',import.meta.url));
export function sender(file=root+'index.html'){
 const script=readFileSync(file,'utf8').split('<script>')[1].split('</script>')[0];
 const ctx={fillRect(){},createImageData(){return{data:[]}},putImageData(){}},el={};
 const document={body:{classList:{remove(){}}},addEventListener(){},createElement:()=>({getContext:()=>ctx}),
  getElementById:id=>el[id]??={value:1,getContext:()=>ctx,classList:{toggle(){}}}};
 return new Function('document','location','matchMedia',script+'\nreturn {layout,tune,perGroup,groupsFor,groupSize}')(document,{},()=>({matches:false}))
}
const {layout,tune,perGroup,groupsFor,groupSize}=sender();
export {layout,tune,perGroup,groupsFor,groupSize};
// Slots of a pass and repairs per pass, as index.html sizes them.
export function shape(N,share,R){const F=Math.ceil((N+Math.ceil(N*share))/R),Rp=share?F*R-N:0;return {N,share,R,Rp,L:N+Rp,G:groupsFor(N),F}}

// Baseline "v1", shipped in 0f04834: sources in file order with repairs spread evenly between them,
// every pass rotated by seven slots.
export function v1(S,p){
 const N=S.N,Rp=Math.ceil(N*S.share),L=N+Rp,out=new Float64Array(S.F*S.R);
 for(let j=0;j<out.length;j++){const q=(j+p*7)%L,before=Math.floor(q*Rp/L);
  out[j]=Math.floor((q+1)*Rp/L)>before?REPAIR+((p*Rp+before)&0xffffff):q-before}
 return out
}
// Baseline: v1 with the rows of each frame rotated by seven more than the frame before.
export function skew(S,p){const {R,F}=S,base=v1(S,p),out=new Float64Array(F*R);
 for(let f=0;f<F;f++)for(let r=0;r<R;r++)out[f*R+r]=base[f*R+(r+7*f+19*p)%R];return out}
// Baseline: a new pseudo-random order of the whole pass, every pass.
export function shuffle(S,p){const out=v1(S,p);let x=(1000+p)>>>0;
 for(let i=out.length-1;i>0;i--){x=(Math.imul(x,1103515245)+12345)>>>0;const j=Math.floor(x/4294967296*(i+1));[out[i],out[j]]=[out[j],out[i]]}return out}
// Baseline: balanced rows, and for time a pseudo-random moment inside each strip's own share of the pass.
// Strips are then ranked within each row. Immune to any fixed rhythm, but only on average.
function noise(gi,t,p){
 let x=Math.imul(gi+1,0x9e3779b1)^Math.imul(t+1,0x85ebca6b)^Math.imul(p+1,0xc2b2ae35);
 x^=x>>>16;x=Math.imul(x,0x7feb352d);x^=x>>>15;x=Math.imul(x,0x846ca68b);x^=x>>>16;return (x>>>0)/4294967296
}
const gcd=(a,b)=>b?gcd(b,a%b):a,stride=(R,x)=>{for(let d=0;;d++)for(const y of [Math.round(R*x)+d,Math.round(R*x)-d])if(y>0&&y<R&&gcd(y,R)===1)return y};
export function jittered(S,p){
 const {N,Rp,R,G,L,F}=S,a=stride(R,.618),c=stride(R,.382);
 const from=new Uint32Array(G+1),list=new Uint32Array(Rp),num=u=>(p*Rp+u)%16777216;
 for(let u=0;u<Rp;u++)from[num(u)%G+1]++;
 for(let i=0;i<G;i++)from[i+1]+=from[i];
 for(let u=0,at=from.slice();u<Rp;u++){const e=num(u);list[at[e%G]++]=e}
 const keys=new Float64Array(L),ids=new Float64Array(L);
 for(let gi=0,x=0,extra=0;gi<G;gi++){
  const K=groupSize(N,G,gi),r=from[gi+1]-from[gi],n=K+r,b=a*extra+c*p;extra=(extra+n)%R;
  for(let t=0,src=0,q=from[gi];t<n;t++,x++){
   ids[x]=Math.floor((t+1)*r/n)>Math.floor(t*r/n)?REPAIR+list[q++]:gi+G*src++;
   keys[x]=(((a*t+b)%R)*67108864+Math.floor((((t+noise(gi,t,p))/n+p*.6180339887)%1)*67108864))*2097152+x
  }
 }
 keys.sort();
 const out=new Float64Array(F*R).fill(-1);
 for(let i=0,row=-1,f=0;i<L;i++){const v=keys[i],at=Math.floor(v/140737488355328);if(at!==row){row=at;f=0}out[f++*R+row]=ids[v%2097152]}
 for(let j=0;j<out.length;j++)if(out[j]<0)out[j]=ids[j%L];
 return out
}
// The order index.html uses.
export const lattice=(S,p)=>layout(S.N,perGroup(S.N,S.share),S.R,p,S.share>0);
export const LAYOUTS={v1,skew,shuffle,jittered,lattice};
export const groupOf=(S,id)=>id>=REPAIR?(id-REPAIR)%S.G:id%S.G;

// One pass in isolation: for each kind of fault, the groups that some fault of that kind leaves short,
// and the smallest margin (strips a group could still lose). The fault is chosen against each group.
export function guarantees(S,out){
 const {R,G,N}=S,F=out.length/R,n=new Int32Array(G),need=new Int32Array(G),seen=new Uint8Array(N);
 for(let g=0;g<G;g++)need[g]=groupSize(N,G,g);
 const rows=new Uint16Array(G*R),frames=Array.from({length:G},()=>[]),P12=12,cls=new Uint16Array(G*P12*R),mark=new Uint8Array(out.length);
 for(let j=0;j<out.length;j++){const id=out[j];if(id<REPAIR){if(seen[id]){mark[j]=1;continue}seen[id]=1}
  const g=groupOf(S,id),f=Math.floor(j/R);n[g]++;rows[g*R+j%R]++;frames[g].push(f);cls[(g*P12+f%P12)*R+j%R]++}
 const res={},tally=(name,loss)=>{let fail=0,margin=Infinity;for(let g=0;g<G;g++){const m=n[g]-need[g]-loss(g);if(m<0)fail++;margin=Math.min(margin,m)}res[name]={fail,margin}};
 const top=(v,k)=>{v.sort((x,y)=>y-x);let s=0;for(let i=0;i<k;i++)s+=v[i];return s},bands=Math.max(1,R/12);
 tally('one band',g=>top([...rows.subarray(g*R,g*R+R)],1));
 tally(bands+' bands',g=>top([...rows.subarray(g*R,g*R+R)],bands));
 const worst=new Int32Array(G);
 for(let P=6;P<=30;P++){const c=new Uint16Array(G*P);for(let g=0;g<G;g++)for(const f of frames[g])c[g*P+f%P]++;
  for(let g=0;g<G;g++)for(let ph=0;ph<P;ph++)worst[g]=Math.max(worst[g],c[g*P+ph])}
 tally('every Pth frame, P 6-30',g=>worst[g]);
 const W=Math.max(1,Math.floor(F*.15));
 tally('15% of frames in a row',g=>{const fr=frames[g].sort((x,y)=>x-y);let best=0;for(let i=0,k=0;i<fr.length;i++){while(fr[i]-fr[k]>=W)k++;best=Math.max(best,i-k+1)}return best});
 tally(bands+' bands + every 12th frame',g=>{let w=0;for(let ph=0;ph<P12;ph++){const b=(g*P12+ph)*R;let c=0;const v=[];
  for(let r=0;r<R;r++){c+=cls[b+r];v.push(rows[g*R+r]-cls[b+r])}w=Math.max(w,c+top(v,bands))}return w});
 // Not among the faults the strides are tuned on: bands with rhythms from every 13th to every 30th frame.
 const combo=new Int32Array(G);
 for(const P of [13,14,17,19,23,30]){const c=new Uint16Array(G*P*R);
  for(let j=0;j<out.length;j++){const id=out[j];if(id<REPAIR&&mark[j])continue;c[(groupOf(S,id)*P+Math.floor(j/R)%P)*R+j%R]++}
  for(let g=0;g<G;g++)for(let ph=0;ph<P;ph++){const b=(g*P+ph)*R;let k=0;const v=[];for(let r=0;r<R;r++){k+=c[b+r];v.push(rows[g*R+r]-c[b+r])}combo[g]=Math.max(combo[g],k+top(v,bands))}}
 tally(bands+' bands + every 13th to 30th frame',g=>combo[g]);
 return res
}
// Frames until the file is complete when a fault keeps going. lost(A,r,f): A counts frames from the start
// of the transfer, f within the pass. Sources count once; repairs differ every pass.
export function finish(S,passes,lost){
 const {R,G,N}=S,F=passes[0].length/R,def=new Int32Array(G),seen=new Uint8Array(N),reps=new Set();let left=G;
 for(let g=0;g<G;g++)def[g]=groupSize(N,G,g);
 for(let p=0;p<passes.length;p++){const out=passes[p];
  for(let j=0;j<out.length;j++){const f=Math.floor(j/R);if(lost(p*F+f,j%R,f))continue;const id=out[j];
   if(id<REPAIR){if(seen[id])continue;seen[id]=1}else if(S.share){if(reps.has(id))continue;reps.add(id)}else continue;
   if(def[groupOf(S,id)]--===1&&--left===0)return (p*F+f+1)/(N/R)}}
 return Infinity
}
// Faults that persist through the whole transfer. Each entry: name, share of slots lost, list of faults.
export function faults(S,F){
 const {R}=S,w=Math.max(1,R/12),mod=(x,m)=>((x%m)+m)%m,list=[];
 const band=(r0,k)=>(A,r)=>mod(r-r0,R)<k;
 const drift=(v,k,r0)=>(A,r)=>mod(r-Math.floor(r0+v*A),R)<k;
 const every=(P,ph)=>A=>A%P===ph;
 const div=[];for(let P=2;P<=60;P++)if(F%P===0)div.push(P);
 list.push(['none',0,[()=>false]]);
 list.push(['one dead band',1/R,[0,Math.floor(R/2),R-1].map(r=>band(r,1))]);
 if(w>1)list.push([w+' dead bands (R = '+R+')',w/R,[1,Math.floor(R/3)].map(r=>band(r,w))]);
 // A tear line between two frames, moving at v rows per frame. Whole-number speeds and simple shares of
 // the screen are the ones a regular order can line up with.
 list.push(['band drifting slowly',w/R,[.004,.013,.05,.11,-.3].map((v,i)=>drift(v,w,i*5))]);
 list.push(['band drifting fast',w/R,[.618,1,1.45,-.8,2.4,3.7,5,7,-7,R/3,R/2+.02].map((v,i)=>drift(v,w,i*5))]);
 list.push(['every 12th or 25th frame',1/12,[every(12,5),every(25,3)]]);
 list.push(['every 5th frame',1/5,[every(5,0),every(5,3)]]);
 list.push(['every 2nd or 3rd frame',1/2,[every(2,0),every(2,1),every(3,1)]]);
 if(div.length)list.push(['every Pth frame, P divides the pass',1/div[div.length-1],[...new Set([div[0],div[div.length>>1],div[div.length-1]])].flatMap(P=>[every(P,0),every(P,P>>1)])]);
 list.push(['same 15% of every pass',.15,[.1,.5,.8].map(x=>(A,r,f)=>f>=Math.floor(x*F)&&f<Math.floor(x*F)+Math.ceil(.15*F))]);
 list.push(['20 frames in every 150',20/150,[A=>A%150<20,A=>(A+70)%150<20]]);
 let x=99;const rnd=q=>()=>(x=(Math.imul(x,1103515245)+12345)>>>0)<q*4294967296;
 list.push(['10% of strips at random',.1,[rnd(.1)]]);list.push(['30% of strips at random',.3,[rnd(.3)]]);
 list.push([(w>1?w+' bands (R = '+R+')':'one band (R = 12)')+' + every 12th frame',w/R+1/12,[0,7].map(ph=>(A,r)=>mod(r-2,R)<w||A%12===ph)]);
 return list
}
export function sizes(quick){
 const caps={12:304,24:624,48:1264},out=[],per=quick?4:10;
 for(const R of [12,24,48]){
  for(let i=0;i<per;i++)out.push([Math.round(Math.exp(Math.log(700)+(Math.log(Math.min(155.6e6/caps[R],130000))-Math.log(700))*i/(per-1)))+i*7,R]);
  // Sizes where the old order lines groups up with rows, and passes with many small divisors.
  for(const t of quick?[5]:[1,5,20])out.push([128*R*t,R]);
  out.push([R*240*4/5,R])
 }
 return out
}
const main=process.argv[1]&&fileURLToPath(import.meta.url).toLowerCase()===process.argv[1].replace(/\//g,'\\').toLowerCase()||process.argv[1]?.endsWith('layout-lab.mjs');
if(main){
 const quick=process.argv.includes('--quick'),names=Object.keys(LAYOUTS),PASSES=8,t0=performance.now();
 const S0=shape(122880,.25,48);
 console.log(`\n## One pass, 155.3 MB on the 640 grid: ${S0.F} frames x ${S0.R} rows, ${S0.G} groups of 128 + 32 repairs\n`);
 console.log('Groups left short by the worst fault of each kind (of '+S0.G+'), and the smallest margin in strips.\n');
 const g0=names.map(n=>guarantees(S0,LAYOUTS[n](S0,0)));
 console.log('| Fault | '+names.join(' | ')+' |\n|---|'+names.map(()=>'---:|').join(''));
 for(const k of Object.keys(g0[0]))console.log(`| ${k} | `+g0.map(x=>x[k].fail?`${x[k].fail} short`:`0 (margin ${x[k].margin})`).join(' | ')+' |');
 const list=sizes(quick),acc={},short={};
 for(const [N,R] of list){const S=shape(N,.25,R);
  for(const name of names)for(const [k,v] of Object.entries(guarantees(S,LAYOUTS[name](S,0)))){
   const key=k.replace(/^\d+ bands/,'R/12 bands').replace('one band','one band'),a=(short[key]??={})[name]??={sizes:0,margin:Infinity};if(v.fail)a.sizes++;a.margin=Math.min(a.margin,v.margin)}
  for(const name of names){const passes=[];for(let p=0;p<PASSES;p++)passes.push(LAYOUTS[name](S,p));const fl=faults(S,passes[0].length/R);
   for(const [fname,,fs] of fl)for(const f of fs){const t=finish(S,passes,f),a=(acc[fname]??={})[name]??={sum:0,n:0,max:0,stall:0,where:''};
    if(t===Infinity)a.stall++;else{a.sum+=t;a.n++;if(t>a.max){a.max=t;a.where=`${N}/${R}`}}}}
  if(process.argv.includes('--picks')){const G=groupsFor(N),n=perGroup(N,.25),b=tune(G,R,n,n-Math.ceil(N/G));console.log(`N=${N} R=${R} G=${G} n=${n}: `+b.map(x=>`A=${x.A} V=${x.V} score ${x.score.toFixed(0)}`).join(' | '))}
 }
 console.log(`\n## One pass, ${list.length} file sizes on all three grids\n\nSizes where the worst fault of each kind leaves some group short, and the smallest margin seen (negative = strips short).\n`);
 console.log('| Fault | '+names.join(' | ')+' |\n|---|'+names.map(()=>'---:|').join(''));
 for(const [k,a] of Object.entries(short))console.log(`| ${k} | `+names.map(n=>`${a[n].sizes} (${a[n].margin})`).join(' | ')+' |');
 console.log(`\n## Time until the file is complete, fault lasting the whole transfer\n\n${list.length} file sizes on all three grids, 25% repair. Time is in units of the frames needed to show the file once without repair strips (1.00 = no overhead at all). Mean, then worst case; "stalled" = not complete after ${PASSES} passes.\n`);
 console.log('| Fault | '+names.join(' | ')+' |\n|---|'+names.map(()=>'---:|').join(''));
 for(const [fname,a] of Object.entries(acc))console.log(`| ${fname} | `+names.map(n=>{const x=a[n];return `${(x.sum/Math.max(1,x.n)).toFixed(2)} / ${x.max.toFixed(2)}`+(x.stall?` (${x.stall} stalled)`:'')+(process.argv.includes('--where')?' @'+x.where:'')}).join(' | ')+' |');
 console.log(`\n${((performance.now()-t0)/1000).toFixed(0)} s`)
}
