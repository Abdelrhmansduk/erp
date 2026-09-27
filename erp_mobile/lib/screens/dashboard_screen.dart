import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:google_fonts/google_fonts.dart';
import '../core/constants/app_constants.dart';
import '../core/theme/app_theme.dart';
import '../core/services/supabase_service.dart';
import '../core/services/fcm_service.dart';
import 'contracts_screen.dart';
import 'notifications_screen.dart';
import 'profile_screen.dart';

class DashboardScreen extends StatefulWidget {
  const DashboardScreen({super.key});

  @override
  State<DashboardScreen> createState() => _DashboardScreenState();
}

class _DashboardScreenState extends State<DashboardScreen> {
  int _currentIndex = 0;

  final List<Widget> _tabs = [
    const _DashboardHomeTab(),
    const ContractsScreen(),
    const NotificationsScreen(),
    const ProfileScreen(),
  ];

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: _tabs[_currentIndex],
      bottomNavigationBar: NavigationBar(
        selectedIndex: _currentIndex,
        onDestinationSelected: (idx) => setState(() => _currentIndex = idx),
        indicatorColor: AppTheme.goldLight,
        backgroundColor: Colors.white,
        elevation: 4,
        destinations: const [
          NavigationDestination(
            icon: Icon(Icons.dashboard_outlined),
            selectedIcon: Icon(Icons.dashboard, color: AppTheme.primaryNavy),
            label: 'الرئيسية',
          ),
          NavigationDestination(
            icon: Icon(Icons.description_outlined),
            selectedIcon: Icon(Icons.description, color: AppTheme.primaryNavy),
            label: 'العقود',
          ),
          NavigationDestination(
            icon: Icon(Icons.notifications_outlined),
            selectedIcon: Icon(Icons.notifications, color: AppTheme.primaryNavy),
            label: 'الإشعارات',
          ),
          NavigationDestination(
            icon: Icon(Icons.person_outline),
            selectedIcon: Icon(Icons.person, color: AppTheme.primaryNavy),
            label: 'الحساب',
          ),
        ],
      ),
    );
  }
}

class _DashboardHomeTab extends StatelessWidget {
  const _DashboardHomeTab();

  @override
  Widget build(BuildContext context) {
    final auth = Provider.of<SupabaseService>(context);
    final user = auth.currentUser;
    final fcmToken = FcmService().cachedToken;

    return Scaffold(
      appBar: AppBar(
        title: Row(
          children: [
            Container(
              width: 34,
              height: 34,
              decoration: BoxDecoration(
                color: AppTheme.secondaryNavy,
                borderRadius: BorderRadius.circular(8),
                border: Border.all(color: AppTheme.goldAccent, width: 1),
              ),
              child: const Icon(Icons.account_balance, color: AppTheme.goldAccent, size: 18),
            ),
            const SizedBox(width: 10),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    AppConstants.appName,
                    style: GoogleFonts.cairo(fontSize: 14, fontWeight: FontWeight.bold, color: Colors.white),
                  ),
                  Text(
                    user?.fullName ?? 'مشرف النظام',
                    style: GoogleFonts.cairo(fontSize: 11, color: Colors.white70),
                  ),
                ],
              ),
            ),
          ],
        ),
        actions: [
          // Push notification test button
          IconButton(
            tooltip: 'إرسال إشعار تجريبي (FCM)',
            icon: const Icon(Icons.notification_add_outlined, color: AppTheme.goldAccent),
            onPressed: () async {
              await FcmService().showTestNotification(
                title: 'تنبيه منظومة خالد السليم ERP',
                body: 'تم استلام وتوثيق معاملة مساند جديدة بنجاح عبر سوبابيس وفيربيس!',
              );
              if (!context.mounted) return;
              ScaffoldMessenger.of(context).showSnackBar(
                SnackBar(
                  content: Text('تم إرسال إشعار تجريبي إلى جهازك عبر FCM', style: GoogleFonts.cairo()),
                  backgroundColor: AppTheme.emeraldGreen,
                ),
              );
            },
          ),
        ],
      ),
      body: RefreshIndicator(
        onRefresh: () async {
          await Future.delayed(const Duration(milliseconds: 600));
        },
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(16),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              // Welcome Banner with Google indicator
              Container(
                padding: const EdgeInsets.all(16),
                decoration: BoxDecoration(
                  gradient: const LinearGradient(
                    colors: [AppTheme.primaryNavy, AppTheme.secondaryNavy],
                    begin: Alignment.topRight,
                    end: Alignment.bottomLeft,
                  ),
                  borderRadius: BorderRadius.circular(16),
                  boxShadow: [
                    BoxShadow(
                      color: AppTheme.primaryNavy.withValues(alpha: 0.15),
                      blurRadius: 10,
                      offset: const Offset(0, 4),
                    ),
                  ],
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Row(
                          children: [
                            const Icon(Icons.verified_user, color: AppTheme.goldAccent, size: 18),
                            const SizedBox(width: 6),
                            Text(
                              user?.role ?? 'مسؤول نظام',
                              style: GoogleFonts.cairo(
                                color: AppTheme.goldLight,
                                fontSize: 12,
                                fontWeight: FontWeight.w600,
                              ),
                            ),
                          ],
                        ),
                        if (user?.isGoogleAuth == true)
                          Container(
                            padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                            decoration: BoxDecoration(
                              color: Colors.white.withValues(alpha: 0.15),
                              borderRadius: BorderRadius.circular(20),
                            ),
                            child: Row(
                              children: [
                                const Icon(Icons.g_mobiledata, color: Colors.white, size: 16),
                                Text(
                                  'Google OAuth',
                                  style: GoogleFonts.cairo(fontSize: 10, color: Colors.white),
                                ),
                              ],
                            ),
                          ),
                      ],
                    ),
                    const SizedBox(height: 8),
                    Text(
                      'مرحباً بك، ${user?.fullName ?? 'المدير العام'}',
                      style: GoogleFonts.cairo(
                        color: Colors.white,
                        fontSize: 17,
                        fontWeight: FontWeight.bold,
                      ),
                    ),
                    const SizedBox(height: 4),
                    Text(
                      'جميع بوابات الاستقدام، التأجير، كاس، والإيواء متصلة ومتزامنة لحظياً.',
                      style: GoogleFonts.cairo(
                        color: Colors.white70,
                        fontSize: 11.5,
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 16),

              // KPI Counters Grid
              Text(
                'مؤشرات الأداء اللحظية (Live KPIs)',
                style: GoogleFonts.cairo(fontSize: 13, fontWeight: FontWeight.bold, color: AppTheme.textDark),
              ),
              const SizedBox(height: 10),

              Row(
                children: [
                  Expanded(
                    child: _buildKpiCard(
                      title: 'عقود مساند',
                      value: '1,420',
                      subtext: '+18 عقد هذا الأسبوع',
                      icon: Icons.assignment_turned_in_outlined,
                      color: const Color(0xFF0284C7),
                    ),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: _buildKpiCard(
                      title: 'تأشيرات نشطة',
                      value: '380',
                      subtext: 'جاهزة لإصدار التفييز',
                      icon: Icons.flight_takeoff,
                      color: AppTheme.emeraldGreen,
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 10),
              Row(
                children: [
                  Expanded(
                    child: _buildKpiCard(
                      title: 'عقود التأجير',
                      value: '890',
                      subtext: 'شركة الياقوت الشرقية',
                      icon: Icons.people_outline,
                      color: const Color(0xFFE11D48),
                    ),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: _buildKpiCard(
                      title: 'إشغال الإيواء',
                      value: '96.2%',
                      subtext: '18 جناح مجهز بالكامل',
                      icon: Icons.hotel_outlined,
                      color: AppTheme.goldAccent,
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 20),

              // Quick Actions
              Text(
                'الوصول السريع والإجراءات',
                style: GoogleFonts.cairo(fontSize: 13, fontWeight: FontWeight.bold, color: AppTheme.textDark),
              ),
              const SizedBox(height: 10),

              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  _buildQuickAction(context, Icons.note_add_outlined, 'عقد جديد', const Color(0xFF0284C7)),
                  _buildQuickAction(context, Icons.sync, 'تزامن مساند', AppTheme.emeraldGreen),
                  _buildQuickAction(context, Icons.receipt_long_outlined, 'فواتير ZATCA', AppTheme.goldAccent),
                  _buildQuickAction(context, Icons.swap_horiz, 'نقل خدمات', const Color(0xFF7C3AED)),
                ],
              ),
              const SizedBox(height: 20),

              // FCM Push Status Card
              Card(
                child: Padding(
                  padding: const EdgeInsets.all(14),
                  child: Row(
                    children: [
                      Container(
                        padding: const EdgeInsets.all(10),
                        decoration: BoxDecoration(
                          color: AppTheme.goldLight,
                          borderRadius: BorderRadius.circular(10),
                        ),
                        child: const Icon(Icons.notifications_active, color: AppTheme.goldAccent, size: 22),
                      ),
                      const SizedBox(width: 12),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              'إشعارات فيربيس (FCM) مفعلة',
                              style: GoogleFonts.cairo(
                                fontSize: 13,
                                fontWeight: FontWeight.bold,
                                color: AppTheme.textDark,
                              ),
                            ),
                            Text(
                              fcmToken != null 
                                ? 'رمز الجهاز مسجل في سوبابيس (${fcmToken.substring(0, 12)}...)'
                                : 'جاري التحقق من اتصال خدمة الإشعارات...',
                              style: GoogleFonts.cairo(
                                fontSize: 11,
                                color: AppTheme.textMuted,
                              ),
                            ),
                          ],
                        ),
                      ),
                      const Icon(Icons.check_circle, color: AppTheme.emeraldGreen, size: 20),
                    ],
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _buildKpiCard({
    required String title,
    required String value,
    required String subtext,
    required IconData icon,
    required Color color,
  }) {
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Text(
                  title,
                  style: GoogleFonts.cairo(fontSize: 11.5, color: AppTheme.textMuted, fontWeight: FontWeight.w600),
                ),
                Container(
                  padding: const EdgeInsets.all(6),
                  decoration: BoxDecoration(
                    color: color.withValues(alpha: 0.1),
                    borderRadius: BorderRadius.circular(8),
                  ),
                  child: Icon(icon, color: color, size: 16),
                ),
              ],
            ),
            const SizedBox(height: 6),
            Text(
              value,
              style: GoogleFonts.cairo(fontSize: 20, fontWeight: FontWeight.bold, color: AppTheme.textDark),
            ),
            const SizedBox(height: 2),
            Text(
              subtext,
              style: GoogleFonts.cairo(fontSize: 10, color: AppTheme.textMuted),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildQuickAction(BuildContext context, IconData icon, String label, Color color) {
    return Column(
      children: [
        Container(
          width: 52,
          height: 52,
          decoration: BoxDecoration(
            color: color.withValues(alpha: 0.1),
            borderRadius: BorderRadius.circular(14),
            border: Border.all(color: color.withValues(alpha: 0.2)),
          ),
          child: Icon(icon, color: color, size: 24),
        ),
        const SizedBox(height: 6),
        Text(
          label,
          style: GoogleFonts.cairo(fontSize: 11, fontWeight: FontWeight.w600, color: AppTheme.textDark),
        ),
      ],
    );
  }
}
