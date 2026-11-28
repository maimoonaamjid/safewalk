import 'package:flutter/foundation.dart';

import '../data/db_helper.dart';
import '../services/api_service.dart';
import 'auth_provider.dart';
import 'contacts_provider.dart';
import 'incidents_provider.dart';
import 'medical_provider.dart';

/// Keeps the phone and the server in step (offline-first):
///  * every alert is saved on the phone FIRST, then uploaded when possible
///  * alerts that could not be uploaded stay marked "not synced" and are retried
///  * contacts: the phone list is uploaded after every change
class SyncProvider extends ChangeNotifier {
  SyncProvider(this._auth, this._contacts, this._incidents, this._medical) {
    _incidents.afterAdd = syncAlerts;
    _contacts.afterChange = pushContacts;
    _auth.onLoggedIn = onLoggedIn;
    // Retry anything left over from the last session.
    Future.microtask(syncAlerts);
  }

  final AuthProvider _auth;
  final ContactsProvider _contacts;
  final IncidentsProvider _incidents;
  final MedicalProvider _medical;

  bool syncing = false;
  String? lastMessage;
  DateTime? lastSync;
  bool _alertSyncing = false;

  /// After login: download contacts if this phone has none, else upload them.
  Future<void> onLoggedIn() async {
    final changed = _auth.ownerChanged;
    try {
      final remote = await _auth.api.getContacts();
      if (_auth.ownerChanged) {
        // A different person logged in: never mix the two accounts' data.
        await DbHelper.instance.markAllIncidentsSynced();
        await _contacts.replaceAll(remote);
        _auth.ownerChanged = false;
      } else if (_contacts.items.isEmpty && remote.isNotEmpty) {
        await _contacts.replaceAll(remote);
      } else {
        await _auth.api.syncContacts(_contacts.items);
      }
      await _medical.syncAfterLogin(changed);
      await _pushAlerts();
      lastSync = DateTime.now();
      lastMessage = 'Synced with the server';
    } on ApiException catch (e) {
      lastMessage = e.message;
    }
    notifyListeners();
  }

  Future<void> syncAlerts() async {
    if (!_auth.isLoggedIn) return;
    await _pushAlerts();
    notifyListeners();
  }

  Future<void> pushContacts() async {
    if (!_auth.isLoggedIn) return;
    try {
      await _auth.api.syncContacts(_contacts.items);
    } on ApiException catch (e) {
      lastMessage = e.message;
    }
    notifyListeners();
  }

  Future<void> _pushAlerts() async {
    if (_alertSyncing) return;
    _alertSyncing = true;
    try {
      final pending = await DbHelper.instance.getUnsyncedIncidents();
      for (final i in pending) {
        try {
          await _auth.api.postAlert(i);
          await DbHelper.instance.markIncidentSynced(i.id!);
        } on ApiException catch (e) {
          if (e.statusCode == 401) await _auth.logout();
          // 400 = this record is invalid, skip it; anything else = offline, stop.
          if (e.statusCode == 400) continue;
          break;
        }
      }
      await _incidents.load();
    } finally {
      _alertSyncing = false;
    }
  }

  /// Button "Sync now". Returns a message for the user.
  Future<String> syncNow() async {
    if (!_auth.isLoggedIn) return 'Log in first';
    syncing = true;
    notifyListeners();
    String msg;
    try {
      await _auth.api.syncContacts(_contacts.items);
      await _pushAlerts();
      final left = _incidents.pending;
      msg = left == 0 ? 'Everything is synced' : '$left alert(s) still waiting to upload';
      lastSync = DateTime.now();
    } on ApiException catch (e) {
      msg = e.message;
    }
    syncing = false;
    lastMessage = msg;
    notifyListeners();
    return msg;
  }
}
