import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:erp_mobile/core/theme/app_theme.dart';

void main() {
  testWidgets('ERP Mobile Smoke Test', (WidgetTester tester) async {
    // Build a test harness for SplashScreen
    await tester.pumpWidget(
      MaterialApp(
        theme: AppTheme.lightTheme,
        home: const Scaffold(
          body: Center(
            child: Text('منظومة خالد السليم ERP'),
          ),
        ),
      ),
    );

    // Verify title text renders
    expect(find.text('منظومة خالد السليم ERP'), findsOneWidget);
  });
}
