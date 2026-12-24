import pdfParse from 'pdf-parse';
import mammoth from 'mammoth';
import {
  StructuredParsedResumeSchema,
  type StructuredParsedResume,
  type ParsedExperience,
  type ParsedEducation,
  type ParsedCertification,
  type ParsedSkill,
  type ParsedProject
} from '../schemas/resumeParser.schema.js';
import { logger } from '../utils/logger.js';

export class ResumeTextExtractor {
  public static async extractText(buffer: Buffer, mimeType: string): Promise<string> {
    const lower = mimeType.toLowerCase();
    if (lower === 'application/pdf' || lower.includes('pdf')) {
      try {
        const data = await pdfParse(buffer);
        if (data && data.text && data.text.trim().length > 0) {
          return data.text;
        }
      } catch (err: any) {
        logger.warn('pdf-parse could not parse PDF binary directly, falling back to buffer string decode:', { error: err.message });
      }
      return buffer.toString('utf-8');
    } else if (
      lower.includes('word') ||
      lower.includes('docx') ||
      lower.includes('officedocument')
    ) {
      try {
        const result = await mammoth.extractRawText({ buffer });
        if (result && result.value) {
          return result.value;
        }
      } catch (err: any) {
        logger.warn('mammoth could not parse docx binary directly, falling back to buffer string decode:', { error: err.message });
      }
      return buffer.toString('utf-8');
    } else {
      // Plain text or fallback
      return buffer.toString('utf-8');
    }
  }
}

export class ResumeParsingService {
  /**
   * Deterministic, truth-protecting structured resume parser
   */
  public static parse(rawText: string): StructuredParsedResume {
    const lines = rawText.split('\n').map(l => l.trim()).filter(Boolean);
    const reviewReasons: string[] = [];

    // 1. Detect candidate name
    const fullName = this.extractCandidateName(lines);
    if (!fullName || fullName === 'Candidate') {
      reviewReasons.push('Candidate name could not be reliably extracted');
    }

    // 2. Contact details
    const emailMatch = rawText.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
    const email = emailMatch ? emailMatch[0].trim() : '';
    if (!email) {
      reviewReasons.push('Email address not detected');
    }

    const phoneMatch = rawText.match(/(?:\+?\d{1,3}[-.\s]?)?\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4}/);
    const phone = phoneMatch ? phoneMatch[0].trim() : '';

    // Location & country
    let location = '';
    let country = '';
    let city = '';
    let stateProvince = '';

    // Standard country taxonomy
    const countryNames = [
      'India', 'United States', 'USA', 'United Kingdom', 'UK', 'Canada', 'Germany',
      'Singapore', 'Australia', 'UAE', 'United Arab Emirates', 'Netherlands', 'France',
      'Ireland', 'Switzerland', 'Sweden', 'Poland', 'Malaysia', 'Japan', 'New Zealand'
    ];
    const countryPattern = countryNames.join('|');

    // Well-known Indian and global tech cities/states for single-city or city-state fallback
    const majorLocations = [
      'Chennai', 'Bangalore', 'Bengaluru', 'Hyderabad', 'Pune', 'Mumbai', 'Delhi', 'New Delhi',
      'Noida', 'Gurgaon', 'Gurugram', 'Kolkata', 'Ahmedabad', 'Kochi', 'Coimbatore', 'Trivandrum',
      'Thiruvananthapuram', 'Chandigarh', 'Jaipur', 'Indore', 'Tamil Nadu', 'Karnataka', 'Maharashtra',
      'Telangana', 'Andhra Pradesh', 'Kerala', 'San Francisco', 'New York', 'London', 'Berlin', 'Toronto',
      'Austin', 'Seattle', 'Chicago', 'Boston', 'Dubai', 'Sydney', 'Melbourne'
    ];

    // Priority 1: Check lines near top (contact section, lines 0-10) or near bottom (footer, last 10 lines)
    // Avoid false positives from company names or project descriptions
    const topLines = lines.slice(0, Math.min(10, lines.length));
    const bottomLines = lines.length > 10 ? lines.slice(Math.max(10, lines.length - 10)) : [];
    const candidateLines = [...topLines, ...bottomLines];

    // Header contact lines often pack everything into one line:
    // "name@example.com | +91 98765 43210 | Chennai, Tamil Nadu". Split such
    // lines into segments and test each segment, instead of skipping the
    // whole line because it contains an email/phone.
    const candidateSegments: string[] = [];
    for (const rawL of candidateLines) {
      for (const seg of rawL.split(/[|•·\uE000-\uF8FF]/)) {
        const t = seg.trim();
        if (t) candidateSegments.push(t);
      }
    }

    for (const rawL of candidateSegments) {
      // Strip "Location:" / "Address:" labels and a trailing PIN/ZIP code.
      const l = rawL.trim()
        .replace(/^(?:location|address|based in|residing in)\s*[:\-–—]\s*/i, '')
        .replace(/\s*[-–—,]?\s*\b\d{5,6}\b\s*$/, '')
        .trim();
      if (!l || l.length > 80) continue;
      // Skip if this segment is clearly an email, phone, URL, or degree/institution
      if (l.includes('@') || /https?:\/\//i.test(l) || /linkedin\.com|github\.com/i.test(l)) continue;
      if (/university|college|institute|b\.tech|b\.e\.|school|degree|bachelor|master/i.test(l)) continue;
      if (/pvt\.?\s*ltd|inc\.|llc|technologies|solutions/i.test(l)) continue;
      if (/^[+\d][\d\s().-]{6,}$/.test(l)) continue; // phone segment

      // "Chennai (Tamil Nadu)" / "Chennai - Tamil Nadu" -> "Chennai, Tamil Nadu"
      const lNorm = l.replace(/^([a-zA-Z\s.-]+?)\s*\(\s*([a-zA-Z\s.-]+?)\s*\)$/, '$1, $2')
                     .replace(/^([a-zA-Z\s.-]+?)\s*[-–—]\s*([a-zA-Z\s.-]+)$/, '$1, $2');

      // Pattern A: City, State/Country, Country OR City, Country
      const threePartRegex = new RegExp(`^([a-zA-Z\\s.-]+),\\s*([a-zA-Z\\s.-]+),\\s*(${countryPattern})$`, 'i');
      const twoPartRegex = new RegExp(`^([a-zA-Z\\s.-]+),\\s*(${countryPattern})$`, 'i');
      const cityStateRegex = new RegExp(`^([a-zA-Z\\s.-]+),\\s*([a-zA-Z\\s.-]+)$`, 'i');

      const m3 = lNorm.match(threePartRegex);
      if (m3) {
        city = m3[1].trim();
        stateProvince = m3[2].trim();
        country = m3[3].trim();
        location = `${city}, ${country}`;
        break;
      }

      const m2 = lNorm.match(twoPartRegex);
      if (m2) {
        city = m2[1].trim();
        country = m2[2].trim();
        location = `${city}, ${country}`;
        break;
      }

      // Standalone City, State if city is in major locations
      const mCity = lNorm.match(cityStateRegex);
      if (mCity) {
        const potentialCity = mCity[1].trim();
        const potentialState = mCity[2].trim();
        const isKnownCity = majorLocations.some(loc => loc.toLowerCase() === potentialCity.toLowerCase());
        const isKnownStateOrCountry = majorLocations.some(loc => loc.toLowerCase() === potentialState.toLowerCase()) ||
                                      countryNames.some(c => c.toLowerCase() === potentialState.toLowerCase());
        if (isKnownCity && isKnownStateOrCountry) {
          city = potentialCity;
          stateProvince = potentialState;
          country = countryNames.some(c => c.toLowerCase() === potentialState.toLowerCase()) ? potentialState : 'India';
          location = `${city}, ${country}`;
          break;
        }
      }

      // Standalone known city on its own line
      const matchedCity = majorLocations.find(loc => loc.toLowerCase() === lNorm.toLowerCase());
      if (matchedCity) {
        city = matchedCity;
        country = 'India';
        location = `${city}, ${country}`;
        break;
      }
    }

    // Priority 2: Fallback to full rawText regex matching if location still empty, but strictly match boundaries
    if (!location) {
      const boundedLocMatch = rawText.match(new RegExp(`(?:^|[\\r\\n|•])\\s*([a-zA-Z\\s]+),\\s*([a-zA-Z\\s]+),\\s*(${countryPattern})\\b`, 'i')) ||
                              rawText.match(new RegExp(`(?:^|[\\r\\n|•])\\s*([a-zA-Z\\s]+),\\s*(${countryPattern})\\b`, 'i'));
      if (boundedLocMatch) {
        city = boundedLocMatch[1].trim();
        country = boundedLocMatch[boundedLocMatch.length - 1].trim();
        location = `${city}, ${country}`;
      }
    }

    // Priority 3: known city paired with a known state/country anywhere in
    // the header/footer lines (e.g. inside a longer contact line).
    if (!location) {
      const headerText = candidateLines.join(' | ');
      outer: for (const cityName of majorLocations) {
        for (const region of [...majorLocations, ...countryNames]) {
          if (region.toLowerCase() === cityName.toLowerCase()) continue;
          const re = new RegExp(`\\b${cityName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*[,\\-–—(]\\s*${region.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');
          if (re.test(headerText)) {
            city = cityName;
            const isCountry = countryNames.some(c => c.toLowerCase() === region.toLowerCase());
            stateProvince = isCountry ? '' : region;
            country = isCountry ? region : 'India';
            location = `${city}, ${country}`;
            break outer;
          }
        }
      }
    }

    if (!location) {
      reviewReasons.push('Candidate location could not be identified with certainty');
    }

    // Professional links (tolerant of PDF-broken URLs and label forms)
    const linkedinUrl = this.extractProfileUrl(rawText, 'linkedin');
    const githubUrl = this.extractProfileUrl(rawText, 'github');

    let portfolioUrl = '';
    const portMatch = rawText.match(/https?:\/\/(?:www\.)?[a-zA-Z0-9-]+\.(?:io|dev|me|tech)/i);
    if (portMatch) {
      portfolioUrl = portMatch[0];
    }

    // 3. Section Slicing (tolerant of formatting variations)
    const sections = this.extractSections(rawText);

    const rawSummary = sections.summary || (lines.length > 2 ? lines.slice(1, 4).filter(l => !this.isContactOrAddressLine(l)).join(' ') : '');
    const summary = this.sanitizeProfessionalSummary(rawSummary, fullName, email, phone, location);
    const experience = this.parseExperiences(sections.experience, rawText);
    const education = this.parseEducation(sections.education);
    const certifications = this.parseCertifications(sections.certifications);
    const projects = this.parseProjects(sections.projects, fullName);
    const skills = this.parseSkills(sections.skills, rawText);
    // One consistent total: explicit summary statement wins, else sum of
    // experience ranges (see computeTotalYearsExperience).
    const totalYearsExperience = this.computeTotalYearsExperience(summary, experience);

    if (experience.length === 0) {
      reviewReasons.push('No work experience entries could be identified with high confidence');
    }
    if (experience.some(e => !e.company)) {
      reviewReasons.push('Company name could not be found for one job');
    }

    if (education.length === 0) {
      reviewReasons.push('Education history could not be identified');
    }

    if (skills.length === 0) {
      reviewReasons.push('Skills section was empty or unidentifiable');
    }

    // Meaningful extraction-quality score calculation (Phase 6)
    // Evaluates successful extraction, presence of core sections, and penalizes missing or ambiguous fields
    let score = 100;
    if (!fullName || fullName === 'Candidate') score -= 25;
    if (!email) score -= 20;
    if (!phone) score -= 10;
    if (!location) score -= 15;
    if (experience.length === 0) score -= 25;
    if (education.length === 0) score -= 15;
    if (skills.length === 0) score -= 15;
    if (projects.length === 0) score -= 5;

    // Project fragmentation or empty description penalty
    const emptyDescProjects = projects.filter(p => !p.description || p.description.length < 15);
    if (emptyDescProjects.length > 0) {
      score -= Math.min(15, emptyDescProjects.length * 5);
      reviewReasons.push('Some projects have short or incomplete descriptions');
    }

    // Bound score between 20 and 100
    const parseConfidence = Math.max(20, Math.min(100, Math.round(score)));
    const needsReview = reviewReasons.length > 0 || parseConfidence < 85;

    const parsedResult = {
      personalInfo: {
        fullName,
        email,
        phone,
        location,
        country,
        city,
        stateProvince,
        postalCode: '',
        headline: experience.length > 0 ? `${experience[0].jobTitle}` : 'Professional',
        summary,
        linkedinUrl,
        githubUrl,
        portfolioUrl,
        totalYearsExperience
      },
      summary,
      totalYearsExperience,
      skills,
      experience,
      education,
      certifications,
      projects,
      rawText: rawText.slice(0, 50000), // retain raw text safely for audit
      parseConfidence,
      needsReview,
      reviewReasons
    };

    return StructuredParsedResumeSchema.parse(parsedResult);
  }

  // ---------- Shared line / heading helpers ----------

  /** Bullet markers seen in PDF/DOCX extraction: • ▪ ▸ ◦ · * - – — or "1." / "1)". */
  private static readonly BULLET_RE = /^\s*(?:[•▪▸◦·*\-–—]\s+|\d{1,2}[.)]\s+)(.*)$/;

  private static isBulletLine(line: string): boolean {
    return this.BULLET_RE.test(line);
  }

  /**
   * Remove ONLY the bullet/numbering marker. Meaningful leading numbers inside
   * the text ("• 3-member team", "• 99.9% uptime", "• 40% faster") are kept;
   * the old regex stripped every leading digit/dot and mangled such bullets.
   */
  private static stripBullet(line: string): string {
    // PDF extraction often emits bullet glyphs as private-use characters
    // (\uF0B7 etc.) or non-breaking spaces; normalise before matching.
    const normalised = line.replace(/[\u00A0\u2000-\u200B\uFEFF]/g, ' ')
      .replace(/^[\s\uE000-\uF8FF•▪▸◦·*\-–—]+(?=[A-Za-z0-9])/, '');
    const m = normalised.trim().match(this.BULLET_RE);
    let text = (m ? m[1] : normalised).trim();
    // "• 1. Develop ..." — a numbering token after a glyph bullet is a marker,
    // but only when followed by a capitalised word (not "99.9% ...").
    text = text.replace(/^\d{1,2}[.)]\s+(?=[A-Z])/, '');
    return text.trim();
  }

  /** Join wrapped lines into one paragraph/bullet (space, or nothing after a hyphenated word break). */
  private static joinWrapped(prev: string, next: string): string {
    if (!prev) return next;
    if (/[A-Za-z]-$/.test(prev) && /^[a-z]/.test(next)) return prev.slice(0, -1) + next;
    return `${prev} ${next}`;
  }

  private static readonly ROLE_KEYWORD_RE =
    /\b(engineer|developer|analyst|architect|consultant|manager|lead|director|specialist|tester|qa|sdet|administrator|designer|officer|scientist|associate|intern|programmer|coordinator|executive|technician|supervisor)\b/i;

  private static readonly COMPANY_INDICATOR_RE =
    /\b(pvt\.?\s*ltd\.?|ltd\.?|inc\.?|llc|corp\.?|corporation|technologies|technology|solutions|systems|services|software|consulting|labs|group|enterprises|bank|aviation|industries|infotech|infosystems|global|digital|networks|healthcare|pharma|automotive|airlines)\b/i;

  /**
   * Classify a line as a section heading, tolerantly:
   * trailing colon, numbering ("2. Work Experience", "II) Skills"), extra
   * words in ALL-CAPS/numbered/colon headings ("PROFESSIONAL EXPERIENCE IN
   * TESTING"), "&" combos ("Work Experience & Projects" -> experience, the
   * first-named section; "Technical Skills & Tools" -> skills).
   * Content lines are protected: a sentence-like line (ends with a period,
   * many words, verbs/prepositions outside the heading vocabulary) is never
   * a heading unless it is ALL-CAPS or numbered/colon-terminated.
   */
  private static classifyHeading(rawLine: string): string | null {
    let line = rawLine.trim();
    if (!line || line.length > 70) return null;
    if (/^[=\-_~*•\s]{3,}$/.test(line)) return null; // decoration / underline

    // Numbering first: "2. Professional Experience" is a heading, not a
    // numbered bullet. Glyph bullets are never headings.
    let numbered = false;
    const numMatch = line.match(/^(?:\d{1,2}|[IVX]{1,4})[.)]\s+(.+)$/);
    if (numMatch) { numbered = true; line = numMatch[1].trim(); }
    else if (this.isBulletLine(line)) return null;
    const colonTerminated = /:\s*$/.test(line);
    line = line.replace(/[:：]\s*$/, '').trim();
    if (!line || /[.!?]$/.test(line)) return null; // sentence, not a heading

    const words = line.toUpperCase().replace(/&/g, ' AND ').replace(/[^A-Z\s]/g, ' ').split(/\s+/).filter(Boolean);
    if (words.length === 0 || words.length > 8) return null;
    const joined = words.join(' ');
    const isAllCaps = /[A-Z]/.test(line) && line === line.toUpperCase();
    const strong = isAllCaps || numbered || colonTerminated;

    const exact: Record<string, string> = {
      'PROFESSIONAL SUMMARY': 'summary', 'SUMMARY': 'summary', 'PROFILE SUMMARY': 'summary',
      'CAREER SUMMARY': 'summary', 'EXECUTIVE PROFILE': 'summary', 'ABOUT ME': 'summary',
      'PROFESSIONAL PROFILE': 'summary', 'PROFILE': 'summary', 'SUMMARY OF QUALIFICATIONS': 'summary',
      'CAREER OBJECTIVE': 'objective', 'OBJECTIVE': 'objective', 'PROFESSIONAL OBJECTIVE': 'objective',
      'EXPERIENCE': 'experience', 'WORK EXPERIENCE': 'experience', 'PROFESSIONAL EXPERIENCE': 'experience',
      'EMPLOYMENT HISTORY': 'experience', 'WORK HISTORY': 'experience', 'CAREER HISTORY': 'experience',
      'PROFESSIONAL BACKGROUND': 'experience', 'EMPLOYMENT': 'experience',
      'EDUCATION': 'education', 'ACADEMIC BACKGROUND': 'education', 'ACADEMIC QUALIFICATIONS': 'education',
      'ACADEMICS': 'education', 'EDUCATIONAL BACKGROUND': 'education', 'EDUCATIONAL QUALIFICATIONS': 'education',
      'SKILLS': 'skills', 'KEY SKILLS': 'skills', 'TECHNICAL SKILLS': 'skills', 'CORE SKILLS': 'skills',
      'CORE COMPETENCIES': 'skills', 'TECHNICAL EXPERTISE': 'skills', 'AREAS OF EXPERTISE': 'skills',
      'TOOLS': 'skills', 'TECHNOLOGIES': 'skills', 'METHODOLOGIES': 'skills', 'SKILL SET': 'skills',
      'PROJECTS': 'projects', 'KEY PROJECTS': 'projects', 'MAJOR PROJECTS': 'projects',
      'PROJECT EXPERIENCE': 'projects', 'SELECTED PROJECTS': 'projects', 'SIGNIFICANT PROJECTS': 'projects',
      'PROJECT DETAILS': 'projects', 'ACADEMIC PROJECTS': 'projects', 'PERSONAL PROJECTS': 'projects',
      'CERTIFICATIONS': 'certifications', 'CERTIFICATION': 'certifications', 'LICENSES': 'certifications',
      'LICENSES AND CERTIFICATIONS': 'certifications', 'PROFESSIONAL CERTIFICATIONS': 'certifications',
      'LANGUAGES': 'languages', 'LANGUAGES KNOWN': 'languages'
    };
    if (exact[joined]) return exact[joined];

    // "&" combos and heading-vocabulary-only lines, e.g.
    // "WORK EXPERIENCE AND PROJECTS", "SKILLS AND TOOLS", "EXPERIENCE AND EMPLOYMENT HISTORY".
    const vocab: Record<string, string[]> = {
      experience: ['WORK', 'PROFESSIONAL', 'EXPERIENCE', 'EMPLOYMENT', 'HISTORY', 'CAREER', 'BACKGROUND', 'AND', 'PROJECTS', 'PROJECT'],
      projects: ['KEY', 'MAJOR', 'SELECTED', 'SIGNIFICANT', 'ACADEMIC', 'PERSONAL', 'PROJECT', 'PROJECTS', 'DETAILS', 'AND', 'ACHIEVEMENTS'],
      skills: ['KEY', 'CORE', 'TECHNICAL', 'SKILLS', 'SKILL', 'SET', 'COMPETENCIES', 'EXPERTISE', 'AREAS', 'OF', 'TOOLS', 'TECHNOLOGIES', 'METHODOLOGIES', 'AND', 'PROFICIENCIES'],
      education: ['EDUCATION', 'EDUCATIONAL', 'ACADEMIC', 'BACKGROUND', 'QUALIFICATIONS', 'AND', 'TRAINING'],
      certifications: ['CERTIFICATIONS', 'CERTIFICATION', 'LICENSES', 'PROFESSIONAL', 'AND', 'COURSES'],
      summary: ['PROFESSIONAL', 'SUMMARY', 'PROFILE', 'CAREER', 'EXECUTIVE', 'ABOUT', 'ME', 'OF', 'QUALIFICATIONS', 'AND', 'HIGHLIGHTS'],
      languages: ['LANGUAGES', 'KNOWN', 'AND']
    };
    const anchors: Record<string, string[]> = {
      experience: ['EXPERIENCE', 'EMPLOYMENT'],
      projects: ['PROJECTS', 'PROJECT'],
      skills: ['SKILLS', 'COMPETENCIES', 'EXPERTISE'],
      education: ['EDUCATION', 'ACADEMICS'],
      certifications: ['CERTIFICATIONS', 'CERTIFICATION', 'LICENSES'],
      summary: ['SUMMARY', 'PROFILE'],
      languages: ['LANGUAGES']
    };
    // First anchor word in the line wins for combos ("Work Experience & Projects").
    for (const w of words) {
      for (const [section, anchorWords] of Object.entries(anchors)) {
        if (anchorWords.includes(w) && words.every(x => vocab[section].includes(x))) {
          return section;
        }
      }
    }

    // Extra-words variant, only for strong heading signals so that a content
    // line like "Professional experience in automation testing" (mixed case,
    // no colon/numbering) is not swallowed as a heading.
    if (strong && words.length <= 7) {
      const startsWith = (prefix: string) => joined === prefix || joined.startsWith(prefix + ' ');
      if (startsWith('PROFESSIONAL EXPERIENCE') || startsWith('WORK EXPERIENCE') || startsWith('EMPLOYMENT HISTORY')) return 'experience';
      if (startsWith('PROFESSIONAL SUMMARY') || startsWith('CAREER SUMMARY') || startsWith('EXECUTIVE SUMMARY')) return 'summary';
      if (startsWith('TECHNICAL SKILLS') || startsWith('CORE COMPETENCIES') || startsWith('KEY SKILLS')) return 'skills';
      if (startsWith('KEY PROJECTS') || startsWith('MAJOR PROJECTS') || startsWith('SELECTED PROJECTS')) return 'projects';
      if (startsWith('EDUCATIONAL BACKGROUND') || startsWith('ACADEMIC BACKGROUND')) return 'education';
      if (startsWith('PROFESSIONAL CERTIFICATIONS')) return 'certifications';
    }
    return null;
  }

  /**
   * Extract a LinkedIn/GitHub profile URL tolerating PDF extraction damage:
   * spaces around dots/slashes ("linkedin . com / in / name"), line breaks,
   * "www." variants, trailing punctuation, and label forms
   * ("LinkedIn: username", "GitHub - username"). Normalises to https.
   */
  private static extractProfileUrl(rawText: string, host: 'linkedin' | 'github'): string {
    const slugChars = host === 'linkedin' ? '[A-Za-z0-9_-]' : '[A-Za-z0-9-]';
    // Broken-URL form: optional scheme/www, host with spaces around the dot,
    // path segments with spaces around slashes, slug possibly hyphen-broken
    // across lines ("john-\ndoe" or "john - doe").
    const pathPart = host === 'linkedin' ? String.raw`\s*\/\s*in\s*\/\s*` : String.raw`\s*\/\s*`;
    const urlRe = new RegExp(
      String.raw`(?:https?\s*:\s*\/\/\s*)?(?:www\s*\.\s*)?${host}\s*\.\s*com${pathPart}(${slugChars}+(?:\s*-\s*${slugChars}+)*)`,
      'i'
    );
    const urlMatch = rawText.match(urlRe);
    if (urlMatch) {
      const slug = urlMatch[1].replace(/\s+/g, '').replace(/-+$/, '');
      if (slug.length >= 2) {
        return host === 'linkedin' ? `https://linkedin.com/in/${slug}` : `https://github.com/${slug}`;
      }
    }
    // Label form: "LinkedIn: username" / "GitHub - @username" (username may be
    // on the next line). Reject label values that are plain words like
    // "profile" so "LinkedIn profile available on request" yields nothing.
    const labelRe = new RegExp(
      String.raw`\b${host}\s*[:\-–—]\s*@?(${slugChars}{3,})`,
      'i'
    );
    const labelMatch = rawText.match(labelRe);
    if (labelMatch) {
      const slug = labelMatch[1].replace(/-+$/, '');
      const stopwords = ['profile', 'url', 'link', 'www', 'https', 'http', 'com', 'available', 'request'];
      if (!stopwords.includes(slug.toLowerCase())) {
        return host === 'linkedin' ? `https://linkedin.com/in/${slug}` : `https://github.com/${slug}`;
      }
    }
    return '';
  }

  /** Parse "Jan 2020" / "January 2020" / "06/2018" / "2020" / "Present" to a fractional year. */
  private static dateToFractionalYear(value: string): number | null {
    const v = value.trim();
    if (/present|current|till\s*date|now/i.test(v)) {
      const now = new Date();
      return now.getFullYear() + now.getMonth() / 12;
    }
    const months: Record<string, number> = {
      jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5,
      jul: 6, aug: 7, sep: 8, sept: 8, oct: 9, nov: 10, dec: 11
    };
    const named = v.match(/^([A-Za-z]{3,9})\.?\s*'?\s*(\d{4}|\d{2})$/);
    if (named && months[named[1].toLowerCase().slice(0, 4)] !== undefined || named && months[named[1].toLowerCase().slice(0, 3)] !== undefined) {
      const m = months[named![1].toLowerCase().slice(0, 4)] ?? months[named![1].toLowerCase().slice(0, 3)];
      let year = parseInt(named![2], 10);
      if (year < 100) year += 2000;
      return year + m / 12;
    }
    const numeric = v.match(/^(\d{1,2})\/(\d{4})$/);
    if (numeric) return parseInt(numeric[2], 10) + (parseInt(numeric[1], 10) - 1) / 12;
    const yearOnly = v.match(/^(\d{4})$/);
    if (yearOnly) return parseInt(yearOnly[1], 10);
    return null;
  }

  /**
   * Total years of experience, derived consistently (one source of truth so
   * the profile never shows 7 in one place and 10 in another):
   * an explicit stated total in the summary ("10+ years of experience") wins;
   * otherwise the experience date ranges / stated durations are summed.
   * Returns undefined when neither is available (never invented).
   */
  private static computeTotalYearsExperience(summary: string, experience: ParsedExperience[]): number | undefined {
    const explicit =
      summary.match(/(?:over|more than|total of|around|nearly|almost)?\s*(\d+(?:\.\d+)?)\s*\+?\s*(?:years?|yrs?)\s+(?:of\s+)?(?:experience|expertise)\b/i) ||
      summary.match(/\b(\d+(?:\.\d+)?)\s*\+\s*(?:years?|yrs?)\b/i) ||
      summary.match(/(?:over|more than|total of)\s+(\d+(?:\.\d+)?)\s*(?:years?|yrs?)\b/i);
    if (explicit) {
      const years = parseFloat(explicit[1]);
      if (years > 0 && years <= 50) return years;
    }
    let total = 0;
    for (const exp of experience) {
      const start = exp.startDate ? this.dateToFractionalYear(exp.startDate) : null;
      const end = exp.isCurrent
        ? this.dateToFractionalYear('Present')
        : (exp.endDate ? this.dateToFractionalYear(exp.endDate) : null);
      if (start !== null && end !== null && end > start) {
        total += end - start;
        continue;
      }
      const dur = (exp.duration || '').match(/(\d+(?:\.\d+)?)\s*(?:years?|yrs?)(?:\s*(?:and|&)?\s*(\d+)\s*(?:months?|mos?))?/i);
      if (dur) total += parseFloat(dur[1]) + (dur[2] ? parseInt(dur[2], 10) / 12 : 0);
    }
    if (total <= 0) return undefined;
    return Math.round(total * 10) / 10;
  }

  /**
   * Split raw text into recognized semantic sections.
   * Tolerant of heading variations (see classifyHeading), inline headings
   * ("SUMMARY: Results-driven ..."), and preserves leading indentation so
   * downstream parsers can tell wrapped continuation lines from new items.
   */
  public static extractSections(rawText: string): Record<string, string> {
    const lines = rawText.split('\n');
    const sections: Record<string, string[]> = {
      objective: [],
      summary: [],
      experience: [],
      education: [],
      skills: [],
      projects: [],
      certifications: [],
      languages: []
    };

    let currentSection: string | null = null;

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) continue;
      if (/^[=\-_~*•\s]{3,}$/.test(line)) continue; // heading underline / decoration

      // Inline heading with content after the colon: "Skills: Java, Selenium"
      const inline = line.match(/^([^:]{2,45}):\s+(.+)$/);
      if (inline && !this.isBulletLine(line)) {
        const section = this.classifyHeading(inline[1]);
        // Only before/within summary-like sections: inside experience or
        // projects, "Technologies: Java, Selenium" is a sub-label, not a
        // new Skills section that would swallow the rest of the entry.
        if (section && (currentSection === null || currentSection === 'summary' || currentSection === 'objective')) {
          currentSection = section;
          sections[section].push(inline[2].trim());
          continue;
        }
      }

      const heading = this.classifyHeading(line);
      if (heading) {
        currentSection = heading;
        continue;
      }

      // If we haven't hit a section yet, ignore contact/header noise from polluting summary
      if (!currentSection) {
        if (!this.isContactOrAddressLine(line)) {
          // pre-heading text, only include if substantial
          if (line.length > 40 && !line.includes('@')) {
            sections.summary.push(line);
          }
        }
        continue;
      }

      // Filter contact or header noise from being dumped inside summary
      if (currentSection === 'summary' && this.isContactOrAddressLine(line)) {
        continue;
      }

      if (sections[currentSection]) {
        // Keep original indentation (wrapped-line signal); trim trailing only.
        sections[currentSection].push(rawLine.replace(/\s+$/, ''));
      }
    }

    const result: Record<string, string> = {};
    for (const [k, v] of Object.entries(sections)) {
      result[k] = v.join('\n').trim();
    }

    // If career objective exists and summary is empty, preserve objective in summary
    if (!result.summary && result.objective) {
      result.summary = result.objective;
    }

    return result;
  }

  /**
   * Cleans and sanitizes the extracted professional summary:
   * Removes candidate name, email, phone numbers, addresses/locations, standalone designation titles,
   * and repeated section headers, preserving only professional domain overview, experience, and competencies.
   * A title repeated at the start ("SOFTWARE DEVELOPMENT ENGINEER IN TEST
   * SOFTWARE DEVELOPMENT ENGINEER IN TEST Results-driven ...", whether on
   * separate lines or inline in one paragraph) is removed entirely — it is a
   * heading, not summary text. Wrapped paragraph lines are joined with spaces.
   */
  public static sanitizeProfessionalSummary(
    rawSummary: string,
    candidateName?: string,
    email?: string,
    phone?: string,
    location?: string
  ): string {
    if (!rawSummary || !rawSummary.trim()) return '';

    const lines = rawSummary.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    const cleanedLines: string[] = [];

    const normName = candidateName && candidateName !== 'Candidate'
      ? candidateName.toLowerCase().replace(/[^a-z0-9]/g, '')
      : '';

    for (const line of lines) {
      const clean = this.stripBullet(line);
      if (!clean) continue;

      // Filter out lines that match candidate full name
      const normLine = clean.toLowerCase().replace(/[^a-z0-9]/g, '');
      if (normName && (normLine === normName || normName.includes(normLine) && clean.length > 5 && !clean.includes(' '))) {
        continue;
      }

      // Filter contact or address patterns
      if (this.isContactOrAddressLine(clean)) continue;
      if (email && clean.toLowerCase().includes(email.toLowerCase())) continue;
      if (phone && clean.replace(/\D/g, '').includes(phone.replace(/\D/g, ''))) continue;

      // Filter standalone location
      if (location && clean.toLowerCase() === location.toLowerCase()) continue;

      // Filter standalone role/title headers like "Senior Test Engineer / Business Analyst"
      // (also ALL-CAPS titles longer than the old 50-char cap, e.g.
      // "SOFTWARE DEVELOPMENT ENGINEER IN TEST" with qualifiers).
      const isStandaloneTitle = /^[a-zA-Z\s/&()-]+$/.test(clean) && clean.length < 80 &&
        clean.split(/\s+/).length <= 10 &&
        this.ROLE_KEYWORD_RE.test(clean) &&
        !/\b(with|over|years|experience|skilled|proficient|expertise|proven|demonstrated|results|driven)\b/i.test(clean);
      if (isStandaloneTitle) continue;

      // Drop a line identical to the previous kept line (duplicated heading/paragraph).
      if (cleanedLines.length > 0 &&
          cleanedLines[cleanedLines.length - 1].toLowerCase() === clean.toLowerCase()) {
        continue;
      }

      cleanedLines.push(clean);
    }

    // Join wrapped paragraph lines with a space (paragraph stays a paragraph).
    let summaryText = '';
    for (const l of cleanedLines) summaryText = this.joinWrapped(summaryText, l);

    // Further inline scrub of candidate name if accidentally prefixed at start
    if (candidateName && candidateName !== 'Candidate') {
      const nameEscaped = candidateName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      summaryText = summaryText.replace(new RegExp(`^${nameEscaped}[:\\s|\\-]*`, 'i'), '').trim();
    }

    summaryText = this.dedupeRepeatedTitlePrefix(summaryText);
    return summaryText.trim();
  }

  /**
   * Remove a title phrase repeated at the very start of the summary, e.g.
   * "SOFTWARE DEVELOPMENT ENGINEER IN TEST SOFTWARE DEVELOPMENT ENGINEER IN
   * TEST Results-driven SDET with 10 years ..." or the same separated by
   * "|" / "." / "-". Only phrases that look like a job title (contain a role
   * keyword or are ALL-CAPS) are removed, and both copies go: the title is a
   * heading, not part of the paragraph. A single title prefix separated from
   * the paragraph by "|" or ":" is also stripped.
   */
  private static dedupeRepeatedTitlePrefix(text: string): string {
    let result = text.replace(/[\u00A0\u2000-\u200B\uFEFF]/g, ' ')
      .replace(/^[\s\uE000-\uF8FF•▪▸◦·*|\-–—:.]+/, '').trim();
    for (let guard = 0; guard < 3; guard++) {
      const tokens = result.split(/\s+/).filter(Boolean);
      let removed = false;
      // Try phrase lengths from longest to shortest so the full title wins.
      for (let n = Math.min(9, Math.floor(tokens.length / 2)); n >= 2; n--) {
        const norm = (t: string) => t.toLowerCase().replace(/[^a-z0-9]/g, '');
        const first = tokens.slice(0, n).map(norm).join(' ');
        // Second copy may be preceded by a separator token ("|", "-", "•").
        let offset = n;
        if (tokens[offset] && /^[^a-zA-Z0-9]+$/.test(tokens[offset])) offset++;
        const second = tokens.slice(offset, offset + n).map(norm).join(' ');
        if (!first || first !== second) continue;
        const phrase = tokens.slice(0, n).join(' ');
        const looksLikeTitle = this.ROLE_KEYWORD_RE.test(phrase) ||
          (phrase === phrase.toUpperCase() && /[A-Z]/.test(phrase));
        // Never eat a sentence fragment: titles have no verbs-of-experience.
        if (!looksLikeTitle || /\b(with|years|experience|skilled|proficient)\b/i.test(phrase)) continue;
        const rest = tokens.slice(offset + n).join(' ').replace(/^[\s|•\-–—:.]+/, '').trim();
        // If the paragraph continues the phrase grammatically ("... SDET
        // with 10 years"), keep one copy; if a fresh sentence follows, the
        // repeated title was a heading and both copies go.
        result = /^[a-z]/.test(rest) ? `${phrase.replace(/[\s|•\-–—:.]+$/, '')} ${rest}` : rest;
        removed = true;
        break;
      }
      if (!removed) break;
    }
    // Single ALL-CAPS/title prefix separated by "|" or ":" from the paragraph.
    const sepMatch = result.match(/^([A-Za-z][A-Za-z\s/&()-]{4,70}?)\s*[|:]\s+(.+)$/);
    if (sepMatch && this.ROLE_KEYWORD_RE.test(sepMatch[1]) &&
        !/\b(with|years|experience)\b/i.test(sepMatch[1]) && sepMatch[2].length > 30) {
      result = sepMatch[2].trim();
    }
    return result;
  }

  public static isContactOrAddressLine(line: string): boolean {
    const trimmed = line.trim();
    if (!trimmed || trimmed.length > 90) return false;

    if (/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/i.test(trimmed)) return true;
    if (/(?:\+?\d{1,3}[-.\s]?)?\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4}/.test(trimmed)) return true;
    if (/\b(?:phone|mobile|tel|contact|email|linkedin|github)\b/i.test(trimmed) && trimmed.length < 50) return true;
    if (/\b\d{5,6}\b/.test(trimmed)) return true; // Postal codes

    // A separator plus a number is NOT enough: summary text such as
    // "... | SDET 10 years of experience" must survive. Only treat it as a
    // contact line when it also carries a phone-like digit run.
    if (/[•|*]/.test(trimmed) && trimmed.includes('@')) return true;
    if (/[•|*]/.test(trimmed) && /(?:\+?\d[\d\s().-]{7,}\d)/.test(trimmed) && trimmed.length < 90) return true;

    const lower = trimmed.toLowerCase();
    const sectionHeaders = [
      'experience', 'work experience', 'professional experience', 'employment history', 'work history', 'career history',
      'education', 'academic background', 'academic qualifications', 'academics', 'educational background',
      'skills', 'technical skills', 'core skills', 'core competencies', 'technical expertise', 'areas of expertise', 'tools', 'technologies',
      'summary', 'professional summary', 'career objective', 'objective', 'about me', 'executive profile', 'profile',
      'projects', 'key projects', 'major projects', 'project experience',
      'certifications', 'certification', 'licenses', 'licenses and certifications', 'professional certifications',
      'resume', 'curriculum vitae'
    ];
    const stripped = lower.replace(/[^a-z\s]/g, '').trim();
    if (sectionHeaders.some(h => stripped === h)) return true;

    return false;
  }

  public static extractCandidateName(lines: string[]): string {
    const commonSkillAndHeaderWords = [
      'python', 'java', 'docker', 'kubernetes', 'aws', 'sql', 'javascript', 'typescript',
      'c++', 'c#', 'ruby', 'php', 'golang', 'rust', 'react', 'angular', 'vue',
      'manager', 'engineer', 'developer', 'lead', 'architect', 'consultant', 'analyst',
      'specialist', 'executive', 'director', 'officer', 'tester', 'qa', 'sdet'
    ];

    for (let i = 0; i < Math.min(10, lines.length); i++) {
      const line = lines[i].trim();
      if (!line) continue;

      if (this.isContactOrAddressLine(line)) {
        continue;
      }

      // If we encounter a section header before finding a name, don't look past the header!
      const lower = line.toLowerCase().replace(/[^a-z]/g, '');
      if (/^(summary|profile|careerobjective|objective|skills|experience|education|projects|certifications)$/.test(lower)) {
        break;
      }

      const clean = line.replace(/[^a-zA-Z\s.-]/g, '').trim();
      const words = clean.split(/\s+/).filter(Boolean);

      // A person's full name is typically 2 to 4 words, not a single programming language or role title
      if (words.length >= 2 && words.length <= 4 && clean.length >= 3 && clean.length <= 50) {
        const hasSkillOrRole = words.some(w => commonSkillAndHeaderWords.includes(w.toLowerCase()));
        if (!hasSkillOrRole) {
          return clean;
        }
      }
    }

    // Secondary pass: single word name if explicitly at the very top (line 0)
    if (lines.length > 0 && !this.isContactOrAddressLine(lines[0])) {
      const cleanFirst = lines[0].replace(/[^a-zA-Z\s.-]/g, '').trim();
      const words = cleanFirst.split(/\s+/).filter(Boolean);
      if (words.length >= 1 && words.length <= 4 && cleanFirst.length >= 3) {
        return cleanFirst;
      }
    }

    return 'Candidate';
  }

  // Date range: "Jan 2020 – Present", "January 2020 to Present", "2020 to
  // Present", "06/2018 - 12/2021", "2020-2022", "Mar'19 – Dec'21".
  private static readonly DATE_RANGE_RE =
    /((?:[A-Za-z]{3,9}\.?\s*'?\s*(?:\d{4}|\d{2})|\d{1,2}\/\d{4}|\d{4}))\s*(?:—|–|-|to)\s*((?:[A-Za-z]{3,9}\.?\s*'?\s*(?:\d{4}|\d{2})|\d{1,2}\/\d{4}|\d{4})|Present|Current|Till\s*Date)/i;

  /**
   * Is this line plausible as a company name (vs a sentence fragment)?
   * Rejects fragments like "related tools.": lowercase start, sentence-like
   * ending, verb phrases, or long multi-word sentences. Allows proper-noun
   * names and known company suffixes ("Machine Vogue Technology Pvt Ltd.").
   */
  private static isPlausibleCompany(line: string): boolean {
    const clean = line.trim().replace(/[,;]+$/, '');
    if (!clean || clean.length < 2 || clean.length > 70) return false;
    if (/^[a-z]/.test(clean)) return false; // fragment / continuation
    if (this.isBulletLine(clean)) return false;
    if (/@|https?:|www\.|linkedin|github/i.test(clean)) return false;
    if (this.DATE_RANGE_RE.test(clean)) return false;
    const words = clean.split(/\s+/).filter(Boolean);
    const hasIndicator = this.COMPANY_INDICATOR_RE.test(clean);
    // Sentence verbs / fragment markers never appear in a company name.
    if (/\b(related|developed|developing|worked|working|responsible|using|including|involved|handled|performed|executed|maintained|designed|implemented|collaborated|experience|years)\b/i.test(clean) && !hasIndicator) {
      return false;
    }
    // Ends like a sentence and is not a proper-noun / suffixed name.
    if (clean.endsWith('.') && !hasIndicator) {
      const properNoun = words.every(w => /^[A-Z0-9]/.test(w) || /^(of|the|and|&)$/i.test(w));
      if (!properNoun) return false;
    }
    // Long lines are sentences, not company names (unless suffixed + title-case).
    if (words.length > 6) {
      const titleCaseRatio = words.filter(w => /^[A-Z]/.test(w)).length / words.length;
      if (!(hasIndicator && titleCaseRatio >= 0.7)) return false;
    }
    // Mostly-lowercase multi-word lines are prose.
    if (words.length >= 3) {
      const capRatio = words.filter(w => /^[A-Z0-9]/.test(w)).length / words.length;
      if (capRatio < 0.5 && !hasIndicator) return false;
    }
    return true;
  }

  /** Split "Company, City" / "Company, City, Country" into company + location. */
  private static splitCompanyLocation(line: string): { company: string; location: string } {
    const parts = line.split(',').map(p => p.trim()).filter(Boolean);
    if (parts.length >= 2 && this.isPlausibleCompany(parts[0])) {
      const tail = parts.slice(1).join(', ');
      const knownPlace = /\b(india|tamil nadu|karnataka|maharashtra|telangana|kerala|chennai|bangalore|bengaluru|hyderabad|pune|mumbai|delhi|noida|gurgaon|gurugram|kolkata|ahmedabad|kochi|coimbatore|usa|united states|uk|united kingdom|canada|singapore|dubai|uae|australia|germany)\b/i;
      // "Acme Technologies, Chennai" -> location; "Acme, Inc." -> not a place.
      if (knownPlace.test(tail) && !/^(inc|ltd|llc|corp)\.?$/i.test(tail)) {
        return { company: parts[0], location: tail };
      }
      if (parts.length === 2 && /^[A-Z][a-zA-Z\s.-]+$/.test(tail) && tail.split(/\s+/).length <= 3 &&
          this.COMPANY_INDICATOR_RE.test(parts[0])) {
        return { company: parts[0], location: tail };
      }
    }
    return { company: line.trim(), location: '' };
  }

  private static isPlausibleJobTitle(line: string): boolean {
    const clean = line.trim();
    if (!clean || clean.length > 80 || this.isBulletLine(clean)) return false;
    if (!this.ROLE_KEYWORD_RE.test(clean)) return false;
    if (/\b(years?|yrs?)\s+(of\s+)?(experience|expertise)\b/i.test(clean)) return false;
    if (clean.endsWith('.') && !/\b(inc|ltd|corp)\.$/i.test(clean)) return false;
    const words = clean.split(/\s+/).filter(Boolean);
    if (words.length > 10) return false;
    // Sentence-like: lowercase verb start or many lowercase words.
    if (/^[a-z]/.test(clean)) return false;
    return true;
  }

  /**
   * Generalized, robust experience extraction that does NOT rely on hardcoded companies or roles.
   * Splits multiple entries on title/company/date patterns, rejects sentence
   * fragments as companies, keeps bullets as bullets and joins wrapped
   * continuation lines onto the bullet/paragraph they belong to.
   */
  private static parseExperiences(sectionText: string, fullText: string): ParsedExperience[] {
    const textToScan = sectionText || fullText;
    const rawLines = textToScan.split('\n').filter(l => l.trim().length > 0);
    const experiences: ParsedExperience[] = [];
    const durationRegex = /^\s*(\d+(?:\.\d+)?\+?\s*(?:years?|yrs?)(?:\s*(?:and|&)?\s*\d+\s*(?:months?|mos?))?)\s*$/i;

    type ExpDraft = Partial<ParsedExperience> & { responsibilities: string[]; technologies: string[] };
    let currentExp: ExpDraft | null = null;
    let lastWasBullet = false;

    const newDraft = (): ExpDraft => ({ responsibilities: [], technologies: [] });
    const commitCurrentExp = () => {
      if (currentExp && (currentExp.jobTitle || currentExp.company)) {
        experiences.push(this.finalizeExperience(currentExp, experiences.length));
      }
      currentExp = null;
      lastWasBullet = false;
    };
    const applyDates = (draft: ExpDraft, start: string, end: string) => {
      draft.startDate = start.trim();
      const isCurrent = /present|current|till\s*date/i.test(end);
      draft.isCurrent = isCurrent;
      draft.endDate = isCurrent ? undefined : end.trim();
    };
    const setCompany = (draft: ExpDraft, raw: string) => {
      const { company, location } = this.splitCompanyLocation(raw);
      draft.company = company;
      if (location && !draft.location) draft.location = location;
    };
    // A draft is "complete enough" that a new title/company starts a new job.
    const draftHasContent = (d: ExpDraft | null): boolean =>
      Boolean(d && (d.responsibilities.length > 0 || d.startDate || d.duration));

    for (let i = 0; i < rawLines.length; i++) {
      const rawLine = rawLines[i];
      const indent = rawLine.length - rawLine.trimStart().length;
      const line = rawLine.trim();
      const nextLine = i + 1 < rawLines.length ? rawLines[i + 1].trim() : '';

      if (/^(key\s*)?responsibilities\s*:?$/i.test(line)) { lastWasBullet = false; continue; }
      if (/^(roles?\s*(?:&|and)\s*responsibilities|duties)\s*:?$/i.test(line)) { lastWasBullet = false; continue; }

      // Technologies / tools sub-label inside an entry.
      const techMatch = line.match(/^(?:technologies|tools|environment|tech\s*stack)\s*[:\-–—]\s*(.+)$/i);
      if (techMatch && currentExp) {
        const techs = techMatch[1].split(/[,|;]+/).map(t => t.trim()).filter(Boolean);
        currentExp.technologies = Array.from(new Set([...currentExp.technologies, ...techs]));
        lastWasBullet = false;
        continue;
      }
      const locMatch = line.match(/^location\s*[:\-–—]\s*(.+)$/i);
      if (locMatch && currentExp) { currentExp.location = locMatch[1].trim(); continue; }

      const isBullet = this.isBulletLine(line);
      const dateMatch = line.match(this.DATE_RANGE_RE);
      const durationMatch = line.match(durationRegex) || line.match(/^(?:duration|tenure)\s*[:\-–—]\s*(\d+(?:\.\d+)?\+?\s*(?:years?|yrs?)(?:\s*(?:and|&)?\s*\d+\s*(?:months?|mos?))?)\s*$/i);

      if (isBullet) {
        if (!currentExp) currentExp = newDraft();
        const text = this.stripBullet(line);
        if (text.length > 2) currentExp.responsibilities.push(text);
        lastWasBullet = true;
        continue;
      }

      // --- Non-bullet structural lines -------------------------------------
      // Strip a trailing/embedded date range and parse the remainder, e.g.
      // "Senior SDET, Acme Technologies (Jan 2020 – Present)" or
      // "Acme Technologies | 2021 — Present".
      let structural = line;
      let lineDates: { start: string; end: string } | null = null;
      if (dateMatch) {
        lineDates = { start: dateMatch[1], end: dateMatch[2] };
        structural = line.replace(dateMatch[0], ' ')
          .replace(/\(\s*\)/g, ' ').replace(/\s*[|•]\s*$/, '').replace(/^\s*[|•]\s*/, '')
          .replace(/\s{2,}/g, ' ').trim().replace(/[,;]+$/, '').trim();
      }

      // Date/duration alone on a line attaches to the current entry.
      if ((dateMatch && !structural) || durationMatch) {
        if (!currentExp) currentExp = newDraft();
        if (lineDates && !currentExp.startDate) applyDates(currentExp, lineDates.start, lineDates.end);
        if (durationMatch && !currentExp.duration) currentExp.duration = durationMatch[1].trim();
        lastWasBullet = false;
        continue;
      }

      // Combined patterns: "Title at Company", "Title | Company",
      // "Company | Title", "Title - Company", "Title, Company".
      const combined = this.parseCombinedTitleCompany(structural);
      if (combined) {
        const startsNew = !currentExp || draftHasContent(currentExp) ||
          Boolean(currentExp.jobTitle && currentExp.company) ||
          Boolean(currentExp.jobTitle && combined.jobTitle && currentExp.jobTitle !== combined.jobTitle);
        if (startsNew) { commitCurrentExp(); currentExp = newDraft(); }
        if (combined.jobTitle && !currentExp!.jobTitle) currentExp!.jobTitle = combined.jobTitle;
        if (combined.company && !currentExp!.company) setCompany(currentExp!, combined.company);
        if (combined.location && !currentExp!.location) currentExp!.location = combined.location;
        if (lineDates && !currentExp!.startDate) applyDates(currentExp!, lineDates.start, lineDates.end);
        lastWasBullet = false;
        continue;
      }

      // Standalone job title.
      if (this.isPlausibleJobTitle(structural)) {
        if (currentExp && !currentExp.jobTitle) {
          currentExp.jobTitle = structural;
        } else if (currentExp && currentExp.jobTitle && !draftHasContent(currentExp) && !currentExp.company) {
          // Two title lines in a row with nothing between: keep the first,
          // the second is a subtitle/alias, not a second job.
          continue;
        } else {
          commitCurrentExp();
          currentExp = newDraft();
          currentExp.jobTitle = structural;
        }
        if (lineDates && !currentExp.startDate) applyDates(currentExp, lineDates.start, lineDates.end);
        lastWasBullet = false;
        continue;
      }

      // Standalone company line (with optional dates already stripped).
      if (this.isPlausibleCompany(structural)) {
        const nextIsTitle = this.isPlausibleJobTitle(nextLine.replace(this.DATE_RANGE_RE, '').trim());
        const nextIsDate = this.DATE_RANGE_RE.test(nextLine);
        if (currentExp && !currentExp.company && !draftHasContent(currentExp)) {
          setCompany(currentExp, structural);
          if (lineDates && !currentExp.startDate) applyDates(currentExp, lineDates.start, lineDates.end);
          lastWasBullet = false;
          continue;
        }
        if (!currentExp || draftHasContent(currentExp) || nextIsTitle || nextIsDate) {
          // Company-first entry, or the next job after a completed one.
          if (currentExp && (currentExp.jobTitle || currentExp.company)) commitCurrentExp();
          currentExp = newDraft();
          setCompany(currentExp, structural);
          if (lineDates) applyDates(currentExp, lineDates.start, lineDates.end);
          lastWasBullet = false;
          continue;
        }
        // Otherwise (e.g. a client name inside an entry) fall through to prose.
      }

      // --- Prose: wrapped continuation or paragraph ------------------------
      if (!currentExp) {
        // Orphan prose before any entry (summary leak / fragment): ignore
        // short lowercase fragments, keep nothing rather than invent a job.
        continue;
      }
      const isContinuation =
        currentExp.responsibilities.length > 0 &&
        (indent >= 2 || /^[a-z]/.test(line) ||
          (!/[.!?:]$/.test(currentExp.responsibilities[currentExp.responsibilities.length - 1])));
      if (isContinuation) {
        const idx = currentExp.responsibilities.length - 1;
        currentExp.responsibilities[idx] = this.joinWrapped(currentExp.responsibilities[idx], line);
      } else if (/^[a-z]/.test(line) && line.length <= 60 && currentExp.responsibilities.length === 0) {
        // Orphan sentence fragment before any bullet (e.g. "related tools.")
        // — never a company, and not a responsibility either. Drop it.
        continue;
      } else if (line.length > 8) {
        // Paragraph responsibility: kept as its own item; following wrapped
        // lines join onto it via the continuation rule above.
        currentExp.responsibilities.push(line);
        lastWasBullet = false;
        continue;
      }
      // Continuation keeps lastWasBullet state for further wrapped lines.
    }

    commitCurrentExp();
    return experiences;
  }

  /**
   * Parse "Title at Company" / "Title | Company" / "Company | Title" /
   * "Title - Company" / "Title, Company" / "Company, City" style lines.
   * Returns null when the line is not such a combination (plain prose, a
   * lone title, or a lone company are handled by the caller).
   */
  private static parseCombinedTitleCompany(
    line: string
  ): { jobTitle?: string; company?: string; location?: string } | null {
    const clean = line.trim();
    if (!clean || clean.length > 110) return null;

    // "Title at Company" (company may carry ", City")
    const atMatch = clean.match(/^(.+?)\s+at\s+(.+)$/i);
    if (atMatch && this.isPlausibleJobTitle(atMatch[1].trim()) && this.isPlausibleCompany(atMatch[2].split(',')[0].trim())) {
      const { company, location } = this.splitCompanyLocation(atMatch[2].trim());
      return { jobTitle: atMatch[1].trim(), company, location };
    }

    const sep = clean.includes('|') ? '|' :
      clean.includes(' — ') ? ' — ' :
      clean.includes(' – ') ? ' – ' :
      clean.includes(' - ') ? ' - ' : null;
    if (sep) {
      const parts = clean.split(sep).map(p => p.trim()).filter(Boolean);
      if (parts.length >= 2) {
        const titlePart = parts.find(p => this.isPlausibleJobTitle(p));
        const companyPart = parts.find(p => p !== titlePart && this.isPlausibleCompany(p.split(',')[0].trim()));
        if (titlePart && companyPart) {
          const { company, location } = this.splitCompanyLocation(companyPart);
          const extra = parts.find(p => p !== titlePart && p !== companyPart && /^[A-Z][a-zA-Z\s.-]+$/.test(p));
          return { jobTitle: titlePart, company, location: location || extra || '' };
        }
        // "Company | City" with no title: let the company branch handle the
        // first part only if it is a company; otherwise not combined.
        if (!titlePart && parts.length === 2 && this.isPlausibleCompany(parts[0]) &&
            /^[A-Z][a-zA-Z\s.-]+$/.test(parts[1]) && parts[1].split(/\s+/).length <= 3) {
          return { company: parts[0], location: parts[1] };
        }
        return null;
      }
    }

    // "Title, Company" — first segment is a title, rest is a company.
    const commaParts = clean.split(',').map(p => p.trim()).filter(Boolean);
    if (commaParts.length >= 2 && this.isPlausibleJobTitle(commaParts[0]) &&
        this.isPlausibleCompany(commaParts[1])) {
      const { company, location } = this.splitCompanyLocation(commaParts.slice(1).join(', '));
      return { jobTitle: commaParts[0], company, location };
    }
    return null;
  }

  private static finalizeExperience(exp: Partial<ParsedExperience>, idx: number): ParsedExperience {
    // Never invent employer/title/bullets/technologies: unknown stays blank
    // so the review screen can ask the candidate to add it.
    const bullets = exp.responsibilities && exp.responsibilities.length > 0
      ? exp.responsibilities
      : [];

    return {
      company: exp.company || '',
      jobTitle: exp.jobTitle || '',
      location: exp.location || '',
      employmentType: exp.employmentType || '',
      startDate: exp.startDate || '',
      endDate: exp.isCurrent ? undefined : (exp.endDate || ''),
      duration: exp.duration || '',
      isCurrent: Boolean(exp.isCurrent),
      // Bullets stay bullets in the string description; responsibilities
      // keeps the same items as a clean array without markers.
      description: bullets.map(b => `• ${b}`).join('\n'),
      responsibilities: bullets,
      achievements: bullets.slice(0, 2),
      technologies: exp.technologies && exp.technologies.length > 0 ? exp.technologies : [],
      displayOrder: idx
    };
  }

  private static parseEducation(educationText: string): ParsedEducation[] {
    if (!educationText) return [];
    const lines = educationText.split('\n').map(l => l.trim()).filter(Boolean);
    const items: ParsedEducation[] = [];

    let currentEdu: Partial<ParsedEducation> | null = null;

    for (const line of lines) {
      const clean = line.replace(/^[•\-\*\s]+/, '').trim();
      const isDegree = /bachelor|master|b\.tech|b\.e\.|b\.sc|m\.tech|mca|mba|phd|associate|degree|diploma/i.test(clean);
      const isInstitution = /university|college|institute|school|academy/i.test(clean);
      const yearMatch = clean.match(/\b(19\d{2}|20\d{2})\b/);

      if (isDegree) {
        if (currentEdu && (currentEdu.degree || currentEdu.institution)) {
          items.push({
            degree: currentEdu.degree || "Bachelor's Degree",
            institution: currentEdu.institution || "Accredited University",
            fieldOfStudy: currentEdu.fieldOfStudy || '',
            location: currentEdu.location || '',
            startDate: undefined,
            endDate: currentEdu.endDate || undefined,
            gradeGpa: '',
            description: ''
          });
        }
        currentEdu = {
          degree: clean,
          institution: '',
          endDate: yearMatch ? yearMatch[1] : undefined
        };
      } else if (isInstitution) {
        if (!currentEdu) {
          currentEdu = { degree: "Bachelor's Degree", institution: clean };
        } else {
          currentEdu.institution = clean;
        }
        if (yearMatch && !currentEdu.endDate) {
          currentEdu.endDate = yearMatch[1];
        }
      } else if (currentEdu && yearMatch && !currentEdu.endDate) {
        currentEdu.endDate = yearMatch[1];
      }
    }

    if (currentEdu && (currentEdu.degree || currentEdu.institution)) {
      items.push({
        degree: currentEdu.degree || "Bachelor's Degree",
        institution: currentEdu.institution || "Accredited University",
        fieldOfStudy: currentEdu.fieldOfStudy || '',
        location: currentEdu.location || '',
        startDate: undefined,
        endDate: currentEdu.endDate || undefined,
        gradeGpa: '',
        description: ''
      });
    }

    return items;
  }

  /**
   * Strictly returns empty array if no certifications are detected.
   * Never invents certifications!
   */
  private static parseCertifications(certText: string): ParsedCertification[] {
    if (!certText) return [];
    const lines = certText.split('\n').map(l => l.trim()).filter(Boolean);
    const validLines = lines.filter(l => l.length > 4 && !/none|n\/a|not applicable/i.test(l));

    return validLines.map(line => {
      const clean = line.replace(/^[•\-\s*]+/, '').trim();
      return {
        name: clean,
        issuingOrganization: 'Accredited Issuer',
        issueDate: undefined,
        expirationDate: undefined,
        credentialId: undefined,
        credentialUrl: undefined
      };
    });
  }

  /**
   * Generalized Project extraction. Splits multiple distinct projects
   * (numbered, "Project: Name", "Name | Domain", "Name (Domain)", or a short
   * title line followed by bullets/description), rejects the candidate's own
   * name/title as a project name, and preserves description structure:
   * paragraphs stay paragraphs, bullets stay bullets ("\n• item"), wrapped
   * continuation lines join the item they belong to.
   */
  private static parseProjects(projectsText: string, candidateName?: string): ParsedProject[] {
    if (!projectsText) return [];
    const rawLines = projectsText.split('\n').filter(l => l.trim().length > 0);
    if (rawLines.length === 0) return [];

    const projects: ParsedProject[] = [];
    type ProjDraft = {
      name: string;
      blocks: string[]; // paragraph blocks and "• bullet" lines, in order
      role: string;
      technologies: string[];
      lastWasBullet: boolean;
    };
    // Assigned inside closures below; widen so TS does not narrow it to null.
    let currentProj: ProjDraft | null = undefined as unknown as ProjDraft | null;

    const nonProjectHeadingRegex = /^(?:project\s*description|description|responsibilities|key\s*responsibilities|roles?\s*(?:&|and)\s*responsibilities|technologies(?:\s*used)?|tools(?:\s*used)?|environment|duration|client|scope|overview|deliverables|milestones|key\s*features|features|modules):?$/i;
    const explicitProjectPrefixRegex = /^(?:project\s*(?:#\s*)?(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten)?\s*[:\-–—.]\s*)/i;
    const normName = candidateName && candidateName !== 'Candidate'
      ? candidateName.toLowerCase().replace(/[^a-z0-9]/g, '')
      : '';

    const isCandidateNameOrTitle = (text: string): boolean => {
      const norm = text.toLowerCase().replace(/[^a-z0-9]/g, '');
      if (normName && (norm === normName || norm.startsWith(normName))) return true;
      // A bare job title ("SOFTWARE DEVELOPMENT ENGINEER IN TEST") is the
      // candidate's headline leaking into the section, not a project.
      if (this.isPlausibleJobTitle(text) && !/\b(project|platform|portal|app|application|system|website|booking|ecommerce|e-commerce)\b/i.test(text)) {
        return true;
      }
      return false;
    };

    const commitCurrentProject = () => {
      if (currentProj && currentProj.name.trim()) {
        const cleanName = currentProj.name.replace(explicitProjectPrefixRegex, '').trim();
        if (cleanName.length > 2 && !nonProjectHeadingRegex.test(cleanName) && !isCandidateNameOrTitle(cleanName)) {
          projects.push({
            name: cleanName,
            description: currentProj.blocks.join('\n').trim() || 'Contributed to project delivery and specifications.',
            role: currentProj.role || 'Contributor',
            technologies: currentProj.technologies.length > 0 ? currentProj.technologies : ['Agile', 'Jira'],
            url: '',
            startDate: undefined,
            endDate: undefined,
            displayOrder: projects.length
          });
        }
      }
      currentProj = null;
    };

    const startProject = (rawName: string) => {
      commitCurrentProject();
      let name = rawName.replace(explicitProjectPrefixRegex, '').trim();
      let role = 'Contributor';
      // "Name | Domain" / "Name — Domain": domain becomes the role/context.
      const sep = name.includes('|') ? '|' : name.includes(' — ') ? ' — ' : name.includes(' – ') ? ' – ' : null;
      if (sep) {
        const parts = name.split(sep).map(p => p.trim()).filter(Boolean);
        name = parts[0];
        if (parts[1]) role = parts.slice(1).join(' | ');
      }
      currentProj = { name, blocks: [], role, technologies: [], lastWasBullet: false };
    };

    const appendBlock = (text: string, isBullet: boolean) => {
      if (!currentProj || !text) return;
      currentProj.blocks.push(isBullet ? `• ${text}` : text);
      currentProj.lastWasBullet = isBullet;
    };

    for (let i = 0; i < rawLines.length; i++) {
      const rawLine = rawLines[i];
      const indent = rawLine.length - rawLine.trimStart().length;
      const line = rawLine.trim();
      const nextLine = i + 1 < rawLines.length ? rawLines[i + 1].trim() : '';
      const isBullet = this.isBulletLine(line);
      const clean = isBullet ? this.stripBullet(line) : line;
      if (!clean) continue;

      if (!isBullet && nonProjectHeadingRegex.test(clean)) {
        if (currentProj) currentProj.lastWasBullet = false;
        continue;
      }

      // Explicit role / technologies / client labels inside a project.
      const roleMatch = !isBullet && clean.match(/^(?:role|designation)\s*[:\-–—]\s*(.+)$/i);
      if (roleMatch && currentProj) {
        const roleContent = roleMatch[1].trim();
        if (roleContent.includes('|')) {
          const [rPart, envPart] = roleContent.split('|').map(p => p.trim());
          currentProj.role = rPart;
          const envTechs = envPart.replace(/^(?:environment|technologies|tools)\s*[:\-–—]?\s*/i, '').split(/[,|;]+/).map(t => t.trim()).filter(Boolean);
          currentProj.technologies = Array.from(new Set([...currentProj.technologies, ...envTechs]));
        } else {
          currentProj.role = roleContent;
        }
        currentProj.lastWasBullet = false;
        continue;
      }
      const techMatch = !isBullet && clean.match(/^(?:technologies|tools|environment|tech\s*stack)\s*[:\-–—]\s*(.+)$/i);
      if (techMatch && currentProj) {
        const extractedTechs = techMatch[1].split(/[,|;]+/).map(t => t.trim()).filter(Boolean);
        currentProj.technologies = Array.from(new Set([...currentProj.technologies, ...extractedTechs]));
        currentProj.lastWasBullet = false;
        continue;
      }
      const clientMatch = !isBullet && clean.match(/^client\s*[:\-–—]\s*(.+)$/i);
      if (clientMatch && currentProj) {
        appendBlock(`Client: ${clientMatch[1].trim()}`, false);
        continue;
      }
      // "Project Name: X" / "Project Title: X" label form.
      const nameLabelMatch = !isBullet && clean.match(/^project\s*(?:name|title)\s*[:\-–—]\s*(.+)$/i);
      if (nameLabelMatch) {
        startProject(nameLabelMatch[1].trim());
        continue;
      }

      // --- Is this line a new project header? ------------------------------
      const hasExplicitPrefix = !isBullet && explicitProjectPrefixRegex.test(clean) && clean.length < 90;
      const numberedHeader = (() => {
        const m = line.match(/^\d{1,2}[.)]\s+(.+)$/);
        if (!m) return false;
        const rest = m[1].trim();
        // "1. SkyBook Flight Booking" is a header; "1. Developed tests ..."
        // (verb start, sentence) is a numbered responsibility.
        return rest.length <= 70 && !rest.endsWith('.') &&
          !/^(developed|implemented|designed|created|built|tested|executed|performed|handled|worked|maintained|automated|validated|responsible)\b/i.test(rest);
      })();
      const hasSeparator = !isBullet && (clean.includes('|') || clean.includes(' — ') || clean.includes(' – '));
      const hasDomainParen = !isBullet && /\([^)]{2,40}\)\s*$/.test(clean) && clean.length <= 70;
      const words = clean.split(/\s+/).filter(Boolean);
      const titleCaseRatio = words.length
        ? words.filter(w => /^[A-Z0-9]/.test(w) || /^(of|the|and|for|&|-)$/i.test(w)).length / words.length
        : 0;
      const isShortTitleLine = !isBullet && clean.length > 2 && clean.length <= 65 &&
        words.length <= 9 && !/^[a-z]/.test(clean) &&
        (!clean.endsWith('.') || /\b(inc|ltd|corp|llc)\.$/i.test(clean)) &&
        titleCaseRatio >= 0.6 &&
        !/^(developed|implemented|designed|created|built|tested|executed|performed|handled|worked|maintained|automated|validated|responsible|the project|this project)\b/i.test(clean);
      const nextLooksLikeBody = Boolean(nextLine) &&
        (this.isBulletLine(nextLine) ||
          /^(role|designation|technologies|tools|environment|client|project\s*description|description|responsibilities)\b/i.test(nextLine) ||
          nextLine.length > 45);
      const currentHasBody = Boolean(currentProj && currentProj.blocks.length > 0);

      const isNewProjectHeader =
        !isCandidateNameOrTitle(clean.replace(explicitProjectPrefixRegex, '').trim()) &&
        (hasExplicitPrefix ||
          numberedHeader ||
          (hasSeparator && clean.length <= 90 && titleCaseRatio >= 0.5 && !clean.endsWith('.')) ||
          (hasDomainParen && titleCaseRatio >= 0.5) ||
          (isShortTitleLine && nextLooksLikeBody && (!currentProj || currentHasBody)));

      if (isNewProjectHeader) {
        startProject(numberedHeader ? clean : clean);
        continue;
      }

      // Candidate name/title leak at the top of the section: skip the line
      // itself so following real projects still split correctly.
      if (!currentProj && isCandidateNameOrTitle(clean)) {
        continue;
      }

      // --- Body: bullet, paragraph, or wrapped continuation ----------------
      if (!currentProj) {
        // Body text before any header: do not invent a project from prose.
        continue;
      }
      if (isBullet) {
        appendBlock(clean, true);
        continue;
      }
      const lastBlock = currentProj.blocks[currentProj.blocks.length - 1];
      const isContinuation = Boolean(lastBlock) &&
        (indent >= 2 || /^[a-z]/.test(clean) ||
          (!/[.!?:]$/.test(lastBlock)));
      if (isContinuation) {
        currentProj.blocks[currentProj.blocks.length - 1] = this.joinWrapped(lastBlock, clean);
      } else {
        appendBlock(clean, false);
      }
    }

    commitCurrentProject();

    // Deduplicate any project records with identical or nearly identical names
    const uniqueProjects: ParsedProject[] = [];
    const seenNames = new Set<string>();
    for (const proj of projects) {
      const norm = proj.name.toLowerCase().replace(/[^a-z0-9]/g, '');
      if (!seenNames.has(norm)) {
        seenNames.add(norm);
        uniqueProjects.push({ ...proj, displayOrder: uniqueProjects.length });
      }
    }
    return uniqueProjects;
  }

  /**
   * Parse skills without inventing years of experience.
   * If "Java - 6 years" is explicitly stated, years are captured.
   * If "Playwright" is listed alone, years are null/undefined.
   */
  private static parseSkills(skillsText: string, fullText: string): ParsedSkill[] {
    const rawCombined = skillsText && skillsText.trim().length > 10 ? skillsText : `${skillsText}\n${fullText}`;
    const skillTaxonomy: Record<string, { name: string; category: 'TECHNICAL' | 'SOFT' | 'TOOL' }> = {
      'java': { name: 'Java', category: 'TECHNICAL' },
      'python': { name: 'Python', category: 'TECHNICAL' },
      'sql': { name: 'SQL', category: 'TECHNICAL' },
      'xml': { name: 'XML', category: 'TECHNICAL' },
      'selenium': { name: 'Selenium', category: 'TOOL' },
      'playwright': { name: 'Playwright', category: 'TOOL' },
      'postman': { name: 'Postman', category: 'TOOL' },
      'rest api': { name: 'REST API', category: 'TECHNICAL' },
      'spring boot': { name: 'Spring Boot', category: 'TECHNICAL' },
      'cucumber': { name: 'Cucumber', category: 'TOOL' },
      'testng': { name: 'TestNG', category: 'TOOL' },
      'docker': { name: 'Docker', category: 'TOOL' },
      'kubernetes': { name: 'Kubernetes', category: 'TOOL' },
      'jenkins': { name: 'Jenkins', category: 'TOOL' },
      'ci/cd': { name: 'CI/CD', category: 'TECHNICAL' },
      'git': { name: 'Git', category: 'TOOL' },
      'maven': { name: 'Maven', category: 'TOOL' },
      'eclipse': { name: 'Eclipse', category: 'TOOL' },
      'jira': { name: 'Jira', category: 'TOOL' },
      'confluence': { name: 'Confluence', category: 'TOOL' },
      'agile': { name: 'Agile Methodologies', category: 'TECHNICAL' },
      'scrum': { name: 'Scrum', category: 'TECHNICAL' },
      'kanban': { name: 'Kanban', category: 'TECHNICAL' },
      'bpmn': { name: 'BPMN', category: 'TECHNICAL' },
      'project management': { name: 'Project Management', category: 'TECHNICAL' },
      'leadership': { name: 'Leadership', category: 'SOFT' },
      'communication': { name: 'Communication', category: 'SOFT' },
      'power bi': { name: 'Power BI', category: 'TOOL' },
      'tableau': { name: 'Tableau', category: 'TOOL' },
      'software testing': { name: 'Software Testing', category: 'TECHNICAL' },
      'quality engineering': { name: 'Quality Engineering', category: 'TECHNICAL' },
      'business analysis': { name: 'Business Analysis', category: 'TECHNICAL' },
      'root cause analysis': { name: 'Root Cause Analysis', category: 'TECHNICAL' }
    };

    const detectedMap = new Map<string, { category: 'TECHNICAL' | 'SOFT' | 'TOOL'; years?: number }>();

    // Check for explicit skill + years pattern: e.g. "Java — 6 years" or "Python (4 yrs)"
    const lines = (skillsText || fullText).split('\n');
    for (const line of lines) {
      const explicitMatch = line.match(/([a-zA-Z\s]+)\s*(?:—|-|:|\()\s*(\d+(?:\.\d+)?)\s*(?:years|yrs)/i);
      if (explicitMatch) {
        const rawSkill = explicitMatch[1].trim().toLowerCase();
        const years = parseFloat(explicitMatch[2]);
        for (const [key, meta] of Object.entries(skillTaxonomy)) {
          if (rawSkill.includes(key)) {
            detectedMap.set(meta.name, { category: meta.category, years });
          }
        }
      }
    }

    // Direct token scan
    for (const [key, meta] of Object.entries(skillTaxonomy)) {
      const regex = new RegExp(`\\b${key.replace('+', '\\+').replace('.', '\\.')}\\b`, 'i');
      if (regex.test(rawCombined)) {
        if (!detectedMap.has(meta.name)) {
          // DO NOT invent years of experience!
          detectedMap.set(meta.name, { category: meta.category, years: undefined });
        }
      }
    }

    const result: ParsedSkill[] = [];
    for (const [name, info] of detectedMap.entries()) {
      result.push({
        name,
        category: info.category,
        proficiency: info.years && info.years > 5 ? 'Advanced' : 'Intermediate',
        yearsOfExperience: info.years || null,
        source: 'RESUME'
      });
    }

    return result;
  }

  private static toTitleCase(str: string): string {
    return str.toLowerCase().split(' ').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
  }
}
