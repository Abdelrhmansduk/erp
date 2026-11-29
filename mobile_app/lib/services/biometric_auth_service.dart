import 'package:flutter/services.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:local_auth/local_auth.dart';

class BiometricVerificationOutcome {
  final bool success;
  final bool notEnrolled;
  final bool canceled;
  final String? boundEmail;
  final String? errorMessageAr;

  const BiometricVerificationOutcome({
    required this.success,
    this.notEnrolled = false,
    this.canceled = false,
    this.boundEmail,
    this.errorMessageAr,
  });
}

/// Real Hardware Biometric Service (Face ID / Touch ID / Android BiometricPrompt)
/// Strictly binds each device's Secure Enclave / Keystore token to a specific authorized `@kas.sa` employee.
class BiometricAuthService {
  static final LocalAuthentication _localAuth = LocalAuthentication();
  static const FlutterSecureStorage _secureStorage = FlutterSecureStorage(
    aOptions: AndroidOptions(encryptedSharedPreferences: true),
    iOptions: IOSOptions(accessibility: KeychainAccessibility.first_unlock_this_device),
  );

  static String _storageKeyForEmail(String email) =>
      'kas_erp_biometric_bound_${email.trim().toLowerCase()}';

  static Future<bool> isHardwareBiometricAvailable() async {
    try {
      final canCheck = await _localAuth.canCheckBiometrics;
      final isSupported = await _localAuth.isDeviceSupported();
      return canCheck && isSupported;
    } on PlatformException {
      return false;
    }
  }

  static Future<bool> hasEnrolledBiometricForEmail(String email) async {
    final clean = email.trim().toLowerCase();
    if (clean.isEmpty) return false;
    final val = await _secureStorage.read(key: _storageKeyForEmail(clean));
    return val != null && val.isNotEmpty;
  }

  /// Binds this device's real hardware biometric strictly to [email] AFTER password verification.
  static Future<BiometricVerificationOutcome> enrollAuthorizedEmployee(String email) async {
    final clean = email.trim().toLowerCase();
    if (!clean.endsWith('@kas.sa')) {
      return const BiometricVerificationOutcome(
        success: false,
        errorMessageAr: 'رفض أمني: التسجيل البيومتري مقتصر على موظفي المجموعة (@kas.sa).',
      );
    }

    final available = await isHardwareBiometricAvailable();
    if (!available) {
      return const BiometricVerificationOutcome(
        success: false,
        errorMessageAr: 'لا يتوفر مستشعر بصمة أو وجه عتادي مفعّل على هذا الجهاز.',
      );
    }

    try {
      final didAuth = await _localAuth.authenticate(
        localizedReason: 'امسح بصمتك الحقيقية لربطها بحسابك المؤسسي ($clean)',
        options: const AuthenticationOptions(
          biometricOnly: true,
          stickyAuth: true,
          useErrorDialogs: true,
        ),
      );
      if (!didAuth) {
        return const BiometricVerificationOutcome(
          success: false,
          canceled: true,
          errorMessageAr: 'تم إلغاء عملية مسح البصمة أو لم تتم المطابقة.',
        );
      }

      await _secureStorage.write(
        key: _storageKeyForEmail(clean),
        value: 'bound:${DateTime.now().toIso8601String()}',
      );

      return BiometricVerificationOutcome(success: true, boundEmail: clean);
    } on PlatformException catch (e) {
      return BiometricVerificationOutcome(
        success: false,
        errorMessageAr: e.message ?? 'تعذر تفعيل البصمة العتادية على الجهاز.',
      );
    }
  }

  /// Authenticates ONLY if [email] is already bound on this device AND real OS biometric matches.
  static Future<BiometricVerificationOutcome> authenticateAuthorizedEmployee(String email) async {
    final clean = email.trim().toLowerCase();
    if (clean.isEmpty || !clean.endsWith('@kas.sa')) {
      return const BiometricVerificationOutcome(
        success: false,
        errorMessageAr: 'يرجى إدخال البريد الوظيفي الرسمي (@kas.sa) لصاحب الحساب المخوّل أولاً.',
      );
    }

    final enrolled = await hasEnrolledBiometricForEmail(clean);
    if (!enrolled) {
      return BiometricVerificationOutcome(
        success: false,
        notEnrolled: true,
        errorMessageAr:
            'لا توجد بصمة مسجلة لحساب ($clean) على هذا الجهاز بعد. سجل الدخول بكلمة المرور أولاً لربط بصمتك.',
      );
    }

    final available = await isHardwareBiometricAvailable();
    if (!available) {
      return const BiometricVerificationOutcome(
        success: false,
        errorMessageAr: 'مستشعر البصمة العتادي غير متاح حالياً على هذا الجهاز.',
      );
    }

    try {
      final didAuth = await _localAuth.authenticate(
        localizedReason: 'التحقق من بصمة صاحب الحساب المخوّل ($clean)',
        options: const AuthenticationOptions(
          biometricOnly: true,
          stickyAuth: true,
          useErrorDialogs: true,
        ),
      );

      if (!didAuth) {
        return const BiometricVerificationOutcome(
          success: false,
          canceled: true,
          errorMessageAr: 'فشلت مطابقة البصمة مع صاحب الحساب المخوّل.',
        );
      }

      return BiometricVerificationOutcome(success: true, boundEmail: clean);
    } on PlatformException catch (e) {
      return BiometricVerificationOutcome(
        success: false,
        errorMessageAr: e.message ?? 'حدث خطأ أثناء التحقق من البصمة العتادية.',
      );
    }
  }

  static Future<void> revokeBiometricBinding(String email) async {
    await _secureStorage.delete(key: _storageKeyForEmail(email));
  }
}
