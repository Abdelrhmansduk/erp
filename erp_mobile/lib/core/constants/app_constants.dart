import 'package:flutter/material.dart';

class AppConstants {
  // App Info
  static const String appName = 'منظومة خالد السليم ERP';
  static const String appVersion = '1.0.0 (Production)';
  static const String orgName = 'مجموعة خالد السليم لقطاع الأعمال والاستقدام';

  // Supabase Configuration (defaults to local or cloud)
  static const String supabaseUrl = 'http://10.0.2.2:54421'; // Android emulator localhost alias or remote
  static const String supabaseCloudUrl = 'https://dummy-supabase.local';
  static const String supabaseAnonKey = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0';

  // Google OAuth Client IDs (Web & Android from Firebase MCP)
  static const String googleServerClientId = '225048343678-ov0ec5bikupkt6vh1qdu9d4rg6ovn576.apps.googleusercontent.com';

  // Firebase Configuration & FCM Notification Channels
  static const String fcmChannelId = 'erp_high_importance_channel';
  static const String fcmChannelName = 'إشعارات المنظومة العاجلة';
  static const String fcmChannelDescription = 'تنبيهات العقود والتأشيرات والفوترة اللحظية';

  // Company Portals
  static const List<Map<String, dynamic>> portals = [
    {
      'id': 'SAF',
      'nameAr': 'الصفا الماسي للاستقدام',
      'nameEn': 'Al-Safa Al-Masi Recruitment',
      'badge': 'عقود مساند RC01',
      'color': Color(0xFF0284C7),
      'icon': Icons.business_outlined,
      'stats': '1,420 عقد مساند • 380 تأشيرة'
    },
    {
      'id': 'YAQ',
      'nameAr': 'الياقوت للتشغيل والتأجير',
      'nameEn': 'Yaqoot Operation & Rental',
      'badge': 'التشغيل المرن RC02',
      'color': Color(0xFFE11D48),
      'icon': Icons.people_alt_outlined,
      'stats': '890 عقد إيجار • 24 باقة نشطة'
    },
    {
      'id': 'TOP',
      'nameAr': 'توب تالنت الدولية ATS',
      'nameEn': 'Top Talent International ATS',
      'badge': 'فرز السير والتوظيف',
      'color': Color(0xFF7C3AED),
      'icon': Icons.auto_awesome_outlined,
      'stats': '3,250 سيرة ATS • 38 مكتب دولي'
    },
    {
      'id': 'KAS',
      'nameAr': 'شركة كاس للمنافسات',
      'nameEn': 'KAS Etmad & Trading',
      'badge': 'منافسات اعتماد و BOQ',
      'color': Color(0xFFD97706),
      'icon': Icons.work_outline,
      'stats': '2,651 منافسة • فواتير ZATCA'
    },
    {
      'id': 'SHELTER',
      'nameAr': 'الإيواء وسكن الكوادر',
      'nameEn': 'Shelter Care & Housing',
      'badge': 'إيواء ورعاية العمالة',
      'color': Color(0xFF059669),
      'icon': Icons.hotel_outlined,
      'stats': '96% إشغال • 18 جناح مؤهل'
    }
  ];
}
