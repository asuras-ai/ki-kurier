import { validateScore } from '../lib/policy.js';

export function createGameBridge({ origin, source, userId, submitScore, onStatus }) {
  let disposed = false, run = null, pending = false, payload = null, failed = false;
  async function save() {
    if (disposed || pending || !payload) return;
    const current = run;
    const score = payload;
    pending = true;
    failed = false;
    onStatus('saving');
    try {
      const result = await submitScore(score);
      if (!disposed && current === run) onStatus('saved', result);
    } catch (error) {
      if (!disposed && current === run) {
        failed = true;
        onStatus('error', error.message, true);
      }
    } finally {
      if (current === run) pending = false;
    }
  }
  return {
    async handleMessage(event) {
      if (disposed || !userId || event.origin !== origin || event.source !== source) return;
      const data = event.data;
      if (!data || typeof data.runId !== 'string' || !data.runId || data.runId.length > 100) return;
      if (data.type === 'ki-kurier:started' && data.runId !== run) {
        run = data.runId;
        pending = false;
        payload = null;
        failed = false;
        onStatus('idle');
      } else if (data.type === 'ki-kurier:finished' && data.runId === run && !payload) {
        try { payload = validateScore(data); }
        catch (error) { onStatus('error', error.message, false); return; }
        await save();
      }
    },
    async retry() { if (failed) await save(); },
    dispose() { disposed = true; payload = null; },
  };
}
