import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import {
  MessageCircle,
  Mail,
  Copy,
  Printer,
  Pencil,
  Trash2,
  X,
  RotateCcw,
  AlertTriangle,
  FileSignature,
  Search,
  Users,
} from 'lucide-react';
import {
  QuickSharePayload,
  isHrSharePayload,
  shareViaWhatsApp,
  shareViaEmail,
  copyOrWebShareSummary,
  RecycleBinEntry,
  listRecycleBinEntries,
  hydrateRecycleBinFromCloudAsync,
  popRecycleBinEntryForRestore,
  removeRecycleBinEntryPermanently,
} from '../../services/quickShareService';

export interface RecordQuickActionsProps {
  sharePayload?: QuickSharePayload;
  onEdit?: () => void;
  onDelete?: (reason?: string) => void;
  onPrint?: () => void;
  deleteConfirmTitle?: string;
  size?: 'sm' | 'md';
  showLabels?: boolean;
  className?: string;
}

export const RecordQuickActions: React.FC<RecordQuickActionsProps> = ({
  sharePayload,
  onEdit,
  onDelete,
  onPrint,
  deleteConfirmTitle,
  size = 'sm',
  showLabels = false,
  className = '',
}) => {
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [deleteReason, setDeleteReason] = useState('');
  const isHrDoc = Boolean(sharePayload && isHrSharePayload(sharePayload));
  const [includeReemSig, setIncludeReemSig] = useState<boolean>(
    sharePayload?.includeReemSignature ?? true
  );

  const effectiveIncludeReemSig =
    sharePayload?.includeReemSignature !== undefined
      ? sharePayload.includeReemSignature
      : includeReemSig;

  const effectiveSharePayload: QuickSharePayload | undefined = sharePayload
    ? {
        ...sharePayload,
        includeReemSignature: isHrDoc ? effectiveIncludeReemSig : sharePayload.includeReemSignature,
      }
    : undefined;

  const iconSize = size === 'sm' ? 'w-3.5 h-3.5' : 'w-4 h-4';
  const btnPadding = showLabels
    ? 'px-3 py-1.5 text-[11px]'
    : size === 'sm'
    ? 'w-7 h-7'
    : 'w-8 h-8';

  const handleConfirmDelete = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (onDelete) {
      onDelete(deleteReason.trim() || undefined);
    }
    setDeleteReason('');
    setConfirmOpen(false);
  };

  return (
    <>
      <div
        className={`inline-flex items-center gap-1 flex-wrap print:hidden ${className}`}
        onClick={(e) => e.stopPropagation()}
      >
        {effectiveSharePayload && (
          <>
            {isHrDoc && sharePayload?.includeReemSignature === undefined && (
              <button
                type="button"
                onClick={() => setIncludeReemSig((prev) => !prev)}
                title={
                  effectiveIncludeReemSig
                    ? 'توقيع إدارة الموارد البشرية (HR@kas.sa): مُضمّن في المستند (انقر للإلغاء)'
                    : 'توقيع إدارة الموارد البشرية (HR@kas.sa): غير مُضمّن (انقر للتضمين)'
                }
                className={`${btnPadding} rounded-full border inline-flex items-center justify-center gap-1.5 font-bold transition-colors cursor-pointer ${
                  effectiveIncludeReemSig
                    ? 'bg-[#141414] text-[#ffffff] border-[#141414]'
                    : 'bg-[#ffffff] text-[#707070] border-[#e0e0e0] hover:text-[#141414]'
                }`}
              >
                <FileSignature className={iconSize} />
                {showLabels && (
                  <span>
                    {effectiveIncludeReemSig
                      ? 'توقيع الموارد البشرية: مفعّل'
                      : 'توقيع الموارد البشرية: مخفي'}
                  </span>
                )}
              </button>
            )}

            <button
              type="button"
              onClick={() => shareViaWhatsApp(effectiveSharePayload)}
              title="إرسال عبر واتساب الرسمي (ملف PDF معتمد + نص)"
              className={`${btnPadding} rounded-full bg-[#f3f3f3] hover:bg-[#707070] text-[#707070] hover:text-[#ffffff] border border-[#e0e0e0] hover:border-[#707070] inline-flex items-center justify-center gap-1.5 font-bold transition-colors cursor-pointer`}
            >
              <MessageCircle className={iconSize} />
              {showLabels && <span>واتساب (PDF + نص)</span>}
            </button>

            <button
              type="button"
              onClick={() => shareViaEmail(effectiveSharePayload)}
              title="إرسال عبر البريد الإلكتروني"
              className={`${btnPadding} rounded-full bg-[#f3f3f3] hover:bg-[#707070] text-[#707070] hover:text-[#ffffff] border border-[#e0e0e0] hover:border-[#707070] inline-flex items-center justify-center gap-1.5 font-bold transition-colors cursor-pointer`}
            >
              <Mail className={iconSize} />
              {showLabels && <span>بريد</span>}
            </button>

            <button
              type="button"
              onClick={() => void copyOrWebShareSummary(effectiveSharePayload)}
              title="نسخ أو مشاركة ملخص السجل"
              className={`${btnPadding} rounded-full bg-[#ffffff] hover:bg-[#707070] text-[#707070] hover:text-[#ffffff] border border-[#e0e0e0] hover:border-[#707070] inline-flex items-center justify-center gap-1.5 font-bold transition-colors cursor-pointer`}
            >
              <Copy className={iconSize} />
              {showLabels && <span>نسخ</span>}
            </button>
          </>
        )}

        {onPrint && (
          <button
            type="button"
            onClick={onPrint}
            title="طباعة / استخراج PDF"
            className={`${btnPadding} rounded-full bg-[#f3f3f3] hover:bg-[#707070] text-[#707070] hover:text-[#ffffff] border border-[#e0e0e0] hover:border-[#707070] inline-flex items-center justify-center gap-1.5 font-bold transition-colors cursor-pointer`}
          >
            <Printer className={iconSize} />
            {showLabels && <span>طباعة</span>}
          </button>
        )}

        {onEdit && (
          <button
            type="button"
            onClick={onEdit}
            title="تعديل بيانات السجل"
            className={`${btnPadding} rounded-full bg-[#ffffff] hover:bg-[#707070] text-[#707070] hover:text-[#ffffff] border border-[#e0e0e0] hover:border-[#707070] inline-flex items-center justify-center gap-1.5 font-bold transition-colors cursor-pointer`}
          >
            <Pencil className={iconSize} />
            {showLabels && <span>تعديل</span>}
          </button>
        )}

        {onDelete && (
          <button
            type="button"
            onClick={() => setConfirmOpen(true)}
            title="حذف آمن (ينقل لسلة الاستعادة لمدة 30 يوماً)"
            className={`${btnPadding} rounded-full bg-[#f3f3f3] hover:bg-[#262626] text-[#262626] hover:text-[#ffffff] border border-[#e0e0e0] hover:border-[#262626] inline-flex items-center justify-center gap-1.5 font-bold transition-colors cursor-pointer`}
          >
            <Trash2 className={iconSize} />
            {showLabels && <span>حذف</span>}
          </button>
        )}
      </div>

      {confirmOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            className="fixed inset-0 z-[100500] bg-[#141414]/60 backdrop-blur-xs flex items-center justify-center p-4 font-sans print:hidden"
            dir="rtl"
            onClick={() => setConfirmOpen(false)}
          >
            <div
              className="w-full max-w-md bg-[#ffffff] rounded-[24px] border border-[#e0e0e0] p-5 space-y-4"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-full bg-[#ffffff] border border-[#e0e0e0] flex items-center justify-center text-[#707070] shrink-0">
                    <AlertTriangle className="w-4 h-4 text-[#707070]" data-colored-icon="true" />
                  </div>
                  <div>
                    <h4 className="text-sm font-bold text-[#141414] m-0">
                      تأكيد الحذف الآمن (قابل للاستعادة خلال 30 يوماً)
                    </h4>
                    <p className="text-[11px] text-[#707070] m-0 mt-0.5">
                      {deleteConfirmTitle || sharePayload?.title || 'سيتم نقل هذا السجل إلى أرشيف المحذوفات المؤقت.'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setConfirmOpen(false)}
                  className="w-7 h-7 rounded-full bg-[#f3f3f3] hover:bg-[#e0e0e0] flex items-center justify-center text-[#141414] cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              <div>
                <label className="block text-xs font-bold text-[#141414] mb-1.5">
                  سبب الحذف للتوثيق في سجل المراجعة (اختياري):
                </label>
                <input
                  type="text"
                  value={deleteReason}
                  onChange={(e) => setDeleteReason(e.target.value)}
                  placeholder="مثال: تكرار قيد أو تحديث بيانات..."
                  className="w-full px-3.5 py-2.5 rounded-[16px] bg-[#f0f0f0] text-xs font-semibold text-[#141414] focus:outline-none focus:ring-2 focus:ring-[#141414]"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setConfirmOpen(false)}
                  className="px-4 py-2 rounded-full bg-[#f3f3f3] hover:bg-[#e0e0e0] text-xs font-bold text-[#141414] cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="button"
                  onClick={handleConfirmDelete}
                  className="px-5 py-2 rounded-full bg-[#141414] hover:bg-[#262626] text-xs font-bold text-[#ffffff] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>نقل لسلة المحذوفات</span>
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  );
};

export interface RecycleBinModalProps {
  isOpen: boolean;
  onClose: () => void;
  tableNameFilter?: string | string[];
  onRestoreEntry: (entry: RecycleBinEntry) => void;
  onRestoreBatch?: (entries: RecycleBinEntry[]) => void;
}

const RECYCLE_TABLE_LABELS_AR: Record<string, string> = {
  hr_employees: 'ملف موظف',
  employees: 'ملف موظف',
  hr_leave_requests: 'طلب إجازة',
  hr_advances: 'طلب سلفة مالية',
  hr_sanctions: 'جزاء إداري',
  hr_permissions: 'طلب استئذان',
  hr_rewards: 'مكافأة مالية',
  hr_promotions: 'قرار ترقية',
  hr_employee_documents: 'وثيقة موظف',
};

export const RecycleBinModal: React.FC<RecycleBinModalProps> = ({
  isOpen,
  onClose,
  tableNameFilter,
  onRestoreEntry,
  onRestoreBatch,
}) => {
  const [entries, setEntries] = useState<RecycleBinEntry[]>(() =>
    listRecycleBinEntries(tableNameFilter)
  );
  const [searchTerm, setSearchTerm] = useState('');
  const [categoryTab, setCategoryTab] = useState<'ALL' | 'EMPLOYEES' | 'OTHER'>('ALL');
  const [confirmDestroyBinId, setConfirmDestroyBinId] = useState<string | null>(null);

  React.useEffect(() => {
    if (!isOpen) return;
    setConfirmDestroyBinId(null);
    const refresh = () => setEntries(listRecycleBinEntries(tableNameFilter));
    refresh();
    void hydrateRecycleBinFromCloudAsync().then(() => {
      refresh();
    });
    if (typeof window !== 'undefined') {
      window.addEventListener('erp-recycle-bin-updated', refresh);
      return () => window.removeEventListener('erp-recycle-bin-updated', refresh);
    }
    return undefined;
  }, [isOpen, tableNameFilter]);

  if (!isOpen || typeof document === 'undefined') return null;

  const isEmployeeEntry = (item: RecycleBinEntry) =>
    item.tableName === 'hr_employees' || item.tableName === 'employees';

  const employeesCount = entries.filter(isEmployeeEntry).length;
  const otherCount = entries.length - employeesCount;

  const filteredEntries = entries.filter((item) => {
    if (categoryTab === 'EMPLOYEES' && !isEmployeeEntry(item)) return false;
    if (categoryTab === 'OTHER' && isEmployeeEntry(item)) return false;
    const q = searchTerm.trim().toLowerCase();
    if (!q) return true;
    const empCode = String(item.payload?.employee_code || '').toLowerCase();
    const empEmail = String(item.payload?.email || '').toLowerCase();
    const empJob = String(item.payload?.job_title || '').toLowerCase();
    const empDept = String(item.payload?.department || '').toLowerCase();
    return (
      String(item.recordTitle || '').toLowerCase().includes(q) ||
      String(item.reason || '').toLowerCase().includes(q) ||
      String(item.companyId || '').toLowerCase().includes(q) ||
      empCode.includes(q) ||
      empEmail.includes(q) ||
      empJob.includes(q) ||
      empDept.includes(q)
    );
  });

  const handleRestore = (binId: string) => {
    const popped = popRecycleBinEntryForRestore(binId);
    if (popped) {
      onRestoreEntry(popped);
      setEntries(listRecycleBinEntries(tableNameFilter));
    }
  };

  const handleRestoreAllFiltered = () => {
    if (filteredEntries.length === 0) return;
    const poppedBatch: RecycleBinEntry[] = [];
    for (const item of filteredEntries) {
      const popped = popRecycleBinEntryForRestore(item.binId);
      if (popped) poppedBatch.push(popped);
    }
    if (poppedBatch.length > 0) {
      if (onRestoreBatch) {
        onRestoreBatch(poppedBatch);
      } else {
        for (const entry of poppedBatch) {
          onRestoreEntry(entry);
        }
      }
    }
    setEntries(listRecycleBinEntries(tableNameFilter));
  };

  const handlePermanentDelete = (binId: string) => {
    removeRecycleBinEntryPermanently(binId);
    setConfirmDestroyBinId(null);
    setEntries(listRecycleBinEntries(tableNameFilter));
  };

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-[100400] bg-[#141414]/60 backdrop-blur-xs flex items-center justify-center p-4 font-sans print:hidden"
      dir="rtl"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl bg-[#ffffff] rounded-[24px] border border-[#e0e0e0] overflow-hidden max-h-[88vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 bg-[#141414] text-[#ffffff] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <RotateCcw className="w-4 h-4 text-[#ffffff] shrink-0" />
            <div className="min-w-0">
              <h3 className="text-sm font-bold m-0 truncate">
                سلة المحذوفات والاسترجاع الآمن (حفظ سحابي ومحلي لمدة 30 يوماً)
              </h3>
              <p className="text-[11px] text-[#e0e0e0] m-0 mt-0.5">
                استرجع ملفات الموظفين المحذوفة بكامل بياناتهم الوظيفية والمالية وصلاحيات الدخول بضغطة واحدة
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق سلة المحذوفات"
            className="w-8 h-8 rounded-full bg-[#262626] hover:bg-[#707070] flex items-center justify-center text-[#ffffff] cursor-pointer shrink-0"
          >
            <X className="w-4 h-4 text-[#ffffff]" />
          </button>
        </div>

        {/* Filter & Search Toolbar */}
        <div className="px-5 py-3 bg-[#f3f3f3] border-b border-[#e0e0e0] space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 flex-wrap">
              <button
                type="button"
                onClick={() => setCategoryTab('ALL')}
                className={`px-3 py-1.5 rounded-full text-xs font-bold transition-colors cursor-pointer ${
                  categoryTab === 'ALL'
                    ? 'bg-[#141414] text-[#ffffff]'
                    : 'bg-[#ffffff] hover:bg-[#e0e0e0] text-[#141414] border border-[#e0e0e0]'
                }`}
              >
                الكل ({entries.length})
              </button>
              <button
                type="button"
                onClick={() => setCategoryTab('EMPLOYEES')}
                className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-bold transition-colors cursor-pointer ${
                  categoryTab === 'EMPLOYEES'
                    ? 'bg-[#141414] text-[#ffffff]'
                    : 'bg-[#ffffff] hover:bg-[#e0e0e0] text-[#141414] border border-[#e0e0e0]'
                }`}
              >
                <Users className="w-3.5 h-3.5" />
                <span>الموظفون المحذوفون ({employeesCount})</span>
              </button>
              {otherCount > 0 && (
                <button
                  type="button"
                  onClick={() => setCategoryTab('OTHER')}
                  className={`px-3 py-1.5 rounded-full text-xs font-bold transition-colors cursor-pointer ${
                    categoryTab === 'OTHER'
                      ? 'bg-[#141414] text-[#ffffff]'
                      : 'bg-[#ffffff] hover:bg-[#e0e0e0] text-[#141414] border border-[#e0e0e0]'
                  }`}
                >
                  سجلات وطلبات أخرى ({otherCount})
                </button>
              )}
            </div>

            {filteredEntries.length > 1 && (
              <button
                type="button"
                onClick={handleRestoreAllFiltered}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#141414] hover:bg-[#262626] text-[#ffffff] text-xs font-bold cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5 text-[#ffffff]" />
                <span>استرجاع الكل ({filteredEntries.length})</span>
              </button>
            )}
          </div>

          {entries.length > 0 && (
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#707070] absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="ابحث باسم الموظف، الكود الوظيفي، البريد، الشركة، أو سبب الحذف..."
                className="w-full h-9 rounded-[14px] bg-[#ffffff] border border-[#e0e0e0] pr-9 pl-3 text-xs text-[#141414] focus:outline-none focus:border-[#141414]"
              />
            </div>
          )}
        </div>

        <div className="p-5 overflow-y-auto space-y-2.5 flex-1">
          {filteredEntries.length === 0 ? (
            <div className="py-12 text-center text-xs font-bold text-[#707070] bg-[#f3f3f3] rounded-[20px] border border-[#e0e0e0]">
              {entries.length === 0
                ? 'سلة المحذوفات فارغة حالياً — لا توجد ملفات موظفين أو سجلات محذوفة.'
                : 'لا توجد سجلات محذوفة تطابق معيار البحث الحالي.'}
            </div>
          ) : (
            filteredEntries.map((item) => {
              const isEmp = isEmployeeEntry(item);
              const tableLabelAr = RECYCLE_TABLE_LABELS_AR[item.tableName] || item.tableName;
              const empCode = item.payload?.employee_code;
              const empJob = item.payload?.job_title;
              const empDept = item.payload?.department;
              const empSalary = Number(item.payload?.salary || 0);
              const isConfirmingDestroy = confirmDestroyBinId === item.binId;

              return (
                <div
                  key={item.binId}
                  className="p-3.5 rounded-[18px] bg-[#f3f3f3] border border-[#e0e0e0] flex items-center justify-between gap-3 flex-wrap"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-xs font-bold text-[#141414]">{item.recordTitle}</span>
                      <span className="px-2 py-0.5 rounded-full bg-[#141414] text-[#ffffff] text-[10px] font-bold">
                        {tableLabelAr}
                      </span>
                      {item.companyId && (
                        <span className="px-2 py-0.5 rounded-full bg-[#ffffff] border border-[#e0e0e0] text-[#141414] text-[10px] font-mono font-bold">
                          {item.companyId}
                        </span>
                      )}
                      {isEmp && empCode && (
                        <span className="px-2 py-0.5 rounded-full bg-[#ffffff] border border-[#e0e0e0] text-[#141414] text-[10px] font-mono font-bold">
                          {empCode}
                        </span>
                      )}
                    </div>

                    {isEmp && (empJob || empDept || empSalary > 0) && (
                      <div className="text-[11px] text-[#141414] font-medium">
                        {[
                          empJob,
                          empDept,
                          empSalary > 0 ? `الراتب: ${empSalary.toLocaleString('en-US')} ⃁` : '',
                        ]
                          .filter(Boolean)
                          .join(' • ')}
                      </div>
                    )}

                    <div className="text-[11px] text-[#707070]">
                      السبب: {item.reason} • تاريخ الحذف:{' '}
                      <span className="font-mono">{item.deletedAt.slice(0, 16).replace('T', ' ')}</span>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleRestore(item.binId)}
                      className="px-3.5 py-1.5 rounded-full bg-[#141414] hover:bg-[#262626] text-[#ffffff] text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5 text-[#ffffff]" />
                      <span>{isEmp ? 'استرجاع الموظف فوراً' : 'استرجاع فوري'}</span>
                    </button>

                    {isConfirmingDestroy ? (
                      <div className="inline-flex items-center gap-1 bg-[#ffffff] border border-[#141414] rounded-full p-0.5">
                        <button
                          type="button"
                          onClick={() => handlePermanentDelete(item.binId)}
                          className="px-2.5 py-1 rounded-full bg-[#141414] text-[#ffffff] text-[10.5px] font-bold cursor-pointer"
                        >
                          تأكيد الإتلاف النهائي
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDestroyBinId(null)}
                          className="px-2.5 py-1 rounded-full bg-[#f3f3f3] text-[#141414] text-[10.5px] font-bold cursor-pointer"
                        >
                          تراجع
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDestroyBinId(item.binId)}
                        className="px-3 py-1.5 rounded-full bg-[#ffffff] hover:bg-[#e0e0e0] text-[#262626] border border-[#e0e0e0] text-[11px] font-bold cursor-pointer"
                      >
                        إتلاف نهائي
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>,
    document.body
  );
};
