import 'package:flutter_test/flutter_test.dart';
import 'package:college_altitude_app/main.dart';

void main() {
  testWidgets('App renders dashboard heading', (WidgetTester tester) async {
    await tester.pumpWidget(const CollegeAltitudeApp());
    expect(find.text('Daily Collection Dashboard'), findsOneWidget);
  });
}
