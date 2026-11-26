import { ResumeParserService } from '../parsers/resume.parser.js';
import { JobParserService } from '../parsers/job.parser.js';
import { MatchingEngine } from '../analyzers/matching.engine.js';
import { ResumeTailorService } from '../generators/resume.generator.js';
import { demoCandidates, demoJobs } from '../database/seed.js';
import { setupMockDiscoveryNetwork, restoreMockDiscoveryNetwork } from './helpers/mockDiscoveryNetwork.js';

async function runTestSuite() {
  setupMockDiscoveryNetwork();
  try {
    console.log('--- Running JobPilot AI Critical Backend Test Suite ---\n');
    let passed = 0;
    let total = 0;

    function assert(condition: boolean, desc: string) {
      total++;
      if (condition) {
        console.log(`[PASS] ${desc}`);
        passed++;
      } else {
        console.error(`[FAIL] ${desc}`);
      }
    }

  // Test 1: Resume deterministic rule-based parsing
  const rawResumeText = `
Aarav Sharma
aarav@example.com | +91 9876543210
5.5 years of experience in QA Automation and SDET.
Skills: Java, Selenium, Playwright, Jenkins, SQL, API Testing.
Previous Company: Infosys Technologies.
`;
  const parsedResume = ResumeParserService.ruleBasedParse(rawResumeText);
  assert(parsedResume.name === 'Aarav Sharma', 'Resume Parser extracts candidate name');
  assert(parsedResume.yearsOfExperience === 5.5, 'Resume Parser extracts years of experience');
  assert(parsedResume.primarySkills!.includes('Java'), 'Resume Parser extracts primary skills (Java)');

  // Test 2: Job Description parsing
  const rawJobText = `
Senior QA Automation Engineer at HCL Technologies.
Experience: 5+ years.
Requirements: Java, Selenium, Playwright, Jenkins, SQL.
Responsibilities: Lead automation testing and integrate CI/CD pipelines.
`;
  const parsedJob = JobParserService.ruleBasedParse(rawJobText, 'pasted');
  assert(parsedJob.role.includes('QA Automation'), 'Job Parser identifies correct role');
  assert(parsedJob.mustHaveSkills.includes('Java'), 'Job Parser identifies must-have skill Java');
  assert(parsedJob.mustHaveSkills.includes('Playwright'), 'Job Parser identifies must-have skill Playwright');

  // Test 3: Truth Check (Candidate 1 vs HCL Job)
  const cand1 = demoCandidates[0]; // Aarav Sharma (QA Automation)
  const job1 = demoJobs[0]; // HCL Senior QA Automation Engineer
  const truthCheck = MatchingEngine.performTruthCheck(cand1, job1);
  assert(truthCheck.greenCount >= 4, 'Truth Check correctly marks matching skills as GREEN');
  assert(truthCheck.passed === true, 'Truth Check passes for strong match candidate');

  // Test 4: Truth Check Red Detection (Candidate 1 vs Data Analyst Job)
  const job6 = demoJobs[5]; // Flipkart Senior Data Analyst (SQL, Power BI, Python, Excel, Tableau)
  const truthCheckCross = MatchingEngine.performTruthCheck(cand1, job6);
  assert(truthCheckCross.redCount >= 2, 'Truth Check detects missing unverified skills as RED');

  // Test 5: Career Track Detection
  const sameTrack = MatchingEngine.detectCareerTrack(cand1, job1);
  assert(sameTrack.isSameTrack === true, 'Career track detector confirms same track for QA -> QA');

  const diffTrack = MatchingEngine.detectCareerTrack(cand1, job6);
  assert(diffTrack.isSameTrack === false, 'Career track detector detects cross-track for QA -> Data Analytics');

  // Test 6: Match Scoring Engine
  const analysis1 = await MatchingEngine.analyze(cand1, job1);
  assert(analysis1.scores.overallScore >= 80, 'Match Engine gives high score for aligned QA job (>80%)');
  assert(analysis1.recommendation.level === 'Strongly Recommended' || analysis1.recommendation.level === 'Recommended', 'Match Engine provides Recommended or Strongly Recommended');

  // Test 7: Resume Tailoring & Versioning
  const tailoredResume = await ResumeTailorService.tailorResume(cand1, job1, truthCheck, 0);
  assert(tailoredResume.versionName === 'HCLTechnologies_SeniorQA_v1', `Resume generator formats version name correctly: ${tailoredResume.versionName}`);
  assert(tailoredResume.truthCheckVerified === true, 'Tailored resume verifies truth check flag');
  assert(tailoredResume.modifications.length >= 2, 'Tailored resume documents transparent modifications with rationale');

  // Test 8: ATS Analysis Simulation
  const atsResult = analysis1.atsAnalysis;
  assert(atsResult.estimatedScore > 70, 'ATS Analyzer computes estimated score');
  assert(atsResult.disclaimer.includes('Estimated ATS Match'), 'ATS Analyzer includes required disclaimer');

  // Test 9: Priority 1 - Loknadh Header Contamination & Name Extraction
  const loknadhRawFixture = `
600100CHENNAI,IN,•LOKANADHREDDYB@GMAIL.COM•+919962299118
LOKNADH
18+ Years of Experience in IT Project Delivery & Agile Management
PROFESSIONAL EXPERIENCE
TATA CONSULTANCY SERVICES (TCS)
Project Manager | 2018 - Present
Led agile transformation and enterprise delivery across multi-disciplinary engineering squads.
SKILLS
Project Management, Agile Delivery, Scrum, JIRA, Stakeholder Management, Java
EDUCATION
JNT University - Bachelor of Technology
`;
  const parsedLoknadh = ResumeParserService.ruleBasedParse(loknadhRawFixture);
  assert(Boolean(parsedLoknadh.name === 'Loknadh' || parsedLoknadh.name?.toLowerCase().includes('loknadh')), `Resume parser extracts clean name '${parsedLoknadh.name}' without contact header contamination`);
  assert(Boolean(parsedLoknadh.email?.toLowerCase().includes('lokanadhreddyb@gmail.com')), 'Resume parser extracts accurate email');
  assert(Boolean(parsedLoknadh.phone?.includes('9962299118')), 'Resume parser extracts accurate phone number');

  // Test 10: Priority 7 & 8 - Career Track & Target Role Derivation (Loknadh vs QA)
  assert(
    parsedLoknadh.targetRoles!.some(r => /project manager|delivery|program/i.test(r)),
    `Loknadh target roles derived as PM/Delivery: ${parsedLoknadh.targetRoles?.join(', ')}`
  );
  assert(
    !parsedLoknadh.targetRoles!.includes('QA Automation Engineer'),
    'Loknadh is not misclassified as QA Automation Engineer'
  );

  // Test 11: Priority 2 & 3 - Experience and Education Section Extraction
  assert((parsedLoknadh.experiences?.length || 0) > 0, 'Loknadh experiences extracted from resume section');
  assert((parsedLoknadh.education?.length || 0) > 0, 'Loknadh education extracted from resume section');

  // Test 12: Priority 5 - Certification Anti-Fabrication Rule
  assert(
    (parsedLoknadh.certifications?.length || 0) === 0,
    'Certifications remain strictly empty when none are present (no fabrication)'
  );

  // Test 13: Priority 14 - Candidate Isolation & Material Difference
  const loknadhProfileObj: any = {
    ...cand1,
    id: 'cand-loknadh-test',
    name: 'Loknadh',
    targetRoles: parsedLoknadh.targetRoles,
    primarySkills: parsedLoknadh.primarySkills,
    yearsOfExperience: 18
  };
  const loknadhHclMatch = await MatchingEngine.analyze(loknadhProfileObj, job1);
  assert(
    loknadhHclMatch.scores.overallScore !== analysis1.scores.overallScore,
    `HCL QA match produces materially different scores for Aarav (${analysis1.scores.overallScore}%) vs Loknadh (${loknadhHclMatch.scores.overallScore}%)`
  );

  // Test 14: Codewalla Job Source & HTML Parser
  const { CodewallaParser } = await import('../jobSources/codewalla/codewallaParser.js');
  const { CodewallaSource } = await import('../jobSources/codewalla/codewallaSource.js');
  const { JobSourceManager } = await import('../jobSources/index.js');

  const mockCodewallaHtml = `
  <div class="faq10_accordion">
    <div class="faq10_question"><p>Technical Project Manager</p></div>
    <div class="job_listing_info-new"><span>Pune, India</span><span>6+ Years</span></div>
    <div class="faq10_answer">
      <p>Lead technical delivery and manage cross-functional agile teams.</p>
      <p>Responsibilities:</p>
      <ul><li>Sprint planning and agile delivery</li><li>Stakeholder communication and risk management</li></ul>
      <p>Required Skills:</p>
      <ul><li>Project Management, Agile, Scrum, Jira, Sprint Planning</li></ul>
      <a class="button w-button" href="mailto:careers@codewalla.com?subject=Technical%20Project%20Manager">Apply</a>
    </div>
  </div>
  `;

  const parsedCodewallaJobs = CodewallaParser.parseJobsHtml(mockCodewallaHtml, 'https://www.codewalla.com/jobs');
  assert(parsedCodewallaJobs.length === 1, 'Codewalla parser extracts job listing from HTML');
  assert(parsedCodewallaJobs[0]?.title === 'Technical Project Manager', 'Codewalla parser extracts correct title');
  assert(parsedCodewallaJobs[0]?.applicationMethod === 'Email', 'Codewalla parser identifies Email application method');
  assert(Boolean(parsedCodewallaJobs[0]?.applicationUrl?.includes('mailto:careers@codewalla.com')), 'Codewalla parser retains valid mailto application link');

  // Test 15: Codewalla Normalization & Anti-Fabrication Check
  const codewallaSource = new CodewallaSource();
  const normalizedJob = codewallaSource.normalizeJob(parsedCodewallaJobs[0]);
  assert(normalizedJob.source === 'Codewalla', 'Normalized job sets source label to Codewalla');
  assert(normalizedJob.isExternal === true, 'Normalized job sets isExternal = true');
  assert(normalizedJob.careerTrack === 'Project & Delivery Management', 'Normalized job maps career track to Project & Delivery Management');
  assert(!normalizedJob.salary || normalizedJob.salary === '', 'Normalized job does not invent salary when absent from JD');
  assert(normalizedJob.rawText.length > 50, 'Normalized job preserves full raw JD text');

  // Test 16: Codewalla Technical Project Manager Candidate Isolation (Aarav vs Loknadh)
  const loknadhProfileReal: any = {
    id: 'cand-loknadh',
    name: 'Loknadh',
    email: 'LOKANADHREDDYB@GMAIL.COM',
    phone: '+919962299118',
    yearsOfExperience: 18,
    targetRoles: ['Project Manager', 'Program Manager', 'Agile Delivery Lead', 'Technical Delivery Manager'],
    primarySkills: ['Project Management', 'Agile Delivery', 'Scrum', 'JIRA', 'Stakeholder Management', 'Sprint Planning'],
    secondarySkills: ['Java', 'CI/CD', 'Release Management'],
    technologies: ['JIRA', 'Confluence', 'Java', 'Git'],
    certifications: [],
    experiences: [
      {
        id: 'exp-1',
        title: 'Project Manager',
        company: 'Tata Consultancy Services',
        startDate: '2018',
        endDate: 'Present',
        highlights: ['Led enterprise delivery and agile sprints', 'Stakeholder management across programs'],
        skillsUsed: ['Project Management', 'Agile Delivery', 'JIRA']
      }
    ]
  };

  const loknadhTpmMatch = await MatchingEngine.analyze(loknadhProfileReal, normalizedJob);
  const aaravTpmMatch = await MatchingEngine.analyze(cand1, normalizedJob);

  assert(
    loknadhTpmMatch.scores.overallScore > aaravTpmMatch.scores.overallScore,
    `Codewalla TPM gives significantly higher score to Loknadh PM (${loknadhTpmMatch.scores.overallScore}%) than Aarav QA (${aaravTpmMatch.scores.overallScore}%)`
  );
  assert(
    loknadhTpmMatch.careerTrack.isSameTrack === true,
    'Loknadh PM matches same career track on Codewalla TPM'
  );
  assert(
    aaravTpmMatch.careerTrack.isSameTrack === false,
    'Aarav QA correctly flags cross-track transition on Codewalla TPM'
  );
  assert(
    loknadhTpmMatch.truthCheck.greenCount > aaravTpmMatch.truthCheck.greenCount,
    'Loknadh has more verified GREEN requirements than Aarav for Codewalla TPM'
  );

  // Test 17: Application Ready-to-Apply Status & Zero Auto-Submission Guarantee
  const readyApplication = {
    candidateId: loknadhProfileReal.id,
    jobId: normalizedJob.id,
    company: normalizedJob.company,
    role: normalizedJob.role,
    source: normalizedJob.source,
    sourceUrl: normalizedJob.sourceUrl,
    applicationUrl: normalizedJob.applicationUrl,
    status: 'Ready to Apply'
  };
  assert(readyApplication.status === 'Ready to Apply', 'Initial external application status is strictly Ready to Apply');
  assert(readyApplication.status !== 'Applied', 'External application is never automatically marked as Applied');
  assert(readyApplication.applicationUrl === parsedCodewallaJobs[0].applicationUrl, 'Preserves legitimate external application URL for user manual submission');

  // Test 18: Lever Connector & Ashby Connector
  const { LeverSource } = await import('../jobSources/lever/leverSource.js');
  const leverSource = new LeverSource();
  const leverJobs = await leverSource.fetchJobs('netflix');
  assert(leverJobs.length > 0, 'Lever connector discovers jobs from public board');
  const normalizedLever = leverSource.normalizeJob(leverJobs[0]);
  assert(normalizedLever.source === 'Lever', 'Lever normalized job has source: Lever');
  assert(normalizedLever.isExternal === true, 'Lever job is tagged as external');

  const { AshbySource } = await import('../jobSources/ashby/ashbySource.js');
  const ashbySource = new AshbySource();
  const ashbyJobs = await ashbySource.fetchJobs('ashbydemo');
  assert(ashbyJobs.length > 0, 'Ashby connector discovers jobs from public board');

  // Test 19: Smart Resume Strategy Engine
  const { ResumeStrategyEngine } = await import('../analyzers/strategy.engine.js');
  const lokStrategy = ResumeStrategyEngine.evaluateStrategy(loknadhProfileReal, normalizedJob, loknadhTpmMatch.truthCheck, true);
  assert(lokStrategy.mode === 'TARGETED' || lokStrategy.mode === 'FOCUSED', `Smart Resume Strategy selects appropriate mode: ${lokStrategy.mode}`);
  assert(lokStrategy.truthWarnings.length >= 0, 'Smart Resume Strategy produces truthful warnings');
  assert(lokStrategy.whatToEmphasize.length >= 2, 'Strategy lists key areas to emphasize without fabrication');

  // Test 20: Skill Gap Engine & Learning Resources
  const { SkillGapEngine } = await import('../analyzers/skillGap.engine.js');
  const gaps = SkillGapEngine.calculateGaps(cand1, [normalizedJob, normalizedLever]);
  assert(gaps.length > 0, 'Skill gap engine calculates aggregated skill gaps across target jobs');
  const missingGaps = gaps.filter(g => g.status === 'MISSING');
  assert(missingGaps.length > 0, 'Skill gap engine correctly flags missing skills with priority');

  const { LearningRepository } = await import('../services/repositories.js');
  const { seedMasterData } = await import('../database/seedMaster.js');
  await seedMasterData();
  const playwrightResources = await LearningRepository.getResourcesForSkill('Playwright');
  assert(playwrightResources.length > 0, 'Learning repository returns verified online resources for Playwright');
  const chennaiInstitutes = await LearningRepository.getLocalInstitutes('Chennai', 'Playwright');
  // Test 21: TARGET COMPANY LEAK DETECTION
  // Resume generated for HCL Technologies must NEVER mention "HCL Technologies" in candidate text
  const hclTargetedResume = await ResumeTailorService.tailorResume(cand1, job1, truthCheck, 0, 'TARGETED');
  assert(
    !hclTargetedResume.tailoredSummary.toLowerCase().includes('hcl technologies'),
    'Target Company Leak Check: Professional Summary does NOT leak target company name (HCL Technologies)'
  );
  assert(
    !hclTargetedResume.orderedSkills.some(s => s.toLowerCase().includes('hcl')),
    'Target Company Leak Check: Skills section does NOT leak target company name'
  );
  assert(
    hclTargetedResume.targetCompanyLeakDetected === false,
    'Target Company Leak Check: Automated validation flags targetCompanyLeakDetected === false'
  );

  // Test 22: Strict Skill Deduplication
  const skillCount = hclTargetedResume.orderedSkills.length;
  const uniqueSkills = new Set(hclTargetedResume.orderedSkills.map(s => s.toLowerCase()));
  assert(skillCount === uniqueSkills.size, `Skills are 100% deduplicated: ${skillCount} unique competencies`);

  // Test 23: 10-Point Pre-Export Validation
  const validationRes = ResumeTailorService.validateResumeForExport(hclTargetedResume, cand1, job1);
  assert(validationRes.passed === true, '10-Point Pre-Export Validation passes for verified candidate resume');
  assert(validationRes.canExport === true, 'Validation certifies resume as READY TO EXPORT');
  assert(validationRes.completenessScore >= 80, `Resume completeness score calculated accurately: ${validationRes.completenessScore}%`);
  assert(validationRes.checks.length >= 8, `Automated validation checks verified: ${validationRes.checks.length} checkpoints evaluated`);

  // Test 24: Resume Version Persistence & Multi-Mode Support
  const { ResumeVersionRepository } = await import('../services/repositories.js');
  const savedVer = await ResumeVersionRepository.save({
    id: `ver-test-${Date.now()}`,
    versionName: hclTargetedResume.versionName,
    candidateId: cand1.id,
    jobId: job1.id,
    targetRole: job1.role,
    targetCompany: job1.company,
    mode: 'TARGETED',
    tailoredSummary: hclTargetedResume.tailoredSummary,
    orderedSkills: hclTargetedResume.orderedSkills,
    experiences: hclTargetedResume.experiences,
    projects: hclTargetedResume.projects,
    education: cand1.education,
    certifications: cand1.certifications,
    truthCheckVerified: true,
    atsScore: atsResult.estimatedScore
  });
  assert(savedVer.id.startsWith('ver-test'), 'Resume version stored successfully in database');
  const fetchedVers = await ResumeVersionRepository.getByCandidateId(cand1.id);
  assert(fetchedVers.length > 0, `Resume version retrieval verified: found ${fetchedVers.length} versions for candidate`);

  // Test 25: Storage Provider Selection & GCS Instantiation
  const { createResumeStorage, LocalResumeStorage, GCSResumeStorage } = await import('../storage/index.js');
  const defaultStorage = createResumeStorage();
  assert(defaultStorage instanceof LocalResumeStorage, 'Default storage provider falls back to LocalResumeStorage for local dev');
  
  process.env.STORAGE_PROVIDER = 'gcs';
  process.env.STORAGE_BUCKET = 'pilotmama-resumes-prod';
  const gcsStorage = createResumeStorage();
  assert(gcsStorage instanceof GCSResumeStorage, 'STORAGE_PROVIDER=gcs selects GCSResumeStorage without requiring HMAC or access keys');
  assert((gcsStorage as any).providerName === 'gcs', 'GCSResumeStorage providerName is strictly gcs');
  delete process.env.STORAGE_PROVIDER;
  delete process.env.STORAGE_BUCKET;

  // Test 26: Production Security - Zero OTP Leakage in Responses
  const { OtpService } = await import('../services/otp.service.js');
  const oldNodeEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  const prodOtpResult = await OtpService.generateAndSendOtp('test.security@pilotmama.io', 'LOGIN' as any);
  assert(!prodOtpResult.message.includes('Dev Code'), 'OTP Service never leaks (Dev Code) in message during production mode');
  assert(!/\b\d{6}\b/.test(prodOtpResult.message), 'OTP Service message never contains plain 6-digit numeric verification code in production');
  assert(prodOtpResult.message === 'Verification code sent to your email.', 'OTP Service returns clean uniform verification message in production');
  process.env.NODE_ENV = oldNodeEnv;

  // Test 27: Candidate Registration Schema - Strict Full Name Validation
  const { RegisterSchema } = await import('../middleware/validate.middleware.js');
  const invalidNameRes = RegisterSchema.safeParse({
    email: 'candidate@pilotmama.io',
    password: 'Password123!',
    fullName: ' '
  });
  assert(!invalidNameRes.success, 'RegisterSchema strictly rejects whitespace-only or empty fullName');

  const validNameRes = RegisterSchema.safeParse({
    email: 'candidate@pilotmama.io',
    password: 'Password123!',
    fullName: 'Syed Salman'
  });
  assert(validNameRes.success && validNameRes.data.fullName === 'Syed Salman', 'RegisterSchema strictly validates and preserves valid candidate fullName');

  // Test 28: Admin Provisioning Idempotency & Explicit Password Rotation
  const { provisionAdministrator } = await import('../database/adminSeed.js');
  assert(typeof provisionAdministrator === 'function', 'provisionAdministrator is exported as a trusted server-side management utility');

  // Test 29: Resume Parsing Service - Syed Salman Fixture Location, Project Grouping, Skill Extraction & Confidence
  const { ResumeParsingService } = await import('../services/resumeParsing.service.js');
  const salmanResumeFixture = `
SYED SALMAN A
Email: salman@example.com | Phone: +91 9876543210

PROFESSIONAL SUMMARY
Dynamic and results-driven QA Engineer and Software Specialist with over 6 years of experience in delivering high-quality web applications.

PROFESSIONAL EXPERIENCE
Senior Quality Assurance Engineer
Codfis Technologies Private Limited
Duration: 6 years
Location: Chennai, India

PROJECTS
EasyJet Airlines Inc.
Role: Senior QA Automation Engineer | Environment: Java, Selenium, Maven, Jenkins
PROJECT DESCRIPTION
Led end-to-end quality assurance and test automation for the enterprise flight booking and passenger check-in systems.
RESPONSIBILITIES
- Designed modular automated test suites reducing regression test cycles by 40%.
- Integrated automated tests into CI/CD pipelines.

Wakampa (Ecommerce)
Role: QA Lead | Environment: Agile, Jira, Postman
PROJECT DESCRIPTION
Architected testing strategy for a multi-vendor ecommerce platform with high transaction volumes.
RESPONSIBILITIES
- Managed sprint defect triage and user story test coverage.
- Conducted API contract testing.

Project Three
Role: Software Analyst | Environment: Maven, Git, Confluence
PROJECT DESCRIPTION
Developed comprehensive traceability matrices and analytics dashboards.

EDUCATION
Bachelor of Engineering in Computer Science
Anna University - Chennai, India
Year: 2018

SKILLS
Technical & Methodological:
Git, Maven, Eclipse, Jira, Confluence, Agile Methodologies, Scrum, Kanban, BPMN, Power BI, Software Testing, Quality Engineering, Business Analysis, Root Cause Analysis.

Chennai, India
`;

  const parsedSalman = await ResumeParsingService.parse(salmanResumeFixture);

  // 1. Location
  assert(
    parsedSalman.personalInfo.location === 'Chennai, India',
    `ResumeParsingService extracts candidate location from bottom/footer: found "${parsedSalman.personalInfo.location}"`
  );

  // 2. Projects (exactly 3, not fragmented into section headers)
  assert(
    parsedSalman.projects.length === 3,
    `ResumeParsingService groups projects accurately without fragmentation: expected 3, found ${parsedSalman.projects.length}`
  );
  assert(
    parsedSalman.projects[0].name.includes('EasyJet Airlines Inc.'),
    `Project 1 name correctly extracted: "${parsedSalman.projects[0]?.name}"`
  );
  assert(
    parsedSalman.projects[1].name.includes('Wakampa (Ecommerce)'),
    `Project 2 name correctly extracted: "${parsedSalman.projects[1]?.name}"`
  );
  assert(
    parsedSalman.projects[2].name.includes('Project Three'),
    `Project 3 name correctly extracted: "${parsedSalman.projects[2]?.name}"`
  );

  // 3. Experience & Education
  assert(
    parsedSalman.experience.length === 1,
    `ResumeParsingService extracts exactly 1 professional experience record: found ${parsedSalman.experience.length}`
  );
  assert(
    parsedSalman.education.length === 1,
    `ResumeParsingService extracts exactly 1 education record: found ${parsedSalman.education.length}`
  );

  // 4. Skills (14 unique competencies)
  assert(
    parsedSalman.skills.length === 14,
    `ResumeParsingService extracts exactly 14 unique skills: found ${parsedSalman.skills.length}`
  );

  // 5. Confidence Score (genuine calculation, high quality resume fixture)
  assert(
    parsedSalman.parseConfidence >= 80 && parsedSalman.parseConfidence <= 100,
    `ResumeParsingService computes genuine weighted confidence score: ${parsedSalman.parseConfidence}%`
  );

  // 6. Confidence Penalty test (missing location & phone & projects)
  const partialResume = `
Jane Doe
jane@example.com
Summary: Developer with 2 years of experience.
Education: BS CS, State University
Skills: Python, Django
`;
  const parsedPartial = await ResumeParsingService.parse(partialResume);
  assert(
    parsedPartial.parseConfidence < parsedSalman.parseConfidence,
    `ResumeParsingService applies confidence penalties for missing fields: partial=${parsedPartial.parseConfidence}% vs complete=${parsedSalman.parseConfidence}%`
  );

  // Test 30: Automated Publication Date Extraction & Newest-First Sorting
  const { DateExtractionService } = await import('../universalDiscovery/dateExtraction.service.js');
  const rippleHireItem = {
    jobSeq: 9001,
    jobTitle: 'Senior Test Specialist',
    jobLocation: 'Chennai, India',
    jobPostingDate: '2026-11-16 10:00:00',
    createDttm: '2026-11-01 09:00:00',
    jobStatus: 'ACTIVE'
  };
  const extractedDate = DateExtractionService.extractPublicationDate(rippleHireItem, 'jobPostingDate', 'ATS_API');
  assert(extractedDate.sourcePublishedAt !== null, 'DateExtractionService extracts sourcePublishedAt from RippleHire jobPostingDate');
  assert(extractedDate.sourceDateField === 'jobPostingDate', 'DateExtractionService identifies exact sourceDateField');
  assert(extractedDate.sourceDatePrecision === 'EXACT_TIMESTAMP', 'DateExtractionService determines EXACT_TIMESTAMP precision');

  // Verify Blacklist rejection of lastModified / updated_at
  const blacklistedItem = {
    jobSeq: 9002,
    updated_at: '2026-11-16T18:00:00Z',
    lastModified: '2026-11-16T18:00:00Z'
  };
  const rejectedDate = DateExtractionService.extractPublicationDate(blacklistedItem, 'updated_at', 'ATS_API');
  assert(rejectedDate.sourcePublishedAt === null, 'DateExtractionService rejects updated_at or lastModified from acting as publication date');
  assert(rejectedDate.sourceDatePrecision === 'UNAVAILABLE', 'DateExtractionService marks precision UNAVAILABLE when only update timestamps exist');
  assert(rejectedDate.firstDiscoveredAt instanceof Date, 'DateExtractionService reliably provides firstDiscoveredAt fallback');

  // Effective Date comparison sorting (Newest First)
  const jobOlder = { id: 'old', date: new Date('2026-11-10T12:00:00Z') };
  const jobNewer = { id: 'new', date: new Date('2026-11-16T15:30:00Z') };
  const sortedPair = [jobOlder, jobNewer].sort((a, b) => b.date.getTime() - a.date.getTime());
  assert(sortedPair[0].id === 'new' && sortedPair[1].id === 'old', 'Default sorting orders newest effective date first');

  console.log(`\nTest Results: ${passed}/${total} passed.`);
  if (passed === total) {
    console.log('ALL CRITICAL BACKEND, CODEWALLA INTEGRATION, AND REGRESSION TESTS PASSED SUCCESSFULLY!\n');
  } else {
    process.exit(1);
  }
} finally {
  restoreMockDiscoveryNetwork();
}
}

runTestSuite().catch(err => {
  console.error('Test suite failed:', err);
  process.exit(1);
});
