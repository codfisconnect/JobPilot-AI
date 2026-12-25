import { describe, it, expect } from 'vitest';
import { buildChecklist, copyFields, ApplyPacket } from './applyPacket';

const packet: ApplyPacket = {
  fullName: 'Asha Kumar', firstName: 'Asha', lastName: 'Kumar',
  email: 'asha@example.com', phone: '+91 90000', location: 'Chennai, India',
  city: 'Chennai', state: 'Tamil Nadu', country: 'India', postalCode: '',
  linkedinUrl: 'https://linkedin.com/in/asha', githubUrl: '', portfolioUrl: '',
  headline: '', summary: '', currentTitle: 'SDET', currentCompany: 'Acme',
  yearsExperience: '5', skills: 'Selenium', noticePeriod: '',
  resume: { id: 'r1', fileName: 'asha.pdf', mimeType: 'application/pdf', downloadPath: '/resumes/r1/download' },
  missing: []
};

describe('assisted apply packet helpers', () => {
  it('checklist marks ready and missing', () => {
    const items = buildChecklist({ ...packet, phone: '', resume: null });
    expect(items.find(i => i.label === 'Name')?.ready).toBe(true);
    expect(items.find(i => i.label === 'Phone')?.ready).toBe(false);
    expect(items.find(i => i.label === 'Resume')?.ready).toBe(false);
  });
  it('copy fields only include present values', () => {
    expect(copyFields({ ...packet, linkedinUrl: '' }).map(f => f.label))
      .toEqual(['Copy name', 'Copy email', 'Copy phone']);
    expect(copyFields(null)).toEqual([]);
  });
});
