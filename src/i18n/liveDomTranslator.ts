import { TRANSLATIONS } from './languages';

const ARABIC_CHAR_REGEX = /[\u0600-\u06FF]/;
const CACHE_STORAGE_PREFIX = 'erp-live-i18n-v2-';
const LEGACY_CACHE_PREFIX = 'erp-live-i18n-v1-';

/**
 * High-frequency exact Arabic -> English ERP phrase dictionary for 0ms synchronous translation.
 * Strictly full-phrase exact entries (no destructive partial Arabic substring replacements).
 */
const AR_EXACT_EN: Record<string, string> = {
  // Common Statuses & Badges
  'نشط': 'Active',
  'نشطة': 'Active',
  'مفعل': 'Enabled',
  'مفعّل': 'Enabled',
  'معتمد': 'Approved',
  'معتمدة': 'Approved',
  'مكتمل': 'Completed',
  'مكتملة': 'Completed',
  'معلق': 'Pending',
  'معلقة': 'Pending',
  'قيد المراجعة': 'Under Review',
  'قيد الإجراء': 'In Progress',
  'بانتظار الاعتماد': 'Awaiting Approval',
  'تحت التقييم': 'Under Evaluation',
  'قيد التقييم': 'Pending Review',
  'مرفوض': 'Rejected',
  'مستبعد': 'Rejected',
  'ملغي': 'Cancelled',
  'مسودة': 'Draft',
  'ساري': 'Valid',
  'سارية': 'Valid',
  'متاح': 'Available',
  'متوفر': 'Available',
  'محظور': 'Blocked',
  'متأخر': 'Overdue',
  'عاجل': 'Urgent',
  'حرج': 'Critical',
  'مرتفع': 'High',
  'متوسط': 'Medium',
  'منخفض': 'Low',
  'عادي': 'Normal',
  'جديد': 'New',
  'الكل': 'All',
  'غير محدد': 'Unspecified',
  'متصل': 'Connected',
  'وضع عدم الاتصال': 'Offline Mode',
  'متأهل': 'Qualified',
  'متأهل ✓': 'Qualified ✓',
  'احتياط': 'Waitlist',
  'مؤهل': 'Qualified',
  'تأهيل': 'Qualify',
  'تأهيل ✓': 'Qualify ✓',

  // Common Actions & Buttons
  'إلغاء': 'Cancel',
  'إغلاق': 'Close',
  'حفظ': 'Save',
  'تعديل': 'Edit',
  'حذف': 'Delete',
  'إنشاء': 'Create',
  'إضافة': 'Add',
  'تصدير': 'Export',
  'طباعة': 'Print',
  'بحث': 'Search',
  'تحديث': 'Refresh',
  'معاينة': 'Preview',
  'اعتماد': 'Approve',
  'رفض': 'Reject',
  'إرسال': 'Send',
  'تأكيد': 'Confirm',
  'رجوع': 'Back',
  'التالي': 'Next',
  'السابق': 'Previous',
  'تفاصيل': 'Details',
  'عرض الكل': 'View All',
  'تصفية': 'Filter',
  'مسح الفلاتر': 'Clear Filters',
  'إعادة ضبط الفلاتر': 'Reset Filters',
  'مزامنة الآن': 'Sync Now',
  'تسجيل الخروج': 'Sign Out',
  'تسجيل الخروج من القسم': 'Sign Out of Department',
  'تعميم للكل': 'Apply to All',
  'نسخ النص': 'Copy Text',
  'إرسال واتساب': 'Send WhatsApp',
  'إرسال بريد': 'Send Email',
  'إرسال للكل': 'Send All',
  'تم': 'Done',
  'ملوّن': 'Theme',
  'ملون': 'Theme',
  'تكبير الشاشة': 'Display Scale',
  'المركز الإداري': 'Admin Center',
  'قسم الموارد البشرية والرواتب': 'HR & Payroll Department',

  // Common Table Headers & Fields
  'الحالة': 'Status',
  'الإجراءات': 'Actions',
  'التاريخ': 'Date',
  'الجنسية': 'Nationality',
  'المهنة': 'Profession',
  'المسمى الوظيفي': 'Job Title',
  'المبلغ': 'Amount',
  'الإجمالي': 'Total',
  'الإجمالي شامل الضريبة': 'Total (Incl. VAT)',
  'ضريبة القيمة المضافة (15%)': 'VAT (15%)',
  'الكمية': 'Quantity',
  'البيان': 'Description',
  'الملاحظات': 'Notes',
  'اسم العميل': 'Client Name',
  'العميل': 'Client',
  'اسم الموظف': 'Employee Name',
  'الموظف': 'Employee',
  'اسم العاملة': 'Worker Name',
  'العاملة': 'Worker',
  'رقم الجوال': 'Mobile Number',
  'البريد الإلكتروني': 'Email Address',
  'رقم الجواز': 'Passport No.',
  'رقم العقد': 'Contract No.',
  'رقم الفاتورة': 'Invoice No.',
  'رقم الطلب': 'Order No.',
  'الرقم المرجعي': 'Reference No.',
  'الفرع': 'Branch',
  'المسؤول': 'Assignee',
  'المكتب الخارجي': 'Foreign Agency',
  'مكتب خارجي': 'Foreign Agency',
  'القسم / الإدارة': 'Department',
  'جميع الحالات': 'All Statuses',
  'جميع الإدارات': 'All Departments',
  'جميع الموظفين': 'All Employees',
  'شامل البدلات': 'Incl. Allowances',
  'مطابق لمدد و GOSI': 'Mudad & GOSI Compliant',
  'الأقسام الفرعية': 'Sub-Modules',

  // HR Module Header, KPIs, Group Tabs & Sub-Tabs
  'إدارة الموارد البشرية ومسيرات الرواتب (WPS)': 'Human Resources & Payroll Management (WPS)',
  'إدارة الموارد البشرية ومسيرات الرواتب': 'Human Resources & Payroll Management',
  'شؤون الموظفين، مسير الرواتب، حافظة التواقيع، حماية الأجور، وتقييم الأداء':
    'Employee Affairs, Payroll Runs, Signatures Vault, Wage Protection & Performance',
  'إدراج موظف جديد': 'Add New Employee',
  'ما أضفته أنا': 'My Additions',
  'إدارة المسميات': 'Job Titles',
  'جدولة المعاينات وإشعار القدوم': 'Interview Scheduling & Arrival Alerts',
  'بريد الموارد البشرية (HR@kas.sa)': 'HR Email (HR@kas.sa)',
  'ملف حماية الأجور (.SIF)': 'WPS File (.SIF)',
  'أدوات الموارد البشرية السريعة': 'Quick HR Tools',
  'إجمالي الكادر الوظيفي': 'Total Workforce',
  'إجمالي المسير الشهري': 'Total Monthly Payroll',
  'الطلبات والإجراءات': 'Requests & Actions',
  'التوثيق والامتثال (WPS)': 'Documentation & Compliance (WPS)',
  'شؤون الموظفين والعقود': 'Employee Affairs & Contracts',
  'الرواتب والمستحقات': 'Payroll & Entitlements',
  'الطلبات والجزاءات': 'Requests & Sanctions',
  'المواهب وتقييم 360° وإخلاء الطرف': 'Talent, 360° Reviews & Offboarding',
  'الامتثال والتنبيهات ونطاقات': 'Compliance, Alerts & Nitaqat',
  'سجل الموظفين': 'Employee Directory',
  'رفع جدول المعاينات وتنسيق أوقات القدوم (واتس + بريد)':
    'Interview Schedule Upload & Arrival Alerts (WhatsApp + Email)',
  'شاشات العرض الموصولة بالشبكة (Live LAN)': 'Connected Display Screens (Live LAN)',
  'شاشات العرض الموصولة بالشبكة (رادار البث الذكي)': 'Connected Display Screens (Smart Broadcast Radar)',
  'أجهزة البصمة والشبكة (رادار أجهزة البصمة)': 'Biometric Devices & Network (ADMS Radar)',
  'الترقيات والدرجات': 'Promotions & Grades',
  'الهيكل التنظيمي ومقيم والخطابات': 'Org Chart, Muqeem & Letters',
  'مراسلات وقوالب بريد الموارد البشرية — HR@kas.sa': 'HR Email Studio & Templates — HR@kas.sa',
  'الترحيب بالموظف الجديد وشاشات العرض الذكية (TV)': 'New Employee Welcome & Smart Signage (TV)',
  'الترحيب بالموظف الجديد وشاشات العرض الذكية': 'New Employee Welcome & Smart Signage',
  'حافظة التواقيع': 'Signatures Vault',
  'أسطول العمالة والتشغيل': 'Workforce & Operations Fleet',
  'بحث موحد بالاسم، الكود، الهوية، أو المسمى...': 'Search by name, code, ID, or job title...',
  'بحث بالاسم، الكود، الهوية، أو المسمى...': 'Search by name, code, ID, or job title...',
  'البريد المؤسسي المباشر': 'Direct Corporate Email',
  'بوابة الخدمة الذاتية للموظف والمدير (ESS)': 'Employee & Manager Self-Service (ESS)',
  'بوابة الخدمة الذاتية للموظف والمدير': 'Employee & Manager Self-Service',

  // HR Interview Scheduler Hub (Multi-Stage + Bilingual + Company Name)
  'جدولة المعاينات وتأهيل المرشحين للمرحلة الثانية وما بعدها':
    'Interview Scheduling & Multi-Stage Candidate Qualification',
  'ارفع جدول المعاينة، ونسّق أوقات القدوم بناءً على إجمالي الزمن، ثم رشّح المتأهلين بنقرة واحدة إلى قسم المرحلة الثانية والثالثة وما بعدها مع إرسال المواعيد عبر الواتساب والبريد.':
    'Upload the interview sheet, coordinate exact arrival times by total duration, promote qualified candidates to Stage 2, 3 & beyond in one click, and dispatch via WhatsApp & Email.',
  'تنزيل قالب الجدول (.xlsx)': 'Download Sheet Template (.xlsx)',
  'لصق مباشر من Excel': 'Direct Paste from Excel',
  'إضافة مرشح يدوياً': 'Add Candidate Manually',
  'رفع جدول المعاينة (Excel / CSV)': 'Upload Interview Sheet (Excel / CSV)',
  'مراحل المعاينات وأقسام المتأهلين': 'Interview Stages & Qualified Sections',
  'المرحلة الأولى: المعاينة والفرز الأولي': 'Stage 1: Initial Interview & Screening',
  'المرحلة الثانية: المقابلة الفنية والعملية': 'Stage 2: Technical & Practical Interview',
  'المرحلة الثالثة: المقابلة النهائية مع الإدارة': 'Stage 3: Final Management Interview',
  'المرحلة الرابعة: المطابقة والعرض الوظيفي': 'Stage 4: Verification & Job Offer',
  'المرحلة الخامسة: الاعتماد النهائي والمباشرة': 'Stage 5: Final Approval & Onboarding',
  'مرشحو المرحلة الحالية': 'Current Stage Candidates',
  'المتأهلون للمرحلة التالية': 'Qualified for Next Stage',
  'إجمالي زمن المرحلة': 'Total Stage Duration',
  'زمن المعاينة الواحدة': 'Single Interview Slot',
  'إشعارات المرحلة المرسلة': 'Stage Notifications Sent',
  'اسم الشركة في الرسالة المرسلة (واتساب + بريد إلكتروني)':
    'Company Name in Sent Messages (WhatsApp + Email)',
  'لغة رسائل الواتساب والبريد المرسلة': 'WhatsApp & Email Message Language',
  'باللغتين (عربي + إنجليزي)': 'Bilingual (AR + EN)',
  'باللغتين (عربي + EN)': 'Bilingual (AR + EN)',
  'تلقائي حسب الجنسية': 'Auto by Nationality',
  'عربي فقط': 'Arabic Only',
  'تُرسل كل رسالة بالعربية والإنجليزية معاً لضمان الوضوح لكل الجنسيات':
    'Every message is sent in both Arabic & English for all nationalities',
  'تحديد تلقائي: الجنسيات العربية بالعربي، وغير العربية بالإنجليزية':
    'Auto-detect: Arabic for Arab nationalities, English for non-Arab nationalities',
  'إرسال جميع الرسائل باللغة العربية فقط': 'Send all messages in Arabic only',
  'تاريخ المعاينة': 'Interview Date',
  'وقت بدء الجلسة': 'Session Start Time',
  'إجمالي زمن المعاينة (بالدقائق)': 'Total Duration (Minutes)',
  'فاصل بين كل معاينة (دقائق)': 'Break Between Slots (Mins)',
  'الحضور قبل الموعد (دقائق)': 'Early Arrival Lead (Mins)',
  'مقر المعاينة الافتراضي للمرحلة': 'Default Stage Venue / Location',
  'اللجنة المختصة بالمرحلة': 'Stage Interview Committee',
  'زمن القدوم بالضبط': 'Exact Arrival Time',
  'فترة المعاينة والمدة': 'Interview Slot & Duration',
  'التقييم والتأهل للمرحلة التالية': 'Evaluation & Next-Stage Qualification',
  'حالة الإبلاغ': 'Notification Status',
  'إرسال الإشعار بالموعد': 'Send Appointment Notice',
  'تأهيل جميع المعروضين': 'Qualify All Visible',
  'بحث في مرشحي المرحلة...': 'Search stage candidates...',
  'مساواة المدد تلقائياً': 'Equalize Durations Automatically',
  'استعادة القالب القياسي للمرحلة': 'Restore Standard Stage Template',

  // Nationalities & Countries
  'الفلبين': 'Philippines',
  'إثيوبيا': 'Ethiopia',
  'اثيوبيا': 'Ethiopia',
  'إندونيسيا': 'Indonesia',
  'كينيا': 'Kenya',
  'أوغندا': 'Uganda',
  'الهند': 'India',
  'سريلانكا': 'Sri Lanka',
  'بنغلاديش': 'Bangladesh',
  'باكستان': 'Pakistan',
  'نيبال': 'Nepal',
  'السعودية': 'Saudi Arabia',
  'سعودي': 'Saudi',

  // Professions
  'عاملة منزلية': 'Domestic Worker',
  'سائق خاص': 'Private Driver',
  'ممرضة منزلية': 'Home Nurse',
  'طباخ منزلي': 'Home Chef',
  'حارس منزلي': 'Home Guard',

  // Accounting & Finance
  'مدين': 'Debit',
  'دائن': 'Credit',
  'قبض': 'Receipt',
  'صرف': 'Payment',
  'أصول': 'Assets',
  'خصوم': 'Liabilities',
  'إيرادات': 'Revenues',
  'مصروفات': 'Expenses',
  'تحويل بنكي': 'Bank Transfer',
  'نقدي': 'Cash',
  'مصرف الراجحي': 'Al Rajhi Bank',
  'البنك الأهلي السعودي': 'Saudi National Bank (SNB)',
  'بنك الرياض': 'Riyad Bank',
  'مصرف الإنماء': 'Alinma Bank',
  'قائمة المركز المالي (ميزانية)': 'Statement of Financial Position (Balance Sheet)',
  'الإدارة المالية': 'Financial Management',
  'الموارد البشرية': 'Human Resources',

  // Shelter & Operations
  'داخل الإيواء': 'Inside Shelter',
  'خرجت للعميل': 'Delivered to Client',
  'متاحة لنقل الخدمات': 'Available for Transfer',
  'بانتظار نقل الخدمات': 'Awaiting Sponsorship Transfer',
  'مرحلة الترحيل': 'Repatriation Stage',
  'ترغب بالعمل': 'Willing to Work',
  'لا ترغب بالعمل': 'Unwilling to Work',
  'تم التعاقد': 'Contracted',
  'نقل خدمات': 'Sponsorship Transfer',
  'استقدام': 'Recruitment',
  'تأجير': 'Rental',
  'مساند': 'Musaned',

  // Branches & Corporate Entities
  'الفرع الرئيسي - الرياض': 'Main Branch - Riyadh',
  'فرع الرياض الرئيسي': 'Riyadh Main Branch',
  'الفرع الرئيسي': 'Main Branch',
  'فرع الرياض (التخصصي)': 'Riyadh Branch (Takhassusi)',
  'فرع الرياض': 'Riyadh Branch',
  'فرع جدة': 'Jeddah Branch',
  'فرع الدمام': 'Dammam Branch',
  'فرع خميس مشيط': 'Khamis Mushait Branch',
  'الرياض': 'Riyadh',
  'جدة': 'Jeddah',
  'الدمام': 'Dammam',
  'خميس مشيط': 'Khamis Mushait',
  'الشيخ خالد بن عبدالعزيز السليم': 'Sheikh Khalid bin Abdulaziz Al-Sulaim',
  'رئيس مجلس الإدارة': 'Chairman of the Board',
  'فارس': 'Faris',
  'نُورة': 'Noura',
  'فارس — مستشار': 'Faris — Advisor',
  'أهلاً بك! أنا فارس، المستشار التنفيذي': 'Welcome! I am Faris, Executive Advisor',

  // Screen & Module Titles from SLUG_ARABIC_TITLES
  'الرئيسية (لوحة المؤشرات التنفيذية)': 'Home (Executive KPI Dashboard)',
  'لوحة المؤشرات التنفيذية': 'Executive KPI Dashboard',
  'مركز القيادة الموحد للمجموعة': 'Unified Group Command Center',
  'لوحة الرقابة العليا والحوكمة': 'Supreme Governance & Audit Dashboard',
  'مركز الإدارة المالية والمحاسبية الموحد': 'Unified Financial & Accounting Hub',
  'شجرة الحسابات والأستاذ العام': 'Chart of Accounts & General Ledger',
  'سندات القبض والصرف والتسويات البنكية': 'Receipt, Payment Vouchers & Bank Reconciliation',
  'إدارة المخزون والأصول الثابتة': 'Inventory & Fixed Assets Management',
  'الأقسام المالية والمحاسبية الستة': 'Six Core Financial & Accounting Modules',
  'إعدادات موظفي وصلاحيات المالية': 'Finance Staff & Permissions Settings',
  'لوحة المؤشرات والقوائم المالية': 'Financial KPIs & Statements Dashboard',
  'الإدارة المالية والمحاسبة العامة': 'Financial Management & General Accounting',
  'ميزان المراجعة بالمجاميع والأرصدة': 'Trial Balance (Totals & Balances)',
  'قائمة الدخل والأرباح والخسائر': 'Income Statement (Profit & Loss)',
  'الفوترة الإلكترونية ZATCA المرحلة الثانية': 'ZATCA E-Invoicing Phase 2',
  'فواتير المبيعات والعقود الضريبية': 'Sales & Tax Contract Invoices',
  'قيود اليومية المزدوجة والترحيل': 'Double-Entry Journal Vouchers & Posting',
  'العهد المالية وطلبات الصرف': 'Financial Custodies & Payment Requests',
  'مراكز التكلفة وتوزيع المشاريع': 'Cost Centers & Project Allocation',
  'العهد النقدية والعينية للموظفين': 'Employee Cash & Asset Custodies',
  'إدارة عقود الاستقدام الموحدة (مساند)': 'Unified Musaned Recruitment Contracts',
  'عقود الاستقدام الموثقة (مساند)': 'Authenticated Musaned Recruitment Contracts',
  'إنشاء عقد استقدام مساند جديد': 'Create New Musaned Recruitment Contract',
  'عقود الاستقدام السارية': 'Active Recruitment Contracts',
  'الربط المباشر مع منصة مساند': 'Direct Musaned Portal Integration',
  'طلبات الاستقدام والحجوزات (SLA)': 'Recruitment Orders & Bookings (SLA)',
  'طلبات الاستقدام قيد الإجراء': 'In-Progress Recruitment Orders',
  'تفاويض إنجاز والتأشيرات والغرف التجارية': 'Enjaz Delegations, Visas & Chamber of Commerce',
  'نقل الخدمات والتنازل وفترة التجربة': 'Sponsorship Transfer & Probation Period',
  'متابعة فترة التجربة (90 يوماً)': '90-Day Probation Period Tracking',
  'إدارة حركة السفر والرحلات والمطارات': 'Flight, Travel & Airport Reception Management',
  'تفويج العاملات الجماعي وجدولة الاستقبال': 'Group Worker Dispatch & Reception Scheduling',
  'إدارة عقود التأجير والتشغيل المرن': 'Flexible Rental & Operations Management',
  'سجل عقود التأجير والتشغيل المرن': 'Flexible Rental Contracts Register',
  'إضافة عقد تأجير مرن جديد': 'Create New Flexible Rental Contract',
  'باقات وأسعار التأجير المعتمدة': 'Approved Rental Packages & Pricing',
  'تشغيل وجدولة السائقين': 'Drivers Operations & Scheduling',
  'تشغيل العمالة المنزلية بالساعة والشهر': 'Hourly & Monthly Domestic Workers Operations',
  'سير التأجير الجاهزة للتسليم الفوري': 'Rental CVs Ready for Immediate Handover',
  'عقود التأجير المرتجعة والتسويات': 'Returned Rental Contracts & Settlements',
  'مسار الفرز والتوظيف المؤسسي الذكي (ATS)': 'Smart Enterprise ATS Recruitment Pipeline',
  'بنك السير الذاتية والمرشحين المعتمد': 'Certified Candidate CV Bank',
  'إضافة سيرة ذاتية ومسح جواز السفر': 'Add Candidate CV & Passport OCR Scan',
  'إدارة المكاتب والوكالات الخارجية': 'Foreign Offices & Agencies Management',
  'عقود وحصص الوكالات الدولية': 'International Agency Contracts & Quotas',
  'كشوف حسابات الوكلاء الخارجيين': 'Foreign Agents Account Statements',
  'حوالات المكاتب والوكالات الدولية': 'International Agency Remittances',
  'بوابة الشركاء والوكالات الخارجية': 'Foreign Partners & Agencies Portal',
  'استيراد دفعات السير الذاتية من الوكلاء': 'Batch CV Import from Foreign Agents',
  'سجل الموظفين والملفات الوظيفية (HR)': 'Employee Directory & Personnel Files (HR)',
  'مسيرات الرواتب وحماية الأجور (WPS)': 'Payroll Runs & Wage Protection System (WPS)',
  'عقود قوى والتأمينات الاجتماعية (GOSI)': 'Qiwa Contracts & Social Insurance (GOSI)',
  'الإجازات والاستحقاقات ونهاية الخدمة': 'Leaves, Entitlements & End of Service (EOSB)',
  'سجل الحضور والانصراف والبصمة الذكية': 'Biometric Attendance & Shifts Register',
  'رادار الإنتاجية والنبض الوظيفي الذكي': 'Smart Workforce Productivity & Pulse Radar',
  'منظومة متابعة النقرات والإنتاجية الذكية': 'Smart Clicks & Workforce Activity Tracker',
  'دليل الهيكلية والأقسام التخصصية للفروع': 'Branch Organizational Structure & Departments',
  'دليل الهيكلية والأقسام التخصصية للشركات والفروع': 'Corporate & Branch Organizational Directory',
  'سجل العملاء وأصحاب العمل (CRM)': 'Clients & Employers Register (CRM)',
  'كبار العملاء وحسابات VIP': 'VIP Clients & Key Accounts',
  'عملاء قطاع الأعمال والشركات (B2B)': 'Corporate & B2B Clients',
  'مركز علاقات العملاء والشكاوى ومؤشر SLA': 'Customer Care, Complaints & SLA Center',
  'صندوق الواتساب المؤسسي الموحد': 'Unified Enterprise WhatsApp Inbox',
  'مركز الاتصال الموحد وقنوات التراسل': 'Unified Contact Center & Messaging Channels',
  'سجل الإشعارات والرسائل النصية (SMS)': 'Notifications & SMS Dispatch Log',
  'بوابة الخدمة الذاتية للعملاء': 'Client Self-Service Portal',
  'تحليلات زوار المنصة وطلبات البوابة': 'Portal Visitor Analytics & Online Leads',
  'بوابة مراكز الإيواء والتسكين (دار الرواد)': 'Ewaa Shelter & Welfare Hub (Dar Al-Ruwad)',
  'منظومة إدارة مركز الإيواء الشاملة (HRSD)': 'Comprehensive HRSD Shelter Management Suite',
  'سجل العاملات داخل مركز الإيواء': 'Workers Inside Shelter Register',
  'إدارة الغرف والأجنحة والأسرة': 'Rooms, Wings & Bed Capacity Management',
  'الإعاشة اليومية والرعاية الصحية': 'Daily Catering & Healthcare Log',
  'العاملات الجاهزات لنقل الكفالة': 'Workers Ready for Sponsorship Transfer',
  'إجراءات السفر والترحيل النظامي': 'Travel & Authorized Repatriation Procedures',
  'أرشيف الخروج النهائي والمخالصات': 'Final Exit & Clearance Archive',
  'منظومة شركة كاس للمنافسات والمشاريع (KAS Suite)': 'KAS Tenders & Government Projects Suite',
  'منافسات اعتماد وجداول الكميات (BOQ)': 'Etimad Tenders & Bill of Quantities (BOQ)',
  'سحابة منافسات اعتماد (2,650+ منافسة)': 'Etimad Tenders Cloud (2,650+ Tenders)',
  'سحابة منافسات اعتماد (KAS Etimad Cloud)': 'KAS Etimad Tenders Cloud',
  'أوامر الشراء والتوريد للمشاريع': 'Project Purchase & Supply Orders',
  'خطابات الضمان البنكية للمنافسات': 'Tender Bank Guarantees (Letters of Guarantee)',
  'إدارة الهوية والصلاحيات والأمان (IAM & RBAC)': 'Identity, Access & Security Management (IAM & RBAC)',
  'إدارة الهوية والصلاحيات والأمان (IAM)': 'Identity, Access & Security Management (IAM)',
  'إدارة المستخدمين وحسابات الأقسام': 'Department Users & Accounts Management',
  'التقارير التحليلية الموحدة وذكاء الأعمال (BI)': 'Unified Analytical Reports & Business Intelligence (BI)',
  'الحوكمة والامتثال القانوني والنظامي': 'Governance, Legal & Regulatory Compliance',
  'ثوابت النظام المرجعية والترميز': 'System Master Constants & Coding',
  'سجل التدقيق الأمني والعمليات (Audit Trail)': 'Security & Operations Audit Trail',
  'إعدادات النظام والربط السحابي': 'System Settings & Cloud Integration',
};

// Also index all ar -> lang pairs from TRANSLATIONS
const REVERSE_AR_MAP: Record<string, string> = {};
if (TRANSLATIONS.ar && TRANSLATIONS.en) {
  for (const [key, arVal] of Object.entries(TRANSLATIONS.ar)) {
    if (arVal && TRANSLATIONS.en[key]) {
      const cleanAr = arVal.trim();
      if (!AR_EXACT_EN[cleanAr]) {
        AR_EXACT_EN[cleanAr] = TRANSLATIONS.en[key];
      }
      REVERSE_AR_MAP[cleanAr] = key;
    }
  }
}

/**
 * Structured dynamic pattern rules for English UI counters & parameterized badges.
 * Produces 100% pure English with zero mixed Arabic/English corruption.
 */
const AR_PATTERN_EN: Array<{ regex: RegExp; replace: (...args: string[]) => string }> = [
  { regex: /^(\d+)\s+مرحلة\s+نشطة$/, replace: (_m, n) => `${n} Active Stage${n === '1' ? '' : 's'}` },
  { regex: /^(\d+)\s+نشط$/, replace: (_m, n) => `${n} Active` },
  { regex: /^(\d+)\s+مرشح(?:\s*•\s*(\d+)\s+متأهل)?$/, replace: (_m, c, q) => (q ? `${c} Candidates • ${q} Qualified` : `${c} Candidates`) },
  { regex: /^(\d+)\s+متأهل$/, replace: (_m, n) => `${n} Qualified` },
  { regex: /^المطابقون:\s*(\d+)\s+موظف$/, replace: (_m, n) => `Matched: ${n} Employees` },
  { regex: /^تصدير الكشوفات\s*\((\d+)\s*صيغة\)$/, replace: (_m, n) => `Export Reports (${n} Formats)` },
  { regex: /^إجازات\s*\((\d+)\)\s*•\s*سلف\s*\((\d+)\)$/, replace: (_m, l, a) => `Leaves (${l}) • Advances (${a})` },
  { regex: /^واتس\s*(\d+)\s*•\s*بريد\s*(\d+)$/, replace: (_m, w, e) => `WhatsApp ${w} • Email ${e}` },
  { regex: /^احتياط:\s*(\d+)$/, replace: (_m, n) => `Waitlist: ${n}` },
  { regex: /^المرحلة\s*(\d+)$/, replace: (_m, n) => `Stage ${n}` },
  { regex: /^من\s*(\d+)$/, replace: (_m, n) => `of ${n}` },
  { regex: /^(\d+)\s*د$/, replace: (_m, n) => `${n}m` },
  { regex: /^(\d+)\s*س\s*(?:(\d+)\s*د|كاملة)$/, replace: (_m, h, m) => (m ? `${h}h ${m}m` : `${h}h`) },
  { regex: /^باسم:\s*(.+)$/, replace: (_m, name) => `Sender: ${name}` },
  {
    regex: /^\+\s*إنشاء قسم المتأهلين للمرحلة\s*(\d+)\s*\((\d+)\s*متأهل\)$/,
    replace: (_m, st, q) => `+ Create Stage ${st} Qualified Section (${q} Qualified)`,
  },
  {
    regex: /^ترحيل الـ\s*\((\d+)\)\s*المتأهلين إلى قسم المرحلة\s*(\d+)\s*←$/,
    replace: (_m, q, st) => `Promote (${q}) Qualified to Stage ${st} →`,
  },
  {
    regex: /^تصدير سجل جميع المراحل\s*\((\d+)\)\s*\(\.xlsx\)$/,
    replace: (_m, n) => `Export All Stages Workbook (${n}) (.xlsx)`,
  },
];

// Memory cache per language: langCode -> Map<arabicText, translatedText>
const memoryCache = new Map<string, Map<string, string>>();
let legacyCacheCleared = false;

function purgeLegacyPollutedCaches(): void {
  if (legacyCacheCleared || typeof window === 'undefined' || !window.localStorage) return;
  legacyCacheCleared = true;
  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith(LEGACY_CACHE_PREFIX)) {
        keysToRemove.push(k);
      }
    }
    keysToRemove.forEach((k) => window.localStorage.removeItem(k));
  } catch {
    // ignore storage errors
  }
}

function getLangCache(langCode: string): Map<string, string> {
  purgeLegacyPollutedCaches();
  let map = memoryCache.get(langCode);
  if (!map) {
    map = new Map<string, string>();
    try {
      const raw = localStorage.getItem(`${CACHE_STORAGE_PREFIX}${langCode}`);
      if (raw) {
        const parsed = JSON.parse(raw) as Record<string, string>;
        for (const [k, v] of Object.entries(parsed)) {
          map.set(k, v);
        }
      }
    } catch {
      // ignore storage errors
    }
    memoryCache.set(langCode, map);
  }
  return map;
}

function lookupCorePhrase(cleanPhrase: string, langCode: string): string | null {
  const cache = getLangCache(langCode);
  const cached = cache.get(cleanPhrase);
  if (cached) return cached;

  const key = REVERSE_AR_MAP[cleanPhrase];
  if (key && TRANSLATIONS[langCode] && TRANSLATIONS[langCode][key]) {
    return TRANSLATIONS[langCode][key];
  }

  if (langCode === 'en' && AR_EXACT_EN[cleanPhrase]) {
    return AR_EXACT_EN[cleanPhrase];
  }

  return null;
}

/**
 * Synchronous, zero-corruption lookup:
 * 1. Exact phrase match in memory cache, TRANSLATIONS[langCode], or AR_EXACT_EN
 * 2. Wrapper-aware exact match (preserves leading `+ `, `1. ` and trailing `:`, ` (12)`)
 * 3. Structured dynamic pattern templates (for English counters & stage badges)
 * Never performs partial substring word-chopping inside Arabic words!
 */
export function lookupExactTranslation(arabicText: string, langCode: string): string | null {
  const trimmed = arabicText.trim().replace(/\s+/g, ' ');
  if (!trimmed) return null;

  // 1. Direct exact hit
  const direct = lookupCorePhrase(trimmed, langCode);
  if (direct) return direct;

  // 2. Wrapper-aware exact hit: prefix (`+ `, `1. `), core Arabic phrase, suffix (` (12)`, `:`)
  const wrapperMatch = trimmed.match(/^(\+\s*|\d+\.\s*)?(.+?)(\s*\(\d+\)|\s*:)?$/);
  if (wrapperMatch) {
    const [, prefix = '', coreRaw = '', suffix = ''] = wrapperMatch;
    const core = coreRaw.trim();
    if (core && (prefix || suffix)) {
      const coreHit = lookupCorePhrase(core, langCode);
      if (coreHit) {
        return `${prefix}${coreHit}${suffix}`;
      }
    }
  }

  // 3. Structured English dynamic pattern templates
  if (langCode === 'en') {
    for (const rule of AR_PATTERN_EN) {
      const match = trimmed.match(rule.regex);
      if (match) {
        return rule.replace(...match);
      }
    }
  }

  return null;
}

interface ErpTextNode extends Text {
  __erpOrigAr?: string;
  __erpLastTranslatedVal?: string;
  __erpLastLang?: string;
}

function shouldSkipElement(el: Element | null): boolean {
  if (!el) return true;
  const tag = el.tagName;
  if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'NOSCRIPT' || tag === 'CODE' || tag === 'PRE') {
    return true;
  }
  if (el.closest('[data-no-translate="true"]')) {
    return true;
  }
  return false;
}

function processTextNode(node: ErpTextNode, langCode: string): void {
  if (shouldSkipElement(node.parentElement)) return;

  const currentVal = node.nodeValue || '';

  // Restore original Arabic if language is 'ar'
  if (langCode === 'ar') {
    if (node.__erpOrigAr && currentVal !== node.__erpOrigAr) {
      node.nodeValue = node.__erpOrigAr;
      node.__erpLastLang = 'ar';
    }
    return;
  }

  // If React updated the node with fresh Arabic text, capture it as the new original Arabic string
  if (ARABIC_CHAR_REGEX.test(currentVal) && currentVal !== node.__erpLastTranslatedVal) {
    node.__erpOrigAr = currentVal;
  }

  const origAr = node.__erpOrigAr;
  if (!origAr || !ARABIC_CHAR_REGEX.test(origAr)) return;

  // Already translated to this exact language and unchanged
  if (node.__erpLastLang === langCode && currentVal === node.__erpLastTranslatedVal) {
    return;
  }

  const trimmedOrig = origAr.trim();
  const translated = lookupExactTranslation(trimmedOrig, langCode);
  if (translated) {
    const finalVal = origAr.replace(trimmedOrig, translated);
    node.__erpLastTranslatedVal = finalVal;
    node.__erpLastLang = langCode;
    if (node.nodeValue !== finalVal) {
      node.nodeValue = finalVal;
    }
  } else {
    // Keep clean original text intact — NEVER produce broken partial Arabic+English hybrids
    node.__erpLastTranslatedVal = origAr;
    node.__erpLastLang = langCode;
    if (node.nodeValue !== origAr) {
      node.nodeValue = origAr;
    }
  }
}

const TRANSLATABLE_ATTRS = ['placeholder', 'title', 'aria-label'] as const;

function processElementAttributes(el: Element, langCode: string): void {
  if (shouldSkipElement(el)) return;

  for (const attr of TRANSLATABLE_ATTRS) {
    const dataAttr = `data-erp-orig-${attr}`;
    const langAttr = `data-erp-lang-${attr}`;
    const currentAttr = el.getAttribute(attr);

    if (langCode === 'ar') {
      const savedOrig = el.getAttribute(dataAttr);
      if (savedOrig && currentAttr !== savedOrig) {
        el.setAttribute(attr, savedOrig);
        el.setAttribute(langAttr, 'ar');
      }
      continue;
    }

    if (el.getAttribute(langAttr) === langCode) {
      continue;
    }

    if (currentAttr && ARABIC_CHAR_REGEX.test(currentAttr) && !el.getAttribute(dataAttr)) {
      el.setAttribute(dataAttr, currentAttr);
    }

    const origAr = el.getAttribute(dataAttr);
    if (!origAr || !ARABIC_CHAR_REGEX.test(origAr)) continue;

    const translated = lookupExactTranslation(origAr, langCode);
    if (translated && currentAttr !== translated) {
      el.setAttribute(attr, translated);
    } else if (!translated && currentAttr !== origAr) {
      el.setAttribute(attr, origAr);
    }
    el.setAttribute(langAttr, langCode);
  }
}

export function translateDomSubtree(root: Node | null, langCode: string): void {
  if (!root || typeof document === 'undefined') return;

  try {
    if (root.nodeType === Node.TEXT_NODE) {
      processTextNode(root as ErpTextNode, langCode);
      return;
    }

    if (root.nodeType === Node.ELEMENT_NODE) {
      processElementAttributes(root as Element, langCode);
    }

    const walker = document.createTreeWalker(
      root,
      NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT
    );

    let current: Node | null = walker.nextNode();
    while (current) {
      if (current.nodeType === Node.TEXT_NODE) {
        processTextNode(current as ErpTextNode, langCode);
      } else if (current.nodeType === Node.ELEMENT_NODE) {
        processElementAttributes(current as Element, langCode);
      }
      current = walker.nextNode();
    }
  } catch {
    // Safeguard against detached or exotic DOM nodes
  }
}
