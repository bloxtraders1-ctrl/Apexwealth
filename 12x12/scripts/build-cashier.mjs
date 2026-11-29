import {build} from 'esbuild';
import {readdirSync,readFileSync,mkdirSync,copyFileSync} from 'node:fs';
import {join} from 'node:path';
import {gzipSync} from 'node:zlib';
await build({stdin:{contents:"export {toCanvas} from 'qrcode';",resolveDir:process.cwd()},bundle:true,format:'esm',platform:'browser',minify:true,outfile:'dist/assets/receipt-qr.js'});
const files={};
function collect(dir,source=dir,mount=''){
 for(const entry of readdirSync(dir,{withFileTypes:true})){
  const file=join(dir,entry.name);
  if(entry.name.startsWith('.')||['server','client'].includes(entry.name))continue;
  if(entry.isDirectory())collect(file,source,mount);
  else{
   const name=mount+file.slice(source.length).replaceAll('\\','/');
   const bytes=readFileSync(file);
   const gzip=mount==='storefront:'&&file.endsWith('.html');
   files[name]={data:(gzip?gzipSync(bytes,{level:9}):bytes).toString('base64'),gzip};
  }
 }
}
collect('dist');
for(const name of ['assets','en','fr','zh'])collect(join('preview/public',name),'preview/public','storefront:');
await build({entryPoints:['gateway/worker.mjs'],bundle:true,minify:true,platform:'browser',format:'esm',target:'es2022',outfile:'dist/server/index.js',plugins:[{name:'apex-files',setup(b){
 b.onResolve({filter:/^apex:files$/},()=>({path:'files',namespace:'apex'}));b.onLoad({filter:/.*/,namespace:'apex'},()=>({contents:'export default '+JSON.stringify(files)}));
}}]});
mkdirSync('dist/.openai',{recursive:true});copyFileSync('.openai/hosting.json','dist/.openai/hosting.json');
