/// A community safety report (an unsafe place reported by a user).
class CommunityReport {
  CommunityReport({
    required this.id,
    required this.category,
    required this.description,
    required this.latitude,
    required this.longitude,
    required this.status,
    required this.createdAt,
    this.distanceKm,
  });

  final int id;
  final String category;
  final String description;
  final double latitude;
  final double longitude;

  /// pending, approved or rejected.
  final String status;
  final String createdAt;

  /// Only set for the "nearby" list.
  final double? distanceKm;

  factory CommunityReport.fromJson(Map<String, dynamic> j) => CommunityReport(
        id: (j['id'] as num).toInt(),
        category: j['category'] as String,
        description: j['description'] as String,
        latitude: (j['latitude'] as num).toDouble(),
        longitude: (j['longitude'] as num).toDouble(),
        status: (j['status'] as String?) ?? 'approved',
        createdAt: (j['created_at'] as String?) ?? '',
        distanceKm: (j['distance_km'] as num?)?.toDouble(),
      );
}
