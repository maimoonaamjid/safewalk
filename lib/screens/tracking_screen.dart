import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:provider/provider.dart';

import '../core/theme.dart';
import '../core/utils.dart';
import '../providers/auth_provider.dart';
import '../providers/contacts_provider.dart';
import '../providers/tracking_provider.dart';
import '../services/alert_service.dart';
import '../services/api_service.dart';
import '../widgets/soft_card.dart';
import 'login_screen.dart';

/// Live location sharing and journey monitoring.
/// With [journeyMode] an expected arrival time is required.
class TrackingScreen extends StatefulWidget {
  const TrackingScreen({super.key, this.journeyMode = false});

  final bool journeyMode;

  @override
  State<TrackingScreen> createState() => _TrackingScreenState();
}

class _TrackingScreenState extends State<TrackingScreen> {
  final _dest = TextEditingController();
  int? _eta;
  int _share = 120;
  String? _error;
  Timer? _ui;

  @override
  void initState() {
    super.initState();
    _eta = widget.journeyMode ? 30 : null;
    // Redraw now and then so the arrival countdown stays correct.
    _ui = Timer.periodic(const Duration(seconds: 20), (_) {
      if (mounted) setState(() {});
    });
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (context.read<AuthProvider>().isLoggedIn) {
        context.read<TrackingProvider>().refresh();
      }
    });
  }

  @override
  void dispose() {
    _ui?.cancel();
    _dest.dispose();
    super.dispose();
  }

  Future<void> _start() async {
    setState(() => _error = null);
    try {
      await context.read<TrackingProvider>().start(
            destination: _dest.text.trim(),
            etaMinutes: _eta,
            shareMinutes: _share,
          );
    } on ApiException catch (e) {
      if (mounted) setState(() => _error = e.message);
    }
  }

  Future<void> _finish(Future<void> Function() action, String doneText) async {
    try {
      await action();
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(doneText)));
    } on ApiException catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.message)));
    }
  }

  String _etaText(DateTime eta) {
    final mins = eta.difference(DateTime.now().toUtc()).inMinutes;
    return mins >= 0
        ? 'Expected to arrive in about $mins min'
        : 'Expected arrival was ${-mins} min ago';
  }

  @override
  Widget build(BuildContext context) {
    final auth = context.watch<AuthProvider>();
    final tracking = context.watch<TrackingProvider>();
    final cs = Theme.of(context).colorScheme;
    final title = widget.journeyMode ? 'Journey monitor' : 'Live location';

    if (!auth.isLoggedIn) {
      return Scaffold(
        appBar: AppBar(title: Text(title)),
        body: Center(
          child: Padding(
            padding: const EdgeInsets.all(32),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                Icon(Icons.share_location, size: 80, color: cs.primary.withAlpha(120)),
                const SizedBox(height: 12),
                const Text('Sharing needs an account',
                    style: TextStyle(fontSize: 20, fontWeight: FontWeight.w800)),
                const SizedBox(height: 6),
                const Text(
                  'Log in so your contacts can follow you with a link.',
                  textAlign: TextAlign.center,
                ),
                const SizedBox(height: 18),
                FilledButton(
                  onPressed: () => Navigator.of(context).push(MaterialPageRoute(
                      builder: (_) => const LoginScreen(isModal: true))),
                  child: const Text('Log in or register'),
                ),
              ],
            ),
          ),
        ),
      );
    }

    return Scaffold(
      appBar: AppBar(title: Text(title)),
      body: ListView(
        padding: const EdgeInsets.fromLTRB(20, 4, 20, 28),
        children: [
          if (tracking.active) ..._activeView(tracking, cs) else ..._formView(tracking, cs),
        ],
      ),
    );
  }

  // ---------- running session ----------
  List<Widget> _activeView(TrackingProvider t, ColorScheme cs) {
    final s = t.session!;
    final link = t.link ?? '';
    final overdue = s.status == 'overdue';
    final contacts = context.read<ContactsProvider>().items;
    final message = 'I am sharing my live location with you. Follow me here: $link';

    return [
      SoftCard(
        color: fade(overdue ? AppTheme.danger : AppTheme.success, 0.14),
        child: Row(
          children: [
            Icon(overdue ? Icons.warning_amber_rounded : Icons.share_location,
                color: overdue ? AppTheme.danger : AppTheme.success, size: 30),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(overdue ? 'Journey overdue' : 'Sharing your location',
                      style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 16)),
                  if (s.destination != null && s.destination!.isNotEmpty)
                    Text('To: ${s.destination}'),
                  if (s.eta != null) Text(_etaText(s.eta!)),
                ],
              ),
            ),
          ],
        ),
      ),
      const SizedBox(height: 12),
      SoftCard(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text('Link for your trusted contacts',
                style: TextStyle(fontWeight: FontWeight.w700)),
            const SizedBox(height: 6),
            SelectableText(link, style: TextStyle(color: cs.primary, fontSize: 13)),
            const SizedBox(height: 10),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: [
                OutlinedButton.icon(
                  onPressed: () async {
                    await Clipboard.setData(ClipboardData(text: link));
                    if (!mounted) return;
                    ScaffoldMessenger.of(context)
                        .showSnackBar(const SnackBar(content: Text('Link copied')));
                  },
                  icon: const Icon(Icons.copy, size: 18),
                  label: const Text('Copy'),
                ),
                OutlinedButton.icon(
                  onPressed: () => AlertService.share(message),
                  icon: const Icon(Icons.share, size: 18),
                  label: const Text('Share'),
                ),
                if (contacts.isNotEmpty)
                  FilledButton.tonalIcon(
                    onPressed: () => AlertService.sendSms(
                        contacts.map((c) => c.phone).toList(), message),
                    icon: const Icon(Icons.sms, size: 18),
                    label: Text('SMS contacts (${contacts.length})'),
                  ),
              ],
            ),
            const SizedBox(height: 10),
            Text(
              t.lastSent == null
                  ? 'Waiting for the first location...'
                  : 'Last location sent at ${formatDateTime(t.lastSent!)}',
              style: TextStyle(fontSize: 12, color: cs.onSurface.withAlpha(150)),
            ),
            if (t.error != null)
              Padding(
                padding: const EdgeInsets.only(top: 6),
                child: Text(t.error!,
                    style: const TextStyle(color: AppTheme.danger, fontSize: 12)),
              ),
          ],
        ),
      ),
      const SizedBox(height: 12),
      if (s.eta != null)
        FilledButton.icon(
          onPressed: () => _finish(t.arrived, 'Marked as arrived. Sharing stopped.'),
          style: FilledButton.styleFrom(
              backgroundColor: AppTheme.success, minimumSize: const Size.fromHeight(54)),
          icon: const Icon(Icons.check_circle),
          label: const Text('I arrived safely'),
        ),
      if (s.eta != null) const SizedBox(height: 10),
      OutlinedButton.icon(
        onPressed: () => _finish(t.stop, 'Sharing stopped'),
        style: OutlinedButton.styleFrom(minimumSize: const Size.fromHeight(50)),
        icon: const Icon(Icons.stop_circle_outlined),
        label: const Text('Stop sharing'),
      ),
      const SizedBox(height: 14),
      Text(
        'Keep the app open while sharing. Your contacts can open the link only '
        'if the server can be reached from their network (same Wi-Fi, or a '
        'server on the internet).',
        style: TextStyle(fontSize: 12, color: cs.onSurface.withAlpha(140)),
      ),
    ];
  }

  // ---------- start form ----------
  List<Widget> _formView(TrackingProvider t, ColorScheme cs) {
    return [
      Text(
        widget.journeyMode
            ? 'Choose where you are going and when you should arrive. If you are late, your contacts see OVERDUE on the link and the app starts an SOS alert.'
            : 'Let trusted people follow your trip on a map. Only people with the link can see you, and you can stop at any time.',
        style: TextStyle(color: cs.onSurface.withAlpha(170)),
      ),
      const SizedBox(height: 16),
      SoftCard(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            TextField(
              controller: _dest,
              decoration: const InputDecoration(
                  labelText: 'Destination (optional)',
                  prefixIcon: Icon(Icons.flag)),
            ),
            const SizedBox(height: 16),
            Text(widget.journeyMode ? 'Arrive within' : 'Journey monitoring (optional)',
                style: const TextStyle(fontWeight: FontWeight.w700)),
            const SizedBox(height: 8),
            Wrap(
              spacing: 8,
              children: [
                if (!widget.journeyMode)
                  ChoiceChip(
                    label: const Text('Off'),
                    selected: _eta == null,
                    onSelected: (_) => setState(() => _eta = null),
                  ),
                for (final m in [15, 30, 60, 120])
                  ChoiceChip(
                    label: Text(m < 60 ? '$m min' : '${m ~/ 60} h'),
                    selected: _eta == m,
                    onSelected: (_) => setState(() => _eta = m),
                  ),
              ],
            ),
            const SizedBox(height: 16),
            const Text('Share location for', style: TextStyle(fontWeight: FontWeight.w700)),
            const SizedBox(height: 8),
            Wrap(
              spacing: 8,
              children: [
                for (final m in [30, 60, 120, 240])
                  ChoiceChip(
                    label: Text(m < 60 ? '$m min' : '${m ~/ 60} h'),
                    selected: _share == m,
                    onSelected: (_) => setState(() => _share = m),
                  ),
              ],
            ),
            if (_error != null || t.error != null)
              Padding(
                padding: const EdgeInsets.only(top: 12),
                child: Text(_error ?? t.error!,
                    style: const TextStyle(
                        color: AppTheme.danger, fontWeight: FontWeight.w600)),
              ),
            const SizedBox(height: 16),
            FilledButton.icon(
              onPressed: t.busy ? null : _start,
              style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(52)),
              icon: t.busy
                  ? const SizedBox(
                      width: 18,
                      height: 18,
                      child: CircularProgressIndicator(strokeWidth: 2.5))
                  : const Icon(Icons.play_arrow),
              label: Text(widget.journeyMode ? 'Start journey' : 'Start sharing'),
            ),
          ],
        ),
      ),
    ];
  }
}
