import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

let db;
const first = '00000000-0000-0000-0000-000000000001';
const second = '00000000-0000-0000-0000-000000000002';
before(async () => {
  db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create role supabase_auth_admin;
    create schema auth;
    create table auth.users (
      id uuid primary key, email text, email_confirmed_at timestamptz,
      raw_user_meta_data jsonb default '{}'::jsonb
    );
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    grant usage on schema public, auth to anon, authenticated, service_role;
    grant execute on function auth.uid() to authenticated;
  `);
  await db.exec(await readFile('supabase/migrations/202612180001_accounts_scores.sql', 'utf8'));
});
after(async () => { await db?.close(); });

async function user(id, email, username, confirmed = true) {
  await db.query(`insert into auth.users values ($1, $2, $3, $4)`,
    [id, email, confirmed ? new Date().toISOString() : null, { username }]);
}
async function as(role, id, fn) {
  await db.exec(`set role ${role}`);
  await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [id ?? '']);
  try { return await fn(); } finally { await db.exec('reset role'); }
}

test('domain and username guards apply even without the dashboard hook', async () => {
  for (const email of [null, 'x@other.de', 'x@sub.carexpert.de', 'x@carexpert.de.evil', 'x@@carexpert.de']) {
    await assert.rejects(user(first, email, 'driver'), /carexpert/);
  }
  await assert.rejects(user(first, 'x@carexpert.de', 'a!'), /Benutzername/);
  await user(first, 'x@CAREXPERT.DE', 'Driver');
  await assert.rejects(user(second, 'y@carexpert.de', 'DRIVER'), /unique/);
  assert.equal((await db.query('select count(*) from auth.users')).rows[0].count, 1);
  await user(second, 'y@carexpert.de', 'other', false);
  await assert.rejects(db.query('update auth.users set email=$1 where id=$2', ['x@evil.de', first]), /carexpert/);
});

test('hook rejects unwanted accounts before insertion', async () => {
  for (const email of ['x@evil.de', null]) {
    const { rows } = await db.query('select public.before_user_created($1) as result',
      [{ user: { email, user_metadata: { username: 'driver' } } }]);
    assert.equal(rows[0].result.error.http_code, 400);
  }
});

test('score authorization uses the current confirmed identity', async () => {
  for (const [role, id] of [['anon', null], ['authenticated', second]]) {
    await as(role, id, async () => {
      await assert.rejects(db.query('select * from public.get_leaderboard()'));
      await assert.rejects(db.query('select * from public.submit_score(10000, 2)'));
    });
  }
  await as('authenticated', first, async () => {
    const result = await db.query('select * from public.submit_score(10000, 2)');
    assert.equal(Number(result.rows[0].total_ms), 16000);
    assert.equal(result.rows[0].improved, true);
    await assert.rejects(db.query('update public.best_scores set total_ms=1'));
    await assert.rejects(db.query("update public.profiles set username='hacked'"));
    await assert.rejects(db.query("select public.resolve_login_email('driver')"));
  });
  await db.query('update auth.users set email_confirmed_at=null where id=$1', [first]);
  await as('authenticated', first, () => assert.rejects(db.query('select * from public.get_leaderboard()')));
  await db.query('update auth.users set email_confirmed_at=now() where id=$1', [first]);
});

test('personal best cannot regress and invalid scores fail', async () => {
  await as('authenticated', first, async () => {
    for (const args of ['0,0', '-1,0', '1,-1', '86400001,0', '1000,2147483647', 'null,0']) {
      await assert.rejects(db.query(`select * from public.submit_score(${args})`), /Fahrzeit/);
    }
    assert.equal((await db.query('select * from public.submit_score(17000,0)')).rows[0].improved, false);
    await db.query('select * from public.submit_score(15000,0)');
    const board = (await db.query('select * from public.get_leaderboard()')).rows;
    assert.equal(Number(board[0].total_ms), 15000);
    assert.deepEqual(Object.keys(board[0]).sort(), ['achieved_at', 'rank', 'total_ms', 'username']);
    assert.equal((await db.query('select * from public.submit_score(15000,0)')).rows[0].improved, false);
  });
});

test('service-only login lookup and persistent attempt limits', async () => {
  await as('service_role', null, async () => {
    assert.equal((await db.query("select public.resolve_login_email('driver') as email")).rows[0].email, 'x@CAREXPERT.DE');
    for (let i = 0; i < 11; i++) {
      const result = await db.query("select public.consume_login_attempt('hash',10) as allowed");
      assert.equal(result.rows[0].allowed, i < 10);
    }
  });

  await db.exec("update public.login_attempts set started_at=now()-interval '16 minutes'");
  await as('service_role', null, async () => {
    assert.equal((await db.query("select public.consume_login_attempt('hash',10) as allowed")).rows[0].allowed, true);
  });
});

test('equal scores share rank and private tables cannot be read by players', async () => {
  await db.query('update auth.users set email_confirmed_at=now() where id=$1', [second]);
  await as('authenticated', second, async () => {
    await db.query('select * from public.submit_score(15000,0)');
    const board=(await db.query('select * from public.get_leaderboard()')).rows;
    assert.deepEqual(board.map(row=>Number(row.rank)),[1,1]);
    await assert.rejects(db.query('select * from public.profiles'));
    await assert.rejects(db.query('select * from public.best_scores'));
    await assert.rejects(db.query('select * from public.login_attempts'));
    await assert.rejects(db.query("select public.consume_login_attempt('guess',10)"));
  });
});
