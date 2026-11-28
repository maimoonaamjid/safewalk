import 'package:flutter_test/flutter_test.dart';
import 'package:safewalk/core/utils.dart';
import 'package:safewalk/models/incident.dart';
import 'package:safewalk/models/medical.dart';
import 'package:safewalk/models/place.dart';
import 'package:safewalk/models/tracking_session.dart';
import 'package:safewalk/models/report.dart';

/// Unit tests for models and helpers (run with: flutter test).
void main() {
  test('Incident survives a toMap / fromMap round trip', () {
    final i = Incident(
      time: DateTime.fromMillisecondsSinceEpoch(1700000000000),
      latitude: 34.1,
      longitude: 73.2,
      triggerType: 'SOS',
      status: 'sent',
      synced: true,
    );
    final back = Incident.fromMap(i.toMap());
    expect(back.triggerType, 'SOS');
    expect(back.status, 'sent');
    expect(back.latitude, 34.1);
    expect(back.synced, true);
    expect(back.time, i.time);
  });

  test('a new incident is not synced by default', () {
    final i = Incident(time: DateTime.now(), triggerType: 'Test', status: 'cancelled');
    expect(i.synced, false);
    expect(i.toMap()['synced'], 0);
    expect(i.hasLocation, false);
  });

  test('CommunityReport reads the server JSON', () {
    final r = CommunityReport.fromJson({
      'id': 7,
      'category': 'Poor lighting',
      'description': 'Street light broken',
      'latitude': 34.14,
      'longitude': 73.21,
      'created_at': '2026-11-17 12:30:00',
      'distance_km': 0.42,
    });
    expect(r.id, 7);
    expect(r.status, 'approved'); // default for the "nearby" list
    expect(r.distanceKm, 0.42);
  });

  test('formatDuration shows minutes and seconds', () {
    expect(formatDuration(125), '02:05');
    expect(formatDuration(5), '00:05');
  });

  test('formatServerTime handles empty and normal values', () {
    expect(formatServerTime(''), '');
    expect(formatServerTime('2026-11-17 12:30:00').contains('2026'), true);
  });

  test('MedicalProfile builds a short summary and detects empty', () {
    expect(const MedicalProfile().isEmpty, true);
    expect(const MedicalProfile().summary, '');
    const m = MedicalProfile(bloodGroup: 'B+', allergies: 'Penicillin', shareInAlerts: true);
    expect(m.isEmpty, false);
    expect(m.summary, 'Medical info: Blood group B+. Allergies: Penicillin');
    final back = MedicalProfile.fromJson(m.toJson());
    expect(back.bloodGroup, 'B+');
    expect(back.shareInAlerts, true);
  });

  test('MedicalProfile reads 0/1 flags from the server', () {
    expect(MedicalProfile.fromJson({'share_in_alerts': 1}).shareInAlerts, true);
    expect(MedicalProfile.fromJson({'share_in_alerts': 0}).shareInAlerts, false);
  });

  test('Place.fromJson reads OpenStreetMap and admin places', () {
    final p = Place.fromJson({
      'source': 'osm',
      'type': 'hospital',
      'name': 'City Hospital',
      'phone': null,
      'latitude': 34.15,
      'longitude': 73.21,
      'distance_km': 1.25,
    });
    expect(p.name, 'City Hospital');
    expect(p.phone, null);
    expect(p.distanceKm, 1.25);
  });

  test('TrackingSession parses server times as UTC', () {
    final s = TrackingSession.fromJson({
      'token': 'abc',
      'status': 'overdue',
      'destination': 'Home',
      'eta': '2026-11-17 12:30:00',
      'expires_at': '2026-11-17 14:00:00',
    });
    expect(s.isRunning, true);
    expect(s.eta!.isUtc, true);
    expect(s.eta!.hour, 12);
    expect(TrackingSession.fromJson({'token': 'x', 'status': 'arrived'}).isRunning, false);
  });

  test('parseServerTime handles empty values', () {
    expect(parseServerTime(null), null);
    expect(parseServerTime(''), null);
    expect(parseServerTime('2026-11-17 12:30:00')!.minute, 30);
  });
}
