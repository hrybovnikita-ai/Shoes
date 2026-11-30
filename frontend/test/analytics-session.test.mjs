import test from 'node:test';
import assert from 'node:assert/strict';

test('session survives navigation, expires after inactivity, and tolerates blocked storage',async()=>{
  const data = new Map();
  Object.defineProperty(globalThis,'sessionStorage',{configurable:true,value:{getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v)}});
  const {getAnalyticsSession,navigationEvent}=await import('../src/lib/analyticsSession.js');
  const start=Date.now();
  const first=getAnalyticsSession(start);
  assert.equal(getAnalyticsSession(start+1000),first);
  assert.notEqual(getAnalyticsSession(start+31*60*1000),first);
  const event=navigationEvent('visit-a','page_view');
  assert.deepEqual(navigationEvent('visit-a','page_view'),event);
  assert.notEqual(navigationEvent('visit-b','page_view').eventId,event.eventId);
  assert.notEqual(navigationEvent('visit-a','checkout_start').eventId,event.eventId);
  Object.defineProperty(globalThis,'sessionStorage',{configurable:true,get(){throw new Error('blocked');}});
  assert.doesNotThrow(()=>getAnalyticsSession());
});
