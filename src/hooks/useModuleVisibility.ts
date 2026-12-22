import { useCallback, useEffect, useMemo } from 'react';
import { SIDEBAR_MENU } from '../data/sidebarMenu';
import type { NavItem } from '../types';
import { useAuthContext } from '../contexts/AuthContext';
import { useCompany } from '../contexts/CompanyContext';
import { authService } from '../services/authService';
import { hasActiveSupabaseAuthSession, supabase, isSupabaseConfigured } from '../services/supabaseClient';
import { SUPABASE_SESSION_READY_EVENT } from '../services/supabaseSessionBridge';
import {
  useModuleVisibilityStore,
  resolveUserVisibilityAccess,
  isVisibilityControllerUser,
  normalizeEmployeeVisibilityKey,
  VISIBILITY_SCOPES,
  type VisibilityScope,
} from '../services/moduleVisibility';

let lastLoadedUserKey = '';
let lastLoadAtMs = 0;
let activeHookSubscribers = 0;
let sharedWatcherCleanup: (() => void) | null = null;
let latestUserKeyForWatcher = '';
const FOCUS_RELOAD_INTERVAL_MS = 15_000;

function ensureSharedVisibilityRemoteWatcher(): void {
  if (sharedWatcherCleanup || typeof window === 'undefined') return;

  const triggerSharedReload = (force: boolean) => {
    if (!latestUserKeyForWatcher) return;
    if ((window as unknown as { __KAS_PAGE_UNLOADING__?: boolean }).__KAS_PAGE_UNLOADING__) {
      return;
    }
    const now = Date.now();
    const hasSession = hasActiveSupabaseAuthSession();
    if (!force && now - lastLoadAtMs < FOCUS_RELOAD_INTERVAL_MS) {
      return;
    }
    if (!hasSession && !force) {
      return;
    }
    if (hasSession) {
      lastLoadedUserKey = latestUserKeyForWatcher;
      lastLoadAtMs = now;
    }
    void useModuleVisibilityStore.getState().loadRemoteRules();
  };

  const onSessionReady = () => triggerSharedReload(true);
  const onFocusOrVisible = () => {
    if (typeof document === 'undefined' || document.visibilityState === 'visible') {
      triggerSharedReload(false);
    }
  };
  const authSub = isSupabaseConfigured
    ? supabase.auth.onAuthStateChange((event) => {
        if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED') {
          triggerSharedReload(true);
        }
      })
    : null;

  window.addEventListener(SUPABASE_SESSION_READY_EVENT, onSessionReady);
  window.addEventListener('focus', onFocusOrVisible);
  document.addEventListener('visibilitychange', onFocusOrVisible);

  sharedWatcherCleanup = () => {
    authSub?.data?.subscription?.unsubscribe();
    window.removeEventListener(SUPABASE_SESSION_READY_EVENT, onSessionReady);
    window.removeEventListener('focus', onFocusOrVisible);
    document.removeEventListener('visibilitychange', onFocusOrVisible);
    sharedWatcherCleanup = null;
  };
}

function toScope(value?: string | null): VisibilityScope | null {
  const upper = String(value || '').toUpperCase() as VisibilityScope;
  return VISIBILITY_SCOPES.includes(upper) ? upper : null;
}

/**
 * Effective visibility for the signed-in employee
 * (Org rules -> Department rules -> Abdulrahman's Per-Employee rules -> Personal rules).
 */
export function useModuleVisibility() {
  const { user } = useAuthContext();
  const { activeCompanyId } = useCompany();
  const orgRules = useModuleVisibilityStore((s) => s.orgRules);
  const departmentRules = useModuleVisibilityStore((s) => s.departmentRules);
  const employeeRules = useModuleVisibilityStore((s) => s.employeeRules);
  const employeeProfileOverrides = useModuleVisibilityStore((s) => s.employeeProfileOverrides);
  const personalRules = useModuleVisibilityStore((s) => s.personalRules);
  const loadRemoteRules = useModuleVisibilityStore((s) => s.loadRemoteRules);

  useEffect(() => {
    activeHookSubscribers += 1;
    ensureSharedVisibilityRemoteWatcher();
    return () => {
      activeHookSubscribers = Math.max(0, activeHookSubscribers - 1);
      if (activeHookSubscribers === 0 && sharedWatcherCleanup) {
        sharedWatcherCleanup();
      }
    };
  }, []);

  useEffect(() => {
    const activeUserKey = normalizeEmployeeVisibilityKey(user);
    latestUserKeyForWatcher = activeUserKey || '';
    if (!activeUserKey) {
      lastLoadedUserKey = '';
      return;
    }

    const userChanged = lastLoadedUserKey !== activeUserKey;
    const now = Date.now();
    if (!userChanged && now - lastLoadAtMs < FOCUS_RELOAD_INTERVAL_MS) {
      return;
    }
    const hasSession = hasActiveSupabaseAuthSession();
    if (hasSession || userChanged) {
      lastLoadedUserKey = activeUserKey;
      lastLoadAtMs = now;
      void loadRemoteRules();
    }
  }, [user, loadRemoteRules]);

  const effectiveUser = useMemo(() => {
    if (!user) return null;
    const key = normalizeEmployeeVisibilityKey(user);
    const profOverride = key ? employeeProfileOverrides?.[key] : undefined;
    if (!profOverride) return user;
    return {
      ...user,
      role: profOverride.titleAr || user.role,
      branch: profOverride.branch || user.branch,
      company_id: profOverride.companyId || user.company_id,
      department_id: (profOverride.departmentId as any) || user.department_id,
    };
  }, [user, employeeProfileOverrides]);

  const companyScope = useMemo<VisibilityScope | null>(() => {
    const own = toScope(effectiveUser?.company_id);
    if (own && own !== 'ALL') return own;
    // Group-level accounts follow the company they are currently viewing.
    return toScope(activeCompanyId as string);
  }, [effectiveUser?.company_id, activeCompanyId]);

  const resolved = useMemo(
    () =>
      resolveUserVisibilityAccess(SIDEBAR_MENU, effectiveUser, activeCompanyId as string, {
        orgRules,
        departmentRules,
        employeeRules,
        personalRules,
      }),
    [effectiveUser, activeCompanyId, orgRules, departmentRules, employeeRules, personalRules]
  );

  const { hiddenIds, grantedIds, grantedHrefs, blockedHrefs, visibleMenu } = resolved;

  const isHrefBlocked = useCallback(
    (href?: string | null) => Boolean(href && blockedHrefs.has(href)),
    [blockedHrefs]
  );
  const isPartHidden = useCallback((partId: string) => hiddenIds.has(partId), [hiddenIds]);

  const isAdmin = authService.isAdmin(user);
  const isVisibilityController = isVisibilityControllerUser(user) || isAdmin;

  return {
    hiddenIds,
    grantedIds,
    grantedHrefs,
    blockedHrefs,
    visibleMenu: visibleMenu as NavItem[],
    companyScope,
    isAdmin,
    isVisibilityController,
    isHrefBlocked,
    isPartHidden,
  };
}

export default useModuleVisibility;
