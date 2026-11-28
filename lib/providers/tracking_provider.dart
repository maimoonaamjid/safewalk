import 'dart:async';

import 'package:flutter/foundation.dart';

import '../models/tracking_session.dart';
import '../services/api_service.dart';
import '../services/battery_service.dart';
import '../services/location_service.dart';
import 'auth_provider.dart';

/// Live location sharing and journey monitoring.
///
/// While a session is running, the phone sends its position (and battery
/// level) to the server every 15 seconds. People with the secret link watch it
/// on a web page. If the user set an expected arrival time and does not mark
/// "arrived" in time, [onJourneyOverdue] fires (the app starts an SOS alert).
///
/// Limitation: updates are sent while the app is running.
class TrackingProvider extends ChangeNotifier {
  TrackingProvider(this._auth) {
    _auth.addListener(_onAuth);
    if (_auth.isLoggedIn) refresh();
  }

  final AuthProvider _auth;

  TrackingSession? session;
  String? error;
  DateTime? lastSent;
  bool busy = false;

  /// Set by SosProvider.
  void Function()? onJourneyOverdue;

  Timer? _timer;
  bool _overdueFired = false;
  bool _sending = false;

  bool get active => session != null && session!.isRunning;

  /// The link to give to trusted contacts.
  String? get link => (active && _auth.isLoggedIn)
      ? '${_auth.serverUrl}/track.html?t=${session!.token}'
      : null;

  void _onAuth() {
    if (!_auth.isLoggedIn && session != null) {
      session = null;
      _timer?.cancel();
      notifyListeners();
    }
  }

  /// Ask the server whether a session is already running (after app restart).
  Future<void> refresh() async {
    try {
      session = await _auth.api.mySession();
      error = null;
      _syncTimer();
    } on ApiException catch (e) {
      error = e.message;
    }
    notifyListeners();
  }

  Future<void> start({
    String destination = '',
    int? etaMinutes,
    int shareMinutes = 120,
  }) async {
    busy = true;
    error = null;
    notifyListeners();
    try {
      session = await _auth.api.startTracking(
        destination: destination,
        etaMinutes: etaMinutes,
        shareMinutes: shareMinutes,
      );
      _overdueFired = false;
      _syncTimer();
      await _push();
    } on ApiException catch (e) {
      error = e.message;
      rethrow;
    } finally {
      busy = false;
      notifyListeners();
    }
  }

  Future<void> arrived() async {
    final s = session;
    if (s == null) return;
    await _auth.api.markArrived(s.token);
    _end();
  }

  Future<void> stop() async {
    final s = session;
    if (s == null) return;
    await _auth.api.stopTracking(s.token);
    _end();
  }

  void _end() {
    session = null;
    _overdueFired = false;
    _timer?.cancel();
    _timer = null;
    notifyListeners();
  }

  void _syncTimer() {
    _timer?.cancel();
    _timer = null;
    if (active) {
      _timer = Timer.periodic(const Duration(seconds: 15), (_) => _tick());
    }
  }

  Future<void> _tick() async {
    final s = session;
    if (s == null) return;
    final expires = s.expiresAt;
    if (expires != null && DateTime.now().toUtc().isAfter(expires)) {
      _end();
      return;
    }
    final eta = s.eta;
    if (eta != null && !_overdueFired && DateTime.now().toUtc().isAfter(eta)) {
      _overdueFired = true;
      final cb = onJourneyOverdue;
      if (cb != null) cb();
    }
    await _push();
  }

  Future<void> _push() async {
    final s = session;
    if (s == null || _sending) return;
    _sending = true;
    try {
      final pos = await LocationService.getCurrent();
      if (pos == null) {
        error = 'Location not available. Turn on GPS.';
      } else {
        final battery = await BatteryService.level();
        await _auth.api.sendLocation(s.token, pos.latitude, pos.longitude, battery);
        lastSent = DateTime.now();
        error = null;
      }
    } on ApiException catch (e) {
      error = e.message;
      if (e.statusCode == 410 || e.statusCode == 404) {
        session = null;
        _timer?.cancel();
      }
    } finally {
      _sending = false;
      notifyListeners();
    }
  }

  @override
  void dispose() {
    _auth.removeListener(_onAuth);
    _timer?.cancel();
    super.dispose();
  }
}
