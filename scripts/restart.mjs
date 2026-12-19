import {spawn} from 'node:child_process'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import {setTimeout as sleep} from 'node:timers/promises'
import {once} from 'node:events'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
const root=await fs.mkdtemp(path.join(os.tmpdir(),'rangkai-resume-'))
const data=path.join(root,'data'),backup=path.join(root,'backup')
const url='http://127.0.0.1:39184/api/'
let server
async function start(){
 server=spawn(process.execPath,['--import','tsx','server/index.ts'],{stdio:'inherit',env:{...process.env,HOST:'127.0.0.1',PORT:'39184',RANGKAI_DATA_DIR:data,RANGKAI_OPEN:'0',NODE_ENV:'production'}})
 for(let i=0;i<80;i++){
  await sleep(200)
  assert.equal(server.exitCode,null)
  if(await fetch(url+'health').then(r=>r.ok).catch(()=>false))return
 }
 throw Error('server timeout')
}
async function stop(){
 if(!server||server.exitCode!==null||server.signalCode)return
 const done=once(server,'exit')
 server.kill()
 await done
}
async function api(route,options){
 const r=await fetch(url+route,options)
 assert.ok(r.ok,route+' '+r.status)
 return r.json()
}
try{
 await start()
 const bytes=await fs.readFile('sample/demo.mp4')
 const form=new FormData()
 form.append('file',new Blob([bytes],{type:'video/mp4'}),'demo.mp4')
 const {project}=await api('projects/import-upload',{method:'POST',body:form})
 const route='projects/'+project.id
 const changed={...project,name:'Uji pemulihan '+randomUUID()}
 const {project:updated}=await api(route,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({project:changed,baseRevision:project.revision})})
 assert.equal(updated.name,changed.name)
 await stop()
 await fs.cp(data,backup,{recursive:true})
 await start()
 const saved=(await api(route)).project
 assert.equal(saved.revision,updated.revision)
 assert.equal(saved.name,updated.name)
 const restored=(await api(route+'/revisions/'+project.revision+'/restore',{method:'POST'})).project
 assert.equal(restored.name,project.name)
 assert.ok(restored.revision>updated.revision)
 console.log('PASS restart and revision',project.revision,updated.revision,restored.revision)
 await stop()
 await fs.rename(data,path.join(root,'previous'))
 await fs.cp(backup,data,{recursive:true})
 await start()
 assert.equal((await api(route)).project.name,changed.name)
 const media=await fetch(url+route+'/stream')
 assert.ok(media.ok)
 assert.ok(Buffer.from(await media.arrayBuffer()).equals(bytes))
 console.log('PASS backup and media',bytes.length)
} finally {
 await stop()
 await fs.rm(root,{recursive:true,force:true,maxRetries:3})
}
