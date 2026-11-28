import 'dart:async';

import 'package:flutter/widgets.dart';
import 'package:speech_to_text/speech_to_text.dart';

import 'settings_provider.dart';
import 'sos_provider.dart';

/// Voice-activated SOS: when enabled, the app listens for the user's secret
/// word and starts the SOS flow when it hears it.
///
/// Honest limitations:
///  * it only listens while the app is open on the screen (Android stops
///    microphone access for apps in the background)
///  * recognition accuracy depends on the phone's speech service and language
///  * the system may play a short sound each time listening restarts
class VoiceProvider extends ChangeNotifier with WidgetsBindingObserver {
  VoiceProvider(this._settings, this._sos) {
    WidgetsBinding.instance.addObserver(this);
    _settings.addListener(_onSettings);
    _onSettings();
  }

  final SettingsProvider _settings;
  final SosProvider _sos;
  final SpeechToText _speech = SpeechToText();

  String status = 'Off';
  bool listening = false;

  bool _ready = false;
  bool _initTried = false;
  bool _enabledBefore = false;
  bool _foreground = true;
  bool _disposed = false;
  Timer? _restart;

  void _notify() {
    if (!_disposed) notifyListeners();
  }

  void _onSettings() {
    final enabled = _settings.voiceEnabled;
    if (enabled && !_enabledBefore) {
      _enabledBefore = true;
      _begin();
    } else if (!enabled && _enabledBefore) {
      _enabledBefore = false;
      _end('Off');
    }
  }

  Future<void> _begin() async {
    if (!_initTried) {
      _initTried = true;
      try {
        _ready = await _speech.initialize(
          onStatus: _onStatus,
          onError: (_) {
            status = 'Voice recognition error. Will retry.';
            _notify();
          },
        );
      } catch (_) {
        _ready = false;
      }
    }
    if (!_ready) {
      status = 'Speech recognition is not available. Allow the microphone and check the phone\'s speech service.';
      _notify();
      return;
    }
    _listen();
  }

  void _onStatus(String s) {
    if (s == 'done' || s == 'notListening') {
      listening = false;
      _scheduleRestart();
    }
  }

  void _scheduleRestart() {
    _restart?.cancel();
    _restart = Timer(const Duration(seconds: 1), _listen);
  }

  void _listen() {
    if (_disposed || !_settings.voiceEnabled || !_foreground || !_ready) return;
    if (_sos.state != SosState.idle || _speech.isListening) {
      _scheduleRestart();
      return;
    }
    listening = true;
    status = 'Listening for "${_settings.voiceWord}"';
    _notify();
    _speech.listen(
      onResult: (result) {
        final heard = result.recognizedWords.toLowerCase();
        final word = _settings.voiceWord.trim().toLowerCase();
        if (word.isNotEmpty && heard.contains(word)) {
          _speech.stop();
          _sos.trigger('Voice');
        }
      },
      listenFor: const Duration(seconds: 30),
      pauseFor: const Duration(seconds: 6),
    );
  }

  void _end(String message) {
    _restart?.cancel();
    try {
      _speech.stop();
    } catch (_) {}
    listening = false;
    status = message;
    _notify();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    _foreground = state == AppLifecycleState.resumed;
    if (!_settings.voiceEnabled) return;
    if (_foreground) {
      _listen();
    } else {
      _end('Paused while the app is in the background');
    }
  }

  @override
  void dispose() {
    _disposed = true;
    WidgetsBinding.instance.removeObserver(this);
    _settings.removeListener(_onSettings);
    _restart?.cancel();
    try {
      _speech.stop();
    } catch (_) {}
    super.dispose();
  }
}
