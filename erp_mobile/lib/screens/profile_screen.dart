import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:provider/provider.dart';
import 'package:google_fonts/google_fonts.dart';
import '../core/theme/app_theme.dart';
import '../core/services/supabase_service.dart';
import '../core/services/fcm_service.dart';
import 'login_screen.dart';

class ProfileScreen extends StatelessWidget {
  const ProfileScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final auth = Provider.of<SupabaseService>(context);
    final user = auth.currentUser;
    final fcmToken = FcmService().cachedToken;

    return Scaffold(
      appBar: AppBar(
        title: Text(
          'الملف الشخصي وإعدادات الربط',
          style: GoogleFonts.cairo(fontWeight: FontWeight.bold, fontSize: 16),
        ),
      ),
      body: SingleChildScrollView(
        padding: const EdgeInsets.all(16),
        child: Column(
          children: [
            // User Card
            Card(
              child: Padding(
                padding: const EdgeInsets.all(18),
                child: Row(
                  children: [
                    CircleAvatar(
                      radius: 30,
                      backgroundColor: AppTheme.primaryNavy,
                      backgroundImage: user?.avatarUrl != null ? NetworkImage(user!.avatarUrl!) : null,
                      child: user?.avatarUrl == null
                          ? Text(
                              user?.fullName.isNotEmpty == true ? user!.fullName[0] : 'U',
                              style: GoogleFonts.cairo(
                                fontSize: 24,
                                color: AppTheme.goldAccent,
                                fontWeight: FontWeight.bold,
                              ),
                            )
                          : null,
                    ),
                    const SizedBox(width: 16),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            user?.fullName ?? 'مشرف النظام',
                            style: GoogleFonts.cairo(
                              fontSize: 16,
                              fontWeight: FontWeight.bold,
                              color: AppTheme.textDark,
                            ),
                          ),
                          Text(
                            user?.email ?? '',
                            style: GoogleFonts.cairo(fontSize: 12, color: AppTheme.textMuted),
                          ),
                          const SizedBox(height: 6),
                          Container(
                            padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                            decoration: BoxDecoration(
                              color: AppTheme.goldLight,
                              borderRadius: BorderRadius.circular(6),
                            ),
                            child: Text(
                              user?.role ?? 'مسؤول نظام',
                              style: GoogleFonts.cairo(
                                fontSize: 10.5,
                                fontWeight: FontWeight.bold,
                                color: AppTheme.goldAccent,
                              ),
                            ),
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
              ),
            ),
            const SizedBox(height: 16),

            // Google OAuth Status Card
            Card(
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        const Icon(Icons.g_mobiledata, color: Colors.blue, size: 28),
                        const SizedBox(width: 8),
                        Text(
                          'حساب Google الموحد (سوبابيس)',
                          style: GoogleFonts.cairo(
                            fontWeight: FontWeight.bold,
                            fontSize: 13.5,
                            color: AppTheme.textDark,
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 8),
                    Text(
                      user?.isGoogleAuth == true
                          ? 'تم تسجيل الدخول والربط بحساب Google بنجاح عبر بروتوكول OAuth 2.0 في سوبابيس.'
                          : 'يمكنك تسجيل الدخول في أي وقت بضغطة زر عبر حساب Google المعتمد للمنظومة.',
                      style: GoogleFonts.cairo(fontSize: 12, color: AppTheme.textMuted),
                    ),
                    const SizedBox(height: 10),
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                      decoration: BoxDecoration(
                        color: user?.isGoogleAuth == true ? const Color(0xFFECFDF5) : Colors.grey.shade200,
                        borderRadius: BorderRadius.circular(8),
                      ),
                      child: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Icon(
                            user?.isGoogleAuth == true ? Icons.check_circle : Icons.info_outline,
                            size: 16,
                            color: user?.isGoogleAuth == true ? AppTheme.emeraldGreen : AppTheme.textMuted,
                          ),
                          const SizedBox(width: 6),
                          Text(
                            user?.isGoogleAuth == true ? 'حساب قوقل نشط وموثق' : 'دخول اعتيادي للمنظومة',
                            style: GoogleFonts.cairo(
                              fontSize: 11,
                              fontWeight: FontWeight.w600,
                              color: user?.isGoogleAuth == true ? AppTheme.emeraldGreen : AppTheme.textMuted,
                            ),
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
              ),
            ),
            const SizedBox(height: 16),

            // FCM Push Token Card
            Card(
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Row(
                          children: [
                            const Icon(Icons.notifications_active, color: AppTheme.goldAccent, size: 20),
                            const SizedBox(width: 8),
                            Text(
                              'رمز جهاز فيربيس (FCM Token)',
                              style: GoogleFonts.cairo(
                                fontWeight: FontWeight.bold,
                                fontSize: 13.5,
                                color: AppTheme.textDark,
                              ),
                            ),
                          ],
                        ),
                        if (fcmToken != null)
                          IconButton(
                            icon: const Icon(Icons.copy, size: 18, color: AppTheme.primaryNavy),
                            tooltip: 'نسخ الرمز',
                            onPressed: () {
                              Clipboard.setData(ClipboardData(text: fcmToken));
                              ScaffoldMessenger.of(context).showSnackBar(
                                SnackBar(
                                  content: Text('تم نسخ رمز FCM إلى الحافظة', style: GoogleFonts.cairo()),
                                ),
                              );
                            },
                          ),
                      ],
                    ),
                    const SizedBox(height: 6),
                    Text(
                      'يتم استخدام هذا الرمز لإرسال الإشعارات اللحظية من خوادم سوبابيس وفيربيس إلى هاتفك:',
                      style: GoogleFonts.cairo(fontSize: 11.5, color: AppTheme.textMuted),
                    ),
                    const SizedBox(height: 8),
                    Container(
                      width: double.infinity,
                      padding: const EdgeInsets.all(10),
                      decoration: BoxDecoration(
                        color: AppTheme.backgroundLight,
                        borderRadius: BorderRadius.circular(8),
                        border: Border.all(color: AppTheme.cardBorder),
                      ),
                      child: Text(
                        fcmToken ?? 'جاري طلب رمز الجهاز من خوادم فيربيس...',
                        style: GoogleFonts.cairo(
                          fontSize: 10,
                          color: AppTheme.primaryNavy,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ),
            const SizedBox(height: 24),

            // Sign Out Button
            SizedBox(
              width: double.infinity,
              child: OutlinedButton(
                style: OutlinedButton.styleFrom(
                  foregroundColor: Colors.red.shade700,
                  side: BorderSide(color: Colors.red.shade300),
                  padding: const EdgeInsets.symmetric(vertical: 13),
                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                ),
                onPressed: () async {
                  await auth.signOut();
                  if (context.mounted) {
                    Navigator.pushAndRemoveUntil(
                      context,
                      MaterialPageRoute(builder: (_) => const LoginScreen()),
                      (route) => false,
                    );
                  }
                },
                child: Row(
                  mainAxisAlignment: MainAxisAlignment.center,
                  children: [
                    const Icon(Icons.logout, size: 18),
                    const SizedBox(width: 8),
                    Text(
                      'تسجيل الخروج من المنظومة',
                      style: GoogleFonts.cairo(fontWeight: FontWeight.bold, fontSize: 13),
                    ),
                  ],
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
