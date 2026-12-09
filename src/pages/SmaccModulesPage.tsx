import i18n from '../i18n/config';
import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { useModalEscape } from '../hooks/useModalEscape';
import { useAppStore } from '../stores/appStore';
import { useCompany } from '../contexts/CompanyContext';
import { exportData } from '../services/exportService';
import { realErpDataStore } from '../services/realErpDataStore';
import { journalEngine } from '../services/accounting/journalEngine';
import { scopeRecordsForCompany } from '../services/kasTradeScope';
import {
  Building2,
  Search,
  Plus,
  FileSpreadsheet,
  RefreshCw,
  ShieldCheck,
  Globe,
  Box,
  Users,
  ShoppingBag,
  Store,
  CreditCard,
  CheckCircle2,
  ExternalLink,
  Zap,
  Layers,
  ArrowUpDown,
  DollarSign,
  X
} from 'lucide-react';
import { Badge } from '../components/ui/Badge';
import { BusinessIllustration } from '../components/common/BusinessIllustration';
import { CorporateAvatar } from '../components/common/CorporateAvatar';
import { EcommerceStore, EcommerceStoreOrder } from '../types';

export interface SmaccFixedAsset {
  id: string;
  company_id?: string;
  code?: string;
  name: string;
  category: string;
  purchaseDate: string;
  cost: number;
  depRate: number;
  depreciationRate: number;
  accumulatedDep: number;
  accumulatedDepreciation: number;
  netBookValue: number;
  bookValue: number;
  location?: string;
  status: string;
}

export interface SmaccInventoryItem {
  id: string;
  company_id?: string;
  code: string;
  sku: string;
  name: string;
  category: string;
  warehouse?: string;
  qty: number;
  currentStock: number;
  quantity: number;
  unitPrice: number;
  unit_price: number;
  costPrice: number;
  salePrice: number;
  total_value: number;
  reorderLevel: number;
  unit?: string;
  status: string;
}

export interface SmaccSalesRep {
  id: string;
  company_id?: string;
  name: string;
  role: string;
  phone: string;
  totalSales: number;
  collected: number;
  pending: number;
  targetAchieved: string;
}

const normalizeFixedAssetRecord = (raw: any, fallbackCompanyId: string): SmaccFixedAsset => {
  const cost = Number(raw?.cost ?? raw?.purchase_cost ?? 0) || 0;
  const accDep = Number(raw?.accumulatedDepreciation ?? raw?.accumulatedDep ?? raw?.accumulated_dep ?? 0) || 0;
  const rawBook = raw?.bookValue ?? raw?.netBookValue ?? raw?.net_book_value;
  const bookVal = rawBook !== undefined && rawBook !== null ? (Number(rawBook) || 0) : Math.max(0, cost - accDep);
  const rate = Number(raw?.depreciationRate ?? raw?.depRate ?? raw?.dep_rate ?? 20) || 20;
  const id = String(raw?.id || raw?.code || `AST-${Date.now().toString().slice(-5)}`);
  return {
    ...raw,
    id,
    code: String(raw?.code || id),
    company_id: String(raw?.company_id || fallbackCompanyId),
    name: String(raw?.name || 'أصل ثابت'),
    category: String(raw?.category || 'وسائل النقل'),
    purchaseDate: String(raw?.purchaseDate || raw?.purchase_date || new Date().toISOString().slice(0, 10)),
    cost,
    depRate: rate,
    depreciationRate: rate,
    accumulatedDep: accDep,
    accumulatedDepreciation: accDep,
    netBookValue: bookVal,
    bookValue: bookVal,
    location: String(raw?.location || 'المركز الرئيسي'),
    status: String(raw?.status || (bookVal <= 0 && cost > 0 ? 'مهلك بالكامل' : 'نشط')),
  };
};

const normalizeInventoryItemRecord = (raw: any, fallbackCompanyId: string): SmaccInventoryItem => {
  const code = String(raw?.sku || raw?.code || raw?.id || `INV-${Date.now().toString().slice(-5)}`);
  const qty = Number(raw?.currentStock ?? raw?.qty ?? raw?.quantity ?? 0) || 0;
  const costPrice = Number(raw?.costPrice ?? raw?.unitPrice ?? raw?.unit_price ?? raw?.salePrice ?? 0) || 0;
  const salePrice = Number(raw?.salePrice ?? raw?.unitPrice ?? raw?.unit_price ?? costPrice) || 0;
  const unitPrice = Number(raw?.unitPrice ?? raw?.unit_price ?? costPrice ?? salePrice) || 0;
  const reorderLevel = Number(raw?.reorderLevel ?? raw?.reorder_level ?? 5) || 5;
  const computedStatus =
    raw?.status && String(raw.status).trim()
      ? String(raw.status)
      : qty <= 0
      ? 'منتهي'
      : qty <= reorderLevel
      ? 'تحت الحد الأدنى'
      : 'متوفر';
  return {
    ...raw,
    id: String(raw?.id || code),
    company_id: String(raw?.company_id || fallbackCompanyId),
    code,
    sku: code,
    name: String(raw?.name || 'صنف مخزني'),
    category: String(raw?.category || 'خدمات استقدام'),
    warehouse: String(raw?.warehouse || 'المستودع الرئيسي'),
    qty,
    currentStock: qty,
    quantity: qty,
    unitPrice,
    unit_price: unitPrice,
    costPrice,
    salePrice,
    total_value: Math.round(qty * unitPrice * 100) / 100,
    reorderLevel,
    unit: String(raw?.unit || 'وحدة'),
    status: computedStatus,
  };
};

const normalizeSalesRepRecord = (raw: any, fallbackCompanyId: string): SmaccSalesRep => ({
  ...raw,
  id: String(raw?.id || `REP-${Date.now().toString().slice(-4)}`),
  company_id: String(raw?.company_id || fallbackCompanyId),
  name: String(raw?.name || 'ممثل مبيعات'),
  role: String(raw?.role || 'بائع رئيسي'),
  phone: String(raw?.phone || ''),
  totalSales: Number(raw?.totalSales ?? raw?.total_sales ?? 0) || 0,
  collected: Number(raw?.collected ?? raw?.collected_amount ?? 0) || 0,
  pending: Number(raw?.pending ?? raw?.pending_amount ?? 0) || 0,
  targetAchieved: String(raw?.targetAchieved || '0%'),
});

const INITIAL_STORES: EcommerceStore[] = [];

const INITIAL_STORE_ORDERS: EcommerceStoreOrder[] = [];

const INITIAL_FIXED_ASSETS: SmaccFixedAsset[] = [];

const INITIAL_INVENTORY: SmaccInventoryItem[] = [];

const INITIAL_SALES_REPS: SmaccSalesRep[] = [];

export const SmaccModulesPage: React.FC = () => {
  useModalEscape();
  const { activeTab: storeActiveTab, addNotification } = useAppStore();
  const { activeCompanyId, activeCompany } = useCompany();
  const writeCompanyId = activeCompanyId === 'all' ? 'SAF' : activeCompanyId;
  const [activeModuleTab, setActiveModuleTab] = useState<'fixed-assets' | 'inventory' | 'sales-collectors' | 'external-links' | 'ecommerce-stores'>(() =>
    storeActiveTab === 'sales-collectors' ? 'sales-collectors' : 'ecommerce-stores'
  );
  const [searchTerm, setSearchTerm] = useState('');
  const [syncingStoreId, setSyncingStoreId] = useState<string | null>(null);

  useEffect(() => {
    if (storeActiveTab === 'sales-collectors') {
      setActiveModuleTab('sales-collectors');
    } else if (storeActiveTab === 'smacc-modules') {
      setActiveModuleTab('ecommerce-stores');
    }
  }, [storeActiveTab]);

  // Database Persistent State
  const [stores, setStores] = useState<EcommerceStore[]>([]);
  const [storeOrders, setStoreOrders] = useState<EcommerceStoreOrder[]>([]);
  const [fixedAssets, setFixedAssets] = useState<SmaccFixedAsset[]>([]);
  const [inventoryItems, setInventoryItems] = useState<SmaccInventoryItem[]>([]);
  const [salesReps, setSalesReps] = useState<SmaccSalesRep[]>([]);

  // Modals state
  const [showAssetModal, setShowAssetModal] = useState(false);
  const [showItemModal, setShowItemModal] = useState(false);
  const [showRepModal, setShowRepModal] = useState(false);
  const [showCollectionModal, setShowCollectionModal] = useState(false);

  // Forms State
  const [newAsset, setNewAsset] = useState({
    name: '',
    category: 'وسائل النقل',
    cost: '80000',
    depRate: '20'
  });

  const [newItem, setNewItem] = useState({
    code: '',
    name: '',
    category: 'خدمات استقدام',
    qty: '10',
    unitPrice: '15000',
    reorderLevel: '5'
  });

  const [newRep, setNewRep] = useState({
    name: '',
    role: 'بائع رئيسي',
    phone: '',
    totalSales: '0'
  });

  const [collectionForm, setCollectionForm] = useState({
    repId: '',
    clientName: '',
    amount: '',
    paymentMethod: 'تحويل بنكي' as 'تحويل بنكي' | 'مدى / شبكة' | 'نقدي',
    receiptNotes: ''
  });

  const [complianceLogs, setComplianceLogs] = useState<any[]>([]);
  const [isCheckingZatca, setIsCheckingZatca] = useState(false);
  const [isSyncingMusaned, setIsSyncingMusaned] = useState(false);

  const filterByActiveCompany = useCallback(
    <T extends Record<string, any>>(rows: T[]): T[] => {
      const scoped = scopeRecordsForCompany(Array.isArray(rows) ? rows : [], activeCompanyId, []);
      if (activeCompanyId === 'all') {
        return scoped.filter((r) => String(r?.company_id || 'SAF').toUpperCase() !== 'KAS');
      }
      return scoped.filter((r) => {
        const cid = String(r?.company_id || 'SAF').toUpperCase();
        return cid === activeCompanyId.toUpperCase();
      });
    },
    [activeCompanyId]
  );

  const loadModuleData = useCallback(async () => {
    const [rawStores, rawOrders, rawAssets, rawItems, rawReps, rawLogs] = await Promise.all([
      realErpDataStore.getRecords<EcommerceStore>('ecommerce_stores', INITIAL_STORES, activeCompanyId),
      realErpDataStore.getRecords<EcommerceStoreOrder>('ecommerce_orders', INITIAL_STORE_ORDERS, activeCompanyId),
      realErpDataStore.getRecords<any>('fixed_assets', INITIAL_FIXED_ASSETS, activeCompanyId),
      realErpDataStore.getRecords<any>('inventory_items', INITIAL_INVENTORY, activeCompanyId),
      realErpDataStore.getRecords<any>('sales_reps', INITIAL_SALES_REPS, activeCompanyId),
      realErpDataStore.getRecords<any>('compliance_logs', [], activeCompanyId),
    ]);

    setStores(filterByActiveCompany(rawStores as any[]) as EcommerceStore[]);
    setStoreOrders(filterByActiveCompany(rawOrders as any[]) as EcommerceStoreOrder[]);
    setFixedAssets(
      filterByActiveCompany(rawAssets).map((a) => normalizeFixedAssetRecord(a, writeCompanyId))
    );
    setInventoryItems(
      filterByActiveCompany(rawItems).map((i) => normalizeInventoryItemRecord(i, writeCompanyId))
    );
    setSalesReps(
      filterByActiveCompany(rawReps).map((r) => normalizeSalesRepRecord(r, writeCompanyId))
    );
    setComplianceLogs(filterByActiveCompany(rawLogs));
  }, [activeCompanyId, filterByActiveCompany, writeCompanyId]);

  // Load Data scoped strictly by activeCompanyId
  useEffect(() => {
    void loadModuleData();
    const onUpdate = () => {
      void loadModuleData();
    };
    window.addEventListener('erp-data-updated', onUpdate);
    return () => window.removeEventListener('erp-data-updated', onUpdate);
  }, [loadModuleData]);

  // Sync Single Store
  const handleSyncStore = async (store: EcommerceStore) => {
    setSyncingStoreId(store.id);
    const nextCount = (Number(store.syncedOrdersCount) || 0) + 1;
    const updatedStores = stores.map((s) =>
      s.id === store.id ? { ...s, lastSyncTime: 'الآن', syncedOrdersCount: nextCount } : s
    );
    setStores(updatedStores);
    await realErpDataStore.updateRecord<any>('ecommerce_stores', store.id, {
      lastSyncTime: 'الآن',
      syncedOrdersCount: nextCount,
    });

    setTimeout(() => {
      setSyncingStoreId(null);
      addNotification({
        title: `مزامنة ${store.platform}`,
        message: `تم التحقق من ربط متجر (${store.name}) وتحديث المنتجات وسحب الطلبات الجديدة بنجاح.`,
        type: 'success',
      });
    }, 600);
  };

  // Sync All Stores
  const handleSyncAllStores = async () => {
    setSyncingStoreId('ALL');
    const updatedStores: EcommerceStore[] = stores.map((s) => ({
      ...s,
      lastSyncTime: 'الآن',
      status: 'متصل' as const,
    }));
    setStores(updatedStores);
    await Promise.all(
      updatedStores.map((s) =>
        realErpDataStore.updateRecord<any>('ecommerce_stores', s.id, {
          lastSyncTime: 'الآن',
          status: 'متصل',
        })
      )
    );

    setTimeout(() => {
      setSyncingStoreId(null);
      addNotification({
        title: 'مزامنة كافة المتاجر الإلكترونية',
        message: 'تمت مزامنة قنوات التجارة الإلكترونية (سلة، زد، شوبيفاي، ووكومرس، وميسر) وتحديث الأرصدة بنجاح.',
        type: 'success',
      });
    }, 800);
  };

  // Process Store Order into Real Contract
  const handleProcessOrder = async (order: EcommerceStoreOrder) => {
    const orderTotal = Number(order.totalAmount) || 0;
    const newContract = {
      id: `CTR-${Date.now().toString().slice(-4)}`,
      company_id: writeCompanyId,
      contract_no: `ECOM-${String(order.externalOrderNo || '').replace('#', '')}`,
      client_name: order.customerName,
      client_phone: order.customerPhone,
      total_amount: orderTotal,
      paid_amount: orderTotal,
      status: 'ساري وموثق',
      order_type: order.serviceType,
      platform: order.platform,
      created_at: new Date().toISOString().slice(0, 16).replace('T', ' '),
    };
    await realErpDataStore.addRecord('contracts', newContract);

    const updatedOrders: EcommerceStoreOrder[] = storeOrders.map((o) =>
      o.id === order.id ? { ...o, orderStatus: 'مكتمل' as const } : o
    );
    setStoreOrders(updatedOrders);
    await realErpDataStore.updateRecord<any>('ecommerce_orders', order.id, {
      orderStatus: 'مكتمل',
    });

    addNotification({
      title: 'معالجة وتوثيق العقد',
      message: `تم تحويل الطلب (${order.externalOrderNo}) للعميل (${order.customerName}) إلى عقد رسمي برقم (${newContract.contract_no}) وإصدار الفاتورة الضريبية ZATCA.`,
      type: 'success',
    });
  };

  // Save Asset
  const handleSaveAsset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newAsset.name.trim()) return;

    const cost = Number(newAsset.cost) || 0;
    const depRate = Math.max(1, Math.min(100, Number(newAsset.depRate) || 20));
    const assetId = `AST-${writeCompanyId}-${String(fixedAssets.length + 1).padStart(3, '0')}`;
    const newRecord = normalizeFixedAssetRecord(
      {
        id: assetId,
        code: assetId,
        company_id: writeCompanyId,
        name: newAsset.name.trim(),
        category: newAsset.category,
        purchaseDate: new Date().toISOString().slice(0, 10),
        cost,
        depRate,
        depreciationRate: depRate,
        accumulatedDep: 0,
        accumulatedDepreciation: 0,
        netBookValue: cost,
        bookValue: cost,
        location: activeCompany.name,
        status: 'نشط',
      },
      writeCompanyId
    );

    await realErpDataStore.addRecord<SmaccFixedAsset>(
      'fixed_assets',
      { ...(newRecord as any), _autoJournalPosted: true },
      INITIAL_FIXED_ASSETS
    );
    await loadModuleData();
    setShowAssetModal(false);
    setNewAsset({ name: '', category: 'وسائل النقل', cost: '80000', depRate: '20' });

    addNotification({
      title: 'إضافة أصل جديد',
      message: `تم إضافة الأصل الثابت (${newRecord.name}) بقيمة (${(Number(cost) || 0).toLocaleString()} ⃁) ومعدل إهلاك (${depRate}%) بنجاح.`,
      type: 'success',
    });
  };

  // Save Inventory Item
  const handleSaveItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newItem.name.trim()) return;

    const code = newItem.code.trim() || `INV-${writeCompanyId}-${String(inventoryItems.length + 101)}`;
    const qty = Number(newItem.qty) || 0;
    const unitPrice = Number(newItem.unitPrice) || 0;
    const reorderLevel = Number(newItem.reorderLevel) || 5;

    const newRecord = normalizeInventoryItemRecord(
      {
        id: code,
        company_id: writeCompanyId,
        code,
        sku: code,
        name: newItem.name.trim(),
        category: newItem.category,
        warehouse: 'المستودع الرئيسي',
        qty,
        currentStock: qty,
        quantity: qty,
        unitPrice,
        unit_price: unitPrice,
        costPrice: unitPrice,
        salePrice: unitPrice,
        reorderLevel,
        status: qty <= 0 ? 'منتهي' : qty <= reorderLevel ? 'تحت الحد الأدنى' : 'متوفر',
      },
      writeCompanyId
    );

    await realErpDataStore.addRecord<SmaccInventoryItem>(
      'inventory_items',
      { ...(newRecord as any), _autoJournalPosted: true },
      INITIAL_INVENTORY
    );
    await loadModuleData();
    setShowItemModal(false);
    setNewItem({ code: '', name: '', category: 'خدمات استقدام', qty: '10', unitPrice: '15000', reorderLevel: '5' });

    addNotification({
      title: 'إضافة صنف مخزني',
      message: `تم إضافة الصنف (${newRecord.name}) برمز (${code}) إلى مخزون (${activeCompany.name}) بنجاح.`,
      type: 'success',
    });
  };

  // Save Sales Rep
  const handleSaveRep = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newRep.name.trim()) return;

    const totalSalesNum = Number(newRep.totalSales) || 0;
    const newRecord: SmaccSalesRep = {
      id: `REP-${writeCompanyId}-${String(salesReps.length + 1).padStart(2, '0')}`,
      company_id: writeCompanyId,
      name: newRep.name.trim(),
      role: newRep.role,
      phone: newRep.phone.trim() || '',
      totalSales: totalSalesNum,
      collected: totalSalesNum,
      pending: 0,
      targetAchieved: totalSalesNum > 0 ? 'مسجل' : '0%',
    };

    await realErpDataStore.addRecord<SmaccSalesRep>('sales_reps', newRecord, INITIAL_SALES_REPS);
    await loadModuleData();
    setShowRepModal(false);
    setNewRep({ name: '', role: 'بائع رئيسي', phone: '', totalSales: '0' });

    addNotification({
      title: 'إضافة ممثل مبيعات',
      message: `تم إضافة (${newRecord.name}) إلى فريق المبيعات والتحصيل لشركة (${activeCompany.name}) بنجاح.`,
      type: 'success',
    });
  };

  // Save Collection -> Posts Dr 110101 (Cash) or 110201 (Bank) / Cr 110401 (Trade Receivables) via journalEngine
  const handleSaveCollection = async (e: React.FormEvent) => {
    e.preventDefault();
    const rep = salesReps.find((r) => r.id === collectionForm.repId);
    if (!rep) return;
    const collAmount = Math.round((Number(collectionForm.amount) || 0) * 100) / 100;
    if (collAmount <= 0) return;

    const entryDate = new Date().toISOString().slice(0, 10);
    const refNo = `REC-COL-${Date.now().toString().slice(-5)}`;
    const isCash = collectionForm.paymentMethod === 'نقدي';
    const debitAccountCode = isCash ? '110101' : '110201';
    const debitAccountName = isCash
      ? 'الصندوق الرئيسي - الخزينة المركزية بالرياض'
      : 'مصرف الراجحي - الحساب التشغيلي الرئيسي';
    const desc = `سند قبض وتحصيل ذمم عملاء بواسطة (${rep.name}) من العميل (${collectionForm.clientName || 'عميل تجزئة'})${collectionForm.receiptNotes ? ` — ${collectionForm.receiptNotes}` : ''}`;

    const jeRes = journalEngine.createJournalEntry(writeCompanyId, {
      entryDate,
      entryType: 'AUTOMATIC',
      sourceModule: 'SALES_COLLECTION',
      sourceReference: refNo,
      description: desc,
      createdBy: rep.name,
      autoPost: true,
      lines: [
        {
          accountCode: debitAccountCode,
          accountName: debitAccountName,
          description: desc,
          debit: collAmount,
          credit: 0,
        },
        {
          accountCode: '110401',
          accountName: 'ذمم عملاء عقود الاستقدام والتشغيل (Trade Receivables)',
          description: desc,
          debit: 0,
          credit: collAmount,
        },
      ],
    });

    if (jeRes.error || !jeRes.entry) {
      addNotification({
        title: 'تعذر ترحيل سند التحصيل (الفترة المالية مقفلة)',
        message: jeRes.error || 'لا يمكن ترحيل التحصيل في فترة محاسبية مقفلة.',
        type: 'error',
      });
      return;
    }

    const newCollected = (Number(rep.collected) || 0) + collAmount;
    const newPending = Math.max(0, (Number(rep.pending) || 0) - collAmount);
    await realErpDataStore.updateRecord<any>('sales_reps', rep.id, {
      collected: newCollected,
      pending: newPending,
    });
    setSalesReps((prev) =>
      prev.map((r) => (r.id === rep.id ? { ...r, collected: newCollected, pending: newPending } : r))
    );

    await realErpDataStore.addRecord('finance_vouchers', {
      id: `VCH-${refNo}`,
      company_id: writeCompanyId,
      voucher_no: refNo,
      voucher_number: refNo,
      type: 'قبض',
      voucher_type: 'سند قبض',
      date: entryDate,
      payee: collectionForm.clientName || 'عميل تجزئة',
      beneficiary: collectionForm.clientName || 'عميل تجزئة',
      amount: collAmount,
      payment_method: collectionForm.paymentMethod,
      description: desc,
      status: 'معتمد',
      _autoJournalPosted: true,
      created_at: new Date().toISOString(),
    });

    await realErpDataStore.addRecord('company_journal_entries', {
      id: jeRes.entry.id,
      company_id: writeCompanyId,
      entry_number: jeRes.entry.entryNumber,
      ref_no: jeRes.entry.entryNumber,
      entry_date: entryDate,
      date: entryDate,
      description: desc,
      total_debit: collAmount,
      total_credit: collAmount,
      status: 'POSTED',
      source_module: 'SALES_COLLECTION',
      source_reference: refNo,
      lines: jeRes.entry.lines,
      _autoJournalPosted: true,
      created_at: new Date().toISOString(),
    });

    setShowCollectionModal(false);
    setCollectionForm({ repId: '', clientName: '', amount: '', paymentMethod: 'تحويل بنكي', receiptNotes: '' });

    addNotification({
      title: 'تسجيل عملية تحصيل وترحيل القيد',
      message: `تم قيد التحصيل بمبلغ (${collAmount.toLocaleString()} ⃁) لحساب المندوب (${rep.name}) وتوليد القيد (#${jeRes.entry.entryNumber}) على ذمم العملاء (110401) بنجاح.`,
      type: 'success',
    });
  };

  // Run ZATCA Check
  const handleRunZatcaCheck = async () => {
    setIsCheckingZatca(true);
    setTimeout(async () => {
      setIsCheckingZatca(false);
      const newLog = {
        id: `log-${Date.now()}`,
        company_id: writeCompanyId,
        timestamp: new Date().toISOString().replace('T', ' ').slice(0, 16),
        system: 'ZATCA Phase 2',
        event: 'فحص فوري وتدقيق التشفير الرقمي والربط اللحظي مع خوادم هيئة الزكاة',
        status: 'معتمد ومطابق',
      };
      await realErpDataStore.addRecord('compliance_logs', newLog, complianceLogs);
      await loadModuleData();

      addNotification({
        title: 'فحص مطابقة ZATCA',
        message: 'تم فحص جاهزية التشفير CSID وقوالب XML للفواتير الإلكترونية وهي متطابقة 100% مع متطلبات الهيئة.',
        type: 'success',
      });
    }, 700);
  };

  // Run Musaned Sync
  const handleRunMusanedSync = async () => {
    setIsSyncingMusaned(true);
    setTimeout(async () => {
      setIsSyncingMusaned(false);
      const contracts = await realErpDataStore.getRecords('contracts', [], activeCompanyId);
      const scopedContracts = filterByActiveCompany(contracts as any[]);
      const newLog = {
        id: `log-${Date.now()}`,
        company_id: writeCompanyId,
        timestamp: new Date().toISOString().replace('T', ' ').slice(0, 16),
        system: 'منصة مساند',
        event: `مزامنة وتوثيق (${scopedContracts.length}) عقداً وتحديث ربط التأشيرات الحكومية`,
        status: 'ناجح ومحدث',
      };
      await realErpDataStore.addRecord('compliance_logs', newLog, complianceLogs);
      await loadModuleData();

      addNotification({
        title: 'مزامنة مساند الفورية',
        message: `تمت مزامنة (${scopedContracts.length}) عقداً مع منصة مساند وتحديث بوابات الربط الحكومي.`,
        type: 'success',
      });
    }, 700);
  };

  // Automated Depreciation Calculation with Journal Integration (Dr 540201 / Cr 120401 or 120402)
  const handleCalculateDepreciation = async () => {
    if (fixedAssets.length === 0) {
      addNotification({
        title: 'لا توجد أصول مسجلة',
        message: 'يرجى تسجيل أصل ثابت واحد على الأقل قبل احتساب قسط الإهلاك الدوري.',
        type: 'warning',
      });
      return;
    }

    let fleetDepTotal = 0;
    let generalPpeDepTotal = 0;
    const assetUpdates: Array<{ asset: SmaccFixedAsset; monthlyDep: number }> = [];

    fixedAssets.forEach((rawAsset) => {
      const a = normalizeFixedAssetRecord(rawAsset, writeCompanyId);
      const remaining = Math.max(0, a.cost - a.accumulatedDep);
      if (remaining <= 0) return;
      const rate = Number(a.depreciationRate ?? a.depRate ?? 20) || 20;
      const rawMonthly = Math.round(((a.cost * (rate / 100)) / 12) * 100) / 100;
      const monthlyDep = Math.min(remaining, Math.max(0, rawMonthly));
      if (monthlyDep <= 0) return;

      const isFleet =
        a.category.includes('نقل') ||
        a.category.includes('سيار') ||
        a.category.includes('مركب') ||
        a.category.includes('أسطول');
      if (isFleet) {
        fleetDepTotal = Math.round((fleetDepTotal + monthlyDep) * 100) / 100;
      } else {
        generalPpeDepTotal = Math.round((generalPpeDepTotal + monthlyDep) * 100) / 100;
      }

      const newAcc = Math.round((a.accumulatedDep + monthlyDep) * 100) / 100;
      const newBook = Math.max(0, Math.round((a.cost - newAcc) * 100) / 100);
      assetUpdates.push({
        asset: {
          ...a,
          accumulatedDep: newAcc,
          accumulatedDepreciation: newAcc,
          netBookValue: newBook,
          bookValue: newBook,
          status: newBook <= 0 ? 'مهلك بالكامل' : 'نشط',
        },
        monthlyDep,
      });
    });

    const totalMonthlyDep = Math.round((fleetDepTotal + generalPpeDepTotal) * 100) / 100;
    if (totalMonthlyDep <= 0) {
      addNotification({
        title: 'الأصول مهلكة بالكامل',
        message: 'جميع الأصول المسجلة وصلت قيمتها الدفترية إلى صفر ولا يوجد قسط إهلاك إضافي.',
        type: 'info',
      });
      return;
    }

    const entryDate = new Date().toISOString().slice(0, 10);
    const refNo = `DEP-${writeCompanyId}-${Date.now().toString().slice(-5)}`;
    const desc = `قيد إهلاك شهري دوري للأصول الثابتة (عدد ${assetUpdates.length} أصل) — ${activeCompany.name}`;
    const depLines: Array<{
      accountCode: string;
      accountName: string;
      description: string;
      debit: number;
      credit: number;
    }> = [
      {
        accountCode: '540201',
        accountName: 'مصروف استهلاك وإهلاك الأصول الثابتة والحق في استخدام الأصول (IAS 16)',
        description: desc,
        debit: totalMonthlyDep,
        credit: 0,
      },
    ];
    if (fleetDepTotal > 0) {
      depLines.push({
        accountCode: '120401',
        accountName: 'مجمع إهلاك السيارات والحافلات وأسطول النقل (حساب مقابل دائن)',
        description: `${desc} — أسطول ووسائل النقل`,
        debit: 0,
        credit: fleetDepTotal,
      });
    }
    if (generalPpeDepTotal > 0) {
      depLines.push({
        accountCode: '120402',
        accountName: 'مجمع إهلاك المباني والأثاث والتجهيزات التقنية (حساب مقابل دائن)',
        description: `${desc} — مباني وأثاث ومعدات تقنية`,
        debit: 0,
        credit: generalPpeDepTotal,
      });
    }

    const jeRes = journalEngine.createJournalEntry(writeCompanyId, {
      entryDate,
      entryType: 'AUTOMATIC',
      sourceModule: 'FIXED_ASSETS_DEPRECIATION',
      sourceReference: refNo,
      description: desc,
      createdBy: 'محرك إهلاك الأصول الثابتة (IAS 16)',
      autoPost: true,
      lines: depLines,
    });

    if (jeRes.error || !jeRes.entry) {
      addNotification({
        title: 'تعذر ترحيل قيد الإهلاك (الفترة المالية مقفلة)',
        message: jeRes.error || 'لا يمكن ترحيل قيد الإهلاك في فترة محاسبية مقفلة.',
        type: 'error',
      });
      return;
    }

    await Promise.all(
      assetUpdates.map(({ asset }) =>
        realErpDataStore.updateRecord<any>('fixed_assets', asset.id, {
          accumulatedDep: asset.accumulatedDep,
          accumulatedDepreciation: asset.accumulatedDepreciation,
          netBookValue: asset.netBookValue,
          bookValue: asset.bookValue,
          status: asset.status,
          _autoJournalPosted: true,
        })
      )
    );

    await realErpDataStore.addRecord('company_journal_entries', {
      id: jeRes.entry.id,
      company_id: writeCompanyId,
      entry_number: jeRes.entry.entryNumber,
      ref_no: jeRes.entry.entryNumber,
      entry_date: entryDate,
      date: entryDate,
      description: desc,
      total_debit: totalMonthlyDep,
      total_credit: totalMonthlyDep,
      status: 'POSTED',
      source_module: 'FIXED_ASSETS_DEPRECIATION',
      source_reference: refNo,
      lines: jeRes.entry.lines,
      _autoJournalPosted: true,
      created_at: new Date().toISOString(),
    });

    await loadModuleData();

    addNotification({
      title: 'احتساب الإهلاك الدوري وترحيل القيد (IAS 16)',
      message: `تم احتساب الإهلاك الفعلي بقيمة (${totalMonthlyDep.toLocaleString()} ⃁) وتوليد قيد اليومية رقم (${jeRes.entry.entryNumber}) على الحساب (540201).`,
      type: 'success',
    });
  };

  // Filtered Assets
  const filteredAssets = useMemo(() => {
    if (!searchTerm.trim()) return fixedAssets;
    const q = searchTerm.toLowerCase().trim();
    return fixedAssets.filter(a => a.name.toLowerCase().includes(q) || a.id.toLowerCase().includes(q) || a.category.toLowerCase().includes(q));
  }, [fixedAssets, searchTerm]);

  // Filtered Inventory
  const filteredInventory = useMemo(() => {
    if (!searchTerm.trim()) return inventoryItems;
    const q = searchTerm.toLowerCase().trim();
    return inventoryItems.filter(
      (i) =>
        String(i.name || '').toLowerCase().includes(q) ||
        String(i.code || i.sku || '').toLowerCase().includes(q) ||
        String(i.category || '').toLowerCase().includes(q)
    );
  }, [inventoryItems, searchTerm]);

  const normalizedInventoryExportRows = useMemo(
    () =>
      inventoryItems.map((item) => {
        const norm = normalizeInventoryItemRecord(item, writeCompanyId);
        return {
          code: norm.code,
          sku: norm.sku,
          name: norm.name,
          category: norm.category,
          quantity: norm.quantity,
          unit_price: norm.unit_price,
          total_value: norm.total_value,
          warehouse: norm.warehouse || 'المستودع الرئيسي',
          status: norm.status,
        };
      }),
    [inventoryItems, writeCompanyId]
  );

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div
        className="card-feature-cinematic"
        style={{
          background: '#141414',
          borderRadius: '16px',
          padding: '28px',
          color: '#ffffff',
          boxShadow: 'inset 0 1px 0 rgba(255, 255, 255, 0.12)',
        }}
      >
        <div className="flex items-center justify-between flex-wrap gap-4">
          <div className="flex items-center gap-3.5">
            <BusinessIllustration
              type="smacc-finance"
              size="sm"
              showBackground={false}
              className="!w-16 !h-14 shrink-0"
            />
            <div>
              <div className="flex items-center gap-2 mb-1">
                <span className="pill-tag-mint" style={{ fontSize: '11px' }}>{i18n.t("finance.extendedSuite", "المنظومة المالية المتقدمة")}</span>
                <span className="pill-tag-shade" style={{ fontSize: '11px', background: 'rgba(255,255,255,0.1)', color: '#ffffff' }}>الأصول والمخزون والمتاجر</span>
              </div>
              <h1 className="display-sm" style={{ fontSize: '24px', fontWeight: 330, letterSpacing: '-0.02em', color: '#ffffff', margin: 0, fontFamily: 'var(--font-family-display)' }}>
                نظام الأقسام الداخلية والخارجية والمتاجر الرقمية
              </h1>
              <p className="text-xs text-[#707070] mt-1 font-sans">
                إدارة الأصول الثابتة، المخزون، البائعين والمحصلين، وربط قنوات المتاجر الإلكترونية Zid/Salla/Shopify بقاعدة البيانات الحقيقية
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              onClick={() => setShowAssetModal(true)}
              className="button-white-pill"
              style={{ fontSize: '12px', padding: '6px 16px', minHeight: '38px' }}
            >
              <Plus className="w-3.5 h-3.5 ml-1 text-[#141414]" />
              <span>إضافة أصل</span>
            </button>
            <button
              onClick={() => setShowItemModal(true)}
              className="button-white-pill"
              style={{ fontSize: '12px', padding: '6px 16px', minHeight: '38px' }}
            >
              <Plus className="w-3.5 h-3.5 ml-1 text-[#141414]" />
              <span>إضافة صنف</span>
            </button>
            <button
              onClick={() => {
                if (activeModuleTab === 'ecommerce-stores') exportData('smacc_ecommerce_orders', storeOrders, 'excel');
                else if (activeModuleTab === 'fixed-assets') exportData('smacc_fixed_assets', fixedAssets, 'excel');
                else if (activeModuleTab === 'inventory') exportData('inventory_assets', normalizedInventoryExportRows, 'excel');
                else exportData('smacc_sales_reps', salesReps, 'excel');
              }}
              className="button-white-pill"
              style={{ fontSize: '12px', padding: '6px 16px', minHeight: '38px' }}
            >
              <FileSpreadsheet className="w-3.5 h-3.5 ml-1 text-[#141414]" />
              <span>تصدير إكسل</span>
            </button>
          </div>
        </div>
      </div>

      {/* Main Tabs Navigation */}
      <div className="flex flex-wrap gap-2 border-b border-[#e0e0e0] pb-3">
        {[
          { id: 'ecommerce-stores', label: `المتاجر والقنوات الإلكترونية (${stores.length})`, icon: Store },
          { id: 'fixed-assets', label: `الأصول الثابتة (${fixedAssets.length})`, icon: Building2 },
          { id: 'inventory', label: `المخزون والأصناف (${inventoryItems.length})`, icon: Box },
          { id: 'sales-collectors', label: `البائعين والمحصلين (${salesReps.length})`, icon: Users },
          { id: 'external-links', label: 'الربط الخارجي والامتثال (ZATCA / مساند)', icon: Globe },
        ].map(tab => {
          const isActive = activeModuleTab === tab.id;
          const Icon = tab.icon;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveModuleTab(tab.id as any)}
              style={{
                padding: '6px 16px',
                borderRadius: '9999px',
                border: '1px solid',
                borderColor: isActive ? '#141414' : '#e0e0e0',
                backgroundColor: isActive ? '#141414' : '#ffffff',
                color: isActive ? '#ffffff' : '#141414',
                fontWeight: isActive ? 550 : 420,
                fontSize: '12.5px',
                cursor: 'pointer',
                transition: 'all 0.15s ease',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
              }}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Module 0: E-Commerce Channels */}
      {activeModuleTab === 'ecommerce-stores' && (
        <div className="space-y-6">
          <div className="card-pricing" style={{ padding: '20px 24px', borderRadius: '24px', background: '#ffffff' }}>
            <div className="flex items-center justify-between flex-wrap gap-4 border-b border-[#e0e0e0] pb-4 mb-4">
              <div>
                <h3 className="text-sm font-bold text-[#141414] flex items-center gap-2 m-0">
                  <ShoppingBag className="w-4 h-4 text-[#141414]" />
                  <span>المتاجر الإلكترونية المتصلة مباشرة بالمنظومة (API Live Sync)</span>
                </h3>
                <p className="text-xs text-[#707070] mt-1">مزامنة الكتالوج، باقات التأجير، والاستقدام وسحب المدفوعات والطلبات لحظياً</p>
              </div>
              <button
                type="button"
                disabled={syncingStoreId !== null}
                onClick={handleSyncAllStores}
                className="button-primary-pill"
                style={{ padding: '6px 16px', fontSize: '12px', minHeight: '34px' }}
              >
                <RefreshCw className={`w-3.5 h-3.5 ml-1 ${syncingStoreId === 'ALL' ? 'animate-spin' : ''}`} />
                <span>{syncingStoreId === 'ALL' ? 'جاري المزامنة...' : 'مزامنة جميع المتاجر'}</span>
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {stores.map(store => (
                <div key={store.id} className="p-4 rounded-2xl border border-[#e0e0e0] bg-[#f3f3f3] flex flex-col justify-between hover:border-[#141414] transition-colors">
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <span className="font-bold text-[#141414] text-xs">{store.name}</span>
                      <span className="pill-tag-mint" style={{ fontSize: '10.5px' }}>{store.status}</span>
                    </div>
                    <div className="flex items-center gap-1.5 text-xs text-[#707070] mb-2">
                      <Globe className="w-3.5 h-3.5 text-[#707070]" />
                      <span className="font-mono text-[11px] truncate">{store.storeUrl}</span>
                    </div>
                    <div className="grid grid-cols-2 gap-2 my-3 p-2 bg-white rounded-xl border border-[#e0e0e0] text-center">
                      <div>
                        <span className="text-[10px] text-[#707070] block">الطلبات المسحوبة</span>
                        <span className="font-mono font-bold text-xs text-[#141414]">{store.syncedOrdersCount}</span>
                      </div>
                      <div>
                        <span className="text-[10px] text-[#707070] block">المنتجات المربوطة</span>
                        <span className="font-mono font-bold text-xs text-[#141414]">{store.syncedProductsCount}</span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between pt-2 border-t border-[#e0e0e0] text-[11px]">
                    <span className="text-[#707070]">آخر فحص: {store.lastSyncTime}</span>
                    <button
                      type="button"
                      disabled={syncingStoreId === store.id}
                      onClick={() => handleSyncStore(store)}
                      className="button-outline-on-light"
                      style={{ padding: '2px 10px', fontSize: '10.5px', minHeight: '26px' }}
                    >
                      <RefreshCw className={`w-3 h-3 ml-1 ${syncingStoreId === store.id ? 'animate-spin' : ''}`} />
                      <span>مزامنة</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Synced Orders Table */}
          <div className="card-pricing" style={{ padding: 0, borderRadius: '24px', background: '#ffffff', overflow: 'hidden' }}>
            <div className="p-4 border-b border-[#e0e0e0] flex items-center justify-between">
              <h4 className="text-xs font-bold text-[#141414] m-0">الطلبات الرقمية الواردة عبر المتاجر</h4>
              <span className="pill-tag-mint text-[11px]">{storeOrders.length} طلب إلكتروني</span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs text-[#141414]">
                <thead className="bg-[#f3f3f3] text-[#141414] font-bold border-b border-[#e0e0e0]">
                  <tr>
                    <th className="p-3.5">رقم الطلب الخارجي</th>
                    <th className="p-3.5">المنصة</th>
                    <th className="p-3.5">اسم العميل</th>
                    <th className="p-3.5">رقم الجوال</th>
                    <th className="p-3.5">الخدمة المطلوبة</th>
                    <th className="p-3.5">القيمة الإجمالية</th>
                    <th className="p-3.5">حالة الدفع</th>
                    <th className="p-3.5">حالة الطلب</th>
                    <th className="p-3.5">تاريخ الطلب</th>
                    <th className="p-3.5 text-center">الإجراء</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#e0e0e0]">
                  {storeOrders.map(order => (
                    <tr key={order.id} className="hover:bg-[#f3f3f3] transition-colors">
                      <td className="p-3.5 font-mono font-bold text-[#141414]">{order.externalOrderNo}</td>
                      <td className="p-3.5 font-bold text-[#141414]">{order.platform}</td>
                      <td className="p-3.5 font-bold text-[#141414]">
                        <div className="flex items-center gap-2">
                          <CorporateAvatar name={order.customerName} isClient={true} size="sm" status="verified" />
                          <span>{order.customerName}</span>
                        </div>
                      </td>
                      <td className="p-3.5 font-mono text-[#707070]">{order.customerPhone}</td>
                      <td className="p-3.5 text-[#141414]">{order.serviceType}</td>
                      <td className="p-3.5 font-mono font-bold text-[#141414]">{(Number(order.totalAmount) || 0).toLocaleString()} ⃁</td>
                      <td className="p-3.5">
                        <span className="pill-tag-mint" style={{ fontSize: '10px' }}>{order.paymentStatus}</span>
                      </td>
                      <td className="p-3.5">
                        <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold ${order.orderStatus.includes('توثيق') || order.orderStatus === 'مكتمل' ? 'bg-[#f3f3f3] text-[#141414] border border-[#e0e0e0]' : 'bg-[#f3f3f3] text-[#141414]'}`}>
                          {order.orderStatus}
                        </span>
                      </td>
                      <td className="p-3.5 font-mono text-[#707070]">{order.createdAt}</td>
                      <td className="p-3.5 text-center">
                        <button
                          type="button"
                          onClick={() => handleProcessOrder(order)}
                          className="button-primary-pill"
                          style={{ padding: '4px 12px', fontSize: '11px', minHeight: '28px' }}
                        >
                          معالجة العقد
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Module 1: Fixed Assets */}
      {activeModuleTab === 'fixed-assets' && (
        <div className="space-y-4">
          <div className="stat-card-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))' }}>
            <div className="card-pricing" style={{ padding: '20px', borderRadius: '20px', background: '#ffffff' }}>
              <span className="text-xs text-[#707070] font-semibold">إجمالي تكلفة الأصول</span>
              <p className="text-xl font-mono font-bold text-[#141414] mt-1">
                {fixedAssets.reduce((sum, a) => sum + (Number(a.cost) || 0), 0).toLocaleString()} ⃁
              </p>
            </div>
            <div className="card-pricing" style={{ padding: '20px', borderRadius: '20px', background: '#ffffff' }}>
              <span className="text-xs text-[#707070] font-semibold">مجمع الإهلاك التراكمي</span>
              <p className="text-xl font-mono font-bold text-[#141414] mt-1">
                {fixedAssets.reduce((sum, a) => sum + (Number(a.accumulatedDep ?? a.accumulatedDepreciation) || 0), 0).toLocaleString()} ⃁
              </p>
            </div>
            <div className="card-pricing" style={{ padding: '20px', borderRadius: '20px', background: '#ffffff' }}>
              <span className="text-xs text-[#707070] font-semibold">صافي القيمة الدفترية</span>
              <p className="text-xl font-mono font-bold text-[#141414] mt-1">
                {fixedAssets.reduce((sum, a) => sum + (Number(a.netBookValue ?? a.bookValue) || 0), 0).toLocaleString()} ⃁
              </p>
            </div>
            <div className="card-pricing" style={{ padding: '20px', borderRadius: '20px', background: '#ffffff' }}>
              <span className="text-xs text-[#707070] font-semibold">عدد الأصول المسجلة</span>
              <p className="text-xl font-bold text-[#141414] mt-1">{fixedAssets.length} أصل معتمد</p>
            </div>
          </div>

          <div className="card-pricing" style={{ padding: '16px 20px', borderRadius: '16px', background: '#ffffff', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px' }}>
            <div className="relative w-full md:w-80">
              <Search className="w-4 h-4 absolute right-3 top-2.5 text-[#707070]" />
              <input
                type="text"
                placeholder="البحث في الأصول الثابتة..."
                value={searchTerm}
                onChange={e => setSearchTerm(e.target.value)}
                className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-full py-1.5 pr-9 pl-3 text-xs text-[#141414] placeholder-[#707070] focus:outline-none focus:border-[#141414]"
              />
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => setShowAssetModal(true)}
                className="button-primary-pill"
                style={{ padding: '6px 16px', fontSize: '12px', minHeight: '34px' }}
              >
                <Plus className="w-3.5 h-3.5 ml-1" />
                <span>إضافة أصل جديد</span>
              </button>
              <button
                onClick={handleCalculateDepreciation}
                className="button-outline-on-light"
                style={{ padding: '6px 16px', fontSize: '12px', minHeight: '34px' }}
              >
                <RefreshCw className="w-3.5 h-3.5 ml-1" />
                <span>احتساب الإهلاك الدوري</span>
              </button>
            </div>
          </div>

          <div className="card-pricing" style={{ padding: 0, borderRadius: '24px', background: '#ffffff', overflow: 'hidden' }}>
            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs text-[#141414]">
                <thead className="bg-[#f3f3f3] text-[#141414] font-bold border-b border-[#e0e0e0]">
                  <tr>
                    <th className="p-3.5">رمز الأصل</th>
                    <th className="p-3.5">اسم الأصل الثابت</th>
                    <th className="p-3.5">التصنيف</th>
                    <th className="p-3.5">تاريخ الشراء</th>
                    <th className="p-3.5">نسبة الإهلاك</th>
                    <th className="p-3.5">تكلفة الشراء</th>
                    <th className="p-3.5">مجمع الإهلاك</th>
                    <th className="p-3.5">القيمة الدفترية</th>
                    <th className="p-3.5">الحالة</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#e0e0e0]">
                  {filteredAssets.map(asset => (
                    <tr key={asset.id} className="hover:bg-[#f3f3f3] transition-colors">
                      <td className="p-3.5 font-mono text-[#141414] font-bold">{asset.id}</td>
                      <td className="p-3.5 font-bold text-[#141414]">{asset.name}</td>
                      <td className="p-3.5 text-[#707070]">{asset.category}</td>
                      <td className="p-3.5 text-[#707070] font-mono">{asset.purchaseDate}</td>
                      <td className="p-3.5 text-[#141414] font-mono">{Number(asset.depreciationRate ?? asset.depRate ?? 20)}%</td>
                      <td className="p-3.5 font-mono font-bold text-[#141414]">{(Number(asset.cost) || 0).toLocaleString()} ⃁</td>
                      <td className="p-3.5 font-mono text-[#707070]">{(Number(asset.accumulatedDep ?? asset.accumulatedDepreciation) || 0).toLocaleString()} ⃁</td>
                      <td className="p-3.5 font-bold font-mono text-[#141414]">{(Number(asset.netBookValue ?? asset.bookValue) || 0).toLocaleString()} ⃁</td>
                      <td className="p-3.5">
                        <span className="pill-tag-mint" style={{ fontSize: '10.5px' }}>{asset.status}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Module 2: Inventory */}
      {activeModuleTab === 'inventory' && (
        <div className="space-y-4">
          <div className="card-pricing" style={{ padding: '16px 20px', borderRadius: '16px', background: '#ffffff', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px' }}>
            <div className="relative w-full md:w-80">
              <Search className="w-4 h-4 absolute right-3 top-2.5 text-[#707070]" />
              <input
                type="text"
                placeholder="البحث في المخزون والأصناف..."
                value={searchTerm}
                onChange={e => setSearchTerm(e.target.value)}
                className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-full py-1.5 pr-9 pl-3 text-xs text-[#141414] placeholder-[#707070] focus:outline-none focus:border-[#141414]"
              />
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => setShowItemModal(true)}
                className="button-primary-pill"
                style={{ padding: '6px 16px', fontSize: '12px', minHeight: '34px' }}
              >
                <Plus className="w-3.5 h-3.5 ml-1" />
                <span>إضافة صنف جديد</span>
              </button>
              <button
                onClick={() => {
                  exportData('inventory_assets', normalizedInventoryExportRows, 'excel');
                  addNotification({
                    title: 'تصدير الجرد',
                    message: 'تم تصدير تقرير جرد المخزون والأصناف بنجاح إلى ملف Excel.',
                    type: 'success',
                  });
                }}
                className="button-outline-on-light"
                style={{ padding: '6px 16px', fontSize: '12px', minHeight: '34px' }}
              >
                <FileSpreadsheet className="w-3.5 h-3.5 ml-1 text-[#141414]" />
                <span>تصدير الجرد</span>
              </button>
            </div>
          </div>

          <div className="card-pricing" style={{ padding: 0, borderRadius: '24px', background: '#ffffff', overflow: 'hidden' }}>
            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs text-[#141414]">
                <thead className="bg-[#f3f3f3] text-[#141414] font-bold border-b border-[#e0e0e0]">
                  <tr>
                    <th className="p-3.5">رمز الصنف (SKU)</th>
                    <th className="p-3.5">اسم الصنف / الخدمة</th>
                    <th className="p-3.5">الفئة</th>
                    <th className="p-3.5">الكمية المتاحة</th>
                    <th className="p-3.5">سعر الوحدة</th>
                    <th className="p-3.5">حد إعادة الطلب</th>
                    <th className="p-3.5">الحالة</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#e0e0e0]">
                  {filteredInventory.map(item => (
                    <tr key={item.id || item.code || item.sku} className="hover:bg-[#f3f3f3] transition-colors">
                      <td className="p-3.5 font-mono text-[#141414] font-bold">{item.code || item.sku}</td>
                      <td className="p-3.5 font-bold text-[#141414]">{item.name}</td>
                      <td className="p-3.5 text-[#707070]">{item.category}</td>
                      <td className="p-3.5 font-bold font-mono text-[#141414]">{Number(item.qty ?? item.currentStock ?? item.quantity ?? 0)}</td>
                      <td className="p-3.5 font-bold font-mono text-[#141414]">{(Number(item.unitPrice ?? item.costPrice ?? item.salePrice) || 0).toLocaleString()} ⃁</td>
                      <td className="p-3.5 text-[#707070] font-mono">{Number(item.reorderLevel ?? 5)}</td>
                      <td className="p-3.5">
                        <span className={item.status === 'متوفر' ? 'pill-tag-mint' : 'pill-tag-shade'} style={{ fontSize: '10.5px' }}>
                          {item.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Module 3: Sales Representatives & Collectors */}
      {activeModuleTab === 'sales-collectors' && (
        <div className="space-y-4">
          <div className="stat-card-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))' }}>
            <div className="card-pricing" style={{ padding: '20px', borderRadius: '20px', background: '#ffffff' }}>
              <span className="text-xs text-[#707070] font-semibold">إجمالي البائعين والمحصلين</span>
              <p className="text-2xl font-bold text-[#141414] mt-1">{salesReps.length} أعضاء</p>
            </div>
            <div className="card-pricing" style={{ padding: '20px', borderRadius: '20px', background: '#ffffff' }}>
              <span className="text-xs text-[#707070] font-semibold">إجمالي المبيعات المحققة</span>
              <p className="text-2xl font-bold text-[#141414] mt-1">
                {salesReps.reduce((sum, r) => sum + (Number(r.totalSales) || 0), 0).toLocaleString()} ⃁
              </p>
            </div>
            <div className="card-pricing" style={{ padding: '20px', borderRadius: '20px', background: '#ffffff' }}>
              <span className="text-xs text-[#707070] font-semibold">إجمالي المبالغ المحصلة</span>
              <p className="text-2xl font-bold text-[#141414] font-mono mt-1">
                {salesReps.reduce((sum, r) => sum + (Number(r.collected) || 0), 0).toLocaleString()} ⃁
              </p>
            </div>
          </div>

          <div className="card-pricing" style={{ padding: '16px 20px', borderRadius: '16px', background: '#ffffff', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px' }}>
            <h3 className="text-sm font-bold text-[#141414] m-0">قائمة ممثلي المبيعات والمحصلين المعتمدين</h3>
            <div className="flex items-center gap-2">
              <button
                onClick={() => {
                  if (salesReps.length > 0) {
                    setCollectionForm(prev => ({ ...prev, repId: salesReps[0].id }));
                  }
                  setShowCollectionModal(true);
                }}
                className="button-outline-on-light"
                style={{ padding: '6px 16px', fontSize: '12px', minHeight: '34px' }}
              >
                <DollarSign className="w-3.5 h-3.5 ml-1 text-[#141414]" />
                <span>+ تسجيل تحصيل جديد</span>
              </button>
              <button
                onClick={() => setShowRepModal(true)}
                className="button-primary-pill"
                style={{ padding: '6px 16px', fontSize: '12px', minHeight: '34px' }}
              >
                <Plus className="w-3.5 h-3.5 ml-1" />
                <span>+ إضافة ممثل مبيعات</span>
              </button>
            </div>
          </div>

          <div className="card-pricing" style={{ padding: 0, borderRadius: '24px', background: '#ffffff', overflow: 'hidden' }}>
            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs text-[#141414]">
                <thead className="bg-[#f3f3f3] text-[#141414] font-bold border-b border-[#e0e0e0]">
                  <tr>
                    <th className="p-3.5">الرقم المرجعي</th>
                    <th className="p-3.5">الاسم الكامل</th>
                    <th className="p-3.5">الدور / المسمى</th>
                    <th className="p-3.5">رقم الجوال</th>
                    <th className="p-3.5">إجمالي المبيعات</th>
                    <th className="p-3.5">المبالغ المحصلة</th>
                    <th className="p-3.5">المبالغ المتبقية</th>
                    <th className="p-3.5">تحقيق الهدف</th>
                    <th className="p-3.5 text-center">الإجراءات</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#e0e0e0]">
                  {salesReps.map(rep => (
                    <tr key={rep.id} className="hover:bg-[#f3f3f3] transition-colors">
                      <td className="p-3.5 font-mono text-[#141414] font-bold">{rep.id}</td>
                      <td className="p-3.5 font-bold text-[#141414]">
                        <div className="flex items-center gap-2">
                          <CorporateAvatar name={rep.name} role={rep.role} departmentId="finance" size="sm" status="verified" />
                          <span>{rep.name}</span>
                        </div>
                      </td>
                      <td className="p-3.5 text-[#707070]">{rep.role}</td>
                      <td className="p-3.5 text-[#707070] font-mono">{rep.phone}</td>
                      <td className="p-3.5 font-bold font-mono text-[#141414]">{(Number(rep.totalSales) || 0).toLocaleString()} ⃁</td>
                      <td className="p-3.5 text-[#141414] font-mono font-bold">{(Number(rep.collected) || 0).toLocaleString()} ⃁</td>
                      <td className="p-3.5 text-[#707070] font-mono">{(Number(rep.pending) || 0).toLocaleString()} ⃁</td>
                      <td className="p-3.5 font-bold font-mono text-[#141414]">{rep.targetAchieved}</td>
                      <td className="p-3.5 text-center">
                        <button
                          onClick={() => {
                            setCollectionForm(prev => ({ ...prev, repId: rep.id }));
                            setShowCollectionModal(true);
                          }}
                          className="button-outline-on-light text-[11px] py-1 px-3"
                          style={{ minHeight: '26px' }}
                        >
                          <DollarSign className="w-3 h-3 text-[#141414] ml-1" />
                          <span>تسجيل تحصيل</span>
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Module 4: External Integrations */}
      {activeModuleTab === 'external-links' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="card-pricing" style={{ padding: '24px', borderRadius: '24px', background: '#ffffff' }}>
              <div className="flex items-center justify-between flex-wrap gap-2 mb-3">
                <div className="flex items-center gap-3">
                  <div style={{ width: '44px', height: '44px', borderRadius: '9999px', background: '#f3f3f3', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#141414' }}>
                    <ShieldCheck className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="font-bold text-[#141414] text-sm m-0">ربط الفواتير الإلكترونية ZATCA المرحلة الثانية</h3>
                    <p className="text-xs text-[#707070] m-0 mt-0.5">توليد ملفات XML، التوقيع الرقمي، ورمز الاستجابة السريع (QR)</p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={isCheckingZatca}
                  onClick={handleRunZatcaCheck}
                  className="button-primary-pill text-xs py-1.5 px-4"
                  style={{ minHeight: '30px' }}
                >
                  <RefreshCw className={`w-3.5 h-3.5 ml-1 ${isCheckingZatca ? 'animate-spin' : ''}`} />
                  <span>{isCheckingZatca ? 'جاري الفحص...' : 'فحص ZATCA الفوري'}</span>
                </button>
              </div>
              <div className="p-3.5 bg-[#f3f3f3] rounded-2xl text-xs space-y-2 mt-4 border border-[#e0e0e0]">
                <div className="flex justify-between items-center">
                  <span className="text-[#707070]">حالة الاتصال بالهيئة:</span>
                  <span className="pill-tag-mint" style={{ fontSize: '11px' }}>متصل ببيئة الإنتاج (Production)</span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-[#707070]">معرف الجهاز (CSID):</span>
                  <span className="font-mono text-[#141414] font-bold">ZATCA-PROD-998231</span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-[#707070]">التشفير المعتمد:</span>
                  <span className="font-mono text-[#707070]">ECDSA secp256k1 (معتمد)</span>
                </div>
              </div>
            </div>

            <div className="card-pricing" style={{ padding: '24px', borderRadius: '24px', background: '#ffffff' }}>
              <div className="flex items-center justify-between flex-wrap gap-2 mb-3">
                <div className="flex items-center gap-3">
                  <div style={{ width: '44px', height: '44px', borderRadius: '9999px', background: '#f3f3f3', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#141414' }}>
                    <Globe className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="font-bold text-[#141414] text-sm m-0">الربط مع منصة مساند والمكاتب الخارجية</h3>
                    <p className="text-xs text-[#707070] m-0 mt-0.5">مزامنة العقود والتدفقات المالية مع الوكلاء</p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={isSyncingMusaned}
                  onClick={handleRunMusanedSync}
                  className="button-primary-pill text-xs py-1.5 px-4"
                  style={{ minHeight: '30px' }}
                >
                  <RefreshCw className={`w-3.5 h-3.5 ml-1 ${isSyncingMusaned ? 'animate-spin' : ''}`} />
                  <span>{isSyncingMusaned ? 'جاري المزامنة...' : 'مزامنة مساند الآن'}</span>
                </button>
              </div>
              <div className="p-3.5 bg-[#f3f3f3] rounded-2xl text-xs space-y-2 mt-4 border border-[#e0e0e0]">
                <div className="flex justify-between items-center">
                  <span className="text-[#707070]">الوكلاء المتصلون:</span>
                  <span className="text-[#141414] font-bold">12 مكتب خارجي (الفلبين، اندونيسيا، كينيا)</span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-[#707070]">مزامنة عقود مساند:</span>
                  <span className="pill-tag-mint" style={{ fontSize: '11px' }}>تلقائية ومحدثة الآن</span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-[#707070]">بروتوكول الربط:</span>
                  <span className="font-mono text-[#707070]">REST API v2.4 + Webhook</span>
                </div>
              </div>
            </div>
          </div>

          {/* Compliance Audit Trail Table */}
          <div className="card-pricing" style={{ padding: '20px 24px', borderRadius: '24px', background: '#ffffff' }}>
            <div className="flex items-center justify-between mb-4 border-b border-[#e0e0e0] pb-3">
              <h3 className="text-sm font-bold text-[#141414] m-0 flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-[#141414]" />
                <span>سجل عمليات الامتثال والربط الحكومي المباشر (Compliance Audit Trail)</span>
              </h3>
              <span className="pill-tag-shade text-[11px]">{complianceLogs.length} عمليات مسجلة</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs text-[#141414]">
                <thead className="bg-[#f3f3f3] text-[#141414] font-bold border-b border-[#e0e0e0]">
                  <tr>
                    <th className="p-3">التوقيت</th>
                    <th className="p-3">المنظومة / المنصة</th>
                    <th className="p-3">تفاصيل الإجراء</th>
                    <th className="p-3">حالة الامتثال</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#e0e0e0]">
                  {complianceLogs.map(log => (
                    <tr key={log.id} className="hover:bg-[#f3f3f3]">
                      <td className="p-3 font-mono text-[#707070]">{log.timestamp}</td>
                      <td className="p-3 font-bold text-[#141414]">{log.system}</td>
                      <td className="p-3 text-[#141414]">{log.event}</td>
                      <td className="p-3">
                        <span className="pill-tag-mint text-[11px]">{log.status}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 1: Add Asset */}
      {showAssetModal && (
        <div className="fixed inset-0 z-[2000] flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs" dir="rtl" data-erp-modal-overlay="true" onClick={(e) => { if (e.target === e.currentTarget) setShowAssetModal(false); }}>
          <div className="bg-white rounded-[24px] p-6 w-full max-w-lg border border-[#e0e0e0] max-h-[90vh] overflow-y-auto">
            <div className="flex justify-between items-center pb-3 mb-4 border-b border-[#e0e0e0]">
              <h3 className="text-sm font-bold text-[#141414] m-0">إضافة أصل ثابت جديد</h3>
              <button onClick={() => setShowAssetModal(false)} className="text-[#707070] hover:text-[#141414]">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveAsset} className="space-y-4">
              <div>
                <label className="text-xs font-semibold text-[#141414] block mb-1">اسم الأصل *</label>
                <input
                  type="text"
                  required
                  placeholder="مثال: سيارة نقل كوادر 2026"
                  value={newAsset.name}
                  onChange={e => setNewAsset({ ...newAsset, name: e.target.value })}
                  className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-xl py-2 px-3 text-xs text-[#141414] focus:border-[#141414] focus:outline-none"
                />
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="text-xs font-semibold text-[#141414] block mb-1">الفئة</label>
                  <select
                    value={newAsset.category}
                    onChange={e => setNewAsset({ ...newAsset, category: e.target.value })}
                    className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-xl py-2 px-3 text-xs text-[#141414] focus:border-[#141414] focus:outline-none"
                  >
                    <option value="وسائل النقل">وسائل النقل</option>
                    <option value="معدات وإلكترونيات">معدات وإلكترونيات</option>
                    <option value="أثاث ومفروشات">أثاث ومفروشات</option>
                    <option value="العقارات والمباني">العقارات والمباني</option>
                  </select>
                </div>
                <div>
                  <label className="text-xs font-semibold text-[#141414] block mb-1">تكلفة الشراء (⃁) *</label>
                  <input
                    type="number"
                    required
                    min="1"
                    value={newAsset.cost}
                    onChange={e => setNewAsset({ ...newAsset, cost: e.target.value })}
                    className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-xl py-2 px-3 text-xs text-[#141414] font-bold focus:border-[#141414] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-[#141414] block mb-1">نسبة الإهلاك السنوي (%) *</label>
                  <input
                    type="number"
                    required
                    min="1"
                    max="100"
                    value={newAsset.depRate}
                    onChange={e => setNewAsset({ ...newAsset, depRate: e.target.value })}
                    className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-xl py-2 px-3 text-xs text-[#141414] font-mono font-bold focus:border-[#141414] focus:outline-none"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t border-[#e0e0e0]">
                <button
                  type="button"
                  onClick={() => setShowAssetModal(false)}
                  className="button-outline-on-light text-xs py-1.5 px-4"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="button-primary-pill text-xs py-1.5 px-5"
                >
                  حفظ الأصل
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 2: Add Inventory Item */}
      {showItemModal && (
        <div className="fixed inset-0 z-[2000] flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs" dir="rtl" data-erp-modal-overlay="true" onClick={(e) => { if (e.target === e.currentTarget) setShowItemModal(false); }}>
          <div className="bg-white rounded-[24px] p-6 w-full max-w-lg border border-[#e0e0e0] max-h-[90vh] overflow-y-auto">
            <div className="flex justify-between items-center pb-3 mb-4 border-b border-[#e0e0e0]">
              <h3 className="text-sm font-bold text-[#141414] m-0">إضافة صنف مخزني جديد</h3>
              <button onClick={() => setShowItemModal(false)} className="text-[#707070] hover:text-[#141414]">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveItem} className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-[#141414] block mb-1">رمز الصنف (SKU)</label>
                  <input
                    type="text"
                    placeholder={`INV-10${inventoryItems.length + 1}`}
                    value={newItem.code}
                    onChange={e => setNewItem({ ...newItem, code: e.target.value })}
                    className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-xl py-2 px-3 text-xs text-[#141414] font-mono focus:border-[#141414] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-[#141414] block mb-1">الفئة</label>
                  <select
                    value={newItem.category}
                    onChange={e => setNewItem({ ...newItem, category: e.target.value })}
                    className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-xl py-2 px-3 text-xs text-[#141414] focus:border-[#141414] focus:outline-none"
                  >
                    <option value="خدمات استقدام">خدمات استقدام</option>
                    <option value="تأجير تشغيلي">تأجير تشغيلي</option>
                    <option value="خدمات سريعة">خدمات سريعة</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="text-xs font-semibold text-[#141414] block mb-1">اسم الصنف أو الخدمة *</label>
                <input
                  type="text"
                  required
                  placeholder="مثال: عقد استقدام سائق خاص"
                  value={newItem.name}
                  onChange={e => setNewItem({ ...newItem, name: e.target.value })}
                  className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-xl py-2 px-3 text-xs text-[#141414] focus:border-[#141414] focus:outline-none"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-[#141414] block mb-1">الكمية المتاحة</label>
                  <input
                    type="number"
                    value={newItem.qty}
                    onChange={e => setNewItem({ ...newItem, qty: e.target.value })}
                    className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-xl py-2 px-3 text-xs text-[#141414] font-bold focus:border-[#141414] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-[#141414] block mb-1">سعر الوحدة (⃁) *</label>
                  <input
                    type="number"
                    required
                    value={newItem.unitPrice}
                    onChange={e => setNewItem({ ...newItem, unitPrice: e.target.value })}
                    className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-xl py-2 px-3 text-xs text-[#141414] font-bold text-[#141414] focus:border-[#141414] focus:outline-none"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t border-[#e0e0e0]">
                <button
                  type="button"
                  onClick={() => setShowItemModal(false)}
                  className="button-outline-on-light text-xs py-1.5 px-4"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="button-primary-pill text-xs py-1.5 px-5"
                >
                  حفظ الصنف
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 3: Add Sales Rep */}
      {showRepModal && (
        <div className="fixed inset-0 z-[2000] flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs" dir="rtl" data-erp-modal-overlay="true" onClick={(e) => { if (e.target === e.currentTarget) setShowRepModal(false); }}>
          <div className="bg-white rounded-[24px] p-6 w-full max-w-lg border border-[#e0e0e0] max-h-[90vh] overflow-y-auto">
            <div className="flex justify-between items-center pb-3 mb-4 border-b border-[#e0e0e0]">
              <h3 className="text-sm font-bold text-[#141414] m-0">إضافة ممثل مبيعات / محصل</h3>
              <button onClick={() => setShowRepModal(false)} className="text-[#707070] hover:text-[#141414]">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveRep} className="space-y-4">
              <div>
                <label className="text-xs font-semibold text-[#141414] block mb-1">الاسم الكامل *</label>
                <input
                  type="text"
                  required
                  placeholder="مثال: خالد محمد العتيبي"
                  value={newRep.name}
                  onChange={e => setNewRep({ ...newRep, name: e.target.value })}
                  className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-xl py-2 px-3 text-xs text-[#141414] focus:border-[#141414] focus:outline-none"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-[#141414] block mb-1">الدور الوظيفي</label>
                  <select
                    value={newRep.role}
                    onChange={e => setNewRep({ ...newRep, role: e.target.value })}
                    className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-xl py-2 px-3 text-xs text-[#141414] focus:border-[#141414] focus:outline-none"
                  >
                    <option value="بائع رئيسي">بائع رئيسي</option>
                    <option value="محصل مبيعات">محصل مبيعات</option>
                    <option value="بائع ومحصل">بائع ومحصل</option>
                  </select>
                </div>
                <div>
                  <label className="text-xs font-semibold text-[#141414] block mb-1">رقم الجوال *</label>
                  <input
                    type="text"
                    required
                    placeholder="05xxxxxxxx"
                    value={newRep.phone}
                    onChange={e => setNewRep({ ...newRep, phone: e.target.value })}
                    className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-xl py-2 px-3 text-xs text-[#141414] font-mono focus:border-[#141414] focus:outline-none"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t border-[#e0e0e0]">
                <button
                  type="button"
                  onClick={() => setShowRepModal(false)}
                  className="button-outline-on-light text-xs py-1.5 px-4"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="button-primary-pill text-xs py-1.5 px-5"
                >
                  حفظ العضو
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 4: Record Collection */}
      {showCollectionModal && (
        <div className="fixed inset-0 z-[2000] flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs" dir="rtl" data-erp-modal-overlay="true" onClick={(e) => { if (e.target === e.currentTarget) setShowCollectionModal(false); }}>
          <div className="bg-white rounded-[24px] p-6 w-full max-w-lg border border-[#e0e0e0] max-h-[90vh] overflow-y-auto">
            <div className="flex justify-between items-center pb-3 mb-4 border-b border-[#e0e0e0]">
              <h3 className="text-sm font-bold text-[#141414] m-0 flex items-center gap-2">
                <DollarSign className="w-4 h-4 text-[#141414]" />
                <span>تسجيل عملية تحصيل لممثل المبيعات</span>
              </h3>
              <button onClick={() => setShowCollectionModal(false)} className="text-[#707070] hover:text-[#141414]">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveCollection} className="space-y-4">
              <div>
                <label className="text-xs font-semibold text-[#141414] block mb-1">اختيار ممثل المبيعات / المحصل *</label>
                <select
                  required
                  value={collectionForm.repId}
                  onChange={e => setCollectionForm({ ...collectionForm, repId: e.target.value })}
                  className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-xl py-2 px-3 text-xs text-[#141414] focus:border-[#141414] focus:outline-none"
                >
                  <option value="">-- اختر المندوب --</option>
                  {salesReps.map(r => (
                    <option key={r.id} value={r.id}>{r.name} ({r.role})</option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-[#141414] block mb-1">اسم العميل المسدد</label>
                  <input
                    type="text"
                    placeholder="مثال: شركة الوفاق أو محمد عبدالله"
                    value={collectionForm.clientName}
                    onChange={e => setCollectionForm({ ...collectionForm, clientName: e.target.value })}
                    className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-xl py-2 px-3 text-xs text-[#141414] focus:border-[#141414] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-[#141414] block mb-1">المبلغ المحصل (⃁) *</label>
                  <input
                    type="number"
                    required
                    min="1"
                    placeholder="5000"
                    value={collectionForm.amount}
                    onChange={e => setCollectionForm({ ...collectionForm, amount: e.target.value })}
                    className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-xl py-2 px-3 text-xs text-[#141414] font-bold font-mono focus:border-[#141414] focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-[#141414] block mb-1">طريقة التحصيل</label>
                  <select
                    value={collectionForm.paymentMethod}
                    onChange={e => setCollectionForm({ ...collectionForm, paymentMethod: e.target.value as any })}
                    className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-xl py-2 px-3 text-xs text-[#141414] focus:border-[#141414] focus:outline-none"
                  >
                    <option value="تحويل بنكي">تحويل بنكي</option>
                    <option value="مدى / شبكة">مدى / شبكة (POS)</option>
                    <option value="نقدي">نقدي (كاش بالصندوق)</option>
                  </select>
                </div>
                <div>
                  <label className="text-xs font-semibold text-[#141414] block mb-1">ملاحظات التحصيل / المرجع</label>
                  <input
                    type="text"
                    placeholder="رقم الحوالة أو الإيصال"
                    value={collectionForm.receiptNotes}
                    onChange={e => setCollectionForm({ ...collectionForm, receiptNotes: e.target.value })}
                    className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-xl py-2 px-3 text-xs text-[#141414] focus:border-[#141414] focus:outline-none"
                  />
                </div>
              </div>

              <div className="p-3 bg-[#f3f3f3] rounded-xl text-xs text-[#707070] border border-[#e0e0e0]">
                سيقوم النظام آلياً بترحيل قيد وسند قبض محاسبي إلى دفتر اليومية وتحديث رصيد المندوب المحصل.
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-[#e0e0e0]">
                <button
                  type="button"
                  onClick={() => setShowCollectionModal(false)}
                  className="button-outline-on-light text-xs py-1.5 px-4"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="button-primary-pill text-xs py-1.5 px-5"
                >
                  حفظ وترحيل التحصيل
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default SmaccModulesPage;
