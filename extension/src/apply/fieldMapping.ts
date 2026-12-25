/**
 * Pure field-mapping logic for assisted apply (unit-tested, no chrome/DOM
 * globals beyond plain descriptor objects). Given a form field's visible
 * signals, decide which apply-packet value belongs in it — or none.
 * Never maps password/captcha/OTP fields; candidate submits themselves.
 */
export interface ApplyPacketLike {
  fullName?: string; firstName?: string; lastName?: string;
  email?: string; phone?: string; location?: string; city?: string;
  state?: string; country?: string; postalCode?: string;
  linkedinUrl?: string; githubUrl?: string; portfolioUrl?: string;
  headline?: string; summary?: string; currentTitle?: string;
  currentCompany?: string; yearsExperience?: string; skills?: string;
  noticePeriod?: string;
}

export interface FieldDescriptor {
  /** label text + aria-label + placeholder, lowercased by caller or here */
  label?: string;
  name?: string;
  id?: string;
  autocomplete?: string;
  type?: string;
  /** data-automation-id (Workday) etc. */
  automationId?: string;
}

type PacketKey = keyof ApplyPacketLike;

const BLOCKED = /(password|passwd|captcha|otp|one[- ]?time|verification code|security code|pin code|ssn|social security|aadhaar|pan card)/;

/** Exact known ATS field ids/names (Greenhouse, Lever, SmartRecruiters). */
const EXACT: Record<string, PacketKey> = {
  first_name: 'firstName', firstname: 'firstName', 'candidate[first_name]': 'firstName',
  last_name: 'lastName', lastname: 'lastName', 'candidate[last_name]': 'lastName',
  name: 'fullName', full_name: 'fullName', fullname: 'fullName', 'candidate[name]': 'fullName',
  email: 'email', 'candidate[email]': 'email',
  phone: 'phone', 'candidate[phone]': 'phone', mobile: 'phone',
  location: 'location', 'candidate[location]': 'location',
  city: 'city', state: 'state', country: 'country',
  postal_code: 'postalCode', zip: 'postalCode', zipcode: 'postalCode',
  linkedin: 'linkedinUrl', linkedin_url: 'linkedinUrl', 'urls[linkedin]': 'linkedinUrl',
  github: 'githubUrl', github_url: 'githubUrl', 'urls[github]': 'githubUrl',
  portfolio: 'portfolioUrl', website: 'portfolioUrl', 'urls[portfolio]': 'portfolioUrl',
  current_title: 'currentTitle', job_title: 'currentTitle',
  current_company: 'currentCompany', company: 'currentCompany', org: 'currentCompany',
  summary: 'summary', cover_letter: 'summary', comments: 'summary'
};

/** Workday data-automation-id values. */
const AUTOMATION: Record<string, PacketKey> = {
  legalNameSection_firstName: 'firstName',
  legalNameSection_lastName: 'lastName',
  email: 'email',
  phoneNumber: 'phone',
  addressSection_city: 'city',
  addressSection_countryRegion: 'state',
  addressSection_postalCode: 'postalCode',
  linkedinQuestion: 'linkedinUrl'
};

const AUTOCOMPLETE: Record<string, PacketKey> = {
  'given-name': 'firstName', 'family-name': 'lastName', name: 'fullName',
  email: 'email', tel: 'phone', 'tel-national': 'phone',
  'address-level2': 'city', 'address-level1': 'state',
  country: 'country', 'country-name': 'country', 'postal-code': 'postalCode',
  'organization-title': 'currentTitle', organization: 'currentCompany', url: 'portfolioUrl'
};

/** Ordered label patterns — first match wins, specific before generic. */
const LABEL_RULES: [RegExp, PacketKey][] = [
  [/first name|given name/, 'firstName'],
  [/last name|family name|surname/, 'lastName'],
  [/linkedin/, 'linkedinUrl'],
  [/github/, 'githubUrl'],
  [/portfolio|personal website|website url/, 'portfolioUrl'],
  [/e-?mail/, 'email'],
  [/phone|mobile|contact number|whatsapp/, 'phone'],
  [/current (job )?title|present title|designation/, 'currentTitle'],
  [/current (company|employer|organization|organisation)|present company/, 'currentCompany'],
  [/years? of (total )?experience|total experience|experience \(years\)/, 'yearsExperience'],
  [/notice period/, 'noticePeriod'],
  [/key skills|skills/, 'skills'],
  [/cover letter|why (do you|are you)|summary|about yourself|additional information/, 'summary'],
  [/postal|zip ?code|pin ?code/, 'postalCode'],
  [/\bcity\b/, 'city'],
  [/\bstate\b|province/, 'state'],
  [/\bcountry\b/, 'country'],
  [/current location|location|address/, 'location'],
  [/full name|your name|^name\b|candidate name/, 'fullName']
];

export function packetKeyForField(field: FieldDescriptor): PacketKey | null {
  const type = (field.type || '').toLowerCase();
  if (['password', 'hidden', 'file', 'submit', 'button', 'checkbox', 'radio'].includes(type)) return null;

  const haystack = [field.label, field.name, field.id, field.automationId]
    .filter(Boolean).join(' ').toLowerCase();
  if (BLOCKED.test(haystack)) return null;

  if (field.automationId && AUTOMATION[field.automationId]) return AUTOMATION[field.automationId];

  const nameKey = (field.name || field.id || '').trim().toLowerCase();
  if (nameKey && EXACT[nameKey]) return EXACT[nameKey];

  const ac = (field.autocomplete || '').trim().toLowerCase();
  if (ac && AUTOCOMPLETE[ac]) return AUTOCOMPLETE[ac];

  const label = (field.label || '').toLowerCase();
  for (const [pattern, key] of LABEL_RULES) {
    if (pattern.test(label)) return key;
  }
  // Fall back to name/id words (e.g. candidate_linkedin_url)
  const nameWords = nameKey.replace(/[_[\]-]+/g, ' ');
  for (const [pattern, key] of LABEL_RULES) {
    if (pattern.test(nameWords)) return key;
  }
  return null;
}

export function valueForField(field: FieldDescriptor, packet: ApplyPacketLike): string {
  const key = packetKeyForField(field);
  if (!key) return '';
  return (packet[key] || '').trim();
}
