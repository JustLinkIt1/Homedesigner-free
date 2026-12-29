// Original vector compositions with deterministic paper and wool grain.
import sharp from 'sharp';
import {writeFileSync} from 'node:fs';
const rep=(n,f)=>Array.from({length:n},(_,i)=>f(i)).join('');
const g=(x,y,r,d)=>'<g transform="translate('+x+' '+y+') rotate('+r+')">'+d+'</g>';
const path=(d,c,w=0)=>'<path d="'+d+'" '+(w?'stroke="'+c+'" stroke-width="'+w+'" fill="none" stroke-linecap="round"':'fill="'+c+'"')+'/>';
const rect=(x,y,w,h,c)=>'<rect x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" fill="'+c+'"/>';
const dot=(x,y,r,c)=>'<circle cx="'+x+'" cy="'+y+'" r="'+r+'" fill="'+c+'"/>';
let seed=7123;
const rnd=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
const ivory='#f2e5cb',red='#b74932',ink='#183943',blue='#426d8e',sand='#d6b588',pink='#e19976',plum='#732c40',ochre='#d69036',leaf='#55735c';
async function print(id,bg,art){
 const svg='<svg width="1024" height="1024" viewBox="0 0 512 512" xmlns="http://www.w3.org/2000/svg">'+rect(0,0,512,512,bg)+art+'</svg>';
 const buf=await sharp(Buffer.from(svg)).resize(512).removeAlpha().raw().toBuffer();
 for(let i=0;i<buf.length;i+=3){
  const x=(i/3)%512,y=Math.floor(i/1536);
  const fuzz=(rnd()+rnd()-1)*(id.startsWith('mat')?28:18)+(id.startsWith('mat')?4*Math.cos(x*2.7)+5*Math.sin(y*2.4):0);
  for(let j=0;j<3;j++)buf[i+j]=Math.min(255,Math.max(0,Math.round(buf[i+j]+fuzz)));
 }
 writeFileSync(new URL(id+'.png',import.meta.url),await sharp(buf,{raw:{width:512,height:512,channels:3}}).png({palette:true,colours:96}).toBuffer());
}
const sprig=(x,y,angle,c)=>g(x,y,angle,path('M0 10Q-27 -80 2 -201',c,4)+rep(7,i=>g(-9,-16-i*26,i%2?54:-60,path('M0 0Q-25 -60 7 -85Q36 -37 0 0',c)+path('M0 0L6 -62',ivory,1.4))));
await print('vessels',ivory,rect(0,340,512,172,pink)+dot(315,140,96,ochre)+sprig(198,267,-14,ink)+sprig(210,273,20,leaf)+path('M145 236H256C220 339 330 274 265 423H137C68 290 188 357 145 236Z',blue)+rep(6,i=>path('M'+(144+i*21)+' 407q-25 -54 0 -89',ivory,3))+path('M313 407Q255 356 383 342Q450 341 421 416Z',plum)+dot(364,330,38,red)+dot(417,348,30,ochre)+dot(326,355,29,red));
await print('estuary','#e8d8c6',dot(345,124,69,'#df8761')+path('M0 215 Q144 94 259 191 T512 171V470H0Z','#bda492')+path('M0 169L112 153L274 228L512 249V480H0Z','#607975')+path('M0 259Q231 214 512 261V512H0Z','#9fb4af')+path('M0 288L252 309L62 349L308 374L145 417L359 512H0Z',ink)+path('M512 273L381 325L467 331L360 379L512 410Z',blue)+rep(85,i=>rect(156+rnd()*330,257+rnd()*254,5+rnd()*32,1+rnd()*2,i%2?'#e6ceaa':'#709797')));
await print('tapestry',plum,dot(256,165,146,red)+dot(256,169,94,ochre)+rep(9,i=>path('M0 '+(200+i*34)+'Q143 '+(135+i*31)+' 243 '+(265+i*35)+'T512 '+(204+i*27)+'V512H0Z',[ink,'#375c65',ivory,red,plum,ochre,'#d7aa83',ink,blue][i]))+rep(60,i=>rect(i*9,0,2,512,'#00000014')));
await print('frond',ink,sprig(262,429,-33,ivory)+sprig(252,411,39,sand)+sprig(249,326,10,'#8eaa84')+dot(387,116,43,pink)+path('M94 433H418',sand,4));
await print('mat_kilim',red,rect(15,18,482,476,ink)+rect(29,38,454,436,'#d57749')+rep(3,i=>g(94+162*i,256,0,rep(4,j=>g(0,0,0,path('M0 -'+(181-j*35)+'L'+(78-j*15)+' 0L0 '+(181-j*35)+'L-'+(78-j*15)+' 0Z',[ivory,ink,ochre,plum][j])))+dot(0,0,14,ivory)))+rep(19,i=>g(32+25*i,27,0,path('M-7 0L0 -7L7 0L0 7Z',ivory)+path('M-7 458L0 451L7 458L0 465Z',ivory))));
await print('mat_race',ivory,rep(12,i=>rect(0,8+42*i,512,i%3===0?19:5,i%3===0?blue:ink))+rect(15,0,17,512,red)+rect(480,0,17,512,red));
await print('mat_runner',plum,rect(19,5,474,502,ivory)+rect(30,8,452,496,'#aa5948')+rep(7,i=>g(256,44+71*i,0,path('M-177 0L0 -31L177 0L0 31Z',i%2?plum:ink)+path('M-110 0L0 -19L110 0L0 19Z',i%2?ochre:sand)+dot(0,0,8,ivory))));
await print('mat_orbit',ink,rep(24,i=>g(256,256,15*i,path('M0 -18 Q-40 -132 0 -234 Q40 -132 0 -18',i%2?sand:ivory)))+dot(256,256,61,ink)+dot(256,256,50,ochre)+dot(256,256,33,red));
await print('mat_blocks',sand,rect(14,14,484,484,ivory)+rep(24,i=>g(56+80*(i%6),76+120*Math.floor(i/6),i%2?180:0,path('M-40 60V-13A40 47 0 0 1 40 -13V60Z',[red,plum,leaf,ochre,pink,ink,blue][(i+Math.floor(i/6)*3)%7])+rect(-10,1,20,59,ivory))));
await print('mat_pebbles','#c7af94',rep(16,i=>g(62+129*(i%4),64+130*Math.floor(i/4),i*47,path('M-53 0Q-59 -47 -11 -52Q38 -60 49 -20Q68 35 13 49Q-28 68 -53 0',[ivory,'#eee0ce','#a78b6e','#d7c6a9'][i%4]))));
