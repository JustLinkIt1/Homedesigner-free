// Loaded after the original script. Keep scoring, speech, timing and purchases in the shared game.
;(() => {
const outline='#183752', cream='#fff8e6', red='#ef4733', yellow='#ffc942'
const rocket='M-12 17Q-20 -19 0 -39Q20 -19 12 17Z'
const firstTile='<g transform="translate(60 40) rotate(34) scale(.93)"><path d="M-7 14L0 43L9 14" fill="#ffb02c"/><path d="M-8 -4L-24 23L0 14L24 23L8 -4Z" fill="#f34124"/><path d="'+rocket+'" fill="#fff8d9"/><path d="M-10 -23L0 -39L10 -23Z" fill="#fb5630"/><circle cy="-7" r="7" fill="#7ecbf8"/></g>'
const tiles=['#ec4030','#216ce0','#009d86','#ed7812','#7844bf','#018cb5'],edge='#22558a',panel='#fff9ea'
const ribbon='<path fill="#e44529" d="M19 3H51L78 51H46Z"/><path fill="#3774bb" d="M101 3H69L42 51H74Z"/>'
const prizes=[firstTile.replace('translate(60 40)','translate(0 0)'),'<path fill="#fff" d="M-21 30V-30H27V8H-21"/><path d="M-21 -30H-5V-17H11V-30H27V-17H11V-4H27V8H11V-4H-5V8H-21V-4H-5V-17H-21Z" fill="#1b3555"/>','<path d="M-37 -14L10 -10L13 12H-24Z" fill="#ffcd32"/><path d="M12 -19H28L36 0V13H12Z" fill="#ed442a"/><path fill="#92dfff" d="M17 -14H25L30 -2H17Z"/><circle cx="-16" cy="15" r="10" fill="#324054"/><circle cx="23" cy="15" r="10" fill="#324054"/>']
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
const item='<circle cx="50" cy="50" r="47" fill="#19263c" stroke="#fff" stroke-width="3"/><circle cx="50" cy="50" r="40" fill="none" stroke="#4a5970" stroke-width="8" stroke-dasharray="10 4"/><circle cx="50" cy="50" r="29" fill="#475e79" stroke="#101c2d" stroke-width="6"/><circle cx="50" cy="50" r="24" fill="#e6f4ff" stroke="#abc2d7" stroke-width="3"/>'+[0,60,120,180,240,300].map(a=>'<path transform="rotate('+a+' 50 50)" d="M44 32Q50 29 56 32L53 40H47Z" fill="#344960"/>').join('')+'<circle cx="50" cy="50" r="8" fill="#f35128" stroke="#b12519" stroke-width="2"/>'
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
const launch=new Image();launch.src='menu-0.webp'
function menuMotion({w,x,tall,y,floor,space}){
 const z=Math.min(w/375,1.8)
 if(space>27){
  const h=Math.min(z*54,space*.64),road=floor-h*.36
  g.save();g.beginPath();g.rect(0,0,tall?W:W*.46,H);g.clip();g.fillStyle='#374b61';g.fillRect(0,road,W,h*.42)
  g.fillStyle='#fff7bd'
  for(let i=0;i<W+32;i+=48)g.fillRect(i,road+h*.24,26,2)
  for(const [sprite,speed,offset] of [[tipper,.103,.25],[roadster,.186,.75]]){
   const cx=((t*speed+offset)%1)*((tall?W:W*.46)+4*h)-2*h
   if(sprite.naturalWidth)g.drawImage(sprite,cx-h*.65,road-h*.82+S(t*16)*z,h*1.3,h)
  }
  g.restore()
 }
 const u=(t*.145)%1
 if(u<.55&&launch.naturalWidth){
  const cx=x+w*(.32+.34*u),cy=y-w*(.1+1.25*u)
  for(let i=0;i<6;i++)e(cx-i*4*z,cy+i*6*z,(2+i)*z,'#ffffffab')
  at(cx,cy,z,-.48);g.drawImage(launch,-21,-26,42,52);end()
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
 if(mode==='numbers'){if(tipper.naturalWidth)g.drawImage(tipper,-76,-55,152,125);else truck(0,17,1.14,t*3);end();return}
 if(mode==='colours'){if(roadster.naturalWidth)g.drawImage(roadster,-78,-55,156,117);else car(0,20,1.6,false);end();return}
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
const racer=new Image(),roadster=new Image(),tipper=new Image()
racer.src='race.webp';roadster.src='roadster.webp';tipper.src='tipper.webp'
function drive(x,y,w){
 if(!racer.naturalWidth)return car(x,y,w/80,true)
 const h=w*racer.naturalHeight/racer.naturalWidth
 e(x,y,w*.5,'#132b425a',h*.1)
 g.drawImage(racer,x-w/2,y-h+1.6*S(t*14),w,h)
}
pianoPath=function(bottom,line,hz,edges,P){
 const span=line-hz
 if(span<2)return
 g.save()
 // Extend the coastline to the horizon, then draw road markings in perspective.
 if(scene.naturalWidth){
  const h=Math.max(hz*1.12,W*.62)
  g.drawImage(scene,0,hz-h*.95,W,h)
 }
 g.fillStyle=grad(hz,bottom,'#bdd969','#609549')
 g.fillRect(0,hz,W,bottom+60-hz)
 const stripe=(a,b,c,d,fill)=>{
  g.beginPath()
  for(let q of [P(a,c),P(b,c),P(b,d),P(a,d)])g.lineTo(...q)
  g.closePath();paint(fill)
 }
 const extent=1+86/span
 stripe(edges[0]-22,edges[8]+22,0,extent,'#fff8cd')
 stripe(edges[0],edges[8],0,extent,grad(hz,bottom,'#70809a','#34435a'))
 const phase=(t*.73)%1
 for(let i=0;i<9;i++){
  const x=edges[i],outer=i===0||i===8
  if(outer)stripe(x-3,x+3,0,extent,'#ffcb41')
  for(let j=0;j<11;j++){
   const k=(j+phase)/7
   const start=k*k,stop=(k+.072)**2
   if(start>extent)continue
   if(outer){
    stripe(x+(i?4:-21),x+(i?21:-4),start,stop,'#fa4b32')
    if(j%2===0&&start<1){
     let [u,v]=P(x+(i?95:-95),start)
     const r=6+start*25
     g.fillStyle='#885236';g.fillRect(u-r*.17,v-r*1.1,r*.34,r*1.1)
     e(u,v-r*1.45,r,'#377b45',r*1.2);e(u-r*.25,v-r*1.85,r*.73,'#8dc646')
    }
   }else stripe(x-2.6,x+2.6,start,stop,'#fff9e6')
  }
 }
 if(!rhythm){
  const n=target(),i=white.indexOf(n)
  if(i>=0)stripe(edges[i],edges[i+1],0,1.04,'#ffdd544a')
  for(let j=0;j<8;j++){
   const x=laneX(white[j]),r=Math.min((edges[1]-edges[0])*.25,20)
   e(x,line,r,hues[j],r*.6,'#fff',2)
  }
 }
 g.restore()
}
pianoPlayer=function(bottom,z){
 let w=Math.min(z*120,(laneX(2)-laneX(0))*1.56)
 drive(W/2+(px-.5)*(laneX(12)-laneX(0))*8/7*.78,bottom-44-S(hop/.38*pi)*z*16,w)
}
backUnicorn=(x,y,z)=>drive(x,y+6,Math.min(z*79,(laneX(2)-laneX(0))*1.2))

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

