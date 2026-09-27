class ErpNotificationItem {
  final String id;
  final String? userId;
  final String companyId;
  final String title;
  final String body;
  final String type;
  final String priority;
  final bool isRead;
  final DateTime createdAt;
  final Map<String, dynamic>? data;

  ErpNotificationItem({
    required this.id,
    this.userId,
    required this.companyId,
    required this.title,
    required this.body,
    required this.type,
    this.priority = 'normal',
    required this.isRead,
    required this.createdAt,
    this.data,
  });

  factory ErpNotificationItem.fromJson(Map<String, dynamic> json) {
    return ErpNotificationItem(
      id: json['id'] ?? '',
      userId: json['user_id'],
      companyId: json['company_id'] ?? 'ALL',
      title: json['title'] ?? 'إشعار جديد',
      body: json['body'] ?? '',
      type: json['type'] ?? 'general',
      priority: json['priority'] ?? 'normal',
      isRead: json['is_read'] ?? false,
      createdAt: json['created_at'] != null 
          ? DateTime.tryParse(json['created_at']) ?? DateTime.now()
          : DateTime.now(),
      data: json['data'] is Map<String, dynamic> ? json['data'] : null,
    );
  }

  Map<String, dynamic> toJson() {
    return {
      'id': id,
      'user_id': userId,
      'company_id': companyId,
      'title': title,
      'body': body,
      'type': type,
      'priority': priority,
      'is_read': isRead,
      'created_at': createdAt.toIso8601String(),
      'data': data,
    };
  }
}
