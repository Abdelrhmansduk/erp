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
const FOCUS_RELOAD_INTERVAL_MS = 15_000;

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
    const activeUserKey = normalizeEmployeeVisibilityKey(user);
    if (!activeUserKey) {
      lastLoadedUserKey = '';
      return;
    }

    const triggerRemoteLoad = (force = false) => {
      const now = Date.now();
      const userChanged = lastLoadedUserKey !== activeUserKey;
      const hasSession = hasActiveSupabaseAuthSession();
      if (!force && !userChanged && now - lastLoadAtMs < FOCUS_RELOAD_INTERVAL_MS) {
        return;
      }
      if (!hasSession && !force && !userChanged) {
        return;
      }
      if (hasSession) {
        lastLoadedUserKey = activeUserKey;
        lastLoadAtMs = now;
      }
      void loadRemoteRules();
    };

    triggerRemoteLoad(lastLoadedUserKey !== activeUserKey);

    const onSessionReady = () => triggerRemoteLoad(true);
    const onFocusOrVisible = () => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        triggerRemoteLoad(false);
      }
    };
    const authSub = isSupabaseConfigured
      ? supabase.auth.onAuthStateChange((event) => {
          if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED' || event === 'INITIAL_SESSION') {
            triggerRemoteLoad(true);
          }
        })
      : null;

    window.addEventListener(SUPABASE_SESSION_READY_EVENT, onSessionReady);
    window.addEventListener('focus', onFocusOrVisible);
    document.addEventListener('visibilitychange', onFocusOrVisible);
    return () => {
      authSub?.data?.subscription?.unsubscribe();
      window.removeEventListener(SUPABASE_SESSION_READY_EVENT, onSessionReady);
      window.removeEventListener('focus', onFocusOrVisible);
      document.removeEventListener('visibilitychange', onFocusOrVisible);
    };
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
