import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
const data=fs.mkdtempSync(path.join(os.tmpdir(),'rangkai-settings-'))
const file=path.join(data,'settings.json')
process.env.RANGKAI_DATA_DIR=data
try {
 const {readSettings,writeSettings}=await import('../server/settings.ts')
 const fake={geminiKey:'fixture-gemini-12345678',llmApiKey:'fixture-llm-12345678',openaiKey:'fixture-openai-12345678',groqKey:'fixture-groq-12345678'}
 fs.writeFileSync(file,JSON.stringify(fake))
 assert.equal(readSettings().geminiKey,fake.geminiKey)
 writeSettings({language:'auto'})
 assert.throws(()=>writeSettings({llmBaseUrl:'https://other.invalid/v1'}),{code:'provider_changed'})
 assert.throws(()=>writeSettings({llmBaseUrl:'http://other.invalid/v1'}),{code:'invalid_base'})
 const disk=fs.readFileSync(file,'utf8')
 assert.ok(!disk.includes('fixture') && JSON.parse(disk).windowsVault)
 const result=execFileSync(process.execPath,['--import','tsx','--input-type=module','-e',
 "import {readSettings} from './server/settings.ts'; console.log(JSON.stringify(readSettings()))"])
 const restored=JSON.parse(result)
 for(const [key,value] of Object.entries(fake)) assert.equal(restored[key],value)
 const broken=JSON.stringify({windowsVault:'bad-data'})
 fs.writeFileSync(file,broken)
 assert.throws(()=>writeSettings({language:'id'}),{code:'vault_failed'})
 assert.equal(fs.readFileSync(file,'utf8'),broken)
 fs.writeFileSync(file,disk)
 writeSettings({geminiKey:'',llmApiKey:'',groqKey:'',openaiKey:''})
 assert.ok(!JSON.parse(fs.readFileSync(file)).windowsVault)
 console.log('PASS VAULT')
} finally {
 fs.rmSync(data,{recursive:true,force:true,maxRetries:3})
}
