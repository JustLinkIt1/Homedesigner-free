// Loaded after the original script. Keep scoring, speech, timing and purchases in the shared game.
;(() => {
const outline='#183752', cream='#fff8e6', red='#ef4733', yellow='#ffc942'
const firstTile='<path d="M37 0Q35 13 12 23M75 26L102 0M56 52C6 52 4 73 18 73C31 73 18 57 16 67" stroke="#54372c" fill="none" stroke-width="5"/><path d="M51 40L28 16M52 44L85 26M52 48L78 62L91 44" fill="none" stroke="#804425" stroke-width="10"/><circle cx="55" cy="50" r="13" fill="#af5928"/><path d="M40 43L68 41L20 50Z" fill="#f34124"/><g fill="#b16231"><circle cx="32" cy="27" r="10"/><circle cx="79" cy="26" r="10"/><circle cx="56" cy="27" r="22"/></g><path fill="#ffe2ae" d="M42 25Q36 9 57 18Q77 6 72 26Q84 42 57 43Q29 39 42 25"/><path d="M49 22v3M64 22v3M51 31q6 10 14 0" fill="none"/>'
const tiles=['#ffceb0','#c8e1f3','#d5edaf','#aee3ed','#ffe38a','#eed3ee'],edge='#216052',panel='#fffbe8'
const ribbon='<path fill="#268965" d="M19 3H51L78 51H46Z"/><path fill="#d94831" d="M101 3H69L42 51H74Z"/>'
const banana='M19 -29L19 -38L28 -37L27 -27C43 5 5 43 -33 17L-34 10Q8 19 19 -29Z'
const prizes=['<path d="'+banana+'" fill="#fff49c"/><path d="M-21 17Q15 23 25 -15" fill="none" stroke="#c07e09"/>','<path fill="#269458" d="M-31 31C-38 -11 -17 -35 32 -33L27 -9L10 -5L24 -3Q18 32 -31 31Z"/><path d="M-34 34L19 -20" fill="none"/>','<g fill="#e85742">'+[0,72,144,216,288].map(a=>'<ellipse transform="rotate('+a+')" cy="-18" rx="14" ry="19"/>').join('')+'<circle r="13" fill="#fff092"/></g>']
const css=document.createElement('style')
css.textContent=`
body {background:#fff7e2;font-family:'Arial Rounded MT Bold',system-ui,sans-serif}
body.menu{--pad:max(8px,env(safe-area-inset-top));--foot:max(48px,calc(env(safe-area-inset-bottom) + 32px));--bar:calc(var(--pad) + 52px);--room:calc(100dvh - var(--bar) - var(--foot));--page:min(97vw,750px);--hero:min(59vw,33dvh);--gap:clamp(6px,1vh,13px)}
body.menu #sky {visibility:hidden}
body.menu #cover{position:fixed;display:block;top:var(--bar);left:50%;transform:translateX(-50%);height:var(--hero);width:min(var(--page),calc(var(--hero)*1.49));object-fit:fill;border-radius:33% 28% 9% 9% / 18% 16% 13% 13%;box-shadow:0 3px #15395422}
#cover{display:none}
body.menu #shelf{top:calc(var(--bar) + var(--hero) + 4px);bottom:auto;left:50%;transform:translateX(-50%);padding:0 10px;height:30px;font-size:15px;line-height:20px;gap:14px;color:#173554}
body.menu #shelf svg{width:24px;height:29px}
#games{display:none}
body.menu #games{position:fixed;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));grid-template-rows:repeat(3,minmax(0,1fr));gap:var(--gap);inset:calc(var(--bar) + var(--hero) + 41px) auto var(--foot) 50%;width:min(92vw,650px);transform:translateX(-50%)}
body.menu #games button{position:relative;display:flex;flex-direction:column;justify-content:center;align-items:center;gap:0;inset:auto;transform:none;width:100%;height:100%;min-height:0;padding:3px 4px 5px;border:2px solid #163b5720;border-radius:clamp(14px,2.4vh,30px);box-shadow:0 3px #163b573b!important;background:var(--tile)!important;color:#142f4d!important;text-shadow:none!important;-webkit-text-stroke:0;font:800 clamp(16px,min(5vw,3vh),32px)/1.15 'Arial Rounded MT Bold',system-ui,sans-serif}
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
body #medal{background:#fff4dbea;color:#193450}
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
document.head.append(css)
const cover=new Image()
cover.id='cover';cover.src='cover.webp';cover.alt=document.title
const games=document.createElement('div')
games.id='games'
document.body.append(cover,games)
const svg=(body,view='0 0 120 80')=>'<svg xmlns="http://www.w3.org/2000/svg" viewBox="'+view+'" stroke="#193650" stroke-linecap="round" stroke-linejoin="round" stroke-width="3">'+body+'</svg>'
const dpath=(d,f)=>'<path d="'+d+'" fill="'+f+'"/>'
const picto=[
 firstTile,
 '<rect x="10" y="12" width="100" height="57" rx="8" fill="#ee5840"/><rect x="17" y="23" width="86" height="39" rx="3" fill="white"/>'+[29,41,53,65,77,89].map((x,i)=>'<path d="M'+x+' 24v37" stroke-width="2"/>'+(i===2?'':'<path d="M'+x+' 24v18" stroke-width="7"/>')).join(''),
 [red,yellow,'#419df4'].map((col,i)=>'<g transform="translate('+(29+i*31)+' '+(i===1?22:34)+')"><path d="M0 19q-6 7 0 12t-2 10" fill="none" stroke-width="2"/><ellipse rx="17" ry="20" fill="'+col+'"/><path d="M-10 -4q1 -6 6 -8" stroke="white"/></g>').join(''),
 numbers('123'),numbers('1+1'),
 dpath('M6 17Q30 8 60 21Q86 7 114 17V65Q88 57 60 72Q33 57 6 65Z','#ffc34b')+dpath('M11 12Q33 4 60 17Q82 3 109 12V59Q84 51 60 65Q35 51 11 59Z M60 17V64',cream)+dpath('M74 32L86 21L99 32V48H74Z',red)+dpath('M34 50V26 M20 40L34 16L48 40Z','#53b968')]
function numbers(label){return [...label].map((v,i)=>'<text x="'+(3+i*37)+'" y="62" font-family="Arial" font-size="55" font-weight="900" fill="'+[red,yellow,'#4ba7df'][i]+'">'+v+'</text>').join('')}
;['play','learn','colours','numbers','maths','reading'].forEach((id,i)=>{
 const b=$(id)
 b.style.setProperty('--tile',tiles[i])
 b.style.setProperty('--art','url("data:image/svg+xml,'+encodeURIComponent(svg(picto[i]))+'")')
 games.append(b)
})
const root=document.documentElement.style
root.setProperty('--edge',edge);root.setProperty('--panel',panel)
const oldStar=starArt,oldPicture=picture,oldBalloon=balloonArt
starArt=v=>oldStar(v).replace('#61347b',outline).replace('#87f7db',tiles[2]).replace('stroke="white"','stroke="'+outline+'"')
picture=i=>oldPicture(i).replaceAll('#6b4086',edge).replaceAll('#493055',outline)
balloonArt=i=>oldBalloon(i).replaceAll('#402351',outline)
medalArt=(k,stars=0)=>{
 const rim=['#bf6c05','#536781','#994122'][k],fill=['#ffd456','#c7d8e6','#e69961'][k]
 let tierStars=''
 for(let i=0;i<stars;i++)tierStars+=dpath('M0 -9L3 -3L10 -2L5 3L6 10L0 6L-6 10L-5 3L-10 -2L-3 -3Z',cream).replace('<path','<path transform="translate('+(60+(i-(stars-1)/2)*21)+' 119)" stroke-width="2"')
 return svg(ribbon+'<circle cx="60" cy="89" r="52" fill="'+rim+'"/><circle cx="60" cy="86" r="49" fill="'+fill+'"/><circle cx="60" cy="86" r="42" stroke="#fff9" stroke-width="4" fill="none"/><g transform="translate(60 '+(stars?75:86)+') scale('+(stars?.73:.88)+')">'+prizes[k]+'</g>'+tierStars,'0 0 120 145')
}
shelf()
const sharedDraw=draw
draw=dt=>{if(active||mode||piano)sharedDraw(dt)}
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
function limb(a,b,c,d,ex,ey){
 let path='M'+a+' '+b+'Q'+c+' '+d+' '+ex+' '+ey
 line(path,outline,17);line(path,fur,12)
 spot(ex,ey,10,tan,8)
}
function monkey(X,Y,z,dir,back=false){
 let swing=.16*S(t*4)+(active?tilt*.6:0)
 at(X,Y+S(t*4)*z*4,z,swing);g.scale(dir,1)
 let tail='M-14 17C-51 26 -55 '+(68+8*S(t*4))+' -86 43C-111 24 -79 3 -74 22Q-72 34 -83 30'
 line(tail,outline,12);line(tail,fur,7)
 if(!back){
 let endY=-Math.max(H/z,200)
 let vine='M-50 -54Q-45 -79 -47 -94L'+(-65+Math.sin(swing)*endY)+' '+endY
 line(vine,outline,8);line(vine,'#5d964a',5)
 leaf(-47,-94,.32,-1.7,'#4c9254');leaf(-47,-98,.39,1.24,'#659f47')
 }
 limb(-8,7,-31,17,-37,37+7*S(t*5))
 limb(-4,1,-43,-10,-50,-54)
 limb(9,8,31,34,41,12+6*C(t*5))
 spot(0,3,24,fur,29)
 if(!back)e(7,6,14,tan,19)
 limb(9,-9,45,-8,59,-31+6*C(t*4))
 shape('M16 -16L-36 -12L-69 -20L-58 -11L-69 -4L-38 -9L-48 4L-19 -5L-2 -2Z',red)
 at(2,-39,1,-.12*S(t*3))
 for(let a of [-1,1]){spot(a*31,0,13,fur);e(a*31,0,8,'#ed9660')}
 spot(0,-6,32,fur,31)
 line('M-4 -34Q-11 -52 2 -49Q12 -47 5 -41',outline,6);line('M-4 -34Q-11 -52 2 -49Q12 -47 5 -41',fur,3)
 if(!back){
 shape('M-19 0C-35 -22 -7 -35 4 -19C17 -36 38 -18 25 -2C43 5 26 26 6 25C-19 25 -33 10 -19 0',tan,2)
 for(let i of [-5,16]){
 if(happy>0||t%4<.1)line('M'+(i-5)+' -4q5 -9 10 0',outline,3)
 else{e(i,-7,4.2,outline,8);e(i-1,-11,1.6,'white')}
 e(i*1.45-2,5,4,'#ff9879',2.4)}
 shape('M-4 8Q6 12 18 5Q12 26 -4 8',outline,1);e(8,13,5,'#ff8169',2.5)}
 end();end()
}
pony=monkey
backUnicorn=(x,y,z,run)=>monkey(x,y-48*z,.83*z,1,true)
candy=(x,y,z,i)=>{
 at(x,y,z,-.11+.18*S(t*2+i));p(banana,null,'#fff9',10);shape(banana,'#ffd634')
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

