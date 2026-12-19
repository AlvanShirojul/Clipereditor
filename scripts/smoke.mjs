import {createServer} from 'node:http'
import {spawn,execFileSync} from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import assert from 'node:assert/strict'
import {setTimeout as sleep} from 'node:timers/promises'
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'rangkai-test-'))
const port=process.env.TEST_PORT||'39174'
const url='http://127.0.0.1:'+port
const mock=createServer(async(req,res)=>{
 let data=''
 for await(const chunk of req) data+=chunk
 if(req.url!=='/v1/chat/completions'||!data.includes('Uji Copilot')){
   res.writeHead(400).end()
   return
 }
 const content=JSON.stringify({reply:'Nama diubah',ops:[{op:'set_name',name:'Uji Copilot'},{op:'add_sfx',sfxId:'correct',startFrame:12,volume:0.4}]})
 res.end(JSON.stringify({choices:[{message:{content}}]}))
})
await new Promise(resolve=>mock.listen(0,'127.0.0.1',resolve))
const child=spawn(process.execPath,['--import','tsx','server/index.ts'],{stdio:'inherit',env:{...process.env,RANGKAI_OPEN:'0',GOOGLE_API_KEY:'',HOST:'127.0.0.1',PORT:port,NODE_ENV:'production',LLM_BASE_URL:'http://127.0.0.1:'+mock.address().port+'/v1',LLM_API_KEY:'fixture',STT_PROVIDER:'whispercpp',GROQ_API_KEY:'',OPENAI_API_KEY:'',RANGKAI_DATA_DIR:dir}})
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
 const mode=process.argv[2]||'smart'
 const seconds=process.argv.includes('--long')?600:3
 const input=path.join(dir,'short.mp4')
 if(seconds>3) execFileSync('ffmpeg',['-loglevel','error','-stream_loop','-1','-i','sample/demo.mp4','-t',String(seconds),'-c','copy',input])
 else execFileSync('ffmpeg',['-loglevel','error','-i','sample/demo.mp4','-t','3','-c:v','libx264','-c:a','aac',input])
 const body=new FormData()
 body.append('targetHeight','720')
 body.append('file',new Blob([fs.readFileSync(input)],{type:'video/mp4'}),'demo.mp4')
 const {project}=await api('projects/import-upload',{method:'POST',body})
 const route='projects/'+project.id
 assert.equal((await fetch(url+'/api/'+route+'/stream',{headers:{Range:'bytes=0-99'}})).status,206)
 await api(route+'/agent',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({instruction:'Ubah nama menjadi Uji Copilot'})})
 assert.equal((await api(route)).project.name,'Uji Copilot')
 assert.ok((await api(route)).project.tracks.some(track=>track.clips.some(c=>c.sfxId==='correct')))
 const tail=await fetch(url+'/api/'+route+'/stream',{headers:{Range:'bytes=-32'}})
 assert.equal(tail.status,206)
 assert.ok(Buffer.from(await tail.arrayBuffer()).equals(fs.readFileSync(input).subarray(-32)))
 if(process.argv.includes('--whisper')){
   let {job}=await api(route+'/transcribe',{method:'POST',headers:{'Content-Type':'application/json'},body:'{"language":"id"}'})
   for(let i=0;i<(seconds>3?3600:480) && ['queued','running'].includes(job.status);i++){
     await sleep(500)
     job=(await api('jobs/'+job.id)).job
   }
   assert.equal(job.status,'done',job.error)
   const saved=(await api(route)).project
   console.log('Whisper words',saved.transcript.words.length)
   assert.ok(saved.transcript.words.length>0)
   assert.ok(saved.tracks.some(t=>t.type==='captions'&&t.clips.length))
 }
 let {job}=await api(route+'/export',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({mode,targetHeight:720})})
 for(let i=0;i<(seconds>3?3600:480) && ['queued','running'].includes(job.status);i++){
   await sleep(500)
   job=(await api('jobs/'+job.id)).job
 }
 if(job.status!=="done")console.log(job.logs)
 assert.equal(job.status,'done',job.error)
 const file=fs.readdirSync(dir,{recursive:true}).find(f=>f.includes('exports')&&f.endsWith('.mp4'))
 const info=JSON.parse(execFileSync('ffprobe',['-v','error','-show_entries','stream=codec_name,width,height:format=duration','-of','json',path.join(dir,file)]))
 assert.ok(+Math.abs(info.format.duration-seconds)<0.25 && info.streams.some(s=>s.codec_name==="aac") && info.streams.some(s=>s.width>0))
 const broll=new FormData()
 broll.append('file',new Blob([fs.readFileSync(input)],{type:'video/mp4'}),'broll.mp4')
 const media=await api(route+'/broll-upload',{method:'POST',body:broll})
 const saved=(await api(route)).project
 saved.tracks.find(t=>t.type==='broll').clips.push({id:'fixture',type:'broll',media:'video',src:media.url,startFrame:0,durationInFrames:15})
 await api(route,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({project:saved,baseRevision:saved.revision})})
 const copy=(await api(route+'/duplicate',{method:'POST'})).project
 assert.deepEqual(copy.exports,[])
 assert.ok(copy.tracks.find(t=>t.type==='video').clips[0].src.includes(copy.id))
 const overlay=copy.tracks.find(t=>t.type==='broll').clips[0]
 assert.ok(overlay.src.includes(copy.id))
 await api(route,{method:'DELETE'})
 for(const src of [overlay.src,'/api/projects/'+copy.id+'/stream']){
   const res=await fetch(url+src,{headers:{Range:'bytes=0-31'}})
   assert.equal(res.status,206)
   assert.ok(Buffer.from(await res.arrayBuffer()).equals(fs.readFileSync(input).subarray(0,32)))
 }
 assert.equal((await fetch(url+copy.source.thumbnail)).status,200)
 const {skills}=await api('skills')
 assert.equal(skills.length,2)
 assert.ok(skills.every(skill=>skill.name&&skill.description))
 console.log('PASS',info)
} finally {
 mock.close()
 child.kill()
 await new Promise(resolve=>child.exitCode!==null||child.signalCode?resolve():child.once('exit',resolve))
 fs.rmSync(dir,{recursive:true,force:true,maxRetries:3})
}


