/// A hospital, police station, etc. returned by the "nearby help" search.
class Place {
  Place({
    required this.source,
    required this.type,
    required this.name,
    this.phone,
    this.address,
    required this.latitude,
    required this.longitude,
    required this.distanceKm,
  });

  /// 'osm' (OpenStreetMap) or 'admin' (added in the admin panel).
  final String source;
  final String type;
  final String name;
  final String? phone;
  final String? address;
  final double latitude;
  final double longitude;
  final double distanceKm;

  factory Place.fromJson(Map<String, dynamic> j) => Place(
        source: (j['source'] as String?) ?? 'osm',
        type: (j['type'] as String?) ?? 'other',
        name: j['name'] as String,
        phone: j['phone'] as String?,
        address: j['address'] as String?,
        latitude: (j['latitude'] as num).toDouble(),
        longitude: (j['longitude'] as num).toDouble(),
        distanceKm: (j['distance_km'] as num).toDouble(),
      );
}

class NearbyResult {
  NearbyResult(this.places, this.warning);

  final List<Place> places;

  /// Set when the online map data could not be reached.
  final String? warning;
}
