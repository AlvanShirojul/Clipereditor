import {spawn} from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import assert from 'node:assert/strict'
import {setTimeout as sleep} from 'node:timers/promises'
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'rangkai-test-'))
const port=process.env.TEST_PORT||'39174'
const url='http://127.0.0.1:'+port
const child=spawn(process.execPath,['--import','tsx','server/index.ts'],{stdio:'inherit',env:{...process.env,RANGKAI_OPEN:'0',GOOGLE_API_KEY:'',HOST:'127.0.0.1',PORT:port,NODE_ENV:'production',LLM_API_KEY:'',DEEPSEEK_API_KEY:'',GEMINI_API_KEY:'',STT_PROVIDER:'whispercpp',GROQ_API_KEY:'',OPENAI_API_KEY:'',RANGKAI_DATA_DIR:dir}})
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
 const invalid=new FormData()
 invalid.append('file',new Blob(['broken'],{type:'video/mp4'}),'broken.mp4')
 const failed=await fetch(url+'/api/projects/import-upload',{method:'POST',body:invalid})
 assert.equal(failed.status,422)
 assert.deepEqual((await api('projects')).projects,[])
 assert.deepEqual(fs.readdirSync(path.join(dir,'uploads')),[])

 const body=new FormData()
 body.append('file',new Blob([fs.readFileSync('sample/demo.mp4')],{type:'video/mp4'}),'demo.mp4')
 const {project}=await api('projects/import-upload',{method:'POST',body})
 const route='projects/'+project.id
 let {job}=await api(route+'/auto-shorts',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({brief:'Pilih empat tips singkat untuk editor'})})
 for(let i=0;i<500&&['queued','running'].includes(job.status);i++){
  await sleep(1000)
  job=(await api('jobs/'+job.id)).job
 }
 console.log(job.logs,job.result)
 assert.equal(job.status,'done',job.error)
 assert.equal(new Set(job.result.shortIds).size,4)
 for(const id of job.result.shortIds){
  const {project:short}=await api('projects/'+id)
  assert.equal(short.parentProjectId,project.id)
  assert.ok(short.durationInFrames>0)
  assert.ok(short.tracks.some(t=>t.type==='captions'&&t.clips.length))
  const r=await fetch(url+'/api/projects/'+id+'/stream',{headers:{Range:'bytes=0-31'}})
  assert.equal(r.status,206)
 }
 await api(route,{method:'DELETE'})
 for(const id of job.result.shortIds){
   const {project:child}=await api('projects/'+id)
   assert.equal(child.parentProjectId,undefined)
   assert.ok(child.source.thumbnail.includes(id))
   assert.equal((await fetch(url+child.source.thumbnail)).status,200)
   assert.equal((await fetch(url+'/api/projects/'+id+'/stream',{headers:{Range:'bytes=0-31'}})).status,206)
 }
 const {skills}=await api('skills')
 assert.equal(skills.length,2)
 for(const [index,skill] of skills.entries()){
  const id=job.result.shortIds[index]
  const started=await api('projects/'+id+'/skill',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({skillId:skill.id})})
  let run=started.job
  for(let i=0;i<60&&['queued','running'].includes(run.status);i++){
   await sleep(500)
   run=(await api('jobs/'+run.id)).job
  }
  assert.equal(run.status,'done',run.error)
  assert.ok(run.result.scenes>=2)
  console.log('PASS SKILL',skill.id,run.result.scenes)
 }
 console.log('PASS SHORTS')
} finally {
 child.kill()
 await new Promise(resolve=>child.exitCode!==null||child.signalCode?resolve():child.once('exit',resolve))
 fs.rmSync(dir,{recursive:true,force:true,maxRetries:3})
}


