// Makes a diagnostics log from simulated camera frames, to check analyze-log.mjs against known faults.
//
//   node research/synthetic-log.mjs out.bin [grid 1|2|4] [repair share] [bytes] [v1]
//
// With v1, the simulated Mac shows strips in the order of 0f04834 and earlier.
// Faults: strip row 3 dead, every 7th display frame missed, every 10th camera frame torn between two
// display frames at the screen's middle, one camera frame in 40 skipped while reading.
import {readFileSync,writeFileSync} from 'node:fs';
import {webcrypto} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {v1,shape} from './layout-lab.mjs';
const [out='synthetic-log.bin',gridArg='4',shareArg='.25',sizeArg='2000000',old]=process.argv.slice(2);
const script=readFileSync(fileURLToPath(new URL('../index.html',import.meta.url)),'utf8').split('<script>')[1].split('</script>')[0];
const el={},ctx={fillRect(){},createImageData(w,h){return {data:new Uint8ClampedArray(w*h*4)}},putImageData(img){ctx.pixels=img.data}};
const document={body:{classList:{remove(){}}},addEventListener(){},createElement:()=>({getContext:()=>ctx}),
 getElementById:id=>el[id]??={value:1,getContext:()=>ctx,classList:{toggle(){}}}};
const run=new Function('document','location','matchMedia','crypto','navigator','opts',script+'\nreturn ('+simulate.toString()+')(opts)');
const blob=await run(document,{},()=>({matches:false}),webcrypto,{userAgent:'synthetic'},{grid:+gridArg,share:+shareArg,size:+sizeArg,v1:old==='v1'?v1:null,shape});
writeFileSync(out,new Uint8Array(await blob.arrayBuffer()));
console.log('wrote',out);

async function simulate({grid:scale,share,size:bytesOut,v1,shape}){
 $('mode').value=scale;$('repair').value=share;
 const input=bytes(bytesOut);for(let k=0;k<input.length;k+=65536)crypto.getRandomValues(input.subarray(k,k+65536));
 await prepare({size:input.length,name:'synthetic.bin',arrayBuffer:async()=>input.buffer});
 if(v1){const S=shape(blockCount,share,g.rows);frameCount=S.F;layout=(N,n,R,p)=>Uint32Array.from(v1(S,p));order=null}
 const tx=g,W=tx.W*2+20,H=tx.H*2+20,p=bytes(W*H*4),half=tx.h;
 for(let y=0;y<tx.H*2;y++)for(let x=0;x<tx.W*2;x++)if((x<2*tx.m||x>=W-20-2*tx.m)&&(y<2*tx.m||y>=H-20-2*tx.m))p[((y+10)*W+x+10)*4+1]=220;
 // Draw display frame A; with tear, rows above the middle already show frame A+1.
 const draw=(A,tear)=>{
  const at=B=>[Math.floor(B/frameCount),B%frameCount];
  render(...at(A).reverse());const lower=ctx.pixels.slice();
  if(tear)render(...at(A+1).reverse());
  for(let y=0;y<tx.h*2;y++)for(let x=0;x<tx.w*2;x++){
   const src=((y>>1)*tx.w+(x>>1))*4,dst=((y+10+tx.m*2)*W+x+10+tx.m*2)*4,from=tear&&y<half?ctx.pixels:lower,dead=(y>>4)===2;
   for(let j=0;j<3;j++)p[dst+j]=dead?0:from[src+j]*.8+15
  }
 };
 let shot=0;
 for(let A=0;A<3*frameCount&&!state?.done;A++){
  if(A%7===3)continue;
  draw(A,++shot%10===0);
  const t0=performance.now(),result=scan(p,W,H);
  record(result,Math.round(performance.now()-t0),shot%40===0?1:0);
  if(A%50===0)await new Promise(r=>setTimeout(r,0))
 }
 return logFile()
}
