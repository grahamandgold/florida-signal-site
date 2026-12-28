/* Offline compositor for signed-reader link previews. No live tiles or draft endpoints. */
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');
const [root, output] = process.argv.slice(2);
const jobs = JSON.parse(fs.readFileSync(0,'utf8'));
const base = 'assets/site-20261129/';
const layouts = {
  ocean:base+'n-ocean-2001.jpg', federal:base+'6000-n-federal-locator.jpg',
  street:'assets/photos/las-olas-boulevard-street-scene-adobe-861811982.jpg',
  skyline:'assets/photos/fort-lauderdale-barrier-island-skyline-adobe-257427799.jpg',
  towers:base+'las-olas-1935934410.jpg', water:base+'waterfront-428926084.jpg',
  cranes:base+'cranes-490952530.jpg'
};
const brand='brand/florida-signal-logo-avatar-kit-2026-08-16/colorbar/emblem/fs-emblem-reverse-color-256.png';
const atlas = JSON.parse(fs.readFileSync(path.join(root,base+'atlas-20261212.json')));
const markup=fs.readFileSync(path.join(__dirname,'card.html'),'utf8');
const dest=path.join(root,output);
fs.mkdirSync(dest,{recursive:true});
(async()=>{
  const browser=await chromium.launch({channel:'chrome'});
  try {
    const page=await browser.newPage({viewport:{width:1200,height:630},deviceScaleFactor:1,offline:true});
    const names={};
    // Serve only local files at a synthetic origin. No HTML comes from story text.
    await page.route('**/*',route=>{
      const u=new URL(route.request().url());
      if(u.origin!=='https://cards.invalid')return route.abort();
      if(u.pathname==='/')return route.fulfill({body:markup,contentType:'text/html'});
      const file=path.resolve(root,'.'+u.pathname);
      if(!file.startsWith(root+'/')||!/\.(?:woff2|png|jpg|webp|svg)$/.test(file))return route.abort();
      return route.fulfill({path:file});
    });
    await page.goto('https://cards.invalid/');
    await page.evaluate(async ({brand,atlas})=>{
      document.querySelector('header img').src=brand;
      window.atlas=atlas;
      await Promise.all([document.fonts.load('800 80px Archivo'),document.fonts.load('500 25px Inter')]);
      if(![...document.fonts].every(f=>f.status==='loaded'))throw Error('Missing card fonts');
    },{brand,atlas});
    for(const [id,job] of Object.entries(jobs)){
      if(!/^[a-zA-Z0-9_-]+$/.test(id))throw Error('Invalid card id');
      if(job.photo&&!/^\/assets\/(?:editorial\/[a-f0-9]{64}\.(?:png|jpg|webp)|site-20261129\/places\/[a-z0-9-]+\.jpg)$/.test(job.photo))throw Error('Unexpected article image');
      if(job.map&&!/^\/assets\/site-20261129\/snapshots\/(?:neighborhoods|heat)\.svg$/.test(job.map))throw Error('Unexpected graphic');
      if(job.bars&&!job.bars.every(b=>typeof b[0]==='string'&&Number.isInteger(b[1])&&b[1]>=0))throw Error('Unexpected bars');
      job.picture=job.photo||layouts[job.art]||'';
      await page.evaluate(data=>window.renderCard(data),job);
      const img=await page.screenshot({type:'jpeg',quality:94});
      const digest=createHash('sha256').update(img).digest('hex').slice(0,16);
      names[id]=id+'-'+digest+'.jpg';
      fs.writeFileSync(path.join(dest,names[id]),img);
    }
    process.stdout.write(JSON.stringify(names));
  }finally{await browser.close()}
})();
