import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../core/theme.dart';
import '../core/utils.dart';
import '../models/place.dart';
import '../providers/auth_provider.dart';
import '../services/alert_service.dart';
import '../services/api_service.dart';
import '../services/location_service.dart';
import '../widgets/soft_card.dart';

/// Hospitals, police stations, fire stations and pharmacies near the user.
/// Data comes from OpenStreetMap (through the SafeWalk server) plus places
/// added by the admin. Works for guests too, but needs internet.
class NearbyScreen extends StatefulWidget {
  const NearbyScreen({super.key});

  @override
  State<NearbyScreen> createState() => _NearbyScreenState();
}

class _NearbyScreenState extends State<NearbyScreen> {
  static const _types = <String, List<Object>>{
    'hospital': ['Hospitals', Icons.local_hospital],
    'police': ['Police', Icons.local_police],
    'fire': ['Fire', Icons.local_fire_department],
    'pharmacy': ['Pharmacies', Icons.medication],
  };

  String _type = 'hospital';
  double _radius = 5;
  bool _loading = false;
  String? _error;
  String? _warning;
  List<Place> _places = [];

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _search());
  }

  Future<void> _search() async {
    final api = context.read<AuthProvider>().api;
    setState(() {
      _loading = true;
      _error = null;
      _warning = null;
    });
    String? problem;
    String? warning;
    var found = <Place>[];
    try {
      final pos = await LocationService.getCurrent();
      if (pos == null) {
        problem = 'Your location is not available. Turn on GPS and allow location.';
      } else {
        final r = await api.nearbyPlaces(pos.latitude, pos.longitude, _radius, _type);
        found = r.places;
        warning = r.warning;
      }
    } on ApiException catch (e) {
      problem = e.message;
    }
    if (!mounted) return;
    setState(() {
      _places = found;
      _error = problem;
      _warning = warning;
      _loading = false;
    });
  }

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final icon = _types[_type]![1] as IconData;
    return Scaffold(
      appBar: AppBar(title: const Text('Nearby help')),
      body: RefreshIndicator(
        onRefresh: _search,
        child: ListView(
          physics: const AlwaysScrollableScrollPhysics(),
          padding: const EdgeInsets.fromLTRB(20, 4, 20, 28),
          children: [
            Wrap(
              spacing: 8,
              runSpacing: 4,
              children: [
                for (final e in _types.entries)
                  ChoiceChip(
                    avatar: Icon(e.value[1] as IconData, size: 18),
                    label: Text(e.value[0] as String),
                    selected: _type == e.key,
                    onSelected: (_) {
                      setState(() => _type = e.key);
                      _search();
                    },
                  ),
              ],
            ),
            const SizedBox(height: 8),
            Wrap(
              spacing: 8,
              children: [
                for (final r in [1.0, 3.0, 5.0, 10.0, 25.0])
                  ChoiceChip(
                    label: Text('${r.toStringAsFixed(0)} km'),
                    selected: _radius == r,
                    onSelected: (_) {
                      setState(() => _radius = r);
                      _search();
                    },
                  ),
              ],
            ),
            if (_loading)
              const Padding(
                padding: EdgeInsets.all(28),
                child: Center(child: CircularProgressIndicator()),
              ),
            if (_warning != null)
              Padding(
                padding: const EdgeInsets.only(top: 12),
                child: Text(_warning!, style: TextStyle(color: cs.onSurface.withAlpha(160))),
              ),
            if (_error != null)
              Padding(
                padding: const EdgeInsets.only(top: 12),
                child: Text(_error!,
                    style: const TextStyle(
                        color: AppTheme.danger, fontWeight: FontWeight.w600)),
              ),
            if (!_loading && _error == null && _places.isEmpty)
              Padding(
                padding: const EdgeInsets.all(28),
                child: Text('Nothing found within ${_radius.toStringAsFixed(0)} km.',
                    textAlign: TextAlign.center,
                    style: TextStyle(color: cs.onSurface.withAlpha(150))),
              ),
            for (final p in _places)
              Padding(
                padding: const EdgeInsets.only(top: 12),
                child: SoftCard(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        children: [
                          Container(
                            padding: const EdgeInsets.all(10),
                            decoration: BoxDecoration(
                              color: fade(AppTheme.danger, 0.14),
                              borderRadius: BorderRadius.circular(14),
                            ),
                            child: Icon(icon, color: AppTheme.danger),
                          ),
                          const SizedBox(width: 12),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(p.name,
                                    style: const TextStyle(
                                        fontWeight: FontWeight.w800, fontSize: 16)),
                                if (p.address != null)
                                  Text(p.address!,
                                      style: TextStyle(
                                          fontSize: 12, color: cs.onSurface.withAlpha(150))),
                              ],
                            ),
                          ),
                          Text('${p.distanceKm} km',
                              style: const TextStyle(fontWeight: FontWeight.w700)),
                        ],
                      ),
                      const SizedBox(height: 10),
                      Row(
                        children: [
                          FilledButton.tonalIcon(
                            onPressed: () =>
                                AlertService.openDirections(p.latitude, p.longitude),
                            icon: const Icon(Icons.directions_walk, size: 18),
                            label: const Text('Directions'),
                          ),
                          const SizedBox(width: 8),
                          if (p.phone != null)
                            OutlinedButton.icon(
                              onPressed: () => AlertService.call(
                                  p.phone!.replaceAll(RegExp(r'[^+0-9]'), '')),
                              icon: const Icon(Icons.call, size: 18),
                              label: const Text('Call'),
                            ),
                        ],
                      ),
                    ],
                  ),
                ),
              ),
            const SizedBox(height: 16),
            Text(
              'Map data from OpenStreetMap contributors and places added by the admin. '
              'In a real emergency also call the official helplines.',
              style: TextStyle(fontSize: 12, color: cs.onSurface.withAlpha(140)),
            ),
          ],
        ),
      ),
    );
  }
}
