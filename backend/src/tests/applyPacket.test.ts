import { describe, it } from 'node:test';
import assert from 'node:assert';
import { buildApplyPacket } from '../services/applyPacket.service.js';

describe('assisted apply packet', () => {
  it('builds packet from own profile, prefers master resume', () => {
    const packet = buildApplyPacket({
      fullName: 'Asha Rani Kumar',
      email: 'asha@example.com',
      phone: '+91 90000 00000',
      city: 'Chennai',
      stateProvince: 'Tamil Nadu',
      country: 'India',
      linkedinUrl: 'https://linkedin.com/in/asha',
      experiences: [
        { jobTitle: 'SDET', company: 'Acme', isCurrent: true, startDate: '2023-01-01' },
        { jobTitle: 'QA', company: 'Beta', startDate: '2020-01-01', endDate: '2022-12-31' }
      ],
      skills: [{ skill: { name: 'Selenium' } }, { skill: { name: 'Java' } }],
      preferences: { noticePeriod: '30 days' },
      resumes: [
        { id: 'r-new', originalFileName: 'new.pdf', mimeType: 'application/pdf', status: 'UPLOADED' },
        { id: 'r-master', originalFileName: 'asha.pdf', mimeType: 'application/pdf', isMaster: true, status: 'UPLOADED' }
      ]
    });
    assert.strictEqual(packet.firstName, 'Asha');
    assert.strictEqual(packet.lastName, 'Rani Kumar');
    assert.strictEqual(packet.location, 'Chennai, Tamil Nadu, India');
    assert.strictEqual(packet.currentTitle, 'SDET');
    assert.strictEqual(packet.skills, 'Selenium, Java');
    assert.strictEqual(packet.resume?.id, 'r-master');
    assert.strictEqual(packet.resume?.downloadPath, '/resumes/r-master/download');
    assert.deepStrictEqual(packet.missing, []);
    assert.ok(Number(packet.yearsExperience) >= 3);
  });

  it('reports missing details, never invents values', () => {
    const packet = buildApplyPacket({ fullName: 'Solo', resumes: [] });
    assert.strictEqual(packet.email, '');
    assert.strictEqual(packet.resume, null);
    assert.deepStrictEqual(packet.missing, ['Email', 'Phone', 'Resume', 'LinkedIn']);
  });
});
