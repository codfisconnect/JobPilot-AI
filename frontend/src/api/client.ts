import type { User, AuthResponse, RegisterResponse, OtpResponse, ApiError } from '../types/auth';
import { API_V1_BASE } from './config';
import type { CanonicalJob } from '../types/job.types';
import type {
  AdminCandidateItem,
  AdminResumeItem,
  AdminJobItem,
  AdminApplicationItem,
  AdminEmployerItem,
  AdminPaymentItem,
  AdminSubscriptionItem,
  AdminCreditsData
} from '../types/admin';

export interface ApiResponsePagination {
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface PaginatedResponse<T> {
  data: T[];
  pagination: ApiResponsePagination;
}


export class ApiClient {
  // Access token lives in memory only. The refresh token is never exposed to
  // JS: it travels solely in the backend's httpOnly cookie (credentials:
  // 'include' on every request), and session restore on reload goes through
  // POST /auth/refresh. Legacy localStorage tokens are purged on startup.
  private accessToken: string | null = null;

  constructor() {
    if (typeof window !== 'undefined') {
      localStorage.removeItem('pilotmama_access_token');
      localStorage.removeItem('pilotmama_refresh_token');
    }
  }
  private memoryCache = new Map<string, { data: any; expiry: number }>();
  private inflightRequests = new Map<string, Promise<any>>();
  private static readonly MAX_CACHE_ENTRIES = 50;
  /** Bounded LRU-ish cache: refresh recency, evict oldest beyond cap. */
  private setCache(key: string, data: any, ttlMs: number) {
    this.memoryCache.delete(key);
    this.memoryCache.set(key, { data, expiry: Date.now() + ttlMs });
    while (this.memoryCache.size > ApiClient.MAX_CACHE_ENTRIES) {
      const oldest = this.memoryCache.keys().next().value;
      if (oldest === undefined) break;
      this.memoryCache.delete(oldest);
    }
  }
  private onUserRefreshedCallbacks: Array<(user: User) => void> = [];
  private onAuthClearedCallbacks: Array<() => void> = [];

  onUserRefreshed(callback: (user: User) => void): () => void {
    this.onUserRefreshedCallbacks.push(callback);
    return () => {
      this.onUserRefreshedCallbacks = this.onUserRefreshedCallbacks.filter(cb => cb !== callback);
    };
  }

  onAuthCleared(callback: () => void): () => void {
    this.onAuthClearedCallbacks.push(callback);
    return () => {
      this.onAuthClearedCallbacks = this.onAuthClearedCallbacks.filter(cb => cb !== callback);
    };
  }

  private notifyUserRefreshed(user: User): void {
    for (const cb of this.onUserRefreshedCallbacks) {
      try {
        cb(user);
      } catch (e) {
        console.error("Error in onUserRefreshed callback", e);
      }
    }
  }

  private notifyAuthCleared(): void {
    for (const cb of this.onAuthClearedCallbacks) {
      try {
        cb();
      } catch (e) {
        console.error("Error in onAuthCleared callback", e);
      }
    }
  }

  setToken(token: string | null) {
    this.accessToken = token;
    this.memoryCache.clear();
    this.inflightRequests.clear();
    if (!token && typeof window !== 'undefined') {
      // Purge any legacy persisted tokens from older builds.
      localStorage.removeItem('pilotmama_access_token');
      localStorage.removeItem('pilotmama_refresh_token');
    }
  }

  getToken(): string | null {
    return this.accessToken;
  }

  getApiUrl(): string {
    return API_V1_BASE;
  }

  private async request<T>(endpoint: string, options: RequestInit = {}, isRetry: boolean = false): Promise<T> {
    // If a refresh is currently inflight, await it so this request sends the freshest token
    if (this.refreshPromise && endpoint !== '/auth/refresh' && endpoint !== '/auth/login') {
      try {
        await this.refreshPromise;
      } catch {
        // Refresh failed, proceed to try request or handle 401
      }
    }

    const headers = new Headers(options.headers || {});
    headers.set('Content-Type', 'application/json');

    if (this.accessToken) {
      headers.set('Authorization', `Bearer ${this.accessToken}`);
    }

    const res = await fetch(`${API_V1_BASE}${endpoint}`, {
      ...options,
      headers,
      credentials: 'include' // Important for HttpOnly refresh cookie exchange
    });

    if (res.status === 401 && !isRetry && endpoint !== '/auth/refresh' && endpoint !== '/auth/login') {
      try {
        await this.refresh();
        const retryHeaders = new Headers(options.headers || {});
        retryHeaders.set('Content-Type', 'application/json');
        if (this.accessToken) {
          retryHeaders.set('Authorization', `Bearer ${this.accessToken}`);
        }
        return this.request<T>(endpoint, { ...options, headers: retryHeaders }, true);
      } catch (refreshErr) {
        this.setToken(null);
        this.notifyAuthCleared();
      }
    }

    const json = await res.json().catch(() => ({}));

    if (!res.ok || json.success === false) {
      const error: ApiError = {
        ...(json.error || {
          code: `HTTP_${res.status}`,
          message: json.message || 'An unexpected error occurred'
        }),
        status: res.status
      };
      throw error;
    }

    return json.data as T;
  }
  private async requestRaw<T = any>(endpoint: string, options: RequestInit = {}, isRetry: boolean = false): Promise<T> {
    if (this.refreshPromise && endpoint !== '/auth/refresh' && endpoint !== '/auth/login') {
      try {
        await this.refreshPromise;
      } catch {
        // Refresh failed, proceed
      }
    }

    const headers = new Headers(options.headers || {});
    headers.set('Content-Type', 'application/json');

    if (this.accessToken) {
      headers.set('Authorization', `Bearer ${this.accessToken}`);
    }

    const res = await fetch(`${API_V1_BASE}${endpoint}`, {
      ...options,
      headers,
      credentials: 'include'
    });

    if (res.status === 401 && !isRetry && endpoint !== '/auth/refresh' && endpoint !== '/auth/login') {
      try {
        await this.refresh();
        const retryHeaders = new Headers(options.headers || {});
        retryHeaders.set('Content-Type', 'application/json');
        if (this.accessToken) {
          retryHeaders.set('Authorization', `Bearer ${this.accessToken}`);
        }
        return this.requestRaw<T>(endpoint, { ...options, headers: retryHeaders }, true);
      } catch (refreshErr) {
        this.setToken(null);
        this.notifyAuthCleared();
      }
    }

    const json = await res.json().catch(() => ({}));

    if (!res.ok || json.success === false) {
      const error: ApiError = {
        ...(json.error || {
          code: `HTTP_${res.status}`,
          message: json.message || 'An unexpected error occurred'
        }),
        status: res.status
      };
      throw error;
    }

    return json as T;
  }

  private async requestPaginated<T>(endpoint: string, options: RequestInit = {}, isRetry: boolean = false): Promise<PaginatedResponse<T>> {
    // If a refresh is currently inflight, await it so this request sends the freshest token
    if (this.refreshPromise && endpoint !== '/auth/refresh' && endpoint !== '/auth/login') {
      try {
        await this.refreshPromise;
      } catch {
        // Refresh failed, proceed to try request or handle 401
      }
    }

    const headers = new Headers(options.headers || {});
    headers.set('Content-Type', 'application/json');

    if (this.accessToken) {
      headers.set('Authorization', `Bearer ${this.accessToken}`);
    }

    const res = await fetch(`${API_V1_BASE}${endpoint}`, {
      ...options,
      headers,
      credentials: 'include'
    });

    if (res.status === 401 && !isRetry) {
      try {
        await this.refresh();
        const retryHeaders = new Headers(options.headers || {});
        retryHeaders.set('Content-Type', 'application/json');
        if (this.accessToken) {
          retryHeaders.set('Authorization', `Bearer ${this.accessToken}`);
        }
        return this.requestPaginated<T>(endpoint, { ...options, headers: retryHeaders }, true);
      } catch (refreshErr) {
        this.setToken(null);
        this.notifyAuthCleared();
      }
    }

    const json = await res.json().catch(() => ({}));

    if (!res.ok || json.success === false) {
      const error: ApiError = {
        ...(json.error || {
          code: `HTTP_${res.status}`,
          message: json.message || 'An unexpected error occurred'
        }),
        status: res.status
      };
      throw error;
    }

    return {
      data: (json.data || []) as T[],
      pagination: json.pagination
    };
  }

  // Authentication API methods
  async register(data: {
    email: string;
    password: string;
    fullName?: string;
    role?: string;
    phone?: string;
    location?: string;
    experience?: number | string;
    designation?: string;
    companyName?: string;
    companyWebsite?: string;
    industry?: string;
    companySize?: string;
    [key: string]: any;
  }): Promise<RegisterResponse> {
    const res = await this.request<RegisterResponse>('/auth/register', {
      method: 'POST',
      body: JSON.stringify(data)
    });
    if (res.accessToken) {
      this.setToken(res.accessToken);
    }
    return res;
  }

  async verifyOtp(
    data: { email: string; code: string; purpose?: string; fullName?: string; newPassword?: string },
    options: { signal?: AbortSignal } = {}
  ): Promise<AuthResponse> {
    const res = await this.request<AuthResponse>('/auth/verify-otp', {
      method: 'POST',
      body: JSON.stringify(data),
      signal: options.signal
    });
    if (res.accessToken) {
      this.setToken(res.accessToken);
    }
    return res;
  }

  async requestOtp(data: { email: string; purpose?: string }): Promise<OtpResponse> {
    return this.request<OtpResponse>('/auth/request-otp', {
      method: 'POST',
      body: JSON.stringify(data)
    });
  }

  async resendOtp(data: { email: string; purpose?: string }): Promise<OtpResponse> {
    return this.request<OtpResponse>('/auth/resend-otp', {
      method: 'POST',
      body: JSON.stringify(data)
    });
  }

  async login(data: { email: string; password?: string; code?: string }): Promise<any> {
    const res = await this.request<any>('/auth/login', {
      method: 'POST',
      body: JSON.stringify(data)
    });
    if (res?.accessToken) {
      this.setToken(res.accessToken);
    }
    return res;
  }

  async resetPassword(
    data: { email: string; code: string; newPassword: string },
    options: { signal?: AbortSignal } = {}
  ): Promise<{ message: string }> {
    return this.request<{ message: string }>('/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify(data),
      signal: options.signal
    });
  }

  async loginWithGoogle(payload: string | { credential?: string; code?: string; redirectUri?: string; role?: 'CANDIDATE' | 'EMPLOYER' }): Promise<AuthResponse> {
    const body = typeof payload === 'string' ? { credential: payload } : payload;
    const res = await this.request<AuthResponse>('/auth/google', {
      method: 'POST',
      body: JSON.stringify(body)
    });
    this.setToken(res.accessToken);
    return res;
  }

  async loginWithLinkedIn(payload: string | { token?: string; code?: string; redirectUri?: string }): Promise<AuthResponse> {
    const body = typeof payload === 'string' ? { token: payload } : payload;
    const res = await this.request<AuthResponse>('/auth/linkedin', {
      method: 'POST',
      body: JSON.stringify(body)
    });
    this.setToken(res.accessToken);
    return res;
  }


  private refreshPromise: Promise<AuthResponse> | null = null;

  async refresh(): Promise<AuthResponse> {
    if (this.refreshPromise) {
      return this.refreshPromise;
    }

    // Cookie-only refresh: the httpOnly pm_refresh_token cookie is sent via
    // credentials: 'include' in request(); no token in the request body.
    this.refreshPromise = this.request<AuthResponse>('/auth/refresh', { method: 'POST' })
      .then(res => {
        const data = (res as any)?.data || res;
        if (data.accessToken) {
          this.setToken(data.accessToken);
        }
        if (data.user) {
          this.notifyUserRefreshed(data.user);
        }
        return data as AuthResponse;
      })
      .finally(() => {
        this.refreshPromise = null;
      });

    return this.refreshPromise;
  }

  async logout(): Promise<void> {
    try {
      await this.request<{ message: string }>('/auth/logout', {
        method: 'POST'
      });
    } finally {
      this.setToken(null);
      this.notifyAuthCleared();
    }
  }

  async getMe(): Promise<User> {
    const res = await this.request<{ user: User }>('/auth/me');
    return res.user;
  }

  /** Short-lived, single-scope token for the browser extension (7 days). */
  async createExtensionToken(): Promise<{ token: string; scope: string; expiresAt: string }> {
    return this.request('/auth/extension-token', { method: 'POST' });
  }

  async getHealth(): Promise<any> {
    return this.request<any>('/health');
  }

  // Candidate Profile V1 APIs
  async getCandidateProfile(forceRefresh: boolean = false): Promise<any> {
    const cacheKey = 'candidate_profile_me';
    if (!forceRefresh) {
      const cached = this.memoryCache.get(cacheKey);
      if (cached && cached.expiry > Date.now()) {
        return cached.data;
      }
      const inflight = this.inflightRequests.get(cacheKey);
      if (inflight) {
        return inflight;
      }
    }

    const promise = this.request<any>('/candidates/me')
      .then(data => {
        // Cache profile for 30 seconds
        this.setCache(cacheKey, data, 30000);
        return data;
      })
      .finally(() => {
        this.inflightRequests.delete(cacheKey);
      });

    this.inflightRequests.set(cacheKey, promise);
    return promise;
  }

  async updateCandidateProfile(data: any): Promise<any> {
    this.memoryCache.delete('candidate_profile_me');
    return this.request<any>('/candidates/me', {
      method: 'PATCH',
      body: JSON.stringify(data)
    });
  }

  async getCandidatePreferences(): Promise<any> {
    return this.request<any>('/candidates/me/preferences');
  }

  async updateCandidatePreferences(data: any): Promise<any> {
    return this.request<any>('/candidates/me/preferences', {
      method: 'PATCH',
      body: JSON.stringify(data)
    });
  }

  // Experience V1
  async addExperience(data: any): Promise<any> {
    return this.request<any>('/candidates/me/experiences', {
      method: 'POST',
      body: JSON.stringify(data)
    });
  }

  async updateExperience(id: string, data: any): Promise<any> {
    return this.request<any>(`/candidates/me/experiences/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data)
    });
  }

  async deleteExperience(id: string): Promise<any> {
    return this.request<any>(`/candidates/me/experiences/${id}`, {
      method: 'DELETE'
    });
  }

  // Education V1
  async addEducation(data: any): Promise<any> {
    return this.request<any>('/candidates/me/educations', {
      method: 'POST',
      body: JSON.stringify(data)
    });
  }

  async updateEducation(id: string, data: any): Promise<any> {
    return this.request<any>(`/candidates/me/educations/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data)
    });
  }

  async deleteEducation(id: string): Promise<any> {
    return this.request<any>(`/candidates/me/educations/${id}`, {
      method: 'DELETE'
    });
  }

  // Skills V1
  async addSkill(data: any): Promise<any> {
    return this.request<any>('/candidates/me/skills', {
      method: 'POST',
      body: JSON.stringify(data)
    });
  }

  async deleteSkill(id: string): Promise<any> {
    return this.request<any>(`/candidates/me/skills/${id}`, {
      method: 'DELETE'
    });
  }

  // Certifications V1
  async addCertification(data: any): Promise<any> {
    return this.request<any>('/candidates/me/certifications', {
      method: 'POST',
      body: JSON.stringify(data)
    });
  }

  async deleteCertification(id: string): Promise<any> {
    return this.request<any>(`/candidates/me/certifications/${id}`, {
      method: 'DELETE'
    });
  }

  // Projects V1
  async addProject(data: any): Promise<any> {
    return this.request<any>('/candidates/me/projects', {
      method: 'POST',
      body: JSON.stringify(data)
    });
  }

  async deleteProject(id: string): Promise<any> {
    return this.request<any>(`/candidates/me/projects/${id}`, {
      method: 'DELETE'
    });
  }

  // Resumes V1
  async listResumes(): Promise<any[]> {
    return this.request<any[]>('/resumes');
  }

  async deleteResume(id: string, permanent: boolean = false): Promise<any> {
    this.memoryCache.delete('candidate_profile_me');
    return this.request<any>(`/resumes/${id}${permanent ? '?permanent=true' : ''}`, {
      method: 'DELETE'
    });
  }

  async setPreferredResume(id: string): Promise<any> {
    this.memoryCache.delete('candidate_profile_me');
    return this.request<any>(`/resumes/${id}/preferred`, {
      method: 'PUT'
    });
  }

  async uploadResume(file: File, title?: string, isRetry: boolean = false): Promise<any> {
    if (this.refreshPromise) {
      try {
        await this.refreshPromise;
      } catch {}
    }

    const formData = new FormData();
    formData.append('resume', file);
    if (title) formData.append('title', title);

    const headers = new Headers();
    if (this.accessToken) {
      headers.set('Authorization', `Bearer ${this.accessToken}`);
    }

    const res = await fetch(`${API_V1_BASE}/resumes`, {
      method: 'POST',
      headers,
      credentials: 'include',
      body: formData
    });

    if (res.status === 401 && !isRetry) {
      try {
        await this.refresh();
        return this.uploadResume(file, title, true);
      } catch (refreshErr) {
        this.setToken(null);
        this.notifyAuthCleared();
      }
    }

    const json = await res.json().catch(() => ({}));
    if (!res.ok || json.success === false) {
      throw json.error || { code: `HTTP_${res.status}`, message: json.message || 'Upload failed' };
    }
    return json.data;
  }

  async replaceResumeFile(id: string, file: File, isRetry: boolean = false): Promise<any> {
    if (this.refreshPromise) {
      try {
        await this.refreshPromise;
      } catch {}
    }

    const formData = new FormData();
    formData.append('resume', file);

    const headers = new Headers();
    if (this.accessToken) {
      headers.set('Authorization', `Bearer ${this.accessToken}`);
    }

    const res = await fetch(`${API_V1_BASE}/resumes/${id}/replace`, {
      method: 'PUT',
      headers,
      credentials: 'include',
      body: formData
    });

    if (res.status === 401 && !isRetry) {
      try {
        await this.refresh();
        return this.replaceResumeFile(id, file, true);
      } catch (refreshErr) {
        this.setToken(null);
        this.notifyAuthCleared();
      }
    }

    const json = await res.json().catch(() => ({}));
    if (!res.ok || json.success === false) {
      throw json.error || { code: `HTTP_${res.status}`, message: json.message || 'Replace failed' };
    }
    return json.data;
  }

  async parseResume(id: string): Promise<any> {
    return this.request<any>(`/resumes/${id}/parse`, {
      method: 'POST'
    });
  }

  async confirmParsedResume(id: string, confirmedData: any): Promise<any> {
    this.memoryCache.delete('candidate_profile_me');
    return this.request<any>(`/resumes/${id}/confirm`, {
      method: 'POST',
      body: JSON.stringify(confirmedData)
    });
  }

  async listResumeVersions(resumeId: string): Promise<any[]> {
    return this.request<any[]>(`/resumes/${resumeId}/versions`);
  }

  async createResumeVersion(resumeId: string, title?: string): Promise<any> {
    return this.request<any>(`/resumes/${resumeId}/versions`, {
      method: 'POST',
      body: JSON.stringify({ title })
    });
  }

  async getResumeVersion(versionId: string): Promise<any> {
    return this.request<any>(`/resume-versions/${versionId}`);
  }

  async getJobSuggestions(query: string, categories?: string[]): Promise<Array<{ label: string; value: string; category: 'SKILL' | 'TECHNOLOGY' | 'ROLE' | 'LOCATION' | 'COMPANY'; id?: string }>> {
    const qs = new URLSearchParams();
    if (query) qs.append('q', query);
    if (categories && categories.length > 0) {
      categories.forEach(c => qs.append('categories', c));
    }
    const res = await this.request<any>(`/jobs/suggestions?${qs.toString()}`);
    return Array.isArray(res) ? res : (res?.data || []);
  }

  // Sprint 3 Canonical Job Engine Methods
  async getCanonicalJobs(params: Record<string, any> = {}, options: { bypassCache?: boolean } = {}): Promise<PaginatedResponse<CanonicalJob>> {
    const query = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') {
        if (Array.isArray(v)) {
          v.forEach(item => {
            if (item) query.append(k, String(item));
          });
        } else {
          query.append(k, String(v));
        }
      }
    });
    const qs = query.toString();
    const endpoint = `/jobs${qs ? `?${qs}` : ''}`;
    const cacheKey = `jobs_${qs}`;

    if (!options.bypassCache) {
      const cached = this.memoryCache.get(cacheKey);
      if (cached && cached.expiry > Date.now()) {
        return cached.data;
      }
      const inflight = this.inflightRequests.get(cacheKey);
      if (inflight) {
        return inflight;
      }
    }

    const promise = this.requestPaginated<CanonicalJob>(endpoint)
      .then(res => {
        // Cache canonical job listing for 60 seconds (prevents refetching when navigating between Dashboard and other tabs)
        this.setCache(cacheKey, res, 60000);
        return res;
      })
      .finally(() => {
        this.inflightRequests.delete(cacheKey);
      });

    this.inflightRequests.set(cacheKey, promise);
    return promise;
  }

  async getRecommendedJobs(params: Record<string, any> = {}, options: { bypassCache?: boolean } = {}): Promise<any> {
    const query = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') {
        if (Array.isArray(v)) {
          v.forEach(item => {
            if (item) query.append(k, String(item));
          });
        } else {
          query.append(k, String(v));
        }
      }
    });
    const qs = query.toString();
    const endpoint = `/jobs/recommended${qs ? `?${qs}` : ''}`;
    const cacheKey = `recommended_jobs_${qs}`;

    if (!options.bypassCache) {
      const cached = this.memoryCache.get(cacheKey);
      if (cached && cached.expiry > Date.now()) {
        return cached.data;
      }
      const inflight = this.inflightRequests.get(cacheKey);
      if (inflight) {
        return inflight;
      }
    }

    const promise = this.requestRaw<any>(endpoint)
      .then(json => {
        const result = {
          data: (Array.isArray(json.data) ? json.data : []) as any[],
          pagination: json.pagination,
          status: json.status,
          hasProfileData: json.hasProfileData,
          profileState: json.profileState,
          profileSummary: json.profileSummary
        };
        // Cache recommended jobs for 30s only if results are populated
        if (result.data.length > 0) {
          this.setCache(cacheKey, result, 30000);
        }
        return result;
      })
      .finally(() => {
        this.inflightRequests.delete(cacheKey);
      });

    this.inflightRequests.set(cacheKey, promise);
    return promise;
  }

  async getCanonicalJobById(id: string): Promise<any> {
    return this.request<any>(`/jobs/${id}`);
  }

  async listCompanies(limit = 100): Promise<any[]> {
    return this.request<any[]>(`/companies?limit=${limit}`);
  }

  async searchCompanies(params: { q?: string; page?: number; pageSize?: number; hasJobs?: boolean; sort?: string } = {}): Promise<PaginatedResponse<any>> {
    const qs = new URLSearchParams();
    if (params.q) qs.set('q', params.q);
    qs.set('page', String(params.page || 1));
    qs.set('pageSize', String(params.pageSize || 24));
    if (params.hasJobs) qs.set('hasJobs', 'true');
    if (params.sort) qs.set('sort', params.sort);
    return this.requestPaginated<any>(`/companies?${qs.toString()}`);
  }

  async getCompanyById(id: string): Promise<any> {
    return this.request<any>(`/companies/${encodeURIComponent(id)}`);
  }

  async syncJobs(sourceType?: string): Promise<any> {
    return this.request<any>('/jobs/sync', {
      method: 'POST',
      body: JSON.stringify({ sourceType })
    });
  }

  // Sprint 4 Job Matching, Skill Gap & AI Tailoring APIs
  async getJobMatch(jobId: string): Promise<any> {
    return this.request<any>(`/jobs/${jobId}/match`);
  }

  async recalculateJobMatch(jobId: string): Promise<any> {
    return this.request<any>(`/jobs/${jobId}/match/recalculate`, {
      method: 'POST'
    });
  }

  async getJobSkillGap(jobId: string): Promise<any> {
    return this.request<any>(`/jobs/${jobId}/skill-gap`);
  }

  async tailorResume(jobId: string, mode: 'FULL' | 'FOCUSED' | 'TARGETED' = 'TARGETED'): Promise<any> {
    return this.request<any>(`/jobs/${jobId}/tailor-resume`, {
      method: 'POST',
      body: JSON.stringify({ mode })
    });
  }

  async getTailoredResumes(jobId: string): Promise<any[]> {
    return this.request<any[]>(`/jobs/${jobId}/tailored-resumes`);
  }

  // Sprint 5 Application Intelligence & Saved Jobs APIs
  async listApplications(params: { status?: string; search?: string; page?: number; pageSize?: number } = {}): Promise<{ data: any[]; pagination: any }> {
    const query = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') {
        if (Array.isArray(v)) {
          v.forEach(item => {
            if (item) query.append(k, String(item));
          });
        } else {
          query.append(k, String(v));
        }
      }
    });
    const qs = query.toString();
    return this.requestPaginated<any>(`/applications${qs ? `?${qs}` : ''}`);
  }

  async getApplicationById(id: string): Promise<any> {
    return this.request<any>(`/applications/${id}`);
  }

  async createApplication(data: { jobId: string; resumeVersionId?: string; status?: string; externalUrl?: string; notesSummary?: string }): Promise<any> {
    return this.request<any>('/applications', {
      method: 'POST',
      body: JSON.stringify(data)
    });
  }

  /** Assisted apply: candidate's own details packet for company forms. */
  async getApplyPacket(): Promise<any> {
    return this.request<any>('/candidates/me/apply-packet');
  }

  /** Download own resume file (mobile fallback before company page). */
  async downloadResumeFile(resumeId: string, fileName: string): Promise<void> {
    const headers = new Headers();
    if (this.accessToken) headers.set('Authorization', `Bearer ${this.accessToken}`);
    const res = await fetch(`${API_V1_BASE}/resumes/${resumeId}/download`, {
      headers,
      credentials: 'include'
    });
    if (!res.ok) throw new Error('Could not download resume');
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName || 'resume.pdf';
    a.click();
    URL.revokeObjectURL(url);
  }

  // P1 three-flows
  async trackExternal(data: { jobId: string; action: 'VIEWED' | 'CLICKED_LINK' | 'CONFIRMED_APPLIED' | 'APPLY_LATER' | 'REQUEST_EMAIL'; resumeVersionId?: string }): Promise<any> {
    return this.request<any>('/applications/track-external', {
      method: 'POST',
      body: JSON.stringify(data)
    });
  }

  async applyInternal(data: { jobId: string; resumeVersionId?: string; customAnswers?: Record<string, any>; notesSummary?: string }): Promise<any> {
    return this.request<any>('/applications/apply-internal', {
      method: 'POST',
      body: JSON.stringify(data)
    });
  }

  async listNotifications(): Promise<any[]> {
    return this.request<any[]>('/applications/notifications');
  }

  async markNotificationRead(id: string): Promise<any> {
    return this.request<any>(`/applications/notifications/${id}/read`, { method: 'POST' });
  }

  async updateApplication(id: string, data: any): Promise<any> {
    return this.request<any>(`/applications/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data)
    });
  }

  async deleteApplication(id: string): Promise<any> {
    return this.request<any>(`/applications/${id}`, {
      method: 'DELETE'
    });
  }

  async updateApplicationStatus(id: string, status: string, reason?: string): Promise<any> {
    return this.request<any>(`/applications/${id}/status`, {
      method: 'POST',
      body: JSON.stringify({ status, reason })
    });
  }

  async getApplicationStatusHistory(id: string): Promise<any[]> {
    return this.request<any[]>(`/applications/${id}/history`);
  }

  async getApplicationNotes(id: string): Promise<any[]> {
    return this.request<any[]>(`/applications/${id}/notes`);
  }

  async addApplicationNote(id: string, content: string): Promise<any> {
    return this.request<any>(`/applications/${id}/notes`, {
      method: 'POST',
      body: JSON.stringify({ content })
    });
  }

  async deleteApplicationNote(id: string, noteId: string): Promise<any> {
    return this.request<any>(`/applications/${id}/notes/${noteId}`, {
      method: 'DELETE'
    });
  }

  async getApplicationReminders(id: string): Promise<any[]> {
    return this.request<any[]>(`/applications/${id}/reminders`);
  }

  async addApplicationReminder(id: string, title: string, dueDate: string): Promise<any> {
    return this.request<any>(`/applications/${id}/reminders`, {
      method: 'POST',
      body: JSON.stringify({ title, dueDate })
    });
  }

  async deleteApplicationReminder(id: string, reminderId: string): Promise<any> {
    return this.request<any>(`/applications/${id}/reminders/${reminderId}`, {
      method: 'DELETE'
    });
  }

  async getApplicationStats(): Promise<any> {
    return this.request<any>('/applications/stats');
  }

  async startApplication(params: { jobId: string; resumeVersionId?: string; autoApply?: boolean }): Promise<any> {
    return this.request<any>('/applications/start', {
      method: 'POST',
      body: JSON.stringify(params)
    });
  }

  async getApplicationTaskStatus(taskId: string): Promise<any> {
    return this.request<any>(`/applications/tasks/${taskId}`);
  }

  async listSavedJobs(): Promise<any[]> {
    return this.request<any[]>('/saved-jobs');
  }

  async saveJob(jobId: string, notes?: string): Promise<any> {
    return this.request<any>(`/saved-jobs/${jobId}`, {
      method: 'POST',
      body: JSON.stringify({ notes })
    });
  }

  async removeSavedJob(jobId: string): Promise<any> {
    return this.request<any>(`/saved-jobs/${jobId}`, {
      method: 'DELETE'
    });
  }

  // Sprint 6 Interview Intelligence APIs
  async createInterviewSession(jobId: string, resumeVersionId?: string): Promise<any> {
    return this.request<any>(`/jobs/${jobId}/interview/sessions`, {
      method: 'POST',
      body: JSON.stringify({ resumeVersionId })
    });
  }

  async getInterviewSessions(): Promise<any[]> {
    return this.request<any[]>('/interview/sessions');
  }

  async getInterviewSessionById(sessionId: string): Promise<any> {
    return this.request<any>(`/interview/sessions/${sessionId}`);
  }

  async generateInterviewQuestions(sessionId: string, count: number = 5): Promise<any[]> {
    return this.request<any[]>(`/interview/sessions/${sessionId}/questions`, {
      method: 'POST',
      body: JSON.stringify({ count })
    });
  }

  async submitInterviewAnswer(questionId: string, answerText: string): Promise<any> {
    return this.request<any>(`/interview/questions/${questionId}/answer`, {
      method: 'POST',
      body: JSON.stringify({ answerText })
    });
  }

  async evaluateInterviewAnswer(questionId: string, answerId?: string): Promise<any> {
    return this.request<any>(`/interview/questions/${questionId}/evaluate`, {
      method: 'POST',
      body: JSON.stringify({ answerId })
    });
  }

  // Sprint 6 Career Intelligence APIs
  async getCareerProfile(targetJobId?: string): Promise<any> {
    const qs = targetJobId ? `?targetJobId=${encodeURIComponent(targetJobId)}` : '';
    return this.request<any>(`/career/profile${qs}`);
  }

  async getCareerSkills(targetJobId?: string): Promise<any> {
    const qs = targetJobId ? `?targetJobId=${encodeURIComponent(targetJobId)}` : '';
    return this.request<any>(`/career/skills${qs}`);
  }

  async getCareerLearningPlan(): Promise<any> {
    return this.request<any>('/career/learning-plan');
  }

  async createCareerLearningPlan(data: { jobId?: string; targetJobId?: string; title?: string; targetRole?: string; description?: string }): Promise<any> {
    return this.request<any>('/career/learning-plan', {
      method: 'POST',
      body: JSON.stringify(data)
    });
  }

  async updateLearningPlanItem(itemId: string, data: { status?: string; loggedHours?: number; hoursSpent?: number; notes?: string; targetDate?: string }): Promise<any> {
    return this.request<any>(`/career/learning-plan/items/${itemId}`, {
      method: 'PATCH',
      body: JSON.stringify(data)
    });
  }

  // Sprint 7 Billing & Payment APIs
  async getPlans(): Promise<any[]> {
    return this.request<any[]>('/billing/plans');
  }

  async getMyBilling(): Promise<any> {
    return this.request<any>('/billing/me');
  }

  async getCredits(): Promise<{ balance: number; lifetimeGranted: number; lifetimeConsumed: number; updatedAt: string }> {
    return this.request<any>('/billing/credits');
  }

  async getLedger(limit: number = 20, offset: number = 0): Promise<{ items: any[]; total: number }> {
    return this.request<any>(`/billing/credits/ledger?limit=${limit}&offset=${offset}`);
  }

  async createCheckout(planCode: string): Promise<any> {
    return this.request<any>('/billing/checkout', {
      method: 'POST',
      body: JSON.stringify({ planCode })
    });
  }

  async verifyPayment(data: { providerOrderId: string; providerPaymentId: string; providerSignature: string }): Promise<any> {
    return this.request<any>('/billing/payments/verify', {
      method: 'POST',
      body: JSON.stringify(data)
    });
  }

  async getPaymentHistory(): Promise<any[]> {
    return this.request<any[]>('/billing/payments');
  }

  async cancelSubscription(): Promise<any> {
    return this.request<any>('/billing/subscription/cancel', {
      method: 'POST'
    });
  }

  // Sprint 8: Employer Platform APIs
  async getEmployerOrg(): Promise<{ success: boolean; data: { organization: any; currentMember: any } }> {
    return this.request('/employer/me');
  }

  async createEmployerOrg(data: any): Promise<{ success: boolean; data: any }> {
    return this.request('/employer/organizations', {
      method: 'POST',
      body: JSON.stringify(data)
    });
  }

  async getEmployerDashboard(): Promise<{ success: boolean; data: any }> {
    return this.request('/employer/dashboard');
  }

  async getEmployerJobs(): Promise<{ success: boolean; data: any[] }> {
    return this.request('/employer/jobs?page=1&pageSize=100');
  }

  async createEmployerJob(data: any): Promise<{ success: boolean; data: any }> {
    return this.request('/employer/jobs', {
      method: 'POST',
      body: JSON.stringify(data)
    });
  }

  async updateEmployerJob(jobId: string, data: any): Promise<{ success: boolean; data: any }> {
    return this.request(`/employer/jobs/${jobId}`, {
      method: 'PATCH',
      body: JSON.stringify(data)
    });
  }

  async deleteEmployerJob(jobId: string): Promise<{ success: boolean; data: { deleted: boolean; jobId: string } }> {
    return this.request(`/employer/jobs/${jobId}`, {
      method: 'DELETE'
    });
  }

  async updateEmployerJobStatus(jobId: string, action: 'publish' | 'pause' | 'close'): Promise<{ success: boolean; data: any }> {
    return this.request(`/employer/jobs/${jobId}/${action}`, {
      method: 'POST'
    });
  }

  async getJobApplicants(jobId: string): Promise<{ success: boolean; data: any[] }> {
    return this.request(`/employer/jobs/${jobId}/applications?page=1&pageSize=100`);
  }

  async getApplicantDetail(applicationId: string): Promise<{ success: boolean; data: any }> {
    return this.request(`/employer/applications/${applicationId}`);
  }

  async updateApplicantStage(applicationId: string, data: { stage: string; rating?: number; notes?: string }): Promise<{ success: boolean; data: any }> {
    return this.request(`/employer/applications/${applicationId}/stage`, {
      method: 'PATCH',
      body: JSON.stringify(data)
    });
  }

  async addApplicantNote(applicationId: string, data: { notes: string; rating?: number }): Promise<{ success: boolean; data: any }> {
    return this.request(`/employer/applications/${applicationId}/notes`, {
      method: 'POST',
      body: JSON.stringify(data)
    });
  }

  async connectEmployerCareersUrl(careersUrl: string): Promise<{ success: boolean; data: any; message?: string }> {
    return this.request('/employer/careers-source/connect', {
      method: 'POST',
      body: JSON.stringify({ careersUrl })
    });
  }

  async searchEmployerCandidates(params: { query?: string; skills?: string; location?: string; page?: number; limit?: number } = {}): Promise<{ success: boolean; candidates: any[]; pagination: any }> {
    const qs = new URLSearchParams();
    if (params.query) qs.append('query', params.query);
    if (params.skills) qs.append('skills', params.skills);
    if (params.location) qs.append('location', params.location);
    if (params.page) qs.append('page', String(params.page));
    if (params.limit) qs.append('limit', String(params.limit));
    const query = qs.toString();
    return this.request(`/employer/candidates/search${query ? `?${query}` : ''}`);
  }

  async getEmployerMembers(): Promise<{ success: boolean; data: any[] }> {
    return this.request('/employer/team');
  }

  async inviteEmployerMember(data: { email: string; role: string; title?: string }): Promise<{ success: boolean; data: any }> {
    return this.request('/employer/team/invite', {
      method: 'POST',
      body: JSON.stringify(data)
    });
  }


  // Sprint 9: AI Career Agent APIs
  async createAgentSession(title?: string): Promise<{ success: boolean; data: any }> {
    return this.request('/agent/sessions', {
      method: 'POST',
      body: JSON.stringify({ title })
    });
  }

  async getAgentSessions(): Promise<{ success: boolean; data: any[] }> {
    return this.request('/agent/sessions');
  }

  async getAgentSession(sessionId: string): Promise<{ success: boolean; data: any }> {
    return this.request(`/agent/sessions/${sessionId}`);
  }

  async sendAgentMessage(sessionId: string, message: string): Promise<{ success: boolean; data: { message: any; action?: any } }> {
    return this.request(`/agent/sessions/${sessionId}/messages`, {
      method: 'POST',
      body: JSON.stringify({ message })
    });
  }

  async approveAgentAction(actionId: string): Promise<{ success: boolean; data: any }> {
    return this.request(`/agent/actions/${actionId}/approve`, {
      method: 'POST'
    });
  }

  async rejectAgentAction(actionId: string, reason?: string): Promise<{ success: boolean; data: any }> {
    return this.request(`/agent/actions/${actionId}/reject`, {
      method: 'POST',
      body: JSON.stringify({ reason })
    });
  }

  // Admin V1 Platform APIs
  async getAdminDashboard(): Promise<any> {
    return this.request<any>('/admin/dashboard');
  }

  async getAdminCandidates(params: { page?: number; pageSize?: number; search?: string } = {}): Promise<PaginatedResponse<AdminCandidateItem>> {
    const qs = new URLSearchParams();
    if (params.page) qs.append('page', String(params.page));
    if (params.pageSize) qs.append('pageSize', String(params.pageSize));
    if (params.search) qs.append('search', params.search);
    const query = qs.toString();
    return this.requestPaginated<AdminCandidateItem>(`/admin/candidates${query ? `?${query}` : ''}`);
  }

  async getAdminCandidateById(id: string): Promise<any> {
    return this.request<any>(`/admin/candidates/${id}`);
  }

  async getAdminResumes(params: { page?: number; pageSize?: number; search?: string; status?: string } = {}): Promise<PaginatedResponse<AdminResumeItem>> {
    const qs = new URLSearchParams();
    if (params.page) qs.append('page', String(params.page));
    if (params.pageSize) qs.append('pageSize', String(params.pageSize));
    if (params.search) qs.append('search', params.search);
    if (params.status) qs.append('status', params.status);
    const query = qs.toString();
    return this.requestPaginated<AdminResumeItem>(`/admin/resumes${query ? `?${query}` : ''}`);
  }

  async getAdminJobs(params: { page?: number; pageSize?: number; search?: string; status?: string; source?: string; company?: string } = {}): Promise<PaginatedResponse<AdminJobItem>> {
    const qs = new URLSearchParams();
    if (params.page) qs.append('page', String(params.page));
    if (params.pageSize) qs.append('pageSize', String(params.pageSize));
    if (params.search) qs.append('search', params.search);
    if (params.status) qs.append('status', params.status);
    if (params.source) qs.append('source', params.source);
    if (params.company) qs.append('company', params.company);
    const query = qs.toString();
    return this.requestPaginated<AdminJobItem>(`/admin/jobs${query ? `?${query}` : ''}`);
  }

  async getAdminApplications(params: { page?: number; pageSize?: number; search?: string; status?: string } = {}): Promise<PaginatedResponse<AdminApplicationItem>> {
    const qs = new URLSearchParams();
    if (params.page) qs.append('page', String(params.page));
    if (params.pageSize) qs.append('pageSize', String(params.pageSize));
    if (params.search) qs.append('search', params.search);
    if (params.status) qs.append('status', params.status);
    const query = qs.toString();
    return this.requestPaginated<AdminApplicationItem>(`/admin/applications${query ? `?${query}` : ''}`);
  }

  async getAdminEmployers(params: { page?: number; pageSize?: number; search?: string } = {}): Promise<PaginatedResponse<AdminEmployerItem>> {
    const qs = new URLSearchParams();
    if (params.page) qs.append('page', String(params.page));
    if (params.pageSize) qs.append('pageSize', String(params.pageSize));
    if (params.search) qs.append('search', params.search);
    const query = qs.toString();
    return this.requestPaginated<AdminEmployerItem>(`/admin/employers${query ? `?${query}` : ''}`);
  }

  async verifyAdminEmployer(id: string, status: string = 'VERIFIED'): Promise<any> {
    return this.request<any>(`/admin/employers/${id}/verify`, {
      method: 'PATCH',
      body: JSON.stringify({ status })
    });
  }


  async createAdminJobOnBehalf(data: any): Promise<any> {
    return this.request<any>('/admin/jobs/on-behalf', {
      method: 'POST',
      body: JSON.stringify(data)
    });
  }

  async updateAdminJobOnBehalf(jobId: string, data: any): Promise<any> {
    return this.request<any>(`/admin/jobs/${jobId}/on-behalf`, {
      method: 'PATCH',
      body: JSON.stringify(data)
    });
  }

  async adminJobOnBehalfLifecycle(jobId: string, action: 'publish' | 'pause' | 'close'): Promise<any> {
    return this.request<any>(`/admin/jobs/${jobId}/on-behalf/${action}`, { method: 'POST' });
  }

  async getAdminPayments(params: { page?: number; pageSize?: number; search?: string; status?: string } = {}): Promise<PaginatedResponse<AdminPaymentItem>> {
    const qs = new URLSearchParams();
    if (params.page) qs.append('page', String(params.page));
    if (params.pageSize) qs.append('pageSize', String(params.pageSize));
    if (params.search) qs.append('search', params.search);
    if (params.status) qs.append('status', params.status);
    const query = qs.toString();
    return this.requestPaginated<AdminPaymentItem>(`/admin/payments${query ? `?${query}` : ''}`);
  }

  async getAdminSubscriptions(params: { page?: number; pageSize?: number; search?: string; status?: string } = {}): Promise<PaginatedResponse<AdminSubscriptionItem>> {
    const qs = new URLSearchParams();
    if (params.page) qs.append('page', String(params.page));
    if (params.pageSize) qs.append('pageSize', String(params.pageSize));
    if (params.search) qs.append('search', params.search);
    if (params.status) qs.append('status', params.status);
    const query = qs.toString();
    return this.requestPaginated<AdminSubscriptionItem>(`/admin/subscriptions${query ? `?${query}` : ''}`);
  }

  async getAdminCredits(params: { page?: number; pageSize?: number; search?: string } = {}): Promise<{ data: AdminCreditsData; pagination: ApiResponsePagination }> {
    const qs = new URLSearchParams();
    if (params.page) qs.append('page', String(params.page));
    if (params.pageSize) qs.append('pageSize', String(params.pageSize));
    if (params.search) qs.append('search', params.search);
    const query = qs.toString();
    const res = await this.requestPaginated<never>(`/admin/credits${query ? `?${query}` : ''}`);
    return {
      data: res.data as unknown as AdminCreditsData,
      pagination: res.pagination
    };
  }

  async getAdminHealth(): Promise<any> {
    return this.request<any>('/admin/health');
  }

  // Job Sources Management (Universal Discovery & Onboarding)
  async discoverJobSource(url: string): Promise<any> {
    const headers = new Headers();
    headers.set('Content-Type', 'application/json');
    if (this.accessToken) headers.set('Authorization', `Bearer ${this.accessToken}`);

    const res = await fetch(`${API_V1_BASE}/admin/job-sources/discover`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ url }),
      credentials: 'include'
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || json.success === false) {
      throw new Error(json.error || json.message || 'Discovery failed');
    }
    return json;
  }

  async getDiscoveryTasks(): Promise<{ current: any | null; queued: any[]; recent: any[] }> {
    return this.request<{ current: any | null; queued: any[]; recent: any[] }>('/admin/job-sources/discovery-tasks');
  }

  async cancelDiscoveryTask(taskId: string): Promise<any> {
    const headers = new Headers();
    headers.set('Content-Type', 'application/json');
    if (this.accessToken) {
      headers.set('Authorization', `Bearer ${this.accessToken}`);
    }
    const res = await fetch(`${API_V1_BASE}/admin/job-sources/discovery-tasks/${taskId}/cancel`, {
      method: 'POST',
      headers,
      credentials: 'include'
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || json.success === false) {
      throw new Error(json.error || json.message || 'Failed to cancel discovery task');
    }
    return json;
  }

  async retryDiscoveryTask(taskId: string): Promise<any> {
    const headers = new Headers();
    headers.set('Content-Type', 'application/json');
    if (this.accessToken) {
      headers.set('Authorization', `Bearer ${this.accessToken}`);
    }
    const res = await fetch(`${API_V1_BASE}/admin/job-sources/discovery-tasks/${taskId}/retry`, {
      method: 'POST',
      headers,
      credentials: 'include'
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || json.success === false) {
      throw new Error(json.error || json.message || 'Failed to retry discovery task');
    }
    return json;
  }

  async getAdminJobSources(): Promise<any[]> {
    return this.request<any[]>('/admin/job-sources?page=1&pageSize=200');
  }

  async syncAdminJobSource(id: string): Promise<any> {
    const headers = new Headers();
    headers.set('Content-Type', 'application/json');
    if (this.accessToken) headers.set('Authorization', `Bearer ${this.accessToken}`);

    const res = await fetch(`${API_V1_BASE}/admin/job-sources/${id}/sync`, {
      method: 'POST',
      headers,
      credentials: 'include'
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || json.success === false) {
      throw new Error(json.error || json.message || 'Sync failed');
    }
    return json;
  }

  async updateAdminJobSource(id: string, data: any): Promise<any> {
    return this.request<any>(`/admin/job-sources/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data)
    });
  }

  async deleteAdminJobSource(id: string): Promise<any> {
    return this.request<any>(`/admin/job-sources/${id}`, {
      method: 'DELETE'
    });
  }

  async getAdminJobSourceById(id: string): Promise<any> {
    return this.request<any>(`/admin/job-sources/${id}`);
  }

  async getAdminJobDetail(id: string): Promise<any> {
    return this.request<any>(`/admin/jobs/${id}`);
  }

  // Bulk Job Sources Management
  async validateBulkJobSources(data: { urls: string[]; companyHints?: Record<string, string> }): Promise<any> {
    return this.request<any>('/admin/job-sources/bulk/validate', {
      method: 'POST',
      body: JSON.stringify(data)
    });
  }

  async startBulkJobSources(data: { urls: string[]; companyHints?: Record<string, string>; maxConcurrency?: number }): Promise<any> {
    return this.request<any>('/admin/job-sources/bulk', {
      method: 'POST',
      body: JSON.stringify(data)
    });
  }

  async getBulkJobSourcesHistory(page: number = 1, limit: number = 20): Promise<any> {
    return this.request<any>(`/admin/job-sources/bulk?page=${page}&limit=${limit}`);
  }

  async getBulkJobSourceJob(id: string): Promise<any> {
    return this.request<any>(`/admin/job-sources/bulk/${id}`);
  }

  async getBulkJobSourceItems(id: string, status?: string): Promise<any> {
    const query = status ? `?status=${encodeURIComponent(status)}` : '';
    return this.request<any>(`/admin/job-sources/bulk/${id}/items${query}`);
  }

  async cancelBulkJobSourceJob(id: string): Promise<any> {
    return this.request<any>(`/admin/job-sources/bulk/${id}/cancel`, {
      method: 'POST'
    });
  }

  async retryBulkJobSourceItem(jobId: string, itemId: string): Promise<any> {
    return this.request<any>(`/admin/job-sources/bulk/${jobId}/items/${itemId}/retry`, {
      method: 'POST'
    });
  }

  // One-Click Application Orchestrator
  async startApplicationOrchestration(data: {
    jobId: string;
    resumeChoice?: 'master' | 'tailored';
    resumeId?: string;
  }): Promise<any> {
    return this.request<any>('/applications/orchestrate/start', {
      method: 'POST',
      body: JSON.stringify(data)
    });
  }

  async getApplicationOrchestrationStatus(attemptId: string): Promise<any> {
    return this.request<any>(`/applications/orchestrate/${attemptId}/status`);
  }

  async respondMissingField(attemptId: string, fieldKey: string, value: any): Promise<any> {
    return this.request<any>(`/applications/orchestrate/${attemptId}/respond`, {
      method: 'POST',
      body: JSON.stringify({ fieldKey, value })
    });
  }

  async cancelApplicationOrchestration(attemptId: string): Promise<any> {
    return this.request<any>(`/applications/orchestrate/${attemptId}/cancel`, {
      method: 'POST'
    });
  }
}

export const apiClient = new ApiClient();

