import 'package:battery_plus/battery_plus.dart';

/// Small wrapper around battery_plus. Every method is safe: on error it
/// returns null / false instead of throwing.
class BatteryService {
  static final Battery _battery = Battery();

  /// Battery level 0-100, or null if it cannot be read.
  static Future<int?> level() async {
    try {
      return await _battery.batteryLevel;
    } catch (_) {
      return null;
    }
  }

  static Future<bool> isCharging() async {
    try {
      final s = await _battery.batteryState;
      return s == BatteryState.charging || s == BatteryState.full;
    } catch (_) {
      return false;
    }
  }
}
