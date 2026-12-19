import {spawn} from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import assert from 'node:assert/strict'
import {setTimeout as sleep} from 'node:timers/promises'
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'rangkai-test-'))
const port=process.env.TEST_PORT||'39174'
const url='http://127.0.0.1:'+port
const child=spawn(process.execPath,['--import','tsx','server/index.ts'],{stdio:'ignore',env:{...process.env,RANGKAI_OPEN:'0',GOOGLE_API_KEY:'',HOST:'127.0.0.1',PORT:port,NODE_ENV:'production',LLM_API_KEY:'',DEEPSEEK_API_KEY:'',STT_PROVIDER:'whispercpp',GROQ_API_KEY:'',OPENAI_API_KEY:'',RANGKAI_DATA_DIR:dir}})
child.on('exit',(code,signal)=>console.log('server exit',code,signal))
async function api(route,options){
 const r=await fetch(url+'/api/'+route,options).catch(async error=>{
   if(options || error.cause?.code!=='ECONNRESET') throw error
   return fetch(url+'/api/'+route)
 })
 if(!r.ok) throw Error(await r.text())
 return r.json()
}
try{
 for(let i=0;i<60;i++){
   await sleep(250)
   if(child.exitCode!==null) throw Error('Startup failed')
   if((await api('health').catch(()=>null))?.ready)break
 }
 assert.equal((await fetch(url)).status,200)
 assert.equal((await fetch(url+'/api/projects',{headers:{Origin:'https://example.org'}})).status,403)
 assert.equal((await fetch(url+'/api/projects',{method:'POST',headers:{'Content-Type':'application/json'},body:'{'})).status,400)

 const body=JSON.stringify({url:'https://www.youtube.com/watch?v=jNQXAC9IVRw'})
 const response=await fetch(url+'/api/projects/import',{method:'POST',headers:{'Content-Type':'application/json'},body})
 const data=await response.json()
 assert.equal(response.status,201,data.error)
 const p=data.project
 console.log(p.source.kind,p.source.durationSec,p.source.previewAudio)
 assert.equal(p.source.kind,'youtube')
 for(const endpoint of p.source.previewAudio==='separate'?['stream','audio']:['stream']){
  const r=await fetch(url+'/api/projects/'+p.id+'/'+endpoint,{headers:{Range:'bytes=0-1023'}})
  console.log(endpoint,r.status,r.headers.get('content-type'),r.headers.get('content-range'))
  if(r.status!==206) console.log((await r.json().catch(()=>({}))).error)
  assert.equal(r.status,206)
  assert.equal((await r.arrayBuffer()).byteLength,1024)
 }
 console.log('PASS YOUTUBE')
} finally {
 child.kill()
 await new Promise(resolve=>child.exitCode!==null||child.signalCode?resolve():child.once('exit',resolve))
 fs.rmSync(dir,{recursive:true,force:true,maxRetries:3})
}


