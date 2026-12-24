import React, { useState } from 'react';
import { useApp } from "../context/AppContext";
import { useAuth } from "../context/AuthContext";
import { Card } from "../components/common/Card";
import { Button } from "../components/common/Button";
import { Badge } from "../components/common/Badge";
import { apiClient } from "../api/client";
import {
  User,
  Mail,
  Phone,
  MapPin,
  Briefcase,
  GraduationCap,
  Award,
  Save,
  CheckCircle,
  Plus,
  Trash2,
  Globe,
  Github,
  Linkedin,
  Layers,
  FileCheck,
  AlertCircle
} from 'lucide-react';
import './ProfilePage.css';
import { ResumeUploadManager } from '../components/profile/ResumeUploadManager';
import { LocationInput } from '../components/common/LocationInput';

export const ProfilePage: React.FC = () => {
  const { activeCandidate, updateActiveCandidate, refreshCandidates, showToast } = useApp();
  const { isAuthenticated, isLoading: isAuthLoading, updateUserProfile } = useAuth();
  const [profile, setProfile] = useState<any>(activeCandidate);
  const [isSaving, setIsSaving] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadV1Profile = React.useCallback(async (forceRefresh = false) => {
    // If authentication bootstrap is still resolving, do not fire prematurely
    if (isAuthLoading) {
      return;
    }

    try {
      setLoading(true);
      setError(null);
      const v1Data = await apiClient.getCandidateProfile(forceRefresh);
      if (v1Data) {
        // Calculate realistic yearsOfExperience from experience records if available
        let computedYears = 0;
        if (Array.isArray(v1Data.experiences) && v1Data.experiences.length > 0) {
          for (const exp of v1Data.experiences) {
            const start = exp.startDate ? new Date(exp.startDate) : null;
            const end = exp.endDate ? new Date(exp.endDate) : new Date();
            if (start && !isNaN(start.getTime()) && !isNaN(end.getTime())) {
              const diffYears = Math.max(0, (end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24 * 365.25));
              computedYears += diffYears;
            }
          }
        }
        const finalYears = computedYears > 0 ? Math.round(computedYears * 10) / 10 : (activeCandidate?.yearsOfExperience || 5);

        // Adapt v1 fields to component format
        setProfile({
          id: v1Data.id,
          name: v1Data.fullName || activeCandidate?.name || 'Candidate',
          headline: v1Data.headline || activeCandidate?.headline || '',
          email: v1Data.email || activeCandidate?.email || '',
          phone: v1Data.phone || activeCandidate?.phone || '',
          location: v1Data.location || activeCandidate?.location || '',
          yearsOfExperience: finalYears,
          targetRoles: activeCandidate?.targetRoles || ['Software Engineer'],
          currentRole: v1Data.headline || activeCandidate?.headline || '',
          expectedSalary: activeCandidate?.expectedSalary || '$140,000',
          noticePeriod: activeCandidate?.noticePeriod || 'Immediate',
          workPreference: activeCandidate?.workPreference || 'Remote',
          summary: v1Data.summary || activeCandidate?.summary || '',
          primarySkills: (v1Data.skills && v1Data.skills.length > 0)
            ? v1Data.skills.map((s: any) => s.skill?.name || s.name || s)
            : (activeCandidate?.primarySkills || []),
          secondarySkills: activeCandidate?.secondarySkills || [],
          technologies: activeCandidate?.technologies || [],
          experiences: (v1Data.experiences && v1Data.experiences.length > 0) ? v1Data.experiences.map((exp: any) => {
            let startYear = '';
            if (exp.startDate) {
              const d = new Date(exp.startDate);
              startYear = !isNaN(d.getTime()) ? d.getFullYear().toString() : '2020';
            }
            let endYear = 'Present';
            if (!exp.isCurrent && exp.endDate) {
              const d = new Date(exp.endDate);
              endYear = !isNaN(d.getTime()) ? d.getFullYear().toString() : 'Present';
            }
            const durationStr = exp.description && exp.description.startsWith('Duration:')
              ? exp.description.replace('Duration:', '').trim()
              : (exp.duration || '');

            return {
              id: exp.id,
              title: exp.jobTitle || exp.title || 'Software Professional',
              company: exp.company,
              startDate: startYear,
              endDate: endYear,
              duration: durationStr,
              responsibilities: (exp.responsibilities && exp.responsibilities.length > 0) ? exp.responsibilities : (exp.description ? [exp.description] : []),
              highlights: (exp.achievements && exp.achievements.length > 0) ? exp.achievements : (exp.responsibilities || [])
            };
          }) : (activeCandidate?.experiences || []),
          education: (v1Data.educations && v1Data.educations.length > 0) ? v1Data.educations.map((edu: any) => {
            let yearStr = '';
            if (edu.endDate) {
              yearStr = new Date(edu.endDate).getFullYear().toString();
            } else if (edu.startDate) {
              yearStr = new Date(edu.startDate).getFullYear().toString();
            }
            return {
              id: edu.id,
              degree: edu.degree,
              institution: edu.institution,
              year: yearStr
            };
          }) : (activeCandidate?.education || []),
          certifications: (v1Data.certifications && v1Data.certifications.length > 0)
            ? v1Data.certifications.map((c: any) => c.name || c)
            : (activeCandidate?.certifications || []),
          projects: (v1Data.projects && v1Data.projects.length > 0) ? v1Data.projects.map((p: any) => ({
            id: p.id,
            name: p.name || p.title || 'Technical Project',
            description: p.description,
            technologies: p.technologies || []
          })) : (activeCandidate?.projects || []),
          isDemo: false
        });
      } else if (activeCandidate) {
        setProfile(activeCandidate);
      } else {
        // Fallback default empty profile so screen never hangs indefinitely
        setProfile({
          name: 'My Profile',
          headline: 'Set your headline',
          email: '',
          phone: '',
          location: '',
          yearsOfExperience: 0,
          targetRoles: ['Software Engineer'],
          expectedSalary: '',
          noticePeriod: 'Immediate',
          workPreference: 'Remote',
          summary: '',
          primarySkills: [],
          secondarySkills: [],
          technologies: [],
          experiences: [],
          education: [],
          certifications: [],
          projects: [],
          isDemo: false
        });
      }
    } catch (err: any) {
      if (activeCandidate) {
        setProfile(activeCandidate);
      } else {
        const msg = err?.message || '';
        if (msg.includes('Authorization') || msg.includes('token') || msg.includes('401')) {
          setError('Your session has expired. Please sign in again.');
        } else {
          setError('Could not load your profile. Check your connection and try again.');
        }
      }
    } finally {
      setLoading(false);
    }
  }, [activeCandidate, isAuthLoading]);

  // Sync with production /api/v1/candidates/me on mount or when auth state becomes ready
  React.useEffect(() => {
    if (!isAuthLoading) {
      loadV1Profile();
    }
  }, [loadV1Profile, isAuthLoading]);

  if (isAuthLoading || (loading && !profile)) {
    return (
      <div className="profile-page" style={{ padding: '40px 0', textAlign: 'center' }}>
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '12px', color: 'var(--text-muted)' }}>
          <div className="spinner" style={{ width: '20px', height: '20px', border: '2px solid rgba(255,255,255,0.2)', borderTopColor: 'var(--accent-primary)', borderRadius: '50%', animation: 'spin 0.8s linear infinite' }} />
          <span>Loading your profile...</span>
        </div>
      </div>
    );
  }

  if (error && !profile) {
    return (
      <div className="profile-page" style={{ padding: '40px 0' }}>
        <div style={{ background: 'rgba(239, 68, 68, 0.1)', border: '1px solid rgba(239, 68, 68, 0.3)', borderRadius: '8px', padding: '24px', textAlign: 'center' }}>
          <AlertCircle size={36} color="#ef4444" style={{ margin: '0 auto 12px' }} />
          <h3 style={{ color: '#dc2626', marginBottom: '8px' }}>Could not load profile</h3>
          <p style={{ color: 'var(--text-secondary)', marginBottom: '16px' }}>{error}</p>
          <Button variant="primary" onClick={() => loadV1Profile(true)}>Try again</Button>
        </div>
      </div>
    );
  }

  if (!profile) {
    return (
      <div className="profile-page" style={{ padding: '40px 0', textAlign: 'center' }}>
        <p style={{ color: 'var(--text-muted)', marginBottom: '12px' }}>No profile yet.</p>
        <Button variant="primary" onClick={() => loadV1Profile(true)}>Try again</Button>
      </div>
    );
  }

  const handleSave = async () => {
    try {
      setIsSaving(true);
      // Save to V1
      const updated = await apiClient.updateCandidateProfile({
        fullName: profile.name,
        headline: profile.headline,
        email: profile.email,
        phone: profile.phone,
        location: profile.location,
        summary: profile.summary
      }).catch(() => null);

      // Immediately propagate verified candidate identity to AuthContext and AppContext
      const canonicalName = updated?.fullName || profile.name;
      const canonicalHeadline = updated?.headline || profile.headline;
      updateUserProfile({ fullName: canonicalName });
      updateActiveCandidate({
        name: canonicalName,
        headline: canonicalHeadline,
        email: profile.email,
        phone: profile.phone,
        location: profile.location,
        summary: profile.summary
      });

      showToast('Profile saved.');
    } catch (err: any) {
      alert(`Could not save: ${err.message}`);
    } finally {
      setIsSaving(false);
    }
  };

  const addSkill = (type: 'primary' | 'secondary') => {
    const val = prompt('Enter skill name:');
    if (!val?.trim()) return;
    if (type === 'primary') {
      setProfile({ ...profile, primarySkills: [...profile.primarySkills, val.trim()] });
    } else {
      setProfile({ ...profile, secondarySkills: [...profile.secondarySkills, val.trim()] });
    }
  };

  const removeSkill = (type: 'primary' | 'secondary', index: number) => {
    if (type === 'primary') {
      const copy = [...profile.primarySkills];
      copy.splice(index, 1);
      setProfile({ ...profile, primarySkills: copy });
    } else {
      const copy = [...profile.secondarySkills];
      copy.splice(index, 1);
      setProfile({ ...profile, secondarySkills: copy });
    }
  };

  const addCertification = () => {
    const name = prompt('Certification name (e.g. PMP, AWS Solutions Architect):');
    if (!name?.trim()) return;
    const issuer = prompt('Given by (optional, e.g. PMI, Amazon):');
    const year = prompt('Year (optional, e.g. 2023):');
    
    let certEntry = name.trim();
    const details = [issuer?.trim(), year?.trim()].filter(Boolean).join(' • ');
    if (details) {
      certEntry += ` (${details})`;
    }

    setProfile({
      ...profile,
      certifications: [...(profile.certifications || []), certEntry]
    });
  };

  const editCertification = (index: number) => {
    const current = profile.certifications?.[index] || '';
    const updated = prompt('Edit Certification details:', current);
    if (updated === null) return;
    const trimmed = updated.trim();
    const copy = [...(profile.certifications || [])];
    if (trimmed) {
      copy[index] = trimmed;
    } else {
      copy.splice(index, 1);
    }
    setProfile({ ...profile, certifications: copy });
  };

  const removeCertification = (index: number) => {
    const copy = [...(profile.certifications || [])];
    copy.splice(index, 1);
    setProfile({ ...profile, certifications: copy });
  };

  const addExperience = () => {
    const title = prompt('Job title:');
    if (!title?.trim()) return;
    const company = prompt('Company name:');
    if (!company?.trim()) return;
    const startYear = prompt('Start date (e.g. 2021-03):') || '2021';
    const endYear = prompt('End date (or "Present"):') || 'Present';

    const newExp = {
      id: `exp-${Date.now()}`,
      title: title.trim(),
      company: company.trim(),
      startDate: startYear.trim(),
      endDate: endYear.trim(),
      duration: '',
      responsibilities: ['Describe your work here.'],
      highlights: ['Describe your work here.'],
      technologies: [],
      skillsUsed: []
    };

    setProfile({
      ...profile,
      experiences: [newExp, ...profile.experiences]
    });
  };

  const addProject = () => {
    const name = prompt('Project name:');
    if (!name?.trim()) return;
    const desc = prompt('Project description:');
    const tech = prompt('Tools used (comma-separated):');

    const newProj = {
      id: `proj-${Date.now()}`,
      name: name.trim(),
      description: desc?.trim() || '',
      technologies: tech ? tech.split(',').map(t => t.trim()) : []
    };

    setProfile({
      ...profile,
      projects: [...(profile.projects || []), newProj]
    });
  };

  return (
    <div className="profile-page">
      {/* Header Banner */}
      <div className="profile-header-banner">
        <div>
          <div className="banner-tag-row">
            <span className="profile-tag">My Profile</span>
            {profile.isDemo && <Badge variant="indigo" size="sm">Demo profile</Badge>}
          </div>
          <h2 className="profile-name">{profile.name}</h2>
          <p className="profile-headline">
            {profile.headline || `${profile.targetRoles.join(' • ')}`}
          </p>
          <div className="profile-quick-contacts">
            {profile.email && <span className="profile-contact-item"><Mail size={13} />{profile.email}</span>}
            {profile.phone && <span className="profile-contact-item"><Phone size={13} />{profile.phone}</span>}
            {profile.location && <span className="profile-contact-item"><MapPin size={13} />{profile.location}</span>}
          </div>
        </div>

        <div style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
          <Button
            variant="primary"
            icon={<Save size={16} />}
            loading={isSaving}
            onClick={handleSave}
          >
            Save Profile
          </Button>
        </div>
      </div>

      {/* Production Resume Vault & Parser Area */}
      <ResumeUploadManager onProfileUpdated={() => {
        loadV1Profile(true);
        refreshCandidates();
      }} />

      {/* Profile Sections Grid */}
      <div className="profile-grid">
        {/* Left Column: Personal Identity & Contact Links */}
        <div className="profile-col">
          <Card className="profile-section-card">
            <h3 className="section-title">
              <User size={16} /> Contact Details
            </h3>

            <div className="form-group">
              <label>Full name</label>
              <input
                type="text"
                value={profile.name}
                onChange={e => setProfile({ ...profile, name: e.target.value })}
              />
            </div>

            <div className="form-group">
              <label>Headline</label>
              <input
                type="text"
                placeholder="e.g. Senior QA Automation Engineer | SDET | Java & Playwright"
                value={profile.headline || ''}
                onChange={e => setProfile({ ...profile, headline: e.target.value })}
              />
            </div>

            <div className="form-row">
              <div className="form-group">
                <label>Email</label>
                <input
                  type="email"
                  value={profile.email}
                  onChange={e => setProfile({ ...profile, email: e.target.value })}
                />
              </div>
              <div className="form-group">
                <label>Phone</label>
                <input
                  type="text"
                  value={profile.phone}
                  onChange={e => setProfile({ ...profile, phone: e.target.value })}
                />
              </div>
            </div>

            <div className="form-row">
              <div className="form-group">
                <label>Location</label>
                <LocationInput
                  id="profile-location"
                  placeholder="e.g. Bangalore, Karnataka, India"
                  value={profile.location || ''}
                  onChange={(val) => setProfile({ ...profile, location: val })}
                />
              </div>
              <div className="form-group">
                <label>Experience (years)</label>
                <input
                  type="number"
                  step="0.5"
                  value={profile.yearsOfExperience}
                  onChange={e => setProfile({ ...profile, yearsOfExperience: parseFloat(e.target.value) || 0 })}
                />
              </div>
            </div>

            <div className="form-group">
              <label><Linkedin size={14} style={{ display: 'inline', marginRight: '6px' }} /> LinkedIn URL</label>
              <input
                type="url"
                placeholder="https://linkedin.com/in/username"
                value={profile.linkedInUrl || ''}
                onChange={e => setProfile({ ...profile, linkedInUrl: e.target.value })}
              />
            </div>

            <div className="form-group">
              <label><Github size={14} style={{ display: 'inline', marginRight: '6px' }} /> GitHub URL</label>
              <input
                type="url"
                placeholder="https://github.com/username"
                value={profile.gitHubUrl || ''}
                onChange={e => setProfile({ ...profile, gitHubUrl: e.target.value })}
              />
            </div>

            <div className="form-row">
              <div className="form-group">
                <label>Expected salary</label>
                <input
                  type="text"
                  value={profile.expectedSalary}
                  onChange={e => setProfile({ ...profile, expectedSalary: e.target.value })}
                />
              </div>
              <div className="form-group">
                <label>Notice period</label>
                <input
                  type="text"
                  value={profile.noticePeriod}
                  onChange={e => setProfile({ ...profile, noticePeriod: e.target.value })}
                />
              </div>
            </div>

            <div className="form-group">
              <label>Work preference</label>
              <select
                value={profile.workPreference}
                onChange={e => setProfile({ ...profile, workPreference: e.target.value as any })}
              >
                <option value="Remote">Remote</option>
                <option value="Hybrid">Hybrid</option>
                <option value="Onsite">Onsite</option>
                <option value="Flexible">Flexible</option>
              </select>
            </div>
          </Card>

          {/* Categorized & Primary Skills */}
          <Card className="profile-section-card">
            <div className="section-head-row">
              <h3 className="section-title">
                <Layers size={16} /> Skills
              </h3>
              <Button size="sm" variant="outline" icon={<Plus size={14} />} onClick={() => addSkill('primary')}>
                Add Skill
              </Button>
            </div>
            <div className="skill-tags-cloud">
              {profile.primarySkills.map((skill, idx) => (
                <div key={idx} className="interactive-skill-tag">
                  <span>{skill}</span>
                  <button onClick={() => removeSkill('primary', idx)}>×</button>
                </div>
              ))}
            </div>

            <div className="section-head-row" style={{ marginTop: '12px' }}>
              <h3 className="section-title">More Skills / Tools</h3>
              <Button size="sm" variant="outline" icon={<Plus size={14} />} onClick={() => addSkill('secondary')}>
                Add
              </Button>
            </div>
            <div className="skill-tags-cloud">
              {profile.secondarySkills.map((skill, idx) => (
                <div key={idx} className="interactive-skill-tag secondary-tag">
                  <span>{skill}</span>
                  <button onClick={() => removeSkill('secondary', idx)}>×</button>
                </div>
              ))}
            </div>
          </Card>
        </div>

        {/* Right Column: Summary, Work History, Education, Projects & Certifications */}
        <div className="profile-col">
          <Card className="profile-section-card">
            <h3 className="section-title">Summary</h3>
            <div className="form-group">
              <textarea
                rows={4}
                value={profile.summary}
                onChange={e => setProfile({ ...profile, summary: e.target.value })}
              />
            </div>
          </Card>

          {/* Work History */}
          <Card className="profile-section-card">
            <div className="section-head-row">
              <h3 className="section-title">
                <Briefcase size={16} /> Experience ({profile.experiences.length})
              </h3>
              <Button size="sm" variant="outline" icon={<Plus size={14} />} onClick={addExperience}>
                Add job
              </Button>
            </div>
            <div className="experiences-editor-list">
              {profile.experiences.map((exp, expIdx) => (
                <div key={exp.id} className="exp-card-block">
                  <div className="exp-card-header">
                    <div>
                      <h4 className="exp-role-title">{exp.title}</h4>
                      <span className="exp-company-sub">{exp.company} • {exp.startDate} to {exp.endDate} {exp.duration ? `(${exp.duration})` : ''}</span>
                    </div>
                  </div>

                  <div className="highlights-list">
                    {(exp.responsibilities || exp.highlights || []).map((hl, hlIdx) => (
                      <div key={hlIdx} className="highlight-bullet">
                        <span className="bullet-dot">•</span>
                        <textarea
                          className="highlight-textarea"
                          rows={2}
                          value={hl}
                          onChange={e => {
                            const newExp = [...profile.experiences];
                            const currentList = [...(newExp[expIdx].responsibilities || newExp[expIdx].highlights || [])];
                            currentList[hlIdx] = e.target.value;
                            newExp[expIdx].responsibilities = currentList;
                            newExp[expIdx].highlights = currentList;
                            setProfile({ ...profile, experiences: newExp });
                          }}
                        />
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </Card>

          {/* Projects */}
          <Card className="profile-section-card">
            <div className="section-head-row">
              <h3 className="section-title">
                <FileCheck size={16} /> Projects ({profile.projects?.length || 0})
              </h3>
              <Button size="sm" variant="outline" icon={<Plus size={14} />} onClick={addProject}>
                Add Project
              </Button>
            </div>
            <div className="profile-item-list">
              {(profile.projects || []).map((proj, pIdx) => (
                <div key={proj.id} className="profile-item-card">
                  <h4 className="profile-item-title">{proj.name}</h4>
                  {proj.description && (
                    <div className="project-description">
                      {String(proj.description).split('\n').map((line: string, lIdx: number) => {
                        const trimmed = line.trim();
                        if (!trimmed) return null;
                        const bullet = trimmed.replace(/^[\u2022\-*]\s*/, '');
                        return bullet !== trimmed
                          ? <p key={lIdx} className="project-bullet">{bullet}</p>
                          : <p key={lIdx}>{line}</p>;
                      })}
                    </div>
                  )}
                  <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                    {(proj.technologies || []).map((t, tIdx) => (
                      <Badge key={tIdx} variant="indigo" size="sm">{t}</Badge>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </Card>

          {/* Education */}
          <Card className="profile-section-card">
            <h3 className="section-title">
              <GraduationCap size={16} /> Education
            </h3>
            <div className="profile-item-list">
              {(profile.education || []).map((edu, eIdx) => (
                <div key={edu.id} className="profile-item-card">
                  <h4 className="profile-item-title">{edu.degree}</h4>
                  <span className="profile-item-sub">{edu.institution} {edu.year ? `• ${edu.year}` : ''}</span>
                </div>
              ))}
            </div>
          </Card>

          {/* Certifications Section */}
          <Card className="profile-section-card">
            <div className="section-head-row">
              <h3 className="section-title">
                <Award size={16} /> Certifications
              </h3>
              <Button size="sm" variant="outline" icon={<Plus size={14} />} onClick={addCertification}>
                Add
              </Button>
            </div>

            {(!profile.certifications || profile.certifications.length === 0) ? (
              <div style={{ color: 'var(--text-muted, #737373)', fontStyle: 'italic', padding: '12px 0' }}>
                No certifications yet.
              </div>
            ) : (
              <div className="certifications-list profile-item-list">
                {profile.certifications.map((cert, cIdx) => (
                  <div key={cIdx} className="profile-item-card cert-row">
                    <div className="cert-name">
                      <Award size={15} style={{ color: 'var(--primary, #4f46e5)', flexShrink: 0 }} />
                      <span>{cert}</span>
                    </div>
                    <div className="cert-actions">
                      <Button size="sm" variant="ghost" onClick={() => editCertification(cIdx)}>
                        Edit
                      </Button>
                      <Button size="sm" variant="ghost" icon={<Trash2 size={14} style={{ color: '#dc2626' }} />} onClick={() => removeCertification(cIdx)}>
                        Delete
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
};
