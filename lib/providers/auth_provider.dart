import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../services/api_service.dart';

/// Login state, the server address and the API client.
///
/// The app works in two modes:
///  * logged in  - data is also synced with the SafeWalk server
///  * guest      - everything stays on this phone (SOS always works offline)
class AuthProvider extends ChangeNotifier {
  /// 10.0.2.2 is how the Android EMULATOR reaches the PC. A real phone needs
  /// the PC's Wi-Fi address, for example http://192.168.1.20:3000
  static const String defaultServer = 'http://10.0.2.2:3000';

  final ApiService api = ApiService(baseUrl: defaultServer);

  bool ready = false;
  bool guest = false;

  /// true right after logging in as a different person than last time.
  bool ownerChanged = false;
  Map<String, dynamic>? user;
  SharedPreferences? _prefs;

  /// Set by SyncProvider: runs right after a successful login or register.
  Future<void> Function()? onLoggedIn;

  bool get isLoggedIn => api.token != null && user != null;
  bool get hasChosen => isLoggedIn || guest;
  String get serverUrl => api.baseUrl;
  String get displayName => (user?['name'] as String?) ?? 'Guest';
  String get email => (user?['email'] as String?) ?? '';

  Future<void> load() async {
    final p = await SharedPreferences.getInstance();
    _prefs = p;
    api.baseUrl = p.getString('server_url') ?? defaultServer;
    api.token = p.getString('token');
    guest = p.getBool('guest') ?? false;
    final saved = p.getString('user');
    if (saved != null && api.token != null) {
      try {
        user = jsonDecode(saved) as Map<String, dynamic>;
      } catch (_) {
        user = null;
      }
    }
    if (user == null) api.token = null;
    ready = true;
    notifyListeners();
    if (isLoggedIn) _verify();
  }

  /// Quietly checks that the saved token is still valid.
  Future<void> _verify() async {
    try {
      user = await api.me();
      await _saveUser();
      notifyListeners();
    } on ApiException catch (e) {
      // Only log out when the server says the token/account is no longer valid.
      if (e.statusCode == 401 || e.statusCode == 403) await logout();
    }
  }

  Future<void> _saveUser() async {
    await _prefs?.setString('user', jsonEncode(user));
  }

  Future<void> setServerUrl(String url) async {
    var u = url.trim();
    if (u.isEmpty) u = defaultServer;
    if (!u.startsWith('http://') && !u.startsWith('https://')) u = 'http://$u';
    while (u.endsWith('/')) {
      u = u.substring(0, u.length - 1);
    }
    api.baseUrl = u;
    await _prefs?.setString('server_url', u);
    notifyListeners();
  }

  Future<void> login(String email, String password) async {
    final d = await api.login(email.trim(), password);
    await _afterAuth(d);
  }

  Future<void> register({
    required String name,
    required String email,
    required String password,
    required String phone,
  }) async {
    final d = await api.register(name.trim(), email.trim(), password, phone.trim());
    await _afterAuth(d);
  }

  Future<void> _afterAuth(Map<String, dynamic> d) async {
    api.token = d['token'] as String;
    user = d['user'] as Map<String, dynamic>;
    guest = false;
    await _prefs?.setString('token', api.token!);
    await _prefs?.remove('guest');
    await _saveUser();
    final newId = (user!['id'] as num).toInt();
    final oldId = _prefs?.getInt('owner_id');
    ownerChanged = oldId != null && oldId != newId;
    await _prefs?.setInt('owner_id', newId);
    notifyListeners();
    final cb = onLoggedIn;
    if (cb != null) await cb();
  }

  Future<void> continueAsGuest() async {
    guest = true;
    await _prefs?.setBool('guest', true);
    notifyListeners();
  }

  Future<void> logout() async {
    api.token = null;
    user = null;
    guest = false;
    await _prefs?.remove('token');
    await _prefs?.remove('user');
    await _prefs?.remove('guest');
    notifyListeners();
  }
}
