import { test } from 'node:test';
import assert from 'node:assert';
import { LocationFilterService } from '../services/locationFilter.service.js';

const keep = (input: any) => LocationFilterService.evaluate(input, 'chennai').keep;

test('LocationFilter: keeps Chennai and Chennai-area locations', () => {
  assert.strictEqual(keep({ location: 'Chennai, Tamil Nadu, India' }), true);
  assert.strictEqual(keep({ city: 'Chennai', country: 'India' }), true);
  assert.strictEqual(keep({ location: 'Sholinganallur, India' }), true);
  assert.strictEqual(keep({ location: 'Siruseri SIPCOT IT Park' }), true);
  assert.strictEqual(keep({ location: 'Chennai / Bangalore, India' }), true);
  assert.strictEqual(keep({ location: 'Bangalore, Chennai' }), true);
});

test('LocationFilter: keeps Tamil Nadu state and TN cities', () => {
  assert.strictEqual(keep({ location: 'Coimbatore, Tamil Nadu, India' }), true);
  assert.strictEqual(keep({ city: 'Madurai', country: 'India' }), true);
  assert.strictEqual(keep({ location: 'Hosur, India' }), true);
  assert.strictEqual(keep({ stateProvince: 'Tamil Nadu', country: 'India' }), true);
});

test('LocationFilter: keeps Remote-India only when India-scoped', () => {
  assert.strictEqual(keep({ location: 'Remote, India', remoteType: 'REMOTE' }), true);
  assert.strictEqual(keep({ location: 'India (Remote)' }), true);
  assert.strictEqual(keep({ country: 'India', remoteType: 'REMOTE' }), true);
  assert.strictEqual(keep({ location: 'Remote', remoteType: 'REMOTE' }), false);
  assert.strictEqual(keep({ location: 'Remote, United States', remoteType: 'REMOTE' }), false);
});

test('LocationFilter: drops other cities, countries, generic India and missing location', () => {
  assert.strictEqual(keep({ location: 'Bangalore, Karnataka, India' }), false);
  assert.strictEqual(keep({ location: 'Pune, Maharashtra, India' }), false);
  assert.strictEqual(keep({ location: 'Hyderabad, India' }), false);
  assert.strictEqual(keep({ location: 'Pittsburgh, PA, United States' }), false);
  assert.strictEqual(keep({ location: 'India' }), false);
  assert.strictEqual(keep({ country: 'India' }), false);
  assert.strictEqual(keep({}), false);
  assert.strictEqual(keep({ location: '', city: null }), false);
  // TN must not be read as Tamil Nadu (Tennessee guard)
  assert.strictEqual(keep({ location: 'Nashville, TN, United States' }), false);
});

test('LocationFilter: off mode keeps everything; override resolution', () => {
  assert.strictEqual(LocationFilterService.evaluate({ location: 'Berlin, Germany' }, 'off').keep, true);
  assert.strictEqual(LocationFilterService.resolveMode('off'), 'off');
  assert.strictEqual(LocationFilterService.resolveMode('chennai'), 'chennai');
  // Invalid/absent override falls back to global env mode (default chennai)
  assert.strictEqual(LocationFilterService.resolveMode(undefined), LocationFilterService.globalMode());
  assert.strictEqual(LocationFilterService.resolveMode('bogus'), LocationFilterService.globalMode());
});
