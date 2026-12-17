// Dependency-free Node 22 harness. Mock only DOM, file selection and canvas display.
import {readFileSync} from 'node:fs';
import {strict as assert} from 'node:assert';
import {webcrypto} from 'node:crypto';
const script=readFileSync('index.html','utf8').split('<script>')[1].split('</script>')[0];
const elements={},ctx={
  fillRect(){},createImageData(w,h){return {data:new Uint8ClampedArray(w*h*4)}},
  putImageData(img){ctx.pixels=img.data}
};
const document={body:{classList:{remove(){}}},createElement:()=>({getContext:()=>ctx}),
 getElementById:id=>elements[id]??={value:1,getContext:()=>ctx,classList:{toggle(){}}}};
const run=new Function('document','location','matchMedia','crypto','assert',script+'\nreturn ('+suite.toString()+')()');
await run(document,{},()=>({matches:false}),webcrypto,assert);
async function suite(){
 for(let scale of (process.env.LARGE ? [4] : [1,2,4])){
  $('mode').value=scale;
  const input=bytes(process.env.LARGE ? 155600000 : 2000000);
  for(let k=0;k<input.length;k+=65536)crypto.getRandomValues(input.subarray(k,k+65536));
  await prepare({size:input.length,name:'sample.bin',arrayBuffer:async()=>input.buffer});
  let record=bytes(g.len),v=new DataView(record.buffer);
  v.setUint32(g.len-4,crc(record,g.len-4));record[7]^=16;
  assert(repair(record,v));assert.equal(record[7],0);record[2]^=3;assert(!repair(record,v));
  let W=g.W*2+20,H=g.H*2+20,p=bytes(W*H*4);
  for(let y=0;y<g.H*2;y++)for(let x=0;x<g.W*2;x++)
   if((x<2*g.m||x>=W-20-2*g.m)&&(y<2*g.m||y>=H-20-2*g.m))p[((y+10)*W+x+10)*4+1]=220;
  function send(i,round){
   render(i,round);
   for(let y=0;y<g.h*2;y++)for(let x=0;x<g.w*2;x++){
    let src=((y>>1)*g.w+(x>>1))*4,dst=((y+10+g.m*2)*W+x+10+g.m*2)*4;
    for(let j=0;j<3;j++)p[dst+j]=ctx.pixels[src+j]*.8+15
   }
   assert.equal(decode(p,W,H,accept),g.rows)
  }
  let count=Math.ceil(blockCount/g.rows);
  for(let i=count-1;i>=0;i--)if(i%7)send(i,0);
  assert(state.count<blockCount);
  let before=state.count;send(1,0);assert.equal(state.count,before);
  for(let i=0;i<count;i++){if(process.env.LARGE && i%7!==0 && (i+1)%7!==0 && i!==count-1)continue;send(i,1)}
  assert.equal(state.count,blockCount);assert.deepEqual(state.data.subarray(160),input);
  for(let i=0;i<2000&&!$('save').href;i++)await new Promise(r=>setTimeout(r,10));
  assert($('save').href);
  let file=new Uint8Array(await (await fetch($('save').href)).arrayBuffer());
  assert.deepEqual(file,input);console.log(g.w,'PASS',state.count,'strips',file.length,'bytes');
  reset();$('save').href=''
 }
}
