// Loaded after the original script. Keep scoring, speech, timing and purchases in the shared game.
;(() => {
const outline='#183752', cream='#fff8e6', red='#ef4733', yellow='#ffc942'
const tiles=['#ef4e36','#008bc3','#009967','#ed7716','#8750cc','#d63878'],edge='#216052',panel='#fffbe8'
const ribbon='<path fill="#268965" d="M19 3H51L78 51H46Z"/><path fill="#d94831" d="M101 3H69L42 51H74Z"/>'
const banana='M19 -29L19 -38L28 -37L27 -27C43 5 5 43 -33 17L-34 10Q8 19 19 -29Z'
const prizes=['<path d="'+banana+'" fill="#fff49c"/><path d="M-21 17Q15 23 25 -15" fill="none" stroke="#c07e09"/>','<path fill="#269458" d="M-31 31C-38 -11 -17 -35 32 -33L27 -9L10 -5L24 -3Q18 32 -31 31Z"/><path d="M-34 34L19 -20" fill="none"/>','<g fill="#e85742">'+[0,72,144,216,288].map(a=>'<ellipse transform="rotate('+a+')" cy="-18" rx="14" ry="19"/>').join('')+'<circle r="13" fill="#fff092"/></g>']
const css=document.createElement('style')
css.textContent=`
body {background:#fff7e2;font-family:'Arial Rounded MT Bold',system-ui,sans-serif}
body.menu{--pad:max(8px,env(safe-area-inset-top));--foot:max(48px,calc(env(safe-area-inset-bottom) + 32px));--bar:calc(var(--pad) + 52px);--room:calc(100dvh - var(--bar) - var(--foot));--page:min(97vw,750px);--hero:min(59vw,33dvh);--gap:clamp(6px,1vh,13px)}

body.menu #cover{position:fixed;display:block;top:var(--bar);left:50%;transform:translateX(-50%);height:var(--hero);width:min(var(--page),calc(var(--hero)*1.49));object-fit:fill;border-radius:33% 28% 9% 9% / 18% 16% 13% 13%;box-shadow:0 3px #15395422}
#cover{display:none}
body.menu #shelf{top:calc(var(--bar) + var(--hero) + 4px);bottom:auto;left:50%;transform:translateX(-50%);padding:0 10px;height:30px;font-size:15px;line-height:20px;gap:14px;color:#173554}
body.menu #shelf svg{width:24px;height:29px}
#games{display:none}
body.menu #games{position:fixed;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));grid-template-rows:repeat(3,minmax(0,1fr));gap:var(--gap);inset:calc(var(--bar) + var(--hero) + 41px) auto var(--foot) 50%;width:min(92vw,650px);transform:translateX(-50%)}
body.menu #games button{position:relative;display:flex;flex-direction:column;justify-content:center;align-items:center;gap:0;inset:auto;transform:none;width:100%;height:100%;min-height:0;padding:3px 4px 5px;border:2px solid #163b5720;border-radius:clamp(14px,2.4vh,30px);box-shadow:0 3px #163b573b!important;background:linear-gradient(#fff6,transparent 65%),var(--tile)!important;color:#142f4d!important;text-shadow:none!important;-webkit-text-stroke:0;font:800 clamp(16px,min(5vw,3vh),32px)/1.15 'Arial Rounded MT Bold',system-ui,sans-serif}
body.menu #games button:before{filter:drop-shadow(0 3px 1px #7f44182b)}
body.menu #games button:active{translate:0 2px}
body.menu #games button.asleep:after{right:1px;top:1px;background:none;content:'zZ';color:#263957;transform:rotate(-12deg);font:900 14px/24px system-ui;box-shadow:none;width:27px;height:25px}
body.menu #games button svg{display:none}
body.menu #games button:before{content:'';flex:1;min-height:0;width:73%;max-height:92px;background:var(--art) center/contain no-repeat}
body.menu:is(.menu) #language,body.menu #sound,body.menu #level,body.menu #tune{top:var(--pad);height:42px;background:#fffdf6;color:#173554;box-shadow:0 2px #19395742;font-size:16px}
body.menu #sound{width:42px;right:max(7px,env(safe-area-inset-right))}
body.menu #tune{width:46px;right:calc(max(7px,env(safe-area-inset-right)) + 47px);font-size:21px}
body.menu #level{right:calc(max(7px,env(safe-area-inset-right)) + 98px);padding:0 8px}
body.menu #levelStars{letter-spacing:0;font-size:16px}
body.menu #language{left:max(7px,env(safe-area-inset-left));width:min(37vw,180px);font-size:clamp(12px,3vw,16px)}
body.menu #grown#grown{top:auto;left:50%;transform:translateX(-50%);color:#193750;background:#fffdf7;bottom:max(5px,calc(env(safe-area-inset-bottom) - 13px))}
@media(min-aspect-ratio:6/5),(max-height:490px){
body.menu{--hero:min(30vw,calc(var(--room) - 38px))}
body.menu #cover{width:40vw;height:var(--hero);left:23%;top:calc(var(--bar) + (var(--room) - var(--hero) - 34px)/2)}
body.menu #games{left:auto;right:max(12px,env(safe-area-inset-right));top:var(--bar);transform:none;width:min(51vw,calc(55vw - env(safe-area-inset-right)));bottom:var(--foot)}
body.menu #games button{font-size:clamp(13px,3.8vh,26px)}
body.menu #shelf{left:23%;top:calc(var(--bar) + (var(--room) + var(--hero) - 34px)/2 + 5px)}
}
@media(min-aspect-ratio:6/5) and (min-height:490px){body.menu #games{bottom:12vh;top:14vh}}
body #prompt,body #board,body #study,body #choices .digit,body #tools button,body #sound,body #home{color:#193451;border-color:var(--edge);box-shadow:0 4px var(--edge)}
body #tools button[aria-pressed=true]{background:var(--edge);color:white}
body #board{background:#193451}
body #study{background:var(--panel);border:4px solid var(--edge);color:#16334c}
body #study:before{content:"";position:absolute;inset:0;background:var(--trim);pointer-events:none}body #study em{color:var(--edge)}
body #choices .digit.done{background:#a6f5c2;border-color:#207853}
body #choices .digit.hint{border-color:#00bda6}
body #medal{text-shadow:0 2px white;background:#fff4dbea;color:#193450}
body #medal svg{filter:drop-shadow(0 6px 0 #49362626)}
body.menu #shelf{box-shadow:0 2px var(--edge)}
body.menu #grown#grown{color:var(--edge)}
#sky{background:#fff8e6}
body #board .black{background:linear-gradient(#193351,var(--edge));box-shadow:inset 0 -7px #122d47}
body #board .black.hit{background:#f29258}
body #study{box-shadow:0 5px var(--edge),0 0 0 5px #fff8}
body #study .picture{filter:drop-shadow(0 4px 0 #1229421f)}
body #dots i{border-color:var(--edge)}
`
css.textContent+=`body.menu{--hero:min(89vw,42dvh);--gap:clamp(10px,2.1dvh,24px);--foot:max(55px,calc(env(safe-area-inset-bottom) + 35px))}
body.menu #sky{visibility:visible}
body.menu #cover{object-fit:contain;object-position:center top;height:calc(var(--hero)*.76);box-shadow:none;border-radius:0;filter:drop-shadow(0 5px 1px #06335438);animation:floatLogo 4s ease-in-out infinite;pointer-events:none}
@keyframes floatLogo{0%,100%{translate:0 -3px}50%{translate:0 3px}}
@media(prefers-reduced-motion:reduce){body.menu #cover{animation:none}}
body.menu #games{width:min(92vw,730px);top:calc(var(--bar) + var(--hero) + 48px);column-gap:clamp(10px,3vw,26px)}
body.menu #games button{
 border:clamp(3px,.54vh,5px) solid #fffdf6;border-radius:999px;
 background:linear-gradient(180deg,#ffffff4d,transparent 46%,#0001 82%,#0002),var(--tile)!important;
 box-shadow:inset 0 3px #ffffff42,inset 0 -5px #43143920,0 5px var(--rim),0 8px 10px #05284450!important;
 font-size:clamp(15px,min(5vw,3.2vh),31px);color:white!important;font-weight:950;
 text-shadow:0 2px 1px #28102465!important;flex-direction:row;gap:4%;padding:0 5%;letter-spacing:-.03em;
 transition:translate .13s,filter .13s
}
body.menu #games button:before{flex:0 1 32%;min-width:0;height:88%;max-height:88px;filter:drop-shadow(0 2px 0 #49282450)}
body.menu #games button.asleep{background:linear-gradient(#c0c6e0,#8e92b7)!important;--rim:#595e8f!important}
body.menu #games button.asleep:after{content:'';background:white url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Cpath d='M11 16v-5a5 5 0 0 1 10 0v5' fill='none' stroke='%23585e91' stroke-width='3'/%3E%3Crect x='7' y='14' width='18' height='13' rx='4' fill='%23585e91'/%3E%3C/svg%3E") center/76% no-repeat;border-radius:100%;right:-4px;top:-9px;transform:none;width:clamp(21px,4vh,36px);height:auto;aspect-ratio:1;box-shadow:0 3px #22305c38}
body.menu #games button:has(span){white-space:nowrap}
body.menu #games button:hover{filter:brightness(1.09)}
body.menu #games button:active{translate:0 4px;filter:brightness(.96)}
body.menu #shelf{height:32px;background:#fff9e6f5;border:2px solid white;padding:0 15px;box-shadow:0 3px #20426566}
body.menu #sound,body.menu #level,body.menu #tune,body.menu:is(.menu) #language,body.menu #grown#grown{color:var(--edge);background:#fffef7;box-shadow:0 4px #20507954;border:2px solid #fff}
@media(min-aspect-ratio:6/5),(max-height:490px){
 body.menu{--hero:min(30vw,calc(var(--room) - 46px))}
 body.menu #games{width:min(50vw,calc(54vw - env(safe-area-inset-right)),93vh);top:max(var(--bar),16vh);bottom:max(var(--foot),14vh);right:max(3vw,env(safe-area-inset-right),calc(27vw - 46vh));column-gap:1.55vw}
 body.menu #cover{object-position:center top;width:44vw;left:24%}
 body.menu #shelf{left:24%}
 body.menu #games button{font-size:clamp(13px,min(2.42vw,3.8vh),32px)}
}
@media(max-height:500px){body.menu #games{top:var(--bar);bottom:var(--foot)}}
@media(max-width:350px){body.menu #games button{font-size:14px}}
body #tools button{background:#fffcf1;border:2px solid white;box-shadow:0 3px var(--edge)}
body #tools button[aria-pressed=true]{background:var(--edge)}
body #board{border-color:var(--edge);box-shadow:0 4px 0 #12293c}

`
document.head.append(css)
const cover=new Image()
cover.id='cover';cover.src='cover.webp';cover.alt=document.title
const games=document.createElement('div')
games.id='games'
document.body.append(cover,games)
const svg=(body,view='0 0 120 80')=>'<svg xmlns="http://www.w3.org/2000/svg" viewBox="'+view+'" stroke="#193650" stroke-linecap="round" stroke-linejoin="round" stroke-width="3">'+body+'</svg>'
const dpath=(d,f)=>'<path d="'+d+'" fill="'+f+'"/>'
;['play','learn','colours','numbers','maths','reading'].forEach((id,i)=>{
 const b=$(id)
 b.style.setProperty('--tile',tiles[i])
 b.style.setProperty('--art','url(menu-'+i+'.webp)')
 b.style.setProperty('--rim',['#9e3029','#164282','#08615a','#b23b17','#542c91','#642d64'][i])
 games.append(b)
})
const root=document.documentElement.style
root.setProperty('--edge',edge);root.setProperty('--panel',panel)
const oldPicture=picture,oldBalloon=balloonArt
const item='<path d="M75 16L74 7L83 5L86 17C105 64 49 109 9 78L6 69Q65 75 75 16Z" fill="#ffce19" stroke="#743c18" stroke-width="4" stroke-linejoin="round"/><path d="M13 71Q70 79 78 20Q78 82 13 71" fill="#fff49d"/><path d="M18 81Q59 99 84 44Q68 101 18 81" fill="#eb8524"/><path d="M73 15Q52 4 43 27Q58 30 73 15" fill="#79bd3c" stroke="#315524" stroke-width="3"/><path d="M8 68l7 3-3 10-6-4ZM74 6L84 4L85 11L75 13Z" fill="#673816"/>'
starArt=v=>'<svg width="100%" viewBox="0 0 100 100" aria-hidden="true">'+item+(v?'<circle cx="50" cy="50" r="29" fill="#fffde9" stroke="'+edge+'" stroke-width="4"/><text x="50" y="63" text-anchor="middle" fill="'+outline+'" font-family="system-ui" font-size="37" font-weight="900">'+v+'</text>':'')+'</svg>'
picture=i=>oldPicture(i).replaceAll('#6b4086',edge).replaceAll('#493055',outline)
balloonArt=i=>oldBalloon(i).replaceAll('#402351',outline)
medalArt=(k,stars=0)=>{
 const rim=['#bf6c05','#536781','#994122'][k],fill=['#ffd456','#c7d8e6','#e69961'][k]
 let tierStars=''
 for(let i=0;i<stars;i++)tierStars+=dpath('M0 -9L3 -3L10 -2L5 3L6 10L0 6L-6 10L-5 3L-10 -2L-3 -3Z',cream).replace('<path','<path transform="translate('+(60+(i-(stars-1)/2)*21)+' 119)" stroke-width="2"')
 return svg(ribbon+'<circle cx="60" cy="89" r="52" fill="'+rim+'"/><circle cx="60" cy="86" r="49" fill="'+fill+'"/><circle cx="60" cy="86" r="42" stroke="#fff9" stroke-width="4" fill="none"/><g transform="translate(60 '+(stars?75:86)+') scale('+(stars?.73:.88)+')">'+prizes[k]+'</g>'+tierStars,'0 0 120 145')
}
shelf()
// Decode local ElevenLabs effects once. Honour mute even during a playing sound.
const clips={},playing=new Set()
function warmEffects(){
 if(muted)return
 try{
  audio??=new AudioContext()
  audio.resume()
  for(const name of ['swing','pick','giggle']){
   clips[name]??=fetch(name+'.mp3').then(r=>r.arrayBuffer()).then(b=>audio.decodeAudioData(b)).catch(()=>null)
  }
 }catch{}
}
document.addEventListener('pointerdown',warmEffects,{once:true,capture:true})
function effect(name,gain){
 if(muted||!clips[name])return
 clips[name].then(buffer=>{
  if(!active||muted||!buffer)return
  const src=audio.createBufferSource(),amp=audio.createGain()
  src.buffer=buffer;amp.gain.value=gain
  src.connect(amp);amp.connect(audio.destination)
  playing.add(src);src.onended=()=>playing.delete(src);src.start(audio.currentTime+(name==='giggle'?1.12:0))
 })
}
function stopEffects(){for(const src of playing)src.stop();playing.clear()}
home.addEventListener('click',stopEffects)
$('sound').addEventListener('click',()=>{if(muted)stopEffects();else warmEffects()})
play.addEventListener('click',()=>{warmEffects();effect('swing',.32)})
const sharedBurst=burst
burst=(a,b,n)=>{
 // Keep the catch celebration outside the face.
 if(active&&n===20){
  sharedBurst(a,b,11)
  dust.slice(-11).forEach((spark,i)=>{
   const angle=2*pi*i/11
   spark.x=x+64*s*C(angle);spark.y=y+64*s*S(angle)
   spark.u=100*s*C(angle);spark.v=100*s*S(angle)-40*s
   spark.l=.71
  })
 }else sharedBurst(a,b,n)
 if(active&&n===20)effect('pick',.21)
 if(active&&n===86)effect('giggle',.19)
}
const reduce=matchMedia('(prefers-reduced-motion: reduce)')
let layout
function menuLayout(){
 const title=cover.getBoundingClientRect(),shelfBox=$('shelf').getBoundingClientRect()
 const w=Math.min(title.width,title.height*1.5)
 const x=title.left+title.width*.5
 const tall=W/H<1.2&&H>490
 return {w,x,tall,y:title.top+w/1.5,
  floor:shelfBox.top,space:shelfBox.top-title.top-w/1.5}
}
new ResizeObserver(()=>layout=null).observe(cover)
window.addEventListener('resize',()=>layout=null)
function menuMotion({w,x,tall,y,floor,space}){
 // Blossoms and butterflies flutter around the hanging title.
 const sz=Math.min(1.6,w/395)
 for(let j=0;j<2;j++){
  const side=j?1:-1
  const q=t*.92+pi*j
  const bx=x+side*w*(.37+.065*S(q))
  const by=y-w*(.138+.078*C(1.7*q))
  at(bx,by,sz*(j?.75:.57),side*.4+.2*S(q));friend(0,0,1,j?3:1);end()
 }
 if(space>27){
  const u=t*1.17,amp=w*.38,cy=y+space*.53
  const ax=x+amp*S(u),ay=cy-space*.17*S(u)**2
  const z=Math.min(space/151,sz*.67)
  const dir=C(u)>0?1:-1
  if(atlas.naturalWidth){
   const angle=-.64*S(u)
   for(const side of [-1,1]){
    let k=Math.min(1,Math.abs(side-S(u))*3)
    if(k>.12)candy(x+side*amp,cy,z*.9*k,0)
   }
   at(ax,ay,z,angle);g.scale(dir,1)
   line('M-28 -61L-28 -5000','#304621',8)
   line('M-28 -61L-28 -5000','#76ab25',4)
   g.drawImage(atlas,Math.abs(S(u))>.87?440:0,0,440,440,-70,-70,140,140)
   end()
  }
 }
}
const sharedDraw=draw
draw=dt=>{
 if(active||mode||piano)return sharedDraw(dt)
 background()
 if(!reduce.matches)menuMotion(layout??=menuLayout())
 for(let i=0;i<17;i++){
  const phase=t*2.7+i*14
  star(W*((i*.618+.07)%1),H*(.07+.88*((i*.317)%1))+S(t+i)*6,1+6*(.5+.5*C(phase))**3,'#fffde6')
 }
}
const scene=new Image()
scene.src='world.webp'
function landscape(k){
 if(!scene.naturalWidth)return
 const h=Math.max(H,W*.91),dx=W*.035*(1+S(t*.13))
 g.drawImage(scene,-dx,H-h,W*1.07,h)
 if(k){
  g.fillStyle=['','#ffbb5340','#ff907342','#50347261'][k]
  g.fillRect(0,0,W,H)
  if(k===3)for(let i=0;i<24;i++)star((i*.617%1)*W,(i*.391%1)*H*.6,2+1.6*C(t*2+i))
 }
}

function line(d,col,w){p(d,null,col,w)}
function shape(d,col,w=3){p(d,col,outline,w)}
function spot(x,y,r,col,h=r){e(x,y,r,col,h,outline,3)}
function sky(scenes){
 const k=active?level%4:mode==='maths'?2:mode==='reading'?3:piano?1:0
 g.fillStyle=grad(0,H,...scenes[k]);g.fillRect(0,0,W,H)
 e(W*.78,H*.19,m*.077,'#fff5b4')
 return k
}

const fur='#ae582a',tan='#ffddac'
function leaf(X,Y,z,a,col){
 at(X,Y,z,a)
 p('M0 0Q-48 -48 7 -90Q44 -48 0 0Z',col)
 line('M0 0Q-9 -32 5 -72','#18553e66',2);end()
}
background=()=>{
 const k=sky([['#62c1e0','#c5f6ea','#ffefa3'],['#ffb08b','#ffedb6','#c8e798'],['#8dbddf','#cff2ff','#97d4a9'],['#a8a4df','#ffd9be','#86cba5']])
 landscape(k)
 for(let i=0;i<14;i++){
 const a=t*.8+i
 e(W*(i*.613%1)+7*S(a),H*(.4+i*.372% .6)+6*C(a),1.7+S(a),'#fff7b2')
 }
 for(let side of [-1,1]){
 at(side===1?0:W,H,m/440);g.scale(side,1)
 for(let i=0;i<11;i++)leaf(i*8,10,1.9-i*.09,.14*i+.05*S(i+t),['#256448','#4c9955','#87b54b'][i%3])
 for(let i=0;i<3;i++){at(12+37*i,-58+18*i,.5,i);for(let n=0;n<5;n++)e(S(n*1.257)*18,C(n*1.257)*18,14,'#f56945');e(0,0,9,yellow);end()}
 end()}
}
const atlas=new Image()
atlas.src='monkey.webp'
// Each cell is 440px square. The visible hand is at (30%, 8%) in both swing poses.
function monkey(X,Y,z,dir,back=false){
 const a=back?.12*S(t*7):.19*S(t*3)+(active?tilt*.56:0)
 const size=back?142:active?175:155
 const hx=-size*.20,hy=-size*.49
 at(X,Y+S(t*4)*z*4,z,a);g.scale(dir,1)
 if(!back&&!piano){
  const reach=H/z*1.6+200
  const dx=-Math.tan(a)*reach
  const vine='M'+hx+' '+hy+'q-6 -20 0 -43l'+dx+' '+(-reach)
  line(vine,'#413a1b',10);line(vine,'#759324',6);line(vine,'#c7ce52',2)
  leaf(hx,hy-29,.34,-1.7,'#4c9254');leaf(hx,hy-30,.38,1.22,'#659f47')
 }
 const hug=!piano&&happy>0
 if(atlas.naturalWidth)g.drawImage(atlas,!back&&hug?440:0,back?440:0,440,440,-size*.5,-size*.57,size,size)
 else spot(0,0,31,fur)
 end()
}
pony=monkey
backUnicorn=(x,y,z,run)=>monkey(x,y-48*z,.83*z,1,true)
candy=(x,y,z,i)=>{
 at(x,y,z,-.11+.18*S(t*2+i))
 if(atlas.naturalWidth){
  g.drawImage(atlas,440,440,440,440,-42,-42,84,84)
  star(-15,-10,7+2*S(t*5+i));end();return
 }
 p(banana,null,'#fff9',10);shape(banana,'#ffd634')
 line('M-23 17Q7 24 22 -11','#e5951d',3);line('M15 -15Q10 1 -2 5','#fff5a2',4)
 shape('M19 -29L19 -38L28 -37L27 -27Z','#876338',2)
 star(-21,-6,7+2*S(t*5+i));end()
}
friend=(x,y,z,i)=>{
 at(x,y,z)
 for(let a of [-1,1]){at(0,0,1,a*.32);g.scale(a*(.75+.24*C(t*11)),1);spot(15,-9,13,tiles[i%6],18);spot(12,10,9,'#fda865',11);end()}
 e(0,1,4,outline,16);end()
}
arch=(x,y,r,w,k=1)=>{
 for(let i=0;i<=Math.floor(20*k);i++){
 let a=pi*i/20;leaf(x-r*C(a),y-r*S(a),w/23,a-1.1,i%2?'#359354':'#86bd37')
 if(i%4===0)star(x-r*C(a),y-r*S(a),w*1.1,yellow,5,cream)}
}

root.setProperty('--trim','radial-gradient(ellipse at bottom left,#55ae6955,transparent 32%),radial-gradient(ellipse at top right,#ffd86555,transparent 35%)')
colors.splice(0,6,'#418e54','#58a54d','#99c85b','#e6ce4b','#f2d472','#f9e28e')
pianoPath=function(bottom,line,hz,edges,P){
 // Vertical vines keep each falling note directly above its own key.
 g.save()
 g.fillStyle=grad(0,bottom,'#063d32aa','#0568452b','#03352199')
 g.fillRect(0,0,W,bottom+60)
 const w=edges[1]-edges[0]
 for(let i=0;i<8;i++){
  const cx=(edges[i]+edges[i+1])/2
  const lit=!rhythm&&(target()===white[i]||(target()<0&&focusKey===white[i]))
  const width=Math.min(w*.17,13)
  let a=.095*w*S(t*1.6+i)
  const vine='M'+cx+' 0q'+a*3+' '+line*.25+' 0 '+line*.50+'T'+cx+' '+line
  lineStroke(vine,'#204921',width+2)
  lineStroke(vine,lit?'#ffbf2c':'#76b435',width)
  lineStroke(vine,lit?'#fff5b1':'#c6e76b',width*.29)
  for(let j=0;j<4;j++){
   let f=(j+.7+(i%3)*.22)/4.6
   let side=(i+j)%2?1:-1
   const u=f*2%1;let X=cx+6*a*u*(1-u)*(f<.5?1:-1)
   leaf(X,f*line,Math.min(.38,w*.0046),side*(1.17+.12*S(t+i+j)),j%2?'#378342':'#65ab34')
  }
  if(!rhythm){
   let r=Math.min(w*.3,23)
   for(let j=0;j<5;j++)e(cx+S(j*pi*.4)*r*.58,line+C(j*pi*.4)*r*.58,r*.49,hues[i],r*.49,'#fff9',1)
   e(cx,line,r*.48,lit?'#ffcb36':'#fff6bd')
  }
 }
 g.restore()
}
const lineStroke=line
pianoPlayer=function(bottom,z){
 const left=laneX(0),right=laneX(12)
 const x=left+(right-left)*(px*8-.5)/7
 const size=Math.min(z,(right-left)/7/63)
 const dir=x>W/2?-1:1
 // Place the hand on the selected vine.
 const y=68+(bottom-68)*.51-S(hop/.38*pi)*size*16
 const angle=.19*S(t*3)
 const f=Math.max(0,(y+size*(4*S(t*4)-31*dir*S(angle)-76*C(angle)))/(bottom-22))
 const u=f*2%1
 const offset=(right-left)/7*.095*S(t*1.6+px*8-.5)*6*u*(1-u)*(f<.5?1:-1)
 monkey(x+offset+size*(dir*31*C(angle)-76*S(angle)),y,size,dir)
}

const tonic=41,tempo=[92,73,109,98],duration=.52,spacing=.118,ratio=.89,instrument='sine'
const patterns=[[2,-1,-1,4,2,-1,0,-1],[0,-1,2,-1,-1,1,0,-1],[4,-1,2,0,-1,-1,2,-1],[2,1,0,-1,-1,-1,-1,-1]]

// Short original motifs for the four existing tune slots. Piano notes stay at concert pitch.
const routes=[[0,3,1,4,0,2,4,0],[5,2,3,0,1,5,4,0],[3,0,4,5,3,1,4,0],[0,2,5,3,1,3,4,0]]
const scale=[0,2,4,5,7,9,11]
function pitch(degree){return tonic+12*Math.floor(degree/7)+scale[degree%7]}
routes.forEach((route,i)=>{
 const chords=route.map(n=>[pitch(n),pitch(n+4),pitch(n+9),pitch(n+11)])
 const melody=route.map((n,j)=>patterns[(i+j)%4].map(v=>v<0?0:pitch(n+14+v)))
 tunes[i]={chords,melody,bpm:tempo[i],lead:instrument,len:duration,bass:1.04}
})
music=notes=>{
 if(muted)return
 try{
 audio??=new AudioContext();audio.resume()
 notes.forEach((v,i)=>{
 const at=audio.currentTime+i*spacing
 for(const factor of [1,2.01]){
 const o=audio.createOscillator(),a=audio.createGain()
 o.type=factor===1?instrument:'sine'
 o.frequency.value=v*factor*ratio
 o.connect(a);a.connect(audio.destination)
 a.gain.setValueAtTime(.0001,at)
 a.gain.exponentialRampToValueAtTime(.074/(factor*factor),at+.013)
 a.gain.exponentialRampToValueAtTime(.0001,at+duration/factor)
 o.start(at);o.stop(at+duration)
 }
 })
 }catch{}
}

})()



