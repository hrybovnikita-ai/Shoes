import { motion } from "framer-motion";
import { useCallback, useEffect, useState } from "react";
import { shoesAPI } from "../api";
import { useAuth } from "../auth/AuthContext";
import "./platform-admin-glass.css";

export default function AdminWarehousePanel() {
  const { getToken } = useAuth();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");

  const refresh = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const token = await getToken();
      const res = await shoesAPI.getAdminWarehouse(token);
      setData(res);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [getToken]);

  useEffect(() => {
    const t = setTimeout(() => {
      void refresh();
    }, 0);
    return () => clearTimeout(t);
  }, [refresh]);

  async function adjust(alert) {
    const stock = window.prompt(`Set stock for variant #${alert.variantId}`, String(alert.stock ?? 0));
    if (stock == null) return;
    setBusy(String(alert.variantId));
    try {
      const token = await getToken();
      await shoesAPI.patchWarehouseVariant(alert.variantId, { stock: Number(stock), note: "Admin restock" }, token);
      await refresh();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy("");
    }
  }

  if (loading) return <p role="status">Loading warehouse data…</p>;
  if (error) {
    return (
      <div className="platform-admin-panel" role="alert">
        <p>{error}</p>
        <button type="button" onClick={refresh}>
          Retry
        </button>
      </div>
    );
  }

  return (
    <motion.div className="platform-admin-panel" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
      <h2>Warehouses</h2>
      <div className="platform-admin-grid">
        {(data?.warehouses || []).map((w) => (
          <div key={w.id} className="platform-glass-card">
            <strong>{w.code}</strong>
            <span>{w.name}</span>
            <small>{w.region}</small>
          </div>
        ))}
      </div>

      <h3>Low stock alerts</h3>
      <div className="platform-table-wrap">
        <table className="platform-table">
          <thead>
            <tr>
              <th>Product</th>
              <th>Size</th>
              <th>Color</th>
              <th>Stock</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {(data?.alerts || []).map((a) => (
              <tr key={a.id || a.variant_id}>
                <td>{a.name || `#${a.product_id}`}</td>
                <td>{a.size}</td>
                <td>{a.color}</td>
                <td>{a.stock}</td>
                <td>
                  <button
                    type="button"
                    disabled={busy === String(a.variant_id)}
                    onClick={() => adjust({ ...a, variantId: a.variant_id, stock: a.stock })}
                  >
                    Adjust
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h3>Shortage predictions</h3>
      <ul className="platform-list">
        {(data?.predictions || []).slice(0, 8).map((p) => (
          <li key={p.productId}>
            {p.name} — stock {p.stock}, est. need {p.predictedNeed14d ?? "—"} / 14d
          </li>
        ))}
      </ul>
    </motion.div>
  );
}