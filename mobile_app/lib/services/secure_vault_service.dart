import 'dart:convert';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';

/// Hardware-Backed Cryptographic Keystore for Khalid Al-Sulaim ERP Mobile App
/// ==========================================================================
/// - Android: Backed by Android Keystore (`EncryptedSharedPreferences` AES-256-GCM / SIV).
/// - iOS: Backed by Secure Enclave / Keychain (`first_unlock_this_device` — never synced to iCloud backups).
class KasSecureVaultService {
  KasSecureVaultService._();

  static const AndroidOptions _androidOptions = AndroidOptions(
    encryptedSharedPreferences: true,
    resetOnError: true,
  );

  static const IOSOptions _iosOptions = IOSOptions(
    accessibility: KeychainAccessibility.first_unlock_this_device,
    synchronizable: false,
  );

  static const FlutterSecureStorage _storage = FlutterSecureStorage(
    aOptions: _androidOptions,
    iOptions: _iosOptions,
  );

  static const String _sessionTokenKey = 'kas_erp_bound_session_token_v2';
  static const String _deviceJktKey = 'kas_erp_device_dpop_jkt_v2';
  static const String _tenantScopeKey = 'kas_erp_active_company_scope_v2';

  /// Stores the employee's session JWT inside hardware-encrypted OS storage.
  static Future<void> saveSessionToken({
    required String accessToken,
    required String companyId,
    String? deviceJkt,
  }) async {
    await _storage.write(key: _sessionTokenKey, value: accessToken);
    await _storage.write(key: _tenantScopeKey, value: companyId.toUpperCase());
    if (deviceJkt != null && deviceJkt.isNotEmpty) {
      await _storage.write(key: _deviceJktKey, value: deviceJkt);
    }
  }

  /// Reads the hardware-protected session token.
  static Future<String?> readSessionToken() {
    return _storage.read(key: _sessionTokenKey);
  }

  /// Reads the bound device JWK thumbprint (`jkt`).
  static Future<String?> readDeviceJkt() {
    return _storage.read(key: _deviceJktKey);
  }

  /// Persists an encrypted JSON record scoped to a specific key.
  static Future<void> saveProtectedJson(
    String vaultKey,
    Map<String, dynamic> payload,
  ) async {
    final encoded = jsonEncode({
      'v': 2,
      'savedAt': DateTime.now().toUtc().toIso8601String(),
      'data': payload,
    });
    await _storage.write(key: 'kas_vault_$vaultKey', value: encoded);
  }

  /// Reads a hardware-protected JSON record, returning `null` if absent or corrupted.
  static Future<Map<String, dynamic>?> readProtectedJson(String vaultKey) async {
    final raw = await _storage.read(key: 'kas_vault_$vaultKey');
    if (raw == null || raw.isEmpty) return null;
    try {
      final decoded = jsonDecode(raw);
      if (decoded is Map<String, dynamic> && decoded['data'] is Map<String, dynamic>) {
        return decoded['data'] as Map<String, dynamic>;
      }
      return null;
    } catch (_) {
      return null;
    }
  }

  /// Wipes all credentials from Keychain / Android Keystore upon logout.
  static Future<void> clearAllVaultSecrets() async {
    await _storage.deleteAll();
  }
}
