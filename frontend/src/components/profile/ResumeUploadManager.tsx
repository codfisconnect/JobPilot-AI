import React, { useState, useRef } from 'react';
import { useAuth } from '../../context/AuthContext';
import { Card } from '../common/Card';
import { Button } from '../common/Button';
import { Badge } from '../common/Badge';
import { apiClient } from '../../api/client';
import {
  UploadCloud,
  FileText,
  CheckCircle,
  AlertCircle,
  Loader2,
  Trash2,
  Eye,
  Plus,
  Briefcase,
  GraduationCap,
  FolderGit2,
  Sparkles,
  Edit2,
  ChevronDown,
  ChevronUp,
  X
} from 'lucide-react';
import './ResumeUploadManager.css';
import { LocationInput } from '../common/LocationInput';


// Render parsed description text: bullet lines become a real bullet list,
// other lines stay paragraphs (parser preserves "• item" lines).
export const renderDescriptionBlocks = (text?: string) => {
  if (!text) return null;
  const lines = text.split('\n').map(l => l.trim()).filter(Boolean);
  const blocks: React.ReactNode[] = [];
  let bullets: string[] = [];
  const flush = (key: string) => {
    if (bullets.length) {
      blocks.push(
        <ul key={key} className="review-bullets-list">
          {bullets.map((b, i) => <li key={i}>{b}</li>)}
        </ul>
      );
      bullets = [];
    }
  };
  lines.forEach((line, i) => {
    const m = line.match(/^[•▪▸◦·*\-–—]\s+(.*)$/);
    if (m) bullets.push(m[1]);
    else { flush(`b-${i}`); blocks.push(<p key={`p-${i}`} className="review-description-para">{line}</p>); }
  });
  flush('b-end');
  return <div className="review-description">{blocks}</div>;
};

// Plain-language versions of parser review reasons.
export const simpleReviewReason = (reason: string): string => {
  const r = reason.toLowerCase();
  if (r.includes('company')) return 'We could not find the company name for one job. Please add it.';
  if (r.includes('location')) return 'We could not find your location. Please add it.';
  if (r.includes('project') && r.includes('description')) return 'Some project details look short. Please check them.';
  if (r.includes('experience') || r.includes('job')) return 'Please check your job details.';
  if (r.includes('education')) return 'Please check your education details.';
  if (r.includes('skill')) return 'Please check your skills.';
  if (r.includes('name')) return 'Please check your name.';
  if (r.includes('email') || r.includes('phone') || r.includes('contact')) return 'Please check your contact details.';
  return 'Please check these details.';
};

interface ResumeUploadManagerProps {
  onProfileUpdated?: () => void;
}

export const ResumeUploadManager: React.FC<ResumeUploadManagerProps> = ({ onProfileUpdated }) => {
  const [resumes, setResumes] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [parsingId, setParsingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reviewModalData, setReviewModalData] = useState<{
    resumeId: string;
    parsed: any;
  } | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [versionTitle, setVersionTitle] = useState('');
  const [creatingVersionForId, setCreatingVersionForId] = useState<string | null>(null);
  const [replacingResumeId, setReplacingResumeId] = useState<string | null>(null);
  const [editingExpIndex, setEditingExpIndex] = useState<number | null>(null);
  const [editingProjectIndex, setEditingProjectIndex] = useState<number | null>(null);
  const [editingEducationIndex, setEditingEducationIndex] = useState<number | null>(null);
  const [expandedExpIndex, setExpandedExpIndex] = useState<number | null>(0);
  const [newSkillInput, setNewSkillInput] = useState('');
  const [activeMetricTab, setActiveMetricTab] = useState<string | null>(null);
  const [hasUserEdited, setHasUserEdited] = useState<{ [key: string]: boolean }>({});
  const [activeReviewStep, setActiveReviewStep] = useState<number>(0);
  const [warningDismissed, setWarningDismissed] = useState(false);
  const { isAuthenticated, isLoading: isAuthLoading } = useAuth();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const wizardNavRef = useRef<HTMLDivElement>(null);

  // Keep the active step tab visible in the horizontal tab bar
  React.useEffect(() => {
    wizardNavRef.current
      ?.querySelector('.wizard-step-btn.active')
      ?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [activeReviewStep, reviewModalData]);
  const replaceFileInputRef = useRef<HTMLInputElement>(null);

  // Load existing resumes when auth bootstrap completes
  React.useEffect(() => {
    if (!isAuthLoading && isAuthenticated) {
      loadResumes();
    }
  }, [isAuthLoading, isAuthenticated]);

  const loadResumes = async () => {
    if (isAuthLoading) return;
    try {
      setLoading(true);
      setError(null);
      const list = await apiClient.listResumes();
      setResumes(list || []);
    } catch (err: any) {
      console.warn('Could not fetch v1 resumes:', err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleFileUpload = async (file: File) => {
    if (!file) return;
    try {
      setUploading(true);
      setError(null);
      const uploaded = await apiClient.uploadResume(file, file.name);
      await loadResumes();
      // Proactively trigger parse review
      await handleParse(uploaded.id);
    } catch (err: any) {
      setError(err.message || 'Could not upload this resume. Try again.');
    } finally {
      setUploading(false);
    }
  };

  const handleReplacementUpload = async (file: File) => {
    if (!file || !replacingResumeId) return;
    try {
      setUploading(true);
      setError(null);
      await apiClient.replaceResumeFile(replacingResumeId, file);
      const currentTargetId = replacingResumeId;
      setReplacingResumeId(null);
      await loadResumes();
      // Automatically proceed to parse the fresh replacement
      await handleParse(currentTargetId);
    } catch (err: any) {
      setError(err.message || 'Could not upload this resume. Try again.');
    } finally {
      setUploading(false);
    }
  };

  const handleParse = async (resumeId: string) => {
    try {
      setParsingId(resumeId);
      setError(null);
      const parsedResult = await apiClient.parseResume(resumeId);
      setReviewModalData({ resumeId, parsed: parsedResult });
      setHasUserEdited({});
      setActiveReviewStep(0);
      setWarningDismissed(false);
      await loadResumes();
    } catch (err: any) {
      if (err.code === 'RESUME_FILE_MISSING' || (err.message && err.message.toLowerCase().includes('storage file not found'))) {
        setError('Resume file is missing. Upload it again below.');
        await loadResumes();
      } else {
        setError(err.message || 'Could not read this resume. Try again.');
      }
    } finally {
      setParsingId(null);
    }
  };

  const handleConfirmReview = async () => {
    if (!reviewModalData) return;
    
    // Validation before saving to Master Profile
    const parsed = reviewModalData.parsed;
    if (parsed.projects && parsed.projects.length > 0) {
      const invalidProjects = parsed.projects.filter((p: any) => !p.name || p.name.trim().length === 0);
      if (invalidProjects.length > 0) {
        setError('Every project needs a name before saving.');
        return;
      }
    }
    if (parsed.education && parsed.education.length > 0) {
      const invalidEdu = parsed.education.filter((e: any) => !e.degree || !e.institution);
      if (invalidEdu.length > 0) {
        setError('Education needs both degree and school/college name.');
        return;
      }
    }

    try {
      setLoading(true);
      setError(null);
      await apiClient.confirmParsedResume(reviewModalData.resumeId, {
        ...reviewModalData.parsed,
        setAsMaster: true
      });
      setReviewModalData(null);
      await loadResumes();
      if (onProfileUpdated) onProfileUpdated();
    } catch (err: any) {
      setError(err.message || 'Could not save. Try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleCreateVersion = async (resumeId: string) => {
    try {
      setLoading(true);
      await apiClient.createResumeVersion(resumeId, versionTitle || 'Saved copy');
      setVersionTitle('');
      setCreatingVersionForId(null);
      await loadResumes();
    } catch (err: any) {
      setError(err.message || 'Could not save a copy. Try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleArchiveResume = async (resumeId: string) => {
    if (!confirm('Archive this resume? Saved copies stay safe.')) return;
    try {
      setLoading(true);
      await apiClient.deleteResume(resumeId, false);
      await loadResumes();
      if (onProfileUpdated) onProfileUpdated();
    } catch (err: any) {
      setError(err.message || 'Could not archive. Try again.');
    } finally {
      setLoading(false);
    }
  };

  const handlePermanentDeleteResume = async (resumeId: string) => {
    if (!confirm('Delete this resume and its file? This cannot be undone.')) return;
    try {
      setLoading(true);
      await apiClient.deleteResume(resumeId, true);
      await loadResumes();
      if (onProfileUpdated) onProfileUpdated();
    } catch (err: any) {
      setError(err.message || 'Could not delete. Try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleSetPreferred = async (resumeId: string) => {
    try {
      setLoading(true);
      await apiClient.setPreferredResume(resumeId);
      await loadResumes();
      if (onProfileUpdated) onProfileUpdated();
    } catch (err: any) {
      setError(err.message || 'Could not set main resume. Try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleDownloadResume = (resumeId: string) => {
    window.open(`${apiClient.getApiUrl()}/resumes/${resumeId}/download`, '_blank');
  };

  // Experience manipulation helpers
  const handleAddExperience = () => {
    if (!reviewModalData) return;
    const newExp = {
      jobTitle: '',
      company: '',
      duration: '',
      startDate: '',
      endDate: '',
      isCurrent: false,
      location: '',
      responsibilities: []
    };
    const updated = [...(reviewModalData.parsed.experience || []), newExp];
    setReviewModalData({
      ...reviewModalData,
      parsed: { ...reviewModalData.parsed, experience: updated }
    });
    setEditingExpIndex(updated.length - 1);
  };

  const handleRemoveExperience = (index: number) => {
    if (!reviewModalData) return;
    const updated = (reviewModalData.parsed.experience || []).filter((_: any, i: number) => i !== index);
    setReviewModalData({
      ...reviewModalData,
      parsed: { ...reviewModalData.parsed, experience: updated }
    });
    if (editingExpIndex === index) setEditingExpIndex(null);
  };

  const handleAddProject = () => {
    if (!reviewModalData) return;
    const newProj = {
      name: '',
      description: '',
      role: 'Contributor',
      technologies: []
    };
    const updated = [...(reviewModalData.parsed.projects || []), newProj];
    setReviewModalData({
      ...reviewModalData,
      parsed: { ...reviewModalData.parsed, projects: updated }
    });
    setEditingProjectIndex(updated.length - 1);
  };

  const handleRemoveProject = (index: number) => {
    if (!reviewModalData) return;
    const updated = (reviewModalData.parsed.projects || []).filter((_: any, i: number) => i !== index);
    setReviewModalData({
      ...reviewModalData,
      parsed: { ...reviewModalData.parsed, projects: updated }
    });
    if (editingProjectIndex === index) setEditingProjectIndex(null);
  };

  const handleAddEducation = () => {
    if (!reviewModalData) return;
    const newEdu = {
      degree: '',
      institution: '',
      fieldOfStudy: '',
      location: '',
      endDate: ''
    };
    const updated = [...(reviewModalData.parsed.education || []), newEdu];
    setReviewModalData({
      ...reviewModalData,
      parsed: { ...reviewModalData.parsed, education: updated }
    });
    setEditingEducationIndex(updated.length - 1);
  };

  const handleRemoveEducation = (index: number) => {
    if (!reviewModalData) return;
    const updated = (reviewModalData.parsed.education || []).filter((_: any, i: number) => i !== index);
    setReviewModalData({
      ...reviewModalData,
      parsed: { ...reviewModalData.parsed, education: updated }
    });
    if (editingEducationIndex === index) setEditingEducationIndex(null);
  };

  const handleAddSkill = () => {
    if (!newSkillInput.trim() || !reviewModalData) return;
    const skillName = newSkillInput.trim();
    const existing = reviewModalData.parsed.skills || [];
    if (!existing.some((s: any) => s.name.toLowerCase() === skillName.toLowerCase())) {
      const updated = [...existing, { name: skillName, category: 'TECHNICAL', source: 'RESUME' }];
      setReviewModalData({
        ...reviewModalData,
        parsed: { ...reviewModalData.parsed, skills: updated }
      });
    }
    setNewSkillInput('');
  };

  const handleRemoveSkill = (skillName: string) => {
    if (!reviewModalData) return;
    const updated = (reviewModalData.parsed.skills || []).filter((s: any) => s.name !== skillName);
    setReviewModalData({
      ...reviewModalData,
      parsed: { ...reviewModalData.parsed, skills: updated }
    });
  };

  return (
    <Card className="resume-manager-card">
      <div className="resume-manager-header">
        <div>
          <h3 className="resume-manager-title">
            <UploadCloud size={18} /> Resume
          </h3>
          <p className="resume-manager-subtitle">
            Upload a PDF or DOCX. Check the details before saving.
          </p>
        </div>
      </div>

      {error && (
        <div className="resume-manager-error">
          <AlertCircle size={16} />
          <span>{error}</span>
        </div>
      )}

      {/* Upload Drag & Drop Zone */}
      <div
        className={`resume-drop-zone ${isDragging ? 'dragging' : ''}`}
        onDragOver={e => { e.preventDefault(); setIsDragging(true); }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={e => {
          e.preventDefault();
          setIsDragging(false);
          if (e.dataTransfer.files && e.dataTransfer.files[0]) {
            handleFileUpload(e.dataTransfer.files[0]);
          }
        }}
        onClick={() => fileInputRef.current?.click()}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept=".pdf,.docx,.txt"
          style={{ display: 'none' }}
          onChange={e => {
            if (e.target.files && e.target.files[0]) {
              handleFileUpload(e.target.files[0]);
            }
          }}
        />
        <input
          ref={replaceFileInputRef}
          type="file"
          accept=".pdf,.docx,.txt"
          style={{ display: 'none' }}
          onChange={e => {
            if (e.target.files && e.target.files[0]) {
              handleReplacementUpload(e.target.files[0]);
            }
          }}
        />
        {uploading ? (
          <div className="drop-zone-content">
            <Loader2 size={32} className="animate-spin text-primary" />
            <p className="font-semibold">Uploading resume...</p>
            <span className="text-xs text-muted">Please wait</span>
          </div>
        ) : (
          <div className="drop-zone-content">
            <UploadCloud size={28} className="text-primary" />
            <p className="font-semibold">Drag & drop your resume here, or <span className="browse-link">browse</span></p>
            <span className="text-xs text-muted">PDF or DOCX, max 10 MB.</span>
          </div>
        )}
      </div>

      {/* Resumes List */}
      <div className="resumes-list-section">
        <h4 className="resumes-list-heading">
          Your resumes ({resumes.filter(r => r.status !== 'FILE_MISSING' && r.status !== 'STORAGE_FAILED').length}
          {resumes.some(r => r.status === 'FILE_MISSING' || r.status === 'STORAGE_FAILED') ? `, ${resumes.filter(r => r.status === 'FILE_MISSING' || r.status === 'STORAGE_FAILED').length} needs re-upload` : ''})
        </h4>
        {resumes.length === 0 ? (
          <p className="resumes-empty-note">No resume yet. Upload one above.</p>
        ) : (
          <div className="resumes-grid">
            {resumes.map(r => (
              <div key={r.id} className="resume-item-card">
                <div className="resume-item-top">
                  <div className="resume-file-info">
                    <FileText size={18} className="text-primary" style={{ flexShrink: 0 }} />
                    <div className="resume-file-text">
                      <div className="resume-item-filename" title={r.title || r.originalFileName || 'Resume'}>{r.title || r.originalFileName || 'Resume'}</div>
                      <div className="resume-item-meta">
                        {r.fileSize ? `${Math.round(r.fileSize / 1024)} KB` : ''} • Uploaded {new Date(r.uploadedAt).toLocaleDateString()}
                      </div>
                    </div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    {r.isMaster && (
                      <Badge variant="emerald" size="sm">
                        ★ Main resume
                      </Badge>
                    )}
                    <Badge
                      variant={
                        r.status === 'PARSED'
                          ? 'emerald'
                          : r.status === 'PARSE_REVIEW_REQUIRED'
                          ? 'amber'
                          : r.status === 'FILE_MISSING' || r.status === 'STORAGE_FAILED'
                          ? 'rose'
                          : 'indigo'
                      }
                      size="sm"
                    >
                      {r.status === 'FILE_MISSING' ? 'File missing' : r.status === 'STORAGE_FAILED' ? 'Upload failed' : r.status === 'PARSED' ? 'Ready' : r.status === 'PARSE_REVIEW_REQUIRED' ? 'Check details' : r.status === 'UPLOADED' ? 'Uploaded' : r.status}
                    </Badge>
                  </div>
                </div>

                {/* Storage Recovery Notice if file is missing */}
                {(r.status === 'FILE_MISSING' || r.status === 'STORAGE_FAILED') && (
                  <div
                    style={{
                      background: 'rgba(239, 68, 68, 0.1)',
                      border: '1px solid rgba(239, 68, 68, 0.3)',
                      borderRadius: '8px',
                      padding: '10px 14px',
                      margin: '10px 0',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '12px',
                      fontSize: '0.875rem'
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <AlertCircle size={16} className="text-red" />
                      <span>File missing. Please upload it again.</span>
                    </div>
                    <Button
                      size="sm"
                      variant="primary"
                      icon={<UploadCloud size={14} />}
                      onClick={() => {
                        setReplacingResumeId(r.id);
                        replaceFileInputRef.current?.click();
                      }}
                    >
                      Upload again
                    </Button>
                  </div>
                )}

                {/* Resume Version Badges */}
                {r.versions && r.versions.length > 0 && (
                  <div className="resume-versions-row">
                    <span className="versions-label">Saved copies:</span>
                    {r.versions.map((v: any) => (
                      <Badge key={v.id} variant="neutral" size="sm">
                        v{v.versionNumber}: {v.title}
                      </Badge>
                    ))}
                  </div>
                )}

                <div className="resume-item-actions">
                  {!r.isMaster && r.status !== 'FILE_MISSING' && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => handleSetPreferred(r.id)}
                    >
                      Make main resume
                    </Button>
                  )}

                  {r.status !== 'FILE_MISSING' && (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => handleDownloadResume(r.id)}
                    >
                      Download
                    </Button>
                  )}

                  {r.status === 'FILE_MISSING' || r.status === 'STORAGE_FAILED' ? (
                    <Button
                      size="sm"
                      variant="primary"
                      icon={<UploadCloud size={14} />}
                      onClick={() => {
                        setReplacingResumeId(r.id);
                        replaceFileInputRef.current?.click();
                      }}
                    >
                      Upload again
                    </Button>
                  ) : (
                    <Button
                      size="sm"
                      variant="outline"
                      icon={parsingId === r.id ? <Loader2 size={14} className="animate-spin" /> : <Eye size={14} />}
                      disabled={parsingId === r.id}
                      onClick={() => handleParse(r.id)}
                    >
                      {r.status === 'PARSED' ? 'Check parsed details' : 'Check details'}
                    </Button>
                  )}

                  <Button
                    size="sm"
                    variant="ghost"
                    icon={<Plus size={14} />}
                    onClick={() => setCreatingVersionForId(r.id)}
                  >
                    Save a copy
                  </Button>

                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => handleArchiveResume(r.id)}
                  >
                    Archive
                  </Button>

                  <Button
                    size="sm"
                    variant="ghost"
                    icon={<Trash2 size={14} className="text-red" />}
                    onClick={() => handlePermanentDeleteResume(r.id)}
                  >
                    Delete
                  </Button>
                </div>

                {/* Inline Snapshot Creation Input */}
                {creatingVersionForId === r.id && (
                  <div className="version-creation-box">
                    <input
                      type="text"
                      placeholder="Name for this copy (e.g. Full Stack v1)"
                      value={versionTitle}
                      onChange={e => setVersionTitle(e.target.value)}
                    />
                    <div style={{ display: 'flex', gap: '6px' }}>
                      <Button size="sm" variant="primary" onClick={() => handleCreateVersion(r.id)}>
                        Save copy
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => setCreatingVersionForId(null)}>
                        Cancel
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Candidate Verification & Review Modal */}
      {reviewModalData && (
        <div className="review-modal-backdrop">
          <div className="review-modal-card">
            {/* Compact header: title + status + close in one row */}
            <div className="review-modal-header">
              <h3 className="review-modal-title">Check resume details</h3>
              <Badge variant={reviewModalData.parsed.needsReview ? 'amber' : 'emerald'} size="sm">
                {reviewModalData.parsed.needsReview ? 'Please check' : 'Checked'}
              </Badge>
              <button type="button" className="review-close-btn" aria-label="Close" onClick={() => setReviewModalData(null)}>
                <X size={20} />
              </button>
            </div>

            {/* Compact 7-Section Wizard Navigator */}
            <div className="wizard-nav-container" ref={wizardNavRef}>
              {[
                { id: 0, label: 'Contact', key: 'personal' },
                { id: 1, label: 'Summary', key: 'summary' },
                { id: 2, label: `Experience (${reviewModalData.parsed.experience?.length || 0})`, key: 'experience' },
                { id: 3, label: `Projects (${reviewModalData.parsed.projects?.length || 0})`, key: 'projects' },
                { id: 4, label: `Education (${reviewModalData.parsed.education?.length || 0})`, key: 'education' },
                { id: 5, label: `Skills (${reviewModalData.parsed.skills?.length || 0})`, key: 'skills' },
                { id: 6, label: 'Finish', key: 'review' }
              ].map(step => (
                <button
                  key={step.id}
                  type="button"
                  className={`wizard-step-btn ${activeReviewStep === step.id ? 'active' : ''} ${hasUserEdited[step.key] ? 'verified' : ''}`}
                  onClick={() => setActiveReviewStep(step.id)}
                >
                  <span className="step-num">{step.id + 1}</span>
                  <span className="step-text">{step.label}</span>
                  {hasUserEdited[step.key] && <span className="step-check">✓</span>}
                </button>
              ))}
            </div>

            <div className="review-modal-body">
              {reviewModalData.parsed.needsReview && !warningDismissed && (() => {
                const reasons: string[] = reviewModalData.parsed.reviewReasons || [];
                const visible = reasons.filter(r =>
                  activeReviewStep === 0 || activeReviewStep === 6 || !r.toLowerCase().includes('location')
                );
                if (activeReviewStep !== 0 && activeReviewStep !== 6 && visible.length === 0) return null;
                const text = visible.length
                  ? [...new Set(visible.map(simpleReviewReason))].join(' ')
                  : 'Please check these details.';
                return (
                  <div className="review-warning-banner" role="alert">
                    <AlertCircle size={16} style={{ flexShrink: 0 }} />
                    <span>{text}</span>
                    <button type="button" className="review-warning-dismiss" aria-label="Dismiss" onClick={() => setWarningDismissed(true)}>
                      <X size={16} />
                    </button>
                  </div>
                );
              })()}

              {/* 1. Detected Personal Identity */}
              {activeReviewStep === 0 && (
              <div className="review-section" id="section-personal">
                <div className="review-section-header-row">
                  <h4 className="review-section-title">Contact details</h4>
                  {hasUserEdited['personal'] ? (
                    <Badge variant="emerald" size="sm">✓ Checked</Badge>
                  ) : (!reviewModalData.parsed.personalInfo.fullName || !reviewModalData.parsed.personalInfo.location || !reviewModalData.parsed.personalInfo.email) ? (
                    <Badge variant="amber" size="sm">⚠ Please check</Badge>
                  ) : (
                    <Badge variant="blue" size="sm">Found</Badge>
                  )}
                </div>
                <div className="form-grid-two">
                  <div className="form-group">
                    <label className="field-label">Full name</label>
                    <input
                      type="text"
                      className="text-input"
                      value={reviewModalData.parsed.personalInfo.fullName || ''}
                      onChange={e => {
                        setHasUserEdited(prev => ({ ...prev, personal: true }));
                        setReviewModalData({
                          ...reviewModalData,
                          parsed: {
                            ...reviewModalData.parsed,
                            personalInfo: { ...reviewModalData.parsed.personalInfo, fullName: e.target.value }
                          }
                        });
                      }}
                    />
                  </div>
                  <div className="form-group">
                    <label className="field-label">Email</label>
                    <input
                      type="email"
                      className="text-input"
                      value={reviewModalData.parsed.personalInfo.email || ''}
                      onChange={e => {
                        setHasUserEdited(prev => ({ ...prev, personal: true }));
                        setReviewModalData({
                          ...reviewModalData,
                          parsed: {
                            ...reviewModalData.parsed,
                            personalInfo: { ...reviewModalData.parsed.personalInfo, email: e.target.value }
                          }
                        });
                      }}
                    />
                  </div>
                  <div className="form-group">
                    <label className="field-label">Phone</label>
                    <input
                      type="tel"
                      className="text-input"
                      value={reviewModalData.parsed.personalInfo.phone || ''}
                      placeholder="+91 98765 43210"
                      onChange={e => {
                        setHasUserEdited(prev => ({ ...prev, personal: true }));
                        setReviewModalData({
                          ...reviewModalData,
                          parsed: {
                            ...reviewModalData.parsed,
                            personalInfo: { ...reviewModalData.parsed.personalInfo, phone: e.target.value }
                          }
                        });
                      }}
                    />
                  </div>
                  <div className="form-group">
                    <label className="field-label">Location</label>
                    <LocationInput
                      placeholder="e.g. Chennai, Tamil Nadu, India"
                      inputClassName="text-input"
                      value={reviewModalData.parsed.personalInfo.location || ''}
                      onChange={(val) => {
                        setHasUserEdited(prev => ({ ...prev, personal: true }));
                        setReviewModalData({
                          ...reviewModalData,
                          parsed: {
                            ...reviewModalData.parsed,
                            personalInfo: { ...reviewModalData.parsed.personalInfo, location: val }
                          }
                        });
                      }}
                    />
                  </div>
                </div>
              </div>
              )}

              {/* 2. Professional Summary */}
              {activeReviewStep === 1 && (
              <div className="review-section" id="section-summary">
                <div className="review-section-header-row">
                  <h4 className="review-section-title">Summary</h4>
                  {hasUserEdited['summary'] ? (
                    <Badge variant="emerald" size="sm">✓ Checked</Badge>
                  ) : reviewModalData.parsed.summary ? (
                    <Badge variant="blue" size="sm">Found</Badge>
                  ) : (
                    <Badge variant="neutral" size="sm">Optional</Badge>
                  )}
                </div>
                <textarea
                  rows={4}
                  className="textarea-input"
                  value={reviewModalData.parsed.summary || ''}
                  onChange={e => {
                    setHasUserEdited(prev => ({ ...prev, summary: true }));
                    setReviewModalData({
                      ...reviewModalData,
                      parsed: { ...reviewModalData.parsed, summary: e.target.value }
                    });
                  }}
                />
              </div>
              )}

              {/* 3. Detected Experience Entries */}
              {activeReviewStep === 2 && (
              <div className="review-section" id="section-experience">
                <div className="review-section-header-row">
                  <div className="flex-row items-center gap-2">
                    <Briefcase size={16} className="text-primary" />
                    <h4 className="review-section-title">
                      Experience ({reviewModalData.parsed.experience?.length || 0})
                    </h4>
                  </div>
                  <div className="flex-row items-center gap-2">
                    {hasUserEdited['experience'] ? (
                      <Badge variant="emerald" size="sm">✓ Checked</Badge>
                    ) : (!reviewModalData.parsed.experience || reviewModalData.parsed.experience.length === 0) ? (
                      <Badge variant="amber" size="sm">⚠ Please check</Badge>
                    ) : (
                      <Badge variant="blue" size="sm">Found</Badge>
                    )}
                    <Button size="sm" variant="outline" icon={<Plus size={14} />} onClick={() => {
                      setHasUserEdited(prev => ({ ...prev, experience: true }));
                      handleAddExperience();
                    }}>
                      Add job
                    </Button>
                  </div>
                </div>

                {(!reviewModalData.parsed.experience || reviewModalData.parsed.experience.length === 0) ? (
                  <div className="review-empty-state">
                    <AlertCircle size={20} className="text-amber" />
                    <div>
                      <p className="font-semibold text-sm">No job found in this resume</p>
                      <p className="text-xs text-muted">Tap "Add job" to add one.</p>
                    </div>
                  </div>
                ) : (
                  <div className="review-items-list">
                    {reviewModalData.parsed.experience.map((exp: any, idx: number) => {
                      const isEditing = editingExpIndex === idx;
                      const isExpanded = expandedExpIndex === idx;

                      if (isEditing) {
                        return (
                          <div key={idx} className="review-card-edit-box">
                            <div className="form-grid-two">
                              <div className="form-group">
                                <label className="field-label">Job Title *</label>
                                <input
                                  type="text"
                                  className="text-input"
                                  value={exp.jobTitle || ''}
                                  onChange={e => {
                                    setHasUserEdited(prev => ({ ...prev, experience: true }));
                                    const updated = [...reviewModalData.parsed.experience];
                                    updated[idx] = { ...updated[idx], jobTitle: e.target.value };
                                    setReviewModalData({
                                      ...reviewModalData,
                                      parsed: { ...reviewModalData.parsed, experience: updated }
                                    });
                                  }}
                                />
                              </div>
                              <div className="form-group">
                                <label className="field-label">Company Name *</label>
                                <input
                                  type="text"
                                  className="text-input"
                                  placeholder="Company not found — please add"
                                  value={exp.company || ''}
                                  onChange={e => {
                                    setHasUserEdited(prev => ({ ...prev, experience: true }));
                                    const updated = [...reviewModalData.parsed.experience];
                                    updated[idx] = { ...updated[idx], company: e.target.value };
                                    setReviewModalData({
                                      ...reviewModalData,
                                      parsed: { ...reviewModalData.parsed, experience: updated }
                                    });
                                  }}
                                />
                              </div>
                              <div className="form-group">
                                <label className="field-label">Duration</label>
                                <input
                                  type="text"
                                  className="text-input"
                                  placeholder="e.g. 6 years"
                                  value={exp.duration || ''}
                                  onChange={e => {
                                    setHasUserEdited(prev => ({ ...prev, experience: true }));
                                    const updated = [...reviewModalData.parsed.experience];
                                    updated[idx] = { ...updated[idx], duration: e.target.value };
                                    setReviewModalData({
                                      ...reviewModalData,
                                      parsed: { ...reviewModalData.parsed, experience: updated }
                                    });
                                  }}
                                />
                              </div>
                              <div className="form-group">
                                <label className="field-label">Location</label>
                                <input
                                  type="text"
                                  className="text-input"
                                  placeholder="e.g. Chennai, India"
                                  value={exp.location || ''}
                                  onChange={e => {
                                    setHasUserEdited(prev => ({ ...prev, experience: true }));
                                    const updated = [...reviewModalData.parsed.experience];
                                    updated[idx] = { ...updated[idx], location: e.target.value };
                                    setReviewModalData({
                                      ...reviewModalData,
                                      parsed: { ...reviewModalData.parsed, experience: updated }
                                    });
                                  }}
                                />
                              </div>
                            </div>
                            <div className="flex-row justify-end gap-2 mt-3">
                              <Button size="sm" variant="ghost" onClick={() => {
                                setHasUserEdited(prev => ({ ...prev, experience: true }));
                                handleRemoveExperience(idx);
                              }}>
                                Remove
                              </Button>
                              <Button size="sm" variant="primary" onClick={() => setEditingExpIndex(null)}>
                                Done
                              </Button>
                            </div>
                          </div>
                        );
                      }

                      return (
                        <div key={idx} className="review-entity-card">
                          <div className="review-card-top-row">
                            <div>
                              <div className="font-bold text-sm text-primary">{exp.jobTitle || 'Job title not found — please add'}</div>
                              <div className="text-xs font-semibold">{exp.company || 'Company not found — please add'}</div>
                              <div className="text-xs text-muted">
                                {exp.duration
                                  ? exp.duration
                                  : (exp.startDate || exp.endDate || exp.isCurrent)
                                    ? `${exp.startDate || ''}${exp.startDate && (exp.endDate || exp.isCurrent) ? ' - ' : ''}${exp.isCurrent ? 'Present' : (exp.endDate || '')}`
                                    : 'Dates not found — please add'}
                                {exp.location ? ` • ${exp.location}` : ''}
                              </div>
                            </div>
                            <div className="review-card-controls">
                              <button
                                className="icon-btn"
                                title="Show details"
                                onClick={() => setExpandedExpIndex(isExpanded ? null : idx)}
                              >
                                {isExpanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                              </button>
                              <button
                                className="icon-btn"
                                title="Edit job"
                                onClick={() => setEditingExpIndex(idx)}
                              >
                                <Edit2 size={14} />
                              </button>
                              <button
                                className="icon-btn text-red"
                                title="Remove job"
                                onClick={() => {
                                  setHasUserEdited(prev => ({ ...prev, experience: true }));
                                  handleRemoveExperience(idx);
                                }}
                              >
                                <Trash2 size={14} />
                              </button>
                            </div>
                          </div>

                          {/* Expandable Key Responsibilities */}
                          {isExpanded && (!exp.responsibilities || exp.responsibilities.length === 0) && exp.description && (
                            <div className="review-card-details">{renderDescriptionBlocks(exp.description)}</div>
                          )}
                          {isExpanded && exp.responsibilities && exp.responsibilities.length > 0 && (
                            <div className="review-card-details">
                              <div className="text-xs font-bold uppercase tracking-wider mb-1 text-muted">What you did</div>
                              <ul className="review-bullets-list">
                                {exp.responsibilities.map((bullet: string, bIdx: number) => (
                                  <li key={bIdx} className="text-xs">{bullet}</li>
                                ))}
                              </ul>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
              )}

              {/* 4. Projects Section */}
              {activeReviewStep === 3 && (
              <div className="review-section" id="section-projects">
                <div className="review-section-header-row">
                  <div className="flex-row items-center gap-2">
                    <FolderGit2 size={16} className="text-primary" />
                    <h4 className="review-section-title">
                      Projects ({reviewModalData.parsed.projects?.length || 0})
                    </h4>
                  </div>
                  <div className="flex-row items-center gap-2">
                    {hasUserEdited['projects'] ? (
                      <Badge variant="emerald" size="sm">✓ Checked</Badge>
                    ) : (reviewModalData.parsed.projects?.length > 0) ? (
                      <Badge variant="blue" size="sm">Found</Badge>
                    ) : (
                      <Badge variant="neutral" size="sm">Optional</Badge>
                    )}
                    <Button size="sm" variant="outline" icon={<Plus size={14} />} onClick={() => {
                      setHasUserEdited(prev => ({ ...prev, projects: true }));
                      handleAddProject();
                    }}>
                      Add Project
                    </Button>
                  </div>
                </div>

                <div className="review-items-list">
                  {reviewModalData.parsed.projects?.map((proj: any, idx: number) => {
                    const isEditing = editingProjectIndex === idx;

                    if (isEditing) {
                      return (
                        <div key={idx} className="review-card-edit-box">
                          <div className="form-group mb-2">
                            <label className="field-label">Project Name *</label>
                            <input
                              type="text"
                              className="text-input"
                              value={proj.name || ''}
                              onChange={e => {
                                setHasUserEdited(prev => ({ ...prev, projects: true }));
                                const updated = [...reviewModalData.parsed.projects];
                                updated[idx] = { ...updated[idx], name: e.target.value };
                                setReviewModalData({
                                  ...reviewModalData,
                                  parsed: { ...reviewModalData.parsed, projects: updated }
                                });
                              }}
                            />
                          </div>
                          <div className="form-group mb-2">
                            <label className="field-label">Description</label>
                            <textarea
                              rows={2}
                              className="textarea-input"
                              value={proj.description || ''}
                              onChange={e => {
                                setHasUserEdited(prev => ({ ...prev, projects: true }));
                                const updated = [...reviewModalData.parsed.projects];
                                updated[idx] = { ...updated[idx], description: e.target.value };
                                setReviewModalData({
                                  ...reviewModalData,
                                  parsed: { ...reviewModalData.parsed, projects: updated }
                                });
                              }}
                            />
                          </div>
                          <div className="flex-row justify-end gap-2 mt-2">
                            <Button size="sm" variant="ghost" onClick={() => {
                              setHasUserEdited(prev => ({ ...prev, projects: true }));
                              handleRemoveProject(idx);
                            }}>
                              Remove
                            </Button>
                            <Button size="sm" variant="primary" onClick={() => setEditingProjectIndex(null)}>
                              Done
                            </Button>
                          </div>
                        </div>
                      );
                    }

                    return (
                      <div key={idx} className="review-entity-card">
                        <div className="review-card-top-row">
                          <div>
                            <div className="font-bold text-sm">{proj.name}</div>
                            {renderDescriptionBlocks(proj.description)}
                          </div>
                          <div className="review-card-controls">
                            <button
                              className="icon-btn"
                              title="Edit Project"
                              onClick={() => setEditingProjectIndex(idx)}
                            >
                              <Edit2 size={14} />
                            </button>
                            <button
                              className="icon-btn text-red"
                              title="Remove Project"
                              onClick={() => {
                                setHasUserEdited(prev => ({ ...prev, projects: true }));
                                handleRemoveProject(idx);
                              }}
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
              )}

              {/* 5. Education Section */}
              {activeReviewStep === 4 && (
              <div className="review-section" id="section-education">
                <div className="review-section-header-row">
                  <div className="flex-row items-center gap-2">
                    <GraduationCap size={16} className="text-primary" />
                    <h4 className="review-section-title">
                      Education ({reviewModalData.parsed.education?.length || 0})
                    </h4>
                  </div>
                  <div className="flex-row items-center gap-2">
                    {hasUserEdited['education'] ? (
                      <Badge variant="emerald" size="sm">✓ Checked</Badge>
                    ) : (reviewModalData.parsed.education?.length > 0) ? (
                      <Badge variant="blue" size="sm">Found</Badge>
                    ) : (
                      <Badge variant="amber" size="sm">⚠ Please check</Badge>
                    )}
                    <Button size="sm" variant="outline" icon={<Plus size={14} />} onClick={() => {
                      setHasUserEdited(prev => ({ ...prev, education: true }));
                      handleAddEducation();
                    }}>
                      Add Education
                    </Button>
                  </div>
                </div>

                <div className="review-items-list">
                  {reviewModalData.parsed.education?.map((edu: any, idx: number) => {
                    const isEditing = editingEducationIndex === idx;

                    if (isEditing) {
                      return (
                        <div key={idx} className="review-card-edit-box">
                          <div className="form-grid-two">
                            <div className="form-group">
                              <label className="field-label">Degree *</label>
                              <input
                                type="text"
                                className="text-input"
                                value={edu.degree || ''}
                                onChange={e => {
                                  setHasUserEdited(prev => ({ ...prev, education: true }));
                                  const updated = [...reviewModalData.parsed.education];
                                  updated[idx] = { ...updated[idx], degree: e.target.value };
                                  setReviewModalData({
                                    ...reviewModalData,
                                    parsed: { ...reviewModalData.parsed, education: updated }
                                  });
                                }}
                              />
                            </div>
                            <div className="form-group">
                              <label className="field-label">Institution *</label>
                              <input
                                type="text"
                                className="text-input"
                                value={edu.institution || ''}
                                onChange={e => {
                                  setHasUserEdited(prev => ({ ...prev, education: true }));
                                  const updated = [...reviewModalData.parsed.education];
                                  updated[idx] = { ...updated[idx], institution: e.target.value };
                                  setReviewModalData({
                                    ...reviewModalData,
                                    parsed: { ...reviewModalData.parsed, education: updated }
                                  });
                                }}
                              />
                            </div>
                          </div>
                          <div className="flex-row justify-end gap-2 mt-2">
                            <Button size="sm" variant="ghost" onClick={() => {
                              setHasUserEdited(prev => ({ ...prev, education: true }));
                              handleRemoveEducation(idx);
                            }}>
                              Remove
                            </Button>
                            <Button size="sm" variant="primary" onClick={() => setEditingEducationIndex(null)}>
                              Done
                            </Button>
                          </div>
                        </div>
                      );
                    }

                    return (
                      <div key={idx} className="review-entity-card">
                        <div className="review-card-top-row">
                          <div>
                            <div className="font-bold text-sm">{edu.degree}</div>
                            <div className="text-xs text-muted">{edu.institution} {edu.endDate ? `• ${edu.endDate}` : ''}</div>
                          </div>
                          <div className="review-card-controls">
                            <button
                              className="icon-btn"
                              title="Edit Education"
                              onClick={() => setEditingEducationIndex(idx)}
                            >
                              <Edit2 size={14} />
                            </button>
                            <button
                              className="icon-btn text-red"
                              title="Remove Education"
                              onClick={() => {
                                setHasUserEdited(prev => ({ ...prev, education: true }));
                                handleRemoveEducation(idx);
                              }}
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
              )}

              {/* 6. Skills Section with Interactive Chips */}
              {activeReviewStep === 5 && (
              <div className="review-section" id="section-skills">
                <div className="review-section-header-row">
                  <div className="flex-row items-center gap-2">
                    <Sparkles size={16} className="text-primary" />
                    <h4 className="review-section-title">
                      Skills ({reviewModalData.parsed.skills?.length || 0})
                    </h4>
                  </div>
                  {hasUserEdited['skills'] ? (
                    <Badge variant="emerald" size="sm">✓ Checked</Badge>
                  ) : (reviewModalData.parsed.skills?.length > 0) ? (
                    <Badge variant="blue" size="sm">Found</Badge>
                  ) : (
                    <Badge variant="amber" size="sm">⚠ Please check</Badge>
                  )}
                </div>

                <div className="skills-inline-add">
                  <input
                    type="text"
                    className="text-input"
                    placeholder="Add skill (e.g. Docker, TypeScript)"
                    value={newSkillInput}
                    onChange={e => setNewSkillInput(e.target.value)}
                    onKeyDown={e => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddSkill();
                      }
                    }}
                  />
                  <Button size="sm" variant="outline" onClick={() => {
                    setHasUserEdited(prev => ({ ...prev, skills: true }));
                    handleAddSkill();
                  }}>
                    Add
                  </Button>
                </div>

                <div className="review-skills-chips">
                  {reviewModalData.parsed.skills?.map((s: any, idx: number) => (
                    <div key={idx} className="review-skill-chip-wrap">
                      <span className="skill-name">{s.name}</span>
                      {s.yearsOfExperience ? <span className="skill-years">{s.yearsOfExperience}y</span> : null}
                      <button
                        className="skill-remove-btn"
                        onClick={() => {
                          setHasUserEdited(prev => ({ ...prev, skills: true }));
                          handleRemoveSkill(s.name);
                        }}
                        title={`Remove ${s.name}`}
                      >
                        <X size={12} />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
              )}

              {/* 7. Final Review Section */}
              {activeReviewStep === 6 && (
              <div className="review-section" id="section-final-review">
                <div className="review-section-header-row">
                  <div className="flex-row items-center gap-2">
                    <CheckCircle size={16} className="text-primary" />
                    <h4 className="review-section-title">Check and save</h4>
                  </div>
                  <Badge variant={reviewModalData.parsed.parseConfidence >= 80 ? 'emerald' : 'amber'} size="sm">
                    {reviewModalData.parsed.parseConfidence || 85}% score
                  </Badge>
                </div>

                <div className="final-review-summary-box">
                  <div className="final-review-grid">
                    <div className="final-review-item">
                      <span className="final-review-label">Name:</span>
                      <span className="final-review-val font-bold">{reviewModalData.parsed.personalInfo.fullName || 'Not specified'}</span>
                    </div>
                    <div className="final-review-item">
                      <span className="final-review-label">Email:</span>
                      <span className="final-review-val">{reviewModalData.parsed.personalInfo.email || 'Not specified'}</span>
                    </div>
                    <div className="final-review-item">
                      <span className="final-review-label">Phone:</span>
                      <span className="final-review-val">{reviewModalData.parsed.personalInfo.phone || 'Not specified'}</span>
                    </div>
                    <div className="final-review-item">
                      <span className="final-review-label">Location:</span>
                      <span className="final-review-val">{reviewModalData.parsed.personalInfo.location || 'Not specified'}</span>
                    </div>
                    <div className="final-review-item">
                      <span className="final-review-label">Jobs:</span>
                      <span className="final-review-val">{reviewModalData.parsed.experience?.length || 0} job(s)</span>
                    </div>
                    <div className="final-review-item">
                      <span className="final-review-label">Projects:</span>
                      <span className="final-review-val">{reviewModalData.parsed.projects?.length || 0} project(s)</span>
                    </div>
                    <div className="final-review-item">
                      <span className="final-review-label">Education:</span>
                      <span className="final-review-val">{reviewModalData.parsed.education?.length || 0} item(s)</span>
                    </div>
                    <div className="final-review-item">
                      <span className="final-review-label">Skills:</span>
                      <span className="final-review-val">{reviewModalData.parsed.skills?.length || 0} skill(s)</span>
                    </div>
                  </div>

                  {reviewModalData.parsed.reviewReasons && reviewModalData.parsed.reviewReasons.length > 0 && (
                    <div className="final-review-warnings">
                      <div className="font-semibold text-xs text-amber mb-1">Please check:</div>
                      <ul className="text-xs text-muted" style={{ paddingLeft: 16 }}>
                        {reviewModalData.parsed.reviewReasons.map((reason: string, rIdx: number) => (
                          <li key={rIdx}>{simpleReviewReason(reason)}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  <div className="final-review-notice">
                    <p className="text-xs text-muted">
                      Saving updates your profile with these details.
                    </p>
                  </div>
                </div>
              </div>
              )}
            </div>

            {/* Footer: Back | Step x of 7 | Next/Save in one row */}
            <div className="review-modal-footer">
              {activeReviewStep > 0 ? (
                <Button variant="outline" size="sm" className="review-footer-btn" onClick={() => setActiveReviewStep(prev => Math.max(0, prev - 1))}>
                  Back
                </Button>
              ) : (
                <span className="review-footer-spacer" aria-hidden="true" />
              )}
              <span className="review-footer-step">Step {activeReviewStep + 1} of 7</span>
              {activeReviewStep < 6 ? (
                <Button variant="primary" size="sm" className="review-footer-btn" onClick={() => setActiveReviewStep(prev => Math.min(6, prev + 1))}>
                  Next →
                </Button>
              ) : (
                <Button variant="primary" size="sm" className="review-footer-btn review-footer-save" icon={<CheckCircle size={16} />} loading={loading} onClick={handleConfirmReview}>
                  Save to my profile
                </Button>
              )}
            </div>
          </div>
        </div>
      )}
    </Card>
  );
};
