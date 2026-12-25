import React, { useEffect, useState } from 'react';
import { Modal } from '../common/Modal';
import { Button } from '../common/Button';
import { apiClient } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { useApp } from '../../context/AppContext';
import {
  ExternalLink,
  Mail,
  CheckCircle2,
  AlertTriangle,
  Clock,
  Loader2
} from 'lucide-react';
import { ApplyPacket, buildChecklist, copyFields, copyText } from '../../utils/applyPacket';
import './JobApplyModals.css';

interface ExternalApplyModalProps {
  job: any;
  isOpen: boolean;
  onClose: () => void;
  onConfirmApplied?: (application: any) => void;
}

export const ExternalApplyModal: React.FC<ExternalApplyModalProps> = ({
  job,
  isOpen,
  onClose,
  onConfirmApplied
}) => {
  const { user } = useAuth();
  const { activeCandidate, showToast } = useApp();

  const [step, setStep] = useState<'redirect' | 'confirmation' | 'done'>('redirect');
  const [emailSent, setEmailSent] = useState<boolean>(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [confirmedStatus, setConfirmedStatus] = useState<string>('');
  const [packet, setPacket] = useState<ApplyPacket | null>(null);
  const [packetLoading, setPacketLoading] = useState(false);
  const [copiedLabel, setCopiedLabel] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setStep('redirect');
    setPacketLoading(true);
    apiClient.getApplyPacket()
      .then((data: any) => setPacket(data as ApplyPacket))
      .catch(() => setPacket(null))
      .finally(() => setPacketLoading(false));
  }, [isOpen, job?.id]);

  if (!isOpen || !job) return null;

  const companyName = job.company?.name || job.company || 'Employer';
  // Server-derived external URL; never fall back to an unrelated company.
  const targetUrl: string | null = job.externalApplyUrl || job.applicationUrl || job.sourceUrl || job.company?.careersUrl || null;

  const handleSendToEmail = async () => {
    try {
      setIsSubmitting(true);
      await apiClient.trackExternal({ jobId: job.id, action: 'REQUEST_EMAIL' });
      setEmailSent(true);
      if (showToast) {
        showToast('Job details sent to your registered email!');
      }
    } catch (err: any) {
      if (showToast) {
        showToast(err.message || 'Could not send email');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleProceedToWebsite = async () => {
    if (!targetUrl) {
      if (showToast) showToast('No application link is available for this job yet.');
      return;
    }
    // Record viewed/clicked in the Prisma tracker (fire-and-forget so the
    // external tab still opens immediately).
    apiClient.trackExternal({ jobId: job.id, action: 'CLICKED_LINK' }).catch(() => {});
    window.open(targetUrl, '_blank', 'noopener,noreferrer');
    setStep('confirmation');
  };

  const handleConfirmApplication = async (didApply: boolean) => {
    try {
      setIsSubmitting(true);
      const app = await apiClient.trackExternal({
        jobId: job.id,
        action: didApply ? 'CONFIRMED_APPLIED' : 'APPLY_LATER'
      });

      setConfirmedStatus(didApply ? 'Applied (self-reported)' : 'Saved for Later');
      setStep('done');

      if (showToast) {
        showToast(
          didApply ? 'Marked as Applied! Tracked in your applications.' : 'Saved in your applications pipeline.'
        );
      }

      if (onConfirmApplied) {
        onConfirmApplied(app);
      }
    } catch (err: any) {
      if (showToast) {
        showToast(err.message || 'Error updating status');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Apply on company site" maxWidth="md">
      <div className="external-apply-container">
        {step === 'redirect' && (
          <div className="ext-step-redirect">
            <div className="ext-icon-row">
              <div className="ext-icon-circle">
                <ExternalLink size={26} />
              </div>
            </div>

            <h3 className="ext-main-title">Your details are ready</h3>

            <p className="ext-main-desc">
              Applying for <strong>{job.title || job.role}</strong> at{' '}
              <strong>{companyName}</strong>. Company page will open. On computer,
              Pilot Mama extension can fill your details. Please check and submit yourself.
            </p>

            {packetLoading ? (
              <p className="ext-main-desc"><Loader2 size={16} className="animate-spin" /> Getting your details...</p>
            ) : packet ? (
              <>
                <ul className="apply-checklist">
                  {buildChecklist(packet).map(item => (
                    <li key={item.label} className={item.ready ? 'ready' : 'missing'}>
                      {item.ready ? <CheckCircle2 size={16} /> : <AlertTriangle size={16} />}
                      <span>{item.label}{item.ready ? ' ready' : ' missing'}</span>
                    </li>
                  ))}
                </ul>
                <div className="apply-copy-row">
                  {copyFields(packet).map(f => (
                    <button
                      key={f.label}
                      type="button"
                      className="apply-copy-btn"
                      onClick={async () => {
                        if (await copyText(f.value)) setCopiedLabel(f.label);
                      }}
                    >
                      {copiedLabel === f.label ? 'Copied' : f.label}
                    </button>
                  ))}
                  {packet.resume && (
                    <button
                      type="button"
                      className="apply-copy-btn"
                      onClick={() => apiClient.downloadResumeFile(packet.resume!.id, packet.resume!.fileName)
                        .catch(() => showToast && showToast('Could not download resume'))}
                    >
                      Download resume
                    </button>
                  )}
                </div>
                <p className="ext-main-desc apply-mobile-note">
                  On mobile: copy details above, download resume, then paste on company page.
                </p>
              </>
            ) : (
              <p className="ext-main-desc">Add your profile and resume in Pilot Mama for faster apply.</p>
            )}

            <div className="ext-actions-row">
              <Button
                variant="outline"
                onClick={handleSendToEmail}
                disabled={isSubmitting || emailSent || !targetUrl}
                icon={<Mail size={16} />}
              >
                {emailSent ? 'Job Sent to Email' : 'Get Job on Email'}
              </Button>

              <Button
                variant="primary"
                onClick={handleProceedToWebsite}
                disabled={isSubmitting || !targetUrl}
                icon={<ExternalLink size={16} />}
              >
                Open company page
              </Button>
            </div>
          </div>
        )}

        {step === 'confirmation' && (
          <div className="ext-step-confirmation">
            <div className="ext-icon-circle waiting">
              <Clock size={28} />
            </div>

            <h3 className="ext-main-title">Did you complete your application?</h3>
            <p className="ext-main-desc">
              We opened <strong>{companyName}</strong>'s career portal in a new browser tab. Let Pilot Mama know your status to keep your tracker accurate.
            </p>

            <div className="ext-confirm-buttons">
              <Button
                variant="primary"
                onClick={() => handleConfirmApplication(true)}
                disabled={isSubmitting}
                icon={<CheckCircle2 size={16} />}
              >
                Yes, I Applied
              </Button>

              <Button
                variant="outline"
                onClick={() => handleConfirmApplication(false)}
                disabled={isSubmitting}
              >
                Apply Later
              </Button>
            </div>
          </div>
        )}

        {step === 'done' && (
          <div className="ext-step-done">
            <div className="ext-icon-circle done">
              <CheckCircle2 size={36} />
            </div>

            <h3 className="ext-main-title">Status Updated</h3>
            <p className="ext-main-desc">
              This job has been logged as <strong>{confirmedStatus}</strong> in your Application Tracker.
            </p>

            <div className="ext-actions-center">
              <Button variant="primary" onClick={onClose}>
                Done
              </Button>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
};
