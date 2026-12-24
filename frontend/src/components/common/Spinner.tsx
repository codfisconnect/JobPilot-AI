import React from 'react';
import { Loader2 } from 'lucide-react';

export interface SpinnerProps {
  /** Icon size in px. Default 20. */
  size?: number;
  /** Simple text shown next to the spinner, e.g. "Loading jobs..." */
  label?: string;
  className?: string;
}

/**
 * Shared loading indicator. The icon always rotates (see .animate-spin
 * in global.css; pulses instead under prefers-reduced-motion) so users
 * can clearly see the page is loading — never a static sign.
 */
export const Spinner: React.FC<SpinnerProps> = ({ size = 20, label, className = '' }) => (
  <span className={`loading-row ${className}`} role="status" aria-live="polite" aria-label={label || 'Loading'}>
    <Loader2 size={size} className="animate-spin" aria-hidden="true" />
    {label && <span>{label}</span>}
  </span>
);

export default Spinner;
