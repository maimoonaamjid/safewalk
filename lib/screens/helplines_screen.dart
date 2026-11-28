import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../core/constants.dart';
import '../core/theme.dart';
import '../core/utils.dart';
import '../models/content.dart';
import '../providers/auth_provider.dart';
import '../services/alert_service.dart';
import '../services/api_service.dart';
import '../widgets/soft_card.dart';

class _HelplineResult {
  _HelplineResult(this.items, this.offline);
  final List<Helpline> items;
  final bool offline;
}

/// Emergency numbers managed by the admin. If the server and the saved copy
/// are both unavailable, the two built-in numbers are shown.
class HelplinesScreen extends StatefulWidget {
  const HelplinesScreen({super.key});

  @override
  State<HelplinesScreen> createState() => _HelplinesScreenState();
}

class _HelplinesScreenState extends State<HelplinesScreen> {
  late Future<_HelplineResult> _future;

  @override
  void initState() {
    super.initState();
    _future = _fetch();
  }

  Future<_HelplineResult> _fetch() async {
    final api = context.read<AuthProvider>().api;
    try {
      return _HelplineResult(await api.getHelplines(), false);
    } on ApiException {
      return _HelplineResult([
        Helpline(
            id: 0,
            name: AppConstants.rescue.label,
            number: AppConstants.rescue.number,
            description: 'Built-in number'),
        Helpline(
            id: 0,
            name: AppConstants.police.label,
            number: AppConstants.police.number,
            description: 'Built-in number'),
      ], true);
    }
  }

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    return Scaffold(
      appBar: AppBar(title: const Text('Helplines')),
      body: FutureBuilder<_HelplineResult>(
        future: _future,
        builder: (context, snap) {
          if (!snap.hasData) {
            return const Center(child: CircularProgressIndicator());
          }
          final r = snap.data!;
          return ListView(
            padding: const EdgeInsets.fromLTRB(20, 4, 20, 24),
            children: [
              if (r.offline)
                Padding(
                  padding: const EdgeInsets.only(bottom: 12),
                  child: Text(
                    'Offline: showing the built-in numbers only.',
                    style: TextStyle(color: cs.onSurface.withAlpha(150)),
                  ),
                ),
              for (final h in r.items)
                Padding(
                  padding: const EdgeInsets.only(bottom: 12),
                  child: SoftCard(
                    child: Row(
                      children: [
                        Container(
                          padding: const EdgeInsets.all(10),
                          decoration: BoxDecoration(
                            color: fade(AppTheme.danger, 0.14),
                            borderRadius: BorderRadius.circular(14),
                          ),
                          child: const Icon(Icons.call, color: AppTheme.danger),
                        ),
                        const SizedBox(width: 14),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(h.name,
                                  style: const TextStyle(
                                      fontWeight: FontWeight.w800, fontSize: 16)),
                              if (h.description.isNotEmpty)
                                Text(h.description,
                                    style: TextStyle(
                                        color: cs.onSurface.withAlpha(150),
                                        fontSize: 12)),
                            ],
                          ),
                        ),
                        FilledButton(
                          onPressed: () => AlertService.call(h.number),
                          style: FilledButton.styleFrom(
                              backgroundColor: AppTheme.success),
                          child: Text(h.number),
                        ),
                      ],
                    ),
                  ),
                ),
            ],
          );
        },
      ),
    );
  }
}
