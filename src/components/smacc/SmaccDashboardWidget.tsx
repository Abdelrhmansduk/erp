import i18n from '../../i18n/config';
import React, { useState, useEffect, useMemo } from 'react';
import {
  Users,
  UserCheck,
  CreditCard,
} from 'lucide-react';
import { useCompany } from '../../contexts/CompanyContext';
import { realErpDataStore } from '../../services/realErpDataStore';
import { journalEngine } from '../../services/accounting/journalEngine';
import { scopeRecordsForCompany } from '../../services/kasTradeScope';

function extractIsoDate(rec: any): string {
  const raw =
    rec?.date ||
    rec?.issue_date ||
    rec?.invoice_date ||
    rec?.entryDate ||
    rec?.entry_date ||
    rec?.request_date ||
    rec?.created_at ||
    '';
  return String(raw || '').slice(0, 10);
}

function matchesWidgetPeriod(rawDate: string, period: string): boolean {
  if (!rawDate || rawDate.length < 7) {
    return period === 'السنة المالية 2026';
  }
  const now = new Date();
  const currentYear = String(now.getFullYear());
  const currentMonth = `${currentYear}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const currentQuarter = Math.floor(now.getMonth() / 3);

  if (period === 'السنة المالية 2026') {
    return rawDate.startsWith('2026') || rawDate.startsWith(currentYear);
  }
  if (period === 'هذا الشهر') {
    return rawDate.slice(0, 7) === currentMonth;
  }
  if (period === 'الربع الحالي') {
    const yr = rawDate.slice(0, 4);
    const mo = Number(rawDate.slice(5, 7)) - 1;
    if (mo < 0 || mo > 11) return false;
    return (yr === currentYear || yr === '2026') && Math.floor(mo / 3) === currentQuarter;
  }
  // 'الأيام الأخيرة' (Last 30 days)
  const parsed = Date.parse(rawDate);
  if (Number.isNaN(parsed)) return true;
  const diffDays = Math.abs((now.getTime() - parsed) / (1000 * 60 * 60 * 24));
  return diffDays <= 30;
}

export const SmaccDashboardWidget: React.FC = () => {
  const { activeCompanyId, activeCompany } = useCompany();
  const [periodFilter, setPeriodFilter] = useState('السنة المالية 2026');

  const [clients, setClients] = useState<any[]>([]);
  const [salesReps, setSalesReps] = useState<any[]>([]);
  const [vouchers, setVouchers] = useState<any[]>([]);
  const [zatcaInvoices, setZatcaInvoices] = useState<any[]>([]);
  const [financialRequests, setFinancialRequests] = useState<any[]>([]);
  const [purchaseOrders, setPurchaseOrders] = useState<any[]>([]);
  const [refreshTick, setRefreshTick] = useState(0);

  useEffect(() => {
    let mounted = true;
    const loadWidgetData = async () => {
      try {
        const [
          rawClients,
          rawReps,
          rawFinVouchers,
          rawLegacyVouchers,
          rawZatca,
          rawFinReqs,
          rawPos,
        ] = await Promise.all([
          realErpDataStore.getRecords<any>('clients', [], activeCompanyId),
          realErpDataStore.getRecords<any>('sales_reps', [], activeCompanyId),
          realErpDataStore.getRecords<any>('finance_vouchers', [], activeCompanyId),
          realErpDataStore.getRecords<any>('vouchers', [], activeCompanyId),
          realErpDataStore.getRecords<any>('zatca_invoices', [], activeCompanyId),
          realErpDataStore.getRecords<any>('financial_requests', [], activeCompanyId),
          realErpDataStore.getRecords<any>('purchase_orders', [], activeCompanyId),
        ]);
        if (!mounted) return;

        setClients(scopeRecordsForCompany(rawClients || [], activeCompanyId));
        setSalesReps(scopeRecordsForCompany(rawReps || [], activeCompanyId));

        const vouMap = new Map<string, any>();
        [...(rawLegacyVouchers || []), ...(rawFinVouchers || [])].forEach((v: any) => {
          const key = String(v?.voucher_no || v?.voucher_number || v?.id || '');
          if (key) vouMap.set(key, v);
        });
        setVouchers(scopeRecordsForCompany(Array.from(vouMap.values()), activeCompanyId));
        setZatcaInvoices(scopeRecordsForCompany(rawZatca || [], activeCompanyId));
        setFinancialRequests(scopeRecordsForCompany(rawFinReqs || [], activeCompanyId));
        setPurchaseOrders(scopeRecordsForCompany(rawPos || [], activeCompanyId));
      } catch {
        // Non-blocking fallback
      }
    };

    void loadWidgetData();
    const bump = () => setRefreshTick((t) => t + 1);
    window.addEventListener('erp-data-updated', bump);
    window.addEventListener('alsulaim_erp_journals_updated', bump);
    window.addEventListener('alsulaim_erp_accounting_synced', bump);
    return () => {
      mounted = false;
      window.removeEventListener('erp-data-updated', bump);
      window.removeEventListener('alsulaim_erp_journals_updated', bump);
      window.removeEventListener('alsulaim_erp_accounting_synced', bump);
    };
  }, [activeCompanyId, refreshTick]);

  const metrics = useMemo(() => {
    const sellersCount = salesReps.filter((r) =>
      String(r?.role || 'بائع').includes('بائع')
    ).length;
    const collectorsCount = salesReps.filter((r) =>
      String(r?.role || '').includes('محصل')
    ).length;

    const periodVouchers = vouchers.filter((v) =>
      matchesWidgetPeriod(extractIsoDate(v), periodFilter)
    );
    const periodJournals = journalEngine
      .getJournalsByCompany(activeCompanyId)
      .filter(
        (j) =>
          j.status === 'POSTED' &&
          matchesWidgetPeriod(String(j.entryDate || j.date || '').slice(0, 10), periodFilter)
      );

    let payCash = 0;
    let payCheque = 0;
    let payTransfer = 0;
    let payCount = 0;

    let recCash = 0;
    let recCheque = 0;
    let recTransfer = 0;
    let recCount = 0;

    const seenRefs = new Set<string>();

    periodVouchers.forEach((v) => {
      const ref = String(v?.voucher_no || v?.voucher_number || v?.id || '').trim();
      if (ref) seenRefs.add(ref);
      const amt = Number(v?.amount) || 0;
      if (amt <= 0) return;
      const rawType = String(v?.type || v?.voucher_type || '');
      const isReceipt = rawType.includes('قبض') || rawType.toUpperCase().includes('RECEIPT');
      const methodStr = String(v?.payment_method || v?.treasury || '');
      const isCash = /نقد|صندوق|كاش|CASH/i.test(methodStr);
      const isCheque = /شيك|CHEQUE|CHECK/i.test(methodStr);

      if (isReceipt) {
        recCount += 1;
        if (isCash) recCash += amt;
        else if (isCheque) recCheque += amt;
        else recTransfer += amt;
      } else {
        payCount += 1;
        if (isCash) payCash += amt;
        else if (isCheque) payCheque += amt;
        else payTransfer += amt;
      }
    });

    // Supplement with posted GL receipt/payment entries not already in vouchers
    periodJournals.forEach((j) => {
      const ref = String(j.sourceReference || j.entryNumber || '').trim();
      if (ref && seenRefs.has(ref)) return;
      const mod = String(j.sourceModule || '').toUpperCase();
      if (mod === 'RECEIPT_VOUCHER') {
        seenRefs.add(ref);
        recCount += 1;
        const cashDebit = j.lines
          .filter((l) => l.accountCode.startsWith('1101'))
          .reduce((s, l) => s + (Number(l.debit) || 0), 0);
        const bankDebit = j.lines
          .filter((l) => l.accountCode.startsWith('1102'))
          .reduce((s, l) => s + (Number(l.debit) || 0), 0);
        recCash += cashDebit;
        recTransfer += bankDebit > 0 ? bankDebit : Math.max(0, (Number(j.totalDebit) || 0) - cashDebit);
      } else if (mod === 'PAYMENT_VOUCHER' || mod === 'FINANCIAL_REQUEST_APPROVAL' || mod === 'FOREIGN_AGENT_SETTLEMENT' || mod === 'COST_CENTER_EXPENSE') {
        seenRefs.add(ref);
        payCount += 1;
        const cashCredit = j.lines
          .filter((l) => l.accountCode.startsWith('1101'))
          .reduce((s, l) => s + (Number(l.credit) || 0), 0);
        const bankCredit = j.lines
          .filter((l) => l.accountCode.startsWith('1102'))
          .reduce((s, l) => s + (Number(l.credit) || 0), 0);
        payCash += cashCredit;
        payTransfer += bankCredit > 0 ? bankCredit : Math.max(0, (Number(j.totalCredit) || 0) - cashCredit);
      }
    });

    // Supplement receipts with paid ZATCA invoices if not already captured
    zatcaInvoices
      .filter((inv) => matchesWidgetPeriod(extractIsoDate(inv), periodFilter))
      .forEach((inv) => {
        const ref = String(inv?.invoice_number || inv?.id || '').trim();
        if (ref && seenRefs.has(ref)) return;
        const statusStr = String(inv?.status || inv?.payment_status || inv?.zatca_status || '');
        if (/مدفوع|مسدد|PAID|CLEARED|REPORTED/i.test(statusStr)) {
          const amt = Number(inv?.total_amount ?? inv?.total ?? 0) || 0;
          if (amt > 0) {
            recCount += 1;
            const methodStr = String(inv?.payment_method || '');
            if (/نقد|صندوق|CASH/i.test(methodStr)) recCash += amt;
            else recTransfer += amt;
          }
        }
      });

    const periodFinReqs = financialRequests.filter((r) =>
      matchesWidgetPeriod(extractIsoDate(r), periodFilter)
    );
    const quotesCount = periodFinReqs.length;
    const quotesTotal = periodFinReqs.reduce((s, r) => s + (Number(r?.amount) || 0), 0);
    const processedQuotesCount = periodFinReqs.filter((r) =>
      /تم السداد|معتمد|مكتمل/i.test(String(r?.status || ''))
    ).length;

    // Purchase invoices = settled procurement/AP liabilities + paid supplier requests
    const apPurchaseLines = periodJournals
      .flatMap((j) => j.lines)
      .filter((l) => l.accountCode === '210101' || l.accountCode === '210102')
      .reduce((s, l) => s + Math.max(Number(l.credit) || 0, Number(l.debit) || 0), 0);
    const paidFinReqsTotal = periodFinReqs
      .filter((r) => /تم السداد|معتمد/i.test(String(r?.status || '')))
      .reduce((s, r) => s + (Number(r?.amount) || 0), 0);
    const purchaseInvoicesTotal = Math.max(apPurchaseLines, paidFinReqsTotal);

    const periodPos = purchaseOrders.filter((po) =>
      matchesWidgetPeriod(extractIsoDate(po), periodFilter)
    );
    const purchaseOrdersTotal =
      periodPos.length > 0
        ? periodPos.reduce((s, po) => s + (Number(po?.total_amount ?? po?.amount ?? 0) || 0), 0)
        : quotesTotal;

    return {
      sellersCount,
      clientsCount: clients.length,
      collectorsCount,
      payTotal: payCash + payCheque + payTransfer,
      payCash,
      payCheque,
      payTransfer,
      payCount,
      recTotal: recCash + recCheque + recTransfer,
      recCash,
      recCheque,
      recTransfer,
      recCount,
      quotesCount,
      quotesTotal,
      processedQuotesCount,
      purchaseInvoicesTotal,
      purchaseOrdersTotal,
      purchaseOrdersCount: periodPos.length || quotesCount,
    };
  }, [
    salesReps,
    clients,
    vouchers,
    zatcaInvoices,
    financialRequests,
    purchaseOrders,
    activeCompanyId,
    periodFilter,
  ]);

  const fmtSar = (val: number) =>
    `${(Number(val) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ⃁`;

  return (
    <div className="space-y-6 font-sans select-none dir-rtl text-right" style={{ fontFamily: 'var(--font-family-ui)', fontFeatureSettings: '"ss03" 1' }}>
      {/* Top Banner Header */}
      <div className="card-pricing" style={{ padding: '16px 20px', borderRadius: '24px', background: '#ffffff', border: '1px solid #e0e0e0', display: 'flex', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '16px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <div style={{ width: '40px', height: '40px', borderRadius: '12px', background: '#f3f3f3', color: '#141414', border: '1px solid #e0e0e0', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, fontSize: '11px' }}>
            {i18n.t("finance.finCode", "FIN")}
          </div>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <h2 style={{ fontSize: '15px', fontWeight: 700, color: '#141414', margin: 0 }}>لوحة التحكم الهيكلية للنظام المالي والمحاسبي</h2>
              <span className="pill-tag-mint" style={{ fontSize: '10.5px' }}>
                {activeCompany.name}
              </span>
            </div>
            <p style={{ fontSize: '12px', color: '#707070', margin: '2px 0 0 0' }}>الصفحة الرئيسية • متابعة الحركة المالية الحية والأقسام التشغيلية</p>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <span style={{ fontSize: '12px', color: '#707070' }}>الفترة الزمنية:</span>
          <select
            aria-label="الفترة الزمنية"
            value={periodFilter}
            onChange={(e) => setPeriodFilter(e.target.value)}
            className="text-input"
            style={{ height: '36px', minHeight: '36px', borderRadius: '9999px', fontSize: '12px', padding: '0 14px' }}
          >
            <option value="الأيام الأخيرة">الأيام الأخيرة</option>
            <option value="هذا الشهر">هذا الشهر</option>
            <option value="الربع الحالي">الربع الحالي</option>
            <option value="السنة المالية 2026">السنة المالية 2026</option>
          </select>
        </div>
      </div>

      {/* Top 3 Stat Counter Cards — Mobbin 24px Uniform Surface & 30% Squircle Icons */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-5 erp-stagger-grid">
        {/* Card 1: عدد البائعين */}
        <div className="card-pricing" style={{ padding: '22px 24px', borderRadius: '24px', background: '#ffffff', border: '1px solid #e0e0e0', display: 'flex', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <div>
            <span style={{ fontSize: '12.5px', fontWeight: 600, color: '#707070', display: 'block', marginBottom: '6px' }}>عدد البائعين</span>
            <span className="display-sm" style={{ fontSize: '32px', fontWeight: 652, color: '#141414', letterSpacing: '-0.02em', fontVariantNumeric: 'tabular-nums' }}>{metrics.sellersCount}</span>
          </div>
          <div style={{ width: '44px', height: '44px', borderRadius: '30%', background: '#f3f3f3', color: '#141414', border: '1px solid #e0e0e0', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
            <Users className="w-5 h-5" />
          </div>
        </div>

        {/* Card 2: عدد العملاء */}
        <div className="card-pricing" style={{ padding: '22px 24px', borderRadius: '24px', background: '#ffffff', border: '1px solid #e0e0e0', display: 'flex', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <div>
            <span style={{ fontSize: '12.5px', fontWeight: 600, color: '#707070', display: 'block', marginBottom: '6px' }}>عدد العملاء</span>
            <span className="display-sm" style={{ fontSize: '32px', fontWeight: 652, color: '#141414', letterSpacing: '-0.02em', fontVariantNumeric: 'tabular-nums' }}>{metrics.clientsCount}</span>
          </div>
          <div style={{ width: '44px', height: '44px', borderRadius: '30%', background: '#f3f3f3', color: '#141414', border: '1px solid #e0e0e0', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
            <UserCheck className="w-5 h-5" />
          </div>
        </div>

        {/* Card 3: عدد محصلين المبيعات */}
        <div className="card-pricing" style={{ padding: '22px 24px', borderRadius: '24px', background: '#ffffff', border: '1px solid #e0e0e0', display: 'flex', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <div>
            <span style={{ fontSize: '12.5px', fontWeight: 600, color: '#707070', display: 'block', marginBottom: '6px' }}>عدد محصلين المبيعات</span>
            <span className="display-sm" style={{ fontSize: '32px', fontWeight: 652, color: '#141414', letterSpacing: '-0.02em', fontVariantNumeric: 'tabular-nums' }}>{metrics.collectorsCount}</span>
          </div>
          <div style={{ width: '44px', height: '44px', borderRadius: '30%', background: '#f3f3f3', color: '#141414', border: '1px solid #e0e0e0', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
            <CreditCard className="w-5 h-5" />
          </div>
        </div>
      </div>

      {/* Grid Section 1: Financial Movement */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6 erp-stagger-grid">
        {/* Box 1: مدفوعات (Payments) */}
        <div className="card-pricing" style={{ padding: '22px', borderRadius: '16px', background: '#ffffff' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderBottom: '1px solid #e0e0e0', paddingBottom: '12px', marginBottom: '16px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <div style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: '#141414' }} />
              <h3 style={{ fontSize: '14px', fontWeight: 550, color: '#141414', margin: 0 }}>مدفوعات (Payment Summary)</h3>
            </div>
            <span className="pill-tag-shade" style={{ fontSize: '11px' }}>
              {periodFilter}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-3 pt-1">
            <div style={{ background: '#ffffff', padding: '12px', borderRadius: '12px', border: '1px solid #e0e0e0' }}>
              <span style={{ fontSize: '11px', color: '#707070', display: 'block' }}>إجمالي الدفعات</span>
              <span style={{ fontSize: '15px', fontWeight: 550, color: '#141414', marginTop: '2px', display: 'block' }}>{fmtSar(metrics.payTotal)}</span>
            </div>
            <div style={{ background: '#ffffff', padding: '12px', borderRadius: '12px', border: '1px solid #e0e0e0' }}>
              <span style={{ fontSize: '11px', color: '#707070', display: 'block' }}>المدفوعات النقدية</span>
              <span style={{ fontSize: '15px', fontWeight: 550, color: '#141414', marginTop: '2px', display: 'block' }}>{fmtSar(metrics.payCash)}</span>
            </div>
            <div style={{ background: '#ffffff', padding: '12px', borderRadius: '12px', border: '1px solid #e0e0e0' }}>
              <span style={{ fontSize: '11px', color: '#707070', display: 'block' }}>مدفوعات الشيك</span>
              <span style={{ fontSize: '15px', fontWeight: 550, color: '#141414', marginTop: '2px', display: 'block' }}>{fmtSar(metrics.payCheque)}</span>
            </div>
            <div style={{ background: '#ffffff', padding: '12px', borderRadius: '12px', border: '1px solid #e0e0e0' }}>
              <span style={{ fontSize: '11px', color: '#707070', display: 'block' }}>الدفعات المحولة</span>
              <span style={{ fontSize: '15px', fontWeight: 550, color: '#141414', marginTop: '2px', display: 'block' }}>{fmtSar(metrics.payTransfer)}</span>
            </div>
          </div>

          <div style={{ padding: '12px', background: '#ffffff', borderRadius: '12px', textAlign: 'center', fontSize: '12px', color: '#707070', border: '1px dashed #e0e0e0', marginTop: '12px' }}>
            {metrics.payCount > 0
              ? `إجمالي السجلات المعتمدة: ${metrics.payCount} سند وعملية صرف خلال الفترة`
              : 'لا توجد سندات صرف مسجلة في هذه الفترة'}
          </div>
        </div>

        {/* Box 2: ايصالات استلام (Receipt Vouchers) */}
        <div className="card-pricing" style={{ padding: '22px', borderRadius: '16px', background: '#ffffff' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderBottom: '1px solid #e0e0e0', paddingBottom: '12px', marginBottom: '16px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <div style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: '#141414' }} />
              <h3 style={{ fontSize: '14px', fontWeight: 550, color: '#141414', margin: 0 }}>ايصالات استلام (Receipt Vouchers)</h3>
            </div>
            <span className="pill-tag-mint" style={{ fontSize: '11px' }}>
              {periodFilter}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-3 pt-1">
            <div style={{ background: '#ffffff', padding: '12px', borderRadius: '12px', border: '1px solid #e0e0e0' }}>
              <span style={{ fontSize: '11px', color: '#707070', display: 'block' }}>إجمالي الايصالات</span>
              <span style={{ fontSize: '15px', fontWeight: 550, color: '#141414', marginTop: '2px', display: 'block' }}>{fmtSar(metrics.recTotal)}</span>
            </div>
            <div style={{ background: '#ffffff', padding: '12px', borderRadius: '12px', border: '1px solid #e0e0e0' }}>
              <span style={{ fontSize: '11px', color: '#707070', display: 'block' }}>سند استلام نقدي</span>
              <span style={{ fontSize: '15px', fontWeight: 550, color: '#141414', marginTop: '2px', display: 'block' }}>{fmtSar(metrics.recCash)}</span>
            </div>
            <div style={{ background: '#ffffff', padding: '12px', borderRadius: '12px', border: '1px solid #e0e0e0' }}>
              <span style={{ fontSize: '11px', color: '#707070', display: 'block' }}>ايصالات الشيك</span>
              <span style={{ fontSize: '15px', fontWeight: 550, color: '#141414', marginTop: '2px', display: 'block' }}>{fmtSar(metrics.recCheque)}</span>
            </div>
            <div style={{ background: '#ffffff', padding: '12px', borderRadius: '12px', border: '1px solid #e0e0e0' }}>
              <span style={{ fontSize: '11px', color: '#707070', display: 'block' }}>الايصالات المحولة</span>
              <span style={{ fontSize: '15px', fontWeight: 550, color: '#141414', marginTop: '2px', display: 'block' }}>{fmtSar(metrics.recTransfer)}</span>
            </div>
          </div>

          <div style={{ padding: '12px', background: '#ffffff', borderRadius: '12px', textAlign: 'center', fontSize: '12px', color: '#707070', border: '1px dashed #e0e0e0', marginTop: '12px' }}>
            {metrics.recCount > 0
              ? `إجمالي السجلات المعتمدة: ${metrics.recCount} إيصال وسند قبض خلال الفترة`
              : 'لا توجد سندات قبض مسجلة في هذه الفترة'}
          </div>
        </div>
      </div>

      {/* Grid Section 2: Purchasing & Orders */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {/* Box 3: عرض اسعار المشتروات */}
        <div className="card-pricing" style={{ padding: '20px', borderRadius: '16px', background: '#ffffff' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderBottom: '1px solid #e0e0e0', paddingBottom: '10px', marginBottom: '14px' }}>
            <h3 style={{ fontSize: '13px', fontWeight: 550, color: '#141414', margin: 0 }}>عرض اسعار المشتروات</h3>
            <span className="pill-tag-shade" style={{ fontSize: '10.5px' }}>{periodFilter}</span>
          </div>

          <div className="grid grid-cols-2 gap-2 text-xs">
            <div style={{ background: '#ffffff', padding: '10px', borderRadius: '10px', border: '1px solid #e0e0e0' }}>
              <span style={{ fontSize: '10.5px', color: '#707070', display: 'block' }}>عدد عروض الاسعار</span>
              <span style={{ fontWeight: 550, color: '#141414' }}>{metrics.quotesCount}</span>
            </div>
            <div style={{ background: '#ffffff', padding: '10px', borderRadius: '10px', border: '1px solid #e0e0e0' }}>
              <span style={{ fontSize: '10.5px', color: '#707070', display: 'block' }}>إجمالي عروض الاسعار</span>
              <span style={{ fontWeight: 550, color: '#141414' }}>{fmtSar(metrics.quotesTotal)}</span>
            </div>
            <div style={{ background: '#ffffff', padding: '10px', borderRadius: '10px', border: '1px solid #e0e0e0' }}>
              <span style={{ fontSize: '10.5px', color: '#707070', display: 'block' }}>كمية عروض الاسعار</span>
              <span style={{ fontWeight: 550, color: '#141414' }}>{metrics.quotesCount}</span>
            </div>
            <div style={{ background: '#ffffff', padding: '10px', borderRadius: '10px', border: '1px solid #e0e0e0' }}>
              <span style={{ fontSize: '10.5px', color: '#707070', display: 'block' }}>الكمية المعالجة</span>
              <span style={{ fontWeight: 550, color: '#141414' }}>{metrics.processedQuotesCount}</span>
            </div>
          </div>

          <div style={{ padding: '10px', background: '#ffffff', borderRadius: '10px', textAlign: 'center', fontSize: '11px', color: '#707070', marginTop: '12px', border: '1px solid #e0e0e0' }}>
            {metrics.quotesCount > 0 ? `${metrics.quotesCount} طلب ومطالبة شراء مسجلة` : 'لا توجد طلبات مسجلة'}
          </div>
        </div>

        {/* Box 4: فاتورة الشراء */}
        <div className="card-pricing" style={{ padding: '20px', borderRadius: '16px', background: '#ffffff' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderBottom: '1px solid #e0e0e0', paddingBottom: '10px', marginBottom: '14px' }}>
            <h3 style={{ fontSize: '13px', fontWeight: 550, color: '#141414', margin: 0 }}>فاتورة الشراء</h3>
            <span className="pill-tag-shade" style={{ fontSize: '10.5px' }}>{periodFilter}</span>
          </div>

          <div style={{ background: '#ffffff', padding: '16px', borderRadius: '12px', textAlign: 'center', border: '1px solid #e0e0e0' }}>
            <span style={{ fontSize: '11px', color: '#707070', display: 'block' }}>إجمالي قيمة فواتير الشراء</span>
            <span className="display-sm" style={{ fontSize: '24px', fontWeight: 330, color: '#141414', marginTop: '4px', display: 'block' }}>{fmtSar(metrics.purchaseInvoicesTotal)}</span>
          </div>

          <div style={{ padding: '10px', background: '#ffffff', borderRadius: '10px', textAlign: 'center', fontSize: '11px', color: '#707070', marginTop: '12px', border: '1px solid #e0e0e0' }}>
            {metrics.purchaseInvoicesTotal > 0 ? 'مرتبط بحسابات الموردين والوكلاء (210101)' : 'لا توجد فواتير شراء في هذه الفترة'}
          </div>
        </div>

        {/* Box 5: أمر الشراء */}
        <div className="card-pricing" style={{ padding: '20px', borderRadius: '16px', background: '#ffffff' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderBottom: '1px solid #e0e0e0', paddingBottom: '10px', marginBottom: '14px' }}>
            <h3 style={{ fontSize: '13px', fontWeight: 550, color: '#141414', margin: 0 }}>أمر الشراء</h3>
            <span className="pill-tag-mint" style={{ fontSize: '10.5px' }}>{periodFilter}</span>
          </div>

          <div style={{ background: '#ffffff', padding: '16px', borderRadius: '12px', textAlign: 'center', border: '1px solid #e0e0e0' }}>
            <span style={{ fontSize: '11px', color: '#707070', display: 'block' }}>إجمالي أوامر الشراء المعتمدة</span>
            <span className="display-sm" style={{ fontSize: '24px', fontWeight: 330, color: '#141414', marginTop: '4px', display: 'block' }}>{fmtSar(metrics.purchaseOrdersTotal)}</span>
          </div>

          <div style={{ padding: '10px', background: '#ffffff', borderRadius: '10px', textAlign: 'center', fontSize: '11px', color: '#707070', marginTop: '12px', border: '1px solid #e0e0e0' }}>
            {metrics.purchaseOrdersCount > 0 ? `${metrics.purchaseOrdersCount} أمر شراء وتوريد معتمد` : 'لا توجد أوامر شراء في هذه الفترة'}
          </div>
        </div>
      </div>
    </div>
  );
};
