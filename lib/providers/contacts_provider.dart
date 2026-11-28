import 'package:flutter/foundation.dart';

import '../data/db_helper.dart';
import '../models/contact.dart';

class ContactsProvider extends ChangeNotifier {
  List<EmergencyContact> _items = [];
  bool loaded = false;

  /// Set by SyncProvider: called after contacts change so they can be uploaded.
  Future<void> Function()? afterChange;

  List<EmergencyContact> get items => List.unmodifiable(_items);

  Future<void> load() async {
    _items = await DbHelper.instance.getContacts();
    loaded = true;
    notifyListeners();
  }

  /// Inserts a new contact, or updates it if it already has an id.
  Future<void> save(EmergencyContact c) async {
    if (c.id == null) {
      await DbHelper.instance.insertContact(c);
    } else {
      await DbHelper.instance.updateContact(c);
    }
    await load();
    final cb = afterChange;
    if (cb != null) cb();
  }

  Future<void> remove(int id) async {
    await DbHelper.instance.deleteContact(id);
    await load();
    final cb = afterChange;
    if (cb != null) cb();
  }

  /// Replace all contacts with a list downloaded from the server.
  Future<void> replaceAll(List<EmergencyContact> list) async {
    await DbHelper.instance.replaceContacts(list);
    await load();
  }

  Future<void> togglePriority(EmergencyContact c) async {
    await save(EmergencyContact(
      id: c.id,
      name: c.name,
      phone: c.phone,
      priority: c.isPrimary ? 0 : 1,
    ));
  }
}
