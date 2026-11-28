import '../core/utils.dart';

/// A live-location sharing session (optionally a monitored journey).
class TrackingSession {
  TrackingSession({
    required this.token,
    required this.status,
    this.destination,
    this.eta,
    this.expiresAt,
  });

  /// Secret part of the link that contacts open.
  final String token;

  /// active, overdue, arrived, stopped or expired.
  final String status;
  final String? destination;

  /// Expected arrival time in UTC (null = plain live sharing, no journey).
  final DateTime? eta;
  final DateTime? expiresAt;

  bool get isRunning => status == 'active' || status == 'overdue';

  factory TrackingSession.fromJson(Map<String, dynamic> j) => TrackingSession(
        token: j['token'] as String,
        status: j['status'] as String,
        destination: j['destination'] as String?,
        eta: parseServerTime(j['eta'] as String?),
        expiresAt: parseServerTime(j['expires_at'] as String?),
      );
}
