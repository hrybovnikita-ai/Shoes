import { useEffect, useState } from "react";
import { shoesAPI } from "../api";
import { brandFilters } from "../data/catalog";
import useDocumentMeta from "../hooks/useDocumentMeta";
import "./support-pages.css";
import "../commerce/commerce.css";

const BRANDS = ["generic", ...brandFilters];

export default function SizeGuidePage() {
  const [brand, setBrand] = useState("generic");
  const [cm, setCm] = useState("");
  const [system, setSystem] = useState("EU");
  const [chart, setChart] = useState([]);
  const [recommended, setRecommended] = useState(null);
  const [error, setError] = useState("");

  useDocumentMeta({
    title: "Size Guide",
    description: "Find your SHOES fit with EU, US and UK conversions and a foot-length recommender.",
  });

  useEffect(() => {
    let active = true;
    shoesAPI
      .sizeGuide(brand)
      .then((r) => {
        if (!active) return;
        setChart(r.chart || []);
        setError("");
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [brand]);

  const footCm = Number(cm);
  const canRecommend = Boolean(cm) && !Number.isNaN(footCm) && footCm >= 15;

  useEffect(() => {
    if (!canRecommend) return undefined;
    let active = true;
    const timer = setTimeout(() => {
      shoesAPI
        .sizeGuideRecommend(brand, footCm)
        .then((r) => {
          if (active) setRecommended(r.recommendation);
        })
        .catch((e) => {
          if (active) setError(e.message);
        });
    }, 200);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [brand, canRecommend, footCm]);

  const suggestion = canRecommend ? recommended : null;

  return (
    <main className="support-page" id="main-content">
      <p className="eyebrow">CUSTOMER SUPPORT</p>
      <h1>Size guide</h1>
      <p className="support-lead">
        Measure both feet standing, heel to longest toe, and use the longer length. Charts are approximate — fit
        still varies by model.
      </p>

      <section className="support-glass commerce-panel" style={{ margin: 0 }}>
        <div className="size-guide-fields">
          <label>
            Brand
            <select value={brand} onChange={(e) => setBrand(e.target.value)}>
              {BRANDS.map((b) => (
                <option key={b} value={b}>
                  {b === "generic" ? "Generic / unisex" : b}
                </option>
              ))}
            </select>
          </label>
          <label>
            Foot length (cm)
            <input
              type="number"
              min="15"
              max="40"
              step="0.1"
              value={cm}
              onChange={(e) => setCm(e.target.value)}
            />
          </label>
          <label>
            Size system
            <select value={system} onChange={(e) => setSystem(e.target.value)}>
              {["EU", "US", "UK"].map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
        </div>

        {suggestion ? (
          <div className="commerce-recommend" role="status">
            <strong>
              Suggested {system} {suggestion[system.toLowerCase()]}
            </strong>
            <p>
              EU {suggestion.eu} · US {suggestion.us} · UK {suggestion.uk}
            </p>
          </div>
        ) : (
          canRecommend && (
            <p className="muted" role="status">
              No recommendation within 1.25 cm of this measurement.
            </p>
          )
        )}

        <div className="commerce-table" style={{ marginTop: 18 }}>
          <table>
            <thead>
              <tr>
                <th>EU</th>
                <th>US</th>
                <th>UK</th>
                <th>Foot cm</th>
              </tr>
            </thead>
            <tbody>
              {chart.map((row) => (
                <tr key={row.eu} className={suggestion?.eu === row.eu ? "recommended" : ""}>
                  <td>{row.eu}</td>
                  <td>{row.us}</td>
                  <td>{row.uk}</td>
                  <td>{row.foot_cm}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
      </section>
    </main>
  );
}
