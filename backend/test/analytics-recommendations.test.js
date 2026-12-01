"use strict";
const test = require('node:test');
const assert = require('node:assert/strict');
const {randomUUID} = require('node:crypto');
const {pool,resetDb,startServer,api,tokenFor,customer} = require('./helpers');
const {range,csvCell} = require('../analytics/service');
let server,base;
const admin = tokenFor('clerk','analytics-admin','analytics-admin@example.test');
const buyer = tokenFor('clerk','analytics-buyer','analytics-buyer@example.test');
test.before(async()=>{
  await resetDb(); ({server,base}=await startServer());
  await api(base,'GET','/admin/me',{token:admin});
  await pool.query("UPDATE shoes_users SET role='admin' WHERE clerk_user_id='analytics-admin'");
});
test.after(async()=>{server?.close();await pool.end();});

test('analytics rejects anonymous/customer access to JSON and CSV',async()=>{
  for (const path of ['/admin/analytics','/admin/analytics/export']) {
    assert.equal((await api(base,'GET',path)).status,401);
    assert.equal((await api(base,'GET',path,{token:buyer})).status,403);
  }
});
test('date boundaries, interval validation and CSV injection protection',()=>{
  assert.throws(()=>range({from:'2026-02-30'}));
  assert.throws(()=>range({interval:"day');DROP TABLE x;--"}));
  assert.throws(()=>range({from:'2026-02-02',to:'2026-02-01'}));
  assert.throws(()=>range({from:'2020-01-01',to:'2026-01-01',interval:'day'}));
  assert.equal(range({from:'2026-01-01',to:'2026-01-01'}).end,'2026-01-02T00:00:00.000Z');
  assert.equal(csvCell('=HYPERLINK("evil")'),'"\'=HYPERLINK(""evil"")"');
});
test('real events are idempotent; purchase events cannot be forged',async()=>{
  const body={sessionId:randomUUID(),eventId:randomUUID(),type:'page_view'};
  assert.equal((await api(base,'POST','/events/analytics',{body})).status,201);
  assert.equal((await api(base,'POST','/events/analytics',{body})).body.recorded,false);
  assert.equal((await api(base,'POST','/events/analytics',{body:{...body,type:'purchase'}})).status,400);
  assert.equal((await api(base,'POST','/events/analytics',{body:{...body,sessionId:'fake'}})).status,400);
});
test('Postgres aggregation excludes demo/unpaid/refunded orders, zero-fills and deduplicates conversions',async()=>{
  const sessionId=randomUUID();
  await pool.query("INSERT INTO shoes_analytics_sessions(id,created_at) VALUES($1,'2026-01-02T12:00:00Z')",[sessionId]);
  await pool.query("INSERT INTO shoes_analytics_events(id,session_id,event_type,created_at) VALUES($1,$2,'checkout_start','2026-01-02T12:01:00Z')",[randomUUID(),sessionId]);
  for(const [id,status,provider,total,date] of [
    ['AN-1','paid','stripe',100,'2026-01-02'],['AN-2','paid','stripe',50,'2026-01-02'],
    ['AN-demo','demo','demo',500,'2026-01-02'],['AN-unpaid','unpaid','stripe',900,'2026-01-02'],
    ['AN-refund','refunded','stripe',80,'2026-01-02'],['AN-end','paid','stripe',300,'2026-01-04']
  ]) {
    await pool.query(`INSERT INTO shoes_orders(id,customer_name,customer_email,items,subtotal,shipping,total,status,receipt_token_hash,
      payment_status,payment_provider,paid_at,created_at,analytics_session_id)
      VALUES($1,'Test','test@example.test',$2,$3,0,$3,'PAID','test',$4,$5,$6::date+INTERVAL '13 hours',$6::date,$7)`,
      [id,JSON.stringify([{id:1,name:'Test shoe',brand:'Test brand',quantity:2,price:25}]),total,status,provider,date,sessionId]);
  }
  const query='from=2026-01-01&to=2026-01-03';
  const result=await api(base,'GET',`/admin/analytics?${query}`,{token:admin});
  assert.equal(result.status,200);
  assert.equal(result.body.totals.revenue,150);
  assert.equal(result.body.totals.paid_orders,2);
  assert.equal(result.body.totals.orders,4);
  assert.equal(result.body.totals.converted,1);
  assert.equal(result.body.totals.sessions,1);
  assert.equal(result.body.totals.conversion_rate,100);
  assert.equal(result.body.series.length,3);
  assert.equal(result.body.series[0].revenue,0);
  assert.equal(result.body.products[0].units,4);
  assert.equal(result.body.brands[0].name,'Test brand');
  for(const interval of ['week','month','year']) {
    const r=await api(base,'GET',`/admin/analytics?${query}&interval=${interval}`,{token:admin});
    assert.equal(r.status,200);assert.equal(r.body.totals.revenue,150);
  }
  const csv=await api(base,'GET',`/admin/analytics/export?${query}`,{token:admin,raw:true});
  assert.match(csv.headers.get('content-type'),/text\/csv/);
  assert.match(await csv.text(),/gross_merchandise_revenue/);
  assert.match(result.headers.get('cache-control'),/no-store/);
});
test('checkout associates observed session without making demo purchases conversions',async()=>{
  const sessionId=randomUUID();
  await api(base,'POST','/events/analytics',{body:{sessionId,eventId:randomUUID(),type:'page_view'}});
  const r=await api(base,'POST','/orders',{token:buyer,headers:{'x-shoes-session':sessionId},body:{customer:customer({email:'analytics-buyer@example.test'}),items:[{id:2,size:42,color:'White',quantity:1}],paymentMethod:'demo'}});
  assert.equal(r.status,201);
  const order=(await pool.query('SELECT analytics_session_id,payment_status FROM shoes_orders WHERE id=$1',[r.body.order.id])).rows[0];
  assert.equal(order.analytics_session_id,sessionId);assert.equal(order.payment_status,'demo');
});
test('similarity favors matching attributes, excludes source/out-of-stock, and validates limits',async()=>{
  await pool.query(`INSERT INTO shoes_products(id,name,brand,category,price,color,style,stock,image,rating) VALUES
    (9001,'Seed','Test','Running',100,'Black','Minimal',10,'/test.png',4),
    (9002,'Match','Test','Running',105,'Black','Minimal',10,'/test.png',4),
    (9003,'Mismatch','Other','Casual',100,'Blue','Retro',10,'/test.png',5),
    (9004,'Unavailable','Test','Running',100,'Black','Minimal',0,'/test.png',5)`);
  const r=await api(base,'GET','/recommendations/similar/9001?limit=2');
  assert.equal(r.status,200);assert.equal(r.body.products[0].id,9002);
  assert.ok(r.body.products.every(p=>![9001,9004].includes(p.id)));
  for(const route of ['for-you','similar/9001','trending']) {
    for(const limit of ['-1','100000','1.5','NaN','0']) assert.equal((await api(base,'GET',`/recommendations/${route}?limit=${limit}`)).status,400);
  }
});
test('guest history and authenticated favorites affect ranking without leaking users',async()=>{
  const headers={'x-shoes-device':'analytics_guest_device'};
  await api(base,'POST','/events/product-view',{headers,body:{productId:9001}});
  const guest=await api(base,'GET','/recommendations/for-you?limit=2&exclude=9001',{headers});
  assert.equal(guest.status,200);assert.equal(guest.body.products[0].id,9002);
  const user=(await pool.query("SELECT id FROM shoes_users WHERE clerk_user_id='analytics-buyer'")).rows[0];
  await pool.query('INSERT INTO shoes_favorites(user_id,product_id) VALUES($1,9003)',[user.id]);
  const personal=await api(base,'GET','/recommendations/for-you?limit=1',{token:buyer,headers});
  assert.equal(personal.status,200);assert.equal(personal.body.products[0].id,9003);
  const trend=await api(base,'GET','/recommendations/trending?limit=3');
  assert.equal(trend.status,200);assert.equal(trend.body.products.length,3);
});
