"""Run with Python Playwright and Chrome or Chromium."""
from playwright.sync_api import sync_playwright
from pathlib import Path
from shutil import which
import hashlib
# Show the sender canvas to a simulated camera at four times the size and decode it.
SEND="""()=>{
  let canvas=document.createElement('canvas'),cx=canvas.getContext('2d',{willReadFrequently:true});
  let W=canvas.width=g.W*4+60,H=canvas.height=g.H*4+60;
  window.send=(i,r)=>{
    render(i,r);cx.imageSmoothingEnabled=false;
    cx.drawImage(cv,30,30,W-60,H-60);
    let data=cx.getImageData(0,0,W,H).data,[k,o]=i%2?[.4,6]:[.8,15];
    // Odd frames are dim enough that a fixed threshold of 128 reads nothing.
    for(let j=0;j<data.length;j+=4){
      data[j]=data[j]*k+o;data[j+2]=data[j+2]*(k+.05)+o+5
    }
    let valid=decode(data,W,H,accept);
    if(valid!==g.rows)throw Error('frame '+i+': '+valid+' of '+g.rows+' strips');
    record(valid,1,0);
    return valid
  };
  window.verified=()=>new Promise((ok,fail)=>{
    let n=0,t=setInterval(()=>{if(!$('save').hidden){clearInterval(t);ok()}else if(++n>1500){clearInterval(t);fail(Error('not verified'))}},20)
  })
}"""
def download(page,expected):
    page.click('#rx')
    with page.expect_download(timeout=5000) as event:
        page.click('#save',timeout=5000)
    assert hashlib.sha256(event.value.path().read_bytes()).hexdigest()==expected
    # The diagnostics log downloads too, and starts with its magic number and a JSON header.
    with page.expect_download(timeout=5000) as event:
        page.click('#savelog',timeout=5000)
    log=event.value.path().read_bytes()
    assert log[:4]==b'PRLG' and b'"format":"prismlink-log 1"' in log[:400],log[:64]
    page.click('#clear')
    page.click('#tx')
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=which('chromium') or which('google-chrome'))
    page=browser.new_page()
    page.on('pageerror', lambda e: print('ERROR',e))
    page.goto(Path('index.html').resolve().as_uri())
    for scale in [1,2,4]:
        page.select_option('#mode',str(scale))
        page.select_option('#repair','0')
        page.click('#sample')
        page.wait_for_selector('#play:enabled')
        expected=page.inner_text('#info').split()[-1]
        page.evaluate(SEND)
        print(scale,page.evaluate("""()=>{
          let record=bytes(g.len),v=new DataView(record.buffer);
          v.setUint32(g.len-4,crc(record,g.len-4));
          if(!intact(record,v))throw Error('clean strip rejected');
          record[7]^=16;if(intact(record,v))throw Error('flipped bit accepted');
          let count=frameCount;
          for(let i=count-1;i>=0;i--)if(i%7)send(i,0);
          if(state.count===blockCount)throw Error('unexpected completion');
          send(1,0);
          for(let i=0;i<count;i++)send(i,1);
          return [state.count,blockCount]
        }"""))
        download(page,expected)
        # With 25% repair strips, one pass that loses every seventh frame still delivers the file.
        page.select_option('#repair','0.25')
        print(scale,'repair',page.evaluate("""async()=>{
          let count=frameCount;
          for(let i=0;i<count;i++)if(i%7!==3)send(i,0);
          await verified();
          return [state.rebuilt,'rebuilt']
        }"""))
        download(page,expected)
    browser.close()
