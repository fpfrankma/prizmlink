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
 // Every pass shows every source strip exactly once and each group's repairs once, at sizes from one
 // strip up, with groups that do and do not line up with the rows. Only the last frame may repeat strips.
 for(const R of [12,24,48])for(const N of [1,2,5,127,128,129,1583,3*128*R,3*128*R+1,20000])for(const share of [0,.25,1])for(let pass=0;pass<4;pass++){
  const n=perGroup(N,share),G=groupsFor(N),out=layout(N,n,R,pass,share>0),slots=n*G,src=new Set(),reps=new Set();
  assert.equal(out.length,Math.ceil(slots/R)*R);
  for(const k of out)if(k>=0x80000000){assert(share>0);assert.equal(k>>>24,0x80);reps.add(k)}else{assert(k<N);src.add(k)}
  assert.equal(src.size,N,N+' strips, '+src.size+' shown');
  // Each group gets n strips in all: its sources and n minus that many repairs.
  const per=new Int32Array(G);for(const k of reps)per[(k-0x80000000)%G]++;
  if(share)for(let gi=0;gi<G;gi++)assert.equal(per[gi],n-groupSize(N,G,gi));
  // Repairs of one pass are new: none repeats a number from another pass.
  assert.equal(reps.size,share?slots-N:0);
  if(share&&pass)for(const k of layout(N,n,R,pass-1,true))assert(!reps.has(k)||k<0x80000000,'repair reused')
 }
 console.log('PASS every pass shows every strip once');
 for(let scale of large?[4]:process.env.SCALES?.split(',').map(Number)??[1,2,4]){
  $('mode').value=scale;$('repair').value=0;
  const input=bytes(large?155600000:2000000);
  for(let k=0;k<input.length;k+=65536)crypto.getRandomValues(input.subarray(k,k+65536));
  await prepare({size:input.length,name:'sample.bin',arrayBuffer:async()=>input.buffer});
  const tx=g,count=frameCount,W=tx.W*2+20,H=tx.H*2+20,p=bytes(W*H*4);
  // Exact CRC-32: one flipped bit, in the data or in the CRC itself, is rejected rather than repaired.
  let one=bytes(tx.len),v=new DataView(one.buffer);
  v.setUint32(tx.len-4,crc(one,tx.len-4));assert(intact(one,v));
  one[7]^=16;assert(!intact(one,v));one[7]^=16;one[tx.len-1]^=1;assert(!intact(one,v));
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
  const frames=()=>frameCount;
  // The frame of a pass that shows strip k, and whether that frame is the only place it appears.
  const shows=(k,round=0)=>layout(blockCount,each,tx.rows,round,repairs>0).reduce((a,id,j)=>id===k?[...a,Math.floor(j/tx.rows)]:a,[]);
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
  for(let i=count-1;i>=0;i--)if(i%7||large&&i%700)send(i,0,tones[i%4]);
  assert(state.count<blockCount);
  let before=state.count;send(1,0);assert.equal(state.count,before);
  if(large){for(let i=0;i<count;i+=700)send(i,0)}else sweep(1);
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
  // k is a strip shown once per pass, and not in the pass's last frame.
  const junk=bytes(tx.cap).fill(7),bad=0xdeadbeef;
  let k=blockCount>>1;while(shows(k).length!==1||shows(k)[0]===count-1)k++;
  const fk=shows(k)[0];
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

  // Diagnostics. Frames 0-5 with the third strip row dead, frame 6 without markers. The log keeps the
  // rows read and the strips' numbers in screen order, and the row bar names the dead row.
  restart();shoot(0,0);restart();
  const dead=new Set([2]),order0=layout(blockCount,each,tx.rows,0,false);
  for(let i=0;i<6;i++){assert.equal(shoot(i,0,undefined,dead),tx.rows-1);record(tx.rows-1,5,i===3?2:0)}
  const keep=p.slice();p.fill(0);assert.equal(scan(p,W,H),-1);record(-1,4,0);p.set(keep);
  const blob=logFile(),raw=new Uint8Array(await blob.arrayBuffer()),u32=new Uint32Array(raw.buffer);
  assert.equal(u32[0],0x474c5250);
  const info=JSON.parse(new TextDecoder().decode(raw.subarray(8,8+u32[1]))),words=new Uint32Array(raw.buffer,8+u32[1]+(4-u32[1]%4)%4);
  assert.equal(info.rows,tx.rows);assert.equal(info.total,source.length);assert.equal(info.strips,blockCount);
  let at=0;
  for(let i=0;i<6;i++){
   const t=words[at++],head=words[at++],n=head>>>18,mask=[words[at++],words[at++]];
   assert.equal(head&3,2);assert.equal(head>>10&255,i===3?2:0);assert.equal(n,tx.rows-1);
   const rowsRead=[];for(let r=0;r<tx.rows;r++)if(mask[r>>5]>>>(r&31)&1)rowsRead.push(r);
   assert.deepEqual(rowsRead,[...Array(tx.rows).keys()].filter(r=>r!==2));
   for(const r of rowsRead)assert.equal(words[at++],order0[i*tx.rows+r])
  }
  assert.equal(words[at+1]&3,0);assert.equal(at+2,words.length);
  health();assert.match($('health').textContent,/^Rows 3 of/);
  // Pacing: 60 camera frames a second, each display frame seen twice, then every one new.
  const twice=Array.from({length:60},(_,i)=>[i*1000/60,i%2]),once=twice.map(([t])=>[t,1]);
  assert.match(pace(twice),/^Seeing 30 new display frames\/s; compare/);assert.doesNotMatch(pace(twice),/lower|higher/);
  assert.match(pace(once),/lower Frames\/s/);assert.match(pace(twice.map(([t],i)=>[t,i%3===0?1:0])),/higher Frames\/s/);
  assert.equal(pace(twice.slice(0,10)),'');
  // Time left: 1,000 strips still needed, falling by 100 a second.
  const fake={groups:1,blocks:1000,known:new Uint32Array([0]),rep:[null]};
  for(let i=0;i<8;i++){fake.known[0]=i*25;remaining(fake,i*250)}
  fake.known[0]=200;assert.equal(remaining(fake,2000),' · about 8 s left');
  fake.known[0]=1000;assert.equal(remaining(fake,2250),'');
  restart();assert.equal(log.n,0);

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
