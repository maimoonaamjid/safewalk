import 'package:flutter/foundation.dart';

import '../data/db_helper.dart';
import '../models/incident.dart';

class IncidentsProvider extends ChangeNotifier {
  List<Incident> _items = [];

  /// Set by SyncProvider: called after every new alert so it can be uploaded.
  Future<void> Function()? afterAdd;

  List<Incident> get items => List.unmodifiable(_items);
  int get total => _items.length;
  int get sent => _items.where((i) => i.wasSent).length;
  int get cancelled => total - sent;

  /// Alerts that are still waiting to be uploaded.
  int get pending => _items.where((i) => !i.synced).length;

  /// Cancelled alerts are treated as "false alarms" for the evaluation.
  double get falseAlarmRate => total == 0 ? 0 : cancelled / total * 100;

  Future<void> load() async {
    _items = await DbHelper.instance.getIncidents();
    notifyListeners();
  }

  Future<void> add(Incident i) async {
    await DbHelper.instance.insertIncident(i);
    await load();
    final cb = afterAdd;
    if (cb != null) cb();
  }

  Future<void> remove(int id) async {
    await DbHelper.instance.deleteIncident(id);
    await load();
  }

  Future<void> clear() async {
    await DbHelper.instance.clearIncidents();
    await load();
  }
}
