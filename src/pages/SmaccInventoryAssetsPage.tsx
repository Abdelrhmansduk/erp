import i18n from '../i18n/config';
import React, { useState, useEffect, useMemo } from 'react';
import {
  Building2,
  Plus,
  Search,
  RefreshCw,
  Box,
  Layers,
  FileSpreadsheet,
  ArrowRightLeft,
  Trash2,
  Eye,
  CheckCircle2
} from 'lucide-react';
import { SmaccFormModal } from '../components/smacc/SmaccFormModal';
import { useAppStore } from '../stores/appStore';
import { exportData } from '../services/exportService';
import { ExportDropdown } from '../components/common/ExportDropdown';
import { BusinessIllustration } from '../components/common/BusinessIllustration';
import { CorporateAvatar } from '../components/common/CorporateAvatar';
import { realErpDataStore } from '../services/realErpDataStore';
import { journalEngine } from '../services/accounting/journalEngine';
import { useCompany } from '../contexts/CompanyContext';
import { isKasTradeCompany, scopeRecordsForCompany, tagKasRecords } from '../services/kasTradeScope';
import { wmsEngineService } from '../services/wms/wmsEngineService';
import { WmsCompanyId } from '../types/wms';

export interface FixedAsset {
  id: string;
  company_id?: string;
  code: string;
  name: string;
  category: string;
  purchaseDate: string;
  cost: number;
  depreciationRate: number;
  depRate: number;
  accumulatedDepreciation: number;
  accumulatedDep: number;
  bookValue: number;
  netBookValue: number;
  status: string;
}

export interface InventoryItem {
  id: string;
  company_id?: string;
  sku: string;
  code: string;
  name: string;
  category: string;
  unit: string;
  costPrice: number;
  salePrice: number;
  unitPrice: number;
  currentStock: number;
  qty: number;
  reorderLevel?: number;
  quantity?: number;
  unit_price?: number;
  total_value?: number;
  status: string;
}

export interface StockVoucher {
  id: string;
  company_id?: string;
  voucherNo: string;
  type: 'إضافة' | 'صرف';
  date: string;
  item: string;
  qty: number;
  reason: string;
}

function normalizeFixedAssetRecord(raw: any, fallbackCompanyId: string): FixedAsset {
  const cost = Number(raw?.cost) || 0;
  const rate = Number(raw?.depreciationRate ?? raw?.depRate ?? 20) || 20;
  const accDep =
    Number(raw?.accumulatedDepreciation ?? raw?.accumulatedDep ?? raw?.accumulated_depreciation ?? 0) || 0;
  const bv =
    Number(
      raw?.bookValue ??
        raw?.netBookValue ??
        raw?.net_book_value ??
        Math.max(0, cost - accDep)
    ) || 0;
  const code = String(raw?.code || raw?.id || 'AST-001');
  const compId = String(raw?.company_id || raw?.companyId || fallbackCompanyId);
  return {
    ...raw,
    id: String(raw?.id || code),
    company_id: compId === 'all' ? 'SAF' : compId,
    code,
    name: String(raw?.name || ''),
    category: String(raw?.category || 'وسائل النقل والسيارات'),
    purchaseDate: String(raw?.purchaseDate || raw?.purchase_date || new Date().toISOString().slice(0, 10)),
    cost,
    depreciationRate: rate,
    depRate: rate,
    accumulatedDepreciation: accDep,
    accumulatedDep: accDep,
    bookValue: bv,
    netBookValue: bv,
    status: String(raw?.status || 'نشط'),
  };
}

function normalizeInventoryItemRecord(raw: any, fallbackCompanyId: string): InventoryItem {
  const sku = String(raw?.sku || raw?.code || raw?.id || 'INV-101');
  const stock = Number(raw?.currentStock ?? raw?.qty ?? raw?.quantity ?? raw?.stock ?? 0) || 0;
  const costPrice = Number(raw?.costPrice ?? raw?.unitPrice ?? raw?.unit_price ?? raw?.price ?? 0) || 0;
  const salePrice = Number(raw?.salePrice ?? raw?.unitPrice ?? raw?.unit_price ?? costPrice) || 0;
  const unitPrice = Number(raw?.unitPrice ?? salePrice ?? costPrice) || 0;
  const compId = String(raw?.company_id || raw?.companyId || fallbackCompanyId);
  return {
    ...raw,
    id: String(raw?.id || sku),
    company_id: compId === 'all' ? 'SAF' : compId,
    sku,
    code: sku,
    name: String(raw?.name || raw?.item_name || ''),
    category: String(raw?.category || 'عام'),
    unit: String(raw?.unit || 'وحدة'),
    costPrice,
    salePrice,
    unitPrice,
    currentStock: stock,
    qty: stock,
    reorderLevel: Number(raw?.reorderLevel ?? 5) || 5,
    quantity: stock,
    unit_price: unitPrice || costPrice,
    total_value: stock * (unitPrice || costPrice),
    status: String(raw?.status || (stock > 0 ? 'متوفر' : 'منتهي المخزون')),
  };
}

const INITIAL_ASSETS: FixedAsset[] = [];

const INITIAL_ITEMS: InventoryItem[] = [];

const INITIAL_VOUCHERS: StockVoucher[] = [];

// ── KAS Trade (standalone commercial company) seed data — zero recruitment content ──
const KAS_INITIAL_ASSETS: FixedAsset[] = tagKasRecords([]);

const KAS_INITIAL_ITEMS: InventoryItem[] = tagKasRecords([]);

const KAS_INITIAL_VOUCHERS: StockVoucher[] = tagKasRecords([]);

export const SmaccInventoryAssetsPage: React.FC = () => {
  const { activeTab: storeActiveTab, addNotification } = useAppStore();
  const { activeCompanyId } = useCompany();
  const isKasTrade = isKasTradeCompany(activeCompanyId);
  const writeCompanyId = activeCompanyId === 'all' ? 'SAF' : activeCompanyId;
  // Never default to standalone 'KAS' when activeCompanyId === 'all'
  const wmsCompanyId: WmsCompanyId = (
    ['KAS', 'SAF', 'YAQ', 'TOP', 'DAR'].includes(activeCompanyId) ? activeCompanyId : 'SAF'
  ) as WmsCompanyId;
  const defaultItemCategory = isKasTrade ? 'سلع وأجهزة تجارية' : 'خدمات استقدام';
  const defaultItemUnit = isKasTrade ? 'جهاز' : 'عقد';
  const scopeAssets = (list: any[]) =>
    scopeRecordsForCompany(list, activeCompanyId, KAS_INITIAL_ASSETS).map((a) =>
      normalizeFixedAssetRecord(a, writeCompanyId)
    );
  const scopeItems = (list: any[]) =>
    scopeRecordsForCompany(list, activeCompanyId, KAS_INITIAL_ITEMS).map((it) =>
      normalizeInventoryItemRecord(it, writeCompanyId)
    );
  const scopeVouchers = (list: StockVoucher[]) => scopeRecordsForCompany(list, activeCompanyId, KAS_INITIAL_VOUCHERS);
  const [activeTab, setActiveTab] = useState<'fixed-assets' | 'inventory' | 'stock-vouchers'>(() =>
    storeActiveTab === 'smacc-inventory' ? 'inventory' : 'fixed-assets'
  );
  const [searchQuery, setSearchQuery] = useState('');

  useEffect(() => {
    if (storeActiveTab === 'smacc-inventory') {
      setActiveTab('inventory');
    } else if (storeActiveTab === 'smacc-inventory-assets') {
      setActiveTab('fixed-assets');
    }
  }, [storeActiveTab]);

  // Real Database State
  const [assets, setAssets] = useState<FixedAsset[]>([]);
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [vouchers, setVouchers] = useState<StockVoucher[]>([]);

  // Modals state
  const [isAssetModalOpen, setIsAssetModalOpen] = useState(false);
  const [isItemModalOpen, setIsItemModalOpen] = useState(false);
  const [isStockVoucherModalOpen, setIsStockVoucherModalOpen] = useState(false);
  const [selectedAssetDetail, setSelectedAssetDetail] = useState<FixedAsset | null>(null);

  // New Asset State
  const [newAsset, setNewAsset] = useState({
    code: '',
    name: '',
    category: 'وسائل النقل والسيارات',
    purchaseDate: new Date().toISOString().slice(0, 10),
    cost: '0',
    depreciationRate: '20',
    accumulatedDepreciation: '0',
    bookValue: '0',
  });

  // New Item State
  const [newItem, setNewItem] = useState({
    sku: '',
    name: '',
    category: defaultItemCategory,
    unit: defaultItemUnit,
    costPrice: '0',
    salePrice: '0',
    currentStock: 0,
    status: 'متوفر',
  });

  // New Stock Voucher State
  const [newStockVoucher, setNewStockVoucher] = useState({
    voucherNo: '',
    type: 'إضافة' as 'إضافة' | 'صرف',
    date: new Date().toISOString().slice(0, 10),
    item: '',
    qty: '1',
    reason: '',
  });

  // Load Data on Mount & Unify with Scoped WMS Source of Truth (keeping standalone KAS isolated unless activeCompanyId === 'KAS')
  useEffect(() => {
    const targetWmsCompanies: WmsCompanyId[] =
      activeCompanyId === 'all' ? ['SAF', 'YAQ', 'TOP', 'DAR'] : [wmsCompanyId];
    wmsEngineService.setActiveCompany(wmsCompanyId);

    const wmsItemsMapped: InventoryItem[] = [];
    const wmsVouchersMapped: StockVoucher[] = [];

    for (const cid of targetWmsCompanies) {
      wmsEngineService.setActiveCompany(cid);
      const wmsState = wmsEngineService.getState(cid);
      wmsState.items.forEach((it) => {
        const stock = wmsEngineService.getItemStockSummary(it.id);
        const cat = wmsState.categories.find((c) => c.id === it.categoryId);
        const avgCost = Number(it.avgUnitCost) || 0;
        const salePrice = Number((avgCost * 1.25).toFixed(2));
        const onHand = Number(stock.onHand) || 0;
        wmsItemsMapped.push(
          normalizeInventoryItemRecord(
            {
              id: it.id,
              company_id: cid,
              sku: it.sku,
              code: it.sku,
              name: it.nameAr,
              category: cat?.nameAr || 'أصناف المستودع المركزي (WMS)',
              unit: it.baseUom,
              costPrice: avgCost,
              salePrice,
              unitPrice: salePrice || avgCost,
              currentStock: onHand,
              qty: onHand,
              status: onHand > 0 ? 'متوفر' : 'منتهي المخزون',
            },
            cid
          )
        );
      });
      wmsState.vouchers.slice(0, 40).forEach((v) => {
        wmsVouchersMapped.push({
          id: v.id,
          company_id: cid,
          voucherNo: v.voucherNo,
          type: v.voucherType === 'GRN' || v.voucherType === 'SRN' ? 'إضافة' : 'صرف',
          date: v.voucherDate,
          item: v.lines[0]?.itemName || v.voucherNo,
          qty: Number(v.totalQtyBase) || 0,
          reason: v.beneficiaryEntity || v.supplierName || v.notes || 'حركة مستودع موحّدة (WMS)',
        });
      });
    }
    wmsEngineService.setActiveCompany(wmsCompanyId);

    realErpDataStore
      .getRecords<FixedAsset>('fixed_assets', INITIAL_ASSETS, activeCompanyId)
      .then((data) => setAssets(scopeAssets(data)));
    realErpDataStore
      .getRecords<InventoryItem>('inventory_items', INITIAL_ITEMS, activeCompanyId)
      .then((raw) => {
        const legacyScoped = scopeItems(raw);
        const existingSkus = new Set(legacyScoped.map((x) => x.sku));
        const merged = [...legacyScoped, ...wmsItemsMapped.filter((w) => !existingSkus.has(w.sku))];
        setItems(merged);
        if (merged.length > 0 && !newStockVoucher.item) {
          setNewStockVoucher((prev) => ({ ...prev, item: merged[0].name }));
        }
      });
    realErpDataStore
      .getRecords<StockVoucher>('stock_vouchers', INITIAL_VOUCHERS, activeCompanyId)
      .then((data) => {
        const legacyV = scopeVouchers(data);
        const existingNos = new Set(legacyV.map((x) => x.voucherNo));
        setVouchers([...wmsVouchersMapped.filter((w) => !existingNos.has(w.voucherNo)), ...legacyV]);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeCompanyId, wmsCompanyId]);

  // Filtered Assets
  const filteredAssets = useMemo(() => {
    if (!searchQuery.trim()) return assets;
    const q = searchQuery.toLowerCase().trim();
    return assets.filter(a =>
      (a.name || '').toLowerCase().includes(q) ||
      (a.code || '').toLowerCase().includes(q) ||
      (a.category || '').toLowerCase().includes(q)
    );
  }, [assets, searchQuery]);

  // Filtered Items
  const filteredItems = useMemo(() => {
    if (!searchQuery.trim()) return items;
    const q = searchQuery.toLowerCase().trim();
    return items.filter(i =>
      (i.name || '').toLowerCase().includes(q) ||
      (i.sku || '').toLowerCase().includes(q) ||
      (i.category || '').toLowerCase().includes(q)
    );
  }, [items, searchQuery]);

  // Filtered Vouchers
  const filteredVouchers = useMemo(() => {
    if (!searchQuery.trim()) return vouchers;
    const q = searchQuery.toLowerCase().trim();
    return vouchers.filter(v =>
      (v.voucherNo || '').toLowerCase().includes(q) ||
      (v.item || '').toLowerCase().includes(q) ||
      (v.reason || '').toLowerCase().includes(q)
    );
  }, [vouchers, searchQuery]);

  // Save Handlers
  const handleSaveAsset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newAsset.name.trim()) return;

    const cost = Number(newAsset.cost) || 0;
    const depRate = Number(newAsset.depreciationRate) || 10;
    const accDep = Number(newAsset.accumulatedDepreciation) || 0;
    const assetCode = newAsset.code.trim() || `AST-00${assets.length + 1}`;

    const assetRecord = normalizeFixedAssetRecord(
      {
        id: `AST-${Date.now().toString().slice(-4)}`,
        company_id: writeCompanyId,
        code: assetCode,
        name: newAsset.name.trim(),
        category: newAsset.category,
        purchaseDate: newAsset.purchaseDate || new Date().toISOString().slice(0, 10),
        cost,
        depreciationRate: depRate,
        depRate,
        accumulatedDepreciation: accDep,
        accumulatedDep: accDep,
        bookValue: Math.max(0, cost - accDep),
        netBookValue: Math.max(0, cost - accDep),
        status: 'نشط',
      },
      writeCompanyId
    );

    const updated = await realErpDataStore.addRecord<FixedAsset>('fixed_assets', assetRecord, INITIAL_ASSETS);
    setAssets(scopeAssets(updated));
    setIsAssetModalOpen(false);
    setNewAsset({
      code: '',
      name: '',
      category: 'وسائل النقل والسيارات',
      purchaseDate: new Date().toISOString().slice(0, 10),
      cost: '0',
      depreciationRate: '20',
      accumulatedDepreciation: '0',
      bookValue: '0',
    });

    addNotification({
      title: 'إضافة أصل ثابت',
      message: `تم تسجيل الأصل الثابت (${assetRecord.name}) في قاعدة البيانات بنجاح.`,
      type: 'success',
    });
  };

  const handleSaveItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newItem.name.trim()) return;

    const currentStock = Number(newItem.currentStock) || 0;
    const skuCode = newItem.sku.trim() || `INV-10${items.length + 1}`;

    const costVal = Number(newItem.costPrice) || 0;
    const saleVal = Number(newItem.salePrice) || 0;
    const itemRecord = normalizeInventoryItemRecord(
      {
        id: `INV-${Date.now().toString().slice(-4)}`,
        company_id: writeCompanyId,
        sku: skuCode,
        code: skuCode,
        name: newItem.name.trim(),
        category: newItem.category,
        unit: newItem.unit,
        costPrice: costVal,
        salePrice: saleVal,
        unitPrice: saleVal || costVal,
        currentStock,
        qty: currentStock,
        status: currentStock > 0 ? 'متوفر' : 'منتهي المخزون',
      },
      writeCompanyId
    );

    const updated = await realErpDataStore.addRecord<InventoryItem>('inventory_items', itemRecord, INITIAL_ITEMS);
    try {
      const wmsState = wmsEngineService.getState(wmsCompanyId);
      wmsEngineService.createItem(
        {
          sku: skuCode,
          nameAr: itemRecord.name,
          categoryId: wmsState.categories[0]?.id || 'CAT-GEN',
          baseUom: itemRecord.unit || 'حبة',
          uomConversions: [{ uomName: itemRecord.unit || 'حبة', factorToBase: 1 }],
          trackingMode: 'NONE',
          valuationMethod: wmsState.settings.valuationMethod,
          avgUnitCost: itemRecord.costPrice,
          lastPurchaseCost: itemRecord.costPrice,
          minQty: 1,
          reorderPoint: 3,
          maxQty: 500,
          defaultWarehouseId: wmsState.warehouses[0]?.id || 'WH-MAIN',
          defaultLocationCode: 'Z1-R1-B1',
          isCustodyEligible: false,
          isFastConsumable: false,
          isSampleItem: false,
          initialQty: currentStock,
          status: 'نشط',
        },
        { email: 'erp-unified@kas.sa', name: 'النظام المالي للأصول والمخزون' }
      );
    } catch {
      // Non-blocking mirror to WMS
    }
    void updated;
    setItems((prev) => [itemRecord, ...prev.filter((x) => x.sku !== itemRecord.sku)]);
    setIsItemModalOpen(false);
    setNewItem({
      sku: '',
      name: '',
      category: defaultItemCategory,
      unit: defaultItemUnit,
      costPrice: '0',
      salePrice: '0',
      currentStock: 0,
      status: 'متوفر',
    });

    addNotification({
      title: 'إضافة صنف مخزون',
      message: `تم تسجيل الصنف (${itemRecord.name}) في دليل الأصناف وحفظه بنجاح.`,
      type: 'success',
    });
  };

  const handleSaveStockVoucher = async (e: React.FormEvent) => {
    e.preventDefault();
    const qty = Number(newStockVoucher.qty) || 1;
    const voucherNo = newStockVoucher.voucherNo.trim() || `STK-2026-00${vouchers.length + 1}`;
    const selectedItemName = newStockVoucher.item || (items.length > 0 ? items[0].name : 'صنف عام');

    const voucherRecord: StockVoucher = {
      id: `STK-${Date.now().toString().slice(-4)}`,
      company_id: writeCompanyId,
      voucherNo,
      type: newStockVoucher.type,
      date: newStockVoucher.date || new Date().toISOString().slice(0, 10),
      item: selectedItemName,
      qty,
      reason: newStockVoucher.reason.trim() || 'إذن مستودعي معتمد'
    };

    const updatedVouchers = await realErpDataStore.addRecord<StockVoucher>('stock_vouchers', voucherRecord, INITIAL_VOUCHERS);
    try {
      const wmsState = wmsEngineService.getState(wmsCompanyId);
      const matchedWms = wmsState.items.find(
        (it) => it.nameAr === selectedItemName || it.sku === selectedItemName
      );
      if (matchedWms) {
        wmsEngineService.createAndPostVoucher(
          {
            voucherType: voucherRecord.type === 'إضافة' ? 'GRN' : 'GIN',
            voucherDate: voucherRecord.date,
            warehouseId: matchedWms.defaultWarehouseId,
            supplierName: voucherRecord.type === 'إضافة' ? voucherRecord.reason : undefined,
            beneficiaryEntity: voucherRecord.type === 'صرف' ? voucherRecord.reason : undefined,
            notes: `مرحل موحداً من شاشة الأصول والمخزون (${voucherRecord.voucherNo})`,
            lines: [
              {
                itemId: matchedWms.id,
                enteredQty: qty,
                enteredUom: matchedWms.baseUom,
                unitCost: matchedWms.avgUnitCost,
              },
            ],
          },
          { email: 'erp-unified@kas.sa', name: 'النظام المالي للأصول والمخزون' }
        );
      }
    } catch {
      // Non-blocking mirror to WMS
    }
    void updatedVouchers;
    setVouchers((prev) => [voucherRecord, ...prev.filter((v) => v.voucherNo !== voucherRecord.voucherNo)]);

    // Update item stock count if item exists
    const matchingItem = items.find(it => it.name === selectedItemName || it.sku === selectedItemName);
    if (matchingItem) {
      const newStock = newStockVoucher.type === 'إضافة'
        ? (Number(matchingItem.currentStock) || 0) + qty
        : Math.max(0, (Number(matchingItem.currentStock) || 0) - qty);
      const updatedItems = items.map(it =>
        it.id === matchingItem.id
          ? normalizeInventoryItemRecord(
              {
                ...it,
                currentStock: newStock,
                qty: newStock,
                status: newStock > 0 ? 'متوفر' : 'منتهي المخزون',
              },
              writeCompanyId
            )
          : it
      );
      setItems(updatedItems);
      await realErpDataStore.importRealRecordsBatch('inventory_items', updatedItems);
    }

    setIsStockVoucherModalOpen(false);
    setNewStockVoucher({
      voucherNo: '',
      type: 'إضافة',
      date: new Date().toISOString().slice(0, 10),
      item: items.length > 0 ? items[0].name : '',
      qty: '1',
      reason: '',
    });

    addNotification({
      title: `إذن مخزني (${voucherRecord.type})`,
      message: `تم ترحيل إذن ${voucherRecord.type} رقم (${voucherRecord.voucherNo}) وتحديث رصيد المخزون بنجاح.`,
      type: 'success',
    });
  };

  // Automated Depreciation Calculation with Canonical GL Journal Integration (IAS 16)
  const handleCalculateDepreciation = async () => {
    if (assets.length === 0) {
      addNotification({
        title: 'تنبيه',
        message: 'لا توجد أصول ثابتة مسجلة لاحتساب الإهلاك.',
        type: 'warning',
      });
      return;
    }

    let fleetDep = 0;
    let otherPpeDep = 0;
    const candidateAssets = assets.map((a) => {
      const cost = Number(a.cost) || 0;
      const rate = Number(a.depreciationRate ?? a.depRate ?? 20) || 20;
      const prevAcc = Number(a.accumulatedDepreciation ?? a.accumulatedDep ?? 0) || 0;
      const remaining = Math.max(0, cost - prevAcc);
      const rawMonthly = Math.round((((cost * rate) / 100) / 12) * 100) / 100;
      const monthly = Math.min(remaining, rawMonthly);
      const isFleet = /نقل|سيار|حافل|مركب|باص/i.test(String(a.category || a.name || ''));
      if (isFleet) fleetDep += monthly;
      else otherPpeDep += monthly;
      const newAcc = Math.round((prevAcc + monthly) * 100) / 100;
      const newBv = Math.max(0, Math.round((cost - newAcc) * 100) / 100);
      return normalizeFixedAssetRecord(
        {
          ...a,
          company_id: a.company_id || writeCompanyId,
          depreciationRate: rate,
          depRate: rate,
          accumulatedDepreciation: newAcc,
          accumulatedDep: newAcc,
          bookValue: newBv,
          netBookValue: newBv,
        },
        writeCompanyId
      );
    });

    fleetDep = Math.round(fleetDep * 100) / 100;
    otherPpeDep = Math.round(otherPpeDep * 100) / 100;
    const totalMonthlyDep = Math.round((fleetDep + otherPpeDep) * 100) / 100;

    if (totalMonthlyDep <= 0) {
      addNotification({
        title: 'الأصول مهلكة بالكامل',
        message: 'جميع الأصول المسجلة مهلكة دفترياً بالكامل ولا يوجد قسط إهلاك متبقٍ.',
        type: 'info',
      });
      return;
    }

    const todayIso = new Date().toISOString().slice(0, 10);
    const depLines: Array<{
      accountCode: string;
      accountName: string;
      debit: number;
      credit: number;
      description: string;
    }> = [
      {
        accountCode: '540201',
        accountName: 'مصروف إهلاك السيارات والمباني والأثاث وأجهزة التقنية (IAS 16)',
        debit: totalMonthlyDep,
        credit: 0,
        description: `قسط الإهلاك الشهري لعدد (${assets.length}) أصل ثابت`,
      },
    ];
    if (fleetDep > 0) {
      depLines.push({
        accountCode: '120401',
        accountName: 'مجمع إهلاك أسطول السيارات والحافلات',
        debit: 0,
        credit: fleetDep,
        description: 'مجمع إهلاك وسائل النقل والمركبات',
      });
    }
    if (otherPpeDep > 0) {
      depLines.push({
        accountCode: '120402',
        accountName: 'مجمع إهلاك المباني والأثاث وأجهزة التقنية',
        debit: 0,
        credit: otherPpeDep,
        description: 'مجمع إهلاك المباني والأثاث والمعدات التقنية',
      });
    }

    const jeRes = journalEngine.createJournalEntry(writeCompanyId, {
      entryDate: todayIso,
      entryType: 'ADJUSTMENT',
      sourceModule: 'FIXED_ASSETS_DEPRECIATION',
      sourceReference: `DEP-${writeCompanyId}-${todayIso}`,
      description: `قيد إهلاك شهري دوري للأصول الثابتة (عدد ${assets.length} أصل — IAS 16)`,
      createdBy: 'محرك الأصول الثابتة والإهلاك',
      lines: depLines,
      autoPost: true,
    });

    if (jeRes.error || !jeRes.entry) {
      addNotification({
        title: 'رفض ترحيل قيد الإهلاك',
        message: jeRes.error || 'تعذر ترحيل قيد الإهلاك في الفترة المالية المحددة.',
        type: 'error',
      });
      return;
    }

    setAssets(candidateAssets);
    await realErpDataStore.importRealRecordsBatch('fixed_assets', candidateAssets);

    await realErpDataStore.addRecord('company_journal_entries', {
      id: jeRes.entry.id,
      company_id: writeCompanyId,
      entry_number: jeRes.entry.entryNumber,
      ref_no: jeRes.entry.entryNumber,
      entry_date: jeRes.entry.entryDate,
      date: jeRes.entry.entryDate,
      description: jeRes.entry.description,
      total_debit: jeRes.entry.totalDebit,
      total_credit: jeRes.entry.totalCredit,
      status: 'POSTED',
      lines: jeRes.entry.lines,
      _autoJournalPosted: true,
      created_at: jeRes.entry.createdAt,
    });

    addNotification({
      title: 'احتساب الإهلاك الدوري وترحيل القيد',
      message: `تم احتساب الإهلاك بقيمة (${totalMonthlyDep.toLocaleString()} ⃁) وترحيل قيد اليومية رقم (${jeRes.entry.entryNumber}) بنجاح.`,
      type: 'success',
    });
  };

  const normalizedExportRows = useMemo(() => {
    if (activeTab === 'fixed-assets') {
      return filteredAssets.map((a) => ({
        code: a.code || a.id,
        name: a.name,
        category: a.category,
        quantity: 1,
        unit_price: Number(a.bookValue ?? a.netBookValue ?? a.cost ?? 0) || 0,
        total_value: Number(a.bookValue ?? a.netBookValue ?? a.cost ?? 0) || 0,
        warehouse: 'سجل الأصول الثابتة',
        status: a.status || 'نشط',
      }));
    }
    if (activeTab === 'inventory') {
      return filteredItems.map((it) => {
        const qty = Number(it.currentStock ?? it.qty ?? 0) || 0;
        const unitPrice = Number(it.salePrice ?? it.unitPrice ?? it.costPrice ?? 0) || 0;
        return {
          code: it.sku || it.code || it.id,
          name: it.name,
          category: it.category,
          quantity: qty,
          unit_price: unitPrice,
          total_value: qty * unitPrice,
          warehouse: 'المستودع الرئيسي',
          status: it.status || 'متوفر',
        };
      });
    }
    return filteredVouchers.map((v) => ({
      code: v.voucherNo || v.id,
      name: v.item,
      category: `إذن ${v.type}`,
      quantity: Number(v.qty) || 0,
      unit_price: 0,
      total_value: 0,
      warehouse: v.reason,
      status: v.date,
    }));
  }, [activeTab, filteredAssets, filteredItems, filteredVouchers]);

  return (
    <div className="space-y-6">
      {/* Top Banner */}
      <div
        className="card-feature-cinematic"
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          background: '#141414',
          color: '#ffffff',
          padding: '28px',
          borderRadius: '16px',
          boxShadow: 'inset 0 1px 0 rgba(255, 255, 255, 0.12)',
          flexWrap: 'wrap',
          gap: '16px',
        }}
      >
        <div className="flex items-center gap-3.5">
          <BusinessIllustration
            type="inventory-custody"
            size="sm"
            showBackground={false}
            className="!w-16 !h-14 shrink-0"
          />
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
              <span className="pill-tag-mint" style={{ fontSize: '11px' }}>{i18n.t("finance.financialEngine", "المحرك المالي للأصول والمخزون")}</span>
            </div>
            <h1 className="display-sm" style={{ fontSize: '24px', fontWeight: 330, margin: '0', letterSpacing: '-0.02em', color: '#ffffff', fontFamily: 'var(--font-family-display)' }}>
              إدارة الأصول الثابتة والمخزون
            </h1>
            <p style={{ margin: '4px 0 0 0', fontSize: '13px', color: '#adadad', fontWeight: 420 }}>
              سجل الأصول، احتساب الإهلاك الآلي، وإدارة الأصناف وأذونات الصرف والإضافة مربوطة بقاعدة البيانات
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            className="button-white-pill"
            onClick={() => setIsAssetModalOpen(true)}
            style={{ fontSize: '12.5px', padding: '6px 18px', minHeight: '38px' }}
          >
            <Plus className="w-4 h-4 ml-1 text-[#141414]" />
            <span>إضافة أصل ثابت</span>
          </button>
          <ExportDropdown
            sectionKey="inventory_assets"
            data={normalizedExportRows}
            customTitle="سجل الأصول والمستودعات والمخزون"
            variant="outline-dark"
            buttonLabel="تصدير كشوفات الأصول والمخزون (10 صيغ)"
          />
        </div>
      </div>

      {/* Tabs Switcher */}
      <div className="flex flex-wrap gap-2 border-b border-[#e0e0e0] pb-3">
        {[
          { id: 'fixed-assets', label: `الأصول الثابتة والإهلاك (${assets.length})`, icon: Building2 },
          { id: 'inventory', label: `دليل الأصناف والمخزون (${items.length})`, icon: Box },
          { id: 'stock-vouchers', label: `أذونات الصرف والإضافة (${vouchers.length})`, icon: ArrowRightLeft },
        ].map(tab => {
          const isActive = activeTab === tab.id;
          const Icon = tab.icon;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id as any)}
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

      {/* TAB 1: Fixed Assets */}
      {activeTab === 'fixed-assets' && (
        <div className="space-y-4">
          <div className="card-pricing" style={{ padding: '16px 20px', borderRadius: '16px', background: '#ffffff', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px' }}>
            <div className="flex items-center gap-3">
              <h2 className="text-sm font-bold text-[#141414] m-0">سجل الأصول الثابتة المعتمدة بالمجموعة</h2>
              <span className="pill-tag-mint text-[11px]">{assets.length} أصل مسجل</span>
            </div>
            <div className="flex gap-2">
              <button
                onClick={() => setIsAssetModalOpen(true)}
                className="button-primary-pill"
                style={{ fontSize: '12px', padding: '6px 14px', minHeight: '34px' }}
              >
                <Plus className="w-3.5 h-3.5 ml-1" />
                <span>+ تسجيل أصل جديد</span>
              </button>
              <button
                onClick={handleCalculateDepreciation}
                className="button-outline-on-light"
                style={{ fontSize: '12px', padding: '6px 14px', minHeight: '34px' }}
              >
                <RefreshCw className="w-3.5 h-3.5 ml-1 text-[#141414]" />
                <span>احتساب الإهلاك الدوري وترحيل القيد</span>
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
                    <th className="p-3.5">الفئة / التصنيف</th>
                    <th className="p-3.5">تاريخ الشراء</th>
                    <th className="p-3.5">تكلفة الشراء</th>
                    <th className="p-3.5">نسبة الإهلاك</th>
                    <th className="p-3.5">مجمع الإهلاك</th>
                    <th className="p-3.5">القيمة الدفترية</th>
                    <th className="p-3.5 text-center">الإجراءات</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#e0e0e0]">
                  {filteredAssets.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="p-8 text-center text-[#707070] text-xs">
                        لا توجد أصول مسجلة مطابقة للبحث. اضغط على "+ تسجيل أصل جديد" لإضافة أصل.
                      </td>
                    </tr>
                  ) : (
                    filteredAssets.map(asset => (
                      <tr key={asset.id} className="hover:bg-[#f3f3f3] transition-colors">
                        <td className="p-3.5 font-mono text-[#141414] font-bold">{asset.code}</td>
                        <td className="p-3.5 font-bold text-[#141414]">
                          <div className="flex items-center gap-2">
                            <CorporateAvatar name={asset.name} role={asset.category} departmentId="finance" size="xs" status="verified" />
                            <span>{asset.name}</span>
                          </div>
                        </td>
                        <td className="p-3.5 text-[#707070]">{asset.category}</td>
                        <td className="p-3.5 text-[#707070] font-mono">{asset.purchaseDate}</td>
                        <td className="p-3.5 font-bold font-mono text-[#141414]">{(Number(asset.cost) || 0).toLocaleString()} ⃁</td>
                        <td className="p-3.5 text-[#141414] font-bold font-mono">{Number(asset.depreciationRate ?? asset.depRate ?? 20)}%</td>
                        <td className="p-3.5 text-[#707070] font-mono">{(Number(asset.accumulatedDepreciation ?? asset.accumulatedDep) || 0).toLocaleString()} ⃁</td>
                        <td className="p-3.5 font-bold font-mono text-[#141414]">{(Number(asset.bookValue ?? asset.netBookValue) || 0).toLocaleString()} ⃁</td>
                        <td className="p-3.5 text-center">
                          <button
                            onClick={() => {
                              setSelectedAssetDetail(asset);
                              addNotification({
                                title: `تفاصيل الأصل ${asset.code}`,
                                message: `${asset.name} - التكلفة: ${(Number(asset.cost) || 0).toLocaleString()} ⃁ - القيمة الدفترية: ${(Number(asset.bookValue ?? asset.netBookValue) || 0).toLocaleString()} ⃁ - نسبة الإهلاك: ${Number(asset.depreciationRate ?? asset.depRate ?? 20)}%.`,
                                type: 'info',
                              });
                            }}
                            className="button-outline-on-light"
                            style={{ padding: '2px 8px', fontSize: '10.5px', minHeight: '24px' }}
                          >
                            تفاصيل الأصل
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: Inventory Items */}
      {activeTab === 'inventory' && (
        <div className="space-y-4">
          <div className="card-pricing" style={{ padding: '16px 20px', borderRadius: '16px', background: '#ffffff', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px' }}>
            <div className="relative w-full md:w-80">
              <Search className="w-4 h-4 absolute right-3 top-2.5 text-[#707070]" />
              <input
                type="text"
                placeholder="البحث في أصناف المخزون..."
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-full py-1.5 pr-9 pl-3 text-xs text-[#141414] placeholder-[#707070] focus:outline-none focus:border-[#141414]"
              />
            </div>

            <div className="flex items-center gap-2">
              <button
                onClick={() => setIsItemModalOpen(true)}
                className="button-primary-pill"
                style={{ padding: '6px 16px', fontSize: '12px', minHeight: '34px' }}
              >
                <Plus className="w-3.5 h-3.5 ml-1" />
                <span>إضافة صنف جديد</span>
              </button>
              <button
                onClick={() => setIsStockVoucherModalOpen(true)}
                className="button-outline-on-light"
                style={{ padding: '6px 16px', fontSize: '12px', minHeight: '34px' }}
              >
                <Box className="w-3.5 h-3.5 ml-1" />
                <span>إذن صرف / إضافة</span>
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
                    <th className="p-3.5">وحدة القياس</th>
                    <th className="p-3.5">سعر التكلفة</th>
                    <th className="p-3.5">سعر البيع</th>
                    <th className="p-3.5">الكمية الحالية</th>
                    <th className="p-3.5">الحالة</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#e0e0e0]">
                  {filteredItems.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="p-8 text-center text-[#707070] text-xs">
                        لا توجد أصناف مسجلة مطابقة للبحث. اضغط على "إضافة صنف جديد" لإضافة صنف.
                      </td>
                    </tr>
                  ) : (
                    filteredItems.map(item => (
                      <tr key={item.id} className="hover:bg-[#f3f3f3] transition-colors">
                        <td className="p-3.5 font-mono text-[#141414] font-bold">{item.sku || item.code}</td>
                        <td className="p-3.5 font-bold text-[#141414]">{item.name}</td>
                        <td className="p-3.5 text-[#707070]">{item.category}</td>
                        <td className="p-3.5">{item.unit}</td>
                        <td className="p-3.5 text-[#707070] font-mono">{(Number(item.costPrice ?? item.unitPrice) || 0).toLocaleString()} ⃁</td>
                        <td className="p-3.5 font-bold font-mono text-[#141414]">{(Number(item.salePrice ?? item.unitPrice) || 0).toLocaleString()} ⃁</td>
                        <td className="p-3.5 font-bold text-[#141414]">{Number(item.currentStock ?? item.qty ?? 0)} {item.unit}</td>
                        <td className="p-3.5">
                          <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold ${item.currentStock > 0 ? 'bg-[#f3f3f3] text-[#141414] border border-[#e0e0e0]' : 'bg-[#f3f3f3] text-[#141414] border border-[#e0e0e0]'}`}>
                            {item.status}
                          </span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: Stock Vouchers */}
      {activeTab === 'stock-vouchers' && (
        <div className="space-y-4">
          <div className="card-pricing" style={{ padding: '16px 20px', borderRadius: '16px', background: '#ffffff', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px' }}>
            <div className="flex items-center gap-3">
              <h3 className="text-sm font-bold text-[#141414] m-0">سجل أذونات الصرف والإضافة المخزنية</h3>
              <span className="pill-tag-mint text-[11px]">{vouchers.length} إذن مسجل</span>
            </div>
            <button
              onClick={() => setIsStockVoucherModalOpen(true)}
              className="button-primary-pill"
              style={{ padding: '6px 16px', fontSize: '12px', minHeight: '34px' }}
            >
              <Plus className="w-3.5 h-3.5 ml-1" />
              <span>+ إذن مخزني جديد</span>
            </button>
          </div>

          <div className="card-pricing" style={{ padding: 0, borderRadius: '24px', background: '#ffffff', overflow: 'hidden' }}>
            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs text-[#141414]">
                <thead className="bg-[#f3f3f3] text-[#141414] font-bold border-b border-[#e0e0e0]">
                  <tr>
                    <th className="p-3.5">رقم الإذن</th>
                    <th className="p-3.5">النوع</th>
                    <th className="p-3.5">التاريخ</th>
                    <th className="p-3.5">الصنف</th>
                    <th className="p-3.5">الكمية</th>
                    <th className="p-3.5">السبب / الملاحظات</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#e0e0e0]">
                  {filteredVouchers.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="p-8 text-center text-[#707070] text-xs">
                        لا توجد أذونات مخزنية مسجلة. اضغط على "+ إذن مخزني جديد" لإنشاء إذن.
                      </td>
                    </tr>
                  ) : (
                    filteredVouchers.map(v => (
                      <tr key={v.id} className="hover:bg-[#f3f3f3]">
                        <td className="p-3.5 font-mono font-bold text-[#141414]">{v.voucherNo}</td>
                        <td className="p-3.5">
                          <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold ${v.type === 'إضافة' ? 'bg-[#f3f3f3] text-[#141414] border border-[#e0e0e0]' : 'bg-[#f3f3f3] text-[#141414] border border-[#e0e0e0]'}`}>
                            {v.type === 'إضافة' ? 'إضافة (+)' : 'صرف (-)'}
                          </span>
                        </td>
                        <td className="p-3.5 font-mono text-[#707070]">{v.date}</td>
                        <td className="p-3.5 font-bold text-[#141414]">{v.item}</td>
                        <td className="p-3.5 font-bold font-mono">{v.qty}</td>
                        <td className="p-3.5 text-[#707070]">{v.reason}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 1: Add New Asset Modal */}
      <SmaccFormModal
        isOpen={isAssetModalOpen}
        onClose={() => setIsAssetModalOpen(false)}
        title="تسجيل أصل ثابت جديد"
        subtitle="أدخل بيانات الشراء ونسبة الإهلاك السنوية لتوليد جدول الإهلاك وحفظه بقاعدة البيانات"
        onSubmit={handleSaveAsset}
      >
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="text-xs text-[#141414] block mb-1 font-semibold">كود الأصل (Asset Code)</label>
            <input
              type="text"
              placeholder={`AST-00${assets.length + 1}`}
              value={newAsset.code}
              onChange={e => setNewAsset({ ...newAsset, code: e.target.value })}
              className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-2xl py-2 px-3 text-xs text-[#141414] font-mono focus:border-[#141414] focus:outline-none"
            />
          </div>
          <div>
            <label className="text-xs text-[#141414] block mb-1 font-semibold">اسم الأصل الثابت *</label>
            <input
              type="text"
              required
              placeholder="مثال: سيارة تويوتا هايلوكس 2026"
              value={newAsset.name}
              onChange={e => setNewAsset({ ...newAsset, name: e.target.value })}
              className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-2xl py-2 px-3 text-xs text-[#141414] placeholder-[#707070] focus:border-[#141414] focus:outline-none"
            />
          </div>
          <div>
            <label className="text-xs text-[#141414] block mb-1 font-semibold">فئة الأصل</label>
            <select
              value={newAsset.category}
              onChange={e => setNewAsset({ ...newAsset, category: e.target.value })}
              className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-2xl py-2 px-3 text-xs text-[#141414] focus:border-[#141414] focus:outline-none"
            >
              <option value="وسائل النقل والسيارات">وسائل النقل والسيارات</option>
              <option value="معدات وإلكترونيات">معدات وإلكترونيات</option>
              <option value="أثاث ومفروشات">أثاث ومفروشات</option>
              <option value="العقارات والمباني">العقارات والمباني</option>
            </select>
          </div>
          <div>
            <label className="text-xs text-[#141414] block mb-1 font-semibold">تاريخ الشراء والاستحواذ</label>
            <input
              type="date"
              value={newAsset.purchaseDate}
              onChange={e => setNewAsset({ ...newAsset, purchaseDate: e.target.value })}
              className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-2xl py-2 px-3 text-xs text-[#141414] focus:border-[#141414] focus:outline-none"
            />
          </div>
          <div>
            <label className="text-xs text-[#141414] block mb-1 font-semibold">تكلفة الشراء (⃁) *</label>
            <input
              type="number"
              required
              placeholder="0.00"
              value={newAsset.cost}
              onChange={e => setNewAsset({ ...newAsset, cost: e.target.value })}
              className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-2xl py-2 px-3 text-xs text-[#141414] font-bold focus:border-[#141414] focus:outline-none"
            />
          </div>
          <div>
            <label className="text-xs text-[#141414] block mb-1 font-semibold">نسبة الإهلاك السنوية (%)</label>
            <input
              type="number"
              value={newAsset.depreciationRate}
              onChange={e => setNewAsset({ ...newAsset, depreciationRate: e.target.value })}
              className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-2xl py-2 px-3 text-xs text-[#141414] font-mono focus:border-[#141414] focus:outline-none"
            />
          </div>
        </div>
      </SmaccFormModal>

      {/* MODAL 2: Add New Inventory Item Modal */}
      <SmaccFormModal
        isOpen={isItemModalOpen}
        onClose={() => setIsItemModalOpen(false)}
        title="إضافة صنف جديد في دليل المخزون"
        subtitle="حدد الكود والأسعار والكمية لتسجيل الصنف في قاعدة البيانات"
        onSubmit={handleSaveItem}
      >
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="text-xs text-[#141414] block mb-1 font-semibold">رمز الباركود / SKU</label>
            <input
              type="text"
              placeholder={`INV-10${items.length + 1}`}
              value={newItem.sku}
              onChange={e => setNewItem({ ...newItem, sku: e.target.value })}
              className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-2xl py-2 px-3 text-xs text-[#141414] font-mono focus:border-[#141414] focus:outline-none"
            />
          </div>
          <div>
            <label className="text-xs text-[#141414] block mb-1 font-semibold">اسم الصنف أو الخدمة *</label>
            <input
              type="text"
              required
              placeholder={isKasTrade ? 'مثال: أجهزة تكييف سبليت / أثاث مكتبي' : 'مثال: عقد استقدام سائق خاص'}
              value={newItem.name}
              onChange={e => setNewItem({ ...newItem, name: e.target.value })}
              className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-2xl py-2 px-3 text-xs text-[#141414] placeholder-[#707070] focus:border-[#141414] focus:outline-none"
            />
          </div>
          <div>
            <label className="text-xs text-[#141414] block mb-1 font-semibold">الفئة / التصنيف</label>
            <select
              value={newItem.category}
              onChange={e => setNewItem({ ...newItem, category: e.target.value })}
              className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-2xl py-2 px-3 text-xs text-[#141414] focus:border-[#141414] focus:outline-none"
            >
              {isKasTrade ? (
                <>
                  <option value="سلع وأجهزة تجارية">سلع وأجهزة تجارية</option>
                  <option value="توريدات المنافسات الحكومية">توريدات المنافسات الحكومية</option>
                  <option value="معدات وأنظمة تقنية">معدات وأنظمة تقنية</option>
                  <option value="مستهلكات ومواد تشغيل">مستهلكات ومواد تشغيل</option>
                </>
              ) : (
                <>
                  <option value="خدمات استقدام">خدمات استقدام</option>
                  <option value="تأجير تشغيلي">تأجير تشغيلي</option>
                  <option value="خدمات سريعة">خدمات سريعة</option>
                  <option value="مستلزمات وضيافة">مستلزمات وضيافة</option>
                </>
              )}
            </select>
          </div>
          <div>
            <label className="text-xs text-[#141414] block mb-1 font-semibold">وحدة القياس</label>
            <input
              type="text"
              value={newItem.unit}
              onChange={e => setNewItem({ ...newItem, unit: e.target.value })}
              className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-2xl py-2 px-3 text-xs text-[#141414] focus:border-[#141414] focus:outline-none"
            />
          </div>
          <div>
            <label className="text-xs text-[#141414] block mb-1 font-semibold">سعر التكلفة (⃁)</label>
            <input
              type="number"
              placeholder="0.00"
              value={newItem.costPrice}
              onChange={e => setNewItem({ ...newItem, costPrice: e.target.value })}
              className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-2xl py-2 px-3 text-xs text-[#141414] font-bold focus:border-[#141414] focus:outline-none"
            />
          </div>
          <div>
            <label className="text-xs text-[#141414] block mb-1 font-semibold">سعر البيع الموصى به (⃁) *</label>
            <input
              type="number"
              required
              placeholder="0.00"
              value={newItem.salePrice}
              onChange={e => setNewItem({ ...newItem, salePrice: e.target.value })}
              className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-2xl py-2 px-3 text-xs text-[#141414] font-bold text-[#141414] focus:border-[#141414] focus:outline-none"
            />
          </div>
          <div>
            <label className="text-xs text-[#141414] block mb-1 font-semibold">الكمية الافتتاحية</label>
            <input
              type="number"
              value={newItem.currentStock}
              onChange={e => setNewItem({ ...newItem, currentStock: Number(e.target.value) })}
              className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-2xl py-2 px-3 text-xs text-[#141414] font-bold focus:border-[#141414] focus:outline-none"
            />
          </div>
        </div>
      </SmaccFormModal>

      {/* MODAL 3: Stock Voucher Modal */}
      <SmaccFormModal
        isOpen={isStockVoucherModalOpen}
        onClose={() => setIsStockVoucherModalOpen(false)}
        title="إنشاء إذن مخزني (صرف / إضافة)"
        subtitle="تعديل الأرصدة المخزنية المتاحة مباشرة وتوثيق السند"
        onSubmit={handleSaveStockVoucher}
      >
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="text-xs text-[#141414] block mb-1 font-semibold">نوع الإذن</label>
            <select
              value={newStockVoucher.type}
              onChange={e => setNewStockVoucher({ ...newStockVoucher, type: e.target.value as any })}
              className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-2xl py-2 px-3 text-xs text-[#141414] focus:border-[#141414] focus:outline-none"
            >
              <option value="إضافة">إذن إضافة مخزنية (+)</option>
              <option value="صرف">إذن صرف مخزني (-)</option>
            </select>
          </div>
          <div>
            <label className="text-xs text-[#141414] block mb-1 font-semibold">الصنف المستهدف</label>
            {items.length > 0 ? (
              <select
                value={newStockVoucher.item}
                onChange={e => setNewStockVoucher({ ...newStockVoucher, item: e.target.value })}
                className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-2xl py-2 px-3 text-xs text-[#141414] focus:border-[#141414] focus:outline-none"
              >
                {items.map(it => (
                  <option key={it.id} value={it.name}>{it.sku} - {it.name} (رصيد: {it.currentStock})</option>
                ))}
              </select>
            ) : (
              <input
                type="text"
                required
                placeholder="اسم الصنف..."
                value={newStockVoucher.item}
                onChange={e => setNewStockVoucher({ ...newStockVoucher, item: e.target.value })}
                className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-2xl py-2 px-3 text-xs text-[#141414] focus:border-[#141414] focus:outline-none"
              />
            )}
          </div>
          <div>
            <label className="text-xs text-[#141414] block mb-1 font-semibold">الكمية *</label>
            <input
              type="number"
              required
              min="1"
              value={newStockVoucher.qty}
              onChange={e => setNewStockVoucher({ ...newStockVoucher, qty: e.target.value })}
              className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-2xl py-2 px-3 text-xs text-[#141414] font-bold focus:border-[#141414] focus:outline-none"
            />
          </div>
          <div>
            <label className="text-xs text-[#141414] block mb-1 font-semibold">تاريخ السند</label>
            <input
              type="date"
              value={newStockVoucher.date}
              onChange={e => setNewStockVoucher({ ...newStockVoucher, date: e.target.value })}
              className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-2xl py-2 px-3 text-xs text-[#141414] focus:border-[#141414] focus:outline-none"
            />
          </div>
          <div className="md:col-span-2">
            <label className="text-xs text-[#141414] block mb-1 font-semibold">السبب / الملاحظات</label>
            <input
              type="text"
              placeholder="مثال: توريد دفعة عقود جديدة / تسليم للعميل"
              value={newStockVoucher.reason}
              onChange={e => setNewStockVoucher({ ...newStockVoucher, reason: e.target.value })}
              className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-2xl py-2 px-3 text-xs text-[#141414] focus:border-[#141414] focus:outline-none"
            />
          </div>
        </div>
      </SmaccFormModal>

      {/* Fixed Asset Details Modal */}
      <SmaccFormModal
        isOpen={!!selectedAssetDetail}
        onClose={() => setSelectedAssetDetail(null)}
        onSubmit={() => setSelectedAssetDetail(null)}
        title={selectedAssetDetail ? `بطاقة الأصل الثابت: ${selectedAssetDetail.name} (${selectedAssetDetail.code})` : ''}
        subtitle="استعراض بيانات التكلفة الرأسمالية ومجمع الإهلاك وصافي القيمة الدفترية"
      >
        {selectedAssetDetail && (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-2 gap-3">
              <div className="p-3 rounded-2xl bg-[#f3f3f3] border border-[#e0e0e0]">
                <span className="text-[#707070] block">التصنيف المحاسبي</span>
                <strong className="text-[#141414] text-sm mt-0.5 block">{selectedAssetDetail.category}</strong>
              </div>
              <div className="p-3 rounded-2xl bg-[#f3f3f3] border border-[#e0e0e0]">
                <span className="text-[#707070] block">تاريخ الشراء والتشغيل</span>
                <strong className="text-[#141414] font-mono text-sm mt-0.5 block">{selectedAssetDetail.purchaseDate}</strong>
              </div>
              <div className="p-3 rounded-2xl bg-[#f3f3f3] border border-[#e0e0e0]">
                <span className="text-[#707070] block">التكلفة الرأسمالية</span>
                <strong className="text-[#141414] font-mono text-sm mt-0.5 block">{(Number(selectedAssetDetail.cost) || 0).toLocaleString()} ⃁</strong>
              </div>
              <div className="p-3 rounded-2xl bg-[#f3f3f3] border border-[#e0e0e0]">
                <span className="text-[#707070] block">مجمع الإهلاك ({Number(selectedAssetDetail.depreciationRate ?? selectedAssetDetail.depRate ?? 20)}% سنوياً)</span>
                <strong className="text-[#141414] font-mono text-sm mt-0.5 block">{(Number(selectedAssetDetail.accumulatedDepreciation ?? selectedAssetDetail.accumulatedDep) || 0).toLocaleString()} ⃁</strong>
              </div>
            </div>
            <div className="p-4 rounded-2xl bg-[#f3f3f3] border border-[#e0e0e0] text-[#141414] flex items-center justify-between">
              <div>
                <span className="text-[#707070] block">صافي القيمة الدفترية الحالية (Net Book Value)</span>
                <strong className="text-xl font-mono text-[#141414] mt-1 block">{(Number(selectedAssetDetail.bookValue ?? selectedAssetDetail.netBookValue) || 0).toLocaleString()} ⃁</strong>
              </div>
              <span className="px-3 py-1 rounded-full bg-[#f3f3f3] text-[#141414] border border-[#e0e0e0] font-bold">
                {selectedAssetDetail.status}
              </span>
            </div>
          </div>
        )}
      </SmaccFormModal>
    </div>
  );
};

export default SmaccInventoryAssetsPage;
