import 'dart:async';

import 'package:flutter/foundation.dart';

import '../services/battery_service.dart';
import 'settings_provider.dart';
import 'sos_provider.dart';

/// Checks the battery every minute. When it falls to the chosen level (and the
/// phone is not charging) a low-battery alert is prepared ONCE, so the user can
/// tell their contacts before the phone switches off.
class BatteryProvider extends ChangeNotifier {
  BatteryProvider(this._settings, this._sos) {
    _timer = Timer.periodic(const Duration(minutes: 1), (_) => check());
    Future.delayed(const Duration(seconds: 5), check);
  }

  final SettingsProvider _settings;
  final SosProvider _sos;

  Timer? _timer;
  int? level;
  bool charging = false;
  bool _alerted = false;
  bool _disposed = false;

  Future<void> check() async {
    final lv = await BatteryService.level();
    if (lv == null || _disposed) return;
    charging = await BatteryService.isCharging();
    level = lv;
    notifyListeners();

    final threshold = _settings.batteryThreshold;
    // Reset after charging, or once the level is clearly above the threshold.
    if (charging || lv > threshold + 5) {
      _alerted = false;
      return;
    }
    if (_settings.batteryAlertEnabled && !_alerted && lv <= threshold) {
      _alerted = true;
      _sos.startBatteryAlert(lv);
    }
  }

  @override
  void dispose() {
    _disposed = true;
    _timer?.cancel();
    super.dispose();
  }
}
