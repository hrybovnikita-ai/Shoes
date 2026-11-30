const KEY = 'shoes-analytics-session-v1';
let memory;
export function getAnalyticsSession(now = Date.now()) {
  try { memory = JSON.parse(sessionStorage.getItem(KEY)) || memory; } catch { /* storage unavailable */ }
  if (!memory || !/^[0-9a-f-]{36}$/i.test(memory.id) || now-memory.last > 30*60*1000 || now-memory.started > 23*60*60*1000) {
    memory = { id:crypto.randomUUID(), started:now, last:now };
  }
  memory.last = now;
  try { sessionStorage.setItem(KEY,JSON.stringify(memory)); } catch { /* in-memory fallback */ }
  return memory.id;
}

// Reuse IDs for StrictMode/repeated renders of one navigation, not for separate visits.
const visits = new Map();
export function navigationEvent(key, type) {
  const sessionId = getAnalyticsSession();
  const eventKey = `${sessionId}:${key}:${type}`;
  if (!visits.has(eventKey)) visits.set(eventKey,crypto.randomUUID());
  const eventId = visits.get(eventKey);
  if (visits.size > 100) visits.delete(visits.keys().next().value);
  return {sessionId,eventId,type};
}
