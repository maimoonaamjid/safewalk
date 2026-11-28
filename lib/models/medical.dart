/// The user's emergency medical information.
class MedicalProfile {
  const MedicalProfile({
    this.bloodGroup = '',
    this.allergies = '',
    this.conditions = '',
    this.medications = '',
    this.note = '',
    this.doctorName = '',
    this.doctorPhone = '',
    this.shareInAlerts = false,
  });

  final String bloodGroup;
  final String allergies;
  final String conditions;
  final String medications;
  final String note;
  final String doctorName;
  final String doctorPhone;

  /// When true the summary is added to alert messages and the tracking link.
  final bool shareInAlerts;

  bool get isEmpty =>
      bloodGroup.isEmpty &&
      allergies.isEmpty &&
      conditions.isEmpty &&
      medications.isEmpty &&
      note.isEmpty &&
      doctorName.isEmpty &&
      doctorPhone.isEmpty;

  /// One short line for SMS messages.
  String get summary {
    final parts = <String>[
      if (bloodGroup.isNotEmpty) 'Blood group $bloodGroup',
      if (allergies.isNotEmpty) 'Allergies: $allergies',
      if (conditions.isNotEmpty) 'Conditions: $conditions',
      if (medications.isNotEmpty) 'Medicines: $medications',
      if (note.isNotEmpty) note,
    ];
    return parts.isEmpty ? '' : 'Medical info: ${parts.join('. ')}';
  }

  Map<String, dynamic> toJson() => {
        'blood_group': bloodGroup,
        'allergies': allergies,
        'conditions': conditions,
        'medications': medications,
        'emergency_note': note,
        'doctor_name': doctorName,
        'doctor_phone': doctorPhone,
        'share_in_alerts': shareInAlerts,
      };

  factory MedicalProfile.fromJson(Map<String, dynamic> j) => MedicalProfile(
        bloodGroup: (j['blood_group'] as String?) ?? '',
        allergies: (j['allergies'] as String?) ?? '',
        conditions: (j['conditions'] as String?) ?? '',
        medications: (j['medications'] as String?) ?? '',
        note: (j['emergency_note'] as String?) ?? '',
        doctorName: (j['doctor_name'] as String?) ?? '',
        doctorPhone: (j['doctor_phone'] as String?) ?? '',
        shareInAlerts: j['share_in_alerts'] == 1 || j['share_in_alerts'] == true,
      );
}
