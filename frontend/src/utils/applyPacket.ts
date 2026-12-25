/** Assisted 1-click apply: candidate's own details packet (from backend). */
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
  resume: { id: string; fileName: string; mimeType: string; downloadPath: string } | null;
  missing: string[];
}

export interface ChecklistItem {
  label: string;
  ready: boolean;
  value?: string;
}

/** Simple checklist shown before opening the company page. */
export function buildChecklist(packet: ApplyPacket | null): ChecklistItem[] {
  if (!packet) return [];
  return [
    { label: 'Name', ready: !!packet.fullName, value: packet.fullName },
    { label: 'Email', ready: !!packet.email, value: packet.email },
    { label: 'Phone', ready: !!packet.phone, value: packet.phone },
    { label: 'Resume', ready: !!packet.resume, value: packet.resume?.fileName },
    { label: 'LinkedIn', ready: !!packet.linkedinUrl, value: packet.linkedinUrl },
    { label: 'Location', ready: !!packet.location, value: packet.location }
  ];
}

/** Copy buttons for mobile (no extension on phones). */
export function copyFields(packet: ApplyPacket | null): { label: string; value: string }[] {
  if (!packet) return [];
  return [
    { label: 'Copy name', value: packet.fullName },
    { label: 'Copy email', value: packet.email },
    { label: 'Copy phone', value: packet.phone },
    { label: 'Copy LinkedIn', value: packet.linkedinUrl }
  ].filter(f => f.value);
}

export async function copyText(value: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(value);
    return true;
  } catch {
    return false;
  }
}
