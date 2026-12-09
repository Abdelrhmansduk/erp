import React, { useState, useEffect } from 'react';
import {
  DollarSign,
  AlertTriangle,
  CheckCircle2,
  TrendingUp,
  TrendingDown,
  Plus,
  Trash2,
} from 'lucide-react';

export interface BudgetItem {
  id: string;
  code?: string;
  category: string;
  department: string;
  allocatedBudget: number;
  spentAmount: number;
  committedAmount: number;
  period: string;
  lineType?: 'إيرادات' | 'مصروفات';
}

export const DEFAULT_BUDGET_ITEMS: BudgetItem[] = [];

interface BudgetVsActualWidgetProps {
  items?: BudgetItem[];
  onUpdateItem?: (id: string, patch: Partial<BudgetItem>) => void;
  onAddItem?: (newItem: Omit<BudgetItem, 'id'>) => void;
  onDeleteItem?: (id: string) => void;
}

export const BudgetVsActualWidget: React.FC<BudgetVsActualWidgetProps> = ({
  items = DEFAULT_BUDGET_ITEMS,
  onUpdateItem,
  onAddItem,
  onDeleteItem,
}) => {
  const [localItems, setLocalItems] = useState<BudgetItem[]>(items);
  const [showAddForm, setShowAddForm] = useState<boolean>(false);
  const [newCategory, setNewCategory] = useState<string>('');
  const [newDepartment, setNewDepartment] = useState<string>('');
  const [newAllocated, setNewAllocated] = useState<string>('');
  const [newCommitted, setNewCommitted] = useState<string>('0');
  const [newPeriod, setNewPeriod] = useState<string>('FY-2026');

  useEffect(() => {
    setLocalItems(items);
  }, [items]);

  const effectiveItems = onUpdateItem || onAddItem ? items : localItems;

  const expenseItems = effectiveItems.filter((item) => item.lineType !== 'إيرادات');
  const summarySource = expenseItems.length > 0 ? expenseItems : effectiveItems;

  const totalAllocated = summarySource.reduce((sum, item) => sum + (Number(item.allocatedBudget) || 0), 0);
  const totalSpent = summarySource.reduce((sum, item) => sum + (Number(item.spentAmount) || 0), 0);
  const totalCommitted = summarySource.reduce((sum, item) => sum + (Number(item.committedAmount) || 0), 0);
  const totalRemaining = totalAllocated - (totalSpent + totalCommitted);
  const overallUsagePct =
    totalAllocated > 0
      ? Number((((totalSpent + totalCommitted) / totalAllocated) * 100).toFixed(1))
      : 0;
  const spentPct = totalAllocated > 0 ? ((totalSpent / totalAllocated) * 100).toFixed(1) : '0.0';

  const handlePatchRow = (id: string, patch: Partial<BudgetItem>) => {
    if (onUpdateItem) {
      onUpdateItem(id, patch);
    } else {
      setLocalItems((prev) => prev.map((it) => (it.id === id ? { ...it, ...patch } : it)));
    }
  };

  const handleCreateRow = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCategory.trim()) return;
    const payload: Omit<BudgetItem, 'id'> = {
      code: `BDG-${Date.now().toString().slice(-4)}`,
      category: newCategory.trim(),
      department: newDepartment.trim() || 'الإدارة المالية العامة',
      allocatedBudget: Math.max(0, parseFloat(newAllocated) || 0),
      spentAmount: 0,
      committedAmount: Math.max(0, parseFloat(newCommitted) || 0),
      period: newPeriod.trim() || 'FY-2026',
      lineType: 'مصروفات',
    };
    if (onAddItem) {
      onAddItem(payload);
    } else {
      setLocalItems((prev) => [
        ...prev,
        {
          ...payload,
          id: `bdg-local-${Date.now()}`,
        },
      ]);
    }
    setNewCategory('');
    setNewDepartment('');
    setNewAllocated('');
    setNewCommitted('0');
    setShowAddForm(false);
  };

  const handleRemoveRow = (id: string) => {
    if (onDeleteItem) {
      onDeleteItem(id);
    } else {
      setLocalItems((prev) => prev.filter((it) => it.id !== id));
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Metrics Banner */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-4 rounded-[24px] bg-[#f3f3f3] text-[#141414] border border-[#e0e0e0]">
          <div className="flex items-center justify-between text-[#707070] text-xs mb-1">
            <span>إجمالي الميزانية المعتمدة</span>
            <DollarSign className="w-4 h-4 text-[#141414]" />
          </div>
          <div className="text-xl font-bold font-mono text-[#141414]">
            {Math.round(totalAllocated).toLocaleString()} ⃁
          </div>
          <div className="text-[10px] text-[#707070] mt-1">المخصص السنوي المعتمد 2026</div>
        </div>

        <div className="p-4 rounded-[24px] bg-[#ffffff] border border-[#e0e0e0]">
          <div className="flex items-center justify-between text-[#707070] text-xs mb-1">
            <span>المصروف الفعلي (Actual)</span>
            <TrendingDown className="w-4 h-4 text-[#141414]" />
          </div>
          <div className="text-xl font-bold font-mono text-[#141414]">
            {Math.round(totalSpent).toLocaleString()} ⃁
          </div>
          <div className="text-[10px] text-[#707070] mt-1">{spentPct}% من الميزانية</div>
        </div>

        <div className="p-4 rounded-[24px] bg-[#ffffff] border border-[#e0e0e0]">
          <div className="flex items-center justify-between text-[#707070] text-xs mb-1">
            <span>التزامات قيد الصرف (Committed)</span>
            <TrendingUp className="w-4 h-4 text-[#141414]" />
          </div>
          <div className="text-xl font-bold font-mono text-[#141414]">
            {Math.round(totalCommitted).toLocaleString()} ⃁
          </div>
          <div className="text-[10px] text-[#707070] mt-1">عقود وأوامر شراء معتمدة</div>
        </div>

        <div className="p-4 rounded-[24px] bg-[#ffffff] border border-[#e0e0e0]">
          <div className="flex items-center justify-between text-[#707070] text-xs mb-1">
            <span>الفائض / المتبقي المتاح</span>
            {totalRemaining >= 0 ? (
              <CheckCircle2 className="w-4 h-4 text-[#141414]" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-[#141414]" />
            )}
          </div>
          <div className="text-xl font-bold font-mono text-[#141414]">
            {totalRemaining < 0
              ? `(${Math.abs(Math.round(totalRemaining)).toLocaleString()})`
              : Math.round(totalRemaining).toLocaleString()}{' '}
            ⃁
          </div>
          <div className="text-[10px] text-[#707070] mt-1">نسبة الاستهلاك الكلي: {overallUsagePct}%</div>
        </div>
      </div>

      {/* Breakdown Table */}
      <div className="bg-[#ffffff] rounded-[24px] border border-[#e0e0e0] overflow-hidden">
        <div className="p-4 border-b border-[#e0e0e0] flex items-center justify-between flex-wrap gap-3">
          <div>
            <h4 className="text-sm font-bold text-[#141414] m-0">
              تفاصيل الميزانيات المعتمدة مقابل الفعلي حسب مركز التكلفة والقسم
            </h4>
            <p className="text-xs text-[#707070] mt-0.5">
              مرتبط بمراكز التكلفة والحسابات الفعلية مع إمكانية تعديل الموازنة التقديرية أو إضافة بنود موازنة جديدة
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowAddForm((prev) => !prev)}
            className="px-4 py-2 rounded-full bg-[#141414] text-[#ffffff] text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>+ إضافة بند موازنة جديد</span>
          </button>
        </div>

        {showAddForm && (
          <form
            onSubmit={handleCreateRow}
            className="p-4 bg-[#f3f3f3] border-b border-[#e0e0e0] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end text-xs"
          >
            <div className="lg:col-span-2">
              <label className="block font-bold text-[#141414] mb-1">اسم بند الميزانية *</label>
              <input
                type="text"
                value={newCategory}
                onChange={(e) => setNewCategory(e.target.value)}
                placeholder="مثال: موازنة تطوير مراكز الإيواء والتشغيل..."
                className="w-full bg-[#ffffff] border border-[#e0e0e0] rounded-2xl py-1.5 px-3 text-xs text-[#141414] focus:outline-none focus:border-[#141414]"
                required
              />
            </div>
            <div>
              <label className="block font-bold text-[#141414] mb-1">مركز التكلفة / الإدارة</label>
              <input
                type="text"
                value={newDepartment}
                onChange={(e) => setNewDepartment(e.target.value)}
                placeholder="CC-OPS-01 — إدارة التشغيل"
                className="w-full bg-[#ffffff] border border-[#e0e0e0] rounded-2xl py-1.5 px-3 text-xs text-[#141414] focus:outline-none focus:border-[#141414]"
              />
            </div>
            <div>
              <label className="block font-bold text-[#141414] mb-1">الميزانية المعتمدة (⃁) *</label>
              <input
                type="number"
                min={0}
                step="100"
                value={newAllocated}
                onChange={(e) => setNewAllocated(e.target.value)}
                placeholder="150000"
                className="w-full bg-[#ffffff] border border-[#e0e0e0] rounded-2xl py-1.5 px-3 font-mono font-bold text-xs text-[#141414] focus:outline-none focus:border-[#141414]"
                required
              />
            </div>
            <div>
              <label className="block font-bold text-[#141414] mb-1">التزامات معتمدة (⃁)</label>
              <input
                type="number"
                min={0}
                step="100"
                value={newCommitted}
                onChange={(e) => setNewCommitted(e.target.value)}
                className="w-full bg-[#ffffff] border border-[#e0e0e0] rounded-2xl py-1.5 px-3 font-mono text-xs text-[#141414] focus:outline-none focus:border-[#141414]"
              />
            </div>
            <div className="flex items-center gap-2">
              <button
                type="submit"
                className="px-4 py-1.5 rounded-full bg-[#141414] text-[#ffffff] text-xs font-bold cursor-pointer"
              >
                حفظ البند
              </button>
              <button
                type="button"
                onClick={() => setShowAddForm(false)}
                className="px-3 py-1.5 rounded-full bg-[#ffffff] border border-[#e0e0e0] text-xs font-bold text-[#141414] cursor-pointer"
              >
                إلغاء
              </button>
            </div>
          </form>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="bg-[#f3f3f3] text-[#141414] font-bold border-b border-[#e0e0e0] text-right">
                <th className="p-3">بند الميزانية</th>
                <th className="p-3">القسم / مركز التكلفة (قابل للتعديل)</th>
                <th className="p-3 text-center">الميزانية المعتمدة (قابل للتعديل)</th>
                <th className="p-3 text-center">الفعلي المحقق / المنصرف</th>
                <th className="p-3 text-center">الانحراف / المتبقي</th>
                <th className="p-3 text-center w-40">نسبة التنفيذ</th>
                <th className="p-3 text-center">الحالة</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#e0e0e0]">
              {effectiveItems.length === 0 ? (
                <tr>
                  <td colSpan={7} className="p-6 text-center text-[#707070]">
                    لا توجد بنود ميزانية مسجلة حالياً. اضغط (+ إضافة بند موازنة جديد) أعلاه لإضافة بند موازنة.
                  </td>
                </tr>
              ) : (
                effectiveItems.map((item) => {
                  const isRevenue = item.lineType === 'إيرادات';
                  const totalUsed = (Number(item.spentAmount) || 0) + (Number(item.committedAmount) || 0);
                  const rawPct =
                    item.allocatedBudget > 0 ? Math.round((totalUsed / item.allocatedBudget) * 100) : 0;
                  const barPct = Math.min(100, Math.max(0, rawPct));
                  const remaining = isRevenue
                    ? totalUsed - item.allocatedBudget
                    : item.allocatedBudget - totalUsed;
                  const isWarning = !isRevenue && rawPct >= 85 && rawPct < 100;
                  const isOver = !isRevenue ? rawPct > 100 : rawPct < 80;

                  return (
                    <tr key={item.id} className="hover:bg-[#f3f3f3] transition-colors">
                      <td className="p-3 font-semibold text-[#141414]">
                        <div className="flex items-center gap-2">
                          {item.code && (
                            <span className="px-2 py-0.5 rounded-full bg-[#f3f3f3] border border-[#e0e0e0] font-mono text-[10px] font-bold">
                              {item.code}
                            </span>
                          )}
                          <span>{item.category}</span>
                        </div>
                      </td>
                      <td className="p-3 text-[#707070] min-w-[170px]">
                        <input
                          type="text"
                          value={item.department}
                          onChange={(e) => handlePatchRow(item.id, { department: e.target.value })}
                          className="w-full bg-[#f3f3f3] focus:bg-[#ffffff] border border-[#e0e0e0] focus:border-[#141414] rounded-xl px-2.5 py-1 text-xs text-[#141414]"
                        />
                      </td>
                      <td className="p-3 text-center font-mono font-bold">
                        <input
                          type="number"
                          min={0}
                          step="100"
                          value={Math.round(item.allocatedBudget)}
                          onChange={(e) =>
                            handlePatchRow(item.id, {
                              allocatedBudget: Math.max(0, parseFloat(e.target.value) || 0),
                            })
                          }
                          className="w-28 bg-[#f3f3f3] focus:bg-[#ffffff] border border-[#e0e0e0] focus:border-[#141414] rounded-xl px-2.5 py-1 font-mono font-bold text-xs text-[#141414] text-center"
                        />
                      </td>
                      <td className="p-3 text-center font-mono text-[#141414] font-bold">
                        {Math.round(item.spentAmount).toLocaleString()} ⃁
                      </td>
                      <td className="p-3 text-center font-mono font-bold text-[#141414]">
                        {remaining < 0
                          ? `(${Math.abs(Math.round(remaining)).toLocaleString()})`
                          : Math.round(remaining).toLocaleString()}{' '}
                        ⃁
                      </td>
                      <td className="p-3">
                        <div className="flex items-center gap-2">
                          <div className="flex-grow h-2 bg-[#f3f3f3] rounded-full overflow-hidden border border-[#e0e0e0]">
                            <div
                              className="h-full rounded-full transition-all bg-[#141414]"
                              style={{ width: `${barPct}%` }}
                            />
                          </div>
                          <span className="text-[11px] font-mono font-semibold w-10 text-left">
                            {rawPct}%
                          </span>
                        </div>
                      </td>
                      <td className="p-3 text-center">
                        <div className="inline-flex items-center gap-1.5">
                          <span
                            className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                              isOver
                                ? 'bg-[#141414] text-[#ffffff]'
                                : 'bg-[#f3f3f3] text-[#141414] border border-[#e0e0e0]'
                            }`}
                          >
                            {isRevenue
                              ? rawPct >= 100
                                ? 'تجاوز المستهدف'
                                : 'قيد التحقيق'
                              : isOver
                              ? 'تجاوز الموازنة'
                              : isWarning
                              ? 'تنبيه صرف'
                              : 'ضمن الحدود'}
                          </span>
                          {item.id.startsWith('CUSTOM-') && (
                            <button
                              type="button"
                              onClick={() => handleRemoveRow(item.id)}
                              className="p-1 text-[#707070] hover:text-[#141414] cursor-pointer"
                              title="حذف البند المخصص"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
