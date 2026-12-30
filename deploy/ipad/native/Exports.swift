import WebKit

/// A single native operation at a time. The controller owns this handler through WebKit.
@MainActor
final class Exports: NSObject, WKScriptMessageHandlerWithReply, WKDownloadDelegate {
    #if os(macOS)
    weak var owner: WKWebView?
    var picker: NSSharingServicePicker?
    #else
    weak var owner: UIViewController?
    private weak var picker: UIDocumentPickerViewController?
    #endif
    private var file: URL?
    private var download: WKDownload?
    private var reply: ((String?, String?) -> Void)?
    private var recent: [UUID] = []

    private func reserve(_ name: String) throws -> URL {
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: false)
        let target = folder.appendingPathComponent(name)
        file = target
        return target
    }

    private var available: Bool {
        #if os(macOS)
        file == nil && owner?.window != nil && owner?.window?.attachedSheet == nil
        #else
        file == nil && owner?.view.window != nil && owner?.presentedViewController == nil
        #endif
    }

    func finish(_ status: String? = nil, error: String? = nil) {
        if let file { try? FileManager.default.removeItem(at: file.deletingLastPathComponent()) }
        file = nil
        download = nil
        picker = nil
        let respond = reply
        reply = nil
        respond?(status, error)
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage,
                               replyHandler: @escaping (Any?, String?) -> Void) {
        let origin = message.frameInfo.securityOrigin
        guard message.name == "nomadExport", message.frameInfo.isMainFrame, origin.protocol == "http",
              origin.host == LocalSite.host, origin.port == Int(LocalSite.port),
              let input = message.body as? [String: String], input.count == 4,
              let id = input["id"], let uuid = UUID(uuidString: id), !recent.contains(uuid),
              let action = input["action"], action == "save" || action == "share",
              let name = input["name"], name.utf8.count <= 200,
              name.range(of: #"^游城拓荒-(对局|反馈|换机)-[a-zA-Z0-9-]+\.json\.gz\z"#, options: .regularExpression) != nil,
              let raw = input["base64"], raw.utf8.count <= 40_000_000 else {
            return replyHandler(nil, "导出请求无效或文件超过 30 MB")
        }
        guard available else { return replyHandler(nil, "请先完成当前导出") }
        guard let data = Data(base64Encoded: raw), data.count > 18, data.starts(with: [0x1f, 0x8b, 8]) else {
            return replyHandler(nil, "压缩文件无效")
        }
        recent.append(uuid)
        if recent.count > 128 { recent.removeFirst() }
        reply = { status, error in
            if let status { replyHandler(["id": id, "status": status], nil) }
            else { replyHandler(nil, error) }
        }
        do {
            let target = try reserve(name)
            #if os(macOS)
            try data.write(to: target, options: .atomic)
            #else
            try data.write(to: target, options: [.atomic, .completeFileProtection])
            #endif
            if action == "share" { share(target) } else { save(target) }
        } catch {
            finish(error: "写入临时文件失败，请检查可用空间")
        }
    }

    // Browser-style blob downloads, e.g. a workshop file, use the same system picker.
    func download(_ download: WKDownload, decideDestinationUsing response: URLResponse,
                  suggestedFilename: String) async -> URL? {
        guard available, !suggestedFilename.hasPrefix("."), !suggestedFilename.isEmpty,
              suggestedFilename == (suggestedFilename as NSString).lastPathComponent else { return nil }
        guard let target = try? reserve(suggestedFilename) else { return nil }
        self.download = download
        return target
    }

    func downloadDidFinish(_ download: WKDownload) {
        guard download === self.download, let file else { return }
        save(file)
    }

    func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
        if download === self.download { finish() }
    }
}

#if !os(macOS)
extension Exports: UIDocumentPickerDelegate {
    private func share(_ target: URL) {
        guard let owner else { return finish(error: "界面已关闭") }
        let sheet = UIActivityViewController(activityItems: [target], applicationActivities: nil)
        sheet.popoverPresentationController?.sourceView = owner.view
        sheet.popoverPresentationController?.sourceRect = CGRect(x: owner.view.bounds.midX, y: owner.view.bounds.midY,
                                                                  width: 1, height: 1)
        sheet.completionWithItemsHandler = { [weak self] _, done, _, error in
            guard let self, file == target else { return }
            if error != nil { finish(error: "系统分享失败") }
            else { finish(done ? "shared" : "cancelled") }
        }
        owner.present(sheet, animated: true)
    }

    private func save(_ target: URL) {
        guard let owner else { return finish(error: "界面已关闭") }
        let sheet = UIDocumentPickerViewController(forExporting: [target], asCopy: true)
        picker = sheet
        sheet.delegate = self
        owner.present(sheet, animated: true)
    }

    func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) {
        if controller === picker { finish("cancelled") }
    }

    func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
        if controller === picker { finish(urls.isEmpty ? "cancelled" : "saved") }
    }
}
#endif
