import 'package:path/path.dart';
import 'package:sqflite/sqflite.dart';

import '../models/contact.dart';
import '../models/incident.dart';

/// Opens the SQLite database once and exposes simple CRUD methods.
/// Tables: contacts, incidents (matches the proposal's database design).
class DbHelper {
  DbHelper._();
  static final DbHelper instance = DbHelper._();

  Database? _db;

  Future<Database> get database async => _db ??= await _open();

  Future<Database> _open() async {
    final path = join(await getDatabasesPath(), 'safewalk.db');
    return openDatabase(
      path,
      version: 2,
      onUpgrade: (db, oldVersion, newVersion) async {
        if (oldVersion < 2) {
          await db.execute(
              'ALTER TABLE incidents ADD COLUMN synced INTEGER NOT NULL DEFAULT 0');
        }
      },
      onCreate: (db, version) async {
        await db.execute('''
          CREATE TABLE contacts(
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            phone TEXT NOT NULL,
            priority INTEGER NOT NULL DEFAULT 0
          )''');
        await db.execute('''
          CREATE TABLE incidents(
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            timestamp INTEGER NOT NULL,
            latitude REAL,
            longitude REAL,
            trigger_type TEXT NOT NULL,
            status TEXT NOT NULL,
            synced INTEGER NOT NULL DEFAULT 0
          )''');
      },
    );
  }

  // ---------- contacts ----------
  Future<List<EmergencyContact>> getContacts() async {
    final db = await database;
    final rows = await db.query('contacts',
        orderBy: 'priority DESC, name COLLATE NOCASE ASC');
    return rows.map(EmergencyContact.fromMap).toList();
  }

  Future<void> insertContact(EmergencyContact c) async {
    final db = await database;
    await db.insert('contacts', c.toMap());
  }

  Future<void> updateContact(EmergencyContact c) async {
    final db = await database;
    await db.update('contacts', c.toMap(), where: 'id = ?', whereArgs: [c.id]);
  }

  Future<void> deleteContact(int id) async {
    final db = await database;
    await db.delete('contacts', where: 'id = ?', whereArgs: [id]);
  }

  // ---------- incidents ----------
  Future<List<Incident>> getIncidents() async {
    final db = await database;
    final rows = await db.query('incidents', orderBy: 'timestamp DESC');
    return rows.map(Incident.fromMap).toList();
  }

  Future<int> insertIncident(Incident i) async {
    final db = await database;
    return db.insert('incidents', i.toMap());
  }

  /// Alerts that have not been uploaded to the server yet (oldest first).
  Future<List<Incident>> getUnsyncedIncidents() async {
    final db = await database;
    final rows =
        await db.query('incidents', where: 'synced = 0', orderBy: 'timestamp ASC');
    return rows.map(Incident.fromMap).toList();
  }

  Future<void> markIncidentSynced(int id) async {
    final db = await database;
    await db.update('incidents', {'synced': 1}, where: 'id = ?', whereArgs: [id]);
  }

  /// Used when a DIFFERENT account logs in on this phone: the old account's
  /// alerts must not be uploaded to the new account.
  Future<void> markAllIncidentsSynced() async {
    final db = await database;
    await db.update('incidents', {'synced': 1});
  }

  /// Replaces every contact (used when contacts are downloaded after login).
  Future<void> replaceContacts(List<EmergencyContact> list) async {
    final db = await database;
    await db.transaction((txn) async {
      await txn.delete('contacts');
      for (final c in list) {
        await txn.insert('contacts',
            {'name': c.name, 'phone': c.phone, 'priority': c.priority});
      }
    });
  }

  Future<void> deleteIncident(int id) async {
    final db = await database;
    await db.delete('incidents', where: 'id = ?', whereArgs: [id]);
  }

  Future<void> clearIncidents() async {
    final db = await database;
    await db.delete('incidents');
  }
}
