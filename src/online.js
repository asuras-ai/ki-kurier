import { createClient } from '@supabase/supabase-js';
import { normalizeUsername, normalizeWorkEmail } from '../lib/policy.js';
import { createGameBridge } from './game-bridge.js';

const $ = id => document.getElementById(id);
let client, mode = 'login', owner = null, generation = 0, recovery = false;
let activeGame, publicConfig, boardRequest = 0;
let saves = new Map(), lastSave = '';
let authRevision = 0, sessionOwner = null, recoverySession = null;
const status = message => { $('status').textContent = message; };
const redirectTo = location.origin + '/';
const fragment = new URLSearchParams(location.hash.slice(1));
recovery = fragment.get('type') === 'recovery';
const linkError = fragment.has('error');
if (linkError) history.replaceState(null, '', location.pathname);
addEventListener('hashchange', () => {
  const params = new URLSearchParams(location.hash.slice(1));
  if (params.has('access_token') || params.has('error')) location.reload();
});

function setMode(next) {
  authRevision++;
  mode = next;
  $('username-field').hidden = next !== 'login' && next !== 'register';
  $('email-field').hidden = next !== 'register' && next !== 'recover';
  $('password-field').hidden = next === 'recover';
  $('username').required = !$('username-field').hidden;
  $('email').required = !$('email-field').hidden;
  $('password').required = !$('password-field').hidden;
  $('password').minLength = next === 'register' || next === 'reset' ? 12 : 1;
  $('password').autocomplete = next === 'login' ? 'current-password' : 'new-password';
  $('password').value = '';
  $('password-help').hidden = next !== 'register';
  $('resend').hidden = next !== 'register';
  $('forgot').hidden = next === 'reset';
  $('submit').textContent = { login:'Anmelden', register:'Konto erstellen', recover:'Passwort-Link senden', reset:'Neues Passwort speichern' }[next];
  $('login-tab').setAttribute('aria-pressed', next === 'login');
  $('register-tab').setAttribute('aria-pressed', next === 'register');
}

function releaseBridge(bridge) {
  if (!saves.has(bridge)) bridge?.dispose();
}

function removeGame() {
  releaseBridge(activeGame?.bridge);
  activeGame = null;
  $('game-host').replaceChildren();
  $('game-host').hidden = true;
  $('main-menu').hidden = true;
  document.body.classList.remove('playing');
}

function showSaveStatus() {
  const retry = [...saves.values()].find(save => save.retry);
  $('retry').hidden = !retry;
  $('save-status').textContent = retry?.message || (saves.size ? 'Bestzeit wird gespeichert …' : lastSave);
}

function clearAccount() {
  owner = null;
  generation++;
  for (const game of saves.keys()) game.dispose();
  saves = new Map();
  lastSave = '';
  removeGame();
  showSaveStatus();
  $('scores').replaceChildren();
  $('menu').hidden = true;
  $('account').hidden = false;
  $('logout').hidden = true;
}

function formatTime(ms) {
  return `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2,'0')},${String(ms % 1000).padStart(3,'0')}`;
}

async function loadBoard() {
  const current = generation;
  const request = ++boardRequest;
  const { data, error } = await client.rpc('get_leaderboard');
  if (current !== generation || request !== boardRequest || !owner) return;
  $('scores').replaceChildren();
  if (error) {
    if (error.code === '42501') clearAccount();
    throw new Error('Bestenliste konnte nicht geladen werden. Bitte erneut anmelden oder aktualisieren.');
  }
  for (const score of data) {
    const row = document.createElement('tr');
    for (const text of [score.rank, score.username, formatTime(Number(score.total_ms))]) {
      const cell = document.createElement('td');
      cell.textContent = String(text);
      row.append(cell);
    }
    $('scores').append(row);
  }
  $('empty-board').hidden = data.length !== 0;
}

function scoreRound(source) {
  const player = owner, accountSaves = saves;
  const bridge = createGameBridge({
    origin:location.origin, source, userId:player,
    submitScore:async ({drivingMs,collisions}) => {
      const { data, error } = await client.auth.getSession();
      if (error || !data.session || data.session.user.id !== player || owner !== player || accountSaves !== saves) {
        throw new Error('Bitte erneut anmelden. Diese Runde wurde nicht gespeichert.');
      }
      const token = data.session.access_token;
      // Bind an in-flight submission to its original account, even during logout.
      const scoring = createClient(publicConfig.supabaseUrl, publicConfig.supabasePublishableKey,
        {accessToken:async () => token});
      const result = await scoring.rpc('submit_score', {p_driving_ms:drivingMs,p_collisions:collisions});
      if (result.error) throw new Error('Bestzeit konnte nicht gespeichert werden. Bitte erneut versuchen.');
      return result.data[0];
    },
    onStatus:(kind,result,retryable) => {
      if (accountSaves !== saves || player !== sessionOwner) return;
      saves.delete(bridge);
      if (kind === 'saving') saves.set(bridge, {});
      else if (kind === 'error' && retryable) saves.set(bridge, {message:result,retry:() => bridge.retry()});
      else {
        lastSave = kind === 'saved' ? result.improved ? 'Neue persönliche Bestzeit gespeichert!' : 'Runde gespeichert. Deine bisherige Bestzeit bleibt bestehen.'
          : kind === 'error' ? result : '';
        if (bridge !== activeGame?.bridge) bridge.dispose();
      }
      showSaveStatus();
      if (kind === 'saved') loadBoard().catch(error => status(error.message));
    },
  });
  return bridge;
}

function launchGame() {
  if (!owner || owner !== sessionOwner || activeGame) return;
  const frame = document.createElement('iframe');
  frame.id = 'game';
  frame.title = 'KI-Kurier Fahrspiel';
  frame.src = '/ki-kurier.html';
  $('game-host').append(frame);
  activeGame = {source:frame.contentWindow};
  $('menu').hidden = true;
  $('game-host').hidden = false;
  $('main-menu').hidden = false;
  document.body.classList.add('playing');
  $('main-menu').focus();
}

async function syncAccount(event, session) {
  if ((session?.user?.id ?? null) !== sessionOwner) return;
  if (!session) {
    clearAccount();
    if (recovery) { recovery = false; setMode('login'); }
    return;
  }
  const current = ++generation;
  const { data, error } = await client.auth.getUser(session.access_token);
  if (current !== generation) return;
  if (error) { clearAccount(); status('Sitzung konnte nicht geprüft werden. Bitte erneut anmelden.'); return; }
  const user = data.user;
  try { normalizeWorkEmail(user.email); } catch {
    clearAccount(); status('Nur bestätigte carexpert-Konten sind zugelassen.'); return;
  }
  if (!user.email_confirmed_at) {
    clearAccount(); status('Bitte zuerst die E-Mail-Adresse bestätigen.'); return;
  }
  if (recovery) {
    clearAccount();
    $('logout').hidden = false;
    setMode('reset');
    status('Bitte ein neues Passwort festlegen.');
    return;
  }
  if (owner !== user.id) {
    clearAccount();
    owner = user.id;
  }
  $('account').hidden = true;
  $('logout').hidden = false;
  $('menu').hidden = !!activeGame;
  status('');
  await loadBoard();
}

async function action(button, fn) {
  button.disabled = true;
  try { await fn(); }
  catch (error) {
    console.error('Account operation failed:', error.name);
    status(error instanceof TypeError ? error.message : error.message || 'Anfrage fehlgeschlagen. Bitte erneut versuchen.');
  } finally { button.disabled = false; }
}

$('login-tab').onclick = () => { recovery = false; setMode('login'); status(''); };
$('register-tab').onclick = () => { recovery = false; setMode('register'); status(''); };
$('forgot').onclick = () => { setMode('recover'); status('Passwort über die bestätigte Firmenadresse zurücksetzen.'); };
$('account-form').onsubmit = event => {
  event.preventDefault();
  action($('submit'), async () => {
    if (!client) throw new Error('Anmeldung noch nicht verfügbar. Bitte die Seite neu laden.');
    if (mode === 'login') {
      const revision = authRevision;
      const response = await fetch('/api/login', { method:'POST', headers:{'Content-Type':'application/json'},
        body:JSON.stringify({username:normalizeUsername($('username').value),password:$('password').value}) });
      const result = await response.json();
      if (revision !== authRevision || mode !== 'login') {
        throw new Error('Anmeldung verworfen, weil das Konto inzwischen gewechselt oder abgemeldet wurde.');
      }
      if (!response.ok) throw new Error(result.error || 'Anmeldung fehlgeschlagen.');
      const { error } = await client.auth.setSession(result);
      if (error) throw new Error('Sitzung konnte nicht hergestellt werden.');
      $('password').value = '';
    } else if (mode === 'register') {
      const email = normalizeWorkEmail($('email').value), username = normalizeUsername($('username').value);
      const { error } = await client.auth.signUp({ email, password:$('password').value,
        options:{data:{username},emailRedirectTo:redirectTo} });
      if (error) throw new Error('Registrierung nicht möglich. Benutzername möglicherweise vergeben; bitte Eingaben und Mailversand prüfen.');
      $('password').value = '';
      status('Bitte den Bestätigungslink in deiner E-Mail öffnen. Danach kannst du dich mit deinem Benutzernamen anmelden.');
    } else if (mode === 'recover') {
      const { error } = await client.auth.resetPasswordForEmail(normalizeWorkEmail($('email').value), {redirectTo});
      if (error) throw new Error('Passwort-Link konnte nicht gesendet werden. Bitte später erneut versuchen.');
      status('Falls ein Konto zu dieser Adresse existiert, erhältst du einen Passwort-Link.');
    } else if (mode === 'reset') {
      const resetSession = recoverySession, revision = authRevision;
      if (!resetSession || sessionOwner !== resetSession.user.id) {
        throw new Error('Dieser Passwort-Link gehört nicht zur aktuellen Sitzung. Bitte erneut öffnen.');
      }
      const password = $('password').value;
      // Recovery must never use a different account's cross-tab session.
      const recoveryClient = createClient(publicConfig.supabaseUrl, publicConfig.supabasePublishableKey,
        {auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
      const { error: sessionError } = await recoveryClient.auth.setSession(resetSession);
      if (sessionError || revision !== authRevision || recoverySession !== resetSession) {
        throw new Error('Passwortänderung abgebrochen. Bitte den Link erneut öffnen.');
      }
      const { error } = await recoveryClient.auth.updateUser({password});
      if (error) throw new Error('Passwort konnte nicht geändert werden.');
      if (revision !== authRevision || recoverySession !== resetSession) return;
      recovery = false;
      recoverySession = null;
      setMode('login');
      const { error: signoutError } = await client.auth.signOut();
      clearAccount();
      if (signoutError) throw new Error('Passwort geändert, Abmeldung fehlgeschlagen. Bitte erneut abmelden.');
      status('Passwort geändert. Bitte erneut anmelden.');
    }
  });
};
$('resend').onclick = () => action($('resend'), async () => {
  if (!client) throw new Error('Anmeldung noch nicht verfügbar.');
  const { error } = await client.auth.resend({type:'signup',email:normalizeWorkEmail($('email').value),
    options:{emailRedirectTo:redirectTo}});
  if (error) throw new Error('Bestätigung konnte nicht gesendet werden. Bitte später erneut versuchen.');
  status('Falls die Adresse noch nicht bestätigt ist, wurde ein neuer Bestätigungslink angefordert.');
});
$('logout').onclick = () => action($('logout'), async () => {
  authRevision++;
  recoverySession = null;
  clearAccount();
  const { error } = await client.auth.signOut();
  if (error) { $('logout').hidden = false; throw new Error('Abmeldung fehlgeschlagen. Bitte erneut versuchen.'); }
  recovery = false;
  setMode('login');
  status('Abgemeldet.');
});
$('refresh').onclick = () => action($('refresh'), loadBoard);
$('time-trial').onclick = launchGame;
$('retry').onclick = () => [...saves.values()].find(save => save.retry)?.retry();
$('main-menu').onclick = () => {
  if (!activeGame || activeGame.closing) return;
  activeGame.closing = true;
  // Drain already-posted game messages before destroying the frame.
  postMessage('ki-kurier:menu', location.origin);
};
addEventListener('message', event => {
  if (!activeGame || !owner || owner !== sessionOwner || event.origin !== location.origin) return;
  if (event.source === window && event.data === 'ki-kurier:menu' && activeGame.closing) {
    removeGame();
    $('menu').hidden = false;
    if (matchMedia('(max-height: 300px)').matches && $('save-status').textContent) {
      window.scrollTo(0, 0);
      ($('retry').hidden ? $('time-trial') : $('retry')).focus({preventScroll:true});
    } else $('time-trial').focus();
    loadBoard().catch(error => status(error.message));
    return;
  }
  const {data} = event;
  if (event.source !== activeGame.source || typeof data?.runId !== 'string' || !data.runId || data.runId.length > 100) return;
  if (data.type === 'ki-kurier:started' && data.runId !== activeGame.runId) {
    // A completed round can still be saving or waiting for retry when the next starts.
    releaseBridge(activeGame.bridge);
    activeGame.runId = data.runId;
    activeGame.bridge = scoreRound(activeGame.source);
  }
  activeGame.bridge?.handleMessage(event);
});

async function boot() {
  const response = await fetch('/api/config');
  const config = await response.json();
  if (!response.ok) throw new Error(config.error || 'Konfiguration nicht erreichbar.');
  publicConfig = config;
  client = createClient(config.supabaseUrl, config.supabasePublishableKey, {auth:{flowType:'implicit'}});
  client.auth.onAuthStateChange((event, session) => {
    const nextOwner = session?.user?.id ?? null;
    if (nextOwner !== sessionOwner || event === 'SIGNED_OUT') {
      authRevision++;
      sessionOwner = nextOwner;
      if (owner && owner !== nextOwner) clearAccount();
      if (recoverySession && recoverySession.user.id !== nextOwner) {
        recovery = false;
        recoverySession = null;
        setMode('login');
      }
    }
    if (event === 'PASSWORD_RECOVERY') recovery = true;
    if (recovery && session && !recoverySession) recoverySession = session;
    setTimeout(() => syncAccount(event, session).catch(error => status(error.message)), 0);
  });
  const { error } = await client.auth.getSession();
  $('submit').disabled = false;
  if (error || linkError) status('Dieser Link ist ungültig oder abgelaufen. Bitte einen neuen Link anfordern.');
  else if (!owner) status('');
}
boot().catch(error => { console.error('Account initialization failed:', error.name); status('Anmeldung nicht erreichbar. Bitte die Seite später neu laden.'); });
