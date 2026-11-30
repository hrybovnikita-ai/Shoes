"use strict";
const { pool } = require('../db');
const { CommerceError, transaction } = require('../commerce/common');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const paid = "payment_status='paid' AND payment_provider <> 'demo' AND paid_at IS NOT NULL";

function range(query = {}, now = new Date()) {
  const interval = query.interval || 'day';
  if (!['day','week','month','year'].includes(interval)) throw new CommerceError('Invalid interval');
  const parse = (value, fallback) => {
    if (value === undefined) return fallback;
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new CommerceError('Use YYYY-MM-DD dates');
    const date = new Date(value + 'T00:00:00Z');
    if (!Number.isFinite(+date) || date.toISOString().slice(0,10) !== value) throw new CommerceError('Invalid date');
    return date;
  };
  const today = new Date(now.toISOString().slice(0,10) + 'T00:00:00Z');
  const from = parse(query.from, new Date(+today - 29*86400000));
  const through = parse(query.to, today);
  const end = new Date(+through + 86400000);
  if (end <= from || end-from > 3660*86400000) throw new CommerceError('Date range must be between 1 day and 10 years');
  if (interval === 'day' && end-from > 366*86400000) throw new CommerceError('Daily charts support up to 366 days');
  return { from: from.toISOString(), end: end.toISOString(), interval, timezone: 'UTC' };
}

async function recordEvent(body) {
  if (!UUID.test(body?.sessionId || '') || !UUID.test(body?.eventId || '') || !['page_view','checkout_start'].includes(body?.type)) {
    throw new CommerceError('Invalid analytics event');
  }
  return transaction(pool, async db => {
    await db.query('INSERT INTO shoes_analytics_sessions(id) VALUES($1) ON CONFLICT DO NOTHING', [body.sessionId]);
    const result = await db.query(`INSERT INTO shoes_analytics_events(id,session_id,event_type) VALUES($1,$2,$3) ON CONFLICT DO NOTHING RETURNING id`, [body.eventId,body.sessionId,body.type]);
    return { recorded: result.rowCount === 1 };
  });
}

// Only attach an existing, actually observed session. Payment remains server-authoritative.
async function attachOrder(db, orderId, sessionId) {
  if (!UUID.test(sessionId || '')) return;
  await db.query(`UPDATE shoes_orders SET analytics_session_id=s.id FROM shoes_analytics_sessions s
    WHERE shoes_orders.id=$1 AND s.id=$2 AND s.created_at > NOW()-INTERVAL '24 hours'`, [orderId,sessionId]);
}

async function report(options) {
  const args = [options.from,options.end,options.interval];
  // One statement gives all chart buckets a consistent snapshot; aggregates stay in Postgres.
  const { rows } = await pool.query(`WITH
    buckets AS (SELECT generate_series(date_trunc($3,$1::timestamptz AT TIME ZONE 'UTC'),
      date_trunc($3,($2::timestamptz-INTERVAL '1 microsecond') AT TIME ZONE 'UTC'), ('1 '||$3)::interval) bucket),
    sales AS (SELECT date_trunc($3,paid_at AT TIME ZONE 'UTC') bucket, COUNT(*)::int paid_orders, SUM(total) revenue
      FROM shoes_orders WHERE ${paid} AND paid_at >= $1 AND paid_at < $2 GROUP BY 1),
    orders AS (SELECT date_trunc($3,created_at AT TIME ZONE 'UTC') bucket,COUNT(*)::int orders
      FROM shoes_orders WHERE payment_provider <> 'demo' AND created_at >= $1 AND created_at < $2 GROUP BY 1),
    traffic AS (SELECT date_trunc($3,s.created_at AT TIME ZONE 'UTC') bucket,COUNT(*)::int sessions,
      COUNT(*) FILTER (WHERE EXISTS (SELECT 1 FROM shoes_analytics_events e WHERE e.session_id=s.id AND e.event_type='checkout_start' AND e.created_at < $2))::int checkouts,
      COUNT(*) FILTER (WHERE EXISTS (SELECT 1 FROM shoes_orders o WHERE o.analytics_session_id=s.id AND ${paid} AND o.paid_at >= s.created_at AND o.paid_at < $2))::int converted
      FROM shoes_analytics_sessions s WHERE s.created_at >= $1 AND s.created_at < $2 GROUP BY 1)
    SELECT b.bucket AT TIME ZONE 'UTC' AS period, COALESCE(revenue,0)::float8 revenue, COALESCE(paid_orders,0) paid_orders,
      COALESCE(orders,0) orders, COALESCE(sessions,0) sessions, COALESCE(checkouts,0) checkouts,COALESCE(converted,0) converted
    FROM buckets b LEFT JOIN sales USING(bucket) LEFT JOIN orders USING(bucket) LEFT JOIN traffic USING(bucket) ORDER BY bucket`, args);
  const totals = { revenue:0,paid_orders:0,orders:0,sessions:0,checkouts:0,converted:0 };
  for (const row of rows) {
    for (const key of Object.keys(totals)) totals[key] += Number(row[key]);
    row.conversion_rate = row.sessions ? 100*row.converted/row.sessions : 0;
  }
  totals.revenue = Math.round(totals.revenue*100)/100;
  totals.conversion_rate = totals.sessions ? 100*totals.converted/totals.sessions : 0;
  const top = await pool.query(`WITH lines AS (
    SELECT COALESCE(i->>'id','unknown') product_id,COALESCE(i->>'name','Unknown product') name,
      COALESCE(i->>'brand',p.brand,'Unknown') brand, (i->>'quantity')::numeric units,
      (i->>'quantity')::numeric*(i->>'price')::numeric revenue
    FROM shoes_orders o CROSS JOIN LATERAL jsonb_array_elements(o.items) i
    LEFT JOIN shoes_products p ON p.id::text=i->>'id'
    WHERE ${paid} AND paid_at >= $1 AND paid_at < $2)
    (SELECT 'product' kind,product_id id,MAX(name) name,SUM(units)::float8 units,SUM(revenue)::float8 revenue
      FROM lines GROUP BY product_id ORDER BY units DESC,revenue DESC,id LIMIT 10)
    UNION ALL (SELECT 'brand',brand,brand,SUM(units)::float8 units,SUM(revenue)::float8 revenue FROM lines GROUP BY brand
      ORDER BY units DESC,revenue DESC,brand LIMIT 10)`, args.slice(0,2));
  return { ...options, totals, series:rows,
    products:top.rows.filter(r=>r.kind==='product').slice(0,10), brands:top.rows.filter(r=>r.kind==='brand').slice(0,10) };
}
function csvCell(value) {
  let s = String(value ?? '');
  if (/^[=+@\-\t\r]/.test(s)) s = "'"+s;
  return '"'+s.replace(/"/g,'""')+'"';
}
function toCsv(data) {
  const columns = ['period','revenue','orders','paid_orders','sessions','checkouts','converted','conversion_rate'];
  const lines = [columns, ...data.series.map(row=>columns.map(k=>k==='period' ? new Date(row[k]).toISOString() : row[k])),
    [], ['kind','id','name','units','gross_merchandise_revenue'],
    ...[...data.products,...data.brands].map(r=>[r.kind,r.id,r.name,r.units,r.revenue])];
  return '\ufeff'+lines.map(row=>row.map(csvCell).join(',')).join('\r\n');
}
module.exports = { range, recordEvent, attachOrder, report, toCsv, csvCell };
