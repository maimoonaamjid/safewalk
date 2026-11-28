/// A safety tip managed by the admin on the server.
class Tip {
  Tip({
    required this.id,
    required this.title,
    required this.body,
    required this.category,
  });

  final int id;
  final String title;
  final String body;
  final String category;

  factory Tip.fromJson(Map<String, dynamic> j) => Tip(
        id: (j['id'] as num).toInt(),
        title: j['title'] as String,
        body: j['body'] as String,
        category: (j['category'] as String?) ?? 'General',
      );
}

/// An emergency helpline managed by the admin on the server.
class Helpline {
  Helpline({
    required this.id,
    required this.name,
    required this.number,
    required this.description,
  });

  final int id;
  final String name;
  final String number;
  final String description;

  factory Helpline.fromJson(Map<String, dynamic> j) => Helpline(
        id: (j['id'] as num).toInt(),
        name: j['name'] as String,
        number: j['number'] as String,
        description: (j['description'] as String?) ?? '',
      );
}
