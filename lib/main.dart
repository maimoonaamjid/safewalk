import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:provider/provider.dart';

import 'core/constants.dart';
import 'core/theme.dart';
import 'providers/auth_provider.dart';
import 'providers/battery_provider.dart';
import 'providers/check_in_provider.dart';
import 'providers/contacts_provider.dart';
import 'providers/incidents_provider.dart';
import 'providers/medical_provider.dart';
import 'providers/settings_provider.dart';
import 'providers/sos_provider.dart';
import 'providers/sync_provider.dart';
import 'providers/tracking_provider.dart';
import 'providers/voice_provider.dart';
import 'screens/home_shell.dart';
import 'screens/login_screen.dart';
import 'screens/sos_overlay.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  await SystemChrome.setPreferredOrientations([DeviceOrientation.portraitUp]);

  // Settings and login state are loaded BEFORE the UI starts, so the theme and
  // the first screen are correct immediately.
  final settings = SettingsProvider();
  await settings.load();
  final auth = AuthProvider();
  await auth.load();

  runApp(SafeWalkApp(settings: settings, auth: auth));
}

class SafeWalkApp extends StatelessWidget {
  const SafeWalkApp({super.key, required this.settings, required this.auth});

  final SettingsProvider settings;
  final AuthProvider auth;

  @override
  Widget build(BuildContext context) {
    return MultiProvider(
      providers: [
        ChangeNotifierProvider<SettingsProvider>.value(value: settings),
        ChangeNotifierProvider<AuthProvider>.value(value: auth),
        ChangeNotifierProvider(create: (_) => ContactsProvider()..load()),
        ChangeNotifierProvider(create: (_) => IncidentsProvider()..load()),
        ChangeNotifierProvider(
          create: (ctx) => MedicalProvider(ctx.read<AuthProvider>())..load(),
        ),
        ChangeNotifierProvider(
          create: (ctx) => TrackingProvider(ctx.read<AuthProvider>()),
        ),
        // SosProvider needs the providers above, so it comes after them.
        ChangeNotifierProvider(
          lazy: false, // create now so shake detection starts immediately
          create: (ctx) => SosProvider(
            ctx.read<SettingsProvider>(),
            ctx.read<ContactsProvider>(),
            ctx.read<IncidentsProvider>(),
            medical: ctx.read<MedicalProvider>(),
            tracking: ctx.read<TrackingProvider>(),
          ),
        ),
        ChangeNotifierProvider(
          create: (ctx) => CheckInProvider(ctx.read<SosProvider>()),
        ),
        // Voice SOS and the low-battery alert need SosProvider.
        ChangeNotifierProvider(
          lazy: false,
          create: (ctx) => VoiceProvider(
            ctx.read<SettingsProvider>(),
            ctx.read<SosProvider>(),
          ),
        ),
        ChangeNotifierProvider(
          lazy: false,
          create: (ctx) => BatteryProvider(
            ctx.read<SettingsProvider>(),
            ctx.read<SosProvider>(),
          ),
        ),
        // Uploads alerts, contacts and the medical ID when logged in.
        ChangeNotifierProvider(
          lazy: false,
          create: (ctx) => SyncProvider(
            ctx.read<AuthProvider>(),
            ctx.read<ContactsProvider>(),
            ctx.read<IncidentsProvider>(),
            ctx.read<MedicalProvider>(),
          ),
        ),
      ],
      child: Selector<SettingsProvider, ThemeMode>(
        selector: (_, s) => s.themeMode,
        builder: (context, mode, _) => MaterialApp(
          title: AppConstants.appName,
          debugShowCheckedModeBanner: false,
          theme: AppTheme.light(),
          darkTheme: AppTheme.dark(),
          themeMode: mode,
          // The SOS screen is drawn ABOVE every page while an alert runs.
          builder: (context, child) => Stack(
            fit: StackFit.expand,
            children: [
              child ?? const SizedBox.shrink(),
              Consumer<SosProvider>(
                builder: (_, sos, __) => sos.state == SosState.idle
                    ? const SizedBox.shrink()
                    : const SosOverlay(),
              ),
            ],
          ),
          home: const AuthGate(),
        ),
      ),
    );
  }
}

/// Shows the login screen until the user logs in or chooses guest mode.
class AuthGate extends StatelessWidget {
  const AuthGate({super.key});

  @override
  Widget build(BuildContext context) {
    final auth = context.watch<AuthProvider>();
    if (!auth.ready) {
      return const Scaffold(body: Center(child: CircularProgressIndicator()));
    }
    return auth.hasChosen ? const HomeShell() : const LoginScreen();
  }
}
