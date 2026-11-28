import 'package:flutter/material.dart';
import 'package:geolocator/geolocator.dart' show Position;
import 'package:provider/provider.dart';

import '../core/constants.dart';
import '../core/theme.dart';
import '../core/utils.dart';
import '../models/report.dart';
import '../providers/auth_provider.dart';
import '../services/alert_service.dart';
import '../services/api_service.dart';
import '../services/location_service.dart';
import '../widgets/soft_card.dart';
import 'login_screen.dart';

/// Community safety map: see approved reports near you and report unsafe
/// places. Reports are approved by the admin before others can see them.
class CommunityScreen extends StatefulWidget {
  const CommunityScreen({super.key});

  @override
  State<CommunityScreen> createState() => _CommunityScreenState();
}

class _CommunityScreenState extends State<CommunityScreen> {
  int _tab = 0; // 0 = nearby, 1 = my reports
  bool _loading = false;
  String? _error;
  double _radius = 5;
  Position? _pos;
  List<CommunityReport> _nearby = [];
  List<CommunityReport> _mine = [];

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  Future<void> _load() async {
    final auth = context.read<AuthProvider>();
    if (!auth.isLoggedIn) return;
    setState(() {
      _loading = true;
      _error = null;
    });
    String? problem;
    try {
      final pos = await LocationService.getCurrent();
      _pos = pos;
      if (pos != null) {
        _nearby = await auth.api.nearbyReports(pos.latitude, pos.longitude, _radius);
      } else {
        _nearby = [];
        problem =
            'Your location is not available, so nearby reports cannot be shown. Turn on GPS and allow location.';
      }
      _mine = await auth.api.myReports();
    } on ApiException catch (e) {
      problem = e.message;
    }
    if (!mounted) return;
    setState(() {
      _error = problem;
      _loading = false;
    });
  }

  Future<void> _openReportSheet() async {
    final sent = await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (_) => _ReportSheet(position: _pos),
    );
    if (!mounted || sent != true) return;
    setState(() => _tab = 1);
    ScaffoldMessenger.of(context).showSnackBar(
      const SnackBar(content: Text('Report sent. It appears for others after the admin approves it.')),
    );
    _load();
  }

  Future<void> _delete(CommunityReport r) async {
    final auth = context.read<AuthProvider>();
    try {
      await auth.api.deleteReport(r.id);
      _load();
    } on ApiException catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.message)));
    }
  }

  @override
  Widget build(BuildContext context) {
    final auth = context.watch<AuthProvider>();
    final cs = Theme.of(context).colorScheme;

    if (!auth.isLoggedIn) {
      return Scaffold(
        appBar: AppBar(title: const Text('Community safety')),
        body: Center(
          child: Padding(
            padding: const EdgeInsets.all(32),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                Icon(Icons.groups, size: 80, color: cs.primary.withAlpha(120)),
                const SizedBox(height: 12),
                const Text('Community reports need an account',
                    textAlign: TextAlign.center,
                    style: TextStyle(fontSize: 20, fontWeight: FontWeight.w800)),
                const SizedBox(height: 6),
                const Text(
                  'Log in to report unsafe places and see what others reported near you.',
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

    final list = _tab == 0 ? _nearby : _mine;
    return Scaffold(
      appBar: AppBar(title: const Text('Community safety')),
      floatingActionButton: FloatingActionButton.extended(
        onPressed: _openReportSheet,
        icon: const Icon(Icons.add_location_alt),
        label: const Text('Report area'),
      ),
      body: RefreshIndicator(
        onRefresh: _load,
        child: ListView(
          physics: const AlwaysScrollableScrollPhysics(),
          padding: const EdgeInsets.fromLTRB(20, 4, 20, 100),
          children: [
            SegmentedButton<int>(
              segments: const [
                ButtonSegment<int>(
                    value: 0, label: Text('Nearby'), icon: Icon(Icons.near_me)),
                ButtonSegment<int>(
                    value: 1,
                    label: Text('My reports'),
                    icon: Icon(Icons.assignment_ind)),
              ],
              selected: {_tab},
              onSelectionChanged: (s) => setState(() => _tab = s.first),
            ),
            const SizedBox(height: 10),
            if (_tab == 0)
              Wrap(
                spacing: 8,
                children: [
                  for (final r in [1.0, 5.0, 10.0, 25.0])
                    ChoiceChip(
                      label: Text('${r.toStringAsFixed(0)} km'),
                      selected: _radius == r,
                      onSelected: (_) {
                        setState(() => _radius = r);
                        _load();
                      },
                    ),
                ],
              ),
            if (_loading)
              const Padding(
                padding: EdgeInsets.all(28),
                child: Center(child: CircularProgressIndicator()),
              ),
            if (_error != null)
              Padding(
                padding: const EdgeInsets.only(top: 14),
                child: Text(_error!,
                    style: const TextStyle(
                        color: AppTheme.danger, fontWeight: FontWeight.w600)),
              ),
            if (!_loading && _error == null && list.isEmpty)
              Padding(
                padding: const EdgeInsets.all(28),
                child: Text(
                  _tab == 0
                      ? 'No approved reports within ${_radius.toStringAsFixed(0)} km.'
                      : 'You have not reported anything yet.',
                  textAlign: TextAlign.center,
                  style: TextStyle(color: cs.onSurface.withAlpha(150)),
                ),
              ),
            for (final r in list)
              Padding(
                padding: const EdgeInsets.only(top: 12),
                child: _ReportCard(
                  report: r,
                  mine: _tab == 1,
                  onDelete: () => _delete(r),
                ),
              ),
          ],
        ),
      ),
    );
  }
}

class _ReportCard extends StatelessWidget {
  const _ReportCard({
    required this.report,
    required this.mine,
    required this.onDelete,
  });

  final CommunityReport report;
  final bool mine;
  final VoidCallback onDelete;

  Color _statusColor(String s) {
    if (s == 'approved') return AppTheme.success;
    if (s == 'pending') return AppTheme.warning;
    return Colors.grey;
  }

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    return SoftCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                decoration: BoxDecoration(
                  color: fade(AppTheme.brand, 0.14),
                  borderRadius: BorderRadius.circular(20),
                ),
                child: Text(report.category,
                    style: const TextStyle(
                        color: AppTheme.brand,
                        fontWeight: FontWeight.w700,
                        fontSize: 12)),
              ),
              const Spacer(),
              if (mine)
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                  decoration: BoxDecoration(
                    color: fade(_statusColor(report.status), 0.16),
                    borderRadius: BorderRadius.circular(20),
                  ),
                  child: Text(report.status,
                      style: TextStyle(
                          color: _statusColor(report.status),
                          fontWeight: FontWeight.w700,
                          fontSize: 12)),
                )
              else if (report.distanceKm != null)
                Text('${report.distanceKm} km away',
                    style: TextStyle(color: cs.onSurface.withAlpha(150), fontSize: 12)),
            ],
          ),
          const SizedBox(height: 8),
          Text(report.description),
          const SizedBox(height: 6),
          Row(
            children: [
              Expanded(
                child: Text(formatServerTime(report.createdAt),
                    style: TextStyle(color: cs.onSurface.withAlpha(140), fontSize: 12)),
              ),
              TextButton.icon(
                onPressed: () =>
                    AlertService.openMap(report.latitude, report.longitude),
                icon: const Icon(Icons.map_outlined, size: 16),
                label: const Text('Map'),
              ),
              if (mine)
                IconButton(
                  tooltip: 'Delete',
                  icon: const Icon(Icons.delete_outline),
                  onPressed: onDelete,
                ),
            ],
          ),
        ],
      ),
    );
  }
}

/// Bottom sheet to report an unsafe area at the user's current location.
class _ReportSheet extends StatefulWidget {
  const _ReportSheet({this.position});

  final Position? position;

  @override
  State<_ReportSheet> createState() => _ReportSheetState();
}

class _ReportSheetState extends State<_ReportSheet> {
  final _form = GlobalKey<FormState>();
  final _desc = TextEditingController();
  String _category = AppConstants.reportCategories.first;
  bool _busy = false;
  String? _error;

  @override
  void dispose() {
    _desc.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    if (!_form.currentState!.validate()) return;
    final api = context.read<AuthProvider>().api;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final pos = widget.position ?? await LocationService.getCurrent();
      if (pos == null) {
        if (mounted) {
          setState(() => _error = 'Could not find your location. Turn on GPS and try again.');
        }
        return;
      }
      await api.postReport(_category, _desc.text.trim(), pos.latitude, pos.longitude);
      if (mounted) Navigator.pop(context, true);
    } on ApiException catch (e) {
      if (mounted) setState(() => _error = e.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: EdgeInsets.fromLTRB(
          20, 0, 20, 20 + MediaQuery.of(context).viewInsets.bottom),
      child: SingleChildScrollView(
        child: Form(
          key: _form,
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Text('Report an unsafe area',
                  style: TextStyle(fontSize: 20, fontWeight: FontWeight.w800)),
              const SizedBox(height: 4),
              const Text('Uses your current location. The admin checks every report.'),
              const SizedBox(height: 14),
              Wrap(
                spacing: 8,
                runSpacing: 4,
                children: [
                  for (final c in AppConstants.reportCategories)
                    ChoiceChip(
                      label: Text(c),
                      selected: _category == c,
                      onSelected: (_) => setState(() => _category = c),
                    ),
                ],
              ),
              const SizedBox(height: 12),
              TextFormField(
                controller: _desc,
                maxLines: 3,
                maxLength: 500,
                decoration: const InputDecoration(
                    labelText: 'What is unsafe here?'),
                validator: (v) => (v == null || v.trim().length < 5)
                    ? 'Write at least 5 characters'
                    : null,
              ),
              if (_error != null)
                Padding(
                  padding: const EdgeInsets.only(bottom: 8),
                  child: Text(_error!,
                      style: const TextStyle(
                          color: AppTheme.danger, fontWeight: FontWeight.w600)),
                ),
              FilledButton(
                onPressed: _busy ? null : _submit,
                style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(52)),
                child: _busy
                    ? const SizedBox(
                        width: 22,
                        height: 22,
                        child: CircularProgressIndicator(strokeWidth: 2.5))
                    : const Text('Send report'),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
