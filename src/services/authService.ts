import { supabase, isDummySupabase } from './supabaseClient';

export interface UserProfile {
  id: string;
  username: string;
  full_name: string;
  email: string;
  role: string;
  branch: string;
  status: string;
  created_at: string;
}

export interface AuthState {
  user: UserProfile | null;
  session: any;
  loading: boolean;
  error: string | null;
}

// ─── Brute-Force Protection ───────────────────────────────────
const MAX_LOGIN_ATTEMPTS = 5;
const LOCKOUT_DURATION_MS = 2 * 60 * 1000; // 2 minutes

interface LoginAttemptRecord {
  attempts: number;
  lastAttempt: number;
  lockedUntil: number | null;
}

const loginAttemptTracker = new Map<string, LoginAttemptRecord>();

function checkBruteForce(email: string): { blocked: boolean; remainingSeconds?: number } {
  const record = loginAttemptTracker.get(email);
  if (!record) return { blocked: false };

  if (record.lockedUntil && Date.now() < record.lockedUntil) {
    const remainingSeconds = Math.ceil((record.lockedUntil - Date.now()) / 1000);
    return { blocked: true, remainingSeconds };
  }

  // Reset if lockout expired
  if (record.lockedUntil && Date.now() >= record.lockedUntil) {
    loginAttemptTracker.delete(email);
    return { blocked: false };
  }

  return { blocked: false };
}

function recordFailedAttempt(email: string): void {
  const record = loginAttemptTracker.get(email) || { attempts: 0, lastAttempt: 0, lockedUntil: null };
  record.attempts += 1;
  record.lastAttempt = Date.now();

  if (record.attempts >= MAX_LOGIN_ATTEMPTS) {
    record.lockedUntil = Date.now() + LOCKOUT_DURATION_MS;
    console.warn(`[SECURITY] Account locked due to ${MAX_LOGIN_ATTEMPTS} failed attempts: ${email}`);
  }

  loginAttemptTracker.set(email, record);
  console.warn(`[SECURITY] Failed login attempt #${record.attempts} for: ${email}`);
}

function clearFailedAttempts(email: string): void {
  loginAttemptTracker.delete(email);
}

export const KNOWN_OFFLINE_USERS: Record<string, { pass: string; profile: UserProfile }> = {
  'khalid@alsulaim.sa': {
    pass: 'Alsulaim@2026',
    profile: { id: 'USR-KHALID-01', username: 'khalid.admin', full_name: 'خالد السليم', email: 'khalid@alsulaim.sa', role: 'رئيس المجموعة', branch: 'المقر الرئيسي', status: 'نشط', created_at: '2026-08-01' }
  },
  'admin@alsulaim.sa': {
    pass: 'Alsulaim@2026',
    profile: { id: 'USR-ADMIN-01', username: 'super.admin', full_name: 'مشرف الإدارة المركزية', email: 'admin@alsulaim.sa', role: 'المدير العام', branch: 'المقر الرئيسي', status: 'نشط', created_at: '2026-08-01' }
  },
  'finance@alsulaim.sa': {
    pass: 'Alsulaim@2026',
    profile: { id: 'USR-FIN-01', username: 'finance.manager', full_name: 'أحمد المحاسب المالي', email: 'finance@alsulaim.sa', role: 'مدير الحسابات', branch: 'فرع الرياض الرئيسي', status: 'نشط', created_at: '2026-08-01' }
  },
  'ops@alsulaim.sa': {
    pass: 'Alsulaim@2026',
    profile: { id: 'USR-OPS-01', username: 'operation.user', full_name: 'فهد العمليات والتشغيل', email: 'ops@alsulaim.sa', role: 'مشرف تشغيل', branch: 'فرع جدة', status: 'نشط', created_at: '2026-08-01' }
  },
  'saf.manager@alsulaim.sa': {
    pass: 'SafRecruit@2026',
    profile: { id: 'USR-SAF-01', username: 'saf.manager', full_name: 'سليمان خالد (الصفا الماسي)', email: 'saf.manager@alsulaim.sa', role: 'مدير استقدام', branch: 'فرع الرياض', status: 'نشط', created_at: '2026-08-01' }
  },
  'yaq.operations@alsulaim.sa': {
    pass: 'YaqootRent@2026',
    profile: { id: 'USR-YAQ-01', username: 'yaq.operations', full_name: 'عبدالرحمن العتيبي (الياقوت)', email: 'yaq.operations@alsulaim.sa', role: 'مدير تأجير', branch: 'فرع الدمام', status: 'نشط', created_at: '2026-08-01' }
  },
  'top.hr@alsulaim.sa': {
    pass: 'TopTalent@2026',
    profile: { id: 'USR-TOP-01', username: 'top.hr', full_name: 'سارة خالد (توب تالنت)', email: 'top.hr@alsulaim.sa', role: 'مدير توظيف ATS', branch: 'فرع الخبر', status: 'نشط', created_at: '2026-08-01' }
  },
  'top.recruiter@alsulaim.sa': {
    pass: 'TopTalent@2026',
    profile: { id: 'USR-TOP-02', username: 'top.recruiter', full_name: 'سارة خالد (توب تالنت ATS)', email: 'top.recruiter@alsulaim.sa', role: 'مدير توظيف ATS', branch: 'فرع الخبر', status: 'نشط', created_at: '2026-08-01' }
  },
  'kas.tenders@alsulaim.sa': {
    pass: 'KasEtmad@2026',
    profile: { id: 'USR-KAS-01', username: 'kas.tenders', full_name: 'م. بندر الهويريني (كاس واعتماد)', email: 'kas.tenders@alsulaim.sa', role: 'مدير منافسات', branch: 'المقر الرئيسي', status: 'نشط', created_at: '2026-08-01' }
  },
  'kas.supervisor@alsulaim.sa': {
    pass: 'KasTrading@2026',
    profile: { id: 'USR-KAS-02', username: 'kas.supervisor', full_name: 'م. بندر الهويريني (شركة كاس)', email: 'kas.supervisor@alsulaim.sa', role: 'KAS General Manager', branch: 'المقر الرئيسي — الرياض', status: 'نشط', created_at: '2026-08-01' }
  },
  'shelter.supervisor@alsulaim.sa': {
    pass: 'ShelterCare@2026',
    profile: { id: 'USR-SHE-01', username: 'shelter.supervisor', full_name: 'نورة السليمان (مشرفة الإيواء والسكن)', email: 'shelter.supervisor@alsulaim.sa', role: 'Shelter Supervisor', branch: 'مركز إيواء الرياض الرئيسي', status: 'نشط', created_at: '2026-08-01' }
  },
  'client@alsulaim.sa': {
    pass: 'ClientPortal@2026',
    profile: { id: 'USR-CLI-01', username: 'client.user', full_name: 'عبدالله محمد (بوابة المستفيدين)', email: 'client@alsulaim.sa', role: 'عميل مستفيد', branch: 'أونلاين', status: 'نشط', created_at: '2026-08-01' }
  },
  'agent.manila@agency.ph': {
    pass: 'AgencyPartner@2026',
    profile: { id: 'USR-AGN-01', username: 'manila.agent', full_name: 'Manila International Agency', email: 'agent.manila@agency.ph', role: 'وكيل دولي معتمد', branch: 'الفلبين - مانيلا', status: 'نشط', created_at: '2026-08-01' }
  },
  'store.manager@alsulaim.sa': {
    pass: 'StoreOnline@2026',
    profile: { id: 'USR-STR-01', username: 'store.manager', full_name: 'عمر القنوات الرقمية (المتاجر)', email: 'store.manager@alsulaim.sa', role: 'مدير المتاجر الإلكترونية', branch: 'الرقمي', status: 'نشط', created_at: '2026-08-01' }
  }
};

export const authService = {
  /**
   * Resolve username or email to standard system email
   */
  resolveEmail(identifier: string): string {
    const clean = identifier.trim().toLowerCase();
    if (clean.includes('@')) return clean;

    const USERNAME_EMAIL_MAP: Record<string, string> = {
      'khalid.admin': 'khalid@alsulaim.sa',
      'khalid': 'khalid@alsulaim.sa',
      'super.admin': 'admin@alsulaim.sa',
      'admin': 'admin@alsulaim.sa',
      'finance.manager': 'finance@alsulaim.sa',
      'finance': 'finance@alsulaim.sa',
      'operation.user': 'ops@alsulaim.sa',
      'ops': 'ops@alsulaim.sa',
      'saf.manager': 'saf.manager@alsulaim.sa',
      'yaq.operations': 'yaq.operations@alsulaim.sa',
      'top.hr': 'top.hr@alsulaim.sa',
      'kas.tenders': 'kas.tenders@alsulaim.sa',
    };

    return USERNAME_EMAIL_MAP[clean] || `${clean}@alsulaim.sa`;
  },

  /**
   * Sign in with real email/username and password against Supabase & PostgreSQL
   */
  async signIn(identifier: string, password: string) {
    if (!identifier?.trim() || !password?.trim()) {
      return { data: null, error: { message: 'يرجى إدخال اسم المستخدم وكلمة المرور' } };
    }

    const email = this.resolveEmail(identifier);

    // Brute-force protection: block if too many failed attempts
    const bruteForceCheck = checkBruteForce(email);
    if (bruteForceCheck.blocked) {
      return { data: null, error: { message: `تم قفل الحساب مؤقتاً بسبب محاولات دخول متعددة فاشلة. يرجى المحاولة بعد ${bruteForceCheck.remainingSeconds} ثانية.` } };
    }

    // 1. If real Supabase is connected, authenticate with real Supabase GoTrue Auth
    if (!isDummySupabase) {
      try {
        const { data: authData, error: authError } = await supabase.auth.signInWithPassword({
          email,
          password
        });

        if (!authError && authData?.user) {
          const profile = await this.getUserProfile(authData.user.id);
          if (profile.data) {
            localStorage.setItem('ALSULAIM_AUTH_USER', JSON.stringify(profile.data));
            return profile;
          }

          // Construct from auth metadata
          const meta = authData.user.user_metadata || {};
          const fallbackProfile: UserProfile = {
            id: authData.user.id,
            username: meta.username || identifier,
            full_name: meta.full_name || 'مستخدم النظام المعتمد',
            email: authData.user.email || email,
            role: meta.role || 'مسؤول نظام',
            branch: meta.branch || 'الفرع الرئيسي',
            status: 'نشط',
            created_at: authData.user.created_at || new Date().toISOString()
          };
          localStorage.setItem('ALSULAIM_AUTH_USER', JSON.stringify(fallbackProfile));
          return { data: fallbackProfile, error: null };
        }

        // If Supabase returned credentials error, check KNOWN_OFFLINE_USERS fallback before rejecting
        if (authError) {
          const offlineMatch = KNOWN_OFFLINE_USERS[email];
          if (offlineMatch && offlineMatch.pass === password) {
            clearFailedAttempts(email);
            localStorage.setItem('ALSULAIM_AUTH_USER', JSON.stringify(offlineMatch.profile));
            return { data: offlineMatch.profile, error: null };
          }
          recordFailedAttempt(email);
          const msg = authError.message?.toLowerCase() || '';
          if (msg.includes('invalid login credentials') || msg.includes('invalid') || msg.includes('credentials')) {
            return { data: null, error: { message: 'اسم المستخدم أو كلمة المرور غير صحيحة.' } };
          }
        }
      } catch (netErr: any) {
        console.warn('Network error reaching Supabase Auth:', netErr);
      }
    }

    // 2. Offline master fallback check with strict password validation (each account has its OWN password only)
    const offlineMatch = KNOWN_OFFLINE_USERS[email];
    if (offlineMatch && offlineMatch.pass === password) {
      clearFailedAttempts(email);
      localStorage.setItem('ALSULAIM_AUTH_USER', JSON.stringify(offlineMatch.profile));
      return { data: offlineMatch.profile, error: null };
    }

    recordFailedAttempt(email);
    return { data: null, error: { message: 'اسم المستخدم أو كلمة المرور غير صحيحة.' } };
  },

  /**
   * Sign in with Google OAuth via Supabase
   */
  async signInWithGoogle() {
    if (!isDummySupabase) {
      try {
        const { data, error } = await supabase.auth.signInWithOAuth({
          provider: 'google',
          options: {
            redirectTo: window.location.origin,
            queryParams: {
              access_type: 'offline',
              prompt: 'consent'
            }
          }
        });
        if (error) {
          console.warn('Supabase Google OAuth error:', error);
          return { data: null, error: { message: error.message || 'فشل تسجيل الدخول باستخدام حساب Google' } };
        }
        return { data, error: null };
      } catch (netErr: any) {
        console.warn('Network error during Google OAuth:', netErr);
      }
    }

    // Offline / Local development fallback: Simulate authenticated Google Corporate Account
    const googleProfile: UserProfile = {
      id: 'USR-GOOGLE-01',
      username: 'google.executive',
      full_name: 'د. خالد السليم (حساب Google الموحد)',
      email: 'khalid.google@alsulaim.sa',
      role: 'رئيس المجموعة',
      branch: 'المقر الرئيسي',
      status: 'نشط',
      created_at: new Date().toISOString()
    };
    localStorage.setItem('ALSULAIM_AUTH_USER', JSON.stringify(googleProfile));
    return { data: googleProfile, error: null };
  },

  /**
   * Get user profile from system_users table
   */
  async getUserProfile(userId: string) {
    if (isDummySupabase) {
      return { data: null, error: null };
    }
    const { data, error } = await supabase
      .from('system_users')
      .select('*')
      .eq('id', userId)
      .single();

    if (error) {
      console.warn('User profile not found in system_users, using auth user:', error);
      return { data: null, error };
    }

    return { data, error: null };
  },

  /**
   * Sign out
   */
  async signOut() {
    if (isDummySupabase) {
      localStorage.removeItem('ALSULAIM_AUTH_USER');
      return { error: null };
    }
    const { error } = await supabase.auth.signOut();
    localStorage.removeItem('ALSULAIM_AUTH_USER');
    return { error };
  },

  /**
   * Get current session
   */
  async getSession() {
    if (isDummySupabase) {
      const stored = this.getCurrentUser();
      if (stored) {
        return { session: { user: { id: stored.id, profile: stored } }, error: null };
      }
      return { session: null, error: null };
    }
    try {
      const { data: { session }, error } = await supabase.auth.getSession();
      if (session?.user) {
        let { data: profile } = await this.getUserProfile(session.user.id);
        if (!profile) {
          const meta = session.user.user_metadata || {};
          profile = {
            id: session.user.id,
            username: meta.username || session.user.email?.split('@')[0] || 'google.user',
            full_name: meta.full_name || meta.name || 'مستخدم Google المعتمد',
            email: session.user.email || '',
            role: meta.role || 'مسؤول نظام',
            branch: meta.branch || 'الفرع الرئيسي',
            status: 'نشط',
            created_at: session.user.created_at || new Date().toISOString()
          };
        }
        localStorage.setItem('ALSULAIM_AUTH_USER', JSON.stringify(profile));
        return { session: { ...session, user: { ...session.user, profile } }, error };
      }
      return { session: null, error: null };
    } catch {
      return { session: null, error: null };
    }
  },

  /**
   * Subscribe to auth state changes
   */
  onAuthStateChange(callback: (event: string, session: any) => void) {
    if (isDummySupabase) {
      callback('INITIAL_SESSION', null);
      return { data: { subscription: { unsubscribe: () => {} } } };
    }
    return supabase.auth.onAuthStateChange(async (event, session) => {
      if (session?.user) {
        let { data: profile } = await this.getUserProfile(session.user.id);
        if (!profile) {
          const meta = session.user.user_metadata || {};
          profile = {
            id: session.user.id,
            username: meta.username || session.user.email?.split('@')[0] || 'google.user',
            full_name: meta.full_name || meta.name || 'مستخدم Google المعتمد',
            email: session.user.email || '',
            role: meta.role || 'مسؤول نظام',
            branch: meta.branch || 'الفرع الرئيسي',
            status: 'نشط',
            created_at: session.user.created_at || new Date().toISOString()
          };
        }
        localStorage.setItem('ALSULAIM_AUTH_USER', JSON.stringify(profile));
        callback(event, { ...session, user: { ...session.user, profile } });
      } else {
        callback(event, null);
      }
    });
  },

  /**
   * Check if user has admin role
   */
  isAdmin(user: UserProfile | null): boolean {
    if (!user) return false;
    return ['رئيس المجموعة', 'مدير نظام', 'مدير تنفيذي'].includes(user.role);
  },

  /**
   * Check if user has finance role
   */
  isFinance(user: UserProfile | null): boolean {
    if (!user) return false;
    return ['مدير مالي', 'محاسب', 'رئيس المجموعة', 'مدير نظام'].includes(user.role);
  },

  /**
   * Check if user has HR role
   */
  isHR(user: UserProfile | null): boolean {
    if (!user) return false;
    return ['أخصائي موارد بشرية', 'مدير موارد بشرية', 'رئيس المجموعة', 'مدير نظام'].includes(user.role);
  },

  /**
   * Check if user has operations role
   */
  isOperations(user: UserProfile | null): boolean {
    if (!user) return false;
    return ['مشرف تشغيل', 'مدير تشغيل', 'رئيس المجموعة', 'مدير نظام'].includes(user.role);
  },

  /**
   * Get current logged-in user profile from localStorage
   */
  getCurrentUser(): UserProfile | null {
    try {
      const raw = localStorage.getItem('ALSULAIM_AUTH_USER');
      if (raw) return JSON.parse(raw);
    } catch (e) {
      // ignore
    }
    return null;
  },

  /**
   * Check if user has customer service role
   */
  isCustomerService(user: UserProfile | null): boolean {
    if (!user) return false;
    return ['أخصائي خدمة عملاء', 'مدير خدمة عملاء', 'رئيس المجموعة', 'مدير نظام'].includes(user.role);
  }
};

export default authService;