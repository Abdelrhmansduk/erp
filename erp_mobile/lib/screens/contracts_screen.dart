import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';
import '../core/theme/app_theme.dart';

class ContractsScreen extends StatefulWidget {
  const ContractsScreen({super.key});

  @override
  State<ContractsScreen> createState() => _ContractsScreenState();
}

class _ContractsScreenState extends State<ContractsScreen> {
  String _selectedFilter = 'ALL';
  final _searchController = TextEditingController();

  final List<Map<String, dynamic>> _contracts = [
    {
      'id': 'MS-99421',
      'type': 'recruitment',
      'client': 'عبدالله بن محمد القحطاني',
      'profession': 'عاملة منزلية',
      'nationality': 'الفلبين',
      'company': 'الصفا الماسي',
      'companyColor': const Color(0xFF0284C7),
      'status': 'جاري الاستقدام',
      'statusColor': const Color(0xFF0284C7),
      'date': '2026-09-24',
      'amount': '14,500 ر.س'
    },
    {
      'id': 'MS-99380',
      'type': 'recruitment',
      'client': 'سلطان عبدالعزيز الدوسري',
      'profession': 'سائق خاص',
      'nationality': 'الهند',
      'company': 'الصفا الماسي',
      'companyColor': const Color(0xFF0284C7),
      'status': 'تم إصدار التأشيرة',
      'statusColor': AppTheme.emeraldGreen,
      'date': '2026-09-22',
      'amount': '11,200 ر.س'
    },
    {
      'id': 'YQ-4102',
      'type': 'rent',
      'client': 'شركة الأفق للمقاولات العامة',
      'profession': 'كوادر مهنية (باقة 6 شهور)',
      'nationality': 'متعدد الجنسيات',
      'company': 'الياقوت الشرقية',
      'companyColor': const Color(0xFFE11D48),
      'status': 'عقد نشط',
      'statusColor': AppTheme.emeraldGreen,
      'date': '2026-09-20',
      'amount': '36,000 ر.س'
    },
    {
      'id': 'MS-99115',
      'type': 'recruitment',
      'client': 'ماجد إبراهيم السبيعي',
      'profession': 'عاملة منزلية',
      'nationality': 'أوغندا',
      'company': 'الصفا الماسي',
      'companyColor': const Color(0xFF0284C7),
      'status': 'مكتمل - واصل للمملكة',
      'statusColor': const Color(0xFF059669),
      'date': '2026-09-18',
      'amount': '9,800 ر.س'
    },
    {
      'id': 'TR-8812',
      'type': 'transfer',
      'client': 'خالد ناصر الشهراني',
      'profession': 'نقل خدمات - سائق خاص',
      'nationality': 'الفلبين',
      'company': 'مركز الإيواء',
      'companyColor': AppTheme.goldAccent,
      'status': 'بانتظار موافقة قوى',
      'statusColor': AppTheme.goldAccent,
      'date': '2026-09-15',
      'amount': '6,500 ر.س'
    },
  ];

  @override
  void dispose() {
    _searchController.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final query = _searchController.text.trim().toLowerCase();
    final filtered = _contracts.where((c) {
      if (_selectedFilter != 'ALL' && c['type'] != _selectedFilter) return false;
      if (query.isNotEmpty) {
        final matchesClient = (c['client'] as String).toLowerCase().contains(query);
        final matchesId = (c['id'] as String).toLowerCase().contains(query);
        return matchesClient || matchesId;
      }
      return true;
    }).toList();

    return Scaffold(
      appBar: AppBar(
        title: Text(
          'سجل العقود والمذكرات',
          style: GoogleFonts.cairo(fontWeight: FontWeight.bold, fontSize: 16),
        ),
      ),
      body: Column(
        children: [
          // Search & Filters Header
          Container(
            padding: const EdgeInsets.all(16),
            color: Colors.white,
            child: Column(
              children: [
                TextField(
                  controller: _searchController,
                  onChanged: (_) => setState(() {}),
                  decoration: InputDecoration(
                    hintText: 'البحث باسم العميل أو رقم العقد...',
                    prefixIcon: const Icon(Icons.search, size: 20),
                    suffixIcon: query.isNotEmpty
                        ? IconButton(
                            icon: const Icon(Icons.clear, size: 18),
                            onPressed: () {
                              _searchController.clear();
                              setState(() {});
                            },
                          )
                        : null,
                  ),
                ),
                const SizedBox(height: 12),
                SingleChildScrollView(
                  scrollDirection: Axis.horizontal,
                  child: Row(
                    children: [
                      _buildFilterChip('ALL', 'جميع العقود'),
                      const SizedBox(width: 8),
                      _buildFilterChip('recruitment', 'عقود الاستقدام مساند'),
                      const SizedBox(width: 8),
                      _buildFilterChip('rent', 'عقود التأجير (الياقوت)'),
                      const SizedBox(width: 8),
                      _buildFilterChip('transfer', 'نقل الخدمات والإيواء'),
                    ],
                  ),
                ),
              ],
            ),
          ),

          // Contracts List
          Expanded(
            child: ListView.separated(
              padding: const EdgeInsets.all(16),
              itemCount: filtered.length,
              separatorBuilder: (_, __) => const SizedBox(height: 12),
              itemBuilder: (context, index) {
                final contract = filtered[index];
                return Card(
                  child: Padding(
                    padding: const EdgeInsets.all(16),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(
                          mainAxisAlignment: MainAxisAlignment.spaceBetween,
                          children: [
                            Text(
                              contract['id'],
                              style: GoogleFonts.cairo(
                                fontWeight: FontWeight.bold,
                                fontSize: 14,
                                color: AppTheme.primaryNavy,
                              ),
                            ),
                            Container(
                              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 3),
                              decoration: BoxDecoration(
                                color: (contract['statusColor'] as Color).withValues(alpha: 0.1),
                                borderRadius: BorderRadius.circular(20),
                                border: Border.all(
                                  color: (contract['statusColor'] as Color).withValues(alpha: 0.3),
                                ),
                              ),
                              child: Text(
                                contract['status'],
                                style: GoogleFonts.cairo(
                                  color: contract['statusColor'] as Color,
                                  fontSize: 11,
                                  fontWeight: FontWeight.bold,
                                ),
                              ),
                            ),
                          ],
                        ),
                        const SizedBox(height: 8),
                        Text(
                          contract['client'],
                          style: GoogleFonts.cairo(
                            fontSize: 13.5,
                            fontWeight: FontWeight.bold,
                            color: AppTheme.textDark,
                          ),
                        ),
                        const SizedBox(height: 4),
                        Row(
                          children: [
                            const Icon(Icons.work_outline, size: 14, color: AppTheme.textMuted),
                            const SizedBox(width: 4),
                            Text(
                              '${contract['profession']} • ${contract['nationality']}',
                              style: GoogleFonts.cairo(fontSize: 11.5, color: AppTheme.textMuted),
                            ),
                          ],
                        ),
                        const Divider(height: 20, color: AppTheme.cardBorder),
                        Row(
                          mainAxisAlignment: MainAxisAlignment.spaceBetween,
                          children: [
                            Row(
                              children: [
                                Container(
                                  width: 8,
                                  height: 8,
                                  decoration: BoxDecoration(
                                    color: contract['companyColor'] as Color,
                                    shape: BoxShape.circle,
                                  ),
                                ),
                                const SizedBox(width: 6),
                                Text(
                                  contract['company'],
                                  style: GoogleFonts.cairo(
                                    fontSize: 11,
                                    fontWeight: FontWeight.w600,
                                    color: contract['companyColor'] as Color,
                                  ),
                                ),
                              ],
                            ),
                            Text(
                              contract['amount'],
                              style: GoogleFonts.cairo(
                                fontSize: 13,
                                fontWeight: FontWeight.bold,
                                color: AppTheme.textDark,
                              ),
                            ),
                          ],
                        ),
                      ],
                    ),
                  ),
                );
              },
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildFilterChip(String key, String label) {
    final isSelected = _selectedFilter == key;
    return ChoiceChip(
      label: Text(
        label,
        style: GoogleFonts.cairo(
          fontSize: 11.5,
          color: isSelected ? Colors.white : AppTheme.textDark,
          fontWeight: isSelected ? FontWeight.bold : FontWeight.normal,
        ),
      ),
      selected: isSelected,
      selectedColor: AppTheme.primaryNavy,
      backgroundColor: Colors.white,
      side: BorderSide(color: isSelected ? AppTheme.primaryNavy : AppTheme.cardBorder),
      onSelected: (val) {
        if (val) setState(() => _selectedFilter = key);
      },
    );
  }
}
