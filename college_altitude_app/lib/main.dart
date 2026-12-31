import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:geolocator/geolocator.dart';
import 'package:http/http.dart' as http;
import 'package:shared_preferences/shared_preferences.dart';
import 'package:url_launcher/url_launcher.dart';

void main() {
  runApp(const CollegeAltitudeApp());
}

class CollegeAltitudeApp extends StatelessWidget {
  const CollegeAltitudeApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'College Altitude Data Collector',
      debugShowCheckedModeBanner: false,
      theme: ThemeData(
        useMaterial3: true,
        colorScheme: ColorScheme.fromSeed(
          seedColor: const Color(0xFF2563EB),
          primary: const Color(0xFF2563EB),
          secondary: const Color(0xFF16A34A),
          surface: Colors.white,
        ),
        scaffoldBackgroundColor: const Color(0xFFF8FAFC),
        appBarTheme: const AppBarTheme(
          backgroundColor: Colors.white,
          foregroundColor: Color(0xFF0F172A),
          elevation: 0,
          surfaceTintColor: Colors.white,
        ),
      ),
      home: const HomeShell(),
    );
  }
}

enum AppView { dashboard, collect, averages, history }

class HomeShell extends StatefulWidget {
  const HomeShell({super.key});

  @override
  State<HomeShell> createState() => _HomeShellState();
}

class _HomeShellState extends State<HomeShell> {
  static const String _prefServerUrlKey = 'server_base_url';
  static const String _defaultServerUrl = 'https://sacasai.in';

  static const List<String> _sessions = ['Morning', 'Afternoon', 'Evening'];
  static const List<String> _floors = [
    'Ground Floor',
    'First Floor',
    'Second Floor',
    'Third Floor',
    'Fourth Floor',
  ];
  static const List<String> _positions = ['Position 1', 'Position 2'];

  String _serverUrl = _defaultServerUrl;
  AppView _currentView = AppView.dashboard;

  // Dashboard state
  bool _loadingDashboard = false;
  int _collectedTotal = 0;
  int _expectedTotal = 90;
  int _remaining = 90;
  int _completionPct = 0;
  final Map<String, Map<String, int>> _sessionProgress = {
    'Morning': {'collected': 0, 'expected': 30},
    'Afternoon': {'collected': 0, 'expected': 30},
    'Evening': {'collected': 0, 'expected': 30},
  };
  List<Map<String, dynamic>> _slotSummaries = [];

  // Collection state
  String _selectedSession = 'Morning';
  String _selectedFloor = 'Ground Floor';
  String _selectedPosition = 'Position 1';
  double? _gpsAltitude;
  String? _gpsDate;
  String? _gpsTime;
  bool _acquiringGps = false;
  bool _savingReading = false;
  String? _gpsError;

  // History & Averages state
  bool _loadingHistory = false;
  List<Map<String, dynamic>> _readings = [];
  List<Map<String, dynamic>> _averages = [];
  String _filterFloor = 'All';
  String? _filterDate;

  @override
  void initState() {
    super.initState();
    _initAndLoad();
  }

  int _toInt(dynamic value, [int fallback = 0]) {
    if (value == null) return fallback;
    if (value is int) return value;
    if (value is num) return value.toInt();
    return int.tryParse(value.toString()) ?? fallback;
  }

  double _toDouble(dynamic value, [double fallback = 0.0]) {
    if (value == null) return fallback;
    if (value is double) return value;
    if (value is num) return value.toDouble();
    return double.tryParse(value.toString()) ?? fallback;
  }

  Future<void> _initAndLoad() async {
    final prefs = await SharedPreferences.getInstance();
    final savedUrl = prefs.getString(_prefServerUrlKey);
    if (savedUrl != null && savedUrl.trim().isNotEmpty) {
      _serverUrl = _normalizeUrl(savedUrl);
    }
    await Future.wait([_loadDashboard(), _loadHistory()]);
  }

  String _normalizeUrl(String raw) {
    var trimmed = raw.trim();
    while (trimmed.endsWith('/')) {
      trimmed = trimmed.substring(0, trimmed.length - 1);
    }
    return trimmed;
  }

  String _todayString([DateTime? dt]) {
    final now = dt ?? DateTime.now();
    final y = now.year.toString().padLeft(4, '0');
    final m = now.month.toString().padLeft(2, '0');
    final d = now.day.toString().padLeft(2, '0');
    return '$y-$m-$d';
  }

  String _timeString([DateTime? dt]) {
    final now = dt ?? DateTime.now();
    final hh = now.hour.toString().padLeft(2, '0');
    final mm = now.minute.toString().padLeft(2, '0');
    final ss = now.second.toString().padLeft(2, '0');
    return '$hh:$mm:$ss';
  }

  void _showSnack(String message, {bool isError = false}) {
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: Text(message),
        backgroundColor:
            isError ? const Color(0xFFDC2626) : const Color(0xFF16A34A),
      ),
    );
  }

  Future<void> _loadDashboard() async {
    setState(() => _loadingDashboard = true);
    try {
      final today = _todayString();
      final uri = Uri.parse('$_serverUrl/api/dashboard?date=$today');
      final res = await http.get(uri).timeout(const Duration(seconds: 15));
      if (res.statusCode != 200) {
        throw Exception('HTTP ${res.statusCode}');
      }
      final data = jsonDecode(res.body) as Map<String, dynamic>;
      final sessionsRaw = (data['sessions'] as Map<String, dynamic>?) ?? {};
      final slotsRaw = (data['slotSummaries'] as List<dynamic>?) ?? [];

      setState(() {
        _collectedTotal = _toInt(data['collectedTotal']);
        _expectedTotal = _toInt(data['expectedTotal'], 90);
        _remaining = _toInt(data['remaining'], 90);
        _completionPct = _toInt(data['completionPercentage']);
        for (final s in _sessions) {
          final sMap = sessionsRaw[s] as Map<String, dynamic>?;
          _sessionProgress[s] = {
            'collected': _toInt(sMap?['collected']),
            'expected': _toInt(sMap?['expected'], 30),
          };
        }
        _slotSummaries = slotsRaw
            .whereType<Map>()
            .map((e) => Map<String, dynamic>.from(e))
            .toList();
      });
    } catch (_) {
      _showSnack(
        'Unable to reach server ($_serverUrl). Check Server URL in menu.',
        isError: true,
      );
    } finally {
      if (mounted) setState(() => _loadingDashboard = false);
    }
  }

  Future<void> _loadHistory() async {
    setState(() => _loadingHistory = true);
    try {
      final queryParams = <String, String>{};
      if (_filterDate != null && _filterDate!.isNotEmpty) {
        queryParams['date'] = _filterDate!;
      }
      if (_filterFloor != 'All') {
        queryParams['floor'] = _filterFloor;
      }
      final uri = Uri.parse('$_serverUrl/api/readings')
          .replace(queryParameters: queryParams.isEmpty ? null : queryParams);
      final res = await http.get(uri).timeout(const Duration(seconds: 15));
      if (res.statusCode != 200) {
        throw Exception('HTTP ${res.statusCode}');
      }
      final data = jsonDecode(res.body) as Map<String, dynamic>;
      setState(() {
        _readings = ((data['readings'] as List<dynamic>?) ?? [])
            .whereType<Map>()
            .map((e) => Map<String, dynamic>.from(e))
            .toList();
        _averages = ((data['averages'] as List<dynamic>?) ?? [])
            .whereType<Map>()
            .map((e) => Map<String, dynamic>.from(e))
            .toList();
      });
    } catch (e) {
      _showSnack('Failed to load records: $e', isError: true);
    } finally {
      if (mounted) setState(() => _loadingHistory = false);
    }
  }

  Future<void> _refreshGps() async {
    setState(() {
      _acquiringGps = true;
      _gpsError = null;
    });

    try {
      final serviceEnabled = await Geolocator.isLocationServiceEnabled();
      if (!serviceEnabled) {
        throw Exception('Location services are disabled. Please turn on GPS.');
      }

      var permission = await Geolocator.checkPermission();
      if (permission == LocationPermission.denied) {
        permission = await Geolocator.requestPermission();
        if (permission == LocationPermission.denied) {
          throw Exception('Location permission denied.');
        }
      }
      if (permission == LocationPermission.deniedForever) {
        throw Exception(
          'Location permission permanently denied. Enable it in App Settings.',
        );
      }

      final position = await Geolocator.getCurrentPosition(
        locationSettings: const LocationSettings(
          accuracy: LocationAccuracy.best,
          timeLimit: Duration(seconds: 30),
        ),
      );

      final now = DateTime.now();
      setState(() {
        _gpsAltitude = double.parse(position.altitude.toStringAsFixed(3));
        _gpsDate = _todayString(now);
        _gpsTime = _timeString(now);
      });
    } catch (e) {
      setState(() {
        _gpsAltitude = null;
        _gpsDate = null;
        _gpsTime = null;
        _gpsError = e.toString().replaceFirst('Exception: ', '');
      });
    } finally {
      if (mounted) setState(() => _acquiringGps = false);
    }
  }

  Future<void> _saveReading() async {
    if (_gpsAltitude == null || _gpsDate == null || _gpsTime == null) {
      _showSnack('Click REFRESH GPS first to capture altitude.', isError: true);
      return;
    }

    setState(() => _savingReading = true);
    try {
      final uri = Uri.parse('$_serverUrl/api/readings');
      final payload = {
        'collection_date': _gpsDate,
        'collection_time': _gpsTime,
        'session': _selectedSession,
        'floor': _selectedFloor,
        'position': _selectedPosition,
        'altitude': _gpsAltitude,
      };

      final res = await http
          .post(
            uri,
            headers: {'Content-Type': 'application/json'},
            body: jsonEncode(payload),
          )
          .timeout(const Duration(seconds: 15));

      final data = jsonDecode(res.body) as Map<String, dynamic>;
      if (res.statusCode != 201) {
        throw Exception(data['error'] ?? 'Failed to save reading.');
      }

      final sampleNo = _toInt(
        (data['reading'] as Map<String, dynamic>?)?['sample_number'],
        1,
      );
      _showSnack(
        'Saved Sample $sampleNo/3: $_selectedFloor ($_selectedPosition)',
      );

      setState(() {
        _gpsAltitude = null;
        _gpsDate = null;
        _gpsTime = null;
      });
      await Future.wait([_loadDashboard(), _loadHistory()]);
    } catch (e) {
      _showSnack(
        e.toString().replaceFirst('Exception: ', ''),
        isError: true,
      );
    } finally {
      if (mounted) setState(() => _savingReading = false);
    }
  }

  Future<void> _deleteReading(int id, String label) async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Delete Reading'),
        content: Text('Delete $label?'),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: const Text('Cancel'),
          ),
          FilledButton(
            style: FilledButton.styleFrom(
              backgroundColor: const Color(0xFFDC2626),
            ),
            onPressed: () => Navigator.pop(ctx, true),
            child: const Text('Delete'),
          ),
        ],
      ),
    );

    if (confirmed != true) return;

    try {
      final uri = Uri.parse('$_serverUrl/api/readings/$id');
      final res = await http.delete(uri).timeout(const Duration(seconds: 15));
      if (res.statusCode != 200) {
        final data = jsonDecode(res.body) as Map<String, dynamic>;
        throw Exception(data['error'] ?? 'Failed to delete reading.');
      }
      _showSnack('Deleted $label');
      await Future.wait([_loadDashboard(), _loadHistory()]);
    } catch (e) {
      _showSnack(
        e.toString().replaceFirst('Exception: ', ''),
        isError: true,
      );
    }
  }

  Future<void> _downloadExcel() async {
    final uri = Uri.parse('$_serverUrl/api/excel/download');
    if (!await launchUrl(uri, mode: LaunchMode.externalApplication)) {
      _showSnack('Could not open Excel download URL.', isError: true);
    }
  }

  Future<void> _pickFilterDate() async {
    final now = DateTime.now();
    final picked = await showDatePicker(
      context: context,
      initialDate: now,
      firstDate: DateTime(2024),
      lastDate: DateTime(2030),
    );
    if (picked != null) {
      setState(() => _filterDate = _todayString(picked));
      _loadHistory();
    }
  }

  Future<void> _openServerSettingsDialog() async {
    final controller = TextEditingController(text: _serverUrl);
    final updated = await showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Server URL'),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text(
              'Enter your backend URL (e.g. https://sacasai.in or your trycloudflare.com link):',
              style: TextStyle(fontSize: 13),
            ),
            const SizedBox(height: 12),
            TextField(
              controller: controller,
              decoration: const InputDecoration(
                border: OutlineInputBorder(),
                hintText: 'https://sacasai.in',
              ),
              keyboardType: TextInputType.url,
            ),
          ],
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx),
            child: const Text('Cancel'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(ctx, controller.text),
            child: const Text('Save'),
          ),
        ],
      ),
    );

    if (updated != null && updated.trim().isNotEmpty) {
      final normalized = _normalizeUrl(updated);
      final prefs = await SharedPreferences.getInstance();
      await prefs.setString(_prefServerUrlKey, normalized);
      setState(() => _serverUrl = normalized);
      await Future.wait([_loadDashboard(), _loadHistory()]);
    }
  }

  String _getSlotStatusText() {
    final slot = _slotSummaries.cast<Map<String, dynamic>?>().firstWhere(
          (s) =>
              s != null &&
              s['session'] == _selectedSession &&
              s['floor'] == _selectedFloor &&
              s['position'] == _selectedPosition,
          orElse: () => null,
        );
    if (slot == null) return '0/3 samples recorded';
    final count = _toInt(slot['count']);
    final avg = _toDouble(slot['avgAltitude']);
    if (count < 3) {
      return '$count/3 samples (Avg: ${avg.toStringAsFixed(2)} m)';
    }
    return '3/3 complete (Avg: ${avg.toStringAsFixed(2)} m)';
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text(
              'College Altitude Data Collector',
              style: TextStyle(fontSize: 16, fontWeight: FontWeight.w700),
            ),
            Text(
              _todayString(),
              style: const TextStyle(
                fontSize: 12,
                color: Color(0xFF2563EB),
                fontWeight: FontWeight.w600,
              ),
            ),
          ],
        ),
        actions: [
          PopupMenuButton<String>(
            icon: const Icon(Icons.menu),
            onSelected: (value) {
              if (value == 'dashboard') {
                setState(() => _currentView = AppView.dashboard);
              } else if (value == 'excel') {
                _downloadExcel();
              } else if (value == 'averages') {
                setState(() => _currentView = AppView.averages);
                _loadHistory();
              } else if (value == 'history') {
                setState(() => _currentView = AppView.history);
                _loadHistory();
              } else if (value == 'server') {
                _openServerSettingsDialog();
              }
            },
            itemBuilder: (ctx) => const [
              PopupMenuItem(
                value: 'dashboard',
                child: Row(
                  children: [
                    Icon(Icons.dashboard_outlined, size: 18),
                    SizedBox(width: 10),
                    Text('Dashboard'),
                  ],
                ),
              ),
              PopupMenuItem(
                value: 'excel',
                child: Row(
                  children: [
                    Icon(
                      Icons.download_outlined,
                      size: 18,
                      color: Color(0xFF16A34A),
                    ),
                    SizedBox(width: 10),
                    Text(
                      'Download Excel (.xlsx)',
                      style: TextStyle(
                        color: Color(0xFF16A34A),
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  ],
                ),
              ),
              PopupMenuItem(
                value: 'averages',
                child: Row(
                  children: [
                    Icon(Icons.analytics_outlined, size: 18),
                    SizedBox(width: 10),
                    Text('Slot Average'),
                  ],
                ),
              ),
              PopupMenuItem(
                value: 'history',
                child: Row(
                  children: [
                    Icon(Icons.history, size: 18),
                    SizedBox(width: 10),
                    Text('Slot History'),
                  ],
                ),
              ),
              PopupMenuDivider(),
              PopupMenuItem(
                value: 'server',
                child: Row(
                  children: [
                    Icon(Icons.settings_outlined, size: 18),
                    SizedBox(width: 10),
                    Text('Server URL'),
                  ],
                ),
              ),
            ],
          ),
        ],
        bottom: PreferredSize(
          preferredSize: const Size.fromHeight(1),
          child: Container(height: 1, color: const Color(0xFFE2E8F0)),
        ),
      ),
      body: RefreshIndicator(
        onRefresh: () => Future.wait([_loadDashboard(), _loadHistory()]),
        child: SingleChildScrollView(
          physics: const AlwaysScrollableScrollPhysics(),
          padding: const EdgeInsets.all(16),
          child: _buildCurrentView(),
        ),
      ),
    );
  }

  Widget _buildCurrentView() {
    switch (_currentView) {
      case AppView.dashboard:
        return _buildDashboardView();
      case AppView.collect:
        return _buildCollectView();
      case AppView.averages:
        return _buildAveragesView();
      case AppView.history:
        return _buildHistoryView();
    }
  }

  Widget _buildDashboardView() {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Card(
          elevation: 0,
          color: Colors.white,
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(14),
            side: const BorderSide(color: Color(0xFFE2E8F0)),
          ),
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    const Expanded(
                      child: Text(
                        'Daily Collection Dashboard',
                        style: TextStyle(
                          fontSize: 17,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                    ),
                    Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 10,
                        vertical: 4,
                      ),
                      decoration: BoxDecoration(
                        color: const Color(0xFFF0FDF4),
                        borderRadius: BorderRadius.circular(999),
                        border: Border.all(color: const Color(0xFFBBF7D0)),
                      ),
                      child: Text(
                        'Total: $_collectedTotal/$_expectedTotal',
                        style: const TextStyle(
                          fontSize: 12,
                          fontWeight: FontWeight.w700,
                          color: Color(0xFF16A34A),
                        ),
                      ),
                    ),
                  ],
                ),
                if (_loadingDashboard) ...[
                  const SizedBox(height: 8),
                  const LinearProgressIndicator(minHeight: 2),
                ],
                const SizedBox(height: 14),
                GridView.count(
                  crossAxisCount: 2,
                  shrinkWrap: true,
                  physics: const NeverScrollableScrollPhysics(),
                  crossAxisSpacing: 10,
                  mainAxisSpacing: 10,
                  childAspectRatio: 1.7,
                  children: [
                    _statTile(
                      'Collected Today',
                      '$_collectedTotal',
                      bg: const Color(0xFFEFF6FF),
                      border: const Color(0xFFBFDBFE),
                      valueColor: const Color(0xFF2563EB),
                    ),
                    _statTile('Expected Today', '$_expectedTotal'),
                    _statTile('Remaining', '$_remaining'),
                    _statTile(
                      'Completion',
                      '$_completionPct%',
                      bg: const Color(0xFFF0FDF4),
                      border: const Color(0xFFBBF7D0),
                      valueColor: const Color(0xFF16A34A),
                    ),
                  ],
                ),
                const SizedBox(height: 16),
                const Text(
                  'Session Progress (3 Samples per Position)',
                  style: TextStyle(
                    fontSize: 13,
                    fontWeight: FontWeight.w600,
                    color: Color(0xFF475569),
                  ),
                ),
                const SizedBox(height: 10),
                for (final session in _sessions) ...[
                  _sessionBar(
                    session,
                    _sessionProgress[session]?['collected'] ?? 0,
                    _sessionProgress[session]?['expected'] ?? 30,
                  ),
                  const SizedBox(height: 8),
                ],
              ],
            ),
          ),
        ),
        const SizedBox(height: 16),
        SizedBox(
          height: 54,
          child: FilledButton(
            onPressed: () => setState(() => _currentView = AppView.collect),
            style: FilledButton.styleFrom(
              backgroundColor: const Color(0xFF2563EB),
              shape: RoundedRectangleBorder(
                borderRadius: BorderRadius.circular(12),
              ),
            ),
            child: const Text(
              'Collect Altitudes Data',
              style: TextStyle(fontSize: 16, fontWeight: FontWeight.w700),
            ),
          ),
        ),
      ],
    );
  }

  Widget _statTile(
    String label,
    String value, {
    Color bg = Colors.white,
    Color border = const Color(0xFFE2E8F0),
    Color valueColor = const Color(0xFF0F172A),
  }) {
    return Container(
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: bg,
        borderRadius: BorderRadius.circular(10),
        border: Border.all(color: border),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          Text(
            label,
            style: const TextStyle(
              fontSize: 12,
              fontWeight: FontWeight.w600,
              color: Color(0xFF475569),
            ),
          ),
          const SizedBox(height: 2),
          Text(
            value,
            style: TextStyle(
              fontSize: 22,
              fontWeight: FontWeight.w800,
              color: valueColor,
            ),
          ),
        ],
      ),
    );
  }

  Widget _sessionBar(String name, int collected, int expected) {
    final ratio = expected > 0 ? (collected / expected).clamp(0.0, 1.0) : 0.0;
    return Container(
      padding: const EdgeInsets.all(10),
      decoration: BoxDecoration(
        color: const Color(0xFFF8FAFC),
        borderRadius: BorderRadius.circular(10),
        border: Border.all(color: const Color(0xFFE2E8F0)),
      ),
      child: Column(
        children: [
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Text(name, style: const TextStyle(fontWeight: FontWeight.w600)),
              Text(
                '$collected/$expected',
                style: const TextStyle(
                  fontWeight: FontWeight.w700,
                  color: Color(0xFF2563EB),
                ),
              ),
            ],
          ),
          const SizedBox(height: 6),
          ClipRRect(
            borderRadius: BorderRadius.circular(999),
            child: LinearProgressIndicator(
              value: ratio,
              minHeight: 8,
              backgroundColor: const Color(0xFFE2E8F0),
              color: const Color(0xFF16A34A),
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildCollectView() {
    return Card(
      elevation: 0,
      color: Colors.white,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(14),
        side: const BorderSide(color: Color(0xFFE2E8F0)),
      ),
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                OutlinedButton.icon(
                  onPressed: () =>
                      setState(() => _currentView = AppView.dashboard),
                  icon: const Icon(Icons.arrow_back, size: 16),
                  label: const Text('Back'),
                ),
                const SizedBox(width: 10),
                const Expanded(
                  child: Text(
                    'Collect Altitudes Data',
                    style: TextStyle(fontSize: 16, fontWeight: FontWeight.w700),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 8),
            Align(
              alignment: Alignment.centerLeft,
              child: Container(
                padding:
                    const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                decoration: BoxDecoration(
                  color: const Color(0xFFEFF6FF),
                  borderRadius: BorderRadius.circular(999),
                  border: Border.all(color: const Color(0xFFBFDBFE)),
                ),
                child: Text(
                  _getSlotStatusText(),
                  style: const TextStyle(
                    fontSize: 12,
                    fontWeight: FontWeight.w600,
                    color: Color(0xFF2563EB),
                  ),
                ),
              ),
            ),
            const SizedBox(height: 16),
            const Text('Session', style: TextStyle(fontWeight: FontWeight.w700)),
            const SizedBox(height: 8),
            Row(
              children: _sessions
                  .map(
                    (s) => Expanded(
                      child: Padding(
                        padding: const EdgeInsets.symmetric(horizontal: 3),
                        child: _pillButton(
                          s,
                          _selectedSession == s,
                          () => setState(() => _selectedSession = s),
                        ),
                      ),
                    ),
                  )
                  .toList(),
            ),
            const SizedBox(height: 16),
            const Text('Floor', style: TextStyle(fontWeight: FontWeight.w700)),
            const SizedBox(height: 8),
            Row(
              children: _floors
                  .sublist(0, 3)
                  .map(
                    (f) => Expanded(
                      child: Padding(
                        padding: const EdgeInsets.symmetric(horizontal: 3),
                        child: _pillButton(
                          f,
                          _selectedFloor == f,
                          () => setState(() => _selectedFloor = f),
                        ),
                      ),
                    ),
                  )
                  .toList(),
            ),
            const SizedBox(height: 8),
            Row(
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                const Spacer(flex: 1),
                Expanded(
                  flex: 3,
                  child: Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 3),
                    child: _pillButton(
                      _floors[3],
                      _selectedFloor == _floors[3],
                      () => setState(() => _selectedFloor = _floors[3]),
                    ),
                  ),
                ),
                Expanded(
                  flex: 3,
                  child: Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 3),
                    child: _pillButton(
                      _floors[4],
                      _selectedFloor == _floors[4],
                      () => setState(() => _selectedFloor = _floors[4]),
                    ),
                  ),
                ),
                const Spacer(flex: 1),
              ],
            ),
            const SizedBox(height: 16),
            const Text(
              'Position',
              style: TextStyle(fontWeight: FontWeight.w700),
            ),
            const SizedBox(height: 8),
            Row(
              children: _positions
                  .map(
                    (p) => Expanded(
                      child: Padding(
                        padding: const EdgeInsets.symmetric(horizontal: 3),
                        child: _pillButton(
                          p,
                          _selectedPosition == p,
                          () => setState(() => _selectedPosition = p),
                        ),
                      ),
                    ),
                  )
                  .toList(),
            ),
            const SizedBox(height: 18),
            Container(
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: const Color(0xFFF8FAFC),
                borderRadius: BorderRadius.circular(12),
                border: Border.all(color: const Color(0xFFE2E8F0)),
              ),
              child: Column(
                children: [
                  Row(
                    children: [
                      Expanded(
                        child: SizedBox(
                          height: 48,
                          child: FilledButton(
                            onPressed: _acquiringGps ? null : _refreshGps,
                            style: FilledButton.styleFrom(
                              backgroundColor: const Color(0xFF2563EB),
                              shape: RoundedRectangleBorder(
                                borderRadius: BorderRadius.circular(10),
                              ),
                            ),
                            child: Text(
                              _acquiringGps ? 'ACQUIRING...' : 'REFRESH GPS',
                              style: const TextStyle(
                                fontWeight: FontWeight.w700,
                                fontSize: 13,
                              ),
                            ),
                          ),
                        ),
                      ),
                      const SizedBox(width: 10),
                      Expanded(
                        child: SizedBox(
                          height: 48,
                          child: FilledButton(
                            onPressed: (_gpsAltitude == null || _savingReading)
                                ? null
                                : _saveReading,
                            style: FilledButton.styleFrom(
                              backgroundColor: const Color(0xFF16A34A),
                              shape: RoundedRectangleBorder(
                                borderRadius: BorderRadius.circular(10),
                              ),
                            ),
                            child: Text(
                              _savingReading ? 'SAVING...' : 'SAVE READING',
                              style: const TextStyle(
                                fontWeight: FontWeight.w700,
                                fontSize: 13,
                              ),
                            ),
                          ),
                        ),
                      ),
                    ],
                  ),
                  if (_gpsError != null) ...[
                    const SizedBox(height: 10),
                    Container(
                      width: double.infinity,
                      padding: const EdgeInsets.all(10),
                      decoration: BoxDecoration(
                        color: const Color(0xFFFEF2F2),
                        borderRadius: BorderRadius.circular(8),
                        border: Border.all(color: const Color(0xFFFECACA)),
                      ),
                      child: Text(
                        _gpsError!,
                        style: const TextStyle(
                          color: Color(0xFF991B1B),
                          fontSize: 12,
                        ),
                      ),
                    ),
                  ],
                  const SizedBox(height: 12),
                  Row(
                    children: [
                      Expanded(
                        child: _readoutBox(
                          'ALTITUDE',
                          _gpsAltitude != null
                              ? '${_gpsAltitude!.toStringAsFixed(2)} m'
                              : '--',
                        ),
                      ),
                      const SizedBox(width: 8),
                      Expanded(child: _readoutBox('DATE', _gpsDate ?? '--')),
                      const SizedBox(width: 8),
                      Expanded(child: _readoutBox('TIME', _gpsTime ?? '--')),
                    ],
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _pillButton(String label, bool selected, VoidCallback onTap) {
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(10),
      child: Container(
        height: 44,
        alignment: Alignment.center,
        padding: const EdgeInsets.symmetric(horizontal: 6),
        decoration: BoxDecoration(
          color: selected ? const Color(0xFFEFF6FF) : Colors.white,
          borderRadius: BorderRadius.circular(10),
          border: Border.all(
            color: selected ? const Color(0xFF2563EB) : const Color(0xFFE2E8F0),
            width: 1.5,
          ),
        ),
        child: Text(
          label,
          textAlign: TextAlign.center,
          maxLines: 1,
          overflow: TextOverflow.ellipsis,
          style: TextStyle(
            fontSize: 12,
            fontWeight: FontWeight.w600,
            color:
                selected ? const Color(0xFF2563EB) : const Color(0xFF475569),
          ),
        ),
      ),
    );
  }

  Widget _readoutBox(String label, String value) {
    return Container(
      padding: const EdgeInsets.symmetric(vertical: 10, horizontal: 6),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(10),
        border: Border.all(color: const Color(0xFFE2E8F0)),
      ),
      child: Column(
        children: [
          Text(
            label,
            style: const TextStyle(
              fontSize: 10,
              fontWeight: FontWeight.w700,
              color: Color(0xFF64748B),
            ),
          ),
          const SizedBox(height: 3),
          Text(
            value,
            style: const TextStyle(
              fontSize: 13,
              fontWeight: FontWeight.w700,
              color: Color(0xFF0F172A),
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildFilterControls() {
    return Row(
      children: [
        Expanded(
          child: DropdownButtonFormField<String>(
            initialValue: _filterFloor,
            decoration: const InputDecoration(
              labelText: 'Floor',
              border: OutlineInputBorder(),
              isDense: true,
              contentPadding: EdgeInsets.symmetric(horizontal: 10, vertical: 10),
            ),
            items: ['All', ..._floors]
                .map((f) => DropdownMenuItem(value: f, child: Text(f)))
                .toList(),
            onChanged: (val) {
              if (val != null) {
                setState(() => _filterFloor = val);
                _loadHistory();
              }
            },
          ),
        ),
        const SizedBox(width: 8),
        OutlinedButton.icon(
          onPressed: _pickFilterDate,
          icon: const Icon(Icons.calendar_today, size: 15),
          label: Text(_filterDate ?? 'Date'),
        ),
        if (_filterDate != null || _filterFloor != 'All') ...[
          const SizedBox(width: 6),
          IconButton(
            tooltip: 'Clear Filters',
            onPressed: () {
              setState(() {
                _filterDate = null;
                _filterFloor = 'All';
              });
              _loadHistory();
            },
            icon: const Icon(Icons.close, size: 18),
          ),
        ],
      ],
    );
  }

  Widget _buildAveragesView() {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Card(
          elevation: 0,
          color: Colors.white,
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(14),
            side: const BorderSide(color: Color(0xFFE2E8F0)),
          ),
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Row(
                  children: [
                    OutlinedButton.icon(
                      onPressed: () =>
                          setState(() => _currentView = AppView.dashboard),
                      icon: const Icon(Icons.arrow_back, size: 16),
                      label: const Text('Back'),
                    ),
                    const SizedBox(width: 10),
                    const Expanded(
                      child: Text(
                        'Slot Average (3-Sample Mean)',
                        style: TextStyle(
                          fontSize: 16,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 12),
                _buildFilterControls(),
                const SizedBox(height: 12),
                if (_loadingHistory)
                  const LinearProgressIndicator(minHeight: 2),
                if (_averages.isEmpty)
                  const Padding(
                    padding: EdgeInsets.symmetric(vertical: 28),
                    child: Text(
                      'No slot averages found.',
                      textAlign: TextAlign.center,
                      style: TextStyle(color: Color(0xFF64748B)),
                    ),
                  )
                else
                  ..._averages.map((row) {
                    final avg = _toDouble(row['avg_altitude']).toStringAsFixed(2);
                    final count = _toInt(row['sample_count'], 1);
                    return Container(
                      margin: const EdgeInsets.only(bottom: 10),
                      padding: const EdgeInsets.all(12),
                      decoration: BoxDecoration(
                        color: const Color(0xFFF8FAFC),
                        borderRadius: BorderRadius.circular(10),
                        border: Border.all(color: const Color(0xFFE2E8F0)),
                      ),
                      child: Row(
                        children: [
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  '${row['floor']} • ${row['position']}',
                                  style: const TextStyle(
                                    fontWeight: FontWeight.w700,
                                    fontSize: 14,
                                  ),
                                ),
                                const SizedBox(height: 3),
                                Text(
                                  '${row['collection_date']} • ${row['session']} • Samples: $count/3',
                                  style: const TextStyle(
                                    fontSize: 12,
                                    color: Color(0xFF475569),
                                  ),
                                ),
                              ],
                            ),
                          ),
                          Container(
                            padding: const EdgeInsets.symmetric(
                              horizontal: 10,
                              vertical: 6,
                            ),
                            decoration: BoxDecoration(
                              color: const Color(0xFFEFF6FF),
                              borderRadius: BorderRadius.circular(8),
                              border: Border.all(
                                color: const Color(0xFFBFDBFE),
                              ),
                            ),
                            child: Text(
                              '$avg m',
                              style: const TextStyle(
                                fontWeight: FontWeight.w800,
                                fontSize: 14,
                                color: Color(0xFF2563EB),
                              ),
                            ),
                          ),
                        ],
                      ),
                    );
                  }),
              ],
            ),
          ),
        ),
      ],
    );
  }

  Widget _buildHistoryView() {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Card(
          elevation: 0,
          color: Colors.white,
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(14),
            side: const BorderSide(color: Color(0xFFE2E8F0)),
          ),
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Row(
                  children: [
                    OutlinedButton.icon(
                      onPressed: () =>
                          setState(() => _currentView = AppView.dashboard),
                      icon: const Icon(Icons.arrow_back, size: 16),
                      label: const Text('Back'),
                    ),
                    const SizedBox(width: 10),
                    const Expanded(
                      child: Text(
                        'Slot History',
                        style: TextStyle(
                          fontSize: 16,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 12),
                _buildFilterControls(),
                const SizedBox(height: 12),
                if (_loadingHistory)
                  const LinearProgressIndicator(minHeight: 2),
                if (_readings.isEmpty)
                  const Padding(
                    padding: EdgeInsets.symmetric(vertical: 28),
                    child: Text(
                      'No readings recorded yet.',
                      textAlign: TextAlign.center,
                      style: TextStyle(color: Color(0xFF64748B)),
                    ),
                  )
                else
                  ..._readings.map((row) {
                    final id = _toInt(row['id']);
                    final alt = _toDouble(row['altitude']).toStringAsFixed(2);
                    final sampleNo = _toInt(row['sample_number'], 1);
                    final label =
                        '${row['floor']} (${row['position']}, ${row['session']}, Sample $sampleNo/3)';
                    return Container(
                      margin: const EdgeInsets.only(bottom: 10),
                      padding: const EdgeInsets.all(12),
                      decoration: BoxDecoration(
                        color: const Color(0xFFF8FAFC),
                        borderRadius: BorderRadius.circular(10),
                        border: Border.all(color: const Color(0xFFE2E8F0)),
                      ),
                      child: Row(
                        children: [
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  '${row['floor']} • ${row['position']}',
                                  style: const TextStyle(
                                    fontWeight: FontWeight.w700,
                                    fontSize: 14,
                                  ),
                                ),
                                const SizedBox(height: 3),
                                Text(
                                  '${row['collection_date']} ${row['collection_time']} • ${row['session']} • Sample $sampleNo/3',
                                  style: const TextStyle(
                                    fontSize: 12,
                                    color: Color(0xFF475569),
                                  ),
                                ),
                              ],
                            ),
                          ),
                          Text(
                            '$alt m',
                            style: const TextStyle(
                              fontWeight: FontWeight.w800,
                              fontSize: 14,
                              color: Color(0xFF0F172A),
                            ),
                          ),
                          const SizedBox(width: 4),
                          IconButton(
                            tooltip: 'Delete reading',
                            onPressed: () => _deleteReading(id, label),
                            icon: const Icon(
                              Icons.delete_outline,
                              color: Color(0xFFDC2626),
                            ),
                          ),
                        ],
                      ),
                    );
                  }),
              ],
            ),
          ),
        ),
      ],
    );
  }
}
