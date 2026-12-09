import React, { useState, useEffect, useRef } from 'react';
import { Badge } from '../components/ui/Badge';
import { BusinessIllustration } from '../components/common/BusinessIllustration';
import { CorporateAvatar } from '../components/common/CorporateAvatar';
import { exportData } from '../services/exportService';
import { shareViaWhatsApp } from '../services/quickShareService';
import { realErpDataStore } from '../services/realErpDataStore';
import { useAppStore } from '../stores/appStore';
import { useCompany } from '../contexts/CompanyContext';
import { isKasTradeCompany, scopeRecordsForCompany, tagKasRecords } from '../services/kasTradeScope';
import {
  captureInboundWhatsAppAsCrmLead,
  preparePdplCompliantBroadcast,
} from '../services/crmMarketingEngine';
import { getMarketingConsentRecords } from '../services/menaLegalComplianceService';
import { Client360DrawerModal } from '../components/crm/Client360DrawerModal';
import { MessageSquare, PhoneCall, Send, Search, FileSpreadsheet, FileText, Sparkles, Plus, X, Paperclip, ShieldCheck, UserCheck } from 'lucide-react';

interface WhatsAppChat {
  id: string;
  client_name: string;
  phone: string;
  last_message: string;
  time: string;
  unread_count: number;
  status: 'نشط' | 'مغلق';
}

const MOCK_CHATS: WhatsAppChat[] = [];

const PRESET_TEMPLATES = [
  { id: 't-1', title: 'تحديث حالة العقد', text: 'مرحباً بك! نود إبلاغك بأنه تم تحديث حالة عقدكم رقم (#RC-2026-0594) بنجاح إلى مرحلة (التفييز وإصدار التذكرة). يمكنك متابعة التحديثات عبر البوابة.' },
  { id: 't-2', title: 'إشعار وصول الرحلة', text: 'عميلنا العزيز، نود إشعاركم بوصول العاملة إلى مطار الملك خالد الدولي عبر الرحلة (SV-412) وسيتم إنهاء إجراءات الاستقبال فوراً.' },
  { id: 't-3', title: 'تأكيد سداد الفاتورة', text: 'تم استلام وتوثيق سند السداد الإلكتروني بنجاح بمبلغ (%AMOUNT% ⃁) وتم ترحيل القيد للفاتورة الضريبية ZATCA.' },
  { id: 't-4', title: 'تذكير انتهاء فترة التجربة (90 يوم)', text: 'نود تذكيركم بقرب انتهاء فترة الضمان والتجربة النظامية (90 يوماً). نرجو تقييم الخدمة أو إبلاغنا بأي ملاحظات.' }
];

const KAS_MOCK_CHATS: WhatsAppChat[] = tagKasRecords([]);

const KAS_PRESET_TEMPLATES = [
  { id: 'kt-1', title: 'إرسال عرض سعر تجاري', text: 'عميلنا الكريم، مرفق لكم عرض السعر المعتمد من شركة كاس للتجارة والمنافسات رقم (#QT-KAS-2026) شاملاً ضريبة القيمة المضافة.' },
  { id: 'kt-2', title: 'تأكيد شحن وتوريد الطلبية', text: 'نفيدكم بخروج شحنة التوريد من مستودعات كاس المركزية وجارٍ التسليم في الموعد المحدد.' },
  { id: 'kt-3', title: 'إشعار فاتورة ضريبية ZATCA', text: 'تم إصدار الفاتورة الضريبية المعتمدة بمبلغ (%AMOUNT% ⃁) عبر منظومة ZATCA المرحلة الثانية.' },
  { id: 'kt-4', title: 'تأكيد استلام دفعة تجارية', text: 'نشكر لكم سداد الدفعة المستحقة وتم قيد السند في حسابكم التجاري لدى شركة كاس.' },
];

const normalizeChat = (c: any): WhatsAppChat => ({
  id: String(c?.id || `chat-${Date.now()}`),
  client_name: String(c?.client_name || 'عميل واتساب'),
  phone: String(c?.phone || c?.sender_number || ''),
  last_message: String(c?.last_message || c?.message_text || ''),
  time: String(c?.time || (c?.created_at ? new Date(c.created_at).toLocaleTimeString('ar-SA', { hour: '2-digit', minute: '2-digit' }) : 'الآن')),
  unread_count: Number(c?.unread_count) || 0,
  status: c?.status || 'نشط',
});

export const WhatsAppInboxPage: React.FC = () => {
  const { addNotification } = useAppStore();
  const { activeCompanyId } = useCompany();
  const isKasTrade = isKasTradeCompany(activeCompanyId);
  const activePresetTemplates = isKasTrade ? KAS_PRESET_TEMPLATES : PRESET_TEMPLATES;
  const initialChatList = (isKasTrade ? KAS_MOCK_CHATS : MOCK_CHATS).map(normalizeChat);
  const [chats, setChats] = useState<WhatsAppChat[]>(initialChatList);
  const [activeChat, setActiveChat] = useState<WhatsAppChat | null>(initialChatList[0] ?? null);
  const [replyText, setReplyText] = useState('');
  const [attachedFile, setAttachedFile] = useState<File | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [searchFilter, setSearchFilter] = useState('');
  const [showNewChatModal, setShowNewChatModal] = useState(false);
  const [clientOptions, setClientOptions] = useState<any[]>([]);
  const [newChatName, setNewChatName] = useState('');
  const [newChatPhone, setNewChatPhone] = useState('');
  const [selected360Client, setSelected360Client] = useState<Record<string, unknown> | null>(null);

  const [messages, setMessages] = useState<Array<{ sender: string; text: string; time: string }>>([]);

  useEffect(() => {
    realErpDataStore.getRecords<WhatsAppChat>('whatsapp_messages', MOCK_CHATS).then(raw => {
      const scoped = scopeRecordsForCompany(raw, activeCompanyId, KAS_MOCK_CHATS);
      if (Array.isArray(scoped) && scoped.length > 0) {
        const normalized = scoped.map(normalizeChat);
        setChats(normalized);
        setActiveChat(normalized[0] ?? null);
      } else {
        setChats([]);
        setActiveChat(null);
      }
    });

    realErpDataStore.getRecords<any>('clients').then(clis => {
      const scopedClients = scopeRecordsForCompany(clis || [], activeCompanyId, []);
      if (scopedClients.length > 0) {
        setClientOptions(scopedClients);
      }
    });
  }, [activeCompanyId]);

  const handleSendWhatsAppWithFile = () => {
    if (!activeChat) return;
    const messageBody =
      replyText.trim() ||
      (isKasTrade
        ? 'مرحباً بكم من شركة كاس للتجارة والمنافسات، مرفق لكم المستند الرسمي المعتمد.'
        : 'مرحباً بكم من مجموعة السليم للاستقدام، مرفق لكم المستند الرسمي المعتمد.');

    shareViaWhatsApp({
      title: attachedFile
        ? `مراسلة رسمية مرفقة (${attachedFile.name})`
        : isKasTrade
        ? 'إشعار ومستند تجاري رسمي — شركة كاس للتجارة'
        : 'إشعار ومستند رسمي — مجموعة خالد السليم',
      recipientName: activeChat.client_name,
      recipientPhone: activeChat.phone,
      entityCode: activeCompanyId,
      moduleName: 'whatsapp_inbox',
      bodyText: messageBody,
      attachmentFile: attachedFile || undefined,
      attachmentFileName: attachedFile?.name,
    });

    const attachmentLabel = attachedFile ? ` [مرفق: ${attachedFile.name}]` : ' [مرفق: مستند PDF رسمي]';
    const newMsg = {
      sender: 'system',
      text: `${messageBody}${attachmentLabel}`,
      time: new Date().toLocaleTimeString('ar-SA', { hour: '2-digit', minute: '2-digit' }),
    };
    setMessages((prev) => [...prev, newMsg]);
    setReplyText('');
    setAttachedFile(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const isChatUnsubscribedPdpl = (phone: string): boolean => {
    const cleanDigits = String(phone || '').replace(/\D/g, '').slice(-9);
    if (cleanDigits.length !== 9) return false;
    return getMarketingConsentRecords().some(
      (r) =>
        r.status === 'unsubscribed' &&
        r.recipient.replace(/\D/g, '').slice(-9) === cleanDigits
    );
  };

  const handleCaptureChatAsCrmLead = async () => {
    if (!activeChat) return;
    const res = await captureInboundWhatsAppAsCrmLead({
      clientName: activeChat.client_name,
      phone: activeChat.phone,
      lastMessage: activeChat.last_message,
      companyId: activeCompanyId,
    });

    const autoReplyMsg = {
      sender: 'system',
      text: res.qualification.pdplSafeMessage,
      time: new Date().toLocaleTimeString('ar-SA', { hour: '2-digit', minute: '2-digit' }),
    };
    setMessages((prev) => [...prev, autoReplyMsg]);

    const updatedChat: WhatsAppChat = {
      ...activeChat,
      last_message: res.qualification.pdplSafeMessage,
      time: 'الآن',
    };
    setChats((prev) => prev.map((c) => (c.id === activeChat.id ? updatedChat : c)));
    setActiveChat(updatedChat);
    await realErpDataStore.updateRecord<WhatsAppChat>('whatsapp_messages', activeChat.id, updatedChat);

    addNotification({
      title: res.createdNew ? 'تحويل المحادثة إلى فرصة CRM مؤهلة' : 'تحديث تأهيل فرصة CRM المرتبطة',
      message:
        res.qualification.outcome === 'matched'
          ? `تم إسناد الفرصة إلى (${res.lead.assigned_to_name}) ومطابقة السيرة #${res.qualification.matchedCvCode}.`
          : `تم إسناد الفرصة إلى (${res.lead.assigned_to_name}) وقيد الطلب في قائمة الانتظار #${res.qualification.waitlistId}.`,
      type: 'success',
    });
  };

  const handleOpenChatClient360 = () => {
    if (!activeChat) return;
    const cleanDigits = String(activeChat.phone || '').replace(/\D/g, '').slice(-9);
    const matched =
      clientOptions.find(
        (c) =>
          cleanDigits.length === 9 &&
          String(c.phone || '').replace(/\D/g, '').slice(-9) === cleanDigits
      ) || {
        id: activeChat.id,
        company_id: activeCompanyId !== 'all' ? activeCompanyId : 'SAF',
        name: activeChat.client_name,
        phone: activeChat.phone,
        branch: 'فرع الرياض الرئيسي',
        type: isKasTrade ? 'شركة' : 'شخص',
        status: 'نشط',
      };
    setSelected360Client(matched);
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!replyText.trim() || !activeChat) return;

    const promotionalPattern = /خصم|عرض|كود|ترويج|باقة جديدة|احجز الآن/;
    if (promotionalPattern.test(replyText)) {
      const pdplCheck = preparePdplCompliantBroadcast({
        recipients: [{ name: activeChat.client_name, phoneOrEmail: activeChat.phone }],
        bodyTemplate: replyText,
        channel: 'whatsapp',
      });
      if (pdplCheck.approvedPayloads.length === 0) {
        addNotification({
          title: 'إيقاف رسالة ترويجية بموجب المادة 25 من نظام PDPL',
          message: `العميل (${activeChat.client_name}) ألغى موافقته التسويقية — يُسمح بالرسائل التشغيلية للعقود فقط.`,
          type: 'warning',
        });
        return;
      }
    }

    const newMsg = { sender: 'system', text: replyText, time: new Date().toLocaleTimeString('ar-SA', { hour: '2-digit', minute: '2-digit' }) };
    setMessages(prev => [...prev, newMsg]);
    const sentText = replyText;
    setReplyText('');

    const updatedChat: WhatsAppChat = { ...activeChat, last_message: sentText, time: 'الآن' };
    const updated = chats.map(c => c.id === activeChat.id ? updatedChat : c);
    setChats(updated);
    setActiveChat(updatedChat);

    try {
      await realErpDataStore.updateRecord<WhatsAppChat>('whatsapp_messages', activeChat.id, updatedChat);
    } catch (err) {
      console.warn('Could not persist chat message:', err);
    }
  };

  const handleStartNewChat = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newChatName || !newChatPhone) return;

    const formattedPhone = newChatPhone.startsWith('+') ? newChatPhone : `+966${newChatPhone.replace(/^0/, '')}`;
    const brandGreeting = isKasTrade ? 'شركة كاس للتجارة والمنافسات' : 'مجموعة السليم للاستقدام';
    const newChat: WhatsAppChat = {
      id: `chat-${Date.now()}`,
      client_name: newChatName,
      phone: formattedPhone,
      last_message: `مرحباً بك في ${brandGreeting}`,
      time: 'الآن',
      unread_count: 0,
      status: 'نشط',
    };

    const updated = [newChat, ...chats];
    setChats(updated);
    setActiveChat(newChat);
    setMessages([
      { sender: 'system', text: `مرحباً ${newChatName}، يسعدنا تواصلك مع ${brandGreeting}. كيف يمكننا مساعدتك اليوم؟`, time: new Date().toLocaleTimeString('ar-SA', { hour: '2-digit', minute: '2-digit' }) }
    ]);
    setShowNewChatModal(false);
    setNewChatName('');
    setNewChatPhone('');

    await realErpDataStore.addRecord<WhatsAppChat>('whatsapp_messages', newChat);
    addNotification({
      title: 'محادثة جديدة',
      message: `تم فتح محادثة فورية مع العميل (${newChatName}).`,
      type: 'success',
    });
  };

  const handleSelectTemplate = (templateText: string) => {
    setReplyText(templateText);
  };

  const filteredChats = chats.filter(c =>
    (c?.client_name || '').includes(searchFilter) ||
    (c?.phone || (c as any)?.sender_number || '').includes(searchFilter) ||
    (c?.last_message || (c as any)?.message_text || '').includes(searchFilter)
  );

  return (
    <div className="space-y-6">
      {/* Header Banner */}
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
          <div className="hidden sm:block">
            <BusinessIllustration type="whatsapp-chat" size="sm" showBackground={false} />
          </div>
          <div className="sm:hidden" style={{ width: '44px', height: '44px', borderRadius: '9999px', background: 'rgba(255,255,255,0.15)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#ffffff' }}>
            <PhoneCall className="w-5 h-5 text-[#141414]" />
          </div>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
              <span className="pill-tag-mint" style={{ fontSize: '11px' }}>WHATSAPP BUSINESS HUB</span>
            </div>
            <h1 className="display-sm" style={{ fontSize: '24px', fontWeight: 330, margin: '0', letterSpacing: '-0.02em', color: '#ffffff', fontFamily: 'var(--font-family-display)' }}>
              منظومة رسائل الواتساب الموحدة
            </h1>
            <p style={{ margin: '4px 0 0 0', fontSize: '13px', color: '#adadad', fontWeight: 420 }}>
              الرد الآلي والفوري، قوالب الإشعارات المعتمدة، وإرسال تنبيهات العقود والفواتير للعملاء
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            onClick={() => setShowNewChatModal(true)}
            className="button-white-pill flex items-center gap-1.5 "
            style={{ fontSize: '12px', padding: '6px 16px', minHeight: '38px', color: '#141414', backgroundColor: '#ffffff', fontWeight: 'bold' }}
          >
            <Plus className="w-4 h-4 text-[#141414]" />
            <span>+ محادثة جديدة مع عميل</span>
          </button>
          <button
            onClick={() => exportData('whatsapp_inbox', chats, 'excel', 'سجل محادثات الواتساب')}
            className="button-outline-on-dark"
            style={{ fontSize: '12px', padding: '6px 14px', minHeight: '38px' }}
          >
            <FileSpreadsheet className="w-4 h-4 ml-1 text-[#141414]" />
            <span>Excel</span>
          </button>
          <button
            onClick={() => exportData('whatsapp_inbox', chats, 'pdf', 'سجل محادثات الواتساب')}
            className="button-outline-on-dark"
            style={{ fontSize: '12px', padding: '6px 14px', minHeight: '38px' }}
          >
            <FileText className="w-4 h-4 ml-1 text-[#141414]" />
            <span>PDF</span>
          </button>
        </div>
      </div>

      {/* 4 Signature KPI Cards Row matching exact design screenshot */}
      <div className="stat-card-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))' }}>
        {/* Card 1: White Card */}
        <div className="card-pricing" style={{ padding: '24px', borderRadius: '16px', background: '#ffffff' }}>
          <span style={{ fontSize: '13px', color: '#707070', fontWeight: 550 }}>إجمالي المحادثات المسجلة</span>
          <div className="display-sm" style={{ fontSize: '36px', fontWeight: 330, color: '#141414', marginTop: '6px', letterSpacing: '-0.02em' }}>
            {chats.length} محادثات
          </div>
          <span className="pill-tag-shade" style={{ fontSize: '11px', marginTop: '10px' }}>سجل الرسائل المعتمد</span>
        </div>

        {/* Card 2: Pistachio Band Card */}
        <div className="card-pistachio-band" style={{ padding: '24px', borderRadius: '16px' }}>
          <span style={{ fontSize: '13px', color: '#141414', fontWeight: 550 }}>المحادثات النشطة الفورية</span>
          <div className="display-sm" style={{ fontSize: '36px', fontWeight: 330, color: '#141414', marginTop: '6px', letterSpacing: '-0.02em' }}>
            {chats.filter(c => c.status === 'نشط').length} نشطة
          </div>
          <span className="pill-tag-mint" style={{ fontSize: '11px', marginTop: '10px' }}>استجابة فورية أقل من دقيقة</span>
        </div>

        {/* Card 3: Pitch Black Featured Card */}
        <div className="card-pricing-featured" style={{ padding: '24px', borderRadius: '16px', background: '#141414', color: '#ffffff' }}>
          <span style={{ fontSize: '13px', color: '#adadad', fontWeight: 550 }}>إجمالي المحادثات المسجلة</span>
          <div className="display-sm" style={{ fontSize: '36px', fontWeight: 330, color: '#ffffff', marginTop: '6px', letterSpacing: '-0.02em' }}>
            {chats.reduce((s: number, c: any) => s + (Array.isArray(c.messages) ? c.messages.length : 1), 0)} رسالة
          </div>
          <span className="pill-tag-mint" style={{ fontSize: '11px', marginTop: '10px' }}>
            {isKasTrade ? 'قوالب معتمدة ZATCA والمبيعات' : 'قوالب معتمدة ZATCA & مساند'}
          </span>
        </div>

        {/* Card 4: White Card */}
        <div className="card-pricing" style={{ padding: '24px', borderRadius: '16px', background: '#ffffff' }}>
          <span style={{ fontSize: '13px', color: '#707070', fontWeight: 550 }}>نسبة المحادثات المغلقة</span>
          <div className="display-sm" style={{ fontSize: '36px', fontWeight: 330, color: '#141414', marginTop: '6px', letterSpacing: '-0.02em' }}>
            {chats.length > 0
              ? `${Math.round((chats.filter((c: any) => c.status === 'مغلقة' || c.status === 'تم الحل').length / chats.length) * 100)}%`
              : '—'}
          </div>
          <div className="w-full h-1.5 bg-[#f3f3f3] rounded-full overflow-hidden mt-2">
            <div
              className="h-full bg-[#141414] rounded-full transition-all"
              style={{
                width: chats.length > 0
                  ? `${Math.round((chats.filter((c: any) => c.status === 'مغلقة' || c.status === 'تم الحل').length / chats.length) * 100)}%`
                  : '0%',
              }}
            />
          </div>
          <span className="pill-tag-shade" style={{ fontSize: '11px', marginTop: '10px' }}>تتبع فوري للحالة الفعلية</span>
        </div>
      </div>

      {/* Preset Quick Templates Bar */}
      <div className="card-pricing flex items-center gap-2 overflow-x-auto" style={{ padding: '12px 16px', borderRadius: '16px', background: '#ffffff' }}>
        <div className="flex items-center gap-1 text-xs font-bold text-[#141414] whitespace-nowrap ml-2">
          <Sparkles className="w-3.5 h-3.5" />
          <span>قوالب سريعة:</span>
        </div>
        {activePresetTemplates.map((tmpl) => (
          <button
            key={tmpl.id}
            onClick={() => handleSelectTemplate(tmpl.text)}
            className="button-outline-on-light"
            style={{ padding: '4px 14px', fontSize: '11.5px', minHeight: '30px', whiteSpace: 'nowrap' }}
          >
            <span>{tmpl.title}</span>
          </button>
        ))}
      </div>

      {/* Main Chat Layout */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 h-[620px] bg-white rounded-3xl border border-[#e0e0e0]  overflow-hidden">
        {/* Left Side: Conversations List */}
        <div className="md:col-span-1 border-l border-[#e0e0e0] flex flex-col h-full bg-[#f3f3f3]">
          <div className="p-3.5 border-b border-[#e0e0e0] bg-white">
            <div className="relative">
              <Search className="w-3.5 h-3.5 absolute right-3 top-2.5 text-[#707070]" />
              <input
                type="text"
                aria-label="ابحث بالاسم أو الرقم"
                placeholder="ابحث بالاسم أو الرقم..."
                value={searchFilter}
                onChange={e => setSearchFilter(e.target.value)}
                className="w-full pl-3 pr-8 py-1.5 bg-[#f3f3f3] border border-[#e0e0e0] rounded-full text-xs font-sans text-[#141414] focus:outline-none focus:border-[#141414]"
              />
            </div>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-[#e0e0e0]">
            {filteredChats.length === 0 ? (
              <div className="p-6 text-center text-[#707070] text-xs flex flex-col items-center justify-center gap-2">
                <BusinessIllustration type="empty-search" size="sm" />
                <span>لا توجد محادثات مطابقة للبحث</span>
              </div>
            ) : (
              filteredChats.map((chat) => (
                <div
                  key={chat.id}
                  onClick={() => setActiveChat(chat)}
                  className={`p-3.5 transition-all cursor-pointer flex items-start gap-2.5 ${
                    activeChat?.id === chat.id
                      ? 'bg-[#f3f3f3] border-r-4 border-[#141414]'
                      : 'hover:bg-[#f3f3f3]'
                  }`}
                >
                  <CorporateAvatar
                    name={chat.client_name}
                    departmentId="crm"
                    size="sm"
                    status={chat.status === 'نشط' ? 'online' : 'none'}
                  />
                  <div className="flex-1 min-w-0">
                    <div className="flex justify-between items-start mb-1">
                      <span className="font-bold text-xs text-[#141414] truncate">{chat.client_name}</span>
                      <span className="text-[10px] font-mono text-[#707070] shrink-0">{chat.time}</span>
                    </div>
                    <div className="text-xs text-[#707070] truncate">{chat.last_message}</div>
                    <div className="flex items-center justify-between mt-2">
                      <span className="text-[11px] font-mono text-[#141414] font-bold">{chat.phone}</span>
                      {chat.unread_count > 0 && (
                        <span className="bg-[#141414] text-white text-[10px] font-bold px-1.5 py-0.5 rounded-full">
                          {chat.unread_count}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Right Side: Active Chat Box */}
        <div className="md:col-span-2 flex flex-col h-full bg-white">
          {!activeChat ? (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center gap-3 bg-[#f3f3f3]/40">
              <MessageSquare className="w-10 h-10 text-[#707070]" />
              <div className="text-sm font-bold text-[#141414]">لا توجد محادثة محددة حالياً</div>
              <p className="text-xs text-[#707070] max-w-sm">
                اختر محادثة من القائمة الجانبية أو ابدأ محادثة واتساب جديدة مع عميل.
              </p>
              <button
                type="button"
                onClick={() => setShowNewChatModal(true)}
                className="button-primary-pill flex items-center gap-1.5"
                style={{ padding: '6px 18px', minHeight: '36px', fontSize: '12px' }}
              >
                <Plus className="w-3.5 h-3.5" />
                <span>+ محادثة جديدة مع عميل</span>
              </button>
            </div>
          ) : (
            <>
              {/* Chat Header */}
              <div className="p-3.5 border-b border-[#e0e0e0] flex items-center justify-between bg-[#f3f3f3]">
                <div className="flex items-center gap-3">
                  <CorporateAvatar
                    name={activeChat.client_name}
                    departmentId="crm"
                    size="sm"
                    status="online"
                  />
                  <div>
                    <h2 className="font-bold text-xs text-[#141414]">{activeChat.client_name}</h2>
                    <span className="text-[11px] font-mono text-[#141414] font-bold">{activeChat.phone}</span>
                  </div>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="px-2.5 py-1 rounded-full bg-white border border-[#e0e0e0] text-[10px] font-bold text-[#141414] inline-flex items-center gap-1">
                    <ShieldCheck className="w-3 h-3" />
                    <span>
                      {isChatUnsubscribedPdpl(activeChat.phone)
                        ? 'تشغيلي فقط (ملغى تسويقياً PDPL)'
                        : 'موافقة PDPL نشطة'}
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleCaptureChatAsCrmLead()}
                    className="px-3 py-1 rounded-full bg-[#141414] text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer hover:bg-[#262626] transition-colors"
                    title="تحويل المحادثة إلى فرصة CRM وإسناد مندوب ومطابقة سيرة أو قائمة انتظار"
                  >
                    <UserCheck className="w-3.5 h-3.5" />
                    <span>تأهيل CRM ومطابقة سيرة</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleOpenChatClient360}
                    className="button-outline-on-light inline-flex items-center gap-1 cursor-pointer"
                    style={{ minHeight: '30px', padding: '4px 12px', fontSize: '11px' }}
                  >
                    <span>ملف 360°</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleSendWhatsAppWithFile}
                    className="button-outline-on-light inline-flex items-center gap-1.5 cursor-pointer"
                    style={{ minHeight: '30px', padding: '4px 12px', fontSize: '11px' }}
                    title="توليد ملف PDF رسمي وإرساله مع النص عبر WhatsApp"
                  >
                    <PhoneCall className="w-3.5 h-3.5 text-[#141414]" />
                    <span>إرسال واتساب (PDF + نص)</span>
                  </button>
                  <Badge text="متصل بـ WhatsApp Cloud API" type="gold" />
                </div>
              </div>

              {/* Messages Body */}
              <div className="flex-1 p-4 overflow-y-auto space-y-3 bg-[#f3f3f3]">
                {messages.map((msg, idx) => (
                  <div
                    key={idx}
                    className={`flex flex-col ${msg.sender === 'system' ? 'items-start' : 'items-end'}`}
                  >
                    <div
                      className={`max-w-[80%] p-3.5 rounded-2xl text-xs leading-relaxed ${
                        msg.sender === 'system'
                          ? 'bg-[#141414] text-white rounded-br-sm '
                          : 'bg-white text-[#141414] rounded-bl-sm border border-[#e0e0e0]'
                      }`}
                    >
                      {msg.text}
                    </div>
                    <span className="text-[10px] text-[#707070] mt-1 px-1 font-mono">{msg.time}</span>
                  </div>
                ))}
              </div>

              {/* Reply Form */}
              <form onSubmit={handleSendMessage} className="p-3 border-t border-[#e0e0e0] bg-white space-y-2">
                {attachedFile && (
                  <div className="flex items-center justify-between px-3 py-1.5 rounded-full bg-[#f3f3f3] border border-[#e0e0e0] text-[11px]">
                    <span className="font-bold text-[#141414] truncate">
                      ملف مرفق جاهز للإرسال مع النص: {attachedFile.name}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setAttachedFile(null);
                        if (fileInputRef.current) fileInputRef.current.value = '';
                      }}
                      className="text-[#707070] hover:text-[#141414] p-0.5 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
                <div className="flex items-center gap-2 flex-wrap">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".pdf,.png,.jpg,.jpeg,.doc,.docx,.xlsx"
                    onChange={(e) => setAttachedFile(e.target.files?.[0] || null)}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="button-outline-on-light cursor-pointer"
                    style={{ padding: '6px 12px', minHeight: '36px', fontSize: '11.5px' }}
                    title="إرفاق ملف مخصص (أو اتركه فارغاً لتوليد PDF رسمي تلقائياً)"
                  >
                    <Paperclip className="w-3.5 h-3.5 ml-1" />
                    <span>{attachedFile ? 'تغيير الملف' : 'إرفاق ملف'}</span>
                  </button>
                  <input
                    type="text"
                    aria-label="اكتب ردك للعميل أو اختر قالباً جاهزاً من الأعلى"
                    placeholder="اكتب ردك للعميل أو اختر قالباً جاهزاً من الأعلى..."
                    value={replyText}
                    onChange={e => setReplyText(e.target.value)}
                    className="flex-1 min-w-[180px] px-4 py-2 bg-[#f3f3f3] border border-[#e0e0e0] rounded-full text-xs text-[#141414] focus:outline-none focus:border-[#141414]"
                  />
                  <button
                    type="button"
                    onClick={handleSendWhatsAppWithFile}
                    className="button-outline-on-light cursor-pointer"
                    style={{ padding: '6px 14px', minHeight: '36px', fontSize: '11.5px' }}
                    title="إرسال ملف PDF الرسمي + النص عبر واتساب"
                  >
                    <FileText className="w-3.5 h-3.5 ml-1" />
                    <span>واتساب (PDF + نص)</span>
                  </button>
                  <button
                    type="submit"
                    className="button-primary-pill"
                    style={{ padding: '6px 18px', minHeight: '36px', fontSize: '12px' }}
                  >
                    <Send className="w-3.5 h-3.5 ml-1" />
                    <span>إرسال</span>
                  </button>
                </div>
              </form>
            </>
          )}
        </div>
      </div>

      {/* New Chat Modal */}
      {showNewChatModal && (
        <div role="dialog" aria-modal="true" onClick={() => setShowNewChatModal(false)} className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[2000] flex items-center justify-center p-4">
          <div onClick={(e) => e.stopPropagation()} className="w-full max-w-md bg-white rounded-[24px] border border-[#e0e0e0] font-sans max-h-[90vh] overflow-y-auto">
            <div className="p-5 bg-[#f3f3f3] border-b border-[#e0e0e0] text-[#141414] flex items-center justify-between">
              <h3 className="font-bold text-sm text-[#141414] flex items-center gap-2">
                <PhoneCall className="w-4 h-4 text-[#141414]" />
                <span>بدء محادثة واتساب جديدة مع عميل</span>
              </h3>
              <button
                onClick={() => setShowNewChatModal(false)}
                className="p-1 rounded-full text-[#707070] hover:text-[#141414] hover:bg-[#262626] transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleStartNewChat} className="p-6 space-y-4">
              {/* Quick Select From CRM Clients */}
              {clientOptions.length > 0 && (
                <div>
                  <label className="block text-xs font-semibold text-[#141414] mb-1">
                    اختر عميلاً مسجلاً في المنظومة (اختياري)
                  </label>
                  <select
                    onChange={e => {
                      const selected = clientOptions.find(c => c.id === e.target.value);
                      if (selected) {
                        setNewChatName(selected.name);
                        setNewChatPhone(selected.phone);
                      }
                    }}
                    className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-2xl py-2 px-3 text-xs text-[#141414] focus:border-[#141414] focus:outline-none"
                    defaultValue=""
                  >
                    <option value="" disabled>-- اختر من قائمة العملاء --</option>
                    {clientOptions.map((c: any) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.phone})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-[#141414] mb-1">اسم العميل *</label>
                <input
                  type="text"
                  placeholder="مثال: خالد بن فهد العتيبي"
                  value={newChatName}
                  onChange={e => setNewChatName(e.target.value)}
                  className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-2xl py-2 px-3 text-xs text-[#141414] focus:border-[#141414] focus:outline-none"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#141414] mb-1">رقم الجوال (واتساب) *</label>
                <input
                  type="text"
                  placeholder="05XXXXXXXX أو +9665XXXXXXXX"
                  value={newChatPhone}
                  onChange={e => setNewChatPhone(e.target.value)}
                  className="w-full bg-[#f3f3f3] border border-[#e0e0e0] rounded-2xl py-2 px-3 text-xs text-[#141414] font-mono focus:border-[#141414] focus:outline-none"
                  required
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#e0e0e0]">
                <button
                  type="button"
                  onClick={() => setShowNewChatModal(false)}
                  className="button-outline-on-light text-xs font-bold"
                  style={{ minHeight: '34px', padding: '6px 16px' }}
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="button-primary-pill text-xs font-bold"
                  style={{ minHeight: '34px', padding: '6px 20px', background: '#141414', color: '#ffffff', borderColor: '#141414' }}
                >
                  بدء المحادثة الآن
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      <Client360DrawerModal
        client={selected360Client}
        onClose={() => setSelected360Client(null)}
      />
    </div>
  );
};

export default WhatsAppInboxPage;
