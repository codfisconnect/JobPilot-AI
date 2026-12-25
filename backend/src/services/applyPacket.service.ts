/**
 * Assisted-apply packet: the candidate's OWN details, shaped for filling a
 * company application form. Built only from the signed-in candidate's
 * profile (never another candidate's), contains no password/secret, and is
 * served to the web session or to the scoped extension token
 * (extension:apply:packet). The candidate always reviews and submits the
 * company form themselves — Pilot Mama never auto-submits.
 */
export interface ApplyPacket {
  fullName: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  location: string;
  city: string;
  state: string;
  country: string;
  postalCode: string;
  linkedinUrl: string;
  githubUrl: string;
  portfolioUrl: string;
  headline: string;
  summary: string;
  currentTitle: string;
  currentCompany: string;
  yearsExperience: string;
  skills: string;
  noticePeriod: string;
  resume: {
    id: string;
    fileName: string;
    mimeType: string;
    /** Authenticated download path (session or extension apply scope). */
    downloadPath: string;
  } | null;
  /** Simple labels of important details still missing, for the checklist UI. */
  missing: string[];
}

const clean = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

function totalYears(experiences: any[]): string {
  let months = 0;
  for (const e of experiences || []) {
    const start = e?.startDate ? new Date(e.startDate).getTime() : NaN;
    const end = e?.isCurrent || !e?.endDate ? Date.now() : new Date(e.endDate).getTime();
    if (Number.isFinite(start) && Number.isFinite(end) && end > start) {
      months += (end - start) / (1000 * 60 * 60 * 24 * 30.44);
    }
  }
  if (months <= 0) return '';
  const years = Math.round((months / 12) * 10) / 10;
  return Number.isInteger(years) ? String(years) : years.toFixed(1);
}

export function buildApplyPacket(profile: any): ApplyPacket {
  const fullName = clean(profile?.fullName);
  const parts = fullName.split(/\s+/).filter(Boolean);
  const experiences: any[] = Array.isArray(profile?.experiences) ? profile.experiences : [];
  const current = experiences.find(e => e?.isCurrent) || experiences[0] || {};
  const skills = (Array.isArray(profile?.skills) ? profile.skills : [])
    .map((s: any) => clean(s?.skill?.name ?? s?.name))
    .filter(Boolean)
    .join(', ');
  const resumes: any[] = (Array.isArray(profile?.resumes) ? profile.resumes : [])
    .filter((r: any) => r && r.status !== 'ARCHIVED');
  const resumeRow = resumes.find((r: any) => r.isMaster) || resumes[0] || null;

  const packet: ApplyPacket = {
    fullName,
    firstName: parts[0] || '',
    lastName: parts.slice(1).join(' '),
    email: clean(profile?.email),
    phone: clean(profile?.phone),
    location: clean(profile?.location) ||
      [clean(profile?.city), clean(profile?.stateProvince), clean(profile?.country)]
        .filter(Boolean).join(', '),
    city: clean(profile?.city),
    state: clean(profile?.stateProvince),
    country: clean(profile?.country),
    postalCode: clean(profile?.postalCode),
    linkedinUrl: clean(profile?.linkedinUrl),
    githubUrl: clean(profile?.githubUrl),
    portfolioUrl: clean(profile?.portfolioUrl),
    headline: clean(profile?.headline),
    summary: clean(profile?.summary) || clean(profile?.bio),
    currentTitle: clean(current?.jobTitle),
    currentCompany: clean(current?.company),
    yearsExperience: totalYears(experiences),
    skills,
    noticePeriod: clean(profile?.preferences?.noticePeriod),
    resume: resumeRow
      ? {
          id: String(resumeRow.id),
          fileName: clean(resumeRow.originalFileName) || 'resume.pdf',
          mimeType: clean(resumeRow.mimeType) || 'application/pdf',
          downloadPath: `/resumes/${resumeRow.id}/download`
        }
      : null,
    missing: []
  };

  if (!packet.fullName) packet.missing.push('Name');
  if (!packet.email) packet.missing.push('Email');
  if (!packet.phone) packet.missing.push('Phone');
  if (!packet.resume) packet.missing.push('Resume');
  if (!packet.linkedinUrl) packet.missing.push('LinkedIn');
  return packet;
}
