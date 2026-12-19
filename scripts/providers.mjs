import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'rangkai-provider-'))
const audio=path.join(dir,'test.wav')
Object.assign(process.env,{RANGKAI_DATA_DIR:dir,GEMINI_API_KEY:'mock-gemini',LLM_API_KEY:'mock-llm',LLM_BASE_URL:'https://example.invalid/v1',GROQ_API_KEY:'mock-groq',OPENAI_API_KEY:'mock-openai'})
const {transcribeAudio}=await import('../server/stt.ts')
const {geminiJSON}=await import('../server/gemini.ts')
const {chatJSON}=await import('../server/llm.ts')
let requests=[]
let reject=false
const oldFetch=globalThis.fetch
globalThis.fetch=async (url,init)=>{
 const u=new URL(url)
 const payload=typeof init.body==='string'?JSON.parse(init.body):null
 requests.push(u.host)
 if(reject)return new Response('secret-response',{status:401})
 if(u.host==='generativelanguage.googleapis.com'){
  assert.equal(init.headers['x-goog-api-key'],'mock-gemini')
  assert.ok(!url.includes('mock-gemini'))
  assert.ok(url.endsWith('gemini-3.6-flash:generateContent'))
  assert.equal(payload.generationConfig.thinkingConfig.thinkingLevel,'medium')
  assert.equal('temperature' in payload.generationConfig,false)
  return Response.json({candidates:[{content:{parts:[{thought:true,text:'ignored'},{text:'{"score":71}'}]}}]})
 }
 if(u.host==='api.deepseek.com'){
  assert.equal(u.pathname,'/chat/completions')
  assert.equal(payload.model,'deepseek-flash')
  assert.equal(payload.thinking.type,'disabled')
  return Response.json({choices:[{message:{content:'{"ok":true}'}}]})
 }
 if(u.host==='example.invalid'){
  assert.equal(payload.model,'deepseek-chat')
  assert.ok(!payload.thinking)
  assert.equal(init.headers.Authorization,'Bearer mock-llm')
  return Response.json({choices:[{message:{content:'{"ok":true}'}}]})
 }
 assert.equal(init.headers.Authorization,u.host==='api.groq.com'?'Bearer mock-groq':'Bearer mock-openai')
 assert.equal(init.body.get('language'),null)
 assert.ok(init.body.get('file').size>100)
 return Response.json({text:'sample audio',language:'english'})
}
try{
 execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','sine=frequency=400:duration=541','-ar','16000',audio])
 for(const provider of ['groq','openai']){
  process.env.STT_PROVIDER=provider
  const transcript=await transcribeAudio(audio,{language:'auto'})
  assert.equal(transcript.segments.length,2)
  assert.equal(transcript.words.length,4)
  assert.equal(transcript.words.at(-1).end,541)
 }
 assert.deepEqual(requests,['api.groq.com','api.groq.com','api.openai.com','api.openai.com'])
 process.env.GEMINI_MODEL='gemini-3.5-flash'
 process.env.LLM_MODEL='deepseek-chat'
 assert.equal((await geminiJSON({prompt:'sample'})).score,71)
 assert.ok((await chatJSON([{role:'user',content:'sample'}])).ok)
 process.env.LLM_BASE_URL='https://api.deepseek.com/v1'
 assert.ok((await chatJSON([{role:'user',content:'sample'}])).ok)
 reject=true
 for(const fn of [()=>geminiJSON({prompt:'sample'}),()=>chatJSON([]),()=>transcribeAudio(audio,{language:'auto'})]){
  await assert.rejects(fn,e=>e.message.includes('401')&&!e.message.includes('secret-response'))
 }
 process.env.OPENAI_API_KEY=''
 requests=[]
 await assert.rejects(()=>transcribeAudio(audio,{}),{code:'provider_missing'})
 assert.equal(requests.length,0)
 assert.deepEqual(fs.readdirSync(dir),['test.wav'])
 console.log('PASS SIMULATED PROVIDERS')
}finally{
 globalThis.fetch=oldFetch
 fs.rmSync(dir,{recursive:true,force:true,maxRetries:3})
}
