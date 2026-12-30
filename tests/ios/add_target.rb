# Adds the purchase tests to the project on the build machine only (nothing of them ships).
require 'xcodeproj'
bundle = File.read('ios/App/App.xcodeproj/project.pbxproj')[/PRODUCT_BUNDLE_IDENTIFIER = ([\w.\-]+);/, 1]
shop = 'tests/ios/Unlock.storekit'
File.write(shop, File.read(shop).sub(/"[\w.\-]+\.allgames"/, "\"#{bundle}.allgames\""))
project = Xcodeproj::Project.open('ios/App/App.xcodeproj')
app = project.targets.find { |t| t.name == 'App' }
tests = project.new_target(:unit_test_bundle, 'UnlockTests', :ios, '15.0', nil, :swift)
group = project.new_group('UnlockTests', '../../tests/ios')
tests.add_file_references([group.new_file('UnlockTests.swift')])
tests.add_resources([group.new_file('Unlock.storekit')])
tests.add_dependency(app)
app.build_configurations.each { |c| c.build_settings['ENABLE_TESTABILITY'] = 'YES' }
tests.build_configurations.each do |c|
  c.build_settings.merge!('PRODUCT_NAME' => 'UnlockTests', 'TEST_HOST' => '$(BUILT_PRODUCTS_DIR)/App.app/App', 'BUNDLE_LOADER' => '$(TEST_HOST)',
    'PRODUCT_BUNDLE_IDENTIFIER' => 'com.battlecrew.rainbowunicorn.tests', 'GENERATE_INFOPLIST_FILE' => 'YES',
    'SWIFT_VERSION' => '5.0', 'IPHONEOS_DEPLOYMENT_TARGET' => '15.0')
end
project.save
scheme = Xcodeproj::XCScheme.new
scheme.add_build_target(app)
scheme.add_test_target(tests)
scheme.set_launch_target(app)
scheme.save_as(project.path, 'UnlockTests', true)
