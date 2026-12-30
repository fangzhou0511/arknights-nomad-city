import WebKit

// Reuse the Apple clients' name, size, origin and duplicate-request checks.
extension Exports: @preconcurrency NSSharingServicePickerDelegate, NSSharingServiceDelegate {
    func save(_ target: URL) {
        guard let window = owner?.window else { return finish(error: "窗口已关闭") }
        let panel = NSSavePanel()
        panel.nameFieldStringValue = target.lastPathComponent
        panel.canCreateDirectories = true
        panel.beginSheetModal(for: window) { [self] result in
            guard result == .OK, let url = panel.url else { return finish("cancelled") }
            do {
                try Data(contentsOf: target, options: .mappedIfSafe).write(to: url, options: .atomic)
                finish("saved")
            } catch {
                let alert = NSAlert(error: error)
                alert.beginSheetModal(for: window)
                finish(error: "无法保存，请检查可用空间和目录权限")
            }
        }
    }

    func share(_ target: URL) {
        guard let owner else { return finish(error: "窗口已关闭") }
        let sheet = NSSharingServicePicker(items: [target])
        sheet.delegate = self
        picker = sheet
        let center = NSRect(x: owner.bounds.midX, y: owner.bounds.midY, width: 1, height: 1)
        sheet.show(relativeTo: center, of: owner, preferredEdge: .minY)
    }

    func sharingServicePicker(_ sender: NSSharingServicePicker, didChoose service: NSSharingService?) {
        if sender === picker && service == nil { finish("cancelled") }
    }

    func sharingServicePicker(_ sender: NSSharingServicePicker, delegateFor service: NSSharingService)
        -> NSSharingServiceDelegate? { self }

    func sharingService(_ sharingService: NSSharingService, didShareItems items: [Any]) {
        finish("shared")
    }

    func sharingService(_ sharingService: NSSharingService, didFailToShareItems items: [Any], error: Error) {
        if (error as NSError).code == NSUserCancelledError { finish("cancelled") }
        else { finish(error: "系统分享失败") }
    }
}
