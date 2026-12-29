// Run from the repository with the existing sharp dependency.
import sharp from 'sharp';
import {writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const out=new URL('../papers/',import.meta.url), list=[];
const repeat=(n,fn)=>Array.from({length:n},(_,i)=>fn(i)).join('');
const group=(x,y,d,angle=0)=>'<g transform="translate('+x+' '+y+') rotate('+angle+')">'+d+'</g>';
const grid=(nx,ny,fn,shift=false)=>repeat(ny+2,j=>repeat(nx+2,i=>group((i-1+(shift&&j%2?.5:0))*512/nx,(j-1)*512/ny,fn((i-1+nx)%nx,(j-1+ny)%ny))));
const path=(d,c,w=0)=>'<path d="'+d+'" '+(w?'stroke="'+c+'" stroke-width="'+w+'" fill="none" stroke-linecap="round"':'fill="'+c+'"')+'/>';
const rect=(x,y,w,h,c)=>'<rect x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" fill="'+c+'"/>';
const dot=(x,y,r,c)=>'<circle cx="'+x+'" cy="'+y+'" r="'+r+'" fill="'+c+'"/>';
let seed=716;
const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
async function paper(id,name,style,rooms,scaleCm,bg,motif,surface,noise=4){
 id='paper_'+id;
 const svg='<svg width="1024" height="1024" viewBox="0 0 512 512" xmlns="http://www.w3.org/2000/svg">'+rect(0,0,512,512,bg)+motif+'</svg>';
 const rgb=await sharp(Buffer.from(svg)).resize(512).removeAlpha().raw().toBuffer();
 for(let i=0;i<rgb.length;i+=3){
  const n=(random()+random()-1)*noise;
  for(let j=0;j<3;j++)rgb[i+j]=Math.min(255,Math.max(0,Math.round(rgb[i+j]+n)));
 }
 const tags=['type:wallpaper',...rooms.map(r=>'room:'+r),'style:'+style.toLowerCase().replaceAll(' ','-'),'pattern:'+surface];
 const xmp='<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:subject><rdf:Bag>'+tags.map(t=>'<rdf:li>'+t+'</rdf:li>').join('')+'</rdf:Bag></dc:subject></rdf:Description></rdf:RDF></x:xmpmeta>';
 const data=await sharp(rgb,{raw:{width:512,height:512,channels:3}}).withXmp(xmp).webp({quality:86}).toBuffer();
 const meta=await sharp(data).metadata();
 if(!tags.every(t=>meta.xmp.toString().includes(t)))throw Error(id);
 writeFileSync(new URL(id+'.webp',out),data);
 list.push({id,name,group:'Wallpaper',target:'wall',scaleCm,roughness:.89,metalness:0,color:bg,rooms,style,tags,pattern:surface,bytes:data.length,sha256:createHash('sha256').update(data).digest('hex')});
}
const leaf=(x,y,a,c,s=1)=>group(x,y,'<g transform="scale('+s+')">'+path('M0 0 Q-24 -22 1 -59 Q25 -21 0 0',c)+path('M0 0 L1 -46','#e5ddbb',1.25)+'</g>',a);
const stem=(col,accent)=>path('M0 112 C57 43 -55 -2 0 -105',col,3)+
 leaf(12,86,63,col,1.3)+leaf(19,63,-74,col)+leaf(11,28,35,col,1.2)+leaf(-6,0,-58,col,1.25)+leaf(-15,-37,55,col)+leaf(-12,-54,-42,col)+
 dot(0,-106,8,accent)+dot(13,-113,6,accent)+dot(-8,-119,5,accent);
await paper('olive','Olive and ochre','Mediterranean',['dining','kitchen','entry'],106,'#eee5d3',grid(3,2,(i,j)=>group(0,0,stem((i+j)%2?'#657357':'#87916d','#b8783e'),j?12:-9),true),'botanical');
await paper('fan','Midnight fan','Art Deco',['dining','living','bedroom'],90,'#183c3c',grid(4,8,()=>path('M-64 0 A64 64 0 0 1 64 0L0 63Z','#214c49')+repeat(13,i=>group(0,0,path('M0 0L0 -60','#bf9864',1.25),i*14-84))+path('M-64 0 A64 64 0 0 1 64 0','#e2c89b',2)+dot(0,0,8,'#c49d68'),true),'fan');
await paper('arch','Clay colonnade','Bauhaus',['living','office','entry'],155,'#e6c6ab',grid(2,2,(i,j)=>group(0,0,repeat(6,k=>{const r=115-k*17;return path('M-'+r+' 128V0 A'+r+' '+r+' 0 0 1 '+r+' 0V128',(i+j)%2?'#f7e7cf':'#ab5d43',8)})+dot(0,3,14,'#713c33'),(i+j)%2?180:0)),'arches');
await paper('linen','Oat grasscloth','Natural',['bedroom','living','office'],104,'#ceba9b',repeat(510,i=>rect(0,i,512,.5+random(),random()>.5?'#b7a283':'#e0cfae'))+repeat(64,i=>rect(i*8,0,1.3,512,'#c3af93')), 'woven',21);
await paper('riviera','Riviera ticking','Coastal',['bedroom','bathroom','nursery'],70,'#f1e8d8',grid(4,1,()=>rect(0,0,44,512,'#637e8a')+rect(51,0,3,512,'#728c96')+rect(118,0,3,512,'#728c96')),'stripe',12);
await paper('plaid','Rose windowpane','English country',['bedroom','dining','playroom'],86,'#eee3d7',grid(3,3,()=>'<g opacity=".43">'+rect(-20,0,40,171,'#b17f79')+rect(0,-20,171,40,'#b17f79')+'</g>'+rect(28,0,2,171,'#8e5f54')+rect(0,28,171,2,'#8e5f54')+rect(84,0,3,171,'#c29d70')+rect(0,84,171,3,'#c29d70')),'check',10);
const hills=repeat(4,i=>group(0,218+i*61,path(['M0 21Q64 -39 163 11T367 0Q452 -26 512 21','M0 23Q90 56 220 0T413 12Q463 7 512 23','M0 8Q69 -19 196 8T359 1Q436 -23 512 8','M0 4Q109 38 223 -8T417 -1Q472 -13 512 4'][i]+'V136H0Z',['#bcc3b3','#96a99e','#638684','#3a5b60'][i])))+dot(343,126,37,'#cd895e')+rect(0,450,512,62,'#3a5b60');
await paper('hills','Blue ridge','Japanese modern',['bedroom','living','wellness'],310,'#e6dec9',hills,'landscape',9);
await paper('meadow','Cut paper meadow','Scandinavian',['playroom','nursery','bedroom'],106,'#f4e9d8',grid(4,4,(i,j)=>group(0,0,path('M0 38 Q7 7 0 -14','#6b7b62',3)+leaf(0,33,55,'#78917e',.65)+leaf(1,21,-67,'#84967a',.54)+group(0,-16,repeat(6,t=>group(0,0,dot(0,-15,11,['#ce7458','#c39847','#9d6660','#779299'][(i+j)%4]),60*t))+dot(0,0,9,'#f9d690')),(i-j)*8),true),'floral');
await paper('ink','Indigo resist','Block print',['office','dining','living'],81,'#24394d',grid(4,4,(i,j)=>group(0,0,repeat(4,q=>group(0,0,path('M0 -7 Q-29 -16 -4 -51Q20 -25 0 -7','#e8daba')+dot(26,-28,4,'#b09261'),90*q))+dot(0,0,4,'#d9b469'),(i+j)%2?45:0)),'block print',22);
await paper('ripple','Quiet tide','Organic modern',['wellness','bedroom','bathroom'],125,'#cee0d9',repeat(34,i=>path('M0 '+(i*16-16)+'q64 -35 128 0t128 0t128 0t128 0','#789d95',1.7)),'wave');
await paper('reed','Parchment reeds','Japandi',['living','entry','office'],97,'#e5daca',grid(8,1,(i)=>path('M1 0 C-9 152 13 350 1 512',i%2?'#b19471':'#977c68',2.7)+path('M9 0 C0 152 20 350 9 512','#bcaa8f',1.8)),'organic stripe',13);
await paper('orchard','Fig orchard','Arts and Crafts',['dining','living','bedroom'],131,'#4c323c',grid(2,2,(i,j)=>group(0,0,stem('#a8ac86','#e5af78')+leaf(13,78,-132,'#899675',1.4)+leaf(-13,-45,85,'#d3bf8a',1.35)+path('M36 8 C-6 -21 55 -38 50 -70 C91 -37 98 0 65 9 Q50 16 36 8','#cb785d')+dot(49,-10,5,'#efbd81')+dot(61,-19,4,'#efbd81')+dot(63,-6,4,'#efbd81'),i===j?19:-13),true),'botanical');
writeFileSync(new URL('catalog.json',out),JSON.stringify(list,null,2)+'\n');
console.log(list.length, list.reduce((s,e)=>s+e.bytes,0));
