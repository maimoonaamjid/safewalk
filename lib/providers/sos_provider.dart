import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:geolocator/geolocator.dart';

import '../models/incident.dart';
import '../services/alert_service.dart';
import '../services/battery_service.dart';
import '../services/location_service.dart';
import '../services/shake_detector.dart';
import 'contacts_provider.dart';
import 'incidents_provider.dart';
import 'medical_provider.dart';
import 'settings_provider.dart';
import 'tracking_provider.dart';

/// idle      -> nothing happening
/// countdown -> trigger pressed, user can still cancel
/// locating  -> countdown finished, reading GPS
/// ready     -> message built, user sends it
enum SosState { idle, countdown, locating, ready }

/// The "brain" of the app: runs the SOS flow and the shake detector.
class SosProvider extends ChangeNotifier {
  SosProvider(
    this._settings,
    this._contacts,
    this._incidents, {
    MedicalProvider? medical,
    TrackingProvider? tracking,
  })  : _medical = medical,
        _tracking = tracking {
    // A journey that is not finished in time starts the SOS flow.
    _tracking?.onJourneyOverdue = () => trigger('Journey');
    _shake = ShakeDetector(
      onShake: () => trigger('Shake'),
      threshold: _settings.shakeThreshold,
    );
    _settings.addListener(_applySettings);
    _applySettings();
  }

  final SettingsProvider _settings;
  final ContactsProvider _contacts;
  final IncidentsProvider _incidents;
  final MedicalProvider? _medical;
  final TrackingProvider? _tracking;
  late final ShakeDetector _shake;

  SosState state = SosState.idle;
  int remaining = 0;
  String triggerType = 'SOS';
  Position? position;
  String? message;

  Timer? _timer;
  bool _disposed = false;

  List<String> get phones => _contacts.items.map((c) => c.phone).toList();

  /// Starts / stops shake detection whenever settings change.
  void _applySettings() {
    _shake.threshold = _settings.shakeThreshold;
    if (_settings.shakeEnabled) {
      _shake.start();
    } else {
      _shake.stop();
    }
  }

  void _notify() {
    if (!_disposed) notifyListeners();
  }

  /// Called by the SOS button, shake detector, check-in timer or test button.
  void trigger(String source) {
    if (state != SosState.idle) return; // already running
    triggerType = source;
    state = SosState.countdown;
    remaining = _settings.countdownSeconds;
    HapticFeedback.heavyImpact();
    _timer = Timer.periodic(const Duration(seconds: 1), (t) {
      remaining--;
      if (remaining <= 0) {
        t.cancel();
        _fire();
      } else {
        HapticFeedback.mediumImpact();
        _notify();
      }
    });
    _notify();
  }

  /// Low-battery alert: no countdown (it is not an emergency gesture), the
  /// message is prepared straight away.
  void startBatteryAlert(int level) {
    if (state != SosState.idle) return;
    triggerType = 'Battery';
    HapticFeedback.heavyImpact();
    _fire(
      template: 'LOW BATTERY: my phone battery is at $level% and may switch off '
          'soon. Please contact me.',
    );
  }

  Future<void> _fire({String? template}) async {
    state = SosState.locating;
    _notify();
    position = await LocationService.getCurrent();
    final battery = await BatteryService.level();
    message = AlertService.buildMessage(
      template ?? _settings.messageTemplate,
      position,
      battery: battery,
      medical: _medical?.alertSummary,
      trackLink: _tracking?.link,
    );
    await _incidents.add(Incident(
      time: DateTime.now(),
      latitude: position?.latitude,
      longitude: position?.longitude,
      triggerType: triggerType,
      status: 'sent',
    ));
    state = SosState.ready;
    _notify();
  }

  /// User pressed "I'm safe" during the countdown (a false alarm).
  Future<void> cancel() async {
    if (state == SosState.countdown) {
      _timer?.cancel();
      await _incidents.add(Incident(
        time: DateTime.now(),
        triggerType: triggerType,
        status: 'cancelled',
      ));
    }
    state = SosState.idle;
    _notify();
  }

  /// Close the "alert ready" screen.
  void dismiss() {
    state = SosState.idle;
    position = null;
    message = null;
    _notify();
  }

  @override
  void dispose() {
    _disposed = true;
    _settings.removeListener(_applySettings);
    _timer?.cancel();
    _shake.stop();
    super.dispose();
  }
}
