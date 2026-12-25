const { chromium } = require('playwright');
const { createServer } = require('node:http');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const key = 'jjun:sparta-display-next:device-pin:v1';
// Fictional credentials for an isolated test, never for production use.
const pinA = '41720396', pinB = '98261437', wrong = '73842061';
const root = process.cwd();
const server = createServer((req,res) => {
  const file = req.url === '/index-v6-backup.html' ? 'index-v6-backup.html' : req.url === '/shield-transparent.png' ? 'shield-transparent.png' : 'index.html';
  if (!['/','/index.html','/index-v6-backup.html','/shield-transparent.png'].includes(req.url)) {res.writeHead(404);res.end();return;}
  res.writeHead(200,{'Content-Type':file.endsWith('.png')?'image/png':'text/html; charset=utf-8'});
  res.end(fs.readFileSync(root+'/'+file));
});
(async () => {
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const origin='http://127.0.0.1:'+server.address().port;
  const browser=await chromium.launch({headless:true,args:['--autoplay-policy=no-user-gesture-required']});
  const done=[];
  try {
    const ctx=await browser.newContext({viewport:{width:1280,height:900}});
    await ctx.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort());
    const page=await ctx.newPage();
    async function expectText(selector,fragment) {await page.locator(selector).filter({hasText:fragment}).waitFor({timeout:15000});}
    async function go(path='/index.html'){await page.goto(origin+path);await page.locator('#adminBtn').waitFor();}
    async function clickAdmin(p=page){
      const btn=p.locator('#adminBtn');
      try{await btn.click({timeout:2500});}catch(err){const gate=p.locator('#audioGateBtn');if(await gate.isVisible())await gate.click();await btn.click();}
      await p.locator('#unlockModal.show').waitFor();
    }
    async function submit(cur,next,confirm){
      if(cur!==undefined)await page.locator('#pwInput').fill(cur);
      if(next!==undefined)await page.locator('#newPinInput').fill(next);
      if(confirm!==undefined)await page.locator('#confirmPinInput').fill(confirm);
      await page.locator('#pwOk').click();
      await page.waitForFunction(()=>!document.getElementById('pwOk').disabled,{timeout:15000});
    }
    const open=()=>page.locator('#settingsPanel.open').waitFor({timeout:15000});
    const closed=()=>page.locator('#settingsPanel:not(.open)').waitFor({state:'attached',timeout:15000});
    await go();await clickAdmin();await expectText('#pinTitle','PIN 등록');
    await submit(undefined,pinA,pinB);await expectText('#pinStatus','일치하지 않습니다');
    assert.equal(await page.evaluate(k=>localStorage.getItem(k),key),null);
    done.push('first setup mismatch rejected');
    await submit(undefined,pinA,pinA);await open();
    let stored=await page.evaluate(k=>localStorage.getItem(k),key);
    assert(stored&&!stored.includes(pinA));const record=JSON.parse(stored);
    assert.equal(record.digest.length,64);assert.equal(record.salt.length,32);
    done.push('first setup opens settings and stores salted digest only');
    await page.locator('#bellVol').evaluate(el=>{el.value='48';el.dispatchEvent(new Event('input',{bubbles:true}));});
    await page.locator('#saveSettings').click();await page.locator('#settingsClose').click();await closed();
    await go();await clickAdmin();await expectText('#pinTitle','잠금 해제');
    await submit(wrong);await expectText('#pinStatus','올바르지 않습니다');await closed();
    await submit(pinA);await open();assert.equal(await page.locator('#bellVol').inputValue(),'48');
    done.push('reload and original saved volume preserved; invalid PIN rejected');
    await page.locator('#pinChange').click();await expectText('#pinTitle','PIN 변경');await submit(pinA,pinB,pinB);
    await page.locator('#unlockModal:not(.show)').waitFor({state:'attached'});await closed();
    await clickAdmin();await submit(pinA);await expectText('#pinStatus','올바르지 않습니다');
    await submit(pinB);await open();assert.equal(await page.locator('#bellVol').inputValue(),'48');
    done.push('PIN change rejects old PIN, new PIN works');
    await page.locator('#settingsClose').click();
    await go('/index-v6-backup.html');await clickAdmin();await expectText('#pinTitle','잠금 해제');await submit(pinB);await open();await page.locator('#settingsClose').click();
    done.push('backup page uses the same device lock');
    await clickAdmin();for(let i=0;i<5;i++){await submit(wrong);await expectText('#pinStatus',i===4?'1분간 잠겼습니다':'올바르지 않습니다');}
    await submit(pinB);await expectText('#pinStatus','초 후 다시 시도해 주세요');await closed();
    done.push('five failed PIN attempts trigger timed lockout');
    const other=await browser.newContext();await other.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort());
    const tv=await other.newPage();await tv.goto(origin+'/index.html');await clickAdmin(tv);
    await tv.locator('#pinTitle').filter({hasText:'PIN 등록'}).waitFor();assert.equal(await tv.evaluate(k=>localStorage.getItem(k),key),null);
    done.push('separate TV profile requires independent setup');
    console.log('VERIFIED: '+done.join(' | '));
  } finally {await browser.close();server.close();}
})().catch(err=>{console.error('BROWSER TEST FAILED:',err.message);server.close();process.exitCode=1;});