import React, { createContext, useContext, useState } from 'react';
import { AuditLogItem, CompanyId } from '../types';
import { authService } from '../services/authService';
import { getCachedDeviceTelemetry } from '../services/deviceTelemetryService';

function resolveAuthorizedImpersonationActor(): { id: string; name: string; ip: string; authorized: boolean } {
  const current = authService.getCurrentUser();
  const telemetry = getCachedDeviceTelemetry();
  if (!current) {
    return { id: 'UNAUTH', name: 'غير مصرح', ip: telemetry.ipAddress || '0.0.0.0', authorized: false };
  }
  const email = String(current.email || '').toLowerCase();
  const role = String(current.role || '').toLowerCase();
  const allowed =
    email === 'khalid@kas.sa' ||
    email === 'a.salif.dev@kas.sa' ||
    email === 'n.alshetwi@kas.sa' ||
    role.includes('رئيس') ||
    role.includes('مبرمج') ||
    role.includes('مدير نظام') ||
    role.includes('admin');
  return {
    id: current.id || email || 'KAS-ACTOR',
    name: `${current.full_name || current.username || email} (${current.role || 'مدير'})`,
    ip: telemetry.ipAddress || '0.0.0.0',
    authorized: allowed,
  };
}

interface ImpersonatedState {
  isImpersonating: boolean;
  employeeId?: string;
  employeeName?: string;
  employeeTitle?: string;
  targetCompanyId?: CompanyId;
  targetBranch?: string;
  reason?: string;
  startTime?: string;
}

interface ImpersonationContextType {
  impersonatedState: ImpersonatedState;
  auditLogs: AuditLogItem[];
  startImpersonation: (employeeId: string, employeeName: string, employeeTitle: string, targetCompanyId: CompanyId, targetBranch: string, reason: string) => void;
  stopImpersonation: () => void;
}

const ImpersonationContext = createContext<ImpersonationContextType | undefined>(undefined);

export const ImpersonationProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [impersonatedState, setImpersonatedState] = useState<ImpersonatedState>({
    isImpersonating: false,
  });

  const [auditLogs, setAuditLogs] = useState<AuditLogItem[]>([]);

  const startImpersonation = (
    employeeId: string,
    employeeName: string,
    employeeTitle: string,
    targetCompanyId: CompanyId,
    targetBranch: string,
    reason: string
  ) => {
    const actor = resolveAuthorizedImpersonationActor();
    if (!actor.authorized) {
      return;
    }

    const startTime = new Date().toLocaleTimeString('ar-SA');
    setImpersonatedState({
      isImpersonating: true,
      employeeId,
      employeeName,
      employeeTitle,
      targetCompanyId,
      targetBranch,
      reason,
      startTime,
    });

    const newLog: AuditLogItem = {
      id: `AUD-${Date.now().toString(36).toUpperCase()}`,
      timestamp: new Date().toISOString(),
      actorId: actor.id,
      actorName: actor.name,
      actionType: 'محاكاة موظف',
      companyId: targetCompanyId,
      branchName: targetBranch,
      ipAddress: actor.ip,
      details: `بدء محاكاة الموظف (${employeeName} - ${employeeTitle}) لسبب: ${reason}`,
      impersonatedEmployeeId: employeeId,
    };

    setAuditLogs((prev) => [newLog, ...prev]);
  };

  const stopImpersonation = () => {
    if (impersonatedState.isImpersonating) {
      const actor = resolveAuthorizedImpersonationActor();
      const stopLog: AuditLogItem = {
        id: `AUD-${Date.now().toString(36).toUpperCase()}`,
        timestamp: new Date().toISOString(),
        actorId: actor.id,
        actorName: actor.name,
        actionType: 'محاكاة موظف',
        companyId: impersonatedState.targetCompanyId || 'all',
        branchName: impersonatedState.targetBranch || 'الفرع الرئيسي',
        ipAddress: actor.ip,
        details: `إنهاء محاكاة الموظف (${impersonatedState.employeeName}) والعودة لصلاحيات الأدمن كاملة.`,
        impersonatedEmployeeId: impersonatedState.employeeId,
      };
      setAuditLogs((prev) => [stopLog, ...prev]);
    }
    setImpersonatedState({ isImpersonating: false });
  };

  return (
    <ImpersonationContext.Provider
      value={{
        impersonatedState,
        auditLogs,
        startImpersonation,
        stopImpersonation,
      }}
    >
      {children}
    </ImpersonationContext.Provider>
  );
};

export const useImpersonation = (): ImpersonationContextType => {
  const context = useContext(ImpersonationContext);
  if (!context) {
    throw new Error('useImpersonation must be used within an ImpersonationProvider');
  }
  return context;
};
