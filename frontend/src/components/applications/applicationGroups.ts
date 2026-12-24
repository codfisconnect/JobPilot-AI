import { ApplicationStatus } from '../../types/applications';

/** Simple groups a candidate understands. One chip = one group. */
export type ApplicationGroup =
  | 'ALL'
  | 'APPLIED'
  | 'SHORTLISTED'
  | 'INTERVIEW'
  | 'OFFER'
  | 'SAVED_VIEWED'
  | 'CLOSED';

export const APPLICATION_GROUPS: { value: ApplicationGroup; label: string }[] = [
  { value: 'ALL', label: 'All' },
  { value: 'APPLIED', label: 'Applied' },
  { value: 'SHORTLISTED', label: 'Shortlisted' },
  { value: 'INTERVIEW', label: 'Interview' },
  { value: 'OFFER', label: 'Offer' },
  { value: 'SAVED_VIEWED', label: 'Saved / Viewed' },
  { value: 'CLOSED', label: 'Closed' }
];

const GROUP_STATUSES: Record<Exclude<ApplicationGroup, 'ALL'>, ApplicationStatus[]> = {
  APPLIED: ['APPLIED'],
  SHORTLISTED: ['SHORTLISTED'],
  INTERVIEW: ['ASSESSMENT', 'HR_SCREEN', 'TECHNICAL', 'FINAL_ROUND'],
  OFFER: ['OFFER', 'HIRED'],
  SAVED_VIEWED: ['VIEWED', 'SAVED', 'READY_TO_APPLY'],
  CLOSED: ['REJECTED', 'WITHDRAWN']
};

export function matchesGroup(status: ApplicationStatus, group: ApplicationGroup): boolean {
  if (group === 'ALL') return true;
  return GROUP_STATUSES[group].includes(status);
}

/** One clear line: what is happening and what to do next. */
export function nextStepFor(status: ApplicationStatus, isExternal: boolean): string {
  switch (status) {
    case 'VIEWED':
      return 'You saw this job. Apply if it fits you.';
    case 'SAVED':
    case 'READY_TO_APPLY':
      return isExternal
        ? 'Not applied yet. Apply on the company site.'
        : 'Not applied yet. Apply now.';
    case 'APPLIED':
      return isExternal
        ? 'Waiting for company reply. Got a reply? Update status.'
        : 'Waiting for company reply.';
    case 'SHORTLISTED':
      return 'Good news — company shortlisted you. Be ready for a call.';
    case 'ASSESSMENT':
      return 'Complete the test / assessment from the company.';
    case 'HR_SCREEN':
      return 'Prepare for the HR call.';
    case 'TECHNICAL':
      return 'Prepare for the technical interview.';
    case 'FINAL_ROUND':
      return 'Final round. Prepare well.';
    case 'OFFER':
      return 'You got an offer. Check the details before you accept.';
    case 'HIRED':
      return 'You are hired. Congratulations!';
    case 'REJECTED':
      return 'Company closed this. Keep applying to similar jobs.';
    case 'WITHDRAWN':
      return 'You withdrew this application.';
    default:
      return 'Update status when something changes.';
  }
}
