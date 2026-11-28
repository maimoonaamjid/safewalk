import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../core/constants.dart';
import '../core/theme.dart';
import '../providers/auth_provider.dart';
import '../services/api_service.dart';
import '../widgets/soft_card.dart';

/// Login / register screen. Also lets the user continue without an account.
/// When [isModal] is true it was opened from Settings and closes itself.
class LoginScreen extends StatefulWidget {
  const LoginScreen({super.key, this.isModal = false});

  final bool isModal;

  @override
  State<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends State<LoginScreen> {
  final _form = GlobalKey<FormState>();
  late final TextEditingController _server =
      TextEditingController(text: context.read<AuthProvider>().serverUrl);
  final _name = TextEditingController();
  final _phone = TextEditingController();
  final _email = TextEditingController();
  final _password = TextEditingController();

  bool _register = false;
  bool _loading = false;
  bool _hidePassword = true;
  String? _error;
  String? _info;

  @override
  void dispose() {
    _server.dispose();
    _name.dispose();
    _phone.dispose();
    _email.dispose();
    _password.dispose();
    super.dispose();
  }

  Future<void> _testConnection() async {
    final auth = context.read<AuthProvider>();
    setState(() {
      _info = 'Testing...';
      _error = null;
    });
    await auth.setServerUrl(_server.text);
    try {
      final ok = await auth.api.health();
      if (mounted) setState(() => _info = ok ? 'Connected to the server' : 'Server answered, but not as expected');
    } on ApiException catch (e) {
      if (mounted) setState(() => _info = e.message);
    }
  }

  Future<void> _submit() async {
    if (!_form.currentState!.validate()) return;
    final auth = context.read<AuthProvider>();
    setState(() {
      _loading = true;
      _error = null;
      _info = null;
    });
    try {
      await auth.setServerUrl(_server.text);
      if (_register) {
        await auth.register(
          name: _name.text,
          email: _email.text,
          password: _password.text,
          phone: _phone.text,
        );
      } else {
        await auth.login(_email.text, _password.text);
      }
      if (widget.isModal && mounted) Navigator.of(context).pop();
    } on ApiException catch (e) {
      if (mounted) setState(() => _error = e.message);
    } catch (_) {
      if (mounted) setState(() => _error = 'Something went wrong. Please try again.');
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _guest() async {
    await context.read<AuthProvider>().continueAsGuest();
    if (widget.isModal && mounted) Navigator.of(context).pop();
  }

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    return Scaffold(
      appBar: widget.isModal ? AppBar(title: const Text('Account')) : null,
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(20),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 440),
              child: Column(
                children: [
                  Container(
                    width: 64,
                    height: 64,
                    decoration: BoxDecoration(
                      gradient: const LinearGradient(
                        colors: [Color(0xFF6366F1), Color(0xFF4338CA)],
                      ),
                      borderRadius: BorderRadius.circular(20),
                    ),
                    child: const Icon(Icons.shield, color: Colors.white, size: 34),
                  ),
                  const SizedBox(height: 12),
                  const Text(AppConstants.appName,
                      style: TextStyle(fontSize: 28, fontWeight: FontWeight.w900)),
                  Text('Use the same account on the website and the app',
                      textAlign: TextAlign.center,
                      style: TextStyle(color: cs.onSurface.withAlpha(150))),
                  const SizedBox(height: 20),
                  SoftCard(
                    padding: const EdgeInsets.all(18),
                    child: Form(
                      key: _form,
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          SegmentedButton<bool>(
                            segments: const [
                              ButtonSegment<bool>(value: false, label: Text('Log in')),
                              ButtonSegment<bool>(value: true, label: Text('Register')),
                            ],
                            selected: {_register},
                            onSelectionChanged: (s) => setState(() {
                              _register = s.first;
                              _error = null;
                            }),
                          ),
                          const SizedBox(height: 14),
                          if (_register) ...[
                            TextFormField(
                              controller: _name,
                              textCapitalization: TextCapitalization.words,
                              decoration: const InputDecoration(
                                  labelText: 'Full name', prefixIcon: Icon(Icons.person)),
                              validator: (v) => (v == null || v.trim().length < 2)
                                  ? 'Enter your name'
                                  : null,
                            ),
                            const SizedBox(height: 12),
                            TextFormField(
                              controller: _phone,
                              keyboardType: TextInputType.phone,
                              decoration: const InputDecoration(
                                  labelText: 'Phone (optional)',
                                  prefixIcon: Icon(Icons.phone)),
                            ),
                            const SizedBox(height: 12),
                          ],
                          TextFormField(
                            controller: _email,
                            keyboardType: TextInputType.emailAddress,
                            decoration: const InputDecoration(
                                labelText: 'Email', prefixIcon: Icon(Icons.email)),
                            validator: (v) {
                              final t = (v ?? '').trim();
                              return RegExp(r'^[^\s@]+@[^\s@]+\.[^\s@]+$').hasMatch(t)
                                  ? null
                                  : 'Enter a valid email';
                            },
                          ),
                          const SizedBox(height: 12),
                          TextFormField(
                            controller: _password,
                            obscureText: _hidePassword,
                            decoration: InputDecoration(
                              labelText: 'Password',
                              prefixIcon: const Icon(Icons.lock),
                              suffixIcon: IconButton(
                                icon: Icon(_hidePassword
                                    ? Icons.visibility
                                    : Icons.visibility_off),
                                onPressed: () =>
                                    setState(() => _hidePassword = !_hidePassword),
                              ),
                            ),
                            validator: (v) => (v == null || v.length < 6)
                                ? 'At least 6 characters'
                                : null,
                          ),
                          const SizedBox(height: 12),
                          TextField(
                            controller: _server,
                            keyboardType: TextInputType.url,
                            decoration: const InputDecoration(
                              labelText: 'Server address',
                              prefixIcon: Icon(Icons.dns),
                              helperText:
                                  'Emulator: http://10.0.2.2:3000   Real phone: http://<PC IP>:3000',
                              helperMaxLines: 2,
                            ),
                          ),
                          Align(
                            alignment: Alignment.centerLeft,
                            child: TextButton.icon(
                              onPressed: _loading ? null : _testConnection,
                              icon: const Icon(Icons.wifi_find, size: 18),
                              label: const Text('Test connection'),
                            ),
                          ),
                          if (_info != null)
                            Text(_info!, style: TextStyle(color: cs.primary)),
                          if (_error != null)
                            Padding(
                              padding: const EdgeInsets.only(top: 6),
                              child: Text(_error!,
                                  style: const TextStyle(
                                      color: AppTheme.danger,
                                      fontWeight: FontWeight.w600)),
                            ),
                          const SizedBox(height: 14),
                          FilledButton(
                            onPressed: _loading ? null : _submit,
                            style: FilledButton.styleFrom(
                                minimumSize: const Size.fromHeight(52)),
                            child: _loading
                                ? const SizedBox(
                                    width: 22,
                                    height: 22,
                                    child: CircularProgressIndicator(strokeWidth: 2.5),
                                  )
                                : Text(_register ? 'Create account' : 'Log in'),
                          ),
                        ],
                      ),
                    ),
                  ),
                  const SizedBox(height: 14),
                  OutlinedButton.icon(
                    onPressed: _loading ? null : _guest,
                    style: OutlinedButton.styleFrom(
                        minimumSize: const Size.fromHeight(50)),
                    icon: const Icon(Icons.offline_bolt),
                    label: const Text('Continue without an account'),
                  ),
                  const SizedBox(height: 8),
                  Text(
                    'Without an account SafeWalk works fully on this phone. '
                    'Community reports and cloud sync need an account.',
                    textAlign: TextAlign.center,
                    style: TextStyle(fontSize: 12, color: cs.onSurface.withAlpha(140)),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}
