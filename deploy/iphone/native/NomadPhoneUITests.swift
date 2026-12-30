import XCTest

final class NomadPhoneUITests: XCTestCase {
    @MainActor
    func testPractice() {
        continueAfterFailure = false
        let app = XCUIApplication()
        XCUIDevice.shared.orientation = .landscapeLeft
        app.launch()
        func capture(_ name: String) {
            let item = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
            item.name = name
            item.lifetime = .keepAlways
            add(item)
        }
        let practice = app.buttons.matching(NSPredicate(format: "label CONTAINS %@", "实操演习")).firstMatch
        XCTAssertTrue(practice.waitForExistence(timeout: 35))
        XCTAssertGreaterThan(app.frame.width, app.frame.height)
        capture("home")
        practice.tap()
        let drills = app.switches["专项练习"]
        XCTAssertTrue(drills.waitForExistence(timeout: 20))
        drills.tap()
        let retry = app.buttons["重练本课"]
        XCTAssertTrue(retry.waitForExistence(timeout: 8))
        retry.tap()
        let hand = app.buttons.matching(NSPredicate(format: "label CONTAINS %@", "角色手牌")).firstMatch
        XCTAssertTrue(hand.waitForExistence(timeout: 20))
        capture("table")
        hand.tap()
        let card = app.switches.matching(NSPredicate(format: "label BEGINSWITH %@", "选择角色")).firstMatch
        XCTAssertTrue(card.waitForExistence(timeout: 10))
        XCTAssertTrue(card.isHittable)
        capture("cards")
    }
}
