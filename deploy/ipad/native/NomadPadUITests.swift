import XCTest
import UIKit

final class NomadPadUITests: XCTestCase {
    @MainActor
    func testExportCancellations() {
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launchArguments = ["--ip08-export", "-AppleLanguages", "(en)"]
        app.launch()
        let cancel = app.buttons.matching(NSPredicate(format: "label IN %@", ["Cancel", "Close", "取消", "关闭"])).firstMatch
        XCTAssertTrue(cancel.waitForExistence(timeout: 25))
        cancel.tap()
        let share = app.buttons["Test sharing"]
        XCTAssertTrue(share.waitForExistence(timeout: 15))
        share.tap()
        // Tapping the dimmed backdrop dismisses an iPad popover without choosing a recipient.
        let activity = app.otherElements["ActivityListView"]
        XCTAssertTrue(activity.waitForExistence(timeout: 10))
        app.coordinate(withNormalizedOffset: CGVector(dx: 0.05, dy: 0.1)).tap()
        XCTAssertTrue(app.staticTexts["Cancelled twice"].firstMatch.waitForExistence(timeout: 15))
    }

    #if targetEnvironment(simulator) && PRO_SIMULATOR_TEST
    /// Dedicated Pro build only. All gestures use the visible game's accessibility tree.
    @MainActor
    func testProLandscapePractice() throws {
        try XCTSkipUnless((Bundle.main.bundleIdentifier ?? "").contains(".preview.pro."),
                          "请通过 deploy/ipad/tests/pro-simulator.sh 运行独立练习容器")
        let app = XCUIApplication()
        let device = XCUIDevice.shared
        var finished = false

        func capture(_ label: String) {
            // XCTest encodes landscape screenshots as portrait pixels with an EXIF rotation.
            // Render in display orientation so every PNG viewer sees the same full screenshot.
            let image = XCUIScreen.main.screenshot().image
            let format = UIGraphicsImageRendererFormat()
            format.scale = image.scale
            let renderer = UIGraphicsImageRenderer(size: image.size, format: format)
            let png = renderer.pngData { _ in image.draw(at: .zero) }
            let attachment = XCTAttachment(data: png, uniformTypeIdentifier: "public.png")
            attachment.name = "pro-" + label + ".png"
            attachment.lifetime = .keepAlways
            add(attachment)
        }

        func button(_ title: String, timeout: TimeInterval = 15) throws -> XCUIElement {
            let target = app.buttons.matching(NSPredicate(format: "label CONTAINS %@", title)).firstMatch
            guard target.waitForExistence(timeout: timeout) else {
                throw NSError(domain: "NomadPadUITests", code: 1,
                              userInfo: [NSLocalizedDescriptionKey: "找不到按钮「" + title + "」"])
            }
            return target
        }

        func checkPracticeLayout(_ drills: XCUIElement) {
            // Measure points in the current landscape window. This fixture is the two-player
            // practice with one coach and six offers, not the four-player online table.
            let bounds = app.frame
            let offers = app.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", "查看待建设施"))
            XCTAssertTrue(offers.firstMatch.waitForExistence(timeout: 10))
            let cards = offers.allElementsBoundByIndex
            print("Pro practice window \(bounds), drills \(drills.frame), offers \(cards.count)")
            XCTAssertLessThan(drills.frame.midX, bounds.minX + bounds.width * 0.25)
            XCTAssertTrue(drills.isHittable)
            XCTAssertEqual(cards.count, 6)
            for (index, card) in cards.enumerated() {
                let rect = card.frame
                print("Pro practice offer \(index + 1) \(rect)")
                XCTAssertTrue(bounds.contains(rect))
                XCTAssertGreaterThan(rect.midX, bounds.minX + bounds.width * 0.75)
                XCTAssertGreaterThan(rect.midY, bounds.midY)
                XCTAssertGreaterThanOrEqual(rect.width, 44)
                XCTAssertGreaterThanOrEqual(rect.height, 44)
                XCTAssertTrue(card.isHittable)
            }
        }

        func checkFoldedHand() throws -> CGFloat {
            // The deal changes between practices. Check the exposed edges, independent of
            // card names and accessibility order. WebKit may include the clipped lower part.
            let roles = app.switches.matching(NSPredicate(
                format: "label BEGINSWITH %@ OR label BEGINSWITH %@", "查看角色", "选择角色"
            ))
            let frames = roles.allElementsBoundByIndex.map { $0.frame }.sorted { $0.midX < $1.midX }
            print("Pro practice folded hand \(frames)")
            XCTAssertEqual(frames.count, 5)
            let top = try XCTUnwrap(frames.first).minY
            let bounds = app.frame
            XCTAssertGreaterThan(top, bounds.minY + bounds.height * 0.75)
            for frame in frames {
                XCTAssertEqual(frame.minY, top, accuracy: 3)
                XCTAssertGreaterThanOrEqual(frame.intersection(bounds).height, 44)
                XCTAssertGreaterThanOrEqual(frame.minX, bounds.minX)
                XCTAssertLessThanOrEqual(frame.maxX, bounds.maxX)
            }
            for (left, right) in zip(frames, frames.dropFirst()) {
                XCTAssertGreaterThanOrEqual(right.midX - left.midX, 44)
            }
            return top
        }

        defer {
            if !finished { capture("failure") }
            app.terminate()
        }
        device.orientation = .landscapeLeft
        app.launch()
        let practice = try button("实操演习", timeout: 40)
        XCTAssertGreaterThan(app.frame.width, app.frame.height)
        capture("home")
        practice.tap()
        // WebKit exposes aria-pressed buttons as AX switches.
        let drills = app.switches["专项练习"]
        XCTAssertTrue(drills.waitForExistence(timeout: 15))
        // Re-enter the same wide board even on a rerun after finishing a drill.
        app.switches["完整实战"].tap()
        // Let the opening curtain and round banner finish before recording the table.
        Thread.sleep(forTimeInterval: 2.0)
        capture("board")
        checkPracticeLayout(drills)
        let foldedTop = try checkFoldedHand()
        // These titles reflect the media playing/pause events in WebKit.
        // The Chrome test also checks the exact track and advancing media clock.
        let play = app.buttons["播放棋桌音乐"]
        let pause = app.buttons["暂停棋桌音乐"]
        if !pause.exists && play.exists { play.tap() }
        XCTAssertTrue(pause.waitForExistence(timeout: 10))
        pause.tap()
        XCTAssertTrue(play.waitForExistence(timeout: 5))
        play.tap()
        XCTAssertTrue(pause.waitForExistence(timeout: 10))
        try button("棋桌下一首").tap()
        XCTAssertTrue(app.staticTexts["正在播放"].waitForExistence(timeout: 10))
        capture("music")
        print("Pro practice music pause, play and next")

        drills.tap()
        try button("重练本课").tap()
        let cards = app.switches.matching(NSPredicate(format: "label BEGINSWITH %@", "选择角色"))
        XCTAssertTrue(cards.firstMatch.waitForExistence(timeout: 12))
        let role = try XCTUnwrap(cards.allElementsBoundByIndex.last)
        if role.frame.minY >= foldedTop - 12 {
            try button("角色手牌").tap()
        }
        Thread.sleep(forTimeInterval: 0.8)
        XCTAssertLessThan(role.frame.minY, foldedTop - 12)
        capture("hand")
        role.tap()
        let confirm = try button("确认盖放")
        XCTAssertTrue(confirm.isEnabled)
        capture("selected")
        confirm.tap()
        _ = try button("下一课")
        capture("completed")
        try button("退出练习").tap()
        _ = try button("实操演习")
        capture("exit")
        finished = true
    }
    #endif
}
