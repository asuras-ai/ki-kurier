import { chromium } from '@playwright/test';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { cpus, platform, release } from 'node:os';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

export const captureSettings = { viewport:{width:1280,height:720}, deviceScaleFactor:1 };
const fixtureURL = 'http://127.0.0.1/classic-benchmark.html';
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const defaultSample = { warmupMs:5000, sampleMs:30000 };

async function openFixture(page, html, fixed) {
  const entry = /(^[ \t]*)frame\(\);(?=\s*<\/script>\s*<\/body>\s*<\/html>\s*$)/m.exec(html);
  if (!entry) throw new Error('Expected frame(); at the end of the final game module');
  const controls = `
    const fixtureSeed = seed;
    const fixtureState = () => ({
      x:car.position.x, y:car.position.y, z:car.position.z, speed:v, heading,
      drivingSeconds:t, collisions:dmg, coneHits:hits, arrivalProgress:prog,
      state, phase, attempts:attempts ?? null, bestSeconds:best,
    });
    const fixturePose = (x,z,angle) => {
      clearInput(); car.position.set(x,0,z); heading=angle; v=steer=0; snap=true;
    };
    const fixturePress = (...codes) => {
      clearInput();
      for (const code of codes) keys[code]=true;
    };
    const fixtureStart = () => {
      $('go').click();
      for (const index of [0,3,4]) document.querySelectorAll('.photo')[index].click();
      $('proceed').click();
    };
    const fixtureWebGL = () => {
      const gl=R.getContext(), debug=gl.getExtension('WEBGL_debug_renderer_info');
      return {
        version:gl.getParameter(gl.VERSION),
        renderer:gl.getParameter(gl.RENDERER),
        unmaskedVendor:debug ? gl.getParameter(debug.UNMASKED_VENDOR_WEBGL) : null,
        unmaskedRenderer:debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : null,
        attributes:gl.getContextAttributes(),
        threeRevision:THREE.REVISION, pixelRatio:R.getPixelRatio(),
        drawingBuffer:[gl.drawingBufferWidth,gl.drawingBufferHeight],
        shadowMap:sun.shadow.mapSize.toArray(),
      };
    };
    ${fixed ? `
    let fixtureDelta = 0;
    window.requestAnimationFrame=()=>0;
    clock.getDelta=()=>{
      const dt=fixtureDelta;
      fixtureDelta=0;
      clock.elapsedTime+=dt;
      return dt;
    };
    ` : ''}
    window.classicFixture = {
      state:()=>({
        ...fixtureState(), wheelRoll:wheels[0].rotation.x,
        scanImageIndex:state==='scan' ? scanIndex : null,
      }),
      pose:fixturePose, press:fixturePress, start:fixtureStart,
      advance(steps){
        for (let i=0;i<steps;i++){
          fixtureDelta=.01;
          frame();
        }
      },
      arrive(){
        const target=phase ? HOME : GOAL;
        fixturePose(target.x,target.z,heading);
        this.advance(170);
      },
      proceed(){ $('proceed').click(); },
      restart(){ $('go').click(); },
      scene(){
        // Read the last rendered frame before returning from the browser task.
        return {
          camera:cam.position.toArray(), orientation:cam.quaternion.toArray(),
          png:R.domElement.toDataURL('image/png').split(',')[1],
        };
      },
      webgl:fixtureWebGL,
      sample({warmupMs,sampleMs}){
        fixtureStart();
        const resetRoute=()=>{
          seed=fixtureSeed; reset(); drive(false); fixturePose(-60,60,Math.PI);
          fixturePress('ArrowUp');
        };
        resetRoute();
        return new Promise((resolve,reject)=>{
          const deadline=setTimeout(()=>{
            cancelAnimationFrame(id);
            reject(new Error('RAF sampling timed out; keep the game page in the foreground'));
          },warmupMs+sampleMs+10000);
          let id, beginning, first, last, start, lastRender, skippedCallbacks=0, northbound=true;
          const intervals=[], calls=[], triangles=[];
          function observe(now){
            beginning ??= now;
            if (first===undefined && now-beginning>=warmupMs){
              resetRoute(); northbound=true;
              start=fixtureState(); first=last=now;
              lastRender=R.info.render.frame;
            }else if (first!==undefined){
              intervals.push(now-last); last=now;
              const stats=R.info.render;
              if (stats.frame===lastRender) skippedCallbacks++;
              else {
                lastRender=stats.frame;
                calls.push(stats.calls); triangles.push(stats.triangles);
              }
              if (now-first>=sampleMs){
                clearTimeout(deadline);
                resolve({intervals,calls,triangles,skippedCallbacks,start,end:fixtureState(),elapsedMs:now-first});
                return;
              }
            }
            const z=car.position.z;
            if (northbound && z<=-13){ northbound=false; fixturePress('ArrowDown'); }
            else if (!northbound && z>=59){ northbound=true; fixturePress('ArrowUp'); }
            id=requestAnimationFrame(observe);
          }
          id=requestAnimationFrame(observe);
        });
      },
    };
  `;
  const body = html.slice(0, entry.index)+controls+html.slice(entry.index);
  // Standalone HTML is fulfilled locally; nothing is served or requested remotely.
  await page.route('**/*', route => route.request().url() === fixtureURL
    ? route.fulfill({ contentType:'text/html', body })
    : route.abort());
  await page.goto(fixtureURL);
  await page.waitForFunction(() => Boolean(window.classicFixture), null, {timeout:10000});
}

export async function captureClassic(page, html, writeScene = () => {}) {
  await openFixture(page, html, true);
  const { checkpoints, scenes } = await page.evaluate(() => {
    const f = window.classicFixture;
    const checkpoints={}, scenes={};
    const record=(name, scene=false)=>{
      checkpoints[name]=f.state();
      if (scene) scenes[name]=f.scene();
    };
    const step=(name, count, codes, scene=false)=>{
      f.press(...codes);
      f.advance(count);
      record(name,scene);
    };
    f.start();
    f.advance(1);
    record('launch',true);
    f.pose(-60,60,Math.PI);
    step('acceleration',100,['ArrowUp'],true);
    step('coast',40,[]);
    step('brake',40,['Space']);
    step('reverse',45,['ArrowDown']);
    step('turn',45,['ArrowDown','ArrowLeft'],true);
    f.pose(-60,-25,Math.PI);
    step('impact',170,['ArrowUp']);
    f.arrive(); record('scan');
    f.advance(80); record('scanning');
    f.advance(140); record('review');
    f.proceed(); f.advance(1); record('return',true);
    f.arrive(); record('importing');
    f.proceed(); record('finish');
    f.restart(); record('restart');
    return {checkpoints,scenes};
  });
  for (const [name, scene] of Object.entries(scenes)) {
    const {png, ...camera} = scene;
    const bytes = Buffer.from(png,'base64');
    await writeScene(name,bytes);
    scenes[name] = {...camera, sha256:digest(bytes)};
  }
  return { checkpoints, scenes, webgl:await page.evaluate(() => window.classicFixture.webgl()) };
}

function distribution(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a,b) => a-b);
  const middle = Math.floor(sorted.length/2);
  return {
    min:sorted[0], median:sorted.length%2 ? sorted[middle] : (sorted[middle-1]+sorted[middle])/2,
    p95:sorted[Math.ceil(sorted.length*.95)-1], max:sorted.at(-1),
  };
}

export async function sampleClassic(page, html, {warmupMs,sampleMs} = defaultSample) {
  await openFixture(page, html, false);
  const webgl = await page.evaluate(() => window.classicFixture.webgl());
  let timeout;
  try {
    const { intervals, calls, triangles, ...route } = await Promise.race([
      page.evaluate(options => window.classicFixture.sample(options), {warmupMs,sampleMs}),
      new Promise((_,reject) => {
        timeout=setTimeout(() => reject(new Error('Browser did not finish RAF sampling')),warmupMs+sampleMs+12000);
      }),
    ]);
    return {
      warmupMs,sampleMs,webgl,...route,
      rafIntervalsMs:intervals, rafCallbackPacingMs:distribution(intervals), renderSamples:calls.length,
      renderCalls:distribution(calls), triangles:distribution(triangles),
    };
  } finally {
    clearTimeout(timeout);
  }
}

async function main() {
  const { values } = parseArgs({ options:{
    source:{type:'string'}, output:{type:'string'},
    'capture-only':{type:'boolean'}, headless:{type:'boolean'},
  }});
  const {source,output,headless=false} = values;
  if (!source || !output || resolve(source)===resolve(output)) {
    throw new Error('Usage: node scripts/benchmark-game.mjs --source <HTML> --output <JSON> [--capture-only] [--headless]');
  }
  const bytes = await readFile(source);
  const html = bytes.toString('utf8');
  const browser = await chromium.launch({channel:'msedge',headless});
  const usePage = async fn => {
    const page = await browser.newPage(captureSettings);
    try { return await fn(page); } finally { await page.close(); }
  };
  try {
    const deterministic = await usePage(page => captureClassic(page,html,
      (name,png) => writeFile(`${output}.${name}.png`,png)));
    const runs = [];
    if (!values['capture-only']) {
      for (let n=1;n<=3;n++) {
        console.error(`Classic Edge run ${n}/3: 5 s warm-up, 30 s sampling`);
        runs.push(await usePage(page => sampleClassic(page,html)));
      }
    }
    await writeFile(output,JSON.stringify({
      source:resolve(source), sourceSha256:digest(bytes),
      environment:{browser:`Edge ${browser.version()}`,headless,platform:platform(),osRelease:release(),
        cpu:cpus()[0]?.model,...captureSettings},
      deterministic, runs,
    },null,2)+'\n');
  } finally {
    await browser.close();
  }
}

if (process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  await main();
}
