// The look of this game: everything is drawn here in code, in one style. Loaded after the shared game, before grownups.js.
// Scoring, speech, timing and purchases stay in the shared game.
;(()=>{
const style=document.createElement('style');style.textContent=`
body{background:#8fd3ff}
button{color:#2559c4;box-shadow:0 5px #8fb1ea,0 9px 16px #1a2a5026}button:focus-visible{outline-color:#2559c4}
#language{color:#22356b;box-shadow:0 4px #8fb1ea}#shelf{color:#22356b;box-shadow:0 3px #8fb1ea}#tune,#grown#grown{color:#2559c4}#tune[aria-pressed=false]:after{background:#2559c4}
#levelStars i{color:#e3e9f3;-webkit-text-stroke-color:#b9c4d6}
body.menu #play,body.menu #learn,body.menu .newMode{border-radius:22px;-webkit-text-stroke:0;text-shadow:0 2px #0a1c3a66}
body.menu #play{background:linear-gradient(#ff7a5c,#e8332c);box-shadow:0 5px #a81f22,0 10px 16px #1a2a5030,inset 0 -5px #0002,inset 0 4px #ffffff55}
body.menu #learn{background:linear-gradient(#4aa3ff,#1f62e0);box-shadow:0 5px #173f9c,0 10px 16px #1a2a5030,inset 0 -5px #0002,inset 0 4px #ffffff55}
body.menu #colours{background:linear-gradient(#2fd08d,#0a9a6a);box-shadow:0 5px #066a4a,0 10px 16px #1a2a5030,inset 0 -5px #0002,inset 0 4px #ffffff55}
body.menu #numbers{background:linear-gradient(#ffb43d,#f07a12);box-shadow:0 5px #a94e06,0 10px 16px #1a2a5030,inset 0 -5px #0002,inset 0 4px #ffffff55}
body.menu #maths{background:linear-gradient(#a583ff,#6d45e0);box-shadow:0 5px #472a9e,0 10px 16px #1a2a5030,inset 0 -5px #0002,inset 0 4px #ffffff55}
body.menu #reading{background:linear-gradient(#35c8e8,#0b8fc0);box-shadow:0 5px #075f85,0 10px 16px #1a2a5030,inset 0 -5px #0002,inset 0 4px #ffffff55}

#studio button{box-shadow:0 4px #8fb1ea}#tools button[aria-pressed=true]{background:#2559c4}
#board{border-color:#22356b;background:#22356b}#board button{border-color:#22356b;background:linear-gradient(#dfe8f4,#fff 40%);box-shadow:inset 0 -7px #cbd6e6}
#board .black{background:linear-gradient(#16243f,#22356b);box-shadow:inset 0 -7px #0e182c}#board span{color:#22356b}
#study{color:#22356b;box-shadow:0 6px #8fb1ea}#study em{color:#e0342c}
#choices .digit{color:#2559c4;box-shadow:0 6px #8fb1ea}
#dots i.miss{background:#b9c4d6}
#medal{background:#10204466;text-shadow:0 3px #22356b,0 0 12px #22356b}
body.menu button.asleep{background:linear-gradient(#c6d0de,#9dabc0)!important;box-shadow:0 5px #76859c,inset 0 -5px #0f1f3a1c,inset 0 4px #ffffff42!important;text-shadow:0 2px #51617a!important}
body.menu button.asleep:after{background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%232559c4' stroke-width='2.6'%3E%3Crect x='5' y='11' width='14' height='9' rx='2' fill='%232559c4'/%3E%3Cpath d='M8 11V8a4 4 0 0 1 8 0v3'/%3E%3C/svg%3E")}
#veil.on{background:#10204499}#card,#card #pad button{color:#22356b}#card h2,#card #say{color:#2559c4}#card small,#card button.link{color:#5b6a80}
#card button{background:#e9eff8;color:#2559c4}#card button.go{background:#2559c4;color:white}#card button.link{background:none}#card #answer{border-color:#2559c4}
`
document.body.append(style)

const line='#2b3f82',dark='#1d2a52',tyre='#2d3550'
colors.splice(0,6,'#ff4a3d','#ff962e','#ffd23c','#35c878','#33aef2','#8c74ff')
// ---- the racing car: flies with two wings and a rocket, drives on the piano road
const eyes=(x,y,z,wide=1)=>{at(x,y,z)
if(happy>0||t%4<.13){e(0,0,15*wide,'#ff7a66',18,dark,4);p(`M${-9*wide} 5Q0 -9 ${9*wide} 5`,null,dark,4.5)}
else{e(0,0,15*wide,'#fff',18,dark,4);e(3,2,10.5*wide,'#3f8df5',13);e(3.5,1,7*wide,'#16244c',9.5);e(6.5,-4.5,4,'#fff',4.6);e(-1,6,2.2,'#fff')}
end()}
function wheel(x,y,r,turn){
e(x,y,r,tyre,r,line,4);e(x,y,r*.79,null,r*.79,'#56618a',2.5)
at(x,y,r/20,turn);e(0,0,11.5,'#ffd23c',11.5,'#e08a12',3)
for(let i=0;i<5;i++){let a=i*pi*2/5;p(`M0 0L${C(a)*8} ${S(a)*8}`,null,'#e08a12',3.4)}
e(0,0,3.4,'#fff');end()}
function flame(x,y,z){at(x,y,z);let k=1+.16*S(t*31)+.1*S(t*19)
p(`M4 -15Q${-34*k} -21 ${-62*k} 1Q${-34*k} 21 4 15Z`,grad(-15,15,'#ff5a36','#ff9a2e','#ff5a36'))
p(`M4 -10Q${-24*k} -13 ${-42*k} 1Q${-24*k} 13 4 10Z`,'#ffd23c');p(`M4 -5Q${-11*k} -6 ${-22*k} 0Q${-11*k} 6 4 5Z`,'#fff');end()}
pony=(X,Y,z,dir)=>{
at(X,Y+S(t*4)*4*z,z,tilt);g.scale(dir,1)
let red=grad(-64,34,'#ff8a72','#fb4338','#d3222c'),fly=!piano||hop>0,turn=t*(fly?5:9)
flame(-95,6,1+.25*(happy>0))
p('M-78 -9H-98Q-104 6 -98 21H-78Z',grad(-9,21,'#eef3fb','#aab7d3'),line,4)
p('M-84 -10L-94 -38',null,line,9);g.beginPath();g.roundRect(-118,-50,46,15,7);paint(grad(-50,-35,'#ffe27a','#ffc021'),line,4)
p('M-88 22Q-98 -14 -66 -22Q-48 -27 -36 -28Q-22 -69 16 -69Q52 -69 62 -31Q99 -27 101 4Q102 27 86 31H-74Q-86 31 -88 22Z',red,line,5)
p('M-90 2Q-20 -9 98 -6L101 7Q-10 4 -90 14Z','#fff')
p('M-24 -29Q-12 -58 14 -58V-31Z',grad(-58,-29,'#d8f5ff','#74cdfa'),line,4);p('M24 -58Q44 -56 51 -32L24 -31Z',grad(-58,-29,'#d8f5ff','#74cdfa'),line,4)
p('M-12 -36L0 -51M31 -37L36 -49',null,'#fffc',5)
p('M-66 -13Q-52 -18 -40 -18',null,'#ffc1b0',6)
e(2,10,17,'#fff',17,line,4);g.fillStyle=line;g.font='900 26px "Arial Rounded MT Bold","Segoe UI",sans-serif';g.textAlign='center';g.textBaseline='middle'
at(2,11);g.scale(dir,1);g.fillText('1',0,0);end()
p('M92 14Q106 14 104 24Q102 33 86 32Z','#e6edf9',line,4)
e(88,-26,11,'#fff',14,dark,4);if(!(happy>0||t%4<.13)){e(91,-25,7,'#3f8df5',9);e(91.5,-25.5,4.6,'#16244c',6.5);e(93,-29,2.6,'#fff')}else{e(88,-26,11,'#ff7a66',14,dark,4);p('M81 -22Q88 -32 95 -22',null,dark,4)}
eyes(61,-23,1.12);e(48,7,10,'#ff9d92',6)
p('M62 9Q75 21 90 9',null,dark,4.5);if(happy>0)p('M62 9Q75 13 90 9Q86 27 75 27Q65 27 62 9Z','#8c1a2c',dark,4)
wheel(-50,32,21,turn);wheel(50,32,21,turn)
at(-22,4,1,.05+.2*S(t*6));p('M10 4Q-2 -34 -38 -56Q-50 -61 -49 -47Q-45 -14 -26 5Q-8 13 10 4Z',grad(-56,8,'#fff','#fff','#cfe2ff'),line,4);p('M-39 -44Q-32 -18 -16 -4M-28 -39Q-20 -18 -6 -5',null,'#a9c3ee',3.5);end()
end()}
function rear(x,y,z,run){at(x,y,z);let b=S(run*2)*1.4
e(0,3,48,'#0c173055',9)
for(let k of [-1,1]){g.beginPath();g.roundRect(k*37-11,-32,22,34,8);paint(tyre,line,4);p(`M${k*37-6} -24H${k*37+6}M${k*37-6} -14H${k*37+6}`,null,'#56618a',3)}
at(0,b)
p('M-41 -14Q-47 -44 -31 -51Q-24 -82 0 -82Q24 -82 31 -51Q47 -44 41 -14Q38 -8 30 -8H-30Q-38 -8 -41 -14Z',grad(-82,-8,'#ff8a72','#fb4338','#d3222c'),line,4.5)
p('M-7 -82H7L10 -8H-10Z','#fff')
p('M-23 -53Q-18 -74 0 -74Q18 -74 23 -53Z',grad(-74,-53,'#d8f5ff','#74cdfa'),line,4)
p('M-46 -62Q-48 -72 -40 -72H40Q48 -72 46 -62L44 -58H-44Z','#ffd23c',line,4)
for(let k of [-1,1]){e(k*28,-34,8.5,'#fff',8.5,line,3);e(k*28,-34,4.5,'#ff5a5a')}
g.beginPath();g.roundRect(-14,-36,28,17,5);paint('#fff',line,3);g.fillStyle=line;g.font='900 14px "Segoe UI",sans-serif';g.textAlign='center';g.textBaseline='middle';g.fillText('1',0,-27)
for(let k of [-1,1])e(k*14,-8,5,'#c9d3e8',4,line,3)
end();end()}
backUnicorn=(x,y,z,run)=>{z=Math.min(z,(y-66)/90);rear(x,y-2*z,z*.94,run)}
// ---- things to collect and friends
candy=(x,y,z,i)=>{at(x,y,z,.16*S(t*2+i))
e(0,0,37,'#fff');for(let k=0;k<12;k++){at(0,0,1,k*pi/6);g.beginPath();g.roundRect(-5,-34.5,10,9,3);paint(tyre);end()}
e(0,0,30,tyre,30,line,3);e(0,0,21,grad(-21,21,'#fff',colors[i%6],colors[i%6]),21,'#fff',3)
p('M-13 -8Q-10 -14 -4 -15',null,'#fff',4);cheeks();end()}
friend=(x,y,z,i)=>{at(x,y,z,.12*S(t*4));i%=5
if(i===0){flame2(0,30);p('M-15 14L-29 32L-10 27ZM15 14L29 32L10 27Z','#ff5a4a',line,3);p('M0 -44Q25 -20 17 25H-17Q-25 -20 0 -44Z',grad(-44,25,'#fff','#e3ecfb'),line,3.5);p('M0 -44Q12 -33 15 -21H-15Q-12 -33 0 -44Z','#ff5a4a',line,3)}
if(i===1){p('M14 14V-19H28L38 0V14Z','#ff5a4a',line,3.5);p('M20 -3V-13H26L31 -3Z','#a8e4ff',line,2.5);p('M-38 14L-34 -27H16V14Z',grad(-27,14,'#ffd45e','#ffa92e'),line,3.5);for(let k of [-1,1])e(k*22,17,9,tyre,9,'#fff',3)}
if(i===2){p('M-40 -31H40',null,line,6);p('M0 -31V-20',null,line,5);p('M22 -4L48 -14V6L22 9Z','#35c878',line,3);e(0,2,28,'#52dd95',23,line,3.5)}
if(i===3){e(0,0,34,null,10,'#ffd23c',6);e(0,0,25,'#a68cff',25,line,3.5);e(-9,-14,4,'#ffffffa0')}
if(i===4){p('M0 -24V-36',null,line,4);e(0,-38,5,'#ff5a4a',5,line,3);for(let k of [-1,1])e(k*29,0,6,'#ffd23c',9,line,3);g.beginPath();g.roundRect(-27,-25,54,48,14);paint(grad(-25,23,'#dff1ff','#8cc8f5'),line,3.5)}
at(i===1?-10:0,i===1?-8:i===0?-6:0);cheeks();end();end()}
function flame2(x,y){at(x,y,.55,-pi/2);flame(0,0,1);end()}
// ---- the world
function clouds(n,y0,y1,k){for(let i=0;i<n;i++)cloud(((W+320)*((i*.381+t*.004)%1))-160,H*(y0+(y1-y0)*(i*.713%1)),m*(.0007+i%3*.0004)*k,'#cfe3fb')}
function hill(x,y,r,h,a,b){let f=grad(y-h,y,a,b);g.beginPath();g.ellipse(x,y,r,h,0,pi,2*pi);paint(f)}
function tree(x,y,z,c){at(x,y,z);p('M0 0V-22',null,'#8a5a3c',8);e(0,-40,20,c,24,'#1f7f5a',3);e(-7,-49,6,'#fff5',8);end()}
function pad(x,y,z){at(x,y,z)
p('M34 0V-108M56 0V-108',null,'#e8643c',5);for(let i=0;i<5;i++)p(`M34 ${-i*22}L56 ${-i*22-22}M56 ${-i*22}L34 ${-i*22-22}`,null,'#e8643c',3);p('M34 -92H16M34 -48H18',null,'#e8643c',5)
p('M-24 -26L-40 2H-18ZM12 -26L28 2H6Z','#ff5a4a',line,3);p('M-6 -134Q24 -96 16 -8H-28Q-36 -96 -6 -134Z',grad(-134,-8,'#fff','#dfe9fa'),line,4);p('M-6 -134Q9 -114 14 -88H-26Q-21 -114 -6 -134Z','#ff5a4a',line,3.5)
e(-6,-64,9,'#74cdfa',9,line,3.5);p('M-28 -28H16',null,'#ffd23c',7);p('M-54 3H70',null,'#8494b8',10);end()}
function plane(x,y,z){at(x,y,z,.05*S(t))
p('M30 6L62 1',null,line,3);at(62,-10+S(t*3)*2);p('M0 -4Q16 -12 32 -4T64 -4V24Q48 32 32 24T0 24Z','#ffd23c','#fff',4);star(32,9,9,'#fff',5);end()
e(-46,0,4,'#fff',26*Math.abs(S(t*22))+6,line,2);p('M-42 -2Q-34 -22 0 -20L30 -16L42 -32H50L46 2Q30 18 -10 18Q-40 16 -42 -2Z',grad(-22,18,'#6cc4ff','#2f7ff0'),line,4)
p('M-22 -17Q-14 -32 6 -19Z','#d8f5ff',line,3);p('M-10 2H20L8 16H-20Z','#fff',line,3);end()}
// A loop of race track where the unicorn has a rainbow.
arch=(x,y,r,w,k=1)=>{let full=w*6,mid=r-full*.42,a0=pi,a1=pi*(1+k)
const ring=(rr,ww,col,dash)=>{g.save();g.lineCap='butt';if(dash)g.setLineDash(dash);g.beginPath();g.arc(x,y,rr,a0,a1);g.strokeStyle=col;g.lineWidth=ww;g.stroke();g.restore()}
ring(mid,full,'#fff');for(let q of [-1,1])ring(mid+q*full*.41,full*.15,'#ff4a3d',[full*.34,full*.34])
ring(mid,full*.66,'#5b6a94');ring(mid,full*.07,'#ffd23c',[full*.32,full*.26])}
background=()=>{
let k=level%4,night=k===2
g.fillStyle=grad(0,H,...[['#3f9bff','#8fdcff','#fff3cf'],['#7f7bf0','#ffb39a','#ffe9a8'],['#28307e','#6f78d8','#ffb9c4'],['#1fb0c9','#a4f0d8','#fff3bd']][k]);g.fillRect(0,0,W,H)
if(night)for(let i=0;i<46;i++)star(W*((i*.618)%1),H*.7*((i*.3577)%1),m*(.004+.008*(1+S(t*2+i))*.5))
let sx=W*(active||mode||piano?.89:.12),sy=H*(mode||piano?.15:active?.25:.335),sr=m*.062
at(sx,sy,1,t*.05);for(let i=0;i<12&&!night;i++){at(0,0,1,i*pi/6);p(`M0 ${-sr*1.3}V${-sr*1.62}`,null,'#ffe98a',sr*.17);end()}end()
e(sx,sy,sr,night?'#fff4cf':'#ffdf58',sr,'#fff9',sr*.14)
clouds(8,.12,.6,1)
g.globalAlpha=active||mode?.32:.75;arch(W*.5,H*.84,W*.5,m*.026);g.globalAlpha=1
let far=night?['#6a78cc','#5262b8']:['#a8e3c4','#74cfa4'],near=night?['#4c8f9e','#2f6f86']:['#8fe07a','#4fbf5c']
for(let i=0;i<4;i++)hill(W*(.05+i*.32),H*.88,m*.36+W*.05,m*(.17+.05*(i%2)),...far)
g.globalAlpha=active?.75:1;pad(W*.15,H*.82,m*.00125);plane(W*.83,H*(mode?.43:.345)+S(t)*7,m*.001);g.globalAlpha=1
for(let i=0;i<5;i++)hill(W*(-.02+i*.26),H*.935,m*.3+W*.05,m*(.13+.04*((i+1)%2)),...near)
for(let i=0;i<4;i++)tree(W*[.05,.42,.68,.95][i],H*(.86+.012*(i%2)),m*.0012,night?'#3b9c7c':'#38b56a')
let y=H*.9,h=H-y
g.fillStyle='#fff';g.fillRect(0,y,W,h);for(let i=-1,u=h*.34,o=(t*0)%1;i<W/u;i+=2){g.fillStyle='#ff4a3d';g.fillRect(i*u,y,u,h*.09)}
g.fillStyle='#5b6a94';g.fillRect(0,y+h*.09,W,h);let u=h*.55;for(let i=-1;i<W/u+2;i++){g.beginPath();g.roundRect(i*u*1.6-(t*40)%(u*1.6),y+h*.5,u*.9,h*.07,4);paint('#ffd23c')}
}
// ---- the title
let bar=0,barAt=0,barW=0
logo=()=>{let wide=W>H*1.2,s=wide?Math.min(H/680,W/1190)*(H<=490&&W<740?.9:1):Math.min(W/595,H/680)*.93;if(t>barAt||W!==barW){barAt=t+1;barW=W;bar=$('sound').getBoundingClientRect().bottom}
at(W/2,Math.max(H*.166,wide?0:bar+6+108*s),s);g.textAlign='center';g.textBaseline='middle'
const word=(txt,wide,y,size,cols,bend)=>{g.font=`900 ${size}px "Arial Rounded MT Bold","Arial Black","Segoe UI",sans-serif`
let ls=[...txt],ww=ls.map(v=>g.measureText(v).width),sum=ww.reduce((a,b)=>a+b),k=wide/sum
for(let pass=0;pass<4;pass++){let pos=-sum/2;ls.forEach((v,i)=>{let u=(pos+ww[i]/2)/sum;pos+=ww[i]
at(u*wide,y+bend*u*u*wide*.22+(pass?0:10),1,u*bend*.39-.05);g.transform(k,0,-.12,1,0,0)
g.lineWidth=[24,24,11,3][pass];g.strokeStyle=['#1d3f9e','#fff','#22356b',cols[i]][pass];g.strokeText(v,0,0)
if(pass===3){g.fillStyle=grad(-size*.4,size*.3,{'#ff4a3d':'#ffa08f','#2f86f5':'#8fc6ff','#ffc021':'#fff0a6'}[cols[i]]||'#fff',cols[i],cols[i]);g.fillText(v,0,0)}end()})}}
word('Ready Set',500,-46,92,['#ff4a3d','#ff4a3d','#ff4a3d','#ff4a3d','#ff4a3d','#fff','#2f86f5','#2f86f5','#2f86f5'],.8)
word('Go!',250,62,122,['#ffc021','#ffc021','#ffc021'],.35)
for(let q of [-1,1]){at(q*188,72,1,q*.16+.05*S(t*3+q));p('M0 48V-44',null,line,7);g.scale(q,1);for(let a=0;a<4;a++)for(let b=0;b<3;b++){g.fillStyle=(a+b)%2?'#fff':'#22356b';g.fillRect(3+a*17,-44+b*15+S(t*4+a)*2.5,17.6,15.5)}end()}
end()}
// ---- the piano road, seen from the driver's seat
pianoPath=(bottom,yline,hz,edges,P)=>{
if(!rhythm)return
for(let i=0;i<5;i++)hill(W*(i*.25),hz+2,W*.2,(hz-60)*(.3+.16*(i%2)),'#a8e3c4','#74cfa4')
g.fillStyle=grad(hz,bottom,'#a5e58a','#4fbf5c');g.fillRect(0,hz,W,bottom+60-hz)
const lane=(a,b,c,d,f)=>{g.beginPath();for(let q of [P(a,c),P(b,c),P(b,d),P(a,d)])g.lineTo(...q);g.closePath();paint(f)}
const far=1+86/(yline-hz),w=(edges[8]-edges[0])/8
lane(edges[0]-w*.4,edges[8]+w*.4,0,far,'#fff');lane(edges[0],edges[8],0,far,grad(hz,bottom,'#7d8cb8','#4a5880'))
white.forEach((n,i)=>{let c=(edges[i]+edges[i+1])/2;lane(c-w*.13,c+w*.13,0,far,hues[i])})
let ph=((rhythmOn?rt:t*.3)*.9)%1
for(let j=0;j<11;j++){let k=(j+ph)/7,a=k*k,b=(k+.072)**2;if(a>far)continue
for(let i of [0,8])lane(edges[i]+(i?0:-w*.4),edges[i]+(i?w*.4:0),a,b,'#ff4a3d')
for(let i=1;i<8;i++)lane(edges[i]-2.4,edges[i]+2.4,a,b,'#fff')
if(j%2===0&&a<1)for(let q of [-1,1]){let [x,y]=P(q<0?edges[0]-w*2.2:edges[8]+w*2.2,a);tree(x,y,.25+a*1.1,'#38b56a')}}
}
pianoPlayer=(bottom,z)=>{let half=125*z,c0=half+(W-2*half)*px;pony(c0,68+Math.max(55,bottom-68)*.58-S(hop/.38*pi)*z*22,z*.86,px>.56?-1:1)}
// ---- small pictures: tyres to count, medals, round pictures
const spokes=Array.from({length:12},(_,i)=>`<rect x="45" y="5" width="10" height="11" rx="3" transform="rotate(${i*30} 50 50)" fill="${tyre}"/>`).join('')
starArt=v=>`<svg viewBox="0 0 100 100" width="100%"><circle cx="50" cy="50" r="47" fill="#fff"/>${spokes}<circle cx="50" cy="50" r="39" fill="${tyre}" stroke="${line}" stroke-width="3"/><circle cx="50" cy="50" r="27" fill="${v?'#87f7db':'#ffd23c'}" stroke="#fff" stroke-width="4"/>${v?`<text x="50" y="62" font-size="33" font-weight="900" font-family="Segoe UI,system-ui" fill="${dark}" text-anchor="middle">${v}</text>`:`<g fill="${dark}"><circle cx="41" cy="47" r="3.6"/><circle cx="59" cy="47" r="3.6"/></g><path d="M43 56Q50 65 57 56" fill="none" stroke="${dark}" stroke-width="3.4" stroke-linecap="round"/><circle cx="34" cy="54" r="3.4" fill="#ff8a72"/><circle cx="66" cy="54" r="3.4" fill="#ff8a72"/>`}</svg>`
const oldMedal=medalArt,oldPicture=picture,oldBalloon=balloonArt
medalArt=(k,n=0)=>oldMedal(k,n).replace('#ff5b9b','#ff4a3d').replace('#5a8cff','#2f86f5').replaceAll('#6b4086',line)
picture=i=>oldPicture(i).replaceAll('#6b4086',line).replaceAll('#493055',dark)
balloonArt=i=>oldBalloon(i).replaceAll('#402351',dark).replaceAll('#805993','#5b6a94')
shelf()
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
