import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {setTimeout as sleep} from 'node:timers/promises'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
const data=fs.mkdtempSync(path.join(os.tmpdir(),'studio-ui-'))
const url='http://127.0.0.1:39179'
const server=spawn(process.execPath,['--import','tsx','server/index.ts'],{stdio:'inherit',env:{...process.env,RANGKAI_OPEN:'0',GROQ_API_KEY:'',GEMINI_API_KEY:'',GOOGLE_API_KEY:'',OPENAI_API_KEY:'',LLM_API_KEY:'',DEEPSEEK_API_KEY:'',HOST:'127.0.0.1',NODE_ENV:'production',PORT:'39179',RANGKAI_DATA_DIR:data}})
let browser
try{
 for(let i=0;i<60;i++){
  await sleep(300)
  if(server.exitCode!==null) throw Error('startup failed')
  if(await fetch(url+'/api/health').then(r=>r.ok).catch(()=>false)) break
 }
 browser=await chromium.launch({channel:'chrome',headless:true})
 const page=await browser.newPage({viewport:{width:1366,height:768}})
 const errors=[]
 page.on('pageerror',e=>errors.push(e.message))
 page.on('response',r=>{if(r.status()>=400)console.log('HTTP',r.status(),r.url())})
 await page.goto(url)
 const openSettings=async()=>{
   await page.locator('[title="Pengaturan"]').first().click()
   await page.waitForFunction(()=>document.querySelector('footer.modal-actions .btn-primary:not(:disabled)'))
 }
 const saveSettings=async()=>{
   const pending=page.waitForResponse(r=>r.url().endsWith('/api/settings')&&r.request().method()==='PUT')
   await page.getByRole('button',{name:'Simpan pengaturan'}).click()
   const result=await pending
   assert.ok(result.ok())
   const json=await result.json()
   assert.ok(!JSON.stringify(json).includes('fixture'))
   await page.getByRole('button',{name:'Simpan pengaturan'}).waitFor({state:'hidden'})
   return json.settings
 }
 await openSettings()
 const guideTab=page.waitForEvent('popup')
 await page.getByRole('link',{name:/Panduan API pelanggan/}).click()
 const guide=await guideTab
 await guide.getByRole('heading',{name:'Atur API Anda sendiri'}).waitFor()
 const domains=await guide.locator('a[href^="https:"]').evaluateAll(links=>links.map(a=>new URL(a.href).hostname))
 assert.deepEqual(domains,['console.groq.com','platform.openai.com','aistudio.google.com','platform.deepseek.com'])
 for (const width of [360,1366]){
   await guide.setViewportSize({width,height:768})
   assert.ok(await guide.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
 }
 await guide.close()
 console.log('PASS API GUIDE')
 const inputs=page.locator('input[type=password]')
 assert.equal(await inputs.count(),4)
 for(let i=0;i<4;i++){
   assert.equal(await inputs.nth(i).inputValue(),'')
   await inputs.nth(i).fill('fixture-key-test-'+i+'abcdefgh')
 }
 await page.getByLabel('Provider STT').selectOption('whispercpp')
 await page.getByLabel('Analisis momen').selectOption('local')
 const saved=await saveSettings()
 assert.equal(saved.analyzeWithGemini,false)
 for(const name of ['hasGroqKey','hasOpenaiKey','hasGeminiKey','hasLlmKey'])assert.equal(saved[name],true)
 assert.equal(saved.sttProvider,'whispercpp')
 const read=await page.request.get(url+'/api/settings')
 assert.equal(read.headers()['cache-control'],'no-store')
 const reopened=(await read.json()).settings
 for(const field of ['groqKey','openaiKey','geminiKey','llmApiKey']){
   assert.equal(saved[field],'••••efgh')
   assert.equal(reopened[field],'••••efgh')
 }
 assert.ok(!JSON.stringify(reopened).includes('fixture'))
 assert.ok(!fs.readFileSync(path.join(data,'settings.json'),'utf8').includes('fixture'))
 await openSettings()
 await page.getByLabel(/Hapus semua kunci/).check()
 const cleared=await saveSettings()
 for(const name of ['hasGroqKey','hasOpenaiKey','hasGeminiKey','hasLlmKey'])assert.equal(cleared[name],false)
 console.log('PASS SETTINGS UI')
 await page.getByRole('button',{name:'Edit manual'}).click()
 await page.locator('input[type=file]').first().setInputFiles('sample/demo.mp4')
 await page.waitForURL('**/studio/*')
 const clips=page.locator('.video-clip')
 await clips.first().waitFor()
 const check=async n=>{await page.waitForFunction(n=>document.querySelectorAll('.video-clip').length===n,n,{timeout:6000});console.log('clips',n)}
 await check(1)
 const click=title=>page.locator('button[title^="'+title+'"]').first().click({timeout:8000})
 await click('Play (')
 await page.waitForFunction(()=>document.querySelector('video')?.currentTime>1)
 await click('Pause (')
 await click('Split di')
 await check(2)
 await click('Undo')
 await check(1)
 await click('Redo')
 await check(2)
 await page.locator('.sfx-add').first().click({timeout:8000})
 await page.locator('.sfx-clip').first().waitFor()
 await page.waitForTimeout(2500)
 await page.reload()
 await check(2)
 await page.locator('.sfx-clip').first().waitFor()
 await page.getByRole('button',{name:'Export',exact:true}).first().click({timeout:8000})
 await page.getByText('Smart Cut',{exact:true}).first().click()
 await page.locator('.export-btn').click()
 const link=page.locator('a[download].btn-primary').first()
 await link.waitFor({timeout:180000})
 const pending=page.waitForEvent('download')
 await link.click()
 const download=await pending
 assert.equal(await download.failure(),null)
 assert.ok(fs.statSync(await download.path()).size>10000)
 console.log('download',download.suggestedFilename())
 console.log('overflow',await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth))
 assert.deepEqual(errors,[])
 console.log('PASS UI')
}finally{
 await browser?.close()
 server.kill()
 if(server.exitCode===null && !server.signalCode) await new Promise(resolve=>server.once('exit',resolve))
 fs.rmSync(data,{recursive:true,force:true,maxRetries:3})
}
