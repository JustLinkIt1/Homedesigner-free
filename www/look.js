// The look of this game: everything is drawn here in code, in one style. Loaded after the shared game, before grownups.js.
// Scoring, speech, timing and purchases stay in the shared game.
;(()=>{
const style=document.createElement('style');style.textContent=`
body{background:#a5ecdf}
button{color:#1c7a4c;box-shadow:0 5px #7cc493,0 9px 16px #17402a26}button:focus-visible{outline-color:#1c7a4c}
#language{color:#5a3418;box-shadow:0 4px #7cc493}#shelf{color:#5a3418;box-shadow:0 3px #7cc493}#tune,#grown#grown{color:#1c7a4c}#tune[aria-pressed=false]:after{background:#1c7a4c}
#levelStars i{color:#e3e9f3;-webkit-text-stroke-color:#b9c4d6}
body.menu #play,body.menu #learn,body.menu .newMode{border-radius:99px;-webkit-text-stroke:0;text-shadow:0 2px #3a1c0a66}
body.menu #play{background:linear-gradient(#ff9a4d,#ef5f1f);box-shadow:0 5px #a83c0c,0 10px 16px #17402a30,inset 0 -5px #0002,inset 0 4px #ffffff55}
body.menu #learn{background:linear-gradient(#39c6b6,#0c8f8b);box-shadow:0 5px #07605e,0 10px 16px #17402a30,inset 0 -5px #0002,inset 0 4px #ffffff55}
body.menu #colours{background:linear-gradient(#7ccf45,#3f9a26);box-shadow:0 5px #296a16,0 10px 16px #17402a30,inset 0 -5px #0002,inset 0 4px #ffffff55}
body.menu #numbers{background:linear-gradient(#ffcb3d,#ef9a0c);box-shadow:0 5px #a86404,0 10px 16px #17402a30,inset 0 -5px #0002,inset 0 4px #ffffff55}
body.menu #maths{background:linear-gradient(#f07bb0,#d23f82);box-shadow:0 5px #8f2456,0 10px 16px #17402a30,inset 0 -5px #0002,inset 0 4px #ffffff55}
body.menu #reading{background:linear-gradient(#a98af0,#7550d0);box-shadow:0 5px #4c3192,0 10px 16px #17402a30,inset 0 -5px #0002,inset 0 4px #ffffff55}

#studio button{box-shadow:0 4px #7cc493}#tools button[aria-pressed=true]{background:#1c7a4c}
#board{border-color:#5a3418;background:#5a3418}#board button{border-color:#5a3418;background:linear-gradient(#f4ecdc,#fff 40%);box-shadow:inset 0 -7px #e6d9c2}
#board .black{background:linear-gradient(#3a2010,#5a3418);box-shadow:inset 0 -7px #24130a}#board span{color:#5a3418}
#study{color:#5a3418;box-shadow:0 6px #7cc493}#study em{color:#d9480f}
#choices .digit{color:#1c7a4c;box-shadow:0 6px #7cc493}
#dots i.miss{background:#b9c4d6}
#medal{background:#1d3a2266;text-shadow:0 3px #5a3418,0 0 12px #5a3418}
body.menu button.asleep{background:linear-gradient(#c6d0de,#9dabc0)!important;box-shadow:0 5px #76859c,inset 0 -5px #0f1f3a1c,inset 0 4px #ffffff42!important;text-shadow:0 2px #51617a!important}
body.menu button.asleep:after{background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%231c7a4c' stroke-width='2.6'%3E%3Crect x='5' y='11' width='14' height='9' rx='2' fill='%231c7a4c'/%3E%3Cpath d='M8 11V8a4 4 0 0 1 8 0v3'/%3E%3C/svg%3E")}
#veil.on{background:#1d3a2299}#card,#card #pad button{color:#5a3418}#card h2,#card #say{color:#1c7a4c}#card small,#card button.link{color:#5b6a80}
#card button{background:#e9f6ec;color:#1c7a4c}#card button.go{background:#1c7a4c;color:white}#card button.link{background:none}#card #answer{border-color:#1c7a4c}
`
document.body.append(style)


const line='#6b3a1c',dark='#3b1f0f',fur=['#c57a43','#9c5429'],tan='#ffe0b5'
colors.splice(0,6,'#ff6b3d','#ffb02e','#ffe14a','#7fd04a','#2fbfae','#f27bb4')
// ---- the monkey: swings on a vine, one arm up
function vine(x0,y0,x1,y1,w,sway=0){let q=`M${x0} ${y0}Q${(x0+x1)/2+sway} ${(y0+y1)/2} ${x1} ${y1}`;p(q,null,'#2f6b2c',w+5);p(q,null,'#6fbf3f',w);p(q,null,'#b6e67a',w*.3)}
function leaf(x,y,z,a,c='#4cae4a'){at(x,y,z,a);p('M0 0Q-26 -26 0 -62Q26 -26 0 0Z',c,'#2f6b2c',3);p('M0 -4V-46',null,'#2f6b2c66',2.5);end()}
function limb(d,w,c=fur[0]){p(d,null,line,w+7);p(d,null,c,w)}
function ear(x,y,r){e(x,y,r,fur[0],r,line,4);e(x,y,r*.6,'#ffb58a')}
function head(){
ear(-43,-2,17);ear(47,-6,15)
p('M-42 -6Q-42 -52 4 -52Q48 -52 48 -8Q50 38 6 40Q-42 40 -42 -6Z',grad(-52,40,'#d58a50',fur[0],fur[1]),line,4)
p('M-10 -50Q-20 -74 2 -74Q-4 -64 6 -62Q14 -76 26 -66Q14 -62 18 -50Z',fur[1],line,4)
p('M6 -26Q-6 -40 -20 -34Q-36 -26 -30 -4Q-38 4 -32 18Q-22 36 8 36Q38 36 44 18Q48 4 42 -4Q48 -28 32 -35Q18 -40 6 -26Z',tan)
if(happy>0||t%4<.13){p('M-24 -6Q-14 -20 -4 -6',null,dark,5);p('M17 -6Q27 -20 36 -6',null,dark,5)}
else for(let [x,k] of [[-13,1],[26,.94]]){e(x,-10,12*k,dark,15.5*k);e(x+1.5,-7,9*k,'#8a4a20',10*k);e(x+1,-10,7.5*k,'#2a130a',9.5*k);e(x+5,-16,4.4*k,'#fff',5*k);e(x-3,-3,2.4*k,'#fff')}
e(-27,9,8,'#ff9d8a',5.5);e(38,9,7,'#ff9d8a',5.5)
e(4,5,2.4,dark,1.8);e(12,5,2.4,dark,1.8)
if(happy>0)p('M-8 14Q8 19 25 13Q23 32 8 32Q-6 32 -8 14Z','#a3283a',dark,4);else p('M-7 14Q8 28 24 13',null,dark,4.5)}
pony=(X,Y,z,dir)=>{if(mode)Y+=11*z
let a=tilt+.1*S(t*2.2),k=S(t*4.4)
const menu=!active&&!mode&&!piano,put=()=>{at(X,Y+S(t*4)*4*z,z,a);g.scale(dir,1)}
put();let far=-(H/z*1.8+300);vine(-34,-84,-34+Math.tan(a)*far*dir*-1,far,9);if(menu){end();title();put()}p('M-34 -84Q-40 -50 -30 -26',null,'#2f6b2c',11);p('M-34 -84Q-40 -50 -30 -26',null,'#6fbf3f',6)
leaf(-34,-116,.62,-1.15);leaf(-34,-128,.62,1.15,'#7ccb4c')
let tail=`M-34 44Q-74 ${58+k*5} -86 ${26+k*6}Q-92 ${-4+k*6} -70 ${-6+k*5}Q-54 ${-4+k*5} -62 ${12+k*5}`;limb(tail,9,fur[1])
limb(`M22 14Q50 ${10+k*7} 72 ${-14+k*9}`,14,fur[1]);e(76,-18+k*9,9.5,tan,9.5,line,4)
limb(`M8 50Q30 ${66+k*6} 46 ${54+k*10}`,17,fur[1]);p(`M38 ${50+k*10}Q54 ${36+k*10} 62 ${50+k*10}Q66 ${64+k*10} 50 ${66+k*10}Q38 ${64+k*10} 38 ${50+k*10}Z`,tan,line,4)
p('M-36 34Q-38 -6 -4 -6Q32 -6 32 32Q32 64 -2 64Q-34 64 -36 34Z',grad(-6,64,fur[0],fur[1]),line,4);e(2,34,20,tan,22)
limb(`M-18 52Q-26 ${78-k*5} -8 ${82-k*8}`,17);p(`M-14 ${74-k*8}Q4 ${66-k*8} 12 ${78-k*8}Q12 ${92-k*8} -4 ${92-k*8}Q-16 ${90-k*8} -14 ${74-k*8}Z`,tan,line,4)
p(`M-22 2Q-52 ${2+k*4} -66 ${-12+k*8}Q-58 ${4+k*6} -72 ${14+k*8}Q-46 ${20+k*4} -20 12Z`,'#ff5a4a',line,4)
limb('M-22 12Q-42 -28 -34 -78',15);
p('M-26 0Q4 18 34 0L30 14Q4 28 -26 14Z','#ff6b57',line,4)
at(12,-36,1,.05*S(t*4)-a*.4);head();end()
e(-34,-84,11,tan,11,line,4);p('M-41 -86H-29M-41 -80H-29',null,line,2.5)
end()}
backUnicorn=(x,y,z,run)=>{z=Math.min(z,(y-66)/118);at(x,y-3*z,z*.86);let k=S(run)
e(0,3,30,'#0c2a1555',7)
limb(`M8 -30Q40 ${-34+k*4} 34 -56Q30 -68 22 -58`,7,fur[1])
for(let q of [-1,1]){limb(`M${q*18} -58Q${q*44} -66 ${q*42} ${-92-k*q*5}`,11);e(q*42,-96-k*q*5,7.5,tan,7.5,line,3.5);limb(`M${q*11} -20V${-6-Math.max(0,q*k)*9}`,12);e(q*13,-3-Math.max(0,q*k)*9,10,tan,6,line,3.5)}
p('M-24 -36Q-24 -72 0 -72Q24 -72 24 -36Q24 -14 0 -14Q-24 -14 -24 -36Z',grad(-72,-14,fur[0],fur[1]),line,4)
p('M-20 -66Q0 -56 20 -66L18 -56Q0 -46 -18 -56Z','#ff6b57',line,3.5);p(`M4 -56L${14+k*3} -34L2 -38Z`,'#ff5a4a',line,3.5)
for(let q of [-1,1])ear(q*31,-90,11);p('M-31 -92Q-31 -124 0 -124Q31 -124 31 -92Q31 -62 0 -62Q-31 -62 -31 -92Z',grad(-124,-62,'#d58a50',fur[0],fur[1]),line,4)
p('M-9 -122Q-16 -138 0 -138Q-3 -131 4 -130Q10 -139 17 -132Q9 -129 11 -121Z',fur[1],line,3.5);end()}
// ---- things to collect and friends
const peel='M24 -36Q48 14 6 34Q-20 44 -38 26Q-42 18 -34 16Q4 18 10 -32Z'
candy=(x,y,z,i)=>{at(x,y,z,-.1+.17*S(t*2+i))
p(peel,null,'#fff',12);p('M10 -32L8 -45L20 -47L24 -36Z','#8a5a2c','#fff',9);p('M10 -32L8 -45L20 -47L24 -36Z','#8a5a2c',line,3)
p(peel,grad(-36,36,'#fff07a','#ffd62e','#ffb51e'),line,3.5);p('M-30 22Q12 24 18 -26',null,'#fff8b8',4)
at(10,9,.92,-.5);cheeks();end();end()}
friend=(x,y,z,i)=>{at(x,y,z,.12*S(t*4));i%=5;let f=.72+.28*C(t*11)
if(i===0){for(let q of [-1,1]){at(0,0);g.scale(q*f,1);e(22,-12,17,'#f27bb4',18,line,3);e(18,13,12,'#ffb02e',12,line,3);e(23,-13,7,'#ffd4e8');end()}p('M-3 -18Q-8 -32 -15 -34M3 -18Q8 -32 15 -34',null,line,3);e(0,0,13,'#ffe14a',20,line,3)}
if(i===1){for(let q of [-1,1])e(q*17,-20,11,'#7fd04a',11,line,3.5);e(0,2,31,'#7fd04a',24,line,3.5);for(let q of [-1,1]){e(q*17,-21,6,'#fff',6);e(q*17,-20,3.2,dark,3.6)}}
if(i===2){p('M-12 26L-26 40L-6 34Z','#2f86f5',line,3);e(0,2,25,'#33aef2',28,line,3.5);p('M-6 -26Q-10 -40 2 -38Q8 -44 10 -26Z','#ffe14a',line,3);p('M-20 2Q-34 20 -14 26Q-8 10 -20 2Z','#ffb02e',line,3);p('M18 -6Q40 -10 38 8Q36 16 30 12Q28 4 18 6Z','#ffb02e',line,3)}
if(i===3){for(let q of [-1,1])e(q*18,-18,9,'#ffb02e',9,line,3);e(0,0,28,'#ffb02e',25,line,3.5);p('M-6 -23V-14M4 -24V-13M-26 -4H-20M26 -4H20M-25 6H-19M25 6H19',null,line,3.5)}
if(i===4){e(0,4,27,'#ff5a4a',25,line,3.5);p('M0 -20V-8',null,line,3);for(let q of [-1,1]){e(q*17,-6,5,line);e(q*20,14,4.5,line)}p('M-8 -20Q-10 -32 -16 -34M8 -20Q10 -32 16 -34',null,line,3)}
at(0,i===0?-3:4,i===0?.72:1);cheeks();end();end()}
// ---- the world
function clouds(n,y0,y1,k){for(let i=0;i<n;i++)cloud(((W+320)*((i*.381+t*.004)%1))-160,H*(y0+(y1-y0)*(i*.713%1)),m*(.0007+i%3*.0004)*k,'#cdeee6')}
function hill(x,y,r,h,a,b){let f=grad(y-h,y,a,b);g.beginPath();g.ellipse(x,y,r,h,0,pi,2*pi);paint(f)}
function palm(x,y,z,f=1){at(x,y,z);g.scale(f,1);p('M0 0Q-10 -60 16 -112',null,line,17);p('M0 0Q-10 -60 16 -112',null,'#b97a45',11);p('M-8 -22L4 -20M-7 -46L5 -44M-2 -70L10 -68M6 -92L17 -88',null,line,3)
for(let [a,c] of [[-1.9,'#3f9a44'],[1.9,'#3f9a44'],[-1.15,'#54b54c'],[1.15,'#54b54c'],[-.35,'#74cc55'],[.4,'#74cc55']]){at(16,-114,1,a+.04*S(t*1.4+a));p('M0 0Q-26 -34 6 -78Q26 -36 0 0Z',c,'#2f6b2c',3);end()}
e(9,-108,7,'#8a5a2c',7,line,3);e(21,-105,7,'#8a5a2c',7,line,3);end()}
function treehouse(x,y,z){at(x,y,z)
p('M-14 4Q-6 -60 -16 -96H22Q10 -56 24 4Z',grad(-96,4,'#c58a54','#9a6236'),line,4)
for(let [a,b,r,c] of [[-44,-128,34,'#4cae4a'],[46,-124,36,'#4cae4a'],[0,-160,46,'#66c04c']])e(a,b,r,c,r*.86,'#2f6b2c',3.5)
g.beginPath();g.roundRect(-34,-122,68,44,6);paint(grad(-122,-78,'#ffd88a','#f0ae55'),line,4);p('M-46 -118L0 -154L46 -118Z','#ff6b57',line,4);p('M-10 -78V-98A10 10 0 0 1 10 -98V-78Z','#7a4524',line,3);e(24,-101,6,'#a8e9ff',6,line,3)
p('M-46 -76H46',null,line,8);p('M30 -72V0M46 -72V0M30 -56H46M30 -38H46M30 -20H46',null,'#8a5a2c',4);end()}
function toucan(x,y,z){at(x,y,z,.05*S(t));g.scale(-1,1);let w=S(t*7)
p('M-30 6L-62 18L-58 2L-66 -8L-30 -8Z','#2c4a57',line,3.5);e(-4,0,32,'#2f5563',23,line,4);p('M6 -14Q24 -30 38 -14Q40 6 22 14Q8 12 6 -14Z','#fff6df',line,3)
p('M34 -22Q72 -34 78 -4Q80 8 74 8Q62 -6 36 -2Z',grad(-28,8,'#ffd23c','#ff7a2e'),line,3.5);e(27,-13,5,dark);e(28.5,-15,1.8,'#fff')
at(-8,-6,1,w*.45);p('M12 4Q-10 -48 -40 -40Q-36 -10 -12 8Z','#3f7383',line,3.5);end();end()}
function falls(x,y0,y1,w){let f=g.createLinearGradient(x-w/2,0,x+w/2,0);f.addColorStop(0,'#8fe0f5');f.addColorStop(.5,'#eafcff');f.addColorStop(1,'#8fe0f5')
g.beginPath();g.moveTo(x-w*.42,y0);g.lineTo(x+w*.42,y0);g.lineTo(x+w*.6,y1);g.lineTo(x-w*.6,y1);g.closePath();paint(f)
g.save();g.clip();for(let i=0;i<7;i++)for(let j=0;j<4;j++){let a=(j/4+t*.42+i*.37)%1;g.beginPath();g.roundRect(x+(i-3)*w*.15*(1+a*.35)-w*.02,y0+(y1-y0)*(a*1.2-.15),w*.045,(y1-y0)*.13,w);paint('#ffffffcc')}g.restore()
for(let i=0;i<5;i++)e(x+(i-2)*w*.28,y1,w*.2+w*.03*S(t*3+i),'#ffffffd8',w*.12)}
// A garland of leaves and flowers where the unicorn has a rainbow.
arch=(x,y,r,w,k=1)=>{let mid=r-w*2.4;g.beginPath();g.arc(x,y,mid,pi,pi*(1+k));paint(null,'#2f6b2c',w*1.5);g.beginPath();g.arc(x,y,mid,pi,pi*(1+k));paint(null,'#6fbf3f',w*.9)
let n=22;for(let i=0;i<=n*k;i++){let a=pi*i/n;leaf(x-mid*C(a),y-mid*S(a),w/19,a-pi/2+(i%2?.9:-.9)*1.3,['#4cae4a','#7ccb4c'][i%2])
if(i%4===2)flower(x-mid*C(a),y-mid*S(a),w/9,colors[(i/4|0)*2%6])}}
function flower(x,y,z,c){at(x,y,z);for(let i=0;i<5;i++)e(9*S(i*1.257),-9*C(i*1.257),7.5,c,7.5,'#fff',1.6);e(0,0,5.5,'#ffe14a',5.5,'#fff',1.4);end()}
background=()=>{
let k=level%4,night=k===2,quiet=active||mode
g.fillStyle=grad(0,H,...[['#38bfd8','#a5ecdf','#fff6c8'],['#ff9f7a','#ffd59a','#fff3b8'],['#2f4a94','#7a9bd8','#ffcfc0'],['#58c08a','#c4f0b8','#fff6c8']][k]);g.fillRect(0,0,W,H)
if(night)for(let i=0;i<46;i++)star(W*((i*.618)%1),H*.7*((i*.3577)%1),m*(.004+.008*(1+S(t*2+i))*.5))
let sx=W*(quiet||piano?.89:.13),sy=H*(mode||piano?.15:active?.24:.33),sr=m*.06
at(sx,sy,1,t*.05);for(let i=0;i<12&&!night;i++){at(0,0,1,i*pi/6);p(`M0 ${-sr*1.3}V${-sr*1.62}`,null,'#fff0a0',sr*.17);end()}end();e(sx,sy,sr,night?'#fff4cf':'#ffe25c',sr,'#fff9',sr*.14)
clouds(7,.14,.55,1)
let a=night?['#5f86a8','#4a7090']:['#b4ead0','#86d8b8'],b=night?['#3f7a74','#2d6460']:['#8bdb8f','#55bd72'],c=night?['#2c6a4a','#1f523a']:['#6fcf5c','#3da24a']
for(let i=0;i<4;i++)hill(W*(.02+i*.32),H*.84,m*.3+W*.06,m*(.3+.09*((i+1)%2)),...a)
let fx=W*.6,fw=m*.17;g.globalAlpha=quiet?.85:1
hill(W*.6,H*.875,m*.34+W*.03,m*.42,...b);falls(fx,H*.875-m*.395,H*.885,fw)
for(let i=0;i<4;i++)if(i!==2)hill(W*(i*.36-.04),H*.9,m*.26+W*.05,m*(.19+.05*(i%2)),...b)
palm(W*.93,H*.9,m*.00165,-1);treehouse(W*.15,H*.89,m*.0015);g.globalAlpha=1
toucan(W*.85,H*(mode?.44:.355)+S(t)*8,m*.00095)
g.fillStyle=grad(H*.875,H,'#7fe3ee','#2fa9cf');g.fillRect(0,H*.88,W,H*.12)
for(let i=0;i<9;i++){let x=W*((i*.37+t*.012*(1+i%2))%1.1)-W*.05,y=H*(.9+.028*(i%3));g.beginPath();g.roundRect(x,y,m*.07,m*.007,4);paint('#ffffffb0')}
for(let i=0;i<Math.ceil(W/(m*.22))+1;i++)hill(i*m*.24,H+m*.02,m*.16,m*(.085+.03*(i%2)),...c)
for(let q of [-1,1]){at(q<0?0:W,H,m/440);g.scale(-q,1);for(let i=0;i<6;i++)leaf(4+i*5,14,1.75-i*.14,.12+i*.27+.04*S(t*1.3+i),['#3f9a44','#54b54c','#74cc55'][i%3]);flower(40,-34,1.2,'#ff6b57');flower(74,-14,1,'#f27bb4');end()}
if(!piano)for(let i=0;i<7;i++){let x=W*(.03+i*.157),l=m*(.05+.035*((i*3)%4)),v=.03*m*S(t*1.1+i)*.4;vine(x,-8,x+v,l,m*.006);leaf(x+v,l-4,m*.0008,pi+.3*S(t+i),['#4cae4a','#7ccb4c'][i%2]);leaf(x+v*.5,l*.5,m*.0006,1.9,'#54b54c')}
}
// ---- the title
let bar=0,barAt=0,barW=0
logo=()=>{}
const title=()=>{let wide=W>H*1.2,s=wide?Math.min(H/680,W/1190)*(H<=490&&W<740?.9:1):Math.min(W/595,H/680)*.93;if(t>barAt||W!==barW){barAt=t+1;barW=W;bar=$('sound').getBoundingClientRect().bottom}
at(W/2,Math.max(H*.166,wide?0:bar+6+108*s),s);g.textAlign='center';g.textBaseline='middle'
const word=(txt,wide,y,size,cols,bend)=>{g.font=`900 ${size}px "Arial Rounded MT Bold","Arial Black","Segoe UI",sans-serif`
let ls=[...txt],ww=ls.map(v=>g.measureText(v).width),sum=ww.reduce((a,b)=>a+b),k=wide/sum
for(let pass=0;pass<4;pass++){let pos=-sum/2;ls.forEach((v,i)=>{let u=(pos+ww[i]/2)/sum;pos+=ww[i]
at(u*wide,y+bend*u*u*wide*.22+(pass?0:10),1,u*bend*.39);g.scale(k,1)
g.lineWidth=[24,24,11,3][pass];g.strokeStyle=['#2f7a3a','#fff',line,cols[1]][pass];g.strokeText(v,0,0)
if(pass===3){g.fillStyle=grad(-size*.4,size*.3,...cols);g.fillText(v,0,0)}end()})}}
word('Banana',490,-42,112,['#fff3a0','#ffd028','#ffb01e'],1)
word('Swing & Learn',430,66,62,['#c9f08a','#5cbb45','#2f9a3c'],1)
end()}
// ---- the piano: eight vines, one above each key
pianoPath=(bottom,yline,hz,edges)=>{
if(!rhythm)return
g.fillStyle=grad(0,bottom,'#2a9d8f','#4fc08a','#8fdc7c');g.fillRect(0,0,W,bottom+60)
let w=(edges[8]-edges[0])/8
for(let i=0;i<8;i++){let x=(edges[i]+edges[i+1])/2,q=Math.min(w*.16,11)
if(i%2){g.fillStyle='#ffffff1c';g.fillRect(edges[i],0,w,bottom+60)}
g.globalAlpha=.55;g.fillStyle=grad(yline-w*3,yline,'#ffffff00',hues[i]);g.fillRect(edges[i]+w*.12,yline-w*3,w*.76,w*3);g.globalAlpha=1
vine(x,-10,x,yline,q,w*.18*S(t*1.4+i));for(let j=0;j<4;j++)leaf(x,yline*(j+.6+(i%3)*.2)/4.6,Math.min(.45,w*.0085),(j+i)%2?1.25:-1.25,['#54b54c','#7ccb4c'][j%2])}
}
pianoPlayer=(bottom,z)=>{let half=125*z,c0=half+(W-2*half)*px;pony(c0,68+Math.max(55,bottom-68)*.6-S(hop/.38*pi)*z*22,z*.86,px>.56?-1:1)}
// ---- small pictures: bananas to count, medals, round pictures
starArt=v=>`<svg viewBox="0 0 100 100" width="100%"><g transform="translate(47 54) scale(.98)" stroke-linejoin="round" stroke-linecap="round"><path d="M10 -32L8 -45L20 -47L24 -36Z" fill="#8a5a2c" stroke="#fff" stroke-width="10"/><path d="${peel}" fill="none" stroke="#fff" stroke-width="13"/><path d="M10 -32L8 -45L20 -47L24 -36Z" fill="#8a5a2c" stroke="${line}" stroke-width="3"/><path d="${peel}" fill="${v?'#b8f0a0':'#ffd62e'}" stroke="${line}" stroke-width="3.6"/>${v?'':`<path d="M-30 22Q12 24 18 -26" fill="none" stroke="#fff8b8" stroke-width="4"/><g transform="translate(10 9) rotate(-28)" fill="${dark}"><circle cx="-8" cy="0" r="3.4"/><circle cx="8" cy="0" r="3.4"/><path d="M-4 5Q0 11 4 5" fill="none" stroke="${dark}" stroke-width="2.6"/><circle cx="-14" cy="5" r="3" fill="#ff9d8a"/><circle cx="14" cy="5" r="3" fill="#ff9d8a"/></g>`}</g>${v?`<circle cx="50" cy="58" r="24" fill="#fff" stroke="${line}" stroke-width="3"/><text x="50" y="69" font-size="31" font-weight="900" font-family="Segoe UI,system-ui" fill="${dark}" text-anchor="middle">${v}</text>`:''}</svg>`
const oldMedal=medalArt,oldPicture=picture,oldBalloon=balloonArt
medalArt=(k,n=0)=>oldMedal(k,n).replace('#ff5b9b','#4cae4a').replace('#5a8cff','#ff6b57').replaceAll('#6b4086',line)
picture=i=>oldPicture(i).replaceAll('#6b4086',line).replaceAll('#493055',dark)
balloonArt=i=>oldBalloon(i).replaceAll('#402351',dark).replaceAll('#805993','#8a5a2c')
shelf()
// ---- sounds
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
