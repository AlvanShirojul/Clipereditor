import {execFileSync} from 'node:child_process'
import {SFX_LIBRARY} from '../shared/sfx'
const rate=44100, tau=2*Math.PI
let seed=4784
const noise=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/2147483648-1)
const wave=(cycles:number)=>Math.sin(tau*cycles)
function bell(t:number,f:number,decay:number){
 if(t<0)return 0
 return (wave(f*t)+0.22*wave(2.006*f*t)+0.08*wave(3.91*f*t))*Math.exp(-decay*t)*Math.min(1,500*t)
}
for(const item of SFX_LIBRARY){
 const n=Math.round(rate*item.durationSec)
 const samples=new Float32Array(n)
 let lp=0,slow=0,peak=0
 for(let i=0;i<n;i++){
  const t=i/rate,x=i/n,r=noise()
  lp+=(r-lp)*(.05+.36*x)
  slow+=(lp-slow)*.032
  const air=lp-slow
  let v=0
  switch(item.file.split('/').pop()?.split('.')[0]){
   case 'bass':v=Math.exp(-7*t)*(wave(43*t+3.9*(1-Math.exp(-37*t)))+.14*wave(86*t));break
   case 'click':v=bell(t,1440,96)+.6*bell(t-.025,860,72)+air*Math.exp(-45*t);break
   case 'correct':v=bell(t,659,7)+bell(t-.102,988,6)+bell(t-.208,1318,5);break
   case 'ding':v=bell(t,1174,2.3)+.32*bell(t,1760,3);break
   case 'kaching':v=bell(t,1864,18)+bell(t-.075,2793,11)+bell(t-.18,1397,2.5)+air*Math.exp(-12*t);break
   case 'notify':v=bell(t,880,5)+bell(t-.135,1108,3.4);break
   case 'pad91':{
    const chord=[[110,164.81,261.63,329.63],[87.31,174.61,220,329.63],[130.81,196,246.94,293.66],[98,146.83,220,293.66]]
    for(let k=0;k<4;k++){
     const w=Math.max(0,wave(t/24+k/4))**2
     for(const f of chord[k])v+=w*(wave(f*t)+.45*wave((f+.19)*t)+.09*wave(f*2*t))
    }
    v*=Math.min(1,t/2,(item.durationSec-t)/3)
    break
   }
   case 'pop':v=wave(320*t+1800*t*t)*Math.exp(-25*t);break
   case 'pop-2':v=wave(420*t+900*t*t)*Math.exp(-20*t)+bell(t-.105,940,12);break
   case 'riser':v=(air+.2*wave(150*t+240*t*t))*x*x*(1-x**24);break
   case 'shimmer':v=bell(t,1568,6)+bell(t-.055,2093,6)+bell(t-.13,2637,7)+bell(t-.205,3136,8);break
   case 'tick':v=(r+.6*wave(2800*t))*Math.exp(-125*t);break
   case 'whoosh':v=air*Math.sin(Math.PI*x)**3;break
  }
  samples[i]=v*Math.min(1,t/.002,(item.durationSec-t)/.015)
  peak=Math.max(peak,Math.abs(samples[i]))
 }
 if(!peak)throw Error(item.file)
 const file='public'+item.file
 execFileSync('ffmpeg',['-loglevel','error','-y','-f','f32le','-ar',String(rate),'-ac','1','-i','pipe:0','-af','volume='+(.69/peak),file],{input:Buffer.from(samples.buffer)})
 const length=Number(execFileSync('ffprobe',['-v','error','-show_entries','format=duration','-of','csv=p=0',file]))
 if(!(Math.abs(length-item.durationSec)<.06))throw Error(file)
 console.log(item.id,length)
}
