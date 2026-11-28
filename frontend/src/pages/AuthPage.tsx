import React, { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import { PilotMamaLogo } from '../components/branding/PilotMamaLogo';
import { normalizeApiError } from '../utils/errorUtils';
import { LocationInput } from '../components/common/LocationInput';
import {
  Mail,
  Lock,
  User as UserIcon,
  ArrowRight,
  AlertCircle,
  Loader2,
  Eye,
  EyeOff,
  CheckCircle2,
  KeyRound,
  ArrowLeft,
  RotateCw,
  Building2,
  Briefcase,
  Phone,
  MapPin,
  Globe,
  Users,
  Award
} from 'lucide-react';
import './AuthPage.css';

interface AuthPageProps {
  initialMode?: 'login' | 'register';
  onSuccess?: (user?: any) => void;
  onNavigateMode?: (mode: 'login' | 'register') => void;
}

type AuthMode = 'login' | 'register' | 'otp_verification' | 'forgot_password';
type LoginMethod = 'otp' | 'password';

export const AuthPage: React.FC<AuthPageProps> = ({
  initialMode = 'login',
  onSuccess,
  onNavigateMode
}) => {
  const {
    login,
    register,
    verifyOtp,
    requestOtp,
    resendOtp,
    resetPassword,
    loginWithGoogle,
    loginWithLinkedIn,
    error,
    clearError
  } = useAuth();

  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [loginMethod, setLoginMethod] = useState<LoginMethod>('otp');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [otpPurpose, setOtpPurpose] = useState<'SIGNUP' | 'LOGIN' | 'PASSWORD_RESET'>('SIGNUP');
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [socialLoading, setSocialLoading] = useState<'google' | 'linkedin' | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const [successNotice, setSuccessNotice] = useState<string | null>(null);

  // Role Selection for Registration (Candidate vs Employer)
  const [regRole, setRegRole] = useState<'CANDIDATE' | 'EMPLOYER'>('CANDIDATE');

  // Candidate Registration Fields
  const [candidateMobile, setCandidateMobile] = useState('');
  const [candidateLocation, setCandidateLocation] = useState('');
  const [candidateExperience, setCandidateExperience] = useState('');
  const [candidateDesignation, setCandidateDesignation] = useState('');

  // Employer Registration Fields
  const [employerContactPerson, setEmployerContactPerson] = useState('');
  const [employerWorkEmail, setEmployerWorkEmail] = useState('');
  const [employerMobile, setEmployerMobile] = useState('');
  const [employerCompanyName, setEmployerCompanyName] = useState('');
  const [employerCompanyWebsite, setEmployerCompanyWebsite] = useState('');
  const [employerIndustry, setEmployerIndustry] = useState('Technology & IT');
  const [employerCompanySize, setEmployerCompanySize] = useState('50-200');
  const [employerPassword, setEmployerPassword] = useState('');

  // Resend cooldown timer
  const [cooldown, setCooldown] = useState<number>(0);

  useEffect(() => {
    let timer: ReturnType<typeof setInterval>;
    if (cooldown > 0) {
      timer = setInterval(() => {
        setCooldown(prev => (prev > 0 ? prev - 1 : 0));
      }, 1000);
    }
    return () => clearInterval(timer);
  }, [cooldown]);

  const validateEmailFormat = (rawEmail: string): boolean => {
    const clean = rawEmail.trim().toLowerCase();
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    return Boolean(clean && emailRegex.test(clean));
  };

  /**
   * Handle Sign-Up Form Submission (Candidate or Employer)
   */
  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    setSuccessNotice(null);
    clearError();

    if (regRole === 'CANDIDATE') {
      const cleanEmail = email.trim().toLowerCase();
      if (!validateEmailFormat(cleanEmail)) {
        setLocalError('Enter a valid email address.');
        return;
      }
      if (!fullName.trim() || fullName.trim().length < 2) {
        setLocalError('Please enter your full name (minimum 2 characters).');
        return;
      }
      if (!candidateMobile.trim()) {
        setLocalError('Please enter your mobile phone number.');
        return;
      }
      if (!candidateLocation.trim()) {
        setLocalError('Please specify your current location (e.g. Bangalore, India).');
        return;
      }
      if (!candidateDesignation.trim()) {
        setLocalError('Please specify your current designation (e.g. QA Automation Engineer).');
        return;
      }
      if (password.length < 8) {
        setLocalError('Password must be at least 8 characters long.');
        return;
      }

      try {
        setIsSubmitting(true);
        const res = await register({
          role: 'CANDIDATE',
          email: cleanEmail,
          password,
          fullName: fullName.trim(),
          mobile: candidateMobile.trim(),
          phone: candidateMobile.trim(),
          location: candidateLocation.trim(),
          experience: Number(candidateExperience) || 0,
          designation: candidateDesignation.trim()
        });
        if (res && (res.requiresVerification || (res as any).requiresOtp)) {
          setOtpPurpose('SIGNUP');
          setOtpCode('');
          setCooldown(res.cooldownSeconds || 60);
          setSuccessNotice(res.message || 'Verification code sent to your email.');
          setMode('otp_verification');
        } else if (onSuccess) {
          onSuccess();
        }
      } catch (err: any) {
        handleAuthError(err);
      } finally {
        setIsSubmitting(false);
      }
    } else {
      // Employer Registration
      const cleanEmail = employerWorkEmail.trim().toLowerCase();
      if (!validateEmailFormat(cleanEmail)) {
        setLocalError('Enter a valid company work email address.');
        return;
      }
      if (!employerContactPerson.trim() || employerContactPerson.trim().length < 2) {
        setLocalError("Please enter the contact person's full name.");
        return;
      }
      if (!employerMobile.trim()) {
        setLocalError('Please enter your mobile number.');
        return;
      }
      if (!employerCompanyName.trim()) {
        setLocalError('Please enter your company name.');
        return;
      }
      if (!employerCompanyWebsite.trim()) {
        setLocalError('Please enter your company website URL (e.g. https://company.com).');
        return;
      }
      if (employerPassword.length < 8) {
        setLocalError('Password must be at least 8 characters long.');
        return;
      }

      try {
        setIsSubmitting(true);
        const res = await register({
          role: 'EMPLOYER',
          email: cleanEmail,
          workEmail: cleanEmail,
          password: employerPassword,
          fullName: employerContactPerson.trim(),
          contactPerson: employerContactPerson.trim(),
          mobile: employerMobile.trim(),
          phone: employerMobile.trim(),
          companyName: employerCompanyName.trim(),
          companyWebsite: employerCompanyWebsite.trim(),
          industry: employerIndustry,
          companySize: employerCompanySize
        });
        if (res && (res.requiresVerification || (res as any).requiresOtp)) {
          setOtpPurpose('SIGNUP');
          setOtpCode('');
          setCooldown(res.cooldownSeconds || 60);
          setSuccessNotice(res.message || 'Verification code sent to your work email.');
          setMode('otp_verification');
        } else if (onSuccess) {
          onSuccess();
        }
      } catch (err: any) {
        handleAuthError(err);
      } finally {
        setIsSubmitting(false);
      }
    }
  };

  const handleAuthError = (err: any) => {
    const normalized = normalizeApiError(err);
    let userMsg = normalized.message;
    if (normalized.code === 'CONFLICT' || userMsg.toLowerCase().includes('already exists')) {
      userMsg = 'An account already exists with this email. Please sign in.';
      setLocalError(userMsg);
      return;
    }

    if (
      normalized.code === 'EMAIL_SEND_FAILED' ||
      userMsg.toLowerCase().includes("couldn't deliver the verification code") ||
      userMsg.toLowerCase().includes('email delivery failed')
    ) {
      userMsg = "We couldn't deliver the verification code to your email. Please check your email address or try again in a few moments.";
      setLocalError(userMsg);
      return;
    }

    if (
      normalized.code === 'TOO_MANY_REQUESTS' ||
      userMsg.toLowerCase().includes('before requesting a new code') ||
      userMsg.toLowerCase().includes('wait')
    ) {
      const remaining = (err as any).details?.remainingSeconds || (err as any).details?.cooldownSeconds || 60;
      setOtpPurpose('SIGNUP');
      setOtpCode('');
      setCooldown(remaining);
      setSuccessNotice('A verification code was recently sent. Please enter the 6-digit code sent to your email.');
      setMode('otp_verification');
      return;
    }

    setLocalError(userMsg);
  };

  /**
   * Handle Passwordless Login (Send OTP)
   */
  const handleSendLoginOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    setSuccessNotice(null);
    clearError();

    const cleanEmail = email.trim().toLowerCase();
    if (!validateEmailFormat(cleanEmail)) {
      setLocalError('Enter a valid email address.');
      return;
    }

    try {
      setIsSubmitting(true);
      const res = await requestOtp({ email: cleanEmail, purpose: 'LOGIN' });
      setOtpPurpose('LOGIN');
      setOtpCode('');
      setCooldown(res.cooldownSeconds || 60);
      setSuccessNotice(res.message || 'Verification code sent to your email.');
      setMode('otp_verification');
    } catch (err: any) {
      const normalized = normalizeApiError(err);
      let userMsg = normalized.message;
      if (
        normalized.code === 'EMAIL_SEND_FAILED' ||
        userMsg.toLowerCase().includes("couldn't deliver the verification code") ||
        userMsg.toLowerCase().includes('email delivery failed')
      ) {
        userMsg = "We couldn't deliver the verification code to your email. Please check your email address or try again in a few moments.";
      } else if (
        normalized.code === 'TOO_MANY_REQUESTS' ||
        userMsg.toLowerCase().includes('before requesting a new code') ||
        userMsg.toLowerCase().includes('wait')
      ) {
        const remaining = (err as any).details?.remainingSeconds || (err as any).details?.cooldownSeconds || 60;
        setOtpPurpose('LOGIN');
        setOtpCode('');
        setCooldown(remaining);
        setSuccessNotice('A login code was recently sent. Please enter the 6-digit code sent to your email.');
        setMode('otp_verification');
        return;
      }
      setLocalError(userMsg || 'Unable to send verification code. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  /**
   * Handle Password Login
   */
  const handlePasswordLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    setSuccessNotice(null);
    clearError();

    const cleanEmail = email.trim().toLowerCase();
    if (!validateEmailFormat(cleanEmail)) {
      setLocalError('Enter a valid email address.');
      return;
    }

    if (!password) {
      setLocalError('Please enter your password.');
      return;
    }

    try {
      setIsSubmitting(true);
      const res = await login({ email: cleanEmail, password });

      // If account email is unverified, backend challenges with OTP
      if (res && res.requiresOtp) {
        setOtpPurpose('SIGNUP');
        setOtpCode('');
        setCooldown(res.cooldownSeconds || 60);
        setSuccessNotice('Your email is not yet verified. A 6-digit code has been sent to your inbox.');
        setMode('otp_verification');
        return;
      }

      if (onSuccess) {
        onSuccess();
      }
    } catch (err: any) {
      const normalized = normalizeApiError(err);
      let userMsg = normalized.message;
      if (normalized.code === 'UNAUTHORIZED' || userMsg.toLowerCase().includes('invalid email or password')) {
        userMsg = 'Incorrect email or password. Please verify and try again.';
      }
      setLocalError(userMsg);
    } finally {
      setIsSubmitting(false);
    }
  };

  /**
   * Handle OTP Verification
   */
  const handleVerifyOtpSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;

    setLocalError(null);
    setSuccessNotice(null);
    clearError();

    const cleanCode = otpCode.trim();
    if (!cleanCode || cleanCode.length !== 6 || !/^\d{6}$/.test(cleanCode)) {
      setLocalError('Please enter the 6-digit verification code.');
      return;
    }

    if (otpPurpose === 'PASSWORD_RESET') {
      if (!newPassword || newPassword.length < 8) {
        setLocalError('New password must be at least 8 characters long.');
        return;
      }
    }

    const abortController = new AbortController();
    let timeoutTriggered = false;
    const timeoutId = setTimeout(() => {
      timeoutTriggered = true;
      abortController.abort();
    }, 15000);

    try {
      setIsSubmitting(true);

      if (otpPurpose === 'PASSWORD_RESET') {
        await resetPassword({
          email: email.trim().toLowerCase(),
          code: cleanCode,
          newPassword
        }, { signal: abortController.signal });
        setSuccessNotice('Password reset successful! Please sign in with your new password.');
        setMode('login');
        setLoginMethod('password');
        setPassword('');
        return;
      }

      // SIGNUP or LOGIN verification
      await verifyOtp({
        email: email.trim().toLowerCase(),
        code: cleanCode,
        purpose: otpPurpose,
        fullName: fullName.trim() || undefined
      }, { signal: abortController.signal });

      if (onSuccess) {
        onSuccess();
      }
    } catch (err: any) {
      const isAbort = timeoutTriggered || err?.name === 'AbortError' || err?.code === 'ABORT_ERR';
      if (isAbort) {
        setLocalError('Verification request timed out. Please check your connection and try again.');
        return;
      }

      const normalized = normalizeApiError(err);
      let userMsg = normalized.message;
      if (userMsg.toLowerCase().includes('expired')) {
        userMsg = 'That code has expired. Request a new code.';
      } else if (userMsg.toLowerCase().includes('too many attempts')) {
        userMsg = 'Too many attempts. Please request a new code.';
      } else if (userMsg.toLowerCase().includes('incorrect code')) {
        userMsg = 'Incorrect code. Please try again.';
      }
      setLocalError(userMsg);
    } finally {
      clearTimeout(timeoutId);
      setIsSubmitting(false);
    }
  };

  /**
   * Resend OTP
   */
  const handleResendOtp = async () => {
    if (cooldown > 0) return;
    setLocalError(null);
    setSuccessNotice(null);
    clearError();

    try {
      setIsSubmitting(true);
      const res = await resendOtp({
        email: email.trim().toLowerCase(),
        purpose: otpPurpose
      });
      setCooldown(res.cooldownSeconds || 60);
      setSuccessNotice('Verification code sent to your email.');
    } catch (err: any) {
      const normalized = normalizeApiError(err);
      let userMsg = normalized.message;
      if (
        normalized.code === 'EMAIL_SEND_FAILED' ||
        userMsg.toLowerCase().includes("couldn't deliver the verification code") ||
        userMsg.toLowerCase().includes('email delivery failed')
      ) {
        setLocalError("We couldn't deliver the verification code to your email. Please try again in a few moments.");
      } else if (
        normalized.code === 'TOO_MANY_REQUESTS' ||
        normalized.message.toLowerCase().includes('wait')
      ) {
        const remaining = (err as any).details?.remainingSeconds || (err as any).details?.cooldownSeconds || 60;
        setCooldown(remaining);
        setSuccessNotice(normalized.message);
      } else {
        setLocalError(normalized.message || 'Unable to resend code. Please try again.');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  /**
   * Handle Forgot Password Request
   */
  const handleForgotPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    setSuccessNotice(null);
    clearError();

    const cleanEmail = email.trim().toLowerCase();
    if (!validateEmailFormat(cleanEmail)) {
      setLocalError('Enter a valid email address.');
      return;
    }

    try {
      setIsSubmitting(true);
      const res = await requestOtp({ email: cleanEmail, purpose: 'PASSWORD_RESET' });
      setOtpPurpose('PASSWORD_RESET');
      setOtpCode('');
      setNewPassword('');
      setCooldown(res.cooldownSeconds || 60);
      setSuccessNotice('If an account exists with this email, a verification code has been dispatched.');
      setMode('otp_verification');
    } catch (err: any) {
      const normalized = normalizeApiError(err);
      setLocalError(normalized.message || 'Unable to process password reset.');
    } finally {
      setIsSubmitting(false);
    }
  };

  /**
   * Google Sign-In with friendly fallback
   */
  const googleButtonRef = React.useRef<HTMLDivElement | null>(null);
  const [googleButtonReady, setGoogleButtonReady] = useState(false);
  const regRoleRef = React.useRef<'CANDIDATE' | 'EMPLOYER'>(regRole);
  useEffect(() => {
    regRoleRef.current = regRole;
  }, [regRole]);

  useEffect(() => {
    if (mode !== 'login' && mode !== 'register') return;
    const googleClientId = (import.meta as any).env?.VITE_GOOGLE_CLIENT_ID;
    if (!googleClientId) return;

    let cancelled = false;
    const initGoogleButton = async () => {
      try {
        if (!(window as any).google?.accounts?.id) {
          await new Promise<void>((resolve, reject) => {
            const existing = document.querySelector('script[src="https://accounts.google.com/gsi/client"]') as HTMLScriptElement | null;
            if (existing) {
              if ((window as any).google?.accounts?.id) {
                resolve();
                return;
              }
              existing.addEventListener('load', () => resolve(), { once: true });
              existing.addEventListener('error', () => reject(new Error('Failed to load Google Sign-In script')), { once: true });
              return;
            }
            const script = document.createElement('script');
            script.src = 'https://accounts.google.com/gsi/client';
            script.async = true;
            script.defer = true;
            script.onload = () => resolve();
            script.onerror = () => reject(new Error('Failed to load Google Sign-In script'));
            document.head.appendChild(script);
          });
        }

        if (cancelled) return;
        const googleId = (window as any).google?.accounts?.id;
        if (!googleId || !googleButtonRef.current) return;

        if (!(window as any).__pilotMamaGoogleInitialized) {
          googleId.initialize({
            client_id: googleClientId,
            callback: async (response: any) => {
              if (!response?.credential) {
                setLocalError('Google sign-in was cancelled or did not return a credential.');
                return;
              }
              try {
                setSocialLoading('google');
                setLocalError(null);
                clearError();
                const authedUser = await loginWithGoogle({ credential: response.credential, role: regRoleRef.current });
                onSuccess?.(authedUser);
              } catch (authErr: any) {
                setLocalError(authErr?.message || 'Google authentication failed. Please try again.');
              } finally {
                setSocialLoading(null);
              }
            }
          });
          (window as any).__pilotMamaGoogleInitialized = true;
        }

        googleButtonRef.current.innerHTML = '';
        googleId.renderButton(googleButtonRef.current, {
          theme: 'outline',
          size: 'large',
          width: 320,
          text: 'continue_with'
        });
        setGoogleButtonReady(true);
      } catch {
        // Fallback button remains available
      }
    };

    initGoogleButton();
    return () => {
      cancelled = true;
    };
  }, [mode, loginWithGoogle, onSuccess, clearError]);

  const handleGoogleSignIn = async () => {
    try {
      setSocialLoading('google');
      setLocalError(null);
      clearError();

      const googleClientId = (import.meta as any).env?.VITE_GOOGLE_CLIENT_ID;
      if (!googleClientId) {
        setLocalError('Google sign-in is temporarily unavailable. Please use email sign-in.');
        return;
      }

      // Dynamically load GIS script once if not already present
      if (!(window as any).google?.accounts?.id) {
        await new Promise<void>((resolve, reject) => {
          const existing = document.querySelector('script[src="https://accounts.google.com/gsi/client"]') as HTMLScriptElement | null;
          if (existing) {
            if ((window as any).google?.accounts?.id) {
              resolve();
              return;
            }
            existing.addEventListener('load', () => resolve(), { once: true });
            existing.addEventListener('error', () => reject(new Error('Failed to load Google Sign-In script')), { once: true });
            return;
          }
          const script = document.createElement('script');
          script.src = 'https://accounts.google.com/gsi/client';
          script.async = true;
          script.defer = true;
          script.onload = () => resolve();
          script.onerror = () => reject(new Error('Failed to load Google Sign-In script'));
          document.head.appendChild(script);
        });
      }

      const googleId = (window as any).google?.accounts?.id;
      if (!googleId) {
        setLocalError('Google sign-in failed to initialize. Please try again or use email sign-in.');
        return;
      }

      if (!(window as any).__pilotMamaGoogleInitialized) {
        googleId.initialize({
          client_id: googleClientId,
          callback: async (response: any) => {
            if (!response?.credential) {
              setLocalError('Google sign-in was cancelled or did not return a credential.');
              return;
            }
            try {
              setSocialLoading('google');
              await loginWithGoogle(response.credential);
              onSuccess?.();
            } catch (authErr: any) {
              setLocalError(authErr?.message || 'Google authentication failed. Please try again.');
            } finally {
              setSocialLoading(null);
            }
          }
        });
        (window as any).__pilotMamaGoogleInitialized = true;
      }

      googleId.prompt((notification: any) => {
        if (notification.isNotDisplayed() || notification.isSkippedMoment()) {
          setLocalError('Google sign-in popup was dismissed or blocked. Please try again.');
          setSocialLoading(null);
        }
      });
    } catch (err: any) {
      setLocalError(err?.message || 'Google sign-in is temporarily unavailable. Please use email sign-in.');
    } finally {
      setSocialLoading(null);
    }
  };

  /**
   * LinkedIn Sign-In with friendly fallback
   */
  const handleLinkedInSignIn = async () => {
    try {
      setSocialLoading('linkedin');
      setLocalError(null);
      clearError();

      const linkedInClientId = (import.meta as any).env?.VITE_LINKEDIN_CLIENT_ID;

      // Clean administrator/configuration fallback
      if (!linkedInClientId) {
        setLocalError('LinkedIn sign-in is temporarily unavailable. Please use email sign-in.');
        return;
      }

      const redirectUri = encodeURIComponent(`${window.location.origin}/auth/linkedin/callback`);
      const scope = encodeURIComponent('openid profile email');
      const state = encodeURIComponent(Math.random().toString(36).substring(2));
      window.location.href = `https://www.linkedin.com/oauth/v2/authorization?response_type=code&client_id=${linkedInClientId}&redirect_uri=${redirectUri}&scope=${scope}&state=${state}`;
    } catch (err: any) {
      setLocalError('LinkedIn sign-in is temporarily unavailable. Please use email sign-in.');
    } finally {
      setSocialLoading(null);
    }
  };

  const switchMode = (newMode: 'login' | 'register') => {
    setMode(newMode);
    setCooldown(0);
    setLocalError(null);
    setSuccessNotice(null);
    clearError();
    if (onNavigateMode) {
      onNavigateMode(newMode);
    }
  };

  const rawError = localError || error;
  const isCooldownMsg = Boolean(rawError && (rawError.toLowerCase().includes('before requesting a new code') || rawError.toLowerCase().includes('wait')));
  const activeError = (isCooldownMsg && (mode === 'register' || mode === 'login')) ? null : rawError;

  return (
    <div className="auth-card" role="region" aria-label="Pilot Mama Authentication">
      {/* Brand & Heading */}
      <div className="auth-header">
        <div className="auth-logo-center">
          <PilotMamaLogo variant="full" size="md" />
        </div>
        <h1 className="auth-title">
          {mode === 'otp_verification'
            ? 'Verify Your Email'
            : mode === 'forgot_password'
              ? 'Reset Your Password'
              : mode === 'login'
                ? 'Welcome Back'
                : 'Create Your Account'}
        </h1>
        <p className="auth-subtitle">
          {mode === 'otp_verification'
            ? `Enter the 6-digit verification code sent to ${email}`
            : mode === 'forgot_password'
              ? 'Enter your registered email to receive a password reset code.'
              : mode === 'login'
                ? 'Sign in to access your AI job tracker and tailored resume pipeline.'
                : 'Join Pilot Mama to navigate your career with zero-fabrication AI.'}
        </p>
      </div>

      {/* Notifications & Error State */}
      {activeError && (
        <div className="auth-error-banner" role="alert">
          <AlertCircle size={18} className="auth-error-icon" />
          <div className="auth-error-content">
            <span className="auth-error-text">{activeError}</span>
            {activeError.includes('already exists') && (
              <button
                type="button"
                className="auth-error-action-btn"
                onClick={() => {
                  const targetEmail = regRole === 'EMPLOYER' ? (employerWorkEmail.trim() || email.trim()) : email.trim();
                  if (targetEmail) {
                    setEmail(targetEmail);
                  }
                  switchMode('login');
                  setLoginMethod('password');
                }}
              >
                Sign In
              </button>
            )}
          </div>
        </div>
      )}

      {successNotice && (
        <div className="auth-success-banner" role="status">
          <CheckCircle2 size={18} className="auth-success-icon" />
          <span className="auth-success-text">{successNotice}</span>
        </div>
      )}

      {/* MODE 1: OTP VERIFICATION */}
      {mode === 'otp_verification' && (
        <form className="auth-form" onSubmit={handleVerifyOtpSubmit} noValidate>
          <div className="auth-field">
            <label className="auth-label" htmlFor="auth-otp">
              6-Digit Verification Code
            </label>
            <div className="auth-input-wrap">
              <KeyRound size={18} className="auth-input-icon" aria-hidden="true" />
              <input
                id="auth-otp"
                name="otp"
                type="text"
                required
                maxLength={6}
                autoFocus
                className="auth-input auth-otp-input"
                placeholder="123456"
                value={otpCode}
                onChange={e => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                disabled={isSubmitting}
                autoComplete="one-time-code"
              />
            </div>
            <div className="auth-resend-row">
              <span className="auth-resend-text">Didn't receive the code?</span>
              <button
                type="button"
                className="auth-link-btn"
                onClick={handleResendOtp}
                disabled={isSubmitting || cooldown > 0}
                aria-disabled={isSubmitting || cooldown > 0}
              >
                <RotateCw size={13} className={isSubmitting ? 'spinning' : ''} />
                <span>{cooldown > 0 ? `Resend in ${cooldown}s` : 'Resend Code'}</span>
              </button>
            </div>
          </div>

          {otpPurpose === 'PASSWORD_RESET' && (
            <div className="auth-field">
              <label className="auth-label" htmlFor="auth-new-password">
                New Password
              </label>
              <div className="auth-input-wrap">
                <Lock size={18} className="auth-input-icon" aria-hidden="true" />
                <input
                  id="auth-new-password"
                  name="newPassword"
                  type={showPassword ? 'text' : 'password'}
                  required
                  className="auth-input"
                  placeholder="At least 8 characters"
                  value={newPassword}
                  onChange={e => setNewPassword(e.target.value)}
                  disabled={isSubmitting}
                />
                <button
                  type="button"
                  className="auth-password-toggle"
                  onClick={() => setShowPassword(prev => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
            </div>
          )}

          <button
            type="submit"
            className="auth-submit-btn"
            disabled={isSubmitting || otpCode.length !== 6}
          >
            {isSubmitting ? (
              <>
                <Loader2 size={18} className="spinning" />
                <span>Verifying...</span>
              </>
            ) : (
              <>
                <span>{otpPurpose === 'PASSWORD_RESET' ? 'Reset Password' : 'Verify & Continue'}</span>
                <ArrowRight size={18} />
              </>
            )}
          </button>

          <button
            type="button"
            className="auth-back-btn"
            onClick={() => {
              setMode(otpPurpose === 'SIGNUP' ? 'register' : 'login');
              setCooldown(0);
              setLocalError(null);
              setSuccessNotice(null);
              setOtpCode('');
            }}
          >
            <ArrowLeft size={14} /> Back to {otpPurpose === 'SIGNUP' ? 'Sign Up' : 'Sign In'}
          </button>
        </form>
      )}

      {/* MODE 2: FORGOT PASSWORD REQUEST */}
      {mode === 'forgot_password' && (
        <form className="auth-form" onSubmit={handleForgotPasswordSubmit} noValidate>
          <div className="auth-field">
            <label className="auth-label" htmlFor="auth-email-forgot">
              Registered Email Address
            </label>
            <div className="auth-input-wrap">
              <Mail size={18} className="auth-input-icon" aria-hidden="true" />
              <input
                id="auth-email-forgot"
                name="email"
                type="email"
                required
                className="auth-input"
                placeholder="you@domain.com"
                value={email}
                onChange={e => { setEmail(e.target.value); if (cooldown > 0) setCooldown(0); if (localError) setLocalError(null); }}
                disabled={isSubmitting}
                autoComplete="email"
              />
            </div>
          </div>

          <button
            type="submit"
            className="auth-submit-btn"
            disabled={isSubmitting || !email}
          >
            {isSubmitting ? (
              <>
                <Loader2 size={18} className="spinning" />
                <span>Sending Code...</span>
              </>
            ) : (
              <>
                <span>Send Verification Code</span>
                <ArrowRight size={18} />
              </>
            )}
          </button>

          <button
            type="button"
            className="auth-back-btn"
            onClick={() => {
              setMode('login');
              setLocalError(null);
            }}
          >
            <ArrowLeft size={14} /> Back to Sign In
          </button>
        </form>
      )}

      {/* MODE 3: LOGIN / SIGNUP MAIN */}
      {(mode === 'login' || mode === 'register') && (
        <>
          {/* Account Type Selection (applies to both Google OAuth & Email flows) */}
          <div className="auth-role-tabs" role="tablist" aria-label="Account type" style={{ marginBottom: '0.75rem' }}>
            <button
              type="button"
              role="tab"
              aria-selected={regRole === 'CANDIDATE'}
              className={`auth-role-tab ${regRole === 'CANDIDATE' ? 'active' : ''}`}
              onClick={() => {
                setRegRole('CANDIDATE');
                setLocalError(null);
              }}
            >
              <Users size={15} />
              <span>Continue as Candidate</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={regRole === 'EMPLOYER'}
              className={`auth-role-tab ${regRole === 'EMPLOYER' ? 'active' : ''}`}
              onClick={() => {
                setRegRole('EMPLOYER');
                setLocalError(null);
              }}
            >
              <Briefcase size={15} />
              <span>Continue as Employer</span>
            </button>
          </div>

          {/* Social Authentication: Google & LinkedIn */}
          <div className="auth-social-group">
            <div
              ref={googleButtonRef}
              className="google-gsi-button-container"
              style={{ display: googleButtonReady ? 'flex' : 'none', justifyContent: 'center', width: '100%' }}
            />
            {!googleButtonReady && (
            <button
              type="button"
              className="auth-social-btn google-btn"
              onClick={handleGoogleSignIn}
              disabled={isSubmitting || Boolean(socialLoading)}
              aria-label="Continue with Google"
            >
              {socialLoading === 'google' ? (
                <Loader2 size={18} className="spinning" />
              ) : (
                <svg className="social-icon" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
                  <path
                    fill="#4285F4"
                    d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
                  />
                </svg>
              )}
              <span>{socialLoading === 'google' ? 'Connecting to Google...' : 'Continue with Google'}</span>
            </button>
            )}

            <button
              type="button"
              className="auth-social-btn linkedin-btn"
              onClick={handleLinkedInSignIn}
              disabled={isSubmitting || Boolean(socialLoading)}
              aria-label="Continue with LinkedIn"
            >
              {socialLoading === 'linkedin' ? (
                <Loader2 size={18} className="spinning" />
              ) : (
                <svg className="social-icon" viewBox="0 0 24 24" width="18" height="18" fill="#0A66C2" aria-hidden="true">
                  <path d="M19 0h-14c-2.761 0-5 2.239-5 5v14c0 2.761 2.239 5 5 5h14c2.762 0 5-2.239 5-5v-14c0-2.761-2.238-5-5-5zm-11 19h-3v-11h3v11zm-1.5-12.268c-.966 0-1.75-.79-1.75-1.764s.784-1.764 1.75-1.764 1.75.79 1.75 1.764-.783 1.764-1.75 1.764zm13.5 12.268h-3v-5.604c0-3.368-4-3.113-4 0v5.604h-3v-11h3v1.765c1.396-2.586 7-2.777 7 2.476v6.759z" />
                </svg>
              )}
              <span>{socialLoading === 'linkedin' ? 'Connecting to LinkedIn...' : 'Continue with LinkedIn'}</span>
            </button>
          </div>

          {/* Divider */}
          <div className="auth-divider" role="separator">
            <span className="auth-divider-line" />
            <span className="auth-divider-text">
              {mode === 'login' ? 'or continue with email' : 'or sign up with email'}
            </span>
            <span className="auth-divider-line" />
          </div>

          {/* Role Selection Tabs for Registration */}
          {mode === 'register' && (
            <div className="auth-role-tabs" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={regRole === 'CANDIDATE'}
                className={`auth-role-tab ${regRole === 'CANDIDATE' ? 'active' : ''}`}
                onClick={() => {
                  setRegRole('CANDIDATE');
                  setLocalError(null);
                }}
              >
                <UserIcon size={16} />
                <span>I am a Candidate</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={regRole === 'EMPLOYER'}
                className={`auth-role-tab ${regRole === 'EMPLOYER' ? 'active' : ''}`}
                onClick={() => {
                  setRegRole('EMPLOYER');
                  setLocalError(null);
                }}
              >
                <Building2 size={16} />
                <span>I am an Employer / Recruiter</span>
              </button>
            </div>
          )}

          {/* Login Method Sub-Toggle (OTP vs Password) */}
          {mode === 'login' && (
            <div className="auth-method-tabs" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={loginMethod === 'otp'}
                className={`auth-method-tab ${loginMethod === 'otp' ? 'active' : ''}`}
                onClick={() => setLoginMethod('otp')}
              >
                Email Code (Passwordless)
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={loginMethod === 'password'}
                className={`auth-method-tab ${loginMethod === 'password' ? 'active' : ''}`}
                onClick={() => setLoginMethod('password')}
              >
                Password
              </button>
            </div>
          )}

          {/* Form */}
          <form
            className="auth-form"
            onSubmit={
              mode === 'register'
                ? handleRegisterSubmit
                : loginMethod === 'otp'
                  ? handleSendLoginOtp
                  : handlePasswordLoginSubmit
            }
            noValidate
          >
            {/* 1. CANDIDATE REGISTRATION FIELDS */}
            {mode === 'register' && regRole === 'CANDIDATE' && (
              <>
                <div className="auth-field">
                  <label className="auth-label" htmlFor="auth-fullName">
                    Full Name
                  </label>
                  <div className="auth-input-wrap">
                    <UserIcon size={18} className="auth-input-icon" aria-hidden="true" />
                    <input
                      id="auth-fullName"
                      name="fullName"
                      type="text"
                      required
                      className="auth-input"
                      placeholder="e.g. Syed Salman A"
                      value={fullName}
                      onChange={e => { setFullName(e.target.value); if (localError) setLocalError(null); }}
                      disabled={isSubmitting || Boolean(socialLoading)}
                      autoComplete="name"
                    />
                  </div>
                </div>

                <div className="auth-field">
                  <label className="auth-label" htmlFor="auth-email">
                    Email Address
                  </label>
                  <div className="auth-input-wrap">
                    <Mail size={18} className="auth-input-icon" aria-hidden="true" />
                    <input
                      id="auth-email"
                      name="email"
                      type="email"
                      required
                      className="auth-input"
                      placeholder="you@domain.com"
                      value={email}
                      onChange={e => setEmail(e.target.value)}
                      disabled={isSubmitting || Boolean(socialLoading)}
                      autoComplete="email"
                    />
                  </div>
                </div>

                <div className="auth-field">
                  <label className="auth-label" htmlFor="auth-candidate-mobile">
                    Mobile Number
                  </label>
                  <div className="auth-input-wrap">
                    <Phone size={18} className="auth-input-icon" aria-hidden="true" />
                    <input
                      id="auth-candidate-mobile"
                      name="mobile"
                      type="tel"
                      required
                      className="auth-input"
                      placeholder="+91 98765 43210"
                      value={candidateMobile}
                      onChange={e => setCandidateMobile(e.target.value)}
                      disabled={isSubmitting}
                      autoComplete="tel"
                    />
                  </div>
                </div>

                <div className="auth-field">
                  <label className="auth-label" htmlFor="auth-candidate-location">
                    Current Location
                  </label>
                  <LocationInput
                    id="auth-candidate-location"
                    name="location"
                    required
                    inputClassName="auth-input"
                    placeholder="e.g. Bangalore, Karnataka, India"
                    value={candidateLocation}
                    onChange={setCandidateLocation}
                    disabled={isSubmitting}
                  />
                </div>

                <div className="auth-grid-2">
                  <div className="auth-field">
                    <label className="auth-label" htmlFor="auth-candidate-designation">
                      Current Designation
                    </label>
                    <div className="auth-input-wrap">
                      <Briefcase size={18} className="auth-input-icon" aria-hidden="true" />
                      <input
                        id="auth-candidate-designation"
                        name="designation"
                        type="text"
                        required
                        className="auth-input"
                        placeholder="e.g. Software Engineer"
                        value={candidateDesignation}
                        onChange={e => setCandidateDesignation(e.target.value)}
                        disabled={isSubmitting}
                      />
                    </div>
                  </div>

                  <div className="auth-field">
                    <label className="auth-label" htmlFor="auth-candidate-experience">
                      Experience (Years)
                    </label>
                    <div className="auth-input-wrap">
                      <Award size={18} className="auth-input-icon" aria-hidden="true" />
                      <input
                        id="auth-candidate-experience"
                        name="experience"
                        type="number"
                        min="0"
                        max="40"
                        required
                        className="auth-input"
                        placeholder="e.g. 3"
                        value={candidateExperience}
                        onChange={e => setCandidateExperience(e.target.value)}
                        disabled={isSubmitting}
                      />
                    </div>
                  </div>
                </div>

                <div className="auth-field">
                  <div className="auth-field-header">
                    <label className="auth-label" htmlFor="auth-password">
                      Create Password
                    </label>
                  </div>
                  <div className="auth-input-wrap">
                    <Lock size={18} className="auth-input-icon" aria-hidden="true" />
                    <input
                      id="auth-password"
                      name="password"
                      type={showPassword ? 'text' : 'password'}
                      required
                      className="auth-input auth-password-input"
                      placeholder="At least 8 characters"
                      value={password}
                      onChange={e => { setPassword(e.target.value); if (localError) setLocalError(null); }}
                      disabled={isSubmitting}
                      autoComplete="new-password"
                    />
                    <button
                      type="button"
                      className="auth-password-toggle"
                      onClick={() => setShowPassword(prev => !prev)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                    >
                      {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                    </button>
                  </div>
                </div>
              </>
            )}

            {/* 2. EMPLOYER REGISTRATION FIELDS */}
            {mode === 'register' && regRole === 'EMPLOYER' && (
              <>
                <div className="auth-field">
                  <label className="auth-label" htmlFor="auth-employer-contact">
                    Contact Person's Full Name
                  </label>
                  <div className="auth-input-wrap">
                    <UserIcon size={18} className="auth-input-icon" aria-hidden="true" />
                    <input
                      id="auth-employer-contact"
                      name="contactPerson"
                      type="text"
                      required
                      className="auth-input"
                      placeholder="e.g. Ramesh Chandra (HR Director)"
                      value={employerContactPerson}
                      onChange={e => setEmployerContactPerson(e.target.value)}
                      disabled={isSubmitting}
                    />
                  </div>
                </div>

                <div className="auth-field">
                  <label className="auth-label" htmlFor="auth-employer-email">
                    Official Work Email
                  </label>
                  <div className="auth-input-wrap">
                    <Mail size={18} className="auth-input-icon" aria-hidden="true" />
                    <input
                      id="auth-employer-email"
                      name="workEmail"
                      type="email"
                      required
                      className="auth-input"
                      placeholder="recruiter@company.com"
                      value={employerWorkEmail}
                      onChange={e => setEmployerWorkEmail(e.target.value)}
                      disabled={isSubmitting}
                    />
                  </div>
                </div>

                <div className="auth-field">
                  <label className="auth-label" htmlFor="auth-employer-mobile">
                    Mobile / Contact Number
                  </label>
                  <div className="auth-input-wrap">
                    <Phone size={18} className="auth-input-icon" aria-hidden="true" />
                    <input
                      id="auth-employer-mobile"
                      name="employerMobile"
                      type="tel"
                      required
                      className="auth-input"
                      placeholder="+91 99887 76655"
                      value={employerMobile}
                      onChange={e => setEmployerMobile(e.target.value)}
                      disabled={isSubmitting}
                    />
                  </div>
                </div>

                <div className="auth-grid-2">
                  <div className="auth-field">
                    <label className="auth-label" htmlFor="auth-employer-company">
                      Company Name
                    </label>
                    <div className="auth-input-wrap">
                      <Building2 size={18} className="auth-input-icon" aria-hidden="true" />
                      <input
                        id="auth-employer-company"
                        name="companyName"
                        type="text"
                        required
                        className="auth-input"
                        placeholder="ABC Technologies"
                        value={employerCompanyName}
                        onChange={e => setEmployerCompanyName(e.target.value)}
                        disabled={isSubmitting}
                      />
                    </div>
                  </div>

                  <div className="auth-field">
                    <label className="auth-label" htmlFor="auth-employer-website">
                      Company Website
                    </label>
                    <div className="auth-input-wrap">
                      <Globe size={18} className="auth-input-icon" aria-hidden="true" />
                      <input
                        id="auth-employer-website"
                        name="companyWebsite"
                        type="url"
                        required
                        className="auth-input"
                        placeholder="https://abctech.com"
                        value={employerCompanyWebsite}
                        onChange={e => setEmployerCompanyWebsite(e.target.value)}
                        disabled={isSubmitting}
                      />
                    </div>
                  </div>
                </div>

                <div className="auth-grid-2">
                  <div className="auth-field">
                    <label className="auth-label" htmlFor="auth-employer-industry">
                      Industry
                    </label>
                    <div className="auth-input-wrap">
                      <Briefcase size={18} className="auth-input-icon" aria-hidden="true" />
                      <input
                        id="auth-employer-industry"
                        name="industry"
                        type="text"
                        required
                        className="auth-input"
                        placeholder="Information Technology"
                        value={employerIndustry}
                        onChange={e => setEmployerIndustry(e.target.value)}
                        disabled={isSubmitting}
                      />
                    </div>
                  </div>

                  <div className="auth-field">
                    <label className="auth-label" htmlFor="auth-employer-size">
                      Company Size
                    </label>
                    <div className="auth-input-wrap">
                      <Users size={18} className="auth-input-icon" aria-hidden="true" />
                      <select
                        id="auth-employer-size"
                        name="companySize"
                        className="auth-input"
                        value={employerCompanySize}
                        onChange={e => setEmployerCompanySize(e.target.value)}
                        disabled={isSubmitting}
                      >
                        <option value="1-10">1-10 employees</option>
                        <option value="11-50">11-50 employees</option>
                        <option value="50-200">50-200 employees</option>
                        <option value="200-500">200-500 employees</option>
                        <option value="500-1000">500-1,000 employees</option>
                        <option value="1000+">1,000+ employees</option>
                      </select>
                    </div>
                  </div>
                </div>

                <div className="auth-field">
                  <div className="auth-field-header">
                    <label className="auth-label" htmlFor="auth-employer-password">
                      Create Password
                    </label>
                  </div>
                  <div className="auth-input-wrap">
                    <Lock size={18} className="auth-input-icon" aria-hidden="true" />
                    <input
                      id="auth-employer-password"
                      name="employerPassword"
                      type={showPassword ? 'text' : 'password'}
                      required
                      className="auth-input auth-password-input"
                      placeholder="At least 8 characters"
                      value={employerPassword}
                      onChange={e => setEmployerPassword(e.target.value)}
                      disabled={isSubmitting}
                      autoComplete="new-password"
                    />
                    <button
                      type="button"
                      className="auth-password-toggle"
                      onClick={() => setShowPassword(prev => !prev)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                    >
                      {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                    </button>
                  </div>
                </div>
              </>
            )}

            {/* 3. SIGN IN FIELDS (EMAIL & OPTIONAL PASSWORD) */}
            {mode === 'login' && (
              <>
                <div className="auth-field">
                  <label className="auth-label" htmlFor="auth-email">
                    Email Address
                  </label>
                  <div className="auth-input-wrap">
                    <Mail size={18} className="auth-input-icon" aria-hidden="true" />
                    <input
                      id="auth-email"
                      name="email"
                      type="email"
                      required
                      className="auth-input"
                      placeholder="you@domain.com"
                      value={email}
                      onChange={e => setEmail(e.target.value)}
                      disabled={isSubmitting || Boolean(socialLoading)}
                      autoComplete="email"
                    />
                  </div>
                </div>

                {loginMethod === 'password' && (
                  <div className="auth-field">
                    <div className="auth-field-header">
                      <label className="auth-label" htmlFor="auth-password">
                        Password
                      </label>
                      <button
                        type="button"
                        className="auth-forgot-link"
                        onClick={() => {
                          setMode('forgot_password');
                          setLocalError(null);
                        }}
                      >
                        Forgot password?
                      </button>
                    </div>
                    <div className="auth-input-wrap">
                      <Lock size={18} className="auth-input-icon" aria-hidden="true" />
                      <input
                        id="auth-password"
                        name="password"
                        type={showPassword ? 'text' : 'password'}
                        required
                        className="auth-input auth-password-input"
                        placeholder="Enter your password"
                        value={password}
                        onChange={e => { setPassword(e.target.value); if (localError) setLocalError(null); }}
                        disabled={isSubmitting || Boolean(socialLoading)}
                        autoComplete="current-password"
                      />
                      <button
                        type="button"
                        className="auth-password-toggle"
                        onClick={() => setShowPassword(prev => !prev)}
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        title={showPassword ? 'Hide password' : 'Show password'}
                      >
                        {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}

            <button
              type="submit"
              className="auth-submit-btn"
              disabled={isSubmitting || Boolean(socialLoading)}
            >
              {isSubmitting ? (
                <>
                  <Loader2 size={18} className="spinning" />
                  <span>
                    {mode === 'register'
                      ? 'Creating Account...'
                      : loginMethod === 'otp'
                        ? 'Sending Code...'
                        : 'Signing in...'}
                  </span>
                </>
              ) : (
                <>
                  <span>
                    {mode === 'register'
                      ? 'Create Account'
                      : loginMethod === 'otp'
                        ? 'Send Verification Code'
                        : 'Sign In'}
                  </span>
                  <ArrowRight size={18} />
                </>
              )}
            </button>
          </form>

          {/* Switch between Login and Register */}
          <div className="auth-footer">
            {mode === 'login' ? (
              <p className="auth-switch-prompt">
                Don't have an account?{' '}
                <button
                  type="button"
                  className="auth-switch-btn"
                  onClick={() => switchMode('register')}
                >
                  Sign up
                </button>
              </p>
            ) : (
              <p className="auth-switch-prompt">
                Already have an account?{' '}
                <button
                  type="button"
                  className="auth-switch-btn"
                  onClick={() => switchMode('login')}
                >
                  Sign in
                </button>
              </p>
            )}
          </div>
        </>
      )}
    </div>
  );
};
