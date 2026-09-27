import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:provider/provider.dart';
import 'package:firebase_core/firebase_core.dart';
import 'core/theme/app_theme.dart';
import 'core/services/supabase_service.dart';
import 'core/services/fcm_service.dart';
import 'screens/splash_screen.dart';

void main() async {
  WidgetsFlutterBinding.ensureInitialized();

  // Prevent uncaught Flutter errors from freezing the app to a blank screen
  FlutterError.onError = (FlutterErrorDetails details) {
    FlutterError.presentError(details);
    debugPrint('[FlutterError] ${details.exceptionAsString()}');
  };

  final supabaseService = SupabaseService();

  // 1. Immediately launch UI to display the branded splash screen without waiting on network
  runApp(
    MultiProvider(
      providers: [
        ChangeNotifierProvider<SupabaseService>.value(value: supabaseService),
      ],
      child: const ErpMobileApp(),
    ),
  );

  // 2. Initialize Firebase and Supabase asynchronously in background
  Future.microtask(() async {
    try {
      await Firebase.initializeApp();
      debugPrint('[Firebase] Background initialized successfully');
      
      final fcmService = FcmService();
      await fcmService.initialize();
      debugPrint('[FCM] Background initialized successfully');
    } catch (e) {
      debugPrint('[Firebase/FCM] Notice: Running with local fallback: $e');
    }

    try {
      await supabaseService.initialize();
      debugPrint('[Supabase] Background initialized successfully');
    } catch (e) {
      debugPrint('[Supabase] Notice: Running with offline fallback: $e');
    }
  });
}

class ErpMobileApp extends StatelessWidget {
  const ErpMobileApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'منظومة خالد السليم ERP',
      debugShowCheckedModeBanner: false,
      theme: AppTheme.lightTheme,
      locale: const Locale('ar', 'SA'),
      supportedLocales: const [
        Locale('ar', 'SA'),
        Locale('en', 'US'),
      ],
      localizationsDelegates: const [
        GlobalMaterialLocalizations.delegate,
        GlobalWidgetsLocalizations.delegate,
        GlobalCupertinoLocalizations.delegate,
      ],
      builder: (context, child) {
        // Safe Error Widget fallback if any sub-widget crashes
        ErrorWidget.builder = (FlutterErrorDetails errorDetails) {
          return Scaffold(
            backgroundColor: AppTheme.primaryNavy,
            body: Center(
              child: Padding(
                padding: const EdgeInsets.all(24.0),
                child: Column(
                  mainAxisAlignment: MainAxisAlignment.center,
                  children: [
                    const Icon(Icons.error_outline, color: AppTheme.goldAccent, size: 54),
                    const SizedBox(height: 16),
                    const Text(
                      'منظومة خالد السليم ERP',
                      style: TextStyle(color: Colors.white, fontSize: 18, fontWeight: FontWeight.bold),
                    ),
                    const SizedBox(height: 8),
                    Text(
                      errorDetails.exceptionAsString(),
                      textAlign: TextAlign.center,
                      style: const TextStyle(color: Colors.white70, fontSize: 12),
                    ),
                  ],
                ),
              ),
            ),
          );
        };
        return child ?? const SplashScreen();
      },
      home: const SplashScreen(),
    );
  }
}
