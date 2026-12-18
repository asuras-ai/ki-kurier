import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createLoginHandler, trustedClientIp } from '../lib/login.js';
import config from '../api/config.js';

function response() {
  return { headers: {}, setHeader(k,v) { this.headers[k]=v; }, status(n) { this.code=n; return this; }, json(body) { this.body=body; return this; } };
}
function setup({ email='driver@carexpert.de', allowed=true, rpcError=false, confirmed=true, badPassword=false } = {}) {
  const calls = [];
  const admin = { async rpc(name, args) {
    calls.push([name,args]);
    return { data:name==='resolve_login_email'?email:allowed, error:rpcError?{message:'private database error'}:null };
  } };
  let clients = 0;
  const handler = createLoginHandler({
    admin, hashKey: value => `hashed:${value}`, clientIp: () => '127.0.0.1',
    createAuthClient() {
      clients++;
      return { auth: { async signInWithPassword(credentials) {
        if (badPassword) return { data:{user:null,session:null}, error:{code:'invalid_credentials',status:400} };
        assert.equal(credentials.email, email);
        return { data: { user:{email,email_confirmed_at:confirmed?'2026-01-01':null},
          session:{access_token:`access-${clients}`,refresh_token:`refresh-${clients}`} }, error:null };
      } } };
    },
  });
  return { handler, calls };
}
const request = { method:'POST', headers:{'content-type':'application/json'}, body:{username:'Driver',password:'a valid password'} };
test('unknown username and incorrect password produce identical public errors', async () => {
  const a=response(), b=response();
  await setup({email:null}).handler(request,a);
  await setup({badPassword:true}).handler(request,b);
  assert.equal(a.code,401);
  assert.deepEqual(a.body,b.body);
});
test('login returns only session tokens and isolates auth clients per request', async () => {
  const {handler,calls}=setup(), a=response(), b=response();
  await handler(request,a); await handler(request,b);
  assert.equal(a.code,200);
  assert.deepEqual(a.body,{access_token:'access-1',refresh_token:'refresh-1'});
  assert.equal(b.body.access_token,'access-2');
  assert.equal(calls[0][1].p_limit,100);
  assert.equal(calls[1][1].p_limit,10);
});
test('unconfirmed and wrong-domain accounts never receive sessions', async () => {
  for (const opts of [{confirmed:false},{email:'x@evil.de'}]) {
    const res=response(); await setup(opts).handler(request,res);
    assert.notEqual(res.code,200); assert.equal(res.body.access_token,undefined);
  }
});
test('rate limits and infrastructure failures are explicit and do not leak details', async () => {
  for (const [opts,expected] of [[{allowed:false},429],[{rpcError:true},503]]) {
    const res=response(); await setup(opts).handler(request,res);
    assert.equal(res.code,expected);
    assert.equal(JSON.stringify(res.body).includes('private'),false);
  }
});
test('malformed requests cannot reach authentication', async () => {
  for (const [req,expected] of [[{...request,method:'GET'},405],[{...request,body:{username:'a!',password:'x'}},400],
    [{...request,body:{username:'driver',password:'x'.repeat(129)}},400]]) {
    const {handler,calls}=setup(), res=response(); await handler(req,res);
    assert.equal(res.code,expected); assert.equal(calls.length,0);
  }
});
test('client IP ignores spoofable forwarded headers outside Vercel', () => {
  const req={headers:{'x-forwarded-for':'evil','x-vercel-forwarded-for':'192.0.2.1'},socket:{remoteAddress:'127.0.0.1'}};
  assert.equal(trustedClientIp(req,false),'127.0.0.1');
  assert.equal(trustedClientIp(req,true),'192.0.2.1');
});
test('public config exposes no server secrets', () => {
  const env={...process.env};
  try {
    process.env.SUPABASE_URL='https://example.supabase.co';
    process.env.SUPABASE_PUBLISHABLE_KEY='public';
    process.env.SUPABASE_SERVICE_ROLE_KEY='private';
    const res=response(); config({method:'GET'},res);
    assert.deepEqual(res.body,{supabaseUrl:'https://example.supabase.co',supabasePublishableKey:'public'});
  } finally { process.env=env; }
});
