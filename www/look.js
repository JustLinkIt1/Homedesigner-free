// Loaded after the original script. Keep scoring, speech, timing and purchases in the shared game.
;(() => {
const outline='#183752', cream='#fff8e6', red='#ef4733', yellow='#ffc942'
const rocket='M-12 17Q-20 -19 0 -39Q20 -19 12 17Z'
const firstTile='<g transform="translate(60 40) rotate(34) scale(.93)"><path d="M-7 14L0 43L9 14" fill="#ffb02c"/><path d="M-8 -4L-24 23L0 14L24 23L8 -4Z" fill="#f34124"/><path d="'+rocket+'" fill="#fff8d9"/><path d="M-10 -23L0 -39L10 -23Z" fill="#fb5630"/><circle cy="-7" r="7" fill="#7ecbf8"/></g>'
const tiles=['#b5e1f5','#ffcad1','#d2ecb2','#ffe8a4','#dedaf9','#facaa3'],edge='#22558a',panel='#fff9ea'
const ribbon='<path fill="#e44529" d="M19 3H51L78 51H46Z"/><path fill="#3774bb" d="M101 3H69L42 51H74Z"/>'
const prizes=[firstTile.replace('translate(60 40)','translate(0 0)'),'<path fill="#fff" d="M-21 30V-30H27V8H-21"/><path d="M-21 -30H-5V-17H11V-30H27V-17H11V-4H27V8H11V-4H-5V8H-21V-4H-5V-17H-21Z" fill="#1b3555"/>','<path d="M-37 -14L10 -10L13 12H-24Z" fill="#ffcd32"/><path d="M12 -19H28L36 0V13H12Z" fill="#ed442a"/><path fill="#92dfff" d="M17 -14H25L30 -2H17Z"/><circle cx="-16" cy="15" r="10" fill="#324054"/><circle cx="23" cy="15" r="10" fill="#324054"/>']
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

function truck(X,Y,z,drive){
 at(X,Y,z)
 for(let x of [-36,32]){
 at(x,0,1,drive);spot(0,0,14,outline);e(0,0,8,'#ccc6b3');line('M-6 0H6','#706859',3);end()}
 at(0,-3+S(drive*3),1)
 shape('M-53 -9H6V-48H41L53 -22V-4H46Q32 -26 18 -5H-22Q-36 -27 -50 -4Z',red)
 shape('M12 -43H38L45 -23H12Z','#90d8fa')
 shape('M-55 -20L-65 -50H-4V-20Z',yellow)
 for(let n=0;n<4;n++)line('M'+(-55+n*13)+' -43l4 16','#c18116',4)
 e(47,-14,5,cream,3);end();end()
}
function car(x,y,z,rear){
 at(x,y,z)
 for(let side of [-1,1])spot(side*31,0,10,outline,13)
 shape('M-39 4V-14L-28 -18L-21 -35H21L28 -18L39 -14V4Z','#327bd2')
 shape('M-23 -17L-17 -31H17L23 -17Z','#b1e6fa')
 for(let side of [-1,1]){
 e(side*28,-7,7,rear?red:cream,4)
 line('M'+side*6+' -15v17',cream,5)}
 if(rear)shape('M-38 -19H38V-14H-38Z',outline)
 end()
}
background=()=>{
 const k=sky([['#59baf6','#dff6ff','#f9dda5'],['#9abae4','#fff0af','#efb67a'],['#f59879','#ffe5ac','#c6dae7'],['#254981','#789fc6','#fef1d4']])
 landscape(k)
 g.fillStyle='#647485';g.fillRect(0,H*.865,W,H*.1);g.fillStyle=cream
 for(let i=-1;i<W/70+2;i++)g.fillRect(i*70-(t*47)%70,H*.925,37,3)
 truck((t*37)%(W+300)-150,H*.89,m/595,t*3)
 car(W+90-(t*73)%(W+180),H*.956,m/530,false)
}
pony=(X,Y,z,dir)=>{
 at(X,Y+S(t*4)*z*3,z,tilt);g.scale(dir,1)
 if(mode==='numbers'){truck(0,17,1.14,t*3);end();return}
 if(mode==='colours'){car(0,20,1.6,false);end();return}
 if(piano){car(0,15,1.35,false);end();return}
 at(0,0,1.45,1.04)
 shape('M-9 15Q-23 26 0 '+(48+S(t*29)*6)+'Q21 27 9 15','#ff8231')
 p('M-6 18L0 39L6 18',yellow)
 shape('M-12 -7Q-29 9 -26 26L0 13L26 26Q29 9 12 -7Z',red)
 shape(rocket,cream);shape('M-10 -23L0 -39L10 -23Z',red)
 spot(0,-6,8,'#59bbf3');e(-2,-9,2.4,'#fff')
 shape('M-12 11H12V18H-12Z','#ef6529')
 end();end()
}
backUnicorn=(x,y,z,run)=>car(x,y-11*z+S(run)*2,z*1.35,true)
candy=(x,y,z,i)=>{
 at(x,y,z,.12*S(t*4+i));star(0,0,37,'#fff',5,outline);star(0,0,31,yellow,5,'#e68c1f')
 star(-4,-6,10,cream);end()
}
friend=(x,y,z,i)=>{
 at(x,y,z,.2*S(t*3))
 shape('M-30 -9H30V9H-30Z','#336fc3');spot(0,0,13,cream);spot(0,0,7,tiles[i%6]);line('M0 -13V-22',outline,3);e(0,-23,4,red);end()
}
arch=(x,y,r,w,k=1)=>{
 for(let i=0;i<32*k;i++){
 let a=pi*(i+.5)/32
 at(x-r*C(a),y-r*S(a),1,a-pi/2)
 for(let j=0;j<2;j++){g.fillStyle=(i+j)%2?outline:cream;g.fillRect(-r*.05,w*(j-1),r*.102,w+.4)}
 end()}
}

root.setProperty('--trim','repeating-linear-gradient(135deg,#fcba48 0 12px,#24374c 12px 24px) top / 100% 6px no-repeat, repeating-linear-gradient(135deg,#fcba48 0 12px,#24374c 12px 24px) bottom / 100% 6px no-repeat')
colors.splice(0,6,'#faf1de','#ffda7c','#f08e48','#ffda7c','#faf1de','#fff')
const tonic=43,tempo=[105,87,118,99],duration=.69,spacing=.102,ratio=1.12,instrument='triangle'
const patterns=[[0,0,-1,2,4,-1,-1,-1],[2,-1,4,-1,2,1,0,-1],[4,-1,-1,4,5,-1,2,-1],[2,-1,0,-1,-1,-1,0,-1]]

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

