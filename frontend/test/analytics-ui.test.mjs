import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath,pathToFileURL} from 'node:url';
const require=createRequire(import.meta.url);
const e2eRequire=createRequire(new URL('../../e2e/package.json',import.meta.url));
const {chromium}=e2eRequire('playwright');
const {createServer}=await import(pathToFileURL(require.resolve('vite')).href);
const {default:react}=await import(pathToFileURL(require.resolve('@vitejs/plugin-react')).href);
let server,browser,base;
const totals={revenue:150,orders:3,paid_orders:2,sessions:4,checkouts:2,converted:1,conversion_rate:25};
const fixture={totals,series:[
  {period:'2026-01-01T00:00:00Z',revenue:50,orders:1,sessions:2,conversion_rate:0},
  {period:'2026-01-02T00:00:00Z',revenue:100,orders:2,sessions:2,conversion_rate:50}
],products:[{id:'1',name:'Test Runner',units:2,revenue:150}],brands:[{id:'Nike',name:'Nike',units:2,revenue:150}]};
test.before(async()=>{
  server=await createServer({configFile:false,root:fileURLToPath(new URL('../',import.meta.url)),logLevel:'error',
    server:{host:'127.0.0.1',port:0,open:false},plugins:[{
      name:'isolated-test-auth',enforce:'pre',
      resolveId(source){
        if(source.includes('auth/AuthContext')) return '\0test-auth';
        if(source==='/__test_entry.js') return '\0test-entry';
      },
      load(id){
        if(id==='\0test-auth') return 'const getToken=async()=>"ui-test-token"; export const useAuth=()=>({user:null,getToken});';
        if(id==='\0test-entry') return `import React from 'react'; import {createRoot} from 'react-dom/client';
          import {MemoryRouter} from 'react-router-dom';
          import AnalyticsPanel from '/src/admin/AnalyticsPanel.jsx';
          import {TrendingRow} from '/src/components/RecommendationRow.jsx';
          const component=location.search.includes('recommendations') ? React.createElement(TrendingRow,{cardProps:()=>({})}) : React.createElement(AnalyticsPanel);
          createRoot(document.getElementById('root')).render(React.createElement(MemoryRouter,null,component));`;
      },
      configureServer(vite){vite.middlewares.use(async(req,res,next)=>{
        if(!req.url.startsWith('/__test?')) return next();
        const html=await vite.transformIndexHtml('/__test','<html><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body style="margin:0;padding:16px;background:#090d08"><div id="root"></div><script type="module" src="/__test_entry.js"></script></body></html>');
        res.setHeader('Content-Type','text/html');res.end(html);
      });}
    },react()]});
  await server.listen();base=`http://127.0.0.1:${server.httpServer.address().port}`;
  browser=await chromium.launch({headless:true});
});
test.after(async()=>{await browser?.close();await server?.close();});

test('dashboard renders, charts interact, date grouping updates, and CSV downloads',async()=>{
  const page=await browser.newPage({viewport:{width:1280,height:900}});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  const urls=[];
  await page.route('**/api/admin/analytics**',async route=>{
    urls.push(route.request().url());
    assert.equal(route.request().headers().authorization,'Bearer ui-test-token');
    if(route.request().url().includes('/export')) return route.fulfill({contentType:'text/csv',body:'period,revenue\r\n2026-01-01,150'});
    return route.fulfill({json:fixture});
  });
  await page.goto(`${base}/__test?analytics`);
  await page.getByRole('heading',{name:'Sales analytics',exact:true}).waitFor();
  await page.getByRole('button',{name:'2026-01-02: $100.00',exact:true}).focus();
  assert.match(await page.locator('[aria-live="polite"]').textContent(),/100\.00/);
  await page.getByLabel('Chart metric').selectOption('conversion_rate');
  await page.getByRole('button',{name:'2026-01-02: 50.00%'}).click();
  await page.getByLabel('Group by').selectOption('month');
  await page.waitForResponse(r=>r.url().includes('interval=month'));
  const downloading=page.waitForEvent('download');
  await page.getByRole('button',{name:'Export CSV'}).click();
  assert.equal((await downloading).suggestedFilename(),'shoes-sales-analytics.csv');
  assert.ok(urls.some(u=>u.includes('interval=month')));
  for(const width of [390,768]) {
    await page.setViewportSize({width,height:844});
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'no horizontal page overflow');
  }
  assert.deepEqual(errors,[]);await page.close();
});
test('dashboard handles API failure, retry, and empty results',async()=>{
  const page=await browser.newPage();let failing=true;
  await page.route('**/api/admin/analytics**',route=>failing ? route.fulfill({status:503,json:{message:'Analytics temporarily unavailable'}}) :
    route.fulfill({json:{...fixture,totals:{...totals,revenue:0,orders:0,sessions:0},products:[],brands:[],series:[]}}));
  await page.goto(`${base}/__test?analytics`);
  await page.getByRole('alert').waitFor();
  assert.match(await page.getByRole('alert').textContent(),/temporarily unavailable/);
  failing=false;await page.getByRole('button',{name:'Retry'}).click();
  await page.getByText('No sales or tracked sessions in this period.').waitFor();
  await page.close();
});
test('guest trending recommendations render real API products',async()=>{
  const page=await browser.newPage();
  await page.route('**/api/recommendations/trending**',route=>route.fulfill({json:{products:[{id:1,name:'Test Runner',brand:'Nike',price:75,stock:5,rating:4.5,image:'/test.png'}]}}));
  await page.goto(`${base}/__test?recommendations`);
  await page.getByRole('heading',{name:'Trending now'}).waitFor();
  await page.getByText('Test Runner',{exact:true}).waitFor();
  await page.close();
});
