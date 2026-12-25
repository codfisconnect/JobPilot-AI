import { describe, it } from 'node:test';
import assert from 'node:assert';
import { packetKeyForField, valueForField } from './fieldMapping.js';

const packet = {
  fullName: 'Asha Kumar', firstName: 'Asha', lastName: 'Kumar',
  email: 'asha@example.com', phone: '+91 90000', location: 'Chennai, India',
  city: 'Chennai', linkedinUrl: 'https://linkedin.com/in/asha',
  currentTitle: 'SDET', currentCompany: 'Acme', yearsExperience: '5'
};

describe('assisted apply field mapping', () => {
  it('maps Greenhouse/Lever exact names', () => {
    assert.strictEqual(packetKeyForField({ name: 'first_name' }), 'firstName');
    assert.strictEqual(packetKeyForField({ name: 'urls[LinkedIn]' }), 'linkedinUrl');
    assert.strictEqual(packetKeyForField({ label: 'LinkedIn Profile', name: 'urls[LinkedIn]' }), 'linkedinUrl');
    assert.strictEqual(valueForField({ name: 'email', type: 'email' }, packet), 'asha@example.com');
  });
  it('maps Workday automation ids', () => {
    assert.strictEqual(packetKeyForField({ automationId: 'legalNameSection_firstName' }), 'firstName');
    assert.strictEqual(packetKeyForField({ automationId: 'phoneNumber' }), 'phone');
  });
  it('maps generic labels and autocomplete', () => {
    assert.strictEqual(packetKeyForField({ label: 'Mobile Number *' }), 'phone');
    assert.strictEqual(packetKeyForField({ label: 'Current Company' }), 'currentCompany');
    assert.strictEqual(packetKeyForField({ autocomplete: 'given-name' }), 'firstName');
    assert.strictEqual(packetKeyForField({ label: 'Total years of experience' }), 'yearsExperience');
  });
  it('never maps password/captcha/otp/file fields', () => {
    assert.strictEqual(packetKeyForField({ label: 'Password', type: 'password' }), null);
    assert.strictEqual(packetKeyForField({ label: 'Enter captcha' }), null);
    assert.strictEqual(packetKeyForField({ label: 'OTP verification code' }), null);
    assert.strictEqual(packetKeyForField({ label: 'Resume', type: 'file' }), null);
  });
});
