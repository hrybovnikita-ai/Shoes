import { useEffect, useState } from 'react';
import { useAuth } from '../auth/AuthContext';
import { shoesAPI } from '../api';
import './analytics.css';

const day = date => date.toISOString().slice(0,10);
const money = value => new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(value);
export default function AnalyticsPanel() {
  const { getToken } = useAuth();
  const [filters,setFilters] = useState(()=>({from:day(new Date(Date.now()-29*86400000)),to:day(new Date()),interval:'day'}));
  const [data,setData] = useState(null);
  const [error,setError] = useState('');
  const [loading,setLoading] = useState(true);
  const [metric,setMetric] = useState('revenue');
  const [selected,setSelected] = useState(null);
  const [exporting,setExporting] = useState(false);
  const [retry,setRetry] = useState(0);
  useEffect(()=>{
    const controller = new AbortController();
    async function load() {
      setLoading(true); setError(''); setSelected(null);
      try {
        const token = await getToken();
        const result = await shoesAPI.getSalesAnalytics(filters,token,{signal:controller.signal});
        if (!controller.signal.aborted) setData(result);
      } catch(e) { if (!controller.signal.aborted) { setError(e.message); setData(null); } }
      finally { if (!controller.signal.aborted) setLoading(false); }
    }
    void load();
    return ()=>controller.abort();
  },[filters,getToken,retry]);
  async function exportCsv() {
    setExporting(true); setError('');
    try {
      const blob = await shoesAPI.exportSalesAnalytics(filters,await getToken());
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a'); link.href=url; link.download='shoes-sales-analytics.csv'; link.click();
      setTimeout(()=>URL.revokeObjectURL(url),1000);
    } catch(e) { setError(e.message); } finally { setExporting(false); }
  }
  const update = e => setFilters(f=>({...f,[e.target.name]:e.target.value}));
  const max = Math.max(1,...(data?.series || []).map(r=>r[metric]));
  const format = value => metric==='revenue' ? money(value) : metric==='conversion_rate' ? `${value.toFixed(2)}%` : value;
  return <section className="sales-analytics" aria-label="Sales analytics">
    <header><span className="eyebrow">STORE INTELLIGENCE</span><h2>Sales analytics</h2><p>Real sales. Clearer decisions.</p></header>
    <div className="analytics-filters">
      <label>From<input type="date" name="from" value={filters.from} onChange={update}/></label>
      <label>Through<input type="date" name="to" value={filters.to} onChange={update}/></label>
      <label>Group by<select name="interval" value={filters.interval} onChange={update}>
        <option value="day">Daily</option><option value="week">Weekly</option><option value="month">Monthly</option><option value="year">Yearly</option>
      </select></label>
      <button onClick={exportCsv} disabled={loading||exporting||!data}>{exporting?'Exporting…':'Export CSV'}</button>
    </div>
    {error && <div role="alert">{error} <button onClick={()=>setRetry(n=>n+1)}>Retry</button></div>}
    {loading && <p role="status">Loading analytics…</p>}
    {!loading && data && <>
      <div className="analytics-kpis">{[
        ['Revenue',money(data.totals.revenue)],['Orders',data.totals.orders],['Paid orders',data.totals.paid_orders],
        ['Session conversion',`${data.totals.conversion_rate.toFixed(2)}%`],['Sessions',data.totals.sessions],['Checkout sessions',data.totals.checkouts]
      ].map(([label,value])=><article key={label}><span>{label}</span><strong>{value}</strong></article>)}</div>
      <div className="analytics-chart-panel">
        <label>Chart metric<select value={metric} onChange={e=>{setMetric(e.target.value);setSelected(null);}}>
          <option value="revenue">Revenue</option><option value="orders">Orders</option><option value="sessions">Sessions</option><option value="conversion_rate">Conversion rate</option>
        </select></label>
        <p aria-live="polite">{selected ? `${day(new Date(selected.period))}: ${format(selected[metric])}` : 'Select or focus a bar to inspect a period.'}</p>
        <div className="analytics-chart" role="group" aria-label={`${metric} by ${filters.interval}`}>
          {data.series.map(row=><button key={row.period} className="analytics-bar" onMouseEnter={()=>setSelected(row)} onFocus={()=>setSelected(row)} onClick={()=>setSelected(row)}
            aria-label={`${day(new Date(row.period))}: ${format(row[metric])}`} title={`${day(new Date(row.period))}: ${format(row[metric])}`}
            style={{height:`${Math.max(2,100*row[metric]/max)}%`}} />)}
        </div>
        <div className="analytics-axis"><span>{filters.from}</span><span>{filters.to}</span></div>
      </div>
      {!data.totals.orders && !data.totals.sessions && <p>No sales or tracked sessions in this period.</p>}
      <div className="analytics-rankings">{[['Best-selling products',data.products],['Best-selling brands',data.brands]].map(([title,rows])=><section key={title}>
        <h3>{title}</h3><div className="analytics-table-scroll"><table><thead><tr><th>Name</th><th>Units</th><th>Gross merchandise</th></tr></thead><tbody>
          {rows.map(row=><tr key={row.id}><td>{row.name}</td><td>{row.units}</td><td>{money(row.revenue)}</td></tr>)}
          {!rows.length && <tr><td colSpan="3">No paid sales in this period.</td></tr>}
        </tbody></table></div>
      </section>)}</div>
      <details><summary>How these metrics work</summary><p>Dates use UTC; weeks begin Monday. Revenue is the total on currently paid, non-demo orders by payment date, including shipping and after discounts. Orders use creation date. Refunded and demo orders are excluded from paid sales. Product and brand totals show merchandise before order-level discounts and shipping.</p><p>Conversion is the percentage of sessions first observed in this period that produced at least one paid order before the period ended. Repeat orders count as one converted session. Tracking begins when this feature is enabled; blocked tracking and historical orders cannot be attributed.</p></details>
    </>}
  </section>;
}
