class UserProfile {
  final String id;
  final String email;
  final String fullName;
  final String role;
  final String branch;
  final String? avatarUrl;
  final bool isGoogleAuth;

  UserProfile({
    required this.id,
    required this.email,
    required this.fullName,
    required this.role,
    required this.branch,
    this.avatarUrl,
    this.isGoogleAuth = false,
  });

  factory UserProfile.fromJson(Map<String, dynamic> json) {
    return UserProfile(
      id: json['id'] ?? '',
      email: json['email'] ?? '',
      fullName: json['full_name'] ?? json['fullName'] ?? 'مستخدم المنظومة المعتمد',
      role: json['role'] ?? 'مسؤول نظام',
      branch: json['branch'] ?? 'الفرع الرئيسي - الرياض',
      avatarUrl: json['avatar_url'] ?? json['avatarUrl'],
      isGoogleAuth: json['is_google_auth'] ?? false,
    );
  }

  Map<String, dynamic> toJson() {
    return {
      'id': id,
      'email': email,
      'full_name': fullName,
      'role': role,
      'branch': branch,
      'avatar_url': avatarUrl,
      'is_google_auth': isGoogleAuth,
    };
  }
}
