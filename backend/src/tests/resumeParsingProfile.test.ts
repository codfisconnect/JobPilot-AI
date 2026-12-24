import { describe, it } from 'node:test';
import assert from 'node:assert';
import { ResumeParsingService } from '../services/resumeParsing.service.js';

/**
 * Synthetic fixture replicating the reported profile-parse symptoms:
 * duplicated ALL-CAPS title at the start of the summary, a sentence fragment
 * ("related tools.") captured as a company, a truncated wrapped bullet,
 * three projects merged into one giant paragraph under a name+title heading,
 * an empty LinkedIn (PDF-broken URL), and inconsistent total years
 * (summary says 10, date ranges sum to ~7). No real resume data.
 */
const SYNTHETIC_RESUME = `
Arun Kumar
Software Development Engineer in Test
arun.kumar@example.com | +91 9876543210
Chennai, India
linkedin . com / in / arun-kumar-sdet
GitHub: arunkumar-qa

PROFESSIONAL SUMMARY:
SOFTWARE DEVELOPMENT ENGINEER IN TEST SOFTWARE DEVELOPMENT ENGINEER IN TEST
Results-driven SDET with 10 years of experience in automation testing for
travel and ecommerce platforms, specialising in Selenium and Playwright.

Technical Skills & Tools
Java, Selenium, Playwright, TestNG, Jenkins, Git, Jira

2. Professional Experience
Senior SDET at SkyTravel Technologies, Chennai
Jan 2022 – Present
• Develop and maintain automation test
  scripts for flight booking and payment flows.
• Led a 3-member team and reduced regression time by 40% using Playwright.
• Built Selenium and Playwright frameworks with
related tools.

QA Automation Engineer
related tools.
ShopKart Solutions, Bengaluru
2020 to 2022
▪ Automated checkout and cart journeys for the ecommerce storefront.
- Maintained 120+ regression test cases
  across web and mobile web.

Key Projects:
Arun Kumar - Software Development Engineer in Test
1. SkyBook Flight Booking | Travel Domain
Automated end-to-end flight search, booking and payment validation for a
travel platform serving international routes.
• Validated fare rules and seat selection flows.
• Integrated API checks for booking confirmation.

Project: ShopKart Ecommerce (Retail)
• Automated product catalog, cart and checkout journeys.
• Verified payment gateway callbacks and order emails.

Wakampa Storefront
Performed storefront regression covering search, wishlist and checkout.
• Added visual checks for product listing pages.

Education
B.Tech Computer Science
Anna University, Chennai
`;

describe('Resume parsing profile fixes (synthetic SDET fixture)', () => {
  const parsed = ResumeParsingService.parse(SYNTHETIC_RESUME);

  it('summary: duplicated title removed, paragraph kept whole', () => {
    assert.ok(!parsed.summary.includes('SOFTWARE DEVELOPMENT ENGINEER IN TEST'),
      `summary still contains duplicated title: ${parsed.summary}`);
    assert.ok(parsed.summary.startsWith('Results-driven SDET with 10 years of experience'));
    // Wrapped paragraph line joined with a space, not split/truncated.
    assert.ok(parsed.summary.includes('automation testing for travel and ecommerce platforms'));
  });

  it('linkedin/github: PDF-broken URL and label form normalised', () => {
    assert.strictEqual(parsed.personalInfo.linkedinUrl, 'https://linkedin.com/in/arun-kumar-sdet');
    assert.strictEqual(parsed.personalInfo.githubUrl, 'https://github.com/arunkumar-qa');
  });

  it('experience: two entries, real companies, no fragment company', () => {
    assert.strictEqual(parsed.experience.length, 2,
      `expected 2 experiences, got ${JSON.stringify(parsed.experience.map(e => [e.jobTitle, e.company]))}`);
    const [first, second] = parsed.experience;
    assert.strictEqual(first.jobTitle, 'Senior SDET');
    assert.strictEqual(first.company, 'SkyTravel Technologies');
    assert.strictEqual(first.location, 'Chennai');
    assert.strictEqual(first.startDate, 'Jan 2022');
    assert.strictEqual(first.isCurrent, true);
    assert.strictEqual(second.jobTitle, 'QA Automation Engineer');
    assert.strictEqual(second.company, 'ShopKart Solutions');
    assert.strictEqual(second.location, 'Bengaluru');
    assert.strictEqual(second.startDate, '2020');
    assert.strictEqual(second.endDate, '2022');
    for (const exp of parsed.experience) {
      assert.ok(!/related tools/i.test(exp.company), `fragment became company: ${exp.company}`);
    }
  });

  it('experience bullets: wrapped lines joined, leading numbers kept, bullets stay bullets', () => {
    const [first, second] = parsed.experience;
    assert.strictEqual(first.responsibilities.length, 3);
    assert.strictEqual(first.responsibilities[0],
      'Develop and maintain automation test scripts for flight booking and payment flows.');
    assert.ok(first.responsibilities[1].includes('3-member team'));
    assert.ok(first.responsibilities[1].includes('40%'));
    // Lowercase wrapped fragment joins its bullet instead of standing alone.
    assert.strictEqual(first.responsibilities[2],
      'Built Selenium and Playwright frameworks with related tools.');
    assert.strictEqual(second.responsibilities.length, 2);
    assert.strictEqual(second.responsibilities[1],
      'Maintained 120+ regression test cases across web and mobile web.');
    // String description preserves bullet structure.
    assert.ok(first.description?.startsWith('• Develop and maintain'));
    assert.strictEqual(first.description?.split('\n').length, 3);
  });

  it('projects: three separate projects, no name+title project, no merged paragraph', () => {
    assert.strictEqual(parsed.projects.length, 3,
      `expected 3 projects, got ${JSON.stringify(parsed.projects.map(p => p.name))}`);
    const names = parsed.projects.map(p => p.name);
    assert.ok(names[0].includes('SkyBook Flight Booking'));
    assert.ok(names[1].includes('ShopKart Ecommerce'));
    assert.ok(names[2].includes('Wakampa Storefront'));
    for (const p of parsed.projects) {
      assert.ok(!p.name.includes('Arun Kumar'), `candidate name became project: ${p.name}`);
    }
    const [flight, ecommerce, wakampa] = parsed.projects;
    assert.ok(flight.description?.includes('flight search, booking and payment validation for a travel platform'));
    assert.ok(!flight.description?.includes('ShopKart'));
    assert.ok(!flight.description?.includes('Wakampa'));
    assert.ok(ecommerce.description?.includes('• Automated product catalog'));
    assert.ok(!ecommerce.description?.includes('SkyBook'));
    assert.ok(wakampa.description?.startsWith('Performed storefront regression'));
    assert.ok(wakampa.description?.includes('\n• Added visual checks'));
  });

  it('total years: explicit summary total wins over summed ranges (~7)', () => {
    assert.strictEqual(parsed.totalYearsExperience, 10);
    assert.strictEqual(parsed.personalInfo.totalYearsExperience, 10);
  });
});

describe('Resume parsing unit cases', () => {
  it('headings: colon, numbering, extra words and & combos recognised; content lines are not', () => {
    const sections = ResumeParsingService.extractSections([
      'Jane Doe',
      'PROFESSIONAL EXPERIENCE:',
      'Senior Engineer',
      'Acme Technologies',
      'Professional experience in automation testing across many domains and tools.',
      'Work Experience & Projects',
      'Lead Engineer',
      'Beta Systems',
      '3) Technical Skills & Tools',
      'Java, Selenium'
    ].join('\n'));
    assert.ok(sections.experience.includes('Senior Engineer'));
    assert.ok(sections.experience.includes('Lead Engineer'));
    assert.ok(sections.experience.includes('Professional experience in automation testing'));
    assert.ok(sections.skills.includes('Java, Selenium'));
  });

  it('summary: title repeated on separate lines and leading bullet stripped', () => {
    const out = ResumeParsingService.sanitizeProfessionalSummary([
      'SOFTWARE DEVELOPMENT ENGINEER IN TEST',
      'SOFTWARE DEVELOPMENT ENGINEER IN TEST',
      '• Results-driven tester with 8 years of experience in automation.'
    ].join('\n'), 'Arun Kumar');
    assert.strictEqual(out, 'Results-driven tester with 8 years of experience in automation.');
  });

  it('linkedin: label form, www variant and trailing punctuation', () => {
    const label = ResumeParsingService.parse('Jane Doe\njane@example.com\nLinkedIn: jane-doe-qa\n');
    assert.strictEqual(label.personalInfo.linkedinUrl, 'https://linkedin.com/in/jane-doe-qa');
    const www = ResumeParsingService.parse('Jane Doe\njane@example.com\nwww.linkedin.com/in/jane-doe-qa.\n');
    assert.strictEqual(www.personalInfo.linkedinUrl, 'https://linkedin.com/in/jane-doe-qa');
    const none = ResumeParsingService.parse('Jane Doe\njane@example.com\nLinkedIn profile available on request\n');
    assert.ok(!none.personalInfo.linkedinUrl);
  });

  it('experience: Company | Title and Title, Company patterns; years summed from ranges', () => {
    const parsed = ResumeParsingService.parse([
      'Jane Doe',
      'jane@example.com',
      'EXPERIENCE',
      'Acme Technologies | Senior Test Engineer',
      'Jan 2020 - Dec 2021',
      '• Automated regression suites.',
      'Lead QA Engineer, Beta Solutions',
      'Jan 2022 to Present',
      '• Own the automation roadmap.'
    ].join('\n'));
    assert.strictEqual(parsed.experience.length, 2);
    assert.strictEqual(parsed.experience[0].company, 'Acme Technologies');
    assert.strictEqual(parsed.experience[0].jobTitle, 'Senior Test Engineer');
    assert.strictEqual(parsed.experience[1].company, 'Beta Solutions');
    assert.strictEqual(parsed.experience[1].jobTitle, 'Lead QA Engineer');
    // No explicit summary total: 2 years + Jan 2022..now.
    assert.ok((parsed.totalYearsExperience ?? 0) > 2);
  });
});

describe('Resume parser round 2 (live screenshot shapes)', () => {
  it('summary: bullet + duplicated title + pipe deduped, starts with SDET', () => {
    const out = ResumeParsingService.sanitizeProfessionalSummary(
      '• SOFTWARE DEVELOPMENT ENGINEER IN TEST SOFTWARE DEVELOPMENT ENGINEER IN TEST | SDET 10 years of industry experience in Manual and Automation Testing across web, mobile platforms.',
      'Arun Kumar');
    assert.ok(out.startsWith('SDET 10 years of industry experience'), out);
    assert.ok(!out.includes('•'), out);
    assert.ok(!out.includes('SOFTWARE DEVELOPMENT'), out);
  });

  it('summary: PDF private-use bullet glyph and NBSP stripped, title deduped', () => {
    const out = ResumeParsingService.sanitizeProfessionalSummary(
      '\uF0B7\u00A0SOFTWARE DEVELOPMENT ENGINEER IN TEST SOFTWARE DEVELOPMENT ENGINEER IN TEST | SDET 10 years of industry experience in Manual and Automation Testing.',
      'Arun Kumar');
    assert.ok(out.startsWith('SDET 10 years'), out);
  });

  it('summary: wrapped mid-title line with pipe+years is not eaten as contact line', () => {
    const out = ResumeParsingService.sanitizeProfessionalSummary([
      '• SOFTWARE DEVELOPMENT ENGINEER IN TEST SOFTWARE DEVELOPMENT',
      'ENGINEER IN TEST | SDET 10 years of industry experience in Manual and Automation Testing.'
    ].join('\n'), 'Arun Kumar');
    assert.ok(out.includes('SDET 10 years of industry experience'), out);
    assert.ok(!out.startsWith('•'), out);
  });

  it('experience: unknown company stays blank, never invented; review reason added', () => {
    const parsed = ResumeParsingService.parse([
      'Arun Kumar',
      'arun@example.com | +91 9876543210 | Chennai, Tamil Nadu',
      'EXPERIENCE',
      'SENIOR TEST ENGINEER',
      '• Develop and maintain automation test frameworks using Selenium WebDriver, Cucumber BDD, TestNG, and related tools.',
      'QA Engineer',
      'ShopKart Solutions',
      '2020 - 2022',
      '• Automated checkout journeys.'
    ].join('\n'));
    assert.strictEqual(parsed.experience.length, 2);
    assert.strictEqual(parsed.experience[0].company, '');
    assert.strictEqual(parsed.experience[0].startDate, '');
    assert.deepStrictEqual(parsed.experience[0].technologies, []);
    assert.ok(!JSON.stringify(parsed.experience).includes('Enterprise Organization'));
    assert.ok(parsed.reviewReasons.some(r => /company/i.test(r)), parsed.reviewReasons.join(';'));
    assert.strictEqual(parsed.experience[1].company, 'ShopKart Solutions');
  });

  it('location: Chennai, Tamil Nadu inside packed contact line', () => {
    const parsed = ResumeParsingService.parse(
      'Arun Kumar\nSenior Test Engineer\narun@example.com | +91 9876543210 | Chennai, Tamil Nadu\nEXPERIENCE\nQA Engineer\nAcme\n2020 - 2022\n• Did testing.');
    assert.strictEqual(parsed.personalInfo.city, 'Chennai');
    assert.strictEqual(parsed.personalInfo.stateProvince, 'Tamil Nadu');
    assert.strictEqual(parsed.personalInfo.location, 'Chennai, India');
    assert.ok(!parsed.reviewReasons.some(r => /location/i.test(r)));
  });

  it('location: label, pincode, bracket and dash forms', () => {
    for (const line of ['Location: Chennai, Tamil Nadu', 'Chennai, Tamil Nadu 600001', 'Chennai (Tamil Nadu)', 'Chennai - Tamil Nadu', 'Chennai, India']) {
      const parsed = ResumeParsingService.parse(`Arun Kumar\narun@example.com\n${line}\nEXPERIENCE\nQA Engineer\nAcme\n2020 - 2022\n• Did testing.`);
      assert.strictEqual(parsed.personalInfo.city, 'Chennai', `${line} -> ${parsed.personalInfo.location}`);
    }
  });
});
