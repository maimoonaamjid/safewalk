import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../models/medical.dart';
import '../providers/medical_provider.dart';
import '../widgets/soft_card.dart';

/// Emergency medical ID. Saved on the phone, and on the server when logged in.
class MedicalScreen extends StatefulWidget {
  const MedicalScreen({super.key});

  @override
  State<MedicalScreen> createState() => _MedicalScreenState();
}

class _MedicalScreenState extends State<MedicalScreen> {
  static const _groups = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];

  late final MedicalProfile _p = context.read<MedicalProvider>().profile;
  late String _blood = _p.bloodGroup;
  late bool _share = _p.shareInAlerts;
  late final _allergies = TextEditingController(text: _p.allergies);
  late final _conditions = TextEditingController(text: _p.conditions);
  late final _meds = TextEditingController(text: _p.medications);
  late final _note = TextEditingController(text: _p.note);
  late final _doctor = TextEditingController(text: _p.doctorName);
  late final _doctorPhone = TextEditingController(text: _p.doctorPhone);
  bool _saving = false;

  @override
  void dispose() {
    _allergies.dispose();
    _conditions.dispose();
    _meds.dispose();
    _note.dispose();
    _doctor.dispose();
    _doctorPhone.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    final provider = context.read<MedicalProvider>();
    setState(() => _saving = true);
    final problem = await provider.save(MedicalProfile(
      bloodGroup: _blood,
      allergies: _allergies.text.trim(),
      conditions: _conditions.text.trim(),
      medications: _meds.text.trim(),
      note: _note.text.trim(),
      doctorName: _doctor.text.trim(),
      doctorPhone: _doctorPhone.text.trim(),
      shareInAlerts: _share,
    ));
    if (!mounted) return;
    setState(() => _saving = false);
    ScaffoldMessenger.of(context)
        .showSnackBar(SnackBar(content: Text(problem ?? 'Medical ID saved')));
  }

  Widget _field(TextEditingController c, String label, {int lines = 2, TextInputType? type}) {
    return Padding(
      padding: const EdgeInsets.only(top: 12),
      child: TextField(
        controller: c,
        maxLines: lines,
        keyboardType: type,
        decoration: InputDecoration(labelText: label),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    return Scaffold(
      appBar: AppBar(title: const Text('Medical ID')),
      body: ListView(
        padding: const EdgeInsets.fromLTRB(20, 4, 20, 28),
        children: [
          Text(
            'Information that can help responders. It stays private unless you '
            'switch on sharing below.',
            style: TextStyle(color: cs.onSurface.withAlpha(170)),
          ),
          const SizedBox(height: 14),
          SoftCard(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text('Blood group', style: TextStyle(fontWeight: FontWeight.w700)),
                const SizedBox(height: 8),
                Wrap(
                  spacing: 8,
                  children: [
                    for (final g in _groups)
                      ChoiceChip(
                        label: Text(g),
                        selected: _blood == g,
                        onSelected: (on) => setState(() => _blood = on ? g : ''),
                      ),
                  ],
                ),
                _field(_allergies, 'Allergies'),
                _field(_conditions, 'Medical conditions'),
                _field(_meds, 'Medicines'),
                _field(_note, 'Emergency note'),
                _field(_doctor, 'Doctor name', lines: 1),
                _field(_doctorPhone, 'Doctor phone', lines: 1, type: TextInputType.phone),
                const SizedBox(height: 6),
                SwitchListTile(
                  contentPadding: EdgeInsets.zero,
                  title: const Text('Share in alerts'),
                  subtitle: const Text(
                      'Add a short summary to alert messages and show it on my live-tracking link'),
                  value: _share,
                  onChanged: (v) => setState(() => _share = v),
                ),
                const SizedBox(height: 8),
                FilledButton(
                  onPressed: _saving ? null : _save,
                  style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(52)),
                  child: _saving
                      ? const SizedBox(
                          width: 22,
                          height: 22,
                          child: CircularProgressIndicator(strokeWidth: 2.5))
                      : const Text('Save medical ID'),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}
