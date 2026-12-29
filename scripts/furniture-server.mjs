import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
const base=path.resolve('dist-furniture'),port=43172;
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.json':'application/json','.glb':'model/gltf-binary','.png':'image/png','.webp':'image/webp','.jpg':'image/jpeg','.svg':'image/svg+xml','.woff2':'font/woff2','.wasm':'application/wasm','.pdf':'application/pdf','.ico':'image/x-icon'};
http.createServer((req,res)=>{
 if(!['GET','HEAD'].includes(req.method)||req.headers.host!=='127.0.0.1:'+port){res.writeHead(403).end();return}
 try{
 const name=decodeURIComponent(new URL(req.url,'http://127.0.0.1').pathname);
 const file=path.resolve(base,'.'+(name==='/'?'/index.html':name));
 if(!file.startsWith(base+path.sep)||name.includes(':')||name.includes('\\'))throw Error();
 const info=fs.statSync(file);if(!info.isFile())throw Error();
 res.writeHead(200,{'Content-Type':types[path.extname(file)]||'application/octet-stream','Content-Length':info.size,'Cache-Control':'no-cache','Cross-Origin-Resource-Policy':'same-origin','Content-Security-Policy':"connect-src 'self' blob: data:; img-src 'self' blob: data:; frame-src 'self' blob:; form-action 'self'; frame-ancestors 'self'"});
 if(req.method==='HEAD')res.end();else fs.createReadStream(file).on('error',()=>res.destroy()).pipe(res);
 }catch{res.writeHead(404).end();}
}).listen(port,'127.0.0.1',()=>console.log('http://127.0.0.1:'+port));
