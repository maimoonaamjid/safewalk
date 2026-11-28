import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../models/medical.dart';
import '../services/api_service.dart';
import 'auth_provider.dart';

/// The user's emergency medical information. It is always saved on the phone
/// (so it works offline) and also on the server when the user is logged in.
class MedicalProvider extends ChangeNotifier {
  MedicalProvider(this._auth);

  final AuthProvider _auth;
  MedicalProfile profile = const MedicalProfile();

  /// Short text added to alert messages, or null when sharing is off.
  String? get alertSummary {
    if (!profile.shareInAlerts || profile.isEmpty) return null;
    final s = profile.summary;
    return s.isEmpty ? null : s;
  }

  Future<void> load() async {
    final p = await SharedPreferences.getInstance();
    final saved = p.getString('medical');
    if (saved != null) {
      try {
        profile = MedicalProfile.fromJson(jsonDecode(saved) as Map<String, dynamic>);
      } catch (_) {}
    }
    notifyListeners();
  }

  Future<void> _persist() async {
    final p = await SharedPreferences.getInstance();
    await p.setString('medical', jsonEncode(profile.toJson()));
  }

  /// Saves on the phone, then on the server. Returns an error message or null.
  Future<String?> save(MedicalProfile p) async {
    profile = p;
    await _persist();
    notifyListeners();
    if (!_auth.isLoggedIn) return null;
    try {
      await _auth.api.saveMedical(p);
    } on ApiException catch (e) {
      return 'Saved on this phone, but not on the server: ${e.message}';
    }
    return null;
  }

  /// Called after login. A different person logging in must not inherit the
  /// previous person's medical data.
  Future<void> syncAfterLogin(bool ownerChanged) async {
    final remote = await _auth.api.getMedical();
    if (ownerChanged || profile.isEmpty) {
      profile = remote;
      await _persist();
      notifyListeners();
    } else {
      await _auth.api.saveMedical(profile);
    }
  }
}
