import 'dart:async';
import 'dart:convert';

import 'package:http/http.dart' as http;
import 'package:shared_preferences/shared_preferences.dart';

import '../models/contact.dart';
import '../models/content.dart';
import '../models/incident.dart';
import '../models/medical.dart';
import '../models/place.dart';
import '../models/report.dart';
import '../models/tracking_session.dart';

/// An error from the server or the network, with a message safe to show.
class ApiException implements Exception {
  ApiException(this.message, {this.statusCode});

  final String message;

  /// HTTP status code, or null when the server could not be reached.
  final int? statusCode;

  @override
  String toString() => message;
}

/// Talks to the SafeWalk REST API (see the server folder).
/// All requests are JSON; protected routes need the login token.
class ApiService {
  ApiService({required this.baseUrl, this.token});

  String baseUrl;
  String? token;

  static const Duration _timeout = Duration(seconds: 12);

  Uri _uri(String path, [Map<String, String>? query]) {
    var root = baseUrl.trim();
    while (root.endsWith('/')) {
      root = root.substring(0, root.length - 1);
    }
    return Uri.parse('$root/api$path').replace(queryParameters: query);
  }

  Future<http.Response> _raw(String method, Uri uri, Map<String, String> headers,
      Map<String, dynamic>? body) async {
    try {
      if (method == 'POST') {
        return await http
            .post(uri, headers: headers, body: jsonEncode(body ?? {}))
            .timeout(_timeout);
      } else if (method == 'PUT') {
        return await http
            .put(uri, headers: headers, body: jsonEncode(body ?? {}))
            .timeout(_timeout);
      } else if (method == 'DELETE') {
        return await http.delete(uri, headers: headers).timeout(_timeout);
      }
      return await http.get(uri, headers: headers).timeout(_timeout);
    } on TimeoutException {
      throw ApiException(
          'The server did not answer in time. Check the server address and your Wi-Fi.');
    } on FormatException {
      throw ApiException('The server address looks wrong.');
    } catch (_) {
      throw ApiException(
          'Cannot reach the server. Check the address, the Wi-Fi and that the server is running.');
    }
  }

  Future<Map<String, dynamic>> _send(String method, String path,
      {Map<String, dynamic>? body, Map<String, String>? query}) async {
    final headers = <String, String>{
      'Content-Type': 'application/json',
      if (token != null) 'Authorization': 'Bearer $token',
    };
    final Uri uri;
    try {
      uri = _uri(path, query);
    } on FormatException {
      throw ApiException('The server address looks wrong.');
    }
    final res = await _raw(method, uri, headers, body);
    var data = <String, dynamic>{};
    try {
      final decoded = jsonDecode(utf8.decode(res.bodyBytes));
      if (decoded is Map<String, dynamic>) data = decoded;
    } catch (_) {}
    if (res.statusCode < 200 || res.statusCode >= 300) {
      throw ApiException(
        (data['error'] as String?) ?? 'Request failed (${res.statusCode})',
        statusCode: res.statusCode,
      );
    }
    return data;
  }

  // ---------- account ----------
  Future<bool> health() async {
    final d = await _send('GET', '/health');
    return d['ok'] == true;
  }

  Future<Map<String, dynamic>> register(
      String name, String email, String password, String phone) {
    return _send('POST', '/auth/register', body: {
      'name': name,
      'email': email,
      'password': password,
      'phone': phone,
    });
  }

  Future<Map<String, dynamic>> login(String email, String password) {
    return _send('POST', '/auth/login',
        body: {'email': email, 'password': password});
  }

  Future<Map<String, dynamic>> me() async {
    final d = await _send('GET', '/auth/me');
    return d['user'] as Map<String, dynamic>;
  }

  // ---------- contacts ----------
  Future<List<EmergencyContact>> getContacts() async {
    final d = await _send('GET', '/contacts');
    return _parseContacts(d);
  }

  /// Replaces the server list with the list from this phone.
  Future<List<EmergencyContact>> syncContacts(List<EmergencyContact> list) async {
    final d = await _send('PUT', '/contacts/sync', body: {
      'contacts': list
          .map((c) => {'name': c.name, 'phone': c.phone, 'priority': c.priority})
          .toList(),
    });
    return _parseContacts(d);
  }

  List<EmergencyContact> _parseContacts(Map<String, dynamic> d) {
    return (d['contacts'] as List)
        .map((e) => e as Map<String, dynamic>)
        .map((m) => EmergencyContact(
              name: m['name'] as String,
              phone: m['phone'] as String,
              priority: (m['priority'] as num).toInt(),
            ))
        .toList();
  }

  // ---------- alerts ----------
  Future<void> postAlert(Incident i) async {
    await _send('POST', '/alerts', body: {
      'trigger_type': i.triggerType,
      'status': i.status,
      'latitude': i.latitude,
      'longitude': i.longitude,
      'client_time': i.time.toUtc().toIso8601String(),
    });
  }

  // ---------- community reports ----------
  Future<List<CommunityReport>> nearbyReports(
      double lat, double lng, double radiusKm) async {
    final d = await _send('GET', '/reports/nearby',
        query: {'lat': '$lat', 'lng': '$lng', 'radius_km': '$radiusKm'});
    return _parseReports(d);
  }

  Future<List<CommunityReport>> myReports() async {
    final d = await _send('GET', '/reports/mine');
    return _parseReports(d);
  }

  Future<void> postReport(
      String category, String description, double lat, double lng) async {
    await _send('POST', '/reports', body: {
      'category': category,
      'description': description,
      'latitude': lat,
      'longitude': lng,
    });
  }

  Future<void> deleteReport(int id) async {
    await _send('DELETE', '/reports/$id');
  }

  List<CommunityReport> _parseReports(Map<String, dynamic> d) {
    return (d['reports'] as List)
        .map((e) => CommunityReport.fromJson(e as Map<String, dynamic>))
        .toList();
  }

  // ---------- live tracking / journey ----------
  Future<TrackingSession> startTracking({
    String destination = '',
    int? etaMinutes,
    int shareMinutes = 120,
  }) async {
    final d = await _send('POST', '/tracking/start', body: {
      'destination': destination,
      if (etaMinutes != null) 'eta_minutes': etaMinutes,
      'share_minutes': shareMinutes,
    });
    return TrackingSession.fromJson(d['session'] as Map<String, dynamic>);
  }

  Future<TrackingSession?> mySession() async {
    final d = await _send('GET', '/tracking/mine');
    final s = d['session'];
    return s == null ? null : TrackingSession.fromJson(s as Map<String, dynamic>);
  }

  Future<void> sendLocation(String token, double lat, double lng, int? battery) async {
    await _send('POST', '/tracking/$token/location',
        body: {'latitude': lat, 'longitude': lng, 'battery': battery});
  }

  Future<void> markArrived(String token) async {
    await _send('POST', '/tracking/$token/arrived');
  }

  Future<void> stopTracking(String token) async {
    await _send('POST', '/tracking/$token/stop');
  }

  // ---------- nearby emergency services ----------
  Future<NearbyResult> nearbyPlaces(
      double lat, double lng, double radiusKm, String type) async {
    final d = await _send('GET', '/places/nearby', query: {
      'lat': '$lat',
      'lng': '$lng',
      'radius_km': '$radiusKm',
      'type': type,
    });
    final places = (d['places'] as List)
        .map((e) => Place.fromJson(e as Map<String, dynamic>))
        .toList();
    return NearbyResult(places, d['warning'] as String?);
  }

  // ---------- medical profile ----------
  Future<MedicalProfile> getMedical() async {
    final d = await _send('GET', '/medical');
    return MedicalProfile.fromJson(d['medical'] as Map<String, dynamic>);
  }

  Future<MedicalProfile> saveMedical(MedicalProfile p) async {
    final d = await _send('PUT', '/medical', body: p.toJson());
    return MedicalProfile.fromJson(d['medical'] as Map<String, dynamic>);
  }

  // ---------- tips and helplines (cached for offline use) ----------
  Future<List<Tip>> getTips() async {
    final prefs = await SharedPreferences.getInstance();
    try {
      final d = await _send('GET', '/tips');
      await prefs.setString('cache_tips', jsonEncode(d));
      return _parseTips(d);
    } on ApiException {
      final cached = prefs.getString('cache_tips');
      if (cached == null) rethrow;
      return _parseTips(jsonDecode(cached) as Map<String, dynamic>);
    }
  }

  List<Tip> _parseTips(Map<String, dynamic> d) => (d['tips'] as List)
      .map((e) => Tip.fromJson(e as Map<String, dynamic>))
      .toList();

  Future<List<Helpline>> getHelplines() async {
    final prefs = await SharedPreferences.getInstance();
    try {
      final d = await _send('GET', '/helplines');
      await prefs.setString('cache_helplines', jsonEncode(d));
      return _parseHelplines(d);
    } on ApiException {
      final cached = prefs.getString('cache_helplines');
      if (cached == null) rethrow;
      return _parseHelplines(jsonDecode(cached) as Map<String, dynamic>);
    }
  }

  List<Helpline> _parseHelplines(Map<String, dynamic> d) =>
      (d['helplines'] as List)
          .map((e) => Helpline.fromJson(e as Map<String, dynamic>))
          .toList();
}
