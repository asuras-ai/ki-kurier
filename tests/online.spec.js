import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';
import * as classic from '../scripts/benchmark-game.mjs';

test('Classic trajectory and workflow match the pinned reference', async ({browser}) => {
  const reference = execFileSync('git', ['cat-file', 'blob', '38e07afd169f72be8e8cd631af6c4ad85bd57f0e:ki-kurier.html'], {encoding:'utf8'});
  const candidate = await readFile('ki-kurier.html', 'utf8');
  const recordings = [];
  for (const html of [reference, candidate]) {
    const page = await browser.newPage(classic.captureSettings);
    try {
      recordings.push(await classic.captureClassic(page, html));
    } finally {
      await page.close();
    }
  }
  const [baseline, actual] = recordings;
  expect(actual.checkpoints).toEqual(baseline.checkpoints);
  const { launch, acceleration, coast, brake, reverse, turn, impact, scan, scanning, review,
    importing, finish, restart } = actual.checkpoints;
  expect(acceleration.wheelRoll - launch.wheelRoll).toBeGreaterThan(0);
  expect(turn.wheelRoll).toBeLessThan(brake.wheelRoll);
  expect(acceleration.speed).toBeGreaterThan(coast.speed);
  expect(coast.speed).toBeGreaterThan(0);
  expect(brake.speed).toBe(0);
  expect(reverse.speed).toBeLessThan(0);
  expect(turn.heading).not.toBe(reverse.heading);
  expect(impact.collisions).toBeGreaterThan(0);
  expect([scan.state, review.state, importing.state, finish.state, restart.state])
    .toEqual(['scan', 'review', 'import', 'done', 'choose']);
  expect(scanning.state).toBe('scan');
  expect(scanning.scanImageIndex).toBeGreaterThan(scan.scanImageIndex);
  expect(review.drivingSeconds).toBe(scan.drivingSeconds);
  expect(finish.bestSeconds).toBe(finish.drivingSeconds + finish.collisions * 3);
  expect(restart.drivingSeconds).toBe(0);
  expect(Object.keys(actual.scenes)).toEqual(['launch', 'acceleration', 'turn', 'return']);
  expect(actual.scenes).toEqual(baseline.scenes);
});

test('Classic live sampling warms up before counting RAF intervals and render work', async ({browser}) => {
  const page = await browser.newPage(classic.captureSettings);
  try {
    const html = await readFile('ki-kurier.html', 'utf8');
    const result = await classic.sampleClassic(page, html, {warmupMs:200, sampleMs:400});
    expect(result.warmupMs).toBe(200);
    expect(result.rafIntervalsMs.length).toBeGreaterThan(0);
    expect(result.rafIntervalsMs.every(ms => ms > 0)).toBe(true);
    expect(result.skippedCallbacks).toBe(0);
    expect(result.renderSamples).toBe(result.rafIntervalsMs.length);
    expect(result.renderCalls.min).toBeGreaterThan(0);
    expect(result.triangles.min).toBeGreaterThan(0);
    expect(result.end.drivingSeconds).toBeGreaterThan(result.start.drivingSeconds);
    expect(result.end.z).toBeLessThan(result.start.z);
  } finally {
    await page.close();
  }
});

test('Classic RAF callbacks without a render are counted but do not reuse renderer stats', async ({browser}) => {
  const page = await browser.newPage(classic.captureSettings);
  try {
    const source = await readFile('ki-kurier.html', 'utf8');
    // Leave nonzero stats from the last render, then let the real choose state stop rendering.
    const html = source.replace(/(^[ \t]*R\.render\(scene,cam\);?[ \t]*)\r?$/m,
      "$1;\n if(state==='play' && t>=.1)start();");
    expect(html).not.toBe(source);
    const result = await classic.sampleClassic(page, html, {warmupMs:0, sampleMs:700});
    expect(result.end.state).toBe('choose');
    expect(result.renderSamples).toBeGreaterThan(0);
    expect(result.skippedCallbacks).toBeGreaterThan(0);
    expect(result.renderSamples + result.skippedCallbacks).toBe(result.rafIntervalsMs.length);
    expect(result.renderCalls.min).toBeGreaterThan(0);
  } finally {
    await page.close();
  }
});

const uid = '00000000-0000-0000-0000-000000000001';
const user = { id:uid, aud:'authenticated', role:'authenticated', email:'driver@carexpert.de',
  email_confirmed_at:'2026-12-18T00:00:00Z', confirmed_at:'2026-12-18T00:00:00Z',
  created_at:'2026-12-18T00:00:00Z', app_metadata:{provider:'email',providers:['email']}, user_metadata:{username:'driver'} };
const otherUser = {...user,id:'00000000-0000-0000-0000-000000000002',email:'other@carexpert.de',user_metadata:{username:'other'}};
function token(account=user) {
  return `${Buffer.from(JSON.stringify({alg:'HS256',typ:'JWT'})).toString('base64url')}.${Buffer.from(JSON.stringify({
    sub:account.id, aud:'authenticated', role:'authenticated', email:account.email, exp:Math.floor(Date.now()/1000)+3600,
  })).toString('base64url')}.${Buffer.from('test-signature').toString('base64url')}`;
}
const session = (account=user) => ({access_token:token(account),refresh_token:`refresh-${account.id}`,expires_in:3600,token_type:'bearer',user:account});

async function backend(page, overrides = {}, account = user) {
  await page.route('**/api/config', route => route.fulfill({json:{
    supabaseUrl:'https://test.supabase.co',supabasePublishableKey:'public-fixture',
  }}));
  await page.route('**/api/login', route => route.fulfill({json:session(account)}));
  await page.route('https://test.supabase.co/**', async route => {
    const path = new URL(route.request().url()).pathname;
    if (overrides[path]) return overrides[path](route);
    if (path.endsWith('/user')) {
      const jwt=route.request().headers().authorization?.split(' ')[1];
      const sub=jwt ? JSON.parse(Buffer.from(jwt.split('.')[1],'base64url').toString()).sub : null;
      return route.fulfill({json:sub===otherUser.id?otherUser:user});
    }
    if (path.endsWith('/signup')) return route.fulfill({json:{...user,email_confirmed_at:null,confirmed_at:null}});
    if (path.endsWith('/token')) return route.fulfill({json:session()});
    if (path.endsWith('/get_leaderboard')) return route.fulfill({json:[{rank:1,username:'driver',total_ms:16000,achieved_at:'2026-12-18'}]});
    if (path.endsWith('/submit_score')) return route.fulfill({json:[{total_ms:16000,improved:true}]});
    if (path.endsWith('/logout') || path.endsWith('/resend') || path.endsWith('/recover')) return route.fulfill({json:{}});
    throw new Error(`Unexpected request ${path}`);
  });
}
async function login(page) {
  await page.getByLabel('Benutzername', {exact:true}).fill('driver');
  await page.getByLabel('Passwort', {exact:true}).fill('a valid password');
  await page.locator('#account-form').getByRole('button', {name:'Anmelden',exact:true}).click();
}

test('registration rejects the wrong domain and waits for email confirmation', async ({page}) => {
  await backend(page);
  await page.goto('/');
  await page.getByRole('button',{name:'Registrieren',exact:true}).click();
  await page.getByLabel('Benutzername', {exact:true}).fill('driver');
  await page.getByLabel('E-Mail', {exact:true}).fill('driver@evil.de');
  await page.getByLabel('Passwort', {exact:true}).fill('a valid password');
  await page.getByRole('button',{name:'Konto erstellen'}).click();
  await expect(page.getByRole('status')).toContainText('@carexpert.de');
  await page.getByLabel('E-Mail', {exact:true}).fill('driver@carexpert.de');
  await page.getByRole('button',{name:'Konto erstellen'}).click();
  await expect(page.getByRole('status')).toContainText('Bestätigungslink');
  await expect(page.locator('#game')).toHaveCount(0);
});

test('login shows a private leaderboard without email addresses and logout removes the game', async ({page}) => {
  await backend(page);
  await page.goto('/');
  await expect(page.locator('#leaderboard')).toBeHidden();
  await login(page);
  await expect(page.locator('#leaderboard')).toBeVisible();
  await expect(page.locator('#leaderboard')).toContainText('driver');
  await expect(page.locator('#leaderboard')).not.toContainText('@');
  await expect(page.locator('#leaderboard')).toContainText('0:16,000');
  await page.getByRole('button',{name:'Zeitfahren',exact:true}).click();
  await expect(page.locator('#game')).toHaveCount(1);
  await page.getByRole('button',{name:'Abmelden'}).click();
  await expect(page.locator('#game')).toHaveCount(0);
  await expect(page.locator('#leaderboard')).toBeHidden();
});

test('confirmation works in a fresh browser tab and expired links show an error', async ({page}) => {
  await backend(page);
  const s=session();
  await page.goto(`/#access_token=${s.access_token}&refresh_token=${s.refresh_token}&expires_in=3600&token_type=bearer&type=signup`);
  await expect(page.locator('#leaderboard')).toBeVisible();
  await page.getByRole('button',{name:'Abmelden'}).click();
  await page.goto('/#error=access_denied&error_code=otp_expired&error_description=Link+expired');
  await expect(page.getByRole('status')).toContainText('Link');
});

test('network failures and resend failures stay visible', async ({page}) => {
  await backend(page, {'/auth/v1/resend':route=>route.fulfill({status:429,json:{message:'Too many requests'}})});
  await page.goto('/');
  await page.getByRole('button',{name:'Registrieren',exact:true}).click();
  await page.getByLabel('E-Mail', {exact:true}).fill('driver@carexpert.de');
  await page.getByRole('button',{name:'Bestätigung erneut senden'}).click();
  await expect(page.getByRole('status')).toContainText('nicht');
});

test('mobile shell has no horizontal overflow', async ({page}) => {
  await backend(page);
  await page.setViewportSize({width:390,height:844});
  await page.goto('/');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('signed-in menu launches a time trial without scrolling and fills the desktop viewport', async ({page}) => {
  let boardRequests=0;
  await backend(page, {'/rest/v1/rpc/get_leaderboard':route=>{
    boardRequests++;
    return route.fulfill({json:[]});
  }});
  await page.setViewportSize({width:1440,height:840});
  await page.goto('/'); await login(page);
  await expect(page.locator('#leaderboard')).toBeVisible();
  await expect(page.locator('#game')).toHaveCount(0);
  await expect(page.getByRole('button',{name:'Rennen · Demnächst'})).toBeDisabled();
  await page.getByRole('button',{name:'Zeitfahren',exact:true}).click();
  await expect(page.locator('#leaderboard')).toBeHidden();
  for (const {width,height} of [{width:1440,height:840},{width:390,height:620}]) {
    await page.setViewportSize({width,height});
    const box=await page.locator('#game').boundingBox();
    expect(box).toMatchObject({x:0,width});
    expect(box.y+box.height).toBe(height);
    expect(await page.evaluate(()=>
      document.documentElement.scrollWidth === innerWidth && document.documentElement.scrollHeight === innerHeight
    )).toBe(true);
    const menu=page.getByRole('button',{name:'Hauptmenü'});
    const logout=page.getByRole('button',{name:'Abmelden'});
    await expect(menu).toBeInViewport();
    await expect(logout).toBeInViewport();
    if (width===1440) expect(box.y).toBe(0);
    else {
      for (const button of await Promise.all([menu.boundingBox(),logout.boundingBox()])) {
        expect(box.y).toBeGreaterThanOrEqual(button.y+button.height);
      }
    }
  }
  const game=page.frameLocator('#game');
  await game.locator('#go').click();
  await game.locator('.photo').first().click();
  await game.locator('#proceed').click();
  await expect(game.getByRole('button',{name:'Gas'})).toBeInViewport();
  await game.getByRole('button',{name:'Gas'}).click();
  await page.getByRole('button',{name:'Hauptmenü'}).click();
  await expect(page.locator('#game')).toHaveCount(0);
  await expect(page.locator('#leaderboard')).toBeVisible();
  await expect.poll(()=>boardRequests).toBe(2);
});

async function driveHostedGame(game) {
  await game.locator('#go').click();
  await game.locator('.photo').first().click();
  await game.locator('#proceed').click();
}

async function hostedHitTarget(page, target) {
  await expect(target).toBeInViewport();
  const {x,y,width,height}=await target.boundingBox();
  return page.evaluate(({x,y})=>document.elementFromPoint(x,y)?.id, {x:x+width/2,y:y+height/2});
}

test('hosted menu controls do not cover the gear at 320×568', async ({page}) => {
  await backend(page);
  await page.setViewportSize({width:320,height:568});
  await page.goto('/'); await login(page);
  await page.getByRole('button',{name:'Zeitfahren',exact:true}).click();
  const game=page.frameLocator('#game');
  await driveHostedGame(game);
  expect(await hostedHitTarget(page,game.locator('#gear'))).toBe('game');
  await page.getByRole('button',{name:'Hauptmenü'}).click();
  await expect(page.locator('#leaderboard')).toBeVisible();
});

for (const width of [450,560,561,667]) test.describe(`hosted short touch layout at ${width}×240`, () => {
  test.use({hasTouch:true,isMobile:true,viewport:{width,height:240}});

  test('a failed score does not intercept driving taps in the next round', async ({page}) => {
    const submissions=[];
    await backend(page, {'/rest/v1/rpc/submit_score':route=>{
      submissions.push(route.request().postDataJSON());
      return route.fulfill(submissions.length===1
        ? {status:503,json:{message:'Unavailable'}}
        : {json:[{total_ms:13000,improved:true}]});
    }});
    await page.goto('/'); await login(page);
    await page.getByRole('button',{name:'Zeitfahren',exact:true}).click();
    const game=page.frameLocator('#game');
    await game.locator('#go').waitFor({state:'visible'});
    const initialViewport=await page.locator('#game').boundingBox();
    await game.locator('body').evaluate(()=>{
      parent.postMessage({type:'ki-kurier:started',runId:'previous'},location.origin);
      parent.postMessage({type:'ki-kurier:finished',runId:'previous',drivingMs:10000,collisions:1},location.origin);
    });
    await expect(page.locator('#save-status')).toContainText('konnte nicht gespeichert werden');
    const retry=page.getByRole('button',{name:'Speichern erneut versuchen'});
    await game.locator('#go').click();
    await game.locator('.photo').first().click();
    await game.locator('#proceed').press('Enter');
    const viewport=await page.locator('#game').boundingBox();
    const groups=await game.locator('body').evaluate(()=>{
      return ['hud','timing','map','info','pad'].map(id=>{
        const {left,top,right,bottom}=document.getElementById(id).getBoundingClientRect();
        return {id,left,top,right,bottom};
      });
    });
    for (const [i,box] of groups.entries()) {
      expect(box.left,box.id).toBeGreaterThanOrEqual(0);
      expect(box.top,box.id).toBeGreaterThanOrEqual(0);
      expect(box.right,box.id).toBeLessThanOrEqual(viewport.width);
      expect(box.bottom,box.id).toBeLessThanOrEqual(viewport.height);
      for (const other of groups.slice(0,i)) {
        const overlapX=Math.min(box.right,other.right)-Math.max(box.left,other.left);
        const overlapY=Math.min(box.bottom,other.bottom)-Math.max(box.top,other.top);
        expect(Math.min(overlapX,overlapY),`${box.id} vs ${other.id} in ${viewport.height}px iframe`).toBeLessThanOrEqual(0);
      }
    }
    expect(viewport).toEqual(initialViewport);
    for (const name of ['Links','Rechts','Stopp','Rückwärts','Gas']) {
      const control=game.getByRole('button',{name,exact:true});
      expect.soft(await hostedHitTarget(page,control),name).toBe('game');
      await control.tap();
    }
    for (const id of ['hud','timing','map','info']) {
      expect(await hostedHitTarget(page,game.locator(`#${id}`)),id).toBe('game');
    }
    await expect(page.getByRole('button',{name:'Abmelden'})).toBeInViewport();
    await expect(page.locator('#save-status')).toBeHidden();
    await expect(retry).toBeHidden();
    await page.getByRole('button',{name:'Hauptmenü'}).tap();
    await expect(page.locator('#save-status')).toBeInViewport();
    await expect(page.locator('#save-status')).toContainText('Bestzeit konnte nicht gespeichert werden. Bitte erneut versuchen.');
    await retry.tap();
    await expect(page.locator('#save-status')).toContainText('Bestzeit gespeichert');
    expect(submissions).toEqual([{p_driving_ms:10000,p_collisions:1},{p_driving_ms:10000,p_collisions:1}]);
  });
});

async function openHudGame(page) {
  const html=await readFile('ki-kurier.html','utf8');
  const end=html.lastIndexOf('frame();');
  // Step the real animation frame with a fixed delta and no background frames.
  const controls=`
    window.requestAnimationFrame=()=>0;
    window.hudTest={
      tick(dt=0){clock.getDelta=()=>dt;frame();},
      speed(value){v=value;this.tick();},
      impact(){hit();this.tick();},
      arrive(){
        const target=phase?HOME:GOAL;
        car.position.set(target.x,0,target.z);v=0;
        for(let i=0;i<170&&state==='play';i++)update(.01);
        this.tick();
      }
    };
  `;
  await page.route('**/ki-kurier.html', route=>route.fulfill({
    contentType:'text/html',body:html.slice(0,end)+controls+html.slice(end),
  }));
  await page.goto('/ki-kurier.html');
  await page.locator('#go').click();
  for (const index of [0,3,4]) await page.locator('.photo').nth(index).click();
}

test('driving HUD converts signed speed to km/h and shows simulated gears', async ({page}) => {
  await openHudGame(page);
  await page.locator('#proceed').click();
  await expect(page.locator('#info')).toContainText('Gang');
  await expect(page.locator('#info')).toContainText('km/h');
  for (const [speed, kmh, gear] of [
    [0,'0','N'], [-0.01,'0','N'], [-5,'18','R'], [5,'18','1'], [6,'22','2'],
    [12,'43','3'], [17,'61','4'], [25,'90','5'], [30,'108','5'],
  ]) {
    await page.evaluate(value=>window.hudTest.speed(value),speed);
    await expect(page.locator('#speed')).toHaveText(kmh);
    await expect(page.locator('#gear')).toHaveText(gear);
  }
});

test('driving HUD changes text only when the displayed driving value changes', async ({page}) => {
  await openHudGame(page);
  await page.locator('#proceed').click();
  const mutations=await page.evaluate(()=>{
    const ids=['leg','distance','speed','gear','penalty','hits'];
    const read=()=>Object.fromEntries(ids.map(id=>[id,document.getElementById(id).textContent]));
    const observer=new MutationObserver(()=>{});
    for(const id of ids)observer.observe(document.getElementById(id),{childList:true});
    const changed=()=>observer.takeRecords().map(record=>record.target.id).sort();
    window.hudTest.tick();
    const stationary=changed(), before=read();
    window.hudTest.speed(-5);
    const reversing=changed(), reverse=read();
    window.hudTest.speed(5);
    const forward=changed(), ahead=read();
    window.hudTest.impact();
    const impact=changed(), after=read();
    observer.disconnect();
    return {stationary,before,reversing,reverse,forward,ahead,impact,after};
  });
  expect(mutations.stationary).toEqual([]);
  expect(mutations.reversing).toEqual(['gear','speed']);
  expect(mutations.reverse).toEqual({...mutations.before,speed:'18',gear:'R'});
  expect(mutations.forward).toEqual(['gear']);
  expect(mutations.ahead).toEqual({...mutations.reverse,gear:'1'});
  expect(mutations.impact).toEqual(['penalty']);
  expect(mutations.after).toEqual({...mutations.ahead,penalty:'+3 s'});
});

test('driving HUD resets raw time but keeps the local best including penalties', async ({page}) => {
  await openHudGame(page);
  const clock=page.locator('#clock'), proceed=page.locator('#proceed'), best=page.locator('#best');
  const advance=dt=>page.evaluate(value=>window.hudTest.tick(value),dt);
  const arrive=()=>page.evaluate(()=>window.hudTest.arrive());
  await advance(.1);
  await proceed.click();
  await expect(clock).toHaveText('0:00,000');
  await expect(page.locator('#timing')).toContainText('Lokale Bestzeit inkl. Strafen');
  await expect(best).toHaveText('—');
  await advance(.043);
  await expect(clock).toHaveText('0:00,043');
  await page.evaluate(()=>window.hudTest.impact());
  await expect(page.locator('#penalty')).toHaveText('+3 s');
  await arrive();
  await expect(page.locator('#screen')).toHaveText('Bild-KI-Auswertung');
  await expect(clock).toBeHidden();
  for(let i=0;i<22;i++)await advance(.1);
  await expect(page.locator('#screen')).toHaveText('KI-Kalkulation');
  await advance(.1);
  await proceed.click();
  await expect(clock).toHaveText('0:01,653');
  await advance(.052);
  await expect(clock).toHaveText('0:01,705');
  await arrive();
  await expect(page.locator('#screen')).toHaveText('Kalkulation importieren');
  await proceed.click();
  await page.locator('#go').click();
  await advance(.1);
  await page.locator('.photo').first().click();
  await proceed.click();
  await expect(clock).toHaveText('0:00,000');
  await expect(best).toHaveText('0:06,315');
});

test('driving HUD floats in four corners without covering touch controls', async ({page}) => {
  await openHudGame(page);
  await page.locator('#proceed').click();
  await page.evaluate(()=>window.hudTest.speed(30));
  const info=page.locator('#info');
  await expect(info).toContainText('Strafzeit');
  await expect(info).toContainText('Pylonen');
  await expect(page.locator('#penalty')).toHaveText('+0 s');
  await expect(page.locator('#hits')).toHaveText('0');
  const overlaps=(a,b)=>a.x<b.x+b.width&&b.x<a.x+a.width&&a.y<b.y+b.height&&b.y<a.y+a.height;
  for (const [width,height] of [[1920,1080],[1280,720],[1280,360],[390,844],[320,568],[667,240]]) {
    await page.setViewportSize({width,height});
    const ids=['hud','timing','map','info',...(width<=760?['pad']:[])];
    const boxes=await page.evaluate(ids=>ids.map(id=>{
      const element=document.getElementById(id);
      if (!element?.getClientRects().length) return null;
      const {x,y,width,height}=element.getBoundingClientRect();
      return {x,y,width,height};
    }),ids);
    for (const [i,box] of boxes.entries()) {
      const label=`#${ids[i]} at ${width}×${height}`;
      expect(box,label).not.toBeNull();
      expect(box.x,label).toBeGreaterThanOrEqual(0);
      expect(box.y,label).toBeGreaterThanOrEqual(0);
      expect(box.x+box.width,label).toBeLessThanOrEqual(width);
      expect(box.y+box.height,label).toBeLessThanOrEqual(height);
      for (let j=0;j<i;j++) expect(overlaps(box,boxes[j]),`${label} overlaps #${ids[j]}`).toBe(false);
    }
    const [nav,timing,map,telemetry]=boxes;
    expect(nav.x+nav.width/2).toBeLessThan(width/2);
    expect(nav.y+nav.height/2).toBeLessThan(height/2);
    expect(timing.x+timing.width/2).toBeGreaterThan(width/2);
    expect(timing.y+timing.height/2).toBeLessThan(height/2);
    expect(map.x+map.width/2).toBeLessThan(width/2);
    expect(map.y+map.height/2).toBeGreaterThan(height/2);
    expect(telemetry.x+telemetry.width/2).toBeGreaterThan(width/2);
    expect(telemetry.y+telemetry.height/2).toBeGreaterThan(height/2);
  }
  for (const id of ['speed','gear','clock','best']) {
    const style=await page.locator(`#${id}`).evaluate(element=>{
      const s=getComputedStyle(element);
      return {italic:s.fontStyle,weight:Number(s.fontWeight),outline:parseFloat(s.webkitTextStrokeWidth)};
    });
    expect(style.italic,id).toBe('italic');
    expect(style.weight,id).toBeGreaterThanOrEqual(800);
    expect(style.outline,id).toBeGreaterThan(0);
  }
});

test('returning just after finishing keeps a pending score and retries it from the menu', async ({page}) => {
  const submissions=[];
  let failFirst;
  const pending=new Promise(resolve=>{failFirst=resolve;});
  await backend(page, {
    '/rest/v1/rpc/submit_score':async route=>{
      submissions.push(route.request().postDataJSON());
      if (submissions.length===1) {
        await pending;
        return route.fulfill({status:503,json:{message:'Unavailable'}});
      }
      return route.fulfill({json:[{total_ms:13000,improved:true}]});
    },
    '/rest/v1/rpc/get_leaderboard':route=>route.fulfill({json:[
      {rank:1,username:'driver',total_ms:submissions.length>1 ? 13000 : 16000,achieved_at:'2026-12-18'},
    ]}),
  });
  await page.goto('/'); await login(page);
  await expect(page.locator('#leaderboard')).toContainText('0:16,000');
  await page.getByRole('button',{name:'Zeitfahren',exact:true}).click();
  const frame=await page.locator('#game').elementHandle().then(el=>el.contentFrame());
  await frame.evaluate(()=>{
    parent.postMessage({type:'ki-kurier:started',runId:'done'},location.origin);
    parent.postMessage({type:'ki-kurier:finished',runId:'done',drivingMs:10000,collisions:1},location.origin);
    parent.postMessage({type:'ki-kurier:started',runId:'next'},location.origin);
    parent.document.querySelector('#main-menu').click();
    parent.postMessage({type:'ki-kurier:started',runId:'stale'},location.origin);
    parent.postMessage({type:'ki-kurier:finished',runId:'stale',drivingMs:9000,collisions:0},location.origin);
  });
  await expect(page.locator('#game')).toHaveCount(0);
  await expect(page.locator('#save-status')).toContainText('wird gespeichert');
  failFirst();
  await page.getByRole('button',{name:'Speichern erneut versuchen'}).click();
  await expect(page.locator('#save-status')).toContainText('Bestzeit gespeichert');
  await expect(page.locator('#leaderboard')).toContainText('0:13,000');
  expect(submissions).toEqual([{p_driving_ms:10000,p_collisions:1},{p_driving_ms:10000,p_collisions:1}]);
});

test('full workflow submits only after import using the real game finish event', async ({page}) => {
  let submitted;
  await backend(page, {'/rest/v1/rpc/submit_score':route => {
    submitted=route.request().postDataJSON();
    return route.fulfill({json:[{total_ms:submitted.p_driving_ms,improved:true}]});
  }});
  const html=await readFile('ki-kurier.html','utf8');
  const end=html.lastIndexOf('</script>');
  // Position the car deterministically; execute the real destination, scan and win logic.
  const controls=`\nwindow.testDriving={arrive(){const target=phase?HOME:GOAL;car.position.set(target.x,0,target.z);v=0;update(1.6);},scan(){scanFrame(10);}};\n`;
  await page.route('**/ki-kurier.html', route=>route.fulfill({contentType:'text/html',body:html.slice(0,end)+controls+html.slice(end)}));
  const errors=[];
  page.on('pageerror', error=>errors.push(error.message));
  await page.goto('/');
  await login(page);
  await page.getByRole('button',{name:'Zeitfahren',exact:true}).click();
  const game=page.frameLocator('#game');
  await game.locator('#go').click();
  for (const index of [0,3,4]) await game.locator('.photo').nth(index).click();
  await game.locator('#proceed').click();
  const frame=page.frames().find(frame=>frame.url().endsWith('/ki-kurier.html'));
  await frame.evaluate(()=>window.testDriving.arrive());
  await frame.evaluate(()=>window.testDriving.scan());
  await expect(game.locator('#screen')).toHaveText('KI-Kalkulation');
  await game.locator('#proceed').click();
  await frame.evaluate(()=>window.testDriving.arrive());
  await expect(game.locator('#screen')).toHaveText('Kalkulation importieren');
  expect(submitted).toBeUndefined();
  await game.locator('#proceed').click();
  await expect(page.locator('#save-status')).toContainText('Bestzeit gespeichert');
  expect(submitted.p_driving_ms).toBeGreaterThanOrEqual(3200);
  expect(submitted.p_collisions).toBe(0);
  expect(errors).toEqual([]);
});

test('failed result save can be retried without changing its payload', async ({page}) => {
  const submissions=[];
  await backend(page, {'/rest/v1/rpc/submit_score':route => {
    submissions.push(route.request().postDataJSON());
    return route.fulfill(submissions.length===1
      ? {status:503,json:{message:'Unavailable'}}
      : {json:[{total_ms:16000,improved:true}]});
  }});
  await page.goto('/'); await login(page);
  await page.getByRole('button',{name:'Zeitfahren',exact:true}).click();
  await expect(page.locator('#game')).toHaveCount(1);
  const frame=await page.locator('#game').elementHandle().then(el=>el.contentFrame());
  await frame.evaluate(()=>{
    parent.postMessage({type:'ki-kurier:started',runId:'retry'},location.origin);
    parent.postMessage({type:'ki-kurier:finished',runId:'retry',drivingMs:10000,collisions:2},location.origin);
  });
  await expect(page.locator('#retry')).toBeVisible();
  await page.locator('#retry').click();
  await expect(page.locator('#save-status')).toContainText('Bestzeit gespeichert');
  expect(submissions).toEqual([{p_driving_ms:10000,p_collisions:2},{p_driving_ms:10000,p_collisions:2}]);
});

test('offline file remains playable without external requests', async ({page}) => {
  const errors=[], external=[];
  page.on('pageerror', error=>errors.push(error.message));
  await page.route(/^https?:/, route=>{external.push(route.request().url());return route.abort();});
  await page.goto(pathToFileURL(resolve('ki-kurier.html')).href);
  await page.locator('#go').click();
  await expect(page.locator('#screen')).toHaveText('Schadenbilder auswählen');
  await expect(page.locator('#proceed')).toBeDisabled();
  await page.locator('.photo').first().click();
  await page.locator('#proceed').click();
  await expect(page.locator('#hud')).toBeVisible();
  await page.keyboard.press('ArrowUp');
  expect(external).toEqual([]);
  expect(errors).toEqual([]);
});

test('password recovery link allows updating the password and returns to login', async ({page}) => {
  let updated;
  await backend(page, {'/auth/v1/user':route=>{
    if (route.request().method()==='PUT') updated=route.request().postDataJSON();
    return route.fulfill({json:user});
  }});
  const s=session();
  await page.goto(`/#access_token=${s.access_token}&refresh_token=${s.refresh_token}&expires_in=3600&token_type=bearer&type=recovery`);
  await expect(page.locator('#submit')).toHaveText('Neues Passwort speichern');
  await page.getByLabel('Passwort',{exact:true}).fill('new safe password');
  await page.locator('#submit').click();
  await expect(page.getByRole('status')).toContainText('Passwort geändert');
  expect(updated.password).toBe('new safe password');
  await expect(page.locator('#game')).toHaveCount(0);
});

test('recovery is invalidated when another tab switches accounts', async ({page,context}) => {
  await backend(page);
  const s=session();
  await page.goto(`/#access_token=${s.access_token}&refresh_token=${s.refresh_token}&expires_in=3600&token_type=bearer&type=recovery`);
  await expect(page.locator('#submit')).toHaveText('Neues Passwort speichern');
  const other=await context.newPage();
  await backend(other,{},otherUser);
  // Start on the login screen without disturbing the recovery tab's existing session.
  await other.goto('/');
  await other.evaluate(async s=>{
    localStorage.setItem('sb-test-auth-token',JSON.stringify({...s,expires_at:Math.floor(Date.now()/1000)+3600}));
    const channel=new BroadcastChannel('sb-test-auth-token');
    channel.postMessage({event:'SIGNED_IN',session:s});
    channel.close();
  },session(otherUser));
  await expect(page.locator('#submit')).not.toHaveText('Neues Passwort speichern');
  await expect(page.locator('#leaderboard')).toBeVisible();
});

test('delayed login cannot undo an account change followed by logout', async ({page,context}) => {
  await backend(page);
  let release, arrived;
  const pending=new Promise(resolve=>{release=resolve;});
  const requested=new Promise(resolve=>{arrived=resolve;});
  await page.route('**/api/login',async route=>{
    arrived(); await pending; await route.fulfill({json:session()});
  });
  await page.goto('/'); await login(page); await requested;
  const other=await context.newPage();
  await backend(other,{},otherUser);
  await other.goto('/'); await login(other);
  await expect(page.locator('#leaderboard')).toBeVisible();
  await page.getByRole('button',{name:'Abmelden'}).click();
  release();
  await expect(page.locator('#submit')).toBeEnabled();
  await expect(page.locator('#leaderboard')).toBeHidden();
  expect(await page.evaluate(()=>localStorage.getItem('sb-test-auth-token'))).toBeNull();
});
