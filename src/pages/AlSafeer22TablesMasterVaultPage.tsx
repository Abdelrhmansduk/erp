import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Database,
  Download,
  Layers,
  Lock,
  Printer,
  RefreshCw,
  Search,
} from 'lucide-react';
import { useCompany } from '../contexts/CompanyContext';
import { authService } from '../services/authService';
import {
  doesAttributionMatchEmployee,
  filterAlSafeerTableRowsForUser,
  getAuthorizedAlSafeer22TablesForUser,
  resolveEmployeeClassification,
} from '../services/employeeDataScopeEngine';
import {
  ALSAFEER_COLUMN_LABELS_AR,
  ALSAFEER_CURRENCY_COLUMNS,
  fetchAlSafeerManifest,
  fetchAlSafeerTable,
  syncAlSafeerOperationalSliceToErp,
  type AlSafeer22Manifest,
  type AlSafeerTableBundle,
  type AlSafeerTableKey,
} from '../services/alsafeerLive22TablesService';
import { formatSaudiRiyal } from '../utils/saudiRiyal';

const PAGE_SIZE = 50;
const AUTO_SYNC_STAMP = 'KAS_ALSAFEER_22_SAF_ONLY_HYDRATED_V2';

export const AlSafeer22TablesMasterVaultPage: React.FC = () => {
  const { activeCompanyId, setActiveCompanyId } = useCompany();
  const currentUser = authService.getCurrentUser();
  const isAdmin = authService.isAdmin(currentUser);
  const userCompanyUpper = String(currentUser?.company_id || '').trim().toUpperCase();
  const activeCompanyUpper = String(activeCompanyId || '').trim().toUpperCase();

  const employeeCls = useMemo(() => resolveEmployeeClassification(currentUser), [currentUser]);
  const authorizedTableKeys = useMemo(
    () => getAuthorizedAlSafeer22TablesForUser(currentUser),
    [currentUser]
  );
  const authorizedTableKeySet = useMemo(
    () => new Set<AlSafeerTableKey>(authorizedTableKeys),
    [authorizedTableKeys]
  );

  const isAuthorizedForSaf =
    (isAdmin || userCompanyUpper === 'SAF' || userCompanyUpper === 'ALL') &&
    authorizedTableKeys.length > 0;
  const isCurrentlyInSafScope = activeCompanyUpper === 'SAF';

  const [manifest, setManifest] = useState<AlSafeer22Manifest | null>(null);
  const [activeTableKey, setActiveTableKey] = useState<AlSafeerTableKey>(
    () => authorizedTableKeys[0] || 'rec_mediation_contracts'
  );
  const [activeBundle, setActiveBundle] = useState<AlSafeerTableBundle | null>(null);
  const [ownedContractNumbers, setOwnedContractNumbers] = useState<ReadonlySet<string>>(
    () => new Set()
  );
  const [loadingTable, setLoadingTable] = useState<boolean>(true);
  const [syncingErp, setSyncingErp] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [categoryFilter, setCategoryFilter] = useState<string>('الكل');
  const [page, setPage] = useState<number>(1);
  const [banner, setBanner] = useState<string | null>(null);

  useEffect(() => {
    if (authorizedTableKeys.length > 0 && !authorizedTableKeySet.has(activeTableKey)) {
      setActiveTableKey(authorizedTableKeys[0]);
    }
  }, [authorizedTableKeys, authorizedTableKeySet, activeTableKey]);

  useEffect(() => {
    if (!isAuthorizedForSaf || !isCurrentlyInSafScope || !employeeCls.isPersonalSalesRowScoped) {
      return;
    }
    let mounted = true;
    void fetchAlSafeerTable('rec_mediation_contracts')
      .then((bundle) => {
        if (!mounted) return;
        const owned = new Set<string>();
        bundle.rows.forEach((r) => {
          if (doesAttributionMatchEmployee(r.created_by_ar, currentUser)) {
            const cNo = String(r.contract_no ?? '').trim();
            if (cNo) owned.add(cNo);
          }
        });
        setOwnedContractNumbers(owned);
      })
      .catch(() => {
        // ignore background lookup error
      });
    return () => {
      mounted = false;
    };
  }, [isAuthorizedForSaf, isCurrentlyInSafScope, employeeCls.isPersonalSalesRowScoped, currentUser]);

  useEffect(() => {
    if (!isAuthorizedForSaf || !isCurrentlyInSafScope) return;
    let mounted = true;
    void fetchAlSafeerManifest()
      .then((m) => {
        if (mounted) setManifest(m);
      })
      .catch(() => {
        if (mounted) setBanner('تعذر قراءة فهرس الجداول الموحد لشركة السفير الماسي.');
      });

    if (typeof localStorage !== 'undefined' && localStorage.getItem(AUTO_SYNC_STAMP) !== 'done') {
      void syncAlSafeerOperationalSliceToErp()
        .then(() => {
          try {
            localStorage.setItem(AUTO_SYNC_STAMP, 'done');
          } catch {
            // ignore quota
          }
        })
        .catch(() => {
          // ignore background sync notice
        });
    }

    return () => {
      mounted = false;
    };
  }, [isAuthorizedForSaf, isCurrentlyInSafScope]);

  useEffect(() => {
    if (!isAuthorizedForSaf || !isCurrentlyInSafScope) return;
    let mounted = true;
    setLoadingTable(true);
    setPage(1);
    void fetchAlSafeerTable(activeTableKey)
      .then((bundle) => {
        if (mounted) {
          setActiveBundle(bundle);
          setLoadingTable(false);
        }
      })
      .catch(() => {
        if (mounted) {
          setLoadingTable(false);
          setBanner('حدث خطأ أثناء تحميل بيانات الجدول المحدد.');
        }
      });
    return () => {
      mounted = false;
    };
  }, [activeTableKey, isAuthorizedForSaf, isCurrentlyInSafScope]);

  const authorizedManifestTables = useMemo(() => {
    if (!manifest) return [];
    return manifest.tables.filter((t) => authorizedTableKeySet.has(t.key));
  }, [manifest, authorizedTableKeySet]);

  const categories = useMemo(() => {
    if (authorizedManifestTables.length === 0) return ['الكل'];
    const set = new Set<string>(['الكل']);
    authorizedManifestTables.forEach((t) => set.add(t.categoryAr));
    return Array.from(set);
  }, [authorizedManifestTables]);

  const visibleTableEntries = useMemo(() => {
    if (authorizedManifestTables.length === 0) return [];
    if (categoryFilter === 'الكل') return authorizedManifestTables;
    return authorizedManifestTables.filter((t) => t.categoryAr === categoryFilter);
  }, [authorizedManifestTables, categoryFilter]);

  const roleScopedRows = useMemo(() => {
    if (!activeBundle) return [];
    return filterAlSafeerTableRowsForUser(
      activeBundle.tableKey,
      activeBundle.rows,
      currentUser,
      ownedContractNumbers
    );
  }, [activeBundle, currentUser, ownedContractNumbers]);

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return roleScopedRows;
    return roleScopedRows.filter((row) =>
      Object.values(row).some(
        (v) => v !== null && v !== undefined && String(v).toLowerCase().includes(q)
      )
    );
  }, [roleScopedRows, searchQuery]);

  const totalPages = Math.max(1, Math.ceil(filteredRows.length / PAGE_SIZE));
  const currentRows = useMemo(() => {
    const safePage = Math.min(page, totalPages);
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredRows.slice(start, start + PAGE_SIZE);
  }, [filteredRows, page, totalPages]);

  const handleManualErpSync = useCallback(async () => {
    if (!isAuthorizedForSaf || !isCurrentlyInSafScope) return;
    setSyncingErp(true);
    try {
      const res = await syncAlSafeerOperationalSliceToErp();
      if (typeof localStorage !== 'undefined') {
        try {
          localStorage.setItem(AUTO_SYNC_STAMP, 'done');
        } catch {
          // ignore
        }
      }
      setBanner(
        `اكتملت مزامنة بيانات شركة السفير الماسي للاستقدام فقط (SAF): ${res.syncedForeignAgents} وكيلاً، ${res.syncedActiveContractsSlice} عقداً نشطاً، ${res.syncedWarranties} عقد ضمان، ${res.syncedFollowups} متابعة، و${res.syncedShelterResidents} مقيمة بالسكن.`
      );
    } finally {
      setSyncingErp(false);
    }
  }, [isAuthorizedForSaf, isCurrentlyInSafScope]);

  const handleExportActiveTableCsv = useCallback(() => {
    if (!activeBundle) return;
    const cols = activeBundle.columns;
    const header = cols
      .map((c) => `"${(ALSAFEER_COLUMN_LABELS_AR[c] || c).replace(/"/g, '""')}"`)
      .join(',');
    const lines = filteredRows.map((row) =>
      cols
        .map((c) => `"${String(row[c] ?? '').replace(/"/g, '""')}"`)
        .join(',')
    );
    const blob = new Blob([`\uFEFF${header}\n${lines.join('\n')}`], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `alsafeer-saf-only-${activeBundle.tableKey}-${filteredRows.length}-rows.csv`;
    a.click();
    URL.revokeObjectURL(url);
    setBanner(`تم تصدير جدول (${activeBundle.titleAr}) الخاص بشركة السفير الماسي بعدد (${filteredRows.length.toLocaleString()}) سجل.`);
  }, [activeBundle, filteredRows]);

  const handlePrintCurrentPage = useCallback(() => {
    if (!activeBundle || typeof window === 'undefined') return;
    const win = window.open('', '_blank', 'width=1100,height=800');
    if (!win) return;
    const cols = activeBundle.columns;
    const ths = cols.map((c) => `<th>${ALSAFEER_COLUMN_LABELS_AR[c] || c}</th>`).join('');
    const trs = currentRows
      .map(
        (r) =>
          `<tr>${cols
            .map((c) => {
              const val = r[c];
              if (ALSAFEER_CURRENCY_COLUMNS.has(c) && typeof val === 'number') {
                return `<td>${formatSaudiRiyal(val)}</td>`;
              }
              return `<td>${String(val ?? '-')}</td>`;
            })
            .join('')}</tr>`
      )
      .join('');

    win.document.open();
    win.document.write(`<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8" />
<title>${activeBundle.titleAr} — شركة السفير الماسي للاستقدام</title>
<style>
  body { font-family: 'Readex Pro', 'Segoe UI', Tahoma, sans-serif; color: #141414; margin: 20px; }
  .hdr { border-bottom: 2px solid #141414; padding-bottom: 10px; margin-bottom: 14px; display: flex; justify-content: space-between; }
  table { width: 100%; border-collapse: collapse; font-size: 11px; }
  th, td { border: 1px solid #d4d4d4; padding: 6px; text-align: right; }
  th { background: #f3f3f3; }
  @media print { button { display: none !important; } }
</style>
</head>
<body>
  <button onclick="window.print()" style="background:#141414;color:#fff;border:none;border-radius:999px;padding:7px 18px;font-weight:700;margin-bottom:10px;cursor:pointer;">طباعة الكشف الرسمي</button>
  <div class="hdr">
    <div><strong>شركة السفير الماسي للاستقدام (حصرياً)</strong> — ترخيص 149 | س.ت 1010377741 | الرقم الضريبي 300024238600003</div>
    <div><strong>${activeBundle.titleAr}</strong> (${filteredRows.length.toLocaleString()} سجل)</div>
  </div>
  <table><thead><tr>${ths}</tr></thead><tbody>${trs}</tbody></table>
</body>
</html>`);
    win.document.close();
  }, [activeBundle, currentRows, filteredRows.length]);

  if (!isAuthorizedForSaf) {
    return (
      <div className="max-w-lg mx-auto mt-16 bg-[#ffffff] border border-[#e0e0e0] rounded-[24px] p-8 text-center space-y-3" dir="rtl">
        <div className="w-12 h-12 rounded-full bg-[#f3f3f3] flex items-center justify-center mx-auto">
          <Lock className="w-5 h-5 text-[#141414]" />
        </div>
        <h2 className="text-lg font-bold text-[#141414]">عزل الشركات (RLS) — خاص بشركة السفير الماسي للاستقدام فقط</h2>
        <p className="text-xs text-[#707070] leading-relaxed">
          هذا المستودع التشغيلي والمالي (22 جدولاً) معزول فيزيائياً ومخصص حصرياً لشركة السفير الماسي للاستقدام (SAF)، ولا يظهر أو يُتاح لأي شركة أخرى.
        </p>
      </div>
    );
  }

  if (!isCurrentlyInSafScope) {
    return (
      <div className="max-w-lg mx-auto mt-16 bg-[#f3f3f3] border border-[#e0e0e0] rounded-[24px] p-8 text-center space-y-4" dir="rtl">
        <div className="w-12 h-12 rounded-full bg-[#ffffff] border border-[#e0e0e0] flex items-center justify-center mx-auto">
          <Lock className="w-5 h-5 text-[#141414]" />
        </div>
        <h2 className="text-lg font-bold text-[#141414]">هذه البيانات مخصصة لشركة السفير الماسي للاستقدام فقط.</h2>
        <p className="text-xs text-[#707070] leading-relaxed">
          أنت تتصفح حالياً نطاق شركة أخرى. حفاظاً على العزل التام بين الشركات، لا تُعرض جداول السفير الماسي الـ 22 إلا داخل نطاق شركة السفير الماسي للاستقدام (SAF).
        </p>
        <button
          type="button"
          onClick={() => setActiveCompanyId('SAF')}
          className="h-11 px-6 rounded-full bg-[#141414] hover:bg-[#262626] text-[#ffffff] text-xs font-bold cursor-pointer transition-colors"
        >
          التبديل إلى شركة السفير الماسي للاستقدام (SAF)
        </button>
      </div>
    );
  }

  const formatCell = (col: string, val: unknown): string => {
    if (val === null || val === undefined || val === '') return '-';
    if (typeof val === 'boolean') return val ? 'نعم' : 'لا';
    if (ALSAFEER_CURRENCY_COLUMNS.has(col) && typeof val === 'number') {
      return formatSaudiRiyal(val);
    }
    if (typeof val === 'number' && col !== 'contract_no' && col !== 'complaint_no' && col !== 'row_no') {
      return val.toLocaleString();
    }
    return String(val);
  };

  return (
    <div className="min-h-screen bg-[#ffffff] text-[#141414] p-4 md:p-6 space-y-6" dir="rtl">
      {/* Header */}
      <header className="bg-[#f3f3f3] border border-[#e0e0e0] rounded-[24px] p-6 flex flex-col xl:flex-row xl:items-center xl:justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2 mb-2">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#ffffff] border border-[#e0e0e0] text-xs font-bold">
              <Database className="w-3.5 h-3.5" />
              <span>
                مستودع شركة السفير الماسي للاستقدام (SAF فقط • {authorizedManifestTables.length || authorizedTableKeys.length} جدولاً مصرحاً لوظيفتك)
              </span>
            </div>
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#141414] text-[#ffffff] text-xs font-bold">
              <Lock className="w-3 h-3" />
              <span>{employeeCls.scopeBadgeAr}</span>
            </div>
          </div>
          <h1 className="text-2xl md:text-3xl font-bold text-[#141414]">
            قاعدة البيانات التشغيلية والمالية — شركة السفير الماسي للاستقدام.
          </h1>
          <p className="text-xs md:text-sm text-[#707070] mt-1">
            السجل التجاري: 1010377741 (الرياض - حي المعذر - شارع التخصصي) | الترخيص: 149 | الرقم الضريبي: 300024238600003 | هاتف: 0112813982
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={syncingErp}
            onClick={() => void handleManualErpSync()}
            className="h-11 px-5 rounded-full bg-[#141414] hover:bg-[#262626] text-[#ffffff] text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${syncingErp ? 'animate-spin' : ''}`} />
            <span>
              {syncingErp
                ? 'جاري مزامنة جداول السفير الماسي...'
                : 'مزامنة البيانات الحية لنطاق السفير الماسي (SAF)'}
            </span>
          </button>
        </div>
      </header>

      {banner && (
        <div className="rounded-[16px] px-4 py-3 text-xs font-bold bg-[#f3f3f3] border border-[#141414] flex items-center justify-between">
          <span className="inline-flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4" />
            <span>{banner}</span>
          </span>
          <button
            type="button"
            onClick={() => setBanner(null)}
            className="px-3 py-1 rounded-full bg-[#ffffff] border border-[#e0e0e0] text-[11px] cursor-pointer"
          >
            إغلاق
          </button>
        </div>
      )}

      {/* Executive & Role-Scoped KPI Grid Strictly for Al-Safeer Al-Masi */}
      {manifest && (
        <section className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-8 gap-3">
          {[
            ...(authorizedTableKeySet.has('rec_mediation_contracts')
              ? [
                  {
                    label: employeeCls.isPersonalSalesRowScoped
                      ? 'عقود الموظف المسجلة'
                      : 'عقود التوسط النشطة',
                    value: employeeCls.isPersonalSalesRowScoped
                      ? ownedContractNumbers.size.toLocaleString()
                      : manifest.executiveMetrics.mediationContractsActive.toLocaleString(),
                    sub: employeeCls.isPersonalSalesRowScoped
                      ? 'ضمن نطاق وظيفتك فقط'
                      : `من أصل ${manifest.executiveMetrics.mediationContractsTotal.toLocaleString()} عقد`,
                  },
                ]
              : []),
            ...(authorizedTableKeySet.has('rec_customers')
              ? [
                  {
                    label: 'دليل عملاء السفير الماسي',
                    value: manifest.executiveMetrics.customersPopulatedRows.toLocaleString(),
                    sub: `إجمالي السجل ${manifest.executiveMetrics.customersDirectoryTotal.toLocaleString()}`,
                  },
                ]
              : []),
            ...(authorizedTableKeySet.has('rec_visas')
              ? [
                  {
                    label: 'التأشيرات الرسمية الصادرة',
                    value: employeeCls.isPersonalSalesRowScoped
                      ? `${ownedContractNumbers.size.toLocaleString()} مرتبطة`
                      : manifest.executiveMetrics.visasIssuedTotal.toLocaleString(),
                    sub: 'مربوطة بعقود الشركة',
                  },
                ]
              : []),
            ...(authorizedTableKeySet.has('rec_arrivals')
              ? [
                  {
                    label: 'تقارير الوصول الفعلي',
                    value: employeeCls.isPersonalSalesRowScoped
                      ? 'حسب عقود الموظف'
                      : manifest.executiveMetrics.arrivalsTotal.toLocaleString(),
                    sub: 'مطارات المملكة',
                  },
                ]
              : []),
            ...(authorizedTableKeySet.has('rec_contract_liquidity')
              ? [
                  {
                    label: 'الدخل المحقق بالسيولة',
                    value: formatSaudiRiyal(manifest.executiveMetrics.liquidityRealizedIncomeSar),
                    sub: '3,470 سجل سيولة عقد',
                  },
                ]
              : []),
            ...(authorizedTableKeySet.has('rec_general_vouchers')
              ? [
                  {
                    label: 'السندات العامة بالتفقيط',
                    value: manifest.executiveMetrics.generalVouchersTotal.toLocaleString(),
                    sub: formatSaudiRiyal(manifest.executiveMetrics.vouchersTotalSar),
                  },
                ]
              : []),
            ...(authorizedTableKeySet.has('rec_complaints')
              ? [
                  {
                    label: 'الشكاوى والقضايا',
                    value: manifest.executiveMetrics.complaintsTotal.toLocaleString(),
                    sub: 'مفتوحة ومغلقة',
                  },
                ]
              : []),
            ...(authorizedTableKeySet.has('rec_housing_residents')
              ? [
                  {
                    label: 'دور الإيواء والمقيمات',
                    value: `${manifest.executiveMetrics.housingResidentsListed} مقيمة`,
                    sub: `${manifest.executiveMetrics.housingSheltersTotal} دار إيواء`,
                  },
                ]
              : []),
          ].map((kpi) => (
            <div
              key={kpi.label}
              className="bg-[#f3f3f3] border border-[#e0e0e0] rounded-[20px] p-3.5 flex flex-col justify-between"
            >
              <div className="text-[11px] font-bold text-[#707070]">{kpi.label}</div>
              <div className="text-base font-bold text-[#141414] mt-1">{kpi.value}</div>
              <div className="text-[10px] text-[#707070] mt-0.5">{kpi.sub}</div>
            </div>
          ))}
        </section>
      )}

      {/* Main 22-Table Explorer Layout */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        {/* Left Sidebar: 22 Tables Selector */}
        <aside className="xl:col-span-3 bg-[#f3f3f3] border border-[#e0e0e0] rounded-[24px] p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold">الجداول المصرحة لوظيفتك</h2>
            <span className="px-2.5 py-0.5 rounded-full bg-[#ffffff] border border-[#e0e0e0] text-[11px] font-bold">
              {authorizedManifestTables.length} جدولاً
            </span>
          </div>

          <div className="flex flex-wrap gap-1">
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategoryFilter(cat)}
                className={`px-2.5 py-1 rounded-full text-[10px] font-bold cursor-pointer ${
                  categoryFilter === cat
                    ? 'bg-[#141414] text-[#ffffff]'
                    : 'bg-[#ffffff] text-[#707070] border border-[#e0e0e0]'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          <div className="space-y-1.5 max-h-[620px] overflow-y-auto pr-0.5">
            {visibleTableEntries.map((tbl) => {
              const selected = tbl.key === activeTableKey;
              return (
                <button
                  key={tbl.key}
                  type="button"
                  onClick={() => {
                    setActiveTableKey(tbl.key);
                    setSearchQuery('');
                  }}
                  className={`w-full text-right rounded-[16px] px-3 py-2.5 text-xs transition-colors flex items-center justify-between gap-2 cursor-pointer ${
                    selected
                      ? 'bg-[#141414] text-[#ffffff]'
                      : 'bg-[#ffffff] text-[#141414] border border-[#e0e0e0] hover:bg-[#e8e8e8]'
                  }`}
                >
                  <div className="truncate">
                    <div className="font-bold truncate">{tbl.titleAr}</div>
                    <div className={`text-[10px] font-mono ${selected ? 'text-[#adadad]' : 'text-[#707070]'}`}>
                      {tbl.key}
                    </div>
                  </div>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold shrink-0 ${
                      selected ? 'bg-[#262626] text-[#ffffff]' : 'bg-[#f3f3f3] text-[#141414]'
                    }`}
                  >
                    {tbl.rowCount.toLocaleString()}
                  </span>
                </button>
              );
            })}
          </div>
        </aside>

        {/* Right Data Grid: Active Table */}
        <section className="xl:col-span-9 bg-[#ffffff] border border-[#e0e0e0] rounded-[24px] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold">
                {activeBundle?.titleAr || 'جاري تحميل الجدول...'}
              </h2>
              <p className="text-xs text-[#707070]">
                النطاق: <strong>شركة السفير الماسي للاستقدام (SAF فقط)</strong> — الجدول: <code className="font-mono">{activeTableKey}</code> — السجلات:{' '}
                <strong>{filteredRows.length.toLocaleString()}</strong>
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[#707070] absolute right-3 top-1/2 -translate-y-1/2" />
                <input
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setPage(1);
                  }}
                  placeholder="بحث فوري بالعقد، الهوية، الجوال، الجواز، العميل..."
                  className="w-64 md:w-80 h-10 pr-9 pl-3 rounded-full bg-[#f0f0f0] text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-[#141414]"
                />
              </div>

              <button
                type="button"
                onClick={handleExportActiveTableCsv}
                className="h-10 px-4 rounded-full bg-[#141414] text-[#ffffff] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>تصدير Excel CSV</span>
              </button>

              <button
                type="button"
                onClick={handlePrintCurrentPage}
                className="h-10 px-4 rounded-full bg-[#f3f3f3] border border-[#e0e0e0] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>طباعة الكشف</span>
              </button>
            </div>
          </div>

          {/* Data Table */}
          {loadingTable ? (
            <div className="bg-[#f3f3f3] rounded-[20px] p-10 text-center text-xs font-bold text-[#707070]">
              جاري قراءة سجلات الجدول ({activeTableKey})...
            </div>
          ) : activeBundle && currentRows.length > 0 ? (
            <div className="overflow-x-auto border border-[#e0e0e0] rounded-[20px]">
              <table className="w-full text-xs text-right border-collapse">
                <thead>
                  <tr className="bg-[#f3f3f3] border-b border-[#e0e0e0] text-[#141414]">
                    {activeBundle.columns.map((col) => (
                      <th key={col} className="py-3 px-3 font-bold whitespace-nowrap">
                        {ALSAFEER_COLUMN_LABELS_AR[col] || col}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {currentRows.map((row, rIdx) => (
                    <tr
                      key={`${activeBundle.tableKey}-${page}-${rIdx}`}
                      className="border-b border-[#f0f0f0] hover:bg-[#fafafa]"
                    >
                      {activeBundle.columns.map((col) => (
                        <td
                          key={col}
                          className="py-2.5 px-3 max-w-[280px] truncate font-medium"
                          title={String(row[col] ?? '')}
                        >
                          {formatCell(col, row[col])}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="bg-[#f3f3f3] rounded-[20px] p-8 text-center text-xs text-[#707070]">
              لا توجد سجلات مطابقة لعبارة البحث الحالية.
            </div>
          )}

          {/* Pagination */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 text-xs">
            <div className="text-[#707070] font-semibold">
              صفحة <strong>{page}</strong> من <strong>{totalPages.toLocaleString()}</strong> (عرض {PAGE_SIZE} سجلاً لكل صفحة من إجمالي{' '}
              {filteredRows.length.toLocaleString()})
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="h-9 px-3.5 rounded-full bg-[#f3f3f3] border border-[#e0e0e0] disabled:opacity-40 font-bold inline-flex items-center gap-1 cursor-pointer"
              >
                <ChevronRight className="w-3.5 h-3.5" />
                <span>السابق</span>
              </button>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="h-9 px-3.5 rounded-full bg-[#141414] text-[#ffffff] disabled:opacity-40 font-bold inline-flex items-center gap-1 cursor-pointer"
              >
                <span>التالي</span>
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </section>
      </div>

      {/* Polarity-Inverted Mobbin Footer */}
      <footer className="bg-[#141414] text-[#ffffff] rounded-t-[24px] p-6 flex flex-wrap items-center justify-between gap-4 text-xs">
        <div className="flex items-center gap-2 font-bold">
          <Layers className="w-4 h-4" />
          <span>شركة السفير الماسي للاستقدام فقط (SAF) — مستودع الجداول الـ 22 المعزول</span>
        </div>
        <div className="text-[#adadad]">
          السجل التجاري 1010377741 | ترخيص 149 | الرقم الضريبي 300024238600003
        </div>
      </footer>
    </div>
  );
};

export default AlSafeer22TablesMasterVaultPage;
