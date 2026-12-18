import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGameBridge } from '../src/game-bridge.js';

function setup(submitScore = async () => ({total_ms:16000,improved:true})) {
  const source={}, events=[], calls=[];
  const bridge=createGameBridge({origin:'https://game.example',source,userId:'player-one',
    submitScore: async score => { calls.push(score); return submitScore(score); },
    onStatus:(...args)=>events.push(args)});
  const send=(type,extra={},event={})=>bridge.handleMessage({
    origin:'https://game.example',source,data:{type:`ki-kurier:${type}`,runId:'1',...extra},...event,
  });
  return {bridge,send,events,calls};
}
test('only a started matching-origin and matching-frame round can submit', async () => {
  const {send,calls}=setup();
  await send('finished',{drivingMs:10000,collisions:2});
  await send('started',{}, {origin:'https://evil.example'});
  await send('finished',{drivingMs:10000,collisions:2});
  await send('started');
  await send('finished',{drivingMs:10000,collisions:2},{source:{}});
  assert.equal(calls.length,0);
  await send('finished',{drivingMs:10000,collisions:2});
  await send('finished',{drivingMs:10000,collisions:2});
  assert.deepEqual(calls,[{drivingMs:10000,collisions:2,totalMs:16000}]);
});
test('invalid score is visible and never submitted', async () => {
  const {send,calls,events}=setup();
  await send('started');
  await send('finished',{drivingMs:-1,collisions:0});
  assert.equal(calls.length,0);
  assert.equal(events.at(-1)[0],'error');
});
test('failed save retries the exact payload only until a new run starts', async () => {
  let attempts=0;
  const {send,bridge,calls,events}=setup(async () => {
    if (++attempts===1) throw new Error('Offline');
    return {total_ms:16000,improved:true};
  });
  await send('started');
  await send('finished',{drivingMs:10000,collisions:2});
  assert.equal(events.at(-1)[0],'error');
  await bridge.retry();
  assert.equal(events.at(-1)[0],'saved');
  assert.deepEqual(calls[0],calls[1]);
  await send('started',{runId:'2'});
  await bridge.retry();
  assert.equal(calls.length,2);
});
test('disposal during pending save prevents stale UI and retries', async () => {
  let resolve;
  const {send,bridge,events,calls}=setup(()=>new Promise(r=>{resolve=r;}));
  await send('started');
  const promise=send('finished',{drivingMs:10000,collisions:2});
  bridge.dispose();
  resolve({total_ms:16000,improved:true});
  await promise; await bridge.retry();
  assert.equal(events.some(([type])=>type==='saved'),false);
  assert.equal(calls.length,1);
});
test('a delayed previous run cannot overwrite the next run status', async () => {
  let resolve;
  const {send,events}=setup(()=>new Promise(r=>{resolve=r;}));
  await send('started');
  const promise=send('finished',{drivingMs:10000,collisions:2});
  await send('started',{runId:'2'});
  resolve({total_ms:16000,improved:true}); await promise;
  assert.equal(events.at(-1)[0],'idle');
});
