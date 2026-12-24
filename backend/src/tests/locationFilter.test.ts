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
  assert.strictEqual(LocationFilterService.resolveMode('india'), 'india');
  // Invalid/absent override falls back to global env mode (default chennai)
  assert.strictEqual(LocationFilterService.resolveMode(undefined), LocationFilterService.globalMode());
  assert.strictEqual(LocationFilterService.resolveMode('bogus'), LocationFilterService.globalMode());
  assert.strictEqual(LocationFilterService.resolveMode('bogus', 'india'), 'india');
});

// --- India-wide mode (Salman, 24 Dec 2026) ---

const keepIndia = (input: any) => LocationFilterService.evaluate(input, 'india').keep;

test('LocationFilter india: keeps all Indian cities/states incl. variants', () => {
  for (const location of [
    'Bengaluru, Karnataka, India', 'Bangalore', 'Hyderabad, Telangana',
    'Pune, Maharashtra', 'Mumbai', 'New Delhi', 'Delhi NCR', 'Gurugram',
    'Gurgaon, Haryana', 'Noida, Uttar Pradesh', 'Kolkata, West Bengal',
    'Ahmedabad, Gujarat', 'Jaipur, Rajasthan', 'Kochi, Kerala',
    'Thiruvananthapuram', 'Trivandrum', 'Coimbatore', 'Madurai',
    'Indore, Madhya Pradesh', 'Lucknow', 'Chandigarh', 'Bhubaneswar, Odisha',
    'Guwahati, Assam', 'Nagpur', 'Surat', 'Vadodara', 'Visakhapatnam',
    'Vizag', 'Mysuru', 'Mysore', 'Mangaluru', 'Chennai, Tamil Nadu',
    'Sholinganallur', 'Kota, Rajasthan', 'Patna, Bihar', 'Ranchi, Jharkhand',
    'Raipur, Chhattisgarh', 'Dehradun, Uttarakhand', 'Shimla, Himachal Pradesh',
    'Panaji, Goa', 'Agartala, Tripura', 'Imphal, Manipur', 'Kohima, Nagaland',
    'Aizawl, Mizoram', 'Shillong, Meghalaya', 'Itanagar, Arunachal Pradesh',
    'Gangtok, Sikkim', 'Srinagar, Jammu and Kashmir', 'Leh, Ladakh',
    'Puducherry', 'Port Blair, Andaman and Nicobar', 'Vijayawada, Andhra Pradesh',
    'Amritsar', 'Ludhiana', 'Salem', 'Hyderabad', 'Delhi', 'Punjab',
    'Bangalore / Singapore', 'Pune, India / Austin, United States'
  ]) {
    assert.strictEqual(keepIndia({ location }), true, location);
  }
  assert.strictEqual(keepIndia({ city: 'Pune', country: 'IN' }), true);
  assert.strictEqual(keepIndia({ stateProvince: 'Karnataka' }), true);
  assert.strictEqual(keepIndia({ location: 'Some Small Town, Kerala' }), true);
});

test('LocationFilter india: keeps generic India and Remote-India', () => {
  assert.strictEqual(keepIndia({ location: 'India' }), true);
  assert.strictEqual(keepIndia({ country: 'India' }), true);
  assert.strictEqual(keepIndia({ country: 'IN' }), true);
  assert.strictEqual(keepIndia({ country: 'IND' }), true);
  assert.strictEqual(keepIndia({ location: 'IND - Bangalore' }), true);
  assert.strictEqual(keepIndia({ location: 'Remote, India', remoteType: 'REMOTE' }), true);
  assert.strictEqual(keepIndia({ location: 'India (Remote)' }), true);
  assert.strictEqual(keepIndia({ country: 'India', remoteType: 'REMOTE' }), true);
  assert.strictEqual(keepIndia({ location: 'Remote, Bangalore', remoteType: 'REMOTE' }), true);
  assert.strictEqual(keepIndia({ location: 'Work from home, India' }), true);
});

test('LocationFilter india: drops outside India, bare Remote, missing location', () => {
  for (const location of [
    'Pittsburgh, PA, United States', 'Austin, Texas', 'London, United Kingdom',
    'Singapore', 'Dubai, UAE', 'Toronto, Canada', 'Sydney, Australia',
    'Berlin, Germany', 'Tokyo, Japan', 'Kuala Lumpur, Malaysia',
    'Hyderabad, Pakistan', 'Lahore, Punjab, Pakistan', 'Kashmir, Pakistan',
    'Salem, OR, United States', 'Delhi, NY, USA', 'Kota Kinabalu, Malaysia',
    'Kathmandu, Nepal', 'Colombo, Sri Lanka', 'Dhaka, Bangladesh'
  ]) {
    assert.strictEqual(keepIndia({ location }), false, location);
  }
  assert.strictEqual(keepIndia({ location: 'Remote', remoteType: 'REMOTE' }), false);
  assert.strictEqual(keepIndia({ remoteType: 'REMOTE' }), false);
  assert.strictEqual(keepIndia({ location: 'Remote, United States', remoteType: 'REMOTE' }), false);
  assert.strictEqual(keepIndia({ location: 'Remote, EMEA', remoteType: 'REMOTE' }), false);
  assert.strictEqual(keepIndia({}), false);
  assert.strictEqual(keepIndia({ location: '', city: null }), false);
  assert.strictEqual(keepIndia({ location: 'Hybrid' }), false);
});

test('LocationFilter india: Indiana/abbreviation guards', () => {
  // "Indiana"/"Indianapolis" must not match the "india" term.
  assert.strictEqual(keepIndia({ location: 'Indianapolis, Indiana' }), false);
  assert.strictEqual(keepIndia({ location: 'Indianapolis, IN' }), false);
  assert.strictEqual(keepIndia({ location: 'Fort Wayne, IN, United States' }), false);
  assert.strictEqual(keepIndia({ city: 'Indianapolis', stateProvince: 'IN' }), false);
  // State abbreviations alone never keep (TN=Tennessee, KA/MH/UP ambiguous);
  // with explicit India context the India mention keeps the job anyway.
  assert.strictEqual(keepIndia({ location: 'Nashville, TN' }), false);
  assert.strictEqual(keepIndia({ location: 'Small Town, KA' }), false);
  assert.strictEqual(keepIndia({ location: 'Small Town, KA, India' }), true);
  assert.strictEqual(keepIndia({ location: 'Chennai, TN, India' }), true);
});

test('LocationFilter india: superset of chennai mode (widening is safe)', () => {
  // Every location kept under chennai must also keep under india, so a
  // chennai->india re-sync cannot expire existing Chennai jobs.
  for (const input of [
    { location: 'Chennai, Tamil Nadu, India' },
    { location: 'Sholinganallur, India' },
    { location: 'Coimbatore, Tamil Nadu, India' },
    { location: 'Madurai, India' },
    { location: 'Hosur, India' },
    { location: 'Remote, India', remoteType: 'REMOTE' },
    { country: 'India', remoteType: 'REMOTE' },
    { location: 'Salem, Tamil Nadu, India' }
  ]) {
    assert.strictEqual(keep(input), true, JSON.stringify(input));
    assert.strictEqual(keepIndia(input), true, JSON.stringify(input));
  }
});

test('LocationFilter: env india wins over baked chennai; explicit override honoured', () => {
  const fresh = new Date('2026-12-24T14:00:00.000Z');
  // Source connected under chennai (baked value, no explicit flag):
  // env switch to india widens it on re-sync.
  assert.deepStrictEqual(
    LocationFilterService.resolveModeForSource({
      override: 'chennai', sourceCreatedAt: fresh, globalMode: 'india'
    }),
    { mode: 'india', grandfathered: false }
  );
  // Baked india does not pin either when env goes back to chennai.
  assert.strictEqual(
    LocationFilterService.resolveModeForSource({
      override: 'india', sourceCreatedAt: fresh, globalMode: 'chennai'
    }).mode,
    'chennai'
  );
  // Deliberate override (locationFilterOverride: true) is honoured.
  assert.strictEqual(
    LocationFilterService.resolveModeForSource({
      override: 'chennai', overrideExplicit: true,
      sourceCreatedAt: fresh, globalMode: 'india'
    }).mode,
    'chennai'
  );
  assert.strictEqual(
    LocationFilterService.resolveModeForSource({
      override: 'off', overrideExplicit: true,
      sourceCreatedAt: fresh, globalMode: 'india'
    }).mode,
    'off'
  );
  // Invalid explicit override falls back to env.
  assert.strictEqual(
    LocationFilterService.resolveModeForSource({
      override: 'bogus', overrideExplicit: true,
      sourceCreatedAt: fresh, globalMode: 'india'
    }).mode,
    'india'
  );
});

test('LocationFilter: grandfathered sources stay OFF even under env india', () => {
  const old = new Date('2026-11-28T00:00:00.000Z');
  for (const extra of [
    {},
    { override: 'chennai' },
    { override: 'india', overrideExplicit: true }
  ]) {
    assert.deepStrictEqual(
      LocationFilterService.resolveModeForSource({
        ...extra, sourceCreatedAt: old, globalMode: 'india'
      }),
      { mode: 'off', grandfathered: true }
    );
  }
  // World jobs from grandfathered sources keep refreshing.
  assert.strictEqual(
    LocationFilterService.evaluate({ location: 'Pittsburgh, PA, United States' }, 'off').keep,
    true
  );
});
