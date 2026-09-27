import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:google_fonts/google_fonts.dart';
import '../core/constants/app_constants.dart';
import '../core/theme/app_theme.dart';
import '../core/services/supabase_service.dart';
import 'dashboard_screen.dart';

class LoginScreen extends StatefulWidget {
  const LoginScreen({super.key});

  @override
  State<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends State<LoginScreen> {
  final _formKey = GlobalKey<FormState>();
  final _usernameController = TextEditingController(text: 'admin@alsulaim.sa');
  final _passwordController = TextEditingController(text: 'Alsulaim@2026');
  bool _obscurePassword = true;
  String _selectedPortalId = 'SAF';
  String? _errorMessage;

  @override
  void dispose() {
    _usernameController.dispose();
    _passwordController.dispose();
    super.dispose();
  }

  Future<void> _handlePasswordLogin() async {
    if (!_formKey.currentState!.validate()) return;

    setState(() => _errorMessage = null);
    final auth = Provider.of<SupabaseService>(context, listen: false);

    final success = await auth.signInWithEmailPassword(
      _usernameController.text,
      _passwordController.text,
    );

    if (!mounted) return;

    if (success) {
      Navigator.pushReplacement(
        context,
        MaterialPageRoute(builder: (_) => const DashboardScreen()),
      );
    } else {
      setState(() {
        _errorMessage = 'اسم المستخدم أو كلمة المرور غير صحيحة';
      });
    }
  }

  Future<void> _handleGoogleSignIn() async {
    setState(() => _errorMessage = null);
    final auth = Provider.of<SupabaseService>(context, listen: false);

    final success = await auth.signInWithGoogle();

    if (!mounted) return;

    if (success) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            'تم تسجيل الدخول بنجاح بحساب Google المعتمد',
            style: GoogleFonts.cairo(color: Colors.white),
          ),
          backgroundColor: AppTheme.emeraldGreen,
        ),
      );
      Navigator.pushReplacement(
        context,
        MaterialPageRoute(builder: (_) => const DashboardScreen()),
      );
    } else {
      setState(() {
        _errorMessage = 'تم إلغاء أو تعذر تسجيل الدخول عبر Google';
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final auth = Provider.of<SupabaseService>(context);

    return Scaffold(
      backgroundColor: AppTheme.backgroundLight,
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.symmetric(horizontal: 24, vertical: 20),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 440),
              child: Form(
                key: _formKey,
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    // Top Logo & Group Identity
                    Center(
                      child: Container(
                        width: 72,
                        height: 72,
                        decoration: BoxDecoration(
                          color: AppTheme.primaryNavy,
                          borderRadius: BorderRadius.circular(20),
                          border: Border.all(color: AppTheme.goldAccent, width: 1.5),
                          boxShadow: [
                            BoxShadow(
                              color: AppTheme.goldAccent.withValues(alpha: 0.2),
                              blurRadius: 16,
                              spreadRadius: 2,
                            ),
                          ],
                        ),
                        child: const Icon(
                          Icons.account_balance,
                          color: AppTheme.goldAccent,
                          size: 36,
                        ),
                      ),
                    ),
                    const SizedBox(height: 16),

                    Text(
                      'مجموعة خالد السليم',
                      textAlign: TextAlign.center,
                      style: GoogleFonts.cairo(
                        fontSize: 20,
                        fontWeight: FontWeight.bold,
                        color: AppTheme.primaryNavy,
                      ),
                    ),
                    Text(
                      'منظومة إدارة الموارد والأعمال الرقمية الموحدة',
                      textAlign: TextAlign.center,
                      style: GoogleFonts.cairo(
                        fontSize: 12,
                        color: AppTheme.textMuted,
                      ),
                    ),
                    const SizedBox(height: 24),

                    // Multi-Portal Selector Chips
                    Text(
                      'اختر البوابة أو الشركة التابعة:',
                      style: GoogleFonts.cairo(
                        fontSize: 12,
                        fontWeight: FontWeight.bold,
                        color: AppTheme.textDark,
                      ),
                    ),
                    const SizedBox(height: 8),

                    SizedBox(
                      height: 42,
                      child: ListView.separated(
                        scrollDirection: Axis.horizontal,
                        itemCount: AppConstants.portals.length,
                        separatorBuilder: (_, __) => const SizedBox(width: 8),
                        itemBuilder: (context, index) {
                          final portal = AppConstants.portals[index];
                          final isSelected = portal['id'] == _selectedPortalId;
                          final color = portal['color'] as Color;

                          return ChoiceChip(
                            label: Text(
                              portal['nameAr'],
                              style: GoogleFonts.cairo(
                                fontSize: 11.5,
                                fontWeight: isSelected ? FontWeight.bold : FontWeight.normal,
                                color: isSelected ? Colors.white : AppTheme.textDark,
                              ),
                            ),
                            selected: isSelected,
                            selectedColor: color,
                            backgroundColor: Colors.white,
                            side: BorderSide(
                              color: isSelected ? color : AppTheme.cardBorder,
                            ),
                            onSelected: (val) {
                              if (val) {
                                setState(() => _selectedPortalId = portal['id']);
                              }
                            },
                          );
                        },
                      ),
                    ),
                    const SizedBox(height: 20),

                    // Card Container
                    Card(
                      child: Padding(
                        padding: const EdgeInsets.all(20),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.stretch,
                          children: [
                            // Username field
                            TextFormField(
                              controller: _usernameController,
                              textDirection: TextDirection.ltr,
                              decoration: const InputDecoration(
                                labelText: 'اسم المستخدم أو البريد الإلكتروني',
                                prefixIcon: Icon(Icons.person_outline, size: 20),
                              ),
                              validator: (val) {
                                if (val == null || val.trim().isEmpty) {
                                  return 'يرجى إدخال اسم المستخدم';
                                }
                                return null;
                              },
                            ),
                            const SizedBox(height: 14),

                            // Password field
                            TextFormField(
                              controller: _passwordController,
                              obscureText: _obscurePassword,
                              textDirection: TextDirection.ltr,
                              decoration: InputDecoration(
                                labelText: 'كلمة المرور',
                                prefixIcon: const Icon(Icons.lock_outline, size: 20),
                                suffixIcon: IconButton(
                                  icon: Icon(
                                    _obscurePassword ? Icons.visibility_off : Icons.visibility,
                                    size: 20,
                                  ),
                                  onPressed: () {
                                    setState(() => _obscurePassword = !_obscurePassword);
                                  },
                                ),
                              ),
                              validator: (val) {
                                if (val == null || val.trim().isEmpty) {
                                  return 'يرجى إدخال كلمة المرور';
                                }
                                return null;
                              },
                            ),
                            const SizedBox(height: 18),

                            // Error Message Alert
                            if (_errorMessage != null)
                              Container(
                                margin: const EdgeInsets.only(bottom: 14),
                                padding: const EdgeInsets.all(10),
                                decoration: BoxDecoration(
                                  color: Colors.red.shade50,
                                  borderRadius: BorderRadius.circular(8),
                                  border: Border.all(color: Colors.red.shade200),
                                ),
                                child: Text(
                                  _errorMessage!,
                                  style: GoogleFonts.cairo(
                                    color: Colors.red.shade800,
                                    fontSize: 12,
                                  ),
                                ),
                              ),

                            // Submit Button
                            ElevatedButton(
                              onPressed: auth.isLoading ? null : _handlePasswordLogin,
                              child: auth.isLoading
                                  ? const SizedBox(
                                      width: 20,
                                      height: 20,
                                      child: CircularProgressIndicator(
                                        strokeWidth: 2,
                                        valueColor: AlwaysStoppedAnimation<Color>(Colors.white),
                                      ),
                                    )
                                  : Row(
                                      mainAxisAlignment: MainAxisAlignment.center,
                                      children: [
                                        Text(
                                          'تسجيل الدخول للمنظومة',
                                          style: GoogleFonts.cairo(fontWeight: FontWeight.bold),
                                        ),
                                        const SizedBox(width: 8),
                                        const Icon(Icons.arrow_back, size: 18),
                                      ],
                                    ),
                            ),
                            const SizedBox(height: 16),

                            // Divider
                            Row(
                              children: [
                                const Expanded(child: Divider(color: AppTheme.cardBorder)),
                                Padding(
                                  padding: const EdgeInsets.symmetric(horizontal: 10),
                                  child: Text(
                                    'أو المتابعة عبر',
                                    style: GoogleFonts.cairo(
                                      fontSize: 11,
                                      color: AppTheme.textMuted,
                                    ),
                                  ),
                                ),
                                const Expanded(child: Divider(color: AppTheme.cardBorder)),
                              ],
                            ),
                            const SizedBox(height: 14),

                            // GOOGLE SIGN-IN BUTTON
                            OutlinedButton(
                              onPressed: auth.isLoading ? null : _handleGoogleSignIn,
                              style: OutlinedButton.styleFrom(
                                backgroundColor: Colors.white,
                                padding: const EdgeInsets.symmetric(vertical: 12),
                                side: const BorderSide(color: Color(0xFFDADCE0), width: 1.2),
                                shape: RoundedRectangleBorder(
                                  borderRadius: BorderRadius.circular(12),
                                ),
                              ),
                              child: Row(
                                mainAxisAlignment: MainAxisAlignment.center,
                                children: [
                                  // Google G Icon
                                  Container(
                                    width: 22,
                                    height: 22,
                                    decoration: const BoxDecoration(
                                      shape: BoxShape.circle,
                                    ),
                                    child: Image.network(
                                      'https://www.gstatic.com/firebasejs/ui/2.0.0/images/auth/google.svg',
                                      errorBuilder: (_, __, ___) => const Icon(
                                        Icons.g_mobiledata,
                                        size: 24,
                                        color: Colors.red,
                                      ),
                                    ),
                                  ),
                                  const SizedBox(width: 10),
                                  Text(
                                    'تسجيل الدخول بحساب Google (سوبابيس)',
                                    style: GoogleFonts.cairo(
                                      fontSize: 13,
                                      fontWeight: FontWeight.w600,
                                      color: const Color(0xFF3C4043),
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

                    // Quick Demo Credentials Selector
                    Wrap(
                      alignment: WrapAlignment.center,
                      spacing: 8,
                      runSpacing: 6,
                      children: [
                        _buildQuickUserChip('خالد السليم', 'khalid@alsulaim.sa', 'Alsulaim@2026', 'SAF'),
                        _buildQuickUserChip('المدير العام', 'admin@alsulaim.sa', 'Alsulaim@2026', 'YAQ'),
                        _buildQuickUserChip('توب تالنت ATS', 'top.hr@alsulaim.sa', 'TopTalent@2026', 'TOP'),
                      ],
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }

  Widget _buildQuickUserChip(String title, String user, String pass, String portalId) {
    return ActionChip(
      avatar: const Icon(Icons.bolt, size: 14, color: AppTheme.goldAccent),
      label: Text(
        title,
        style: GoogleFonts.cairo(fontSize: 11, color: AppTheme.primaryNavy),
      ),
      backgroundColor: Colors.white,
      side: const BorderSide(color: AppTheme.cardBorder),
      onPressed: () {
        setState(() {
          _usernameController.text = user;
          _passwordController.text = pass;
          _selectedPortalId = portalId;
        });
      },
    );
  }
}
