import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeUsername, normalizeWorkEmail, validateScore } from '../lib/policy.js';

test('exact domain validation rejects lookalikes and malformed addresses', () => {
  assert.equal(normalizeWorkEmail(' User@CAREXPERT.DE '), 'user@carexpert.de');
  for (const value of ['a@carexpert.de.evil', 'a@sub.carexpert.de', 'a@@carexpert.de', '@carexpert.de', null]) {
    assert.throws(() => normalizeWorkEmail(value));
  }
});
test('username normalization rejects ambiguous and oversized names', () => {
  assert.equal(normalizeUsername(' Driver_1 '), 'driver_1');
  for (const value of ['ab', 'a'.repeat(25), 'two words', 'a-b', null]) {
    assert.throws(() => normalizeUsername(value));
  }
});
test('score validation adds collision penalties and rejects non-finite or fractional input', () => {
  assert.deepEqual(validateScore({ drivingMs: 10000, collisions: 2 }), { drivingMs: 10000, collisions: 2, totalMs: 16000 });
  for (const drivingMs of [0, -1, 1.2, Infinity, NaN, '100', 86400001]) {
    assert.throws(() => validateScore({ drivingMs, collisions: 0 }));
  }
  for (const collisions of [-1, 1.2, Infinity, 28801]) {
    assert.throws(() => validateScore({ drivingMs: 1000, collisions }));
  }
});
