import React, { useState, useEffect } from 'react';
import { api } from '../../api/index';
import { useAuth } from '../../context/AuthContext';
import { useApp } from '../../context/AppContext';
import { Button } from '../common/Button';
import { InternalApplyModal } from './InternalApplyModal';
import { ExternalApplyModal } from './ExternalApplyModal';
import { detectViewerCurrency, getExchangeRates, formatLocalizedSalary } from '../../utils/currencyLocalization';
import {
  MapPin,
  Briefcase,
  IndianRupee,
  Star,
  ExternalLink,
  Bookmark,
  BookmarkCheck,
  Share2,
  Sparkles,
  HeartHandshake,
  Send,
  MessageSquare
} from 'lucide-react';
import './NaukriJobDetail.css';

interface NaukriJobDetailProps {
  job: any;
  onClose?: () => void;
  onAnalyzeFit?: (jobId: string) => void;
}

export const NaukriJobDetail: React.FC<NaukriJobDetailProps> = ({ job, onClose, onAnalyzeFit }) => {
  const { user } = useAuth();
  const { activeCandidate, showToast } = useApp();

  const [activeTab, setActiveTab] = useState<'details' | 'company' | 'reviews' | 'benefits'>('details');
  const [isSaved, setIsSaved] = useState(false);
  const [isInternalModalOpen, setIsInternalModalOpen] = useState(false);
  const [isExternalModalOpen, setIsExternalModalOpen] = useState(false);

  // Reviews state
  const [reviews, setReviews] = useState<any[]>([]);
  const [reviewsLoading, setReviewsLoading] = useState(false);
  const [showReviewForm, setShowReviewForm] = useState(false);
  const [newReviewTitle, setNewReviewTitle] = useState('');
  const [newReviewText, setNewReviewText] = useState('');
  const [newReviewPros, setNewReviewPros] = useState('');
  const [newReviewCons, setNewReviewCons] = useState('');
  const [newReviewRating, setNewReviewRating] = useState('5');
  const [submittingReview, setSubmittingReview] = useState(false);

  const companyName = job.company?.name || job.company || 'Enterprise';
  // Server-derived applicationType wins; fall back to main's source heuristics
  // for payloads that do not carry it yet.
  const isExternal = job.applicationType
    ? job.applicationType === 'EXTERNAL'
    : (job.isExternal === true || job.applicationMode === 'external' || (Boolean(job.sourceType) && job.sourceType !== 'EMPLOYER') || (!job.organizationId && Boolean(job.applicationUrl || job.sourceUrl)));

  const [fxRates, setFxRates] = useState<Record<string, number> | null>(null);
  useEffect(() => {
    getExchangeRates().then(res => { if (res?.rates) setFxRates(res.rates); }).catch(() => {});
  }, []);
  const viewerCurrency = detectViewerCurrency(activeCandidate?.location);

  // Format salary
  const displaySalary = job.salary || (job.salaryMin
    ? formatLocalizedSalary({
        min: Number(job.salaryMin),
        max: job.salaryMax ? Number(job.salaryMax) : null,
        originalCurrency: job.salaryCurrency || 'INR',
        period: job.salaryPeriod || 'year',
        viewerCurrency,
        rates: fxRates
      }).display
    : null);
  const displayExperience = job.experienceRequired
    || (job.experienceMin != null
      ? (job.experienceMax != null && job.experienceMax !== job.experienceMin
          ? `${job.experienceMin} - ${job.experienceMax} years`
          : `${job.experienceMin}+ years`)
      : null);
  const displayLocation = job.location || job.city || null;
  const displayOpenings = job.openingsCount > 0 ? job.openingsCount : null;
  const humanise = (v?: string | null) => v
    ? v.replace(/_/g, ' ').toLowerCase().replace(/\b\w/g, c => c.toUpperCase())
    : null;
  const displayType = humanise(job.employmentType);
  const displayWorkMode = humanise(job.workMode || job.remoteType);
  const postedDate = job.sourcePublishedAt || job.publishedDate || job.postedAt || null;

  // Load verified reviews for this company
  useEffect(() => {
    if (companyName) {
      setReviewsLoading(true);
      api.getCompanyReviews(companyName)
        .then(data => {
          if (Array.isArray(data)) {
            setReviews(data);
          }
        })
        .catch(() => {})
        .finally(() => setReviewsLoading(false));
    }
  }, [companyName]);

  const handleApplyClick = () => {
    if (isExternal) {
      const targetUrl = job.applicationUrl || job.sourceUrl || job.company?.careersUrl || '';
      if (!targetUrl || !/^https?:\/\//i.test(targetUrl)) {
        if (showToast) showToast('External application link is missing or invalid.');
        return;
      }
      const candidateId = activeCandidate?.id || user?.id || '';
      if (candidateId) {
        api.trackExternal({
          jobId: job.id,
          candidateId,
          externalUrl: targetUrl
        }).catch(() => {});
      }
      if (showToast) {
        showToast("Application started. Redirecting you to the employer's website...");
      }
      window.open(targetUrl, '_blank', 'noopener,noreferrer');
    } else {
      setIsInternalModalOpen(true);
    }
  };

  const handleToggleSave = () => {
    setIsSaved(prev => {
      const next = !prev;
      if (showToast) {
        showToast(next ? 'Job saved to your bookmarks!' : 'Job removed from saved list.');
      }
      return next;
    });
  };

  const handleShare = () => {
    if (navigator.share) {
      navigator.share({
        title: `${job.title || job.role} at ${companyName}`,
        url: window.location.href
      }).catch(() => {});
    } else {
      navigator.clipboard.writeText(window.location.href);
      if (showToast) showToast('Job link copied to clipboard!');
    }
  };

  const handleSubmitReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newReviewTitle.trim() || !newReviewText.trim()) return;

    try {
      setSubmittingReview(true);
      const reviewerName = activeCandidate?.name || user?.candidateProfile?.fullName || 'Candidate';
      const reviewerRole = activeCandidate?.targetRoles?.[0] || 'Candidate';

      const submitted = await api.submitCompanyReview({
        companyName,
        reviewerName,
        reviewerRole,
        rating: Number(newReviewRating),
        title: newReviewTitle.trim(),
        reviewText: newReviewText.trim(),
        pros: newReviewPros.trim(),
        cons: newReviewCons.trim(),
        workCultureRating: Number(newReviewRating),
        salaryBenefitsRating: Number(newReviewRating),
        careerGrowthRating: Number(newReviewRating),
        workLifeBalanceRating: Number(newReviewRating)
      });

      setReviews(prev => [submitted, ...prev]);
      setShowReviewForm(false);
      setNewReviewTitle('');
      setNewReviewText('');
      setNewReviewPros('');
      setNewReviewCons('');
      if (showToast) showToast('Thank you! Your verified review has been submitted.');
    } catch (err: any) {
      if (showToast) showToast(err.message || 'Failed to submit review');
    } finally {
      setSubmittingReview(false);
    }
  };

  const benefitsList: string[] = Array.isArray(job.benefits) ? job.benefits : [];

  const mustHaveSkills: string[] = Array.isArray(job.mustHaveSkills) && job.mustHaveSkills.length > 0
    ? job.mustHaveSkills
    : (Array.isArray(job.skills) ? job.skills.map((s: any) => s.name || s).filter(Boolean) : []);

  const niceToHaveSkills: string[] = Array.isArray(job.niceToHaveSkills) ? job.niceToHaveSkills : [];

  const responsibilities: string[] = Array.isArray(job.responsibilities) ? job.responsibilities : [];

  const qualifications: string[] = Array.isArray(job.qualifications) ? job.qualifications : [];

  return (
    <div className="naukri-job-detail-root">
      {/* 1. TOP HEADER CARD */}
      <div className="nj-header-card">
        <div className="nj-header-top-row">
          <div className="nj-header-left">
            <div className="nj-company-logo">
              {job.companyLogo ? (
                <img src={job.companyLogo} alt={companyName} />
              ) : (
                <div className="nj-logo-placeholder">{companyName.charAt(0)}</div>
              )}
            </div>
            <div>
              <h1 className="nj-job-title">{job.title || job.role}</h1>
              <div className="nj-company-subline">
                <span className="nj-company-name">{companyName}</span>
              </div>
            </div>
          </div>

          <div className="nj-header-actions">
            <button
              type="button"
              className={`nj-action-icon-btn ${isSaved ? 'saved' : ''}`}
              onClick={handleToggleSave}
              title={isSaved ? 'Saved' : 'Save Job'}
            >
              {isSaved ? <BookmarkCheck size={20} /> : <Bookmark size={20} />}
            </button>
            <button
              type="button"
              className="nj-action-icon-btn"
              onClick={handleShare}
              title="Share Job"
            >
              <Share2 size={19} />
            </button>
          </div>
        </div>

        {/* Compact meta: only real fields */}
        <div className="nj-meta-grid">
          {displayLocation && (
            <div className="nj-meta-col">
              <MapPin size={15} className="nj-meta-icon" />
              <div>
                <span className="nj-meta-label">Location</span>
                <span className="nj-meta-val">{displayLocation}</span>
              </div>
            </div>
          )}
          {displayExperience && (
            <div className="nj-meta-col">
              <Briefcase size={15} className="nj-meta-icon" />
              <div>
                <span className="nj-meta-label">Experience</span>
                <span className="nj-meta-val">{displayExperience}</span>
              </div>
            </div>
          )}
          {displaySalary && (
            <div className="nj-meta-col">
              <IndianRupee size={15} className="nj-meta-icon" />
              <div>
                <span className="nj-meta-label">Salary</span>
                <span className="nj-meta-val">{displaySalary}</span>
              </div>
            </div>
          )}
          {displayType && (
            <div className="nj-meta-col">
              <Briefcase size={15} className="nj-meta-icon" />
              <div>
                <span className="nj-meta-label">Job type</span>
                <span className="nj-meta-val">{displayType}{displayWorkMode ? ` · ${displayWorkMode}` : ''}</span>
              </div>
            </div>
          )}
        </div>

        <div className="nj-subline-stats">
          {postedDate ? (
            <span>Posted <strong>{new Date(postedDate).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}</strong></span>
          ) : (job.firstDiscoveredAt || job.firstSeenAt) ? (
            <span>Added <strong>{new Date(job.firstDiscoveredAt || job.firstSeenAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}</strong></span>
          ) : null}
          {displayOpenings && <span>· {displayOpenings} opening{displayOpenings > 1 ? 's' : ''}</span>}
          {job.applicantsCount > 0 && <span>· {job.applicantsCount} applicants</span>}
          {isExternal && <span>· Apply on the company website</span>}
        </div>

        {/* Primary Header CTA */}
        <div className="nj-header-cta-row">
          <Button
            variant="primary"
            size="md"
            onClick={handleApplyClick}
            icon={isExternal ? <ExternalLink size={18} /> : <Send size={18} />}
          >
            {isExternal ? 'Apply on company site' : 'Apply now'}
          </Button>

          {onAnalyzeFit && (
            <Button
              variant="outline"
              size="md"
              onClick={() => onAnalyzeFit(job.id)}
              icon={<Sparkles size={16} />}
            >
              Check my fit
            </Button>
          )}
        </div>
      </div>

      {/* 2. TAB NAVIGATION */}
      <div className="nj-tab-navigation" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'details'}
          className={`nj-nav-tab ${activeTab === 'details' ? 'active' : ''}`}
          onClick={() => setActiveTab('details')}
        >
          Details
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'company'}
          className={`nj-nav-tab ${activeTab === 'company' ? 'active' : ''}`}
          onClick={() => setActiveTab('company')}
        >
          Company
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'reviews'}
          className={`nj-nav-tab ${activeTab === 'reviews' ? 'active' : ''}`}
          onClick={() => setActiveTab('reviews')}
        >
          Reviews ({reviews.length})
        </button>
        {benefitsList.length > 0 && (

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'benefits'}
          className={`nj-nav-tab ${activeTab === 'benefits' ? 'active' : ''}`}
          onClick={() => setActiveTab('benefits')}
        >
          Benefits
        </button>
        )}
      </div>

      {/* 3. TAB CONTENT */}
      <div className="nj-tab-content-area">
        {/* TAB 1: JOB DETAILS */}
        {activeTab === 'details' && (
          <div className="nj-details-container">
            {(job.roleCategory || job.department) && (
              <div className="nj-section-card">
                <h3 className="nj-section-heading">Highlights</h3>
                <div className="nj-highlights-pill-grid">
                  {job.roleCategory && (
                    <div className="nj-pill-card">
                      <span className="pill-title">Role</span>
                      <span className="pill-value">{job.roleCategory}</span>
                    </div>
                  )}
                  {job.department && (
                    <div className="nj-pill-card">
                      <span className="pill-title">Department</span>
                      <span className="pill-value">{job.department}</span>
                    </div>
                  )}
                </div>
              </div>
            )}

            {(mustHaveSkills.length > 0 || niceToHaveSkills.length > 0) && (
              <div className="nj-section-card">
                <h3 className="nj-section-heading">Skills</h3>
                {mustHaveSkills.length > 0 && (
                  <div className="nj-skills-block">
                    <span className="nj-skills-sublabel">Must have</span>
                    <div className="nj-skills-chips">
                      {mustHaveSkills.map((sk, idx) => (
                        <span key={idx} className="nj-skill-tag must-have">{sk}</span>
                      ))}
                    </div>
                  </div>
                )}
                {niceToHaveSkills.length > 0 && (
                  <div className="nj-skills-block" style={{ marginTop: '0.75rem' }}>
                    <span className="nj-skills-sublabel">Good to have</span>
                    <div className="nj-skills-chips">
                      {niceToHaveSkills.map((sk, idx) => (
                        <span key={idx} className="nj-skill-tag nice-to-have">{sk}</span>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            <div className="nj-section-card">
              <h3 className="nj-section-heading">About this job</h3>
              {(job.description || job.rawText) ? (
                <p className="nj-prose-text">{job.description || job.rawText}</p>
              ) : (
                <p className="nj-prose-text">Full details are on the company website.</p>
              )}
              {responsibilities.length > 0 && (
                <>
                  <h4 className="nj-subheading">What you will do</h4>
                  <ul className="nj-bullet-list">
                    {responsibilities.map((r, idx) => <li key={idx}>{r}</li>)}
                  </ul>
                </>
              )}
              {qualifications.length > 0 && (
                <>
                  <h4 className="nj-subheading">What you need</h4>
                  <ul className="nj-bullet-list">
                    {qualifications.map((q, idx) => <li key={idx}>{q}</li>)}
                  </ul>
                </>
              )}
            </div>
          </div>
        )}

        {/* TAB 2: ABOUT COMPANY */}
        {activeTab === 'company' && (
          <div className="nj-company-container">
            <div className="nj-section-card">
              <h3 className="nj-section-heading">{companyName}</h3>
              {(job.company?.industry || job.department) && (
                <p className="nj-company-industry">{job.company?.industry || job.department}</p>
              )}
              {(job.companyDescription || job.company?.description) && (
                <p className="nj-prose-text">{job.companyDescription || job.company?.description}</p>
              )}
              <div className="nj-company-specs-grid">
                {job.companyHeadquarters && (
                  <div className="spec-card">
                    <span className="spec-label">Head office</span>
                    <span className="spec-val">{job.companyHeadquarters}</span>
                  </div>
                )}
                {job.companySize && (
                  <div className="spec-card">
                    <span className="spec-label">Company size</span>
                    <span className="spec-val">{job.companySize}</span>
                  </div>
                )}
                {job.companyFounded && (
                  <div className="spec-card">
                    <span className="spec-label">Started</span>
                    <span className="spec-val">{job.companyFounded}</span>
                  </div>
                )}
                {(job.companyWebsite || job.company?.website) && (
                  <div className="spec-card">
                    <span className="spec-label">Website</span>
                    <a href={job.companyWebsite || job.company?.website} target="_blank" rel="noopener noreferrer" className="spec-link">
                      <span>Visit website</span>
                      <ExternalLink size={14} />
                    </a>
                  </div>
                )}
              </div>
              {job.company?.careersUrl && (
                <p className="nj-prose-text" style={{ marginTop: '0.75rem' }}>
                  <a href={job.company.careersUrl} target="_blank" rel="noopener noreferrer" className="spec-link">
                    <span>Company careers page</span>
                    <ExternalLink size={14} />
                  </a>
                </p>
              )}
            </div>
          </div>
        )}

        {/* TAB 3: REVIEWS */}
        {activeTab === 'reviews' && (
          <div className="nj-reviews-container">
            <div className="nj-section-card">
              <div className="nj-reviews-summary-row">
                {reviews.length > 0 ? (
                  <div className="rating-score-box">
                    <span className="big-rating">
                      {(reviews.reduce((a, r) => a + (Number(r.rating) || 0), 0) / reviews.length).toFixed(1)}
                    </span>
                    <span className="based-on-text">From {reviews.length} review{reviews.length > 1 ? 's' : ''}</span>
                  </div>
                ) : (
                  <p className="nj-prose-text" style={{ margin: 0 }}>No reviews yet for {companyName}.</p>
                )}
                <div className="review-action-col">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setShowReviewForm(prev => !prev)}
                    icon={<MessageSquare size={15} />}
                  >
                    {showReviewForm ? 'Cancel' : 'Write a review'}
                  </Button>
                </div>
              </div>
            </div>

            {/* Write Review Form */}
            {showReviewForm && (
              <form onSubmit={handleSubmitReview} className="nj-section-card nj-write-review-form">
                <h4 className="nj-subheading">Your review of {companyName}</h4>
                <div className="form-grid-2">
                  <div className="form-field">
                    <label>Review Headline / Title</label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. Great engineering culture and collaborative teams"
                      value={newReviewTitle}
                      onChange={e => setNewReviewTitle(e.target.value)}
                    />
                  </div>
                  <div className="form-field">
                    <label>Overall Rating</label>
                    <select value={newReviewRating} onChange={e => setNewReviewRating(e.target.value)}>
                      <option value="5">5 - Excellent</option>
                      <option value="4">4 - Good</option>
                      <option value="3">3 - Average</option>
                      <option value="2">2 - Below Average</option>
                      <option value="1">1 - Poor</option>
                    </select>
                  </div>
                </div>

                <div className="form-field">
                  <label>Review Details</label>
                  <textarea
                    rows={3}
                    required
                    placeholder="Describe your working experience at this company..."
                    value={newReviewText}
                    onChange={e => setNewReviewText(e.target.value)}
                  />
                </div>

                <div className="form-grid-2">
                  <div className="form-field">
                    <label>Pros</label>
                    <input
                      type="text"
                      placeholder="e.g. Supportive management, flexible work hours"
                      value={newReviewPros}
                      onChange={e => setNewReviewPros(e.target.value)}
                    />
                  </div>
                  <div className="form-field">
                    <label>Cons</label>
                    <input
                      type="text"
                      placeholder="e.g. Occasional deployment deadlines"
                      value={newReviewCons}
                      onChange={e => setNewReviewCons(e.target.value)}
                    />
                  </div>
                </div>

                <div className="form-btn-row">
                  <Button type="submit" variant="primary" disabled={submittingReview}>
                    {submittingReview ? 'Submitting...' : 'Submit Review'}
                  </Button>
                </div>
              </form>
            )}

            {/* Reviews List */}
            <div className="nj-reviews-list">
              {reviews.map((r, idx) => (
                <div key={r.id || idx} className="nj-review-card">
                  <div className="review-top-row">
                    <div>
                      <span className="review-title">{r.title}</span>
                      <div className="review-author-line">
                        <span>{r.reviewerRole}</span>
                        <span>•</span>
                        <span>{r.reviewerName}</span>
                        <span>•</span>
                        <span>{new Date(r.createdAt || Date.now()).toLocaleDateString()}</span>
                      </div>
                    </div>
                    <span className="review-rating-badge">
                      <Star size={12} />
                      <span>{r.rating}.0</span>
                    </span>
                  </div>

                  <p className="review-body">{r.reviewText}</p>

                  {(r.pros || r.cons) && (
                    <div className="review-pros-cons">
                      {r.pros && (
                        <div className="pros-line">
                          <strong>Pros:</strong> {r.pros}
                        </div>
                      )}
                      {r.cons && (
                        <div className="cons-line">
                          <strong>Cons:</strong> {r.cons}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* TAB 4: BENEFITS & PERKS */}
        {activeTab === 'benefits' && (
          <div className="nj-benefits-container">
            <div className="nj-section-card">
              <h3 className="nj-section-heading">Benefits</h3>
              <div className="nj-benefits-grid">
                {benefitsList.map((b, idx) => (
                  <div key={idx} className="benefit-card">
                    <div className="benefit-icon-wrap">
                      <HeartHandshake size={20} />
                    </div>
                    <span className="benefit-text">{b}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Sticky Save + Apply */}
      <div className="nj-sticky-apply-bar">
        <div className="nj-sticky-inner">
          <button
            type="button"
            className={`nj-sticky-save-btn ${isSaved ? 'saved' : ''}`}
            onClick={handleToggleSave}
          >
            {isSaved ? <BookmarkCheck size={18} /> : <Bookmark size={18} />}
            <span>{isSaved ? 'Saved' : 'Save'}</span>
          </button>
          <Button
            variant="primary"
            onClick={handleApplyClick}
            icon={isExternal ? <ExternalLink size={16} /> : <Send size={16} />}
          >
            {isExternal ? 'Apply on company site' : 'Apply now'}
          </Button>
        </div>
      </div>

      {/* TYPE A: Internal Application Modal */}
      <InternalApplyModal
        job={job}
        isOpen={isInternalModalOpen}
        onClose={() => setIsInternalModalOpen(false)}
        onSuccess={() => {
          setIsInternalModalOpen(false);
          if (showToast) showToast('Application successfully registered in your tracker!');
        }}
      />

      {/* TYPE B: External Application Modal */}
      <ExternalApplyModal
        job={job}
        isOpen={isExternalModalOpen}
        onClose={() => setIsExternalModalOpen(false)}
        onConfirmApplied={() => {
          setIsExternalModalOpen(false);
        }}
      />
    </div>
  );
};
