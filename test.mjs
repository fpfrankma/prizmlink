// Dependency-free Node 22 harness. Mock only DOM, file selection and canvas display.
import {readFileSync} from 'node:fs';
import {strict as assert} from 'node:assert';
import {webcrypto} from 'node:crypto';
const script=readFileSync('index.html','utf8').split('<script>')[1].split('</script>')[0];
const elements={},ctx={
  fillRect(){},createImageData(w,h){return {data:new Uint8ClampedArray(w*h*4)}},
  putImageData(img){ctx.pixels=img.data}
};
const document={body:{classList:{remove(){}}},addEventListener(){},createElement:()=>({getContext:()=>ctx}),
 getElementById:id=>elements[id]??={value:1,getContext:()=>ctx,classList:{toggle(){}}}};
const run=new Function('document','location','matchMedia','crypto','assert',script+'\nreturn ('+suite.toString()+')()');
await run(document,{},()=>({matches:false}),webcrypto,assert);
async function suite(){
 const large=!!process.env.LARGE;
 const wait=async ok=>{for(let i=0;i<3000&&!ok();i++)await new Promise(r=>setTimeout(r,10));assert(ok())};
 // Camera exposures: normal, dim, bright and uneven top to bottom. A fixed threshold of 128 fails the last three.
 const tones=[c=>c*.8+15,c=>c*.4+6,c=>c*.45+125,(c,y,h)=>c*(.3+.6*y/h)+12];
 for(let scale of large?[4]:process.env.SCALES?.split(',').map(Number)??[1,2,4]){
  $('mode').value=scale;$('repair').value=0;
  const input=bytes(large?155600000:2000000);
  for(let k=0;k<input.length;k+=65536)crypto.getRandomValues(input.subarray(k,k+65536));
  await prepare({size:input.length,name:'sample.bin',arrayBuffer:async()=>input.buffer});
  const tx=g,count=Math.ceil(blockCount/tx.rows),W=tx.W*2+20,H=tx.H*2+20,p=bytes(W*H*4);
  // Exact CRC-32: one flipped bit, in the data or in the CRC itself, is rejected rather than repaired.
  let record=bytes(tx.len),v=new DataView(record.buffer);
  v.setUint32(tx.len-4,crc(record,tx.len-4));assert(intact(record,v));
  record[7]^=16;assert(!intact(record,v));record[7]^=16;record[tx.len-1]^=1;assert(!intact(record,v));
  for(let y=0;y<tx.H*2;y++)for(let x=0;x<tx.W*2;x++)
   if((x<2*tx.m||x>=W-20-2*tx.m)&&(y<2*tx.m||y>=H-20-2*tx.m))p[((y+10)*W+x+10)*4+1]=220;
  // Show sender frame i to a camera at twice the size, then let the receiver scan it with its own grid.
  // Strips in rows listed in lost are blanked, as if glare or a refresh spoiled them.
  function shoot(i,round,tone=tones[0],lost=new Set()){
   const rx=g;g=tx;render(i,round);g=rx;
   for(let y=0;y<tx.h*2;y++)for(let x=0;x<tx.w*2;x++){
    let src=((y>>1)*tx.w+(x>>1))*4,dst=((y+10+tx.m*2)*W+x+10+tx.m*2)*4,gone=lost.has(y>>4);
    for(let j=0;j<3;j++)p[dst+j]=gone?0:tone(ctx.pixels[src+j],y,tx.h*2)
   }
   return scan(p,W,H)
  }
  const frames=()=>Math.ceil((blockCount+repairs)/tx.rows);
  const idle=()=>wait(()=>state.done||!state.queue.size&&!state.timer&&!state.checking);
  const send=(i,round,tone)=>assert.equal(shoot(i,round,tone),tx.rows);
  const sweep=(round,skip=()=>false)=>{for(let i=0;i<count;i++)if(!skip(i))send(i,round,tones[i%4])};
  const saved=async()=>{
   await wait(()=>$('save').href);
   const file=new Uint8Array(await (await fetch($('save').href)).arrayBuffer());
   assert.deepEqual(file,input);return file
  };
  const restart=()=>{reset();$('save').href=''};

  // Missing frames, out of order, under every exposure, then a second pass fills the gaps.
  for(let i=count-1;i>=0;i--)if(i%7)send(i,0,tones[i%4]);
  assert(state.count<blockCount);
  let before=state.count;send(1,0);assert.equal(state.count,before);
  sweep(1,large?i=>i%7!==0&&(i+1)%7!==0&&i!==count-1:undefined);
  assert.equal(state.count,blockCount);
  const file=await saved();assert(!state.mismatch);const direct=state.sums.slice();
  console.log(tx.w,'PASS',state.count,'strips',file.length,'bytes');restart();

  // Repair strips. Losing one frame in seven, one pass with 25% repairs delivers the file;
  // without repairs a second pass is needed.
  $('repair').value=.25;size();
  let t0=performance.now();
  for(let i=0;i<frames();i++)if(i%7!==3)send(i,0);
  const sent=performance.now()-t0;t0=performance.now();
  await saved();assert(state.rebuilt>0);
  // Rebuilt strips carry the CRC of the real strip, so direct reads can confirm them later.
  assert(state.sums.every((x,i)=>x===direct[i]),'rebuilt strip CRC differs');
  console.log(tx.w,'PASS one pass, 1 frame in 7 lost:',state.rebuilt,'strips rebuilt,',frames(),'frames per pass,',
   'send',(sent/1000).toFixed(1)+'s, rebuild+verify',((performance.now()-t0)/1000).toFixed(1)+'s');
  restart();$('repair').value=0;size();
  if(large)continue;

  // A damaged strip whose CRC matched by chance, carrying wrong data for strip k.
  // k sits mid-file, away from the strips the last frame of a pass repeats.
  const junk=bytes(tx.cap).fill(7),bad=0xdeadbeef,k=blockCount>>1,fk=Math.floor(k/tx.rows);
  // Strip 0 must begin with the transfer ID, so a bad strip 0 cannot even start a transfer.
  accept(tag,source.length,0,junk,bad,tx);assert(state===null,'a bad strip 0 started a transfer');
  // Arriving first: the real strip disagrees with it and replaces it before the file completes.
  accept(tag,source.length,k,junk,bad,tx);sweep(0);await saved();assert(!state.mismatch);restart();
  // Replacing the only good read just before the file completes: SHA-256 fails, scanning goes on,
  // and the next pass replaces the strip and verifies the file.
  for(let i=0;i<count-1;i++)send(i,0);
  accept(tag,source.length,k,junk,bad,tx);send(count-1,0);
  await wait(()=>state.mismatch&&!state.checking);assert.equal($('save').hidden,true);
  sweep(1);await saved();assert(state.mismatch);restart();
  // Once two reads agree, a disagreeing read is ignored.
  send(fk,0);send(fk,0);before=state.gen;
  accept(tag,source.length,k,junk,bad,tx);assert.equal(state.hits[k],2);assert.equal(state.gen,before);assert.notEqual(state.sums[k],bad);
  sweep(0);await saved();assert(!state.mismatch);restart();

  // Strips of a different file are refused and reported.
  send(0,0);for(let i=0;i<3*tx.rows;i++)accept(tag^1,source.length,5,junk,bad,tx);
  assert.match($('status').textContent,/different file/);
  send(1,0);assert.doesNotMatch($('status').textContent,/different file/);restart();

  // The phone starts on another grid and switches to the Mac's.
  g=grid(scale===1?4:1);
  for(let i=0;i<4&&!state;i++)shoot(i,0);
  assert(state);assert.equal(g.s,scale);assert.equal(+$('mode').value,scale);
  sweep(0);await saved();restart();

  // Green decoys inside the data, as white cells under a green cast can look: a filled square the size
  // of a marker, and a plus wider than a marker. The real corner markers must still be chosen.
  shoot(0,0);restart();
  const M=2*tx.m,paint=(x0,y0,w,h)=>{for(let y=y0;y<y0+h;y++)for(let x=x0;x<x0+w;x++){let i=(y*W+x)*4;p[i]=p[i+2]=0;p[i+1]=220}};
  paint(Math.floor(W*.55),Math.floor(H*.55),M,M);
  const px=Math.floor(W*.65),py=Math.floor(H*.2);
  paint(px-M*.75|0,py-M/8|0,M*1.5|0,M/4|0);paint(px-M/8|0,py-M*.75|0,M/4|0,M*1.5|0);
  const corners=markers(p,W,H).map(c=>[c.x,c.y]),near=2*tx.W+10-tx.m,far=2*tx.H+10-tx.m;
  assert.deepEqual(corners,[[10+tx.m,10+tx.m],[near,10+tx.m],[10+tx.m,far],[near,far]]);
  console.log(tx.w,'PASS recovery, conflicts, foreign file, grid detection, marker decoys');

  for(let a=1;a<256;a++)assert.equal(MUL[a<<8|inv(a)],1);
  // A repair strip of a reserved scheme is refused, even as the first strip seen.
  accept(tag,source.length,0x81000000,junk,bad,tx);assert(state===null,'reserved scheme accepted');
  // Losing 30% of strips at random, 50% repairs deliver within two passes. Without repairs, seeing
  // every strip at least once takes about eight passes at this loss.
  $('repair').value=.5;size();
  let seed=12345,passes=0;const rand=()=>(seed=Math.imul(seed,1103515245)+12345>>>0)/2**32;
  for(;passes<2&&!$('save').href;passes++){
   for(let i=0;i<frames();i++){
    const lost=new Set();for(let r=0;r<tx.rows;r++)if(rand()<.3)lost.add(r);
    assert.equal(shoot(i,passes,undefined,lost),tx.rows-lost.size)
   }
   await idle()
  }
  await saved();console.log(tx.w,'PASS 30% strip loss, 50% repairs:',passes,'passes,',state.rebuilt,'strips rebuilt');restart();
  // A damaged repair strip whose CRC matched by chance rebuilds wrong strips. SHA-256 catches them,
  // and direct reads in the next pass replace them.
  $('repair').value=.25;size();
  accept(tag,source.length,0x80000000,junk,bad,tx);
  for(let i=0;i<frames();i++)if(i%7!==3)send(i,0);
  await wait(()=>state.mismatch&&!state.checking);assert(state.rebuilt>0);assert.equal($('save').hidden,true);
  for(let i=0;i<frames();i++)send(i,1);
  await saved();restart();$('repair').value=0;size();
  console.log(tx.w,'PASS reserved scheme, random loss, damaged repair strip')
 }
}
