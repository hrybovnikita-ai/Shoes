import http from "k6/http";
import { check, sleep } from "k6";
import { Counter, Rate, Trend } from "k6/metrics";

const errors = new Rate("shoes_errors");
const productsDur = new Trend("shoes_products_duration", true);

const BASE = __ENV.SHOES_API_BASE || "http://127.0.0.1:5000/api";

export const options = {
  scenarios: {
    ramp: {
      executor: "ramping-vus",
      startVUs: 0,
      stages: [
        { duration: "20s", target: Number(__ENV.K6_STAGE_1 || 100) },
        { duration: "30s", target: Number(__ENV.K6_STAGE_2 || 500) },
        { duration: "30s", target: Number(__ENV.K6_STAGE_3 || 1000) },
        { duration: "15s", target: 0 },
      ],
      gracefulRampDown: "10s",
    },
  },
  thresholds: {
    shoes_errors: ["rate<0.08"],
    http_req_duration: ["p(95)<1200", "p(99)<2500"],
  },
};

export function setup() {
  const health = http.get(`${BASE}/health`);
  if (health.status !== 200) {
    throw new Error(`API not reachable at ${BASE} (status ${health.status})`);
  }
  return { base: BASE };
}

export default function (data) {
  const base = data.base;
  const health = http.get(`${base}/health`);
  check(health, { "health 200": (r) => r.status === 200 }) || errors.add(1);

  const products = http.get(`${base}/products`);
  productsDur.add(products.timings.duration);
  check(products, { "products 200": (r) => r.status === 200 }) || errors.add(1);

  const rotation = http.get(`${base}/catalog/daily-rotation`);
  check(rotation, { "rotation 200": (r) => r.status === 200 }) || errors.add(1);

  const quote = http.post(
    `${base}/cart/quote`,
    JSON.stringify({ items: [{ id: 1, size: 42, quantity: 1 }], promoCode: "SHOES10" }),
    { headers: { "Content-Type": "application/json" } }
  );
  check(quote, { "quote 200": (r) => r.status === 200 }) || errors.add(1);

  const search = http.get(`${base}/search/insights`);
  check(search, { "search 200": (r) => r.status === 200 }) || errors.add(1);

  sleep(0.2);
}