import React, { createContext, useContext, useState, useEffect } from 'react';
import { CompanyId, RoleType, PermissionAction, UserPermission } from '../types';
import { useCompany, normalizeCompanyId } from './CompanyContext';
import { authService, UserProfile } from '../services/authService';
import { SIDEBAR_MENU } from '../data/sidebarMenu';
import {
  useModuleVisibilityStore,
  resolveUserVisibilityAccess,
  getEmployeeProfileOverride,
} from '../services/moduleVisibility';

export interface UserRoleProfile {
  id: string;
  name: string;
  role: RoleType;
  primaryCompanyId: CompanyId;
  allowedCompanyIds: CompanyId[]; // 'all' or list of company IDs
  permissions: UserPermission[];
}

const FULL_MODULE_ACTIONS: PermissionAction[] = [
  'view',
  'create',
  'edit',
  'approve',
  'post',
  'cancel',
  'export',
  'print',
  'download',
  'share',
  'delete',
];

const VISIBILITY_TO_RBAC_MODULES: Array<{
  module: string;
  groupScoped?: boolean;
  matchIdsOrHrefs: string[];
}> = [
  {
    module: 'finance',
    matchIdsOrHrefs: [
      'dept-2-finance',
      'smacc-accounting',
      'finance-home',
      'finance',
      'zatca',
      'vouchers',
      'receipt-vouchers',
      'payment-vouchers',
      'invoices',
      'journals',
      'chart-accounts',
      'financial-requests',
      'banks-boxes',
      'ifrs-engine',
    ],
  },
  {
    module: 'reports',
    matchIdsOrHrefs: [
      'dept-2-finance',
      'reports',
      'financial-reports',
      'sales-reports',
      'recruitment-reports',
      'trial-balance',
      'income-statement',
      'balance-sheet',
    ],
  },
  {
    module: 'hr',
    matchIdsOrHrefs: [
      'dept-6-hr',
      'employees',
      'add-employee',
      'payroll',
      'payrolls',
      'attendances',
      'leaves',
      'welcome-screens',
      'hr-welcome-signage',
      'hr-alerts-compliance',
      'legal-compliance',
    ],
  },
  {
    module: 'recruitment',
    matchIdsOrHrefs: [
      'dept-3-recruitment',
      'current-contracts',
      'recruitment-contracts',
      'create-contract',
      'orders',
      'ingaz-delegations',
      'visas',
    ],
  },
  {
    module: 'rental',
    matchIdsOrHrefs: [
      'dept-4-rental',
      'rent-contracts',
      'active-rent',
      'create-rent',
      'available-workers',
    ],
  },
  {
    module: 'ats',
    matchIdsOrHrefs: [
      'dept-5-ats',
      'transactions-followup',
      'cvs-recruitment',
      'cvs-rental',
      'create-cv',
      'ingaz',
      'external-offices',
    ],
  },
  {
    module: 'crm',
    matchIdsOrHrefs: [
      'dept-7-crm',
      'clients',
      'new-client',
      'complaints',
      'create-complaint',
      'crm-marketing-hub',
      'crm-leads-pipeline',
      'marketing-campaigns',
      'marketing-studio',
      'whatsapp-inbox',
    ],
  },
  {
    module: 'shelter',
    matchIdsOrHrefs: [
      'dept-8-shelter',
      'shelter-suite',
      'shelter',
      'create-shelter',
      'ewaa-operations',
      'room-management',
    ],
  },
  {
    module: 'logistics',
    matchIdsOrHrefs: [
      'dept-9-logistics',
      'fleet-movement',
      'fleet-movement-hub',
      'arrival-matrix',
      'worker-handover-schedules',
      'ansam-intercity',
      'amyal-tickets',
      'fleet-vehicles',
      'fleet-compliance',
      'fleet-maintenance',
      'travel',
      'airport-reception',
      'dispatches',
      'group-dispatch',
    ],
  },
  {
    module: 'tenders',
    matchIdsOrHrefs: [
      'dept-9-tenders',
      'kas-suite',
      'tenders-boq',
      'tenders',
      'kas-etmad-cloud',
      'kas-car-showroom',
      'kas-imal',
      'kas-warehouse',
    ],
  },
  {
    module: 'hospitality',
    groupScoped: true,
    matchIdsOrHrefs: ['hospitality', 'hospitality-admin'],
  },
  {
    module: 'gov-integrations',
    groupScoped: true,
    matchIdsOrHrefs: [
      'gov-integrations',
      'gov-integrations-exec',
      'gov-integrations-finance',
      'gov-integrations-hr',
      'government-hub',
    ],
  },
];

const GUEST_RESTRICTED_PROFILE: UserRoleProfile = {
  id: 'unauthenticated',
  name: 'زائر غير مصادق',
  role: 'VIEWER',
  primaryCompanyId: 'SAF',
  allowedCompanyIds: [],
  permissions: [],
};

export function buildRoleProfileFromAuthUser(user: UserProfile | null): UserRoleProfile {
  if (!user) return GUEST_RESTRICTED_PROFILE;

  const profOverride = getEmployeeProfileOverride(user);
  const rawComp = profOverride?.companyId || user.company_id || 'SAF';
  const assignedCompany: CompanyId =
    String(rawComp).trim().toUpperCase() === 'ALL'
      ? 'all'
      : normalizeCompanyId(rawComp as CompanyId);
  const effectiveDept = profOverride?.departmentId || user.department_id;
  const effectiveUser: UserProfile = {
    ...user,
    company_id: assignedCompany,
    department_id: (effectiveDept as UserProfile['department_id']) || user.department_id,
    role: profOverride?.titleAr || user.role,
  };

  const resolvedAllowedCompanies: CompanyId[] =
    assignedCompany === 'all'
      ? ['all', 'SAF', 'YAQ', 'TOP', 'DAR', 'KAS']
      : [assignedCompany];

  if (authService.isAdmin(effectiveUser)) {
    return {
      id: effectiveUser.id,
      name: effectiveUser.full_name,
      role: 'SUPER_ADMIN',
      primaryCompanyId: 'all',
      allowedCompanyIds: ['all', 'SAF', 'YAQ', 'TOP', 'DAR', 'KAS'],
      permissions: [
        {
          module: '*',
          actions: FULL_MODULE_ACTIONS,
          scope: 'GROUP',
        },
      ],
    };
  }

  let baseRole: RoleType = 'OPERATIONS_OFFICER';
  let baseAllowedCompanies: CompanyId[] = [...resolvedAllowedCompanies];
  const permissionMap = new Map<string, UserPermission>();

  const upsertPerm = (perm: UserPermission) => {
    const existing = permissionMap.get(perm.module);
    if (!existing) {
      permissionMap.set(perm.module, {
        ...perm,
        actions: Array.from(new Set(perm.actions)),
      });
      return;
    }
    permissionMap.set(perm.module, {
      ...existing,
      actions: Array.from(new Set([...existing.actions, ...perm.actions])),
      scope: existing.scope === 'GROUP' || perm.scope === 'GROUP' ? 'GROUP' : existing.scope,
    });
  };

  if (authService.isFinance(effectiveUser)) {
    const isGroupFinance = effectiveUser.role === 'مدير مالي' || assignedCompany === 'all';
    baseRole = isGroupFinance ? 'GROUP_FINANCE' : 'ACCOUNTANT';
    if (isGroupFinance) {
      baseAllowedCompanies = ['all', 'SAF', 'YAQ', 'TOP', 'DAR', 'KAS'];
    }
    upsertPerm({
      module: 'finance',
      actions: ['view', 'create', 'edit', 'approve', 'post', 'export', 'print', 'download'],
      scope: isGroupFinance ? 'GROUP' : 'COMPANY',
      companyId: assignedCompany,
    });
    upsertPerm({
      module: 'reports',
      actions: ['view', 'print', 'export'],
      scope: isGroupFinance ? 'GROUP' : 'COMPANY',
      companyId: assignedCompany,
    });
  } else if (authService.isHR(effectiveUser)) {
    baseRole = 'GROUP_HR';
    upsertPerm({
      module: 'hr',
      actions: ['view', 'create', 'edit', 'approve', 'export', 'print'],
      scope: assignedCompany === 'all' ? 'GROUP' : 'COMPANY',
      companyId: assignedCompany,
    });
  } else {
    upsertPerm({
      module: effectiveUser.department_id || 'operations',
      actions: ['view', 'create', 'edit', 'print'],
      scope: assignedCompany === 'all' ? 'GROUP' : 'COMPANY',
      companyId: assignedCompany,
    });
  }

  // Merge granular per-employee & per-department visibility grants from Eng. Abdulrahman
  const vis = resolveUserVisibilityAccess(SIDEBAR_MENU, effectiveUser);
  if (vis.grantedIds.size > 0 || vis.grantedHrefs.size > 0) {
    for (const rule of VISIBILITY_TO_RBAC_MODULES) {
      const isGranted = rule.matchIdsOrHrefs.some(
        (token) => vis.grantedIds.has(token) || vis.grantedHrefs.has(token)
      );
      if (isGranted) {
        const permScope =
          rule.groupScoped || assignedCompany === 'all' ? 'GROUP' : 'COMPANY';
        upsertPerm({
          module: rule.module,
          actions: FULL_MODULE_ACTIONS,
          scope: permScope,
          companyId: assignedCompany,
        });
        if (
          ['recruitment', 'rental', 'ats', 'shelter'].includes(rule.module)
        ) {
          upsertPerm({
            module: 'operations',
            actions: FULL_MODULE_ACTIONS,
            scope: permScope,
            companyId: assignedCompany,
          });
        }
      }
    }
  }

  return {
    id: effectiveUser.id,
    name: effectiveUser.full_name,
    role: baseRole,
    primaryCompanyId: assignedCompany,
    allowedCompanyIds: baseAllowedCompanies,
    permissions: Array.from(permissionMap.values()),
  };
}

interface RBACContextType {
  currentRoleProfile: UserRoleProfile;
  setRoleProfile: (profile: UserRoleProfile) => void;
  hasPermission: (module: string, action: PermissionAction, targetCompanyId?: CompanyId) => boolean;
  canAccessCompany: (companyId: CompanyId) => boolean;
  requiresMultiApproval: (module: string, amount?: number) => boolean;
  isSuperAdmin: boolean;
  isGroupLevel: boolean;
}

const RBACContext = createContext<RBACContextType | undefined>(undefined);

export const RBACProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [currentRoleProfile, setRoleProfile] = useState<UserRoleProfile>(() =>
    buildRoleProfileFromAuthUser(authService.getCurrentUser())
  );
  const { activeCompanyId } = useCompany();

  useEffect(() => {
    const syncRole = (profile: UserProfile | null) => {
      setRoleProfile(buildRoleProfileFromAuthUser(profile));
    };
    syncRole(authService.getCurrentUser());
    const { data: { subscription } } = authService.onAuthStateChange((_event, session) => {
      syncRole(session?.user?.profile || authService.getCurrentUser());
    });
    const handleDirectAuthUpdate = (e: any) => {
      syncRole(e?.detail?.profile ?? authService.getCurrentUser());
    };
    const handleVisibilityUpdate = () => {
      syncRole(authService.getCurrentUser());
    };
    const unsubscribeVisibility = useModuleVisibilityStore.subscribe(() => {
      syncRole(authService.getCurrentUser());
    });
    window.addEventListener('alsulaim-auth-updated', handleDirectAuthUpdate);
    window.addEventListener('alsulaim-visibility-updated', handleVisibilityUpdate);
    return () => {
      subscription.unsubscribe();
      unsubscribeVisibility();
      window.removeEventListener('alsulaim-auth-updated', handleDirectAuthUpdate);
      window.removeEventListener('alsulaim-visibility-updated', handleVisibilityUpdate);
    };
  }, []);

  const isSuperAdmin = currentRoleProfile.role === 'SUPER_ADMIN';

  const isGroupLevel =
    isSuperAdmin ||
    currentRoleProfile.role === 'GROUP_ADMIN' ||
    currentRoleProfile.role === 'GROUP_FINANCE' ||
    currentRoleProfile.role === 'GROUP_HR';

  const canAccessCompany = (targetCompanyId: CompanyId): boolean => {
    if (isSuperAdmin || currentRoleProfile.allowedCompanyIds.includes('all')) return true;
    return currentRoleProfile.allowedCompanyIds.includes(targetCompanyId);
  };

  const hasPermission = (module: string, action: PermissionAction, targetCompanyId?: CompanyId): boolean => {
    if (isSuperAdmin) return true;

    // Search permissions array first so GROUP-scoped grants (e.g. hospitality, gov-integrations) work across all companies
    const matched = currentRoleProfile.permissions.find(
      (p) => (p.module === '*' || p.module === module) && p.actions.includes(action)
    );

    if (!matched) return false;

    if (matched.scope === 'GROUP' || isGroupLevel) return true;

    const companyToTest = targetCompanyId || activeCompanyId;
    if (!canAccessCompany(companyToTest)) return false;

    if (matched.scope === 'COMPANY') {
      return matched.companyId === companyToTest || currentRoleProfile.primaryCompanyId === companyToTest;
    }

    return true;
  };

  const requiresMultiApproval = (module: string, amount?: number): boolean => {
    if (isSuperAdmin) return false;
    // Tenders > 100,000 SAR require multi-approval
    if (module === 'tenders' && amount && amount > 100000) return true;
    // Financial postings > 50,000 SAR require multi-approval
    if (module === 'finance' && amount && amount > 50000) return true;
    return false;
  };

  return (
    <RBACContext.Provider
      value={{
        currentRoleProfile,
        setRoleProfile,
        hasPermission,
        canAccessCompany,
        requiresMultiApproval,
        isSuperAdmin,
        isGroupLevel,
      }}
    >
      {children}
    </RBACContext.Provider>
  );
};

export const useRBAC = (): RBACContextType => {
  const context = useContext(RBACContext);
  if (!context) {
    throw new Error('useRBAC must be used within an RBACProvider');
  }
  return context;
};
