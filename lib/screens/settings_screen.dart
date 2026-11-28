import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../core/theme.dart';
import '../core/utils.dart';
import '../providers/auth_provider.dart';
import '../providers/incidents_provider.dart';
import '../providers/settings_provider.dart';
import '../providers/sync_provider.dart';
import '../providers/voice_provider.dart';
import '../providers/sos_provider.dart';
import '../widgets/sensor_meter.dart';
import '../widgets/soft_card.dart';
import 'login_screen.dart';

class SettingsScreen extends StatefulWidget {
  const SettingsScreen({super.key});

  @override
  State<SettingsScreen> createState() => _SettingsScreenState();
}

class _SettingsScreenState extends State<SettingsScreen> {
  late final TextEditingController _message;

  @override
  void initState() {
    super.initState();
    _message = TextEditingController(
        text: context.read<SettingsProvider>().messageTemplate);
  }

  @override
  void dispose() {
    _message.dispose();
    super.dispose();
  }

  Widget _title(String t) => Padding(
        padding: const EdgeInsets.only(top: 18, bottom: 10),
        child: Text(t,
            style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w800)),
      );

  @override
  Widget build(BuildContext context) {
    final s = context.watch<SettingsProvider>();
    final cs = Theme.of(context).colorScheme;

    return Scaffold(
      appBar: AppBar(title: const Text('Settings')),
      body: ListView(
        padding: const EdgeInsets.fromLTRB(20, 0, 20, 30),
        children: [
          const _AccountCard(),
          // ---- appearance ----
          _title('Appearance'),
          SoftCard(
            child: SizedBox(
              width: double.infinity,
              child: SegmentedButton<ThemeMode>(
                segments: const [
                  ButtonSegment(
                      value: ThemeMode.system,
                      icon: Icon(Icons.brightness_auto),
                      label: Text('Auto')),
                  ButtonSegment(
                      value: ThemeMode.light,
                      icon: Icon(Icons.light_mode),
                      label: Text('Light')),
                  ButtonSegment(
                      value: ThemeMode.dark,
                      icon: Icon(Icons.dark_mode),
                      label: Text('Dark')),
                ],
                selected: {s.themeMode},
                onSelectionChanged: (set) => s.setThemeMode(set.first),
              ),
            ),
          ),

          // ---- shake ----
          _title('Shake detection'),
          SoftCard(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                SwitchListTile(
                  contentPadding: EdgeInsets.zero,
                  title: const Text('Trigger SOS by shaking',
                      style: TextStyle(fontWeight: FontWeight.w700)),
                  subtitle: const Text('Shake hard 3 times within 2 seconds'),
                  value: s.shakeEnabled,
                  onChanged: s.setShakeEnabled,
                ),
                const Divider(),
                Text(
                    'Sensitivity threshold: ${s.shakeThreshold.toStringAsFixed(0)}',
                    style: const TextStyle(fontWeight: FontWeight.w700)),
                Slider(
                  min: 18,
                  max: 40,
                  divisions: 22,
                  value: s.shakeThreshold.clamp(18.0, 40.0),
                  label: s.shakeThreshold.toStringAsFixed(0),
                  onChanged: s.setThreshold,
                ),
                Text(
                  'Lower = easier to trigger (more false alarms). '
                  'Higher = needs a harder shake.',
                  style: TextStyle(
                      fontSize: 12, color: cs.onSurface.withAlpha(150)),
                ),
                const SizedBox(height: 14),
                const Text('Live sensor test',
                    style: TextStyle(fontWeight: FontWeight.w700)),
                const SizedBox(height: 6),
                SensorMeter(threshold: s.shakeThreshold),
              ],
            ),
          ),

          // ---- smart triggers ----
          _title('Smart triggers'),
          const _SmartTriggersCard(),

          // ---- countdown ----
          _title('Cancel countdown'),
          SoftCard(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                    '${s.countdownSeconds} seconds before the alert is prepared',
                    style: const TextStyle(fontWeight: FontWeight.w700)),
                Slider(
                  min: 3,
                  max: 15,
                  divisions: 12,
                  value: s.countdownSeconds.toDouble().clamp(3.0, 15.0),
                  label: '${s.countdownSeconds}s',
                  onChanged: (v) => s.setCountdown(v.round()),
                ),
              ],
            ),
          ),

          // ---- message ----
          _title('Alert message'),
          SoftCard(
            child: Column(
              children: [
                TextField(
                  controller: _message,
                  maxLines: 3,
                  decoration: const InputDecoration(
                      labelText: 'Text sent to your contacts'),
                ),
                const SizedBox(height: 10),
                Align(
                  alignment: Alignment.centerRight,
                  child: FilledButton(
                    onPressed: () {
                      s.setMessage(_message.text);
                      FocusScope.of(context).unfocus();
                      ScaffoldMessenger.of(context).showSnackBar(
                          const SnackBar(content: Text('Message saved')));
                    },
                    child: const Text('Save message'),
                  ),
                ),
                const SizedBox(height: 4),
                Text('The location link and time are added automatically.',
                    style: TextStyle(
                        fontSize: 12, color: cs.onSurface.withAlpha(150))),
              ],
            ),
          ),

          // ---- testing ----
          _title('Testing'),
          SoftCard(
            child: Row(
              children: [
                const Expanded(
                  child: Text(
                      'Run the full alert flow without really needing help.'),
                ),
                const SizedBox(width: 10),
                FilledButton.tonal(
                  onPressed: () => context.read<SosProvider>().trigger('Test'),
                  child: const Text('Test alert'),
                ),
              ],
            ),
          ),

          // ---- about ----
          _title('About & limitations'),
          const SoftCard(
            child: Text(
              'SafeWalk - Mobile Application Development semester project.\n\n'
              '- Shake detection and the check-in timer work while the app is '
              'running.\n'
              '- Android requires you to press Send in the SMS app.\n'
              '- GPS can be slow or inaccurate indoors.\n'
              '- SafeWalk does not replace emergency services.',
            ),
          ),
        ],
      ),
    );
  }
}

/// Account, sync status and server address.
class _AccountCard extends StatefulWidget {
  const _AccountCard();

  @override
  State<_AccountCard> createState() => _AccountCardState();
}

class _AccountCardState extends State<_AccountCard> {
  late final TextEditingController _server =
      TextEditingController(text: context.read<AuthProvider>().serverUrl);

  @override
  void dispose() {
    _server.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final auth = context.watch<AuthProvider>();
    final sync = context.watch<SyncProvider>();
    final pending = context.watch<IncidentsProvider>().pending;
    final cs = Theme.of(context).colorScheme;

    return Padding(
      padding: const EdgeInsets.only(top: 8),
      child: SoftCard(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                CircleAvatar(
                  backgroundColor: fade(AppTheme.brand, 0.15),
                  child: Icon(
                      auth.isLoggedIn ? Icons.person : Icons.person_outline,
                      color: AppTheme.brand),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(auth.isLoggedIn ? auth.displayName : 'Guest mode',
                          style: const TextStyle(
                              fontWeight: FontWeight.w800, fontSize: 16)),
                      Text(
                          auth.isLoggedIn ? auth.email : 'Data stays on this phone',
                          style: TextStyle(
                              fontSize: 12, color: cs.onSurface.withAlpha(150))),
                    ],
                  ),
                ),
              ],
            ),
            const SizedBox(height: 12),
            if (auth.isLoggedIn) ...[
              Text(pending == 0
                  ? 'All alerts are uploaded'
                  : '$pending alert(s) waiting to upload'),
              if (sync.lastMessage != null)
                Text(sync.lastMessage!,
                    style: TextStyle(
                        fontSize: 12, color: cs.onSurface.withAlpha(150))),
              const SizedBox(height: 10),
              Row(
                children: [
                  FilledButton.tonalIcon(
                    onPressed: sync.syncing
                        ? null
                        : () async {
                            final msg =
                                await context.read<SyncProvider>().syncNow();
                            if (!mounted) return;
                            ScaffoldMessenger.of(context)
                                .showSnackBar(SnackBar(content: Text(msg)));
                          },
                    icon: const Icon(Icons.sync),
                    label: Text(sync.syncing ? 'Syncing...' : 'Sync now'),
                  ),
                  const SizedBox(width: 8),
                  TextButton(
                    onPressed: () => context.read<AuthProvider>().logout(),
                    child: const Text('Log out'),
                  ),
                ],
              ),
            ] else
              FilledButton(
                onPressed: () => Navigator.of(context).push(MaterialPageRoute(
                    builder: (_) => const LoginScreen(isModal: true))),
                child: const Text('Log in or register'),
              ),
            const Divider(height: 28),
            TextField(
              controller: _server,
              keyboardType: TextInputType.url,
              decoration: const InputDecoration(
                labelText: 'Server address',
                helperText: 'Real phone: http://<PC IP>:3000',
              ),
            ),
            const SizedBox(height: 8),
            Align(
              alignment: Alignment.centerRight,
              child: OutlinedButton(
                onPressed: () async {
                  await context.read<AuthProvider>().setServerUrl(_server.text);
                  if (!mounted) return;
                  ScaffoldMessenger.of(context).showSnackBar(
                      const SnackBar(content: Text('Server address saved')));
                },
                child: const Text('Save address'),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// Voice-activated SOS and the low-battery alert.
class _SmartTriggersCard extends StatefulWidget {
  const _SmartTriggersCard();

  @override
  State<_SmartTriggersCard> createState() => _SmartTriggersCardState();
}

class _SmartTriggersCardState extends State<_SmartTriggersCard> {
  late final TextEditingController _word =
      TextEditingController(text: context.read<SettingsProvider>().voiceWord);

  @override
  void dispose() {
    _word.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final s = context.watch<SettingsProvider>();
    final voice = context.watch<VoiceProvider>();
    final cs = Theme.of(context).colorScheme;
    final small = TextStyle(fontSize: 12, color: cs.onSurface.withAlpha(150));

    return SoftCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          SwitchListTile(
            contentPadding: EdgeInsets.zero,
            title: const Text('Voice-activated SOS',
                style: TextStyle(fontWeight: FontWeight.w700)),
            subtitle: const Text('Say your secret word while the app is open'),
            value: s.voiceEnabled,
            onChanged: s.setVoiceEnabled,
          ),
          if (s.voiceEnabled) ...[
            Text(voice.status, style: small),
            const SizedBox(height: 8),
            Row(
              children: [
                Expanded(
                  child: TextField(
                    controller: _word,
                    decoration:
                        const InputDecoration(labelText: 'Secret word or phrase'),
                  ),
                ),
                const SizedBox(width: 8),
                FilledButton(
                  onPressed: () {
                    s.setVoiceWord(_word.text);
                    FocusScope.of(context).unfocus();
                    ScaffoldMessenger.of(context).showSnackBar(
                        const SnackBar(content: Text('Secret word saved')));
                  },
                  child: const Text('Save'),
                ),
              ],
            ),
            const SizedBox(height: 6),
            Text(
              'Pick something you will not say by accident. It listens only while '
              'the app is open, and accuracy depends on your phone.',
              style: small,
            ),
          ],
          const Divider(height: 28),
          SwitchListTile(
            contentPadding: EdgeInsets.zero,
            title: const Text('Low battery alert',
                style: TextStyle(fontWeight: FontWeight.w700)),
            subtitle: const Text('Prepare a message for your contacts when the battery is low'),
            value: s.batteryAlertEnabled,
            onChanged: s.setBatteryAlertEnabled,
          ),
          if (s.batteryAlertEnabled) ...[
            Text('Alert at ${s.batteryThreshold}%',
                style: const TextStyle(fontWeight: FontWeight.w700)),
            Slider(
              min: 5,
              max: 30,
              divisions: 25,
              value: s.batteryThreshold.toDouble().clamp(5.0, 30.0),
              label: '${s.batteryThreshold}%',
              onChanged: (v) => s.setBatteryThreshold(v.round()),
            ),
          ],
        ],
      ),
    );
  }
}
