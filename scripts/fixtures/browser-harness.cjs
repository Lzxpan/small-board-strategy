'use strict';
const fs=require('node:fs'),path=require('node:path'),http=require('node:http');
const {execFileSync}=require('node:child_process');
const {createRequire}=require('node:module');
const root=path.resolve(__dirname,'../..');
const requireTests=createRequire(path.join(process.env.FANGCUN_TEST_NODE_MODULES||root,'package.json'));
const {chromium}=requireTests('playwright');
const baseline=process.env.FANGCUN_UI_BASELINE||'4beaa11d80973615eff4148e221917e96e60fbbf';
exports.startHarness=async function(output){
  fs.mkdirSync(output,{recursive:true});
  const {createLocalRelay}=await import('./nostr-relay.mjs');
  const relay=await createLocalRelay();
  const legacy=new Map();
  const server=http.createServer((request,response)=>{
    const u=new URL(request.url,'http://localhost');let content,file;
    if(u.pathname.startsWith('/legacy/')){
      file=u.pathname.slice('/legacy/'.length)||'index.html';
      if(!['index.html','rules.js','style.css','game.js','online-config.js'].includes(file)){response.writeHead(404).end();return;}
      if(!legacy.has(file))legacy.set(file,execFileSync('git',['show',baseline+':'+file],{cwd:root}));
      content=legacy.get(file);
    }else{
      file=path.resolve(root,'.'+(u.pathname==='/'?'/index.html':u.pathname));
      if(!file.startsWith(root+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile()){response.writeHead(404).end();return;}
      content=fs.readFileSync(file);
    }
    response.writeHead(200,{'Content-Type':{'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.webp':'image/webp','.woff':'font/woff'}[path.extname(file)]||'application/octet-stream','Cache-Control':'no-store'});response.end(content);
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const base='http://127.0.0.1:'+server.address().port;
  const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']});
  const errors=[],warnings=[],contexts=[],network=[];
  async function context(viewport={width:1366,height:768},{profile='A-fix-D5',instance=browser}={}){
    const c=await instance.newContext({viewport});contexts.push(c);
    await c.addInitScript(p=>{try{if(location.pathname==='/'&&!location.search)history.replaceState(null,'','?play=1');if(!localStorage.getItem('fangcun.rulesProfile'))localStorage.setItem('fangcun.rulesProfile',p);localStorage.setItem('fangcun.dice.fast-forward.v1','1');}catch{}},profile);
    await c.route('**/*',route=>{
      const url=route.request().url();
      if(url.startsWith(base+'/')||url.startsWith('data:'))return route.continue();
      network.push({blocked:url.split('?')[0]});return route.abort();
    });
    await c.route('**/online-config.js*',route=>route.fulfill({contentType:'text/javascript',body:'window.FANGCUN_ONLINE_CONFIG='+JSON.stringify({transport:'relay',relayUrls:[relay.url]})}));
    c.on('page',p=>{p.on('pageerror',e=>errors.push(e.message));p.on('console',m=>{if(['error','warning'].includes(m.type()))warnings.push(m.text());});});
    return c;
  }
  return {root,base,browser,relay,context,errors,warnings,network,output,
    async close(){await browser.close();await relay.close();await new Promise(resolve=>server.close(resolve));}};
};
