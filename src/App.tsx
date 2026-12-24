import React, { useState, useEffect, useMemo, useRef, lazy, Suspense } from 'react';
import { Loader2 } from 'lucide-react';
import { AppShell } from './components/layout/AppShell';
import { LanguageProvider } from './i18n/LanguageContext';
import { AuthProvider } from './contexts/AuthContext';
import { CompanyProvider } from './contexts/CompanyContext';
import { IamSessionProvider } from './contexts/IamSessionContext';
import { CompanyId } from './types';
import { ImpersonationProvider } from './contexts/ImpersonationContext';
import { RBACProvider } from './contexts/RBACContext';

import { useAppStore } from './stores/appStore';
import {
  authService,
  resolveDepartmentAndCompany,
  CORPORATE_DEPARTMENTS,
  DepartmentId,
} from './services/authService';
import { legalService } from './services/legalService';
import { useAuthContext } from './contexts/AuthContext';
import { UniversalNotificationToaster } from './components/common/UniversalNotificationToaster';
import { PwaInstallPrompt } from './components/common/PwaInstallPrompt';
import { useModuleVisibility } from './hooks/useModuleVisibility';
import { ExecutiveWelcomeScreen } from './components/auth/ExecutiveWelcomeScreen';
import { CloudflareEntryGate } from './components/auth/CloudflareEntryGate';
import { CloudSyncSessionActivationBanner } from './components/auth/CloudSyncSessionActivationBanner';
import { ErrorBoundary } from './components/ErrorBoundary';
import { employeeMonitoringService } from './services/employeeMonitoringService';
import { backgroundExecutionService } from './services/backgroundExecutionService';
import { realtimeSubscriptionService } from './services/realtimeSubscriptionService';
import { notificationPopupEngine } from './services/notificationPopupEngine';
import {
  hasCompletedSessionCheckIn,
  clearSessionCheckInStamp,
} from './services/biometricAttendanceGateService';
import { snoozeGoogleBindingPrompt } from './services/employeeExperienceEngine';
import type { GateModalMode } from './components/auth/BiometricCameraAttendanceGateModal';

import './styles/index.css';
import './styles/layout.css';
import './styles/components.css';
import './styles/motion.css';
import './styles/appearance.css';
import './styles/print.css';

// Resilient Lazy Import with Auto-Recovery on Deployment Cache Mismatch
function lazyWithRetry<T extends React.ComponentType<any>>(
  factory: () => Promise<{ default: T } | any>
) {
  return lazy(() =>
    factory().catch((error: any) => {
      console.warn('Chunk import failed, attempting self-healing reload:', error);
      const isChunkError =
        error?.name === 'ChunkLoadError' ||
        error?.message?.includes('Failed to fetch dynamically imported module') ||
        error?.message?.includes('Expected a JavaScript-or-Wasm module script') ||
        error?.message?.includes('Importing a module script failed');

      if (isChunkError) {
        const reloadKey = 'erp_lazy_retry_lock';
        const last = sessionStorage.getItem(reloadKey);
        if (!last || Date.now() - Number(last) > 10000) {
          sessionStorage.setItem(reloadKey, String(Date.now()));
          window.location.reload();
          return new Promise(() => {}); // prevent further error cascade during reload
        }
      }
      throw error;
    })
  );
}

// Dynamic Lazy Imports for Enterprise Modules
const DashboardPage = lazyWithRetry(() => import('./pages/DashboardPage').then(m => ({ default: m.DashboardPage })));
const GroupCommandCenterPage = lazyWithRetry(() => import('./pages/GroupCommandCenterPage').then(m => ({ default: m.GroupCommandCenterPage })));
const MultiAgentOrchestratorPage = lazyWithRetry(() => import('./pages/MultiAgentOrchestratorPage').then(m => ({ default: m.MultiAgentOrchestratorPage })));
const ExecutiveInterviewSchedulerPage = lazyWithRetry(() => import('./pages/ExecutiveInterviewSchedulerPage').then(m => ({ default: m.ExecutiveInterviewSchedulerPage })));
const CompanySelectorPortal = lazyWithRetry(() => import('./components/portal/CompanySelectorPortal').then(m => ({ default: m.CompanySelectorPortal })));
const EnterpriseATSPipelinePage = lazyWithRetry(() => import('./pages/EnterpriseATSPipelinePage').then(m => ({ default: m.EnterpriseATSPipelinePage })));
const ExternalOfficesAgentsPage = lazyWithRetry(() => import('./pages/ExternalOfficesAgentsPage').then(m => ({ default: m.ExternalOfficesAgentsPage })));
const UnifiedCommunicationCenterPage = lazyWithRetry(() => import('./pages/UnifiedCommunicationCenterPage').then(m => ({ default: m.UnifiedCommunicationCenterPage })));
const MicrosoftIntegrationCenterPage = lazyWithRetry(() => import('./pages/MicrosoftIntegrationCenterPage').then(m => ({ default: m.MicrosoftIntegrationCenterPage })));

const RecruitmentContractsPage = lazyWithRetry(() => import('./pages/RecruitmentContractsPage').then(m => ({ default: m.RecruitmentContractsPage })));
const ContractManagementSystemPage = lazyWithRetry(() => import('./pages/ContractManagementSystemPage').then(m => ({ default: m.ContractManagementSystemPage })));
const MusanedIntegrationPlanPage = lazyWithRetry(() => import('./pages/MusanedIntegrationPlanPage').then(m => ({ default: m.MusanedIntegrationPlanPage })));
const GovIntegrationHubPage = lazyWithRetry(() => import('./pages/GovIntegrationHubPage').then(m => ({ default: m.GovIntegrationHubPage })));
const RentContractsPage = lazyWithRetry(() => import('./pages/RentContractsPage').then(m => ({ default: m.RentContractsPage })));
const CreateCVPage = lazyWithRetry(() => import('./pages/CreateCVPage').then(m => ({ default: m.CreateCVPage })));
const CVsBankPage = lazyWithRetry(() => import('./pages/CVsBankPage').then(m => ({ default: m.CVsBankPage })));
const OrdersPage = lazyWithRetry(() => import('./pages/OrdersPage').then(m => ({ default: m.OrdersPage })));
const ShelterPage = lazyWithRetry(() => import('./pages/ShelterPage').then(m => ({ default: m.ShelterPage })));
import { resolvePortalContextFromHostname } from './config/kasErpDomainConfig';
const ShelterSuitePortalPage = lazyWithRetry(() => import('./pages/ShelterSuitePortalPage').then(m => ({ default: m.ShelterSuitePortalPage })));
const EwaaStandalonePortalPage = lazyWithRetry(() => import('./pages/EwaaStandalonePortalPage').then(m => ({ default: m.EwaaStandalonePortalPage })));
const SponsorshipTransferPage = lazyWithRetry(() => import('./pages/SponsorshipTransferPage').then(m => ({ default: m.SponsorshipTransferPage })));
const TravelPage = lazyWithRetry(() => import('./pages/TravelPage').then(m => ({ default: m.TravelPage })));
const FleetAndMovementHubPage = lazyWithRetry(() => import('./pages/FleetAndMovementHubPage').then(m => ({ default: m.FleetAndMovementHubPage })));
const ComplaintsPage = lazyWithRetry(() => import('./pages/ComplaintsPage').then(m => ({ default: m.ComplaintsPage })));
const HospitalityPage = lazyWithRetry(() => import('./pages/HospitalityPage').then(m => ({ default: m.HospitalityPage })));
const OfficesPage = lazyWithRetry(() => import('./pages/OfficesPage').then(m => ({ default: m.OfficesPage })));
const FinancialRequestsPage = lazyWithRetry(() => import('./pages/FinancialRequestsPage').then(m => ({ default: m.FinancialRequestsPage })));
const FinancePage = lazyWithRetry(() => import('./pages/FinancePage').then(m => ({ default: m.FinancePage })));
const ClientsPage = lazyWithRetry(() => import('./pages/ClientsPage').then(m => ({ default: m.ClientsPage })));
const CrmMarketingHubPage = lazyWithRetry(() => import('./pages/CrmMarketingHubPage').then(m => ({ default: m.CrmMarketingHubPage })));
const HRPage = lazyWithRetry(() => import('./pages/HRPage').then(m => ({ default: m.HRPage })));
const EmployeeHousingPage = lazyWithRetry(() => import('./pages/EmployeeHousingPage').then(m => ({ default: m.EmployeeHousingPage })));
const ReportsPage = lazyWithRetry(() => import('./pages/ReportsPage').then(m => ({ default: m.ReportsPage })));
const SettingsPage = lazyWithRetry(() => import('./pages/SettingsPage').then(m => ({ default: m.SettingsPage })));
const UsersPage = lazyWithRetry(() => import('./pages/UsersPage').then(m => ({ default: m.UsersPage })));
const LoginPage = lazyWithRetry(() => import('./pages/LoginPage').then(m => ({ default: m.LoginPage })));
const LandingPage = lazyWithRetry(() => import('./pages/LandingPage').then(m => ({ default: m.LandingPage })));
const WhatsAppInboxPage = lazyWithRetry(() => import('./pages/WhatsAppInboxPage').then(m => ({ default: m.WhatsAppInboxPage })));
const AgentImportsPage = lazyWithRetry(() => import('./pages/AgentImportsPage').then(m => ({ default: m.AgentImportsPage })));
const ZATCAPage = lazyWithRetry(() => import('./pages/ZATCAPage').then(m => ({ default: m.ZATCAPage })));
const AttendancesPage = lazyWithRetry(() => import('./pages/AttendancesPage').then(m => ({ default: m.AttendancesPage })));
const RentPackagesPage = lazyWithRetry(() => import('./pages/RentPackagesPage').then(m => ({ default: m.RentPackagesPage })));
const ActivityLogPage = lazyWithRetry(() => import('./pages/ActivityLogPage').then(m => ({ default: m.ActivityLogPage })));
const WebsiteVisitorsPage = lazyWithRetry(() => import('./pages/WebsiteVisitorsPage').then(m => ({ default: m.WebsiteVisitorsPage })));
const SentMessagesPage = lazyWithRetry(() => import('./pages/SentMessagesPage').then(m => ({ default: m.SentMessagesPage })));
const CustodiesPage = lazyWithRetry(() => import('./pages/CustodiesPage').then(m => ({ default: m.CustodiesPage })));
const CostCentersPage = lazyWithRetry(() => import('./pages/CostCentersPage').then(m => ({ default: m.CostCentersPage })));
const JournalsPage = lazyWithRetry(() => import('./pages/JournalsPage').then(m => ({ default: m.JournalsPage })));
const MasterConstantsPage = lazyWithRetry(() => import('./pages/MasterConstantsPage').then(m => ({ default: m.MasterConstantsPage })));
const AppLauncherPage = lazyWithRetry(() => import('./pages/AppLauncherPage').then(m => ({ default: m.AppLauncherPage })));
const IngazPage = lazyWithRetry(() => import('./pages/IngazPage').then(m => ({ default: m.IngazPage })));
const AdminDashboardPage = lazyWithRetry(() => import('./pages/AdminDashboardPage').then(m => ({ default: m.AdminDashboardPage })));
const BranchCommunicationPage = lazyWithRetry(() => import('./pages/BranchCommunicationPage').then(m => ({ default: m.BranchCommunicationPage })));
const GroupDispatchPage = lazyWithRetry(() => import('./pages/GroupDispatchPage').then(m => ({ default: m.GroupDispatchPage })));
const BranchDepartmentsPage = lazyWithRetry(() => import('./pages/BranchDepartmentsPage').then(m => ({ default: m.BranchDepartmentsPage })));
const DataImportWizardPage = lazyWithRetry(() => import('./pages/DataImportWizardPage').then(m => ({ default: m.DataImportWizardPage })));
const SmaccModulesPage = lazyWithRetry(() => import('./pages/SmaccModulesPage').then(m => ({ default: m.SmaccModulesPage })));
const SmaccAccountingPage = lazyWithRetry(() => import('./pages/SmaccAccountingPage').then(m => ({ default: m.SmaccAccountingPage })));
const SmaccInventoryAssetsPage = lazyWithRetry(() => import('./pages/SmaccInventoryAssetsPage').then(m => ({ default: m.SmaccInventoryAssetsPage })));
const SmaccEmployeesSettingsPage = lazyWithRetry(() => import('./pages/SmaccEmployeesSettingsPage').then(m => ({ default: m.SmaccEmployeesSettingsPage })));
const LegalCompliancePage = lazyWithRetry(() => import('./pages/LegalCompliancePage').then(m => ({ default: m.LegalCompliancePage })));
const TendersBOQPage = lazyWithRetry(() => import('./pages/TendersBOQPage').then(m => ({ default: m.TendersBOQPage })));
const KasExactReplicaTablesPage = lazyWithRetry(() => import('./pages/KasExactReplicaTablesPage').then(m => ({ default: m.KasExactReplicaTablesPage })));
const KasWarehouseManagementPage = lazyWithRetry(() => import('./pages/KasWarehouseManagementPage').then(m => ({ default: m.KasWarehouseManagementPage })));
const KasEtimadCloudPage = lazyWithRetry(() => import('./pages/KasEtimadCloudPage').then(m => ({ default: m.KasEtimadCloudPage })));
const KasSuitePortalPage = lazyWithRetry(() => import('./pages/KasSuitePortalPage').then(m => ({ default: m.KasSuitePortalPage })));
const KasCarShowroomPage = lazyWithRetry(() => import('./pages/KasCommercialDivisionsPage').then(m => ({ default: m.KasCarShowroomPage })));
const KasImalDivisionPage = lazyWithRetry(() => import('./pages/KasCommercialDivisionsPage').then(m => ({ default: m.KasImalDivisionPage })));
const KasCommercialDivisionsPage = lazyWithRetry(() => import('./pages/KasCommercialDivisionsPage').then(m => ({ default: m.KasCommercialDivisionsPage })));
const EmployeeSelfServicePage = lazyWithRetry(() => import('./pages/EmployeeSelfServicePage').then(m => ({ default: m.EmployeeSelfServicePage })));
const IdentityAccessManagementPage = lazyWithRetry(() => import('./pages/IdentityAccessManagementPage').then(m => ({ default: m.IdentityAccessManagementPage })));
const ClientPortalPage = lazyWithRetry(() => import('./pages/ClientPortalPage').then(m => ({ default: m.ClientPortalPage })));
const ForeignAgencyPortalPage = lazyWithRetry(() => import('./pages/ForeignAgencyPortalPage').then(m => ({ default: m.ForeignAgencyPortalPage })));
const TransactionsFollowupCenterPage = lazyWithRetry(() => import('./pages/TransactionsFollowupCenterPage').then(m => ({ default: m.TransactionsFollowupCenterPage })));
const EmployeeMonitoringPage = lazyWithRetry(() => import('./pages/EmployeeMonitoringPage').then(m => ({ default: m.EmployeeMonitoringPage })));
const AICopilotWidget = lazyWithRetry(() => import('./components/common/AICopilotWidget').then(m => ({ default: m.AICopilotWidget })));
const QuickSearchModal = lazyWithRetry(() => import('./components/common/QuickSearchModal').then(m => ({ default: m.QuickSearchModal })));
const LegalDisclaimerModal = lazyWithRetry(() => import('./components/legal/LegalDisclaimerModal').then(m => ({ default: m.LegalDisclaimerModal })));
const GoogleAccountBindingModal = lazyWithRetry(() => import('./components/auth/GoogleAccountBindingModal').then(m => ({ default: m.GoogleAccountBindingModal })));
const BiometricCameraAttendanceGateModal = lazyWithRetry(() =>
  import('./components/auth/BiometricCameraAttendanceGateModal').then((m) => ({
    default: m.BiometricCameraAttendanceGateModal,
  }))
);
const DeskQrPhoneScanPage = lazyWithRetry(() =>
  import('./components/auth/DeskQrPhoneScanPage').then((m) => ({
    default: m.DeskQrPhoneScanPage,
  }))
);
const MobileWebRtcSoftphonePage = lazyWithRetry(() =>
  import('./components/crm/MobileWebRtcSoftphonePage').then((m) => ({
    default: m.MobileWebRtcSoftphonePage,
  }))
);

const PublicCareerPortalView = lazyWithRetry(() =>
  import('./components/hr/PublicCareerPortalView').then((m) => ({
    default: m.PublicCareerPortalView,
  }))
);
const AdvancedRecruitmentSuitePage = lazyWithRetry(() =>
  import('./pages/AdvancedRecruitmentSuitePage').then((m) => ({
    default: m.AdvancedRecruitmentSuitePage,
  }))
);
const AdvancedRentalAndContractFinancePage = lazyWithRetry(() =>
  import('./pages/AdvancedRentalAndContractFinancePage').then((m) => ({
    default: m.AdvancedRentalAndContractFinancePage,
  }))
);
const LaborCasesAndArchiveMigrationPage = lazyWithRetry(() =>
  import('./pages/LaborCasesAndArchiveMigrationPage').then((m) => ({
    default: m.LaborCasesAndArchiveMigrationPage,
  }))
);
const PublicCustomerSelectionAndTrackPage = lazyWithRetry(() =>
  import('./pages/PublicCustomerSelectionAndTrackPage').then((m) => ({
    default: m.PublicCustomerSelectionAndTrackPage,
  }))
);
const AlSafeer22TablesMasterVaultPage = lazyWithRetry(() =>
  import('./pages/AlSafeer22TablesMasterVaultPage').then((m) => ({
    default: m.AlSafeer22TablesMasterVaultPage,
  }))
);
const CorporateDigitalSignagePlayer = lazyWithRetry(() =>
  import('./components/hr/CorporateDigitalSignagePlayer').then((m) => ({
    default: m.CorporateDigitalSignagePlayer,
  }))
);
const NetworkBiometricDevicesHub = lazyWithRetry(() =>
  import('./components/hr/NetworkBiometricDevicesHub').then((m) => ({
    default: m.NetworkBiometricDevicesHub,
  }))
);

const PageFallback: React.FC = () => (
  <div className="flex flex-col items-center justify-center min-h-[400px] w-full p-8">
    <Loader2 className="w-10 h-10 animate-spin text-[#707070] mb-3" />
    <span className="text-sm font-medium text-[#707070] animate-pulse">جاري تحميل النظام المؤسسي...</span>
  </div>
);

const MainContent: React.FC = () => {
  const {
    flowState,
    setFlowState,
    loginPortalCode,
    navigateToCompanyLogin,
    activeTab,
    activeTabTitle,
    setActiveTab,
    syncFromUrlLocation,
  } = useAppStore();
  const { user, session, loading: authLoading, isAuthenticated, mfaRequirement, signOut } = useAuthContext();
  const { isHrefBlocked, isPartHidden, visibleMenu } = useModuleVisibility();
  const isHrefBlockedRef = useRef(isHrefBlocked);
  isHrefBlockedRef.current = isHrefBlocked;

  const [showLegalModal, setShowLegalModal] = useState(false);
  const [legalCheckDone, setLegalCheckDone] = useState(false);
  const [showGoogleBindingModal, setShowGoogleBindingModal] = useState(false);
  const [googleBindingModalForced, setGoogleBindingModalForced] = useState(false);
  const [attendanceGate, setAttendanceGate] = useState<{
    open: boolean;
    mode: GateModalMode;
  }>({ open: false, mode: 'CHECK_IN' });

  useEffect(() => {
    const onPopState = () => {
      syncFromUrlLocation();
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [syncFromUrlLocation]);

  // Display-only profile for the legal modal / telemetry. Never used for access decisions.
  const currentUserForLegal = useMemo(() => {
    const scope = resolveDepartmentAndCompany(
      user?.email || user?.username || '',
      user?.role,
      user?.company_id,
      user?.department_id
    );
    const deptMeta = CORPORATE_DEPARTMENTS[scope.departmentId as DepartmentId];
    return {
      name: user?.full_name || '',
      username: user?.username || '',
      department: deptMeta?.nameAr || 'الإدارة التشغيلية',
      job_title: user?.role || '',
      branch: user?.branch || '',
      national_id: '',
      role: user?.role || '',
    };
  }, [user]);

  const isProtectedFlow = flowState === 'workspace' || flowState === 'launcher';

  // SECURITY GATE: launcher/workspace require a real session with MFA satisfied.
  useEffect(() => {
    if (authLoading || !isProtectedFlow) return;
    const hasCachedSession = Boolean(authService.getCurrentUser());
    if (!isAuthenticated && !hasCachedSession) {
      setFlowState('login');
    }
  }, [authLoading, isProtectedFlow, isAuthenticated, session, mfaRequirement, setFlowState]);

  // Legal acknowledgement is verified against the database / corporate session.
  useEffect(() => {
    if (authLoading || !isProtectedFlow || (!isAuthenticated && !authService.getCurrentUser())) {
      setLegalCheckDone(false);
      return;
    }
    let cancelled = false;
    legalService.hasSigned().then(signed => {
      if (!cancelled) {
        setShowLegalModal(!signed);
        setLegalCheckDone(true);
      }
    });
    return () => { cancelled = true; };
  }, [authLoading, isProtectedFlow, isAuthenticated]);

  // Prompt employee upon entering the Portal / Dashboard (`launcher` or `workspace`) to bind & approve
  // their personal Google account for 2nd-time Google Sign-In when no Google account is bound yet.
  useEffect(() => {
    const activeProfile = user || authService.getCurrentUser();
    if (
      !isProtectedFlow ||
      !activeProfile?.email ||
      authService.isExternalAgency(activeProfile) ||
      !legalCheckDone ||
      showLegalModal
    ) {
      if (!isProtectedFlow && !googleBindingModalForced) {
        setShowGoogleBindingModal(false);
      }
      return;
    }
    const existingBinding = authService.getLinkedGoogleAccountForKasEmail(activeProfile.email);
    if (existingBinding) {
      if (!googleBindingModalForced) {
        setShowGoogleBindingModal(false);
      }
      return;
    }
    // Non-disruptive morning UX: Google binding is surfaced as a calm pill inside EmployeeTodayActionStrip
    // and only opens as a modal when explicitly clicked by the employee (`googleBindingModalForced`).
    if (!googleBindingModalForced) {
      setShowGoogleBindingModal(false);
    }
  }, [isProtectedFlow, user, legalCheckDone, showLegalModal, googleBindingModalForced]);

  useEffect(() => {
    const handleOpenGoogleBind = () => {
      setGoogleBindingModalForced(true);
      setShowGoogleBindingModal(true);
    };
    window.addEventListener('alsulaim-open-google-binding-modal', handleOpenGoogleBind);
    return () => window.removeEventListener('alsulaim-open-google-binding-modal', handleOpenGoogleBind);
  }, []);

  // Mandatory Biometric + Live Camera (+ Barcode Fallback) Gate upon opening Launcher or Workspace
  useEffect(() => {
    const activeProfile = user || authService.getCurrentUser();
    if (!isProtectedFlow || !activeProfile || authService.isExternalAgency(activeProfile)) {
      setAttendanceGate((prev) => (prev.open ? { open: false, mode: 'CHECK_IN' } : prev));
      return;
    }
    if (!legalCheckDone || showLegalModal || showGoogleBindingModal) {
      return;
    }
    if (!hasCompletedSessionCheckIn(activeProfile)) {
      setAttendanceGate((prev) =>
        prev.open && prev.mode === 'CHECK_OUT'
          ? prev
          : { open: true, mode: 'CHECK_IN' }
      );
    }
  }, [isProtectedFlow, user, legalCheckDone, showLegalModal, showGoogleBindingModal]);

  useEffect(() => {
    const handleOpenAttendanceGate = (e: Event) => {
      const detail = (e as CustomEvent<{ mode?: GateModalMode }>).detail;
      setAttendanceGate({ open: true, mode: detail?.mode || 'BADGE_VIEW' });
    };
    window.addEventListener('alsulaim-open-attendance-gate', handleOpenAttendanceGate);
    return () =>
      window.removeEventListener('alsulaim-open-attendance-gate', handleOpenAttendanceGate);
  }, []);

  const executeImmediateLogout = async () => {
    const activeProfile = user || authService.getCurrentUser();
    const returnPortalCode =
      loginPortalCode ||
      localStorage.getItem('ALSULAIM_TARGET_SYSTEM') ||
      (activeProfile?.company_id && activeProfile.company_id !== 'all'
        ? activeProfile.company_id.toLowerCase()
        : null);

    try {
      clearSessionCheckInStamp(activeProfile);
      if (activeProfile?.email) {
        sessionStorage.removeItem(
          `ALSULAIM_GOOGLE_PROMPT_SNOOZED_${activeProfile.email.toLowerCase()}`
        );
      }
    } catch {
      // ignore
    }

    try {
      await signOut();
    } catch (e) {
      console.warn('Sign-out failed:', e);
    }
    setAttendanceGate({ open: false, mode: 'CHECK_IN' });
    setShowLegalModal(false);
    setShowGoogleBindingModal(false);
    setGoogleBindingModalForced(false);
    if (returnPortalCode) {
      navigateToCompanyLogin(returnPortalCode);
    } else {
      setFlowState('login');
    }
  };

  const handleLogout = async () => {
    const activeProfile = user || authService.getCurrentUser();
    if (
      isProtectedFlow &&
      activeProfile &&
      !authService.isExternalAgency(activeProfile) &&
      !showLegalModal
    ) {
      setAttendanceGate({ open: true, mode: 'CHECK_OUT' });
      return;
    }
    await executeImmediateLogout();
  };

  // SECURITY: Enforce per-department and per-company workspace boundaries on every tab navigation
  const handleSelectTab = (href: string, title: string = '') => {
    if (href === 'logout') {
      void handleLogout();
      return;
    }
    const currentUser = authService.getCurrentUser() || user;
    if (!isAuthenticatedRef.current && !currentUser) {
      console.warn('[SECURITY] Navigation blocked — no authenticated session.');
      setFlowState('login');
      return;
    }

    if (!authService.isTabAuthorizedForUser(currentUser, href)) {
      const scope = resolveDepartmentAndCompany(
        currentUser?.email || currentUser?.username || '',
        currentUser?.role,
        currentUser?.company_id,
        currentUser?.department_id
      );
      const deptMeta = CORPORATE_DEPARTMENTS[scope.departmentId as DepartmentId];
      console.warn(
        `[DEPARTMENT ISOLATION] Blocked access to unauthorized module (${href}) for department (${scope.departmentId}).`
      );
      notificationPopupEngine.warning(
        'عزل الصلاحيات المؤسسي (RBAC)',
        `حسابك مقيد حصرياً على (${deptMeta?.nameAr || scope.departmentId}) ولا يملك صلاحية الدخول إلى هذا القسم.`
      );
      if (deptMeta) {
        setFlowState('workspace');
        setActiveTab(
          currentUser?.default_tab || deptMeta.defaultTab,
          currentUser?.default_tab_title || deptMeta.defaultTabTitle
        );
      }
      return;
    }

    if (isHrefBlockedRef.current(href)) {
      notificationPopupEngine.warning(
        'صفحة مخفية',
        'هذه الصفحة مخفية حالياً من إعدادات «إظهار وإخفاء الأقسام». تواصل مع مدير النظام لإظهارها.'
      );
      return;
    }

    setFlowState('workspace');
    setActiveTab(href, title || href);
  };

  // Keep the latest auth flag & tab selector available to long-lived event listeners.
  const isAuthenticatedRef = useRef(isAuthenticated);
  isAuthenticatedRef.current = isAuthenticated;
  const handleSelectTabRef = useRef(handleSelectTab);
  handleSelectTabRef.current = handleSelectTab;

  useEffect(() => {
    const handleNav = (e: Event) => {
      const detail = (e as CustomEvent<{ tab?: string; title?: string }>).detail;
      if (detail?.tab) {
        handleSelectTabRef.current(detail.tab, detail.title || detail.tab);
      }
    };
    window.addEventListener('alsulaim_navigate', handleNav);
    return () => window.removeEventListener('alsulaim_navigate', handleNav);
  }, []);

  // Initialize Global Clickstream, Rage Click & Activity Telemetry (authenticated users only)
  useEffect(() => {
    if (!isAuthenticated) return;
    const cleanup = employeeMonitoringService.initGlobalTelemetry(() => {
      const current = authService.getCurrentUser();
      return current ? {
        id: current.id,
        name: current.full_name,
        role: current.role,
        branch: current.branch
      } : null as any;
    });
    return cleanup;
  }, [isAuthenticated]);

  // Initialize Mobile Background Execution Engine, ServiceWorker Sync & Realtime Order Notifications
  useEffect(() => {
    const stopBackgroundEngine = backgroundExecutionService.start();
    return () => {
      stopBackgroundEngine();
    };
  }, []);

  useEffect(() => {
    if (!isAuthenticated) return;
    const targetCompany = user?.company_id || useAppStore.getState().activeCompanyId || 'SAF';
    const unsubscribeRealtime = realtimeSubscriptionService.subscribeTenantOrders(
      targetCompany,
      (payload) => {
        notificationPopupEngine.info(
          'تحديث فوري على الطلبات (Realtime)',
          `تم تحديث حالة الطلب #${payload.id} إلى (${payload.status}) في الكيان [${payload.company_id || targetCompany}].`,
          { label: 'عرض الطلبات', tabKey: 'orders' }
        );
      }
    );
    return () => {
      unsubscribeRealtime();
    };
  }, [isAuthenticated, user?.company_id]);

  // Router Page Content Resolver
  const renderPage = () => {
    const activeRenderUser = user || authService.getCurrentUser();
    const isBlockedByVisibility = isHrefBlocked(activeTab);
    const isAuthorizedTab = authService.isTabAuthorizedForUser(activeRenderUser, activeTab);
    if (isBlockedByVisibility || !isAuthorizedTab) {
      const scope = resolveDepartmentAndCompany(
        activeRenderUser?.email || activeRenderUser?.username || '',
        activeRenderUser?.role,
        activeRenderUser?.company_id,
        activeRenderUser?.department_id
      );
      const deptMeta = CORPORATE_DEPARTMENTS[scope.departmentId as DepartmentId];
      const candidates: Array<{ href: string; title: string }> = [];
      if (activeRenderUser?.default_tab) {
        candidates.push({
          href: activeRenderUser.default_tab,
          title: activeRenderUser.default_tab_title || deptMeta?.defaultTabTitle || 'الرئيسية',
        });
      }
      if (deptMeta?.defaultTab) {
        candidates.push({
          href: deptMeta.defaultTab,
          title: deptMeta.defaultTabTitle || 'الرئيسية',
        });
      }
      for (const sec of visibleMenu) {
        for (const leaf of sec.children || [sec]) {
          if (leaf.href) {
            candidates.push({ href: leaf.href, title: leaf.title });
          }
        }
      }
      candidates.push({ href: 'profile', title: 'بوابة الخدمة الذاتية للموظف' });
      const validFallback =
        candidates.find(
          (c) =>
            !isHrefBlocked(c.href) && authService.isTabAuthorizedForUser(activeRenderUser, c.href)
        ) || { href: 'profile', title: 'بوابة الخدمة الذاتية للموظف' };
      const safeFallbackTab = validFallback.href;
      const safeFallbackTitle = validFallback.title;
      return (
        <div className="max-w-md mx-auto mt-16 text-center bg-[#ffffff] border border-[#e0e0e0] rounded-[24px] p-8" dir="rtl">
          <div className="text-sm font-bold text-[#141414]">
            {isBlockedByVisibility ? 'هذا القسم مخفي عن حسابك' : 'عزل الصلاحيات المؤسسي (RBAC)'}
          </div>
          <p className="text-xs text-[#707070] mt-2 mb-5 leading-relaxed">
            {isBlockedByVisibility
              ? 'تم إخفاء هذا القسم وفق سياسة تخصيص ظهور الأقسام للموظفين. يمكن لمبرمج ومدير النظام (م. عبدالرحمن) تفعيله لحسابك.'
              : `حسابك مصرح له بالعمل ضمن (${deptMeta?.nameAr || 'قسمك المعتمد'}) ولا يشمل الوصول إلى هذا القسم.`}
          </p>
          <button
            type="button"
            onClick={() => handleSelectTab(safeFallbackTab, safeFallbackTitle)}
            className="h-10 px-5 rounded-full bg-[#141414] hover:bg-[#262626] text-[#ffffff] text-xs font-bold cursor-pointer transition-colors"
          >
            العودة لقسمك المعتمد
          </button>
        </div>
      );
    }
    switch (activeTab) {
      case 'dashboard':
        return <DashboardPage onNavigate={handleSelectTab} />;

      case 'group-command-center':
      case 'group-command':
        return <GroupCommandCenterPage />;

      case 'company-selector':
        return (
          <CompanySelectorPortal 
            onSelectCompany={(companyId: CompanyId) => {
              if (companyId === 'KAS' || companyId === 'kas') {
                handleSelectTab('kas-suite', 'البوابة المستقلة لشركة كاس (KAS Suite)');
              } else {
                handleSelectTab('dashboard', 'الرئيسية والمؤشرات التشغيلية');
              }
            }} 
          />
        );

      case 'ats-pipeline':
        return <EnterpriseATSPipelinePage />;

      case 'transactions-followup':
        return <TransactionsFollowupCenterPage />;

      case 'external-offices':
      case 'offices-agents':
        return <ExternalOfficesAgentsPage />;

      case 'unified-communication':
      case 'unified-comm':
      case 'corporate-mail':
        return <UnifiedCommunicationCenterPage />;

      case 'microsoft-center':
      case 'm365-center':
        return <MicrosoftIntegrationCenterPage />;

      case 'admin-dashboard':
        return <AdminDashboardPage onNavigate={handleSelectTab} />;

      case 'branch-communication':
      case 'branch-comm':
        return <BranchCommunicationPage />;

      case 'group-dispatch':
        return <GroupDispatchPage />;

      case 'branch-departments':
      case 'branches':
        return <BranchDepartmentsPage />;

      case 'contract-management-system':
      case 'active-contracts-report':
        return <ContractManagementSystemPage />;

      case 'recruitment-contracts':
      case 'create-contract':
      case 'current-contracts':
      case 'completed-contracts':
      case 'returned-contracts':
      case 'dispatches':
      case 'contract-extension-requests':
      case 'contract-return-requests':
      case 'musaned-pipeline':
      case 'musaned-sync':
      case 'contract-insurance':
      case 'trial-period-90':
        return <RecruitmentContractsPage />;

      case 'musaned-master-plan':
      case 'musaned-plan':
      case 'musaned-integration-plan':
        return <MusanedIntegrationPlanPage />;

      case 'gov-integrations':
      case 'government-hub':
      case 'gov-integration-hub':
        return <GovIntegrationHubPage />;

      case 'multi-agent-orchestrator':
      case 'multi-agent-hub':
        return <MultiAgentOrchestratorPage />;

      case 'rent-contracts':
      case 'create-rent':
      case 'all-rent-contracts':
      case 'rental-orders':
      case 'active-rent':
      case 'transferred-rent':
      case 'completed-rent':
      case 'rent-contract-terms':
      case 'rental-drivers':
      case 'rental-domestic':
        return <RentContractsPage />;

      case 'rent-packages':
        return <RentPackagesPage />;

      case 'create-cv':
        return <CreateCVPage />;

      case 'cvs-bank':
      case 'cvs-recruitment':
      case 'cvs-rental':
      case 'rental-cvs':
      case 'cvs-backout':
      case 'cvs-deleted':
      case 'cvs-pending':
      case 'cvs-reserved':
      case 'cvs':
        return <CVsBankPage />;

      case 'orders':
      case 'all-orders':
      case 'new-orders':
      case 'in-progress-orders':
      case 'completed-orders':
      case 'cancelled-orders':
      case 'contracted-orders':
      case 'incomplete-orders':
      case 'urgent-orders':
      case 'create-order':
      case 'professional-requests':
      case 'special-requests':
      case 'renew-contracts':
      case 'known-service':
      case 'contact-requests':
        return <OrdersPage />;

      case 'ingaz':
      case 'create-ingaz':
      case 'ingaz-delegations':
      case 'chamber-commerce':
      case 'visa-issuance':
        return <IngazPage />;

      case 'shelter':
      case 'create-shelter':
      case 'inside-shelter':
      case 'outside-shelter':
      case 'available-transfer':
      case 'deportation-stage':
      case 'shelter-places':
      case 'room-management':
      case 'food-catering':
      case 'shelter-suite':
      case 'shelter-portal':
      case 'shelter-housing-suite':
        return <ShelterSuitePortalPage />;

      case 'shelter-records':
      case 'shelter-classic':
        return <ShelterPage />;

      case 'sponsorship-transfer':
      case 'transfer-requests':
      case 'web-transfer-requests':
      case 'trial-period':
      case 'transferred-done':
      case 'transfer-contract-terms':
        return <SponsorshipTransferPage />;

      case 'travel':
      case 'arrival-flights':
      case 'deportation-flights':
      case 'deportation-travel':
      case 'logistics':
      case 'airport-reception':
        return <TravelPage />;

      case 'fleet-movement':
      case 'fleet-movement-hub':
      case 'arrival-matrix':
      case 'worker-handover-schedules':
      case 'driver-trips':
      case 'ansam-intercity':
      case 'amyal-tickets':
      case 'fleet-vehicles':
      case 'fleet-compliance':
      case 'fleet-maintenance':
        return <FleetAndMovementHubPage initialRouteTab={activeTab} />;

      case 'complaints':
      case 'complaints-list':
      case 'create-complaint':
      case 'complaint-types':
      case 'compensation-claims':
      case 'csat-surveys':
        return <ComplaintsPage />;

      case 'hospitality':
      case 'hospitality-admin':
        return <HospitalityPage />;

      case 'offices':
      case 'offices-list':
      case 'office-list':
      case 'add-office':
      case 'office-transfers':
      case 'agent-accounts':
        return <OfficesPage />;

      case 'financial-requests':
      case 'cash-custody':
      case 'all-fin-requests':
      case 'create-fin-request':
      case 'petty-cash':
        return <FinancialRequestsPage />;

      case 'finance-home':
      case 'finance':
      case 'finance-erp':
      case 'general-ledger':
      case 'trial-balance':
      case 'income-statement':
      case 'balance-sheet':
      case 'cash-flow-statement':
      case 'account-statements':
      case 'opening-balances':
      case 'period-closing':
      case 'ar-aging':
      case 'ap-aging':
      case 'credit-debit-notes':
      case 'receipts':
      case 'vouchers':
      case 'receipt-vouchers':
      case 'payment-vouchers':
      case 'banks-boxes':
      case 'bank-reconciliation':
      case 'vat-declaration':
      case 'tax-returns':
      case 'chart-accounts':
      case 'ifrs-engine':
      case 'group-consolidation':
      case 'musaned-escrow':
      case 'suppliers-agents':
      case 'eosb-zakat':
      case 'financial-ratios':
      case 'odoo-accounting':
      case 'payment-terms':
      case 'fiscal-positions':
      case 'reconciliation-models':
      case 'cash-flow':
      case 'aging':
      case 'budget':
        return <FinancePage />;

      case 'cost-centers':
        return <CostCentersPage />;

      case 'journals':
        return <JournalsPage />;

      case 'smacc-accounting':
      case 'smacc-gl':
      case 'smacc-cash':
      case 'smacc-ar':
      case 'smacc-ap':
      case 'smacc-cost':
      case 'smacc-reports':
      case 'finance-smacc-gl':
      case 'finance-smacc-cash':
      case 'finance-smacc-ar':
      case 'finance-smacc-ap':
      case 'finance-smacc-cost':
      case 'finance-smacc-reports':
        return <SmaccAccountingPage />;

      case 'smacc-inventory':
      case 'smacc-inventory-assets':
        return <SmaccInventoryAssetsPage />;

      case 'smacc-hr-settings':
      case 'smacc-employees':
        return <SmaccEmployeesSettingsPage />;

      case 'smacc-modules':
      case 'sales-collectors':
        return <SmaccModulesPage />;

      case 'crm-marketing-hub':
      case 'marketing-campaigns':
      case 'crm-leads-pipeline':
      case 'marketing-studio':
      case 'crm-promos-referrals':
        return <CrmMarketingHubPage />;

      case 'clients':
      case 'client-list':
      case 'new-client':
      case 'black-list':
      case 'client-blacklist':
      case 'client-categories':
      case 'crm':
        return <ClientsPage />;

      case 'employees':
      case 'employee-list':
      case 'add-employee':
      case 'maids-hr':
      case 'payroll':
      case 'payrolls':
      case 'wps':
      case 'wps-generator':
      case 'salary':
      case 'leave-requests':
      case 'employee-advances':
      case 'employee-sanctions':
      case 'employee-permissions':
      case 'employee-rewards':
      case 'employee-promotions':
      case 'end-of-service':
      case 'gosi-insurance':
      case 'salaries':
      case 'compliance-radar':
      case 'nitaqat':
      case 'hr-alerts-compliance':
      case 'hr-smart-alerts':
      case 'hr-accruals':
      case 'hr-expenses':
      case 'hr-org-muqeem':
      case 'hr-talent-360':
      case 'hr-shifts-overtime':
      case 'hr-helpdesk-circulars':
      case 'hr-welcome-signage':
      case 'welcome-screens':
      case 'signage-screens':
      case 'hr-arrears-b2b':
      case 'hr-cards-rollover':
      case 'hr-workflows-pulse':
        return <HRPage />;

      case 'executive-interview-scheduler':
      case 'executive-interviews':
        return <ExecutiveInterviewSchedulerPage />;

      case 'hr-interview-scheduler':
      case 'interview-scheduler':
      case 'hr-interviews':
      case 'reem-hr-emails':
      case 'hr-official-emails':
      case 'hr-pro':
      case 'odoo-payroll':
      case 'bamboohr':
      case 'hr-pro-hub':
      case 'hr':
        return <HRPage />;

      case 'employee-housing':
      case 'hr-employee-housing':
      case 'staff-housing':
        return <EmployeeHousingPage />;

      case 'reports':
      case 'reports-hub':
      case 'executive-summary':
      case 'sales-reports':
      case 'recruitment-reports':
      case 'financial-reports':
        return <ReportsPage />;

      case 'profile':
      case 'ess-self-service':
        return <EmployeeSelfServicePage />;

      case 'settings':
      case 'general-settings':
      case 'company-profile':
      case 'integrations':
      case 'ai-gateway':
      case 'ai-providers':
      case 'chatgpt-api':
      case 'quick-links-settings':
      case 'system-backup':
      case 'module-visibility':
      case 'rbac-matrix':
        return authService.isAdmin(user) ? <SettingsPage /> : <EmployeeSelfServicePage />;

      case 'appearance':
      case 'appearance-display':
      case 'display-settings':
      case 'security-2fa':
        return <SettingsPage />;

      case 'master-constants':
      case 'nationalities-jobs':
        return <MasterConstantsPage />;

      case 'users':
      case 'users-list':
      case 'roles-permissions':
      case 'iam-matrix':
      case 'users-access':
      case 'iam':
      case 'identity-access':
      case 'access-control':
      case 'iam-control':
      case 'multi-company-iam':
        return <IdentityAccessManagementPage />;

      case 'system-users':
      case 'users-biometrics':
        return <UsersPage />;

      case 'whatsapp-inbox':
        return <WhatsAppInboxPage />;

      case 'whatsapp-dispatch':
      case 'messages':
      case 'sent-messages':
      case 'sms-dispatch':
        return <SentMessagesPage />;

      case 'visitors':
      case 'website-visitors':
        return <WebsiteVisitorsPage />;

      case 'agent-imports':
        return <AgentImportsPage />;

      case 'data-import':
      case 'import-wizard':
        return <DataImportWizardPage />;

      case 'zatca':
      case 'zatca-phase2':
      case 'zatca-settings':
      case 'shared-bills':
      case 'invoices':
      case 'universal-extractor':
        return <ZATCAPage />;

      case 'attendances':
      case 'daily-work-reports':
      case 'network-biometrics':
      case 'biometric-devices':
        return <AttendancesPage />;

      case 'employee-monitoring':
      case 'monitoring':
      case 'mood-pulse':
      case 'telemetry':
      case 'employee-pulse':
        return <EmployeeMonitoringPage />;

      case 'activity-logs':
      case 'activity-log':
        return <ActivityLogPage />;

      case 'legal-compliance':
      case 'legal-disclaimers':
      case 'legal-policies':
        return <LegalCompliancePage />;

      case 'tenders-boq':
      case 'tenders':
      case 'boq':
      case 'kas-tenders':
      case 'kas-spreadsheet':
      case 'boq-analytics':
        return <TendersBOQPage />;

      case 'kas-exact-sheets':
      case 'kas-replica-tables':
        return <KasExactReplicaTablesPage />;

      case 'kas-warehouse':
      case 'kas-wms':
      case 'warehouse-wms':
        return <KasWarehouseManagementPage />;

      case 'kas-car-showroom':
        return <KasCarShowroomPage />;

      case 'kas-imal':
        return <KasImalDivisionPage />;

      case 'kas-commercial':
        return <KasCommercialDivisionsPage />;

      case 'kas-suite':
      case 'kas-portal':
      case 'kas-standalone':
      case 'kas-company':
        return (
          <KasSuitePortalPage
            onReturnToErp={
              authService.isAdmin(user)
                ? () => handleSelectTab('dashboard', 'الرئيسية والمؤشرات التنفيذية')
                : undefined
            }
          />
        );

      case 'kas-etmad':
      case 'kas-etimad':
      case 'kas-etmad-cloud':
      case 'etmad-cloud':
      case 'etmad':
      case 'kas-cloud-suite':
        return <KasEtimadCloudPage />;

      case 'custodies':
        return <CustodiesPage />;

      case 'client-portal':
      case 'clients-portal':
        return <ClientPortalPage />;

      case 'ewaa-portal':
      case 'housing-portal':
      case 'ewaa-operations':
        return <EwaaStandalonePortalPage onLogout={handleLogout} />;

      case 'foreign-agency-portal':
      case 'agency-portal':
      case 'agent-portal':
        return <ForeignAgencyPortalPage />;

      case 'mediation-offers-pricing':
        return <AdvancedRecruitmentSuitePage initialTab="mediation-offers" />;

      case 'granular-followup-11':
        return <AdvancedRecruitmentSuitePage initialTab="granular-followup" />;

      case 'agent-transmittals':
        return <AdvancedRecruitmentSuitePage initialTab="agent-transmittals" />;

      case 'contract-19-dossier':
        return <AdvancedRecruitmentSuitePage initialTab="contract-19-dossier" />;

      case 'custom-templates-reports':
        return <AdvancedRecruitmentSuitePage initialTab="templates-and-reports" />;

      case 'warranty-quality-refunds':
        return <AdvancedRecruitmentSuitePage initialTab="warranty-quality-penalties" />;

      case 'rental-13-sla':
        return <AdvancedRentalAndContractFinancePage initialTab="rental-13-sla" />;

      case 'rental-collection-renewal':
        return <AdvancedRentalAndContractFinancePage initialTab="collection-renewal" />;

      case 'contract-clearances-profit':
        return <AdvancedRentalAndContractFinancePage initialTab="contract-clearances-profit" />;

      case 'worker-salaries-installments':
        return <AdvancedRentalAndContractFinancePage initialTab="worker-salaries-installments" />;

      case 'commissions-productivity':
        return <AdvancedRentalAndContractFinancePage initialTab="commissions-productivity" />;

      case 'ministry-labor-cases':
        return <LaborCasesAndArchiveMigrationPage initialTab="ministry-labor-cases" />;

      case 'worker-360-dossier':
        return <LaborCasesAndArchiveMigrationPage initialTab="worker-360-dossier" />;

      case 'shelter-staff-facility-docs':
        return <LaborCasesAndArchiveMigrationPage initialTab="shelter-staff-and-docs" />;

      case 'saudi-sms-gateways':
        return <LaborCasesAndArchiveMigrationPage initialTab="saudi-sms-tracking" />;

      case 'archive-migration-wizard':
        return <LaborCasesAndArchiveMigrationPage initialTab="historical-archive-migration" />;

      case 'alsafeer-22-vault':
        return <AlSafeer22TablesMasterVaultPage />;

      default:
        return authService.isAdmin(user) ? (
          <DashboardPage onNavigate={handleSelectTab} />
        ) : (
          <EmployeeSelfServicePage />
        );
    }
  };

  const normalizedPathname =
    typeof window !== 'undefined'
      ? window.location.pathname.replace(/\/+$/, '') || '/'
      : '/';

  const isPublicCareerPortal =
    typeof window !== 'undefined' &&
    (normalizedPathname === '/careers' ||
      new URLSearchParams(window.location.search).get('portal') === 'careers');

  const isStandaloneEwaaHostname =
    typeof window !== 'undefined' &&
    resolvePortalContextFromHostname(window.location.hostname).mode === 'EWAA_PORTAL';

  if (isPublicCareerPortal) {
    return (
      <ErrorBoundary resetKey="public-careers">
        <Suspense fallback={<PageFallback />}>
          <PublicCareerPortalView
            onExitToErp={() => {
              if (typeof window !== 'undefined') {
                window.location.assign(window.location.origin + '/');
              }
            }}
          />
        </Suspense>
      </ErrorBoundary>
    );
  }

  return (
    <>
      {flowState === 'landing' && (
        <div key="flow-landing" className="erp-flow-stage">
          <ErrorBoundary resetKey="flow-landing">
            <Suspense fallback={<PageFallback />}>
              <LandingPage onSelectCompany={(companyId: string) => {
                navigateToCompanyLogin(companyId);
              }} />
            </Suspense>
          </ErrorBoundary>
        </div>
      )}

      {flowState === 'login' && (
        <div key="flow-login" className="erp-flow-stage">
          <ErrorBoundary resetKey="flow-login">
            <Suspense fallback={<PageFallback />}>
              <LoginPage onLoginSuccess={(targetTab?: string, targetTitle?: string) => {
                if (targetTab) {
                  useAppStore.setState({
                    activeTab: targetTab,
                    activeTabTitle: targetTitle || targetTab,
                  });
                }
                void import('./pages/AppLauncherPage');
                setFlowState('welcome');
              }} />
            </Suspense>
          </ErrorBoundary>
        </div>
      )}

      {flowState === 'welcome' && (
        <ExecutiveWelcomeScreen
          durationMs={2200}
          onComplete={() => {
            setFlowState('launcher');
          }}
        />
      )}

      {isStandaloneEwaaHostname && (flowState === 'launcher' || flowState === 'workspace') ? (
        <div key="flow-ewaa-standalone" className="erp-flow-stage">
          <ErrorBoundary resetKey={`flow-ewaa-standalone-${activeTab}`}>
            <Suspense fallback={<PageFallback />}>
              {(() => {
                const activeEwaaUser = user || authService.getCurrentUser();
                if (authLoading && !activeEwaaUser) {
                  return <PageFallback />;
                }
                const userCompany = String(activeEwaaUser?.company_id || '')
                  .trim()
                  .toUpperCase();
                const isAuthorizedEwaa =
                  Boolean(activeEwaaUser) &&
                  !authService.isExternalAgency(activeEwaaUser) &&
                  (userCompany !== 'KAS' || authService.isAdmin(activeEwaaUser)) &&
                  ((authService.isTabAuthorizedForUser(activeEwaaUser, 'shelter') &&
                    !isHrefBlocked('shelter')) ||
                    (authService.isTabAuthorizedForUser(activeEwaaUser, 'shelter-suite') &&
                      !isHrefBlocked('shelter-suite')) ||
                    (authService.isTabAuthorizedForUser(activeEwaaUser, 'ewaa-operations') &&
                      !isHrefBlocked('ewaa-operations')));

                if (!isAuthorizedEwaa) {
                  const scope = resolveDepartmentAndCompany(
                    activeEwaaUser?.email || activeEwaaUser?.username || '',
                    activeEwaaUser?.role,
                    activeEwaaUser?.company_id,
                    activeEwaaUser?.department_id
                  );
                  const deptMeta = CORPORATE_DEPARTMENTS[scope.departmentId as DepartmentId];
                  return (
                    <div
                      className="max-w-md mx-auto mt-16 text-center bg-[#ffffff] border border-[#e0e0e0] rounded-[24px] p-8"
                      dir="rtl"
                    >
                      <div className="text-sm font-bold text-[#141414]">
                        عزل الصلاحيات المؤسسي (RBAC) — بوابة الإيواء المستقلة
                      </div>
                      <p className="text-xs text-[#707070] mt-2 mb-5 leading-relaxed">
                        حسابك مصرح له بالعمل ضمن ({deptMeta?.nameAr || 'قسمك المعتمد'}) ولا يملك صلاحية الدخول إلى بوابة عمليات الإيواء المستقلة.
                      </p>
                      <button
                        type="button"
                        onClick={() => void handleLogout()}
                        className="h-10 px-5 rounded-full bg-[#141414] hover:bg-[#262626] text-[#ffffff] text-xs font-bold cursor-pointer transition-colors"
                      >
                        تسجيل الخروج والعودة للبوابة الرئيسية
                      </button>
                    </div>
                  );
                }

                return <EwaaStandalonePortalPage onLogout={handleLogout} />;
              })()}
            </Suspense>
          </ErrorBoundary>
        </div>
      ) : (
        <>
          {flowState === 'launcher' && (
            <div key="flow-launcher" className="erp-flow-stage">
              <ErrorBoundary resetKey="flow-launcher">
                <Suspense fallback={<PageFallback />}>
                  <AppLauncherPage onSelectApp={handleSelectTab} />
                </Suspense>
              </ErrorBoundary>
            </div>
          )}

          {flowState === 'workspace' && (
            <ErrorBoundary resetKey="flow-workspace">
              <AppShell
                activeTab={activeTab}
                activeTabTitle={activeTabTitle}
                onSelectTab={handleSelectTab}
                onOpenAppLauncher={() => setFlowState('launcher')}
                onLogout={handleLogout}
              >
                {!showLegalModal &&
                  (user || authService.getCurrentUser()) &&
                  !authService.isExternalAgency(user || authService.getCurrentUser()) && (
                    <CloudSyncSessionActivationBanner
                      email={(user || authService.getCurrentUser())!.email}
                      fullName={(user || authService.getCurrentUser())!.full_name}
                    />
                  )}
                <ErrorBoundary resetKey={activeTab}>
                  <Suspense fallback={<PageFallback />}>
                    {renderPage()}
                  </Suspense>
                </ErrorBoundary>
              </AppShell>
              <Suspense fallback={null}>
                <QuickSearchModal onNavigate={handleSelectTab} />
              </Suspense>
            </ErrorBoundary>
          )}
        </>
      )}

      {(flowState === 'workspace' || flowState === 'launcher') && !isPartHidden('part:ai-copilot') && (
        <Suspense fallback={null}>
          <AICopilotWidget
            onNavigate={(tabKey: string, title?: string) => {
              if (flowState !== 'workspace') {
                setFlowState('workspace');
              }
              handleSelectTab(tabKey, title || '');
            }}
          />
        </Suspense>
      )}
      <UniversalNotificationToaster onNavigate={(tabKey, title) => handleSelectTab(tabKey, title || '')} />
      {(flowState === 'workspace' || flowState === 'launcher') && <PwaInstallPrompt />}
      {showLegalModal && (
        <Suspense fallback={null}>
          <LegalDisclaimerModal
            user={currentUserForLegal}
            onAcceptAndContinue={() => setShowLegalModal(false)}
            onLogout={handleLogout}
          />
        </Suspense>
      )}
      {showGoogleBindingModal && !showLegalModal && (user || authService.getCurrentUser()) && (
        <Suspense fallback={null}>
          <GoogleAccountBindingModal
            user={(user || authService.getCurrentUser())!}
            existingBinding={authService.getLinkedGoogleAccountForKasEmail(
              (user || authService.getCurrentUser())!.email
            )}
            onApproved={() => {
              setShowGoogleBindingModal(false);
              setGoogleBindingModalForced(false);
            }}
            onRemindLater={() => {
              const activeEmail = (user || authService.getCurrentUser())?.email;
              if (activeEmail) {
                snoozeGoogleBindingPrompt(activeEmail, 14);
              }
              setShowGoogleBindingModal(false);
              setGoogleBindingModalForced(false);
            }}
          />
        </Suspense>
      )}
      {attendanceGate.open &&
        isProtectedFlow &&
        !showLegalModal &&
        !showGoogleBindingModal &&
        (user || authService.getCurrentUser()) && (
          <Suspense fallback={null}>
            <BiometricCameraAttendanceGateModal
              isOpen={attendanceGate.open}
              mode={attendanceGate.mode}
              user={(user || authService.getCurrentUser())!}
              onVerified={(res: { timeHHMM: string; badgeCode: string }) => {
                const completedMode = attendanceGate.mode;
                setAttendanceGate({ open: false, mode: 'CHECK_IN' });
                if (completedMode === 'CHECK_OUT') {
                  notificationPopupEngine.success(
                    'تم توثيق بصمة الانصراف والخروج',
                    `تم تسجيل انصرافك الساعة ${res.timeHHMM} وإغلاق الجلسة بأمان.`
                  );
                  void executeImmediateLogout();
                } else if (completedMode === 'CHECK_IN') {
                  notificationPopupEngine.success(
                    'تم توثيق بصمة الدخول والحضور',
                    `تم تسجيل دخولك الساعة ${res.timeHHMM} عبر (${res.badgeCode}) وربطه بسجل الدوام.`
                  );
                }
              }}
              onCancel={
                attendanceGate.mode === 'CHECK_OUT' || attendanceGate.mode === 'BADGE_VIEW'
                  ? () => setAttendanceGate({ open: false, mode: 'CHECK_IN' })
                  : undefined
              }
              onSwitchAccount={
                attendanceGate.mode === 'CHECK_IN'
                  ? () => {
                      void executeImmediateLogout();
                    }
                  : undefined
              }
            />
          </Suspense>
        )}
    </>
  );
};

export const App: React.FC = () => {
  const signageParams =
    typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
  const deskQrParam = signageParams?.get('desk_qr');
  const softphoneParam = signageParams?.get('softphone');
  const softphonePhone = signageParams?.get('phone') || softphoneParam || '0543389314';
  const signageScreen = signageParams?.get('signage_screen');
  const signageCompany = signageParams?.get('company') || undefined;
  const normalizedAppPathname =
    typeof window !== 'undefined'
      ? window.location.pathname.replace(/\/+$/, '') || '/'
      : '/';
  const isStandaloneSoftphoneRoute =
    normalizedAppPathname === '/call' ||
    normalizedAppPathname === '/softphone' ||
    Boolean(softphoneParam);
  const biometricNetworkConsole =
    (typeof window !== 'undefined' &&
      (normalizedAppPathname === '/biometrics-lan' ||
        normalizedAppPathname.startsWith('/iclock/cdata'))) ||
    Boolean(signageParams?.get('biometric_network'));
  const selectWorkerToken = signageParams?.get('select_worker');
  const trackContractQuery = signageParams?.get('track_contract');
  const isPublicCustomerSelfServiceRoute =
    normalizedAppPathname === '/select-worker' ||
    normalizedAppPathname === '/track-contract' ||
    Boolean(selectWorkerToken) ||
    Boolean(trackContractQuery);

  if (isPublicCustomerSelfServiceRoute) {
    return (
      <LanguageProvider>
        <ErrorBoundary resetKey="public-customer-self-service">
          <Suspense fallback={<PageFallback />}>
            <PublicCustomerSelectionAndTrackPage
              initialToken={selectWorkerToken}
              initialContractNumber={trackContractQuery}
            />
          </Suspense>
        </ErrorBoundary>
      </LanguageProvider>
    );
  }

  if (isStandaloneSoftphoneRoute) {
    return (
      <LanguageProvider>
        <ErrorBoundary resetKey="mobile-webrtc-softphone">
          <Suspense fallback={<PageFallback />}>
            <MobileWebRtcSoftphonePage
              initialPhone={softphonePhone === '1' ? '0543389314' : softphonePhone}
              initialCompanyId={signageCompany || 'SAF'}
            />
          </Suspense>
        </ErrorBoundary>
      </LanguageProvider>
    );
  }

  if (deskQrParam) {
    return (
      <LanguageProvider>
        <ErrorBoundary resetKey={`desk-qr-${deskQrParam}`}>
          <Suspense fallback={<PageFallback />}>
            <DeskQrPhoneScanPage
              deskQrParam={deskQrParam}
              onOpenPortal={() => {
                if (typeof window !== 'undefined') {
                  let hasSession = false;
                  try {
                    hasSession =
                      window.sessionStorage?.getItem('ALSULAIM_SESSION_AUTHENTICATED_V2') === 'true';
                  } catch {
                    hasSession = false;
                  }
                  window.location.assign(
                    `${window.location.origin}${hasSession ? '/launcher' : '/login'}`
                  );
                }
              }}
            />
          </Suspense>
        </ErrorBoundary>
      </LanguageProvider>
    );
  }

  if (signageScreen) {
    return (
      <LanguageProvider>
        <ErrorBoundary resetKey={`signage-${signageScreen}`}>
          <Suspense fallback={<PageFallback />}>
            <CorporateDigitalSignagePlayer
              screenId={signageScreen}
              companyCode={signageCompany}
              standaloneMode
            />
          </Suspense>
        </ErrorBoundary>
      </LanguageProvider>
    );
  }

  if (biometricNetworkConsole) {
    return (
      <LanguageProvider>
        <ErrorBoundary resetKey="biometrics-lan">
          <Suspense fallback={<PageFallback />}>
            <NetworkBiometricDevicesHub
              companyId={signageCompany || 'SAF'}
              standaloneMode
              onEnterErpWorkspace={() => {
                if (typeof window !== 'undefined') {
                  window.location.assign(window.location.origin + '/');
                }
              }}
            />
            <UniversalNotificationToaster onNavigate={() => {}} />
          </Suspense>
        </ErrorBoundary>
      </LanguageProvider>
    );
  }

  return (
    <LanguageProvider>
      <CloudflareEntryGate>
        <AuthProvider>
          <CompanyProvider>
            <IamSessionProvider>
              <RBACProvider>
                <ImpersonationProvider>
                  <MainContent />
                </ImpersonationProvider>
              </RBACProvider>
            </IamSessionProvider>
          </CompanyProvider>
        </AuthProvider>
      </CloudflareEntryGate>
    </LanguageProvider>
  );
};

export default App;
