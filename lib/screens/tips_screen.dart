import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../core/theme.dart';
import '../core/utils.dart';
import '../models/content.dart';
import '../providers/auth_provider.dart';
import '../services/api_service.dart';
import '../widgets/soft_card.dart';

/// Safety tips written by the admin (downloaded from the server, cached offline).
class TipsScreen extends StatefulWidget {
  const TipsScreen({super.key});

  @override
  State<TipsScreen> createState() => _TipsScreenState();
}

class _TipsScreenState extends State<TipsScreen> {
  late Future<List<Tip>> _future;

  @override
  void initState() {
    super.initState();
    _future = context.read<AuthProvider>().api.getTips();
  }

  void _retry() {
    setState(() => _future = context.read<AuthProvider>().api.getTips());
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Safety tips')),
      body: FutureBuilder<List<Tip>>(
        future: _future,
        builder: (context, snap) {
          if (snap.connectionState != ConnectionState.done) {
            return const Center(child: CircularProgressIndicator());
          }
          if (snap.hasError) {
            final msg = snap.error is ApiException
                ? (snap.error as ApiException).message
                : 'Could not load tips.';
            return Center(
              child: Padding(
                padding: const EdgeInsets.all(28),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Text(msg, textAlign: TextAlign.center),
                    const SizedBox(height: 14),
                    FilledButton(onPressed: _retry, child: const Text('Try again')),
                  ],
                ),
              ),
            );
          }
          final tips = snap.data ?? [];
          if (tips.isEmpty) return const Center(child: Text('No tips yet.'));
          return ListView.separated(
            padding: const EdgeInsets.fromLTRB(20, 4, 20, 24),
            itemCount: tips.length,
            separatorBuilder: (_, __) => const SizedBox(height: 12),
            itemBuilder: (context, i) {
              final t = tips[i];
              return SoftCard(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                      decoration: BoxDecoration(
                        color: fade(AppTheme.brand, 0.14),
                        borderRadius: BorderRadius.circular(20),
                      ),
                      child: Text(t.category,
                          style: const TextStyle(
                              color: AppTheme.brand,
                              fontWeight: FontWeight.w700,
                              fontSize: 12)),
                    ),
                    const SizedBox(height: 8),
                    Text(t.title,
                        style: const TextStyle(
                            fontSize: 17, fontWeight: FontWeight.w800)),
                    const SizedBox(height: 4),
                    Text(t.body),
                  ],
                ),
              );
            },
          );
        },
      ),
    );
  }
}
