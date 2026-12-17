import SwiftUI
import WebKit
import AVFoundation

@main
struct PrismApp: App {
    var body: some Scene {
        WindowGroup { Receiver() }
    }
}

struct Receiver: UIViewControllerRepresentable {
    func makeUIViewController(context: Context) -> Reader { Reader() }
    func updateUIViewController(_ uiViewController: Reader, context: Context) {}
}

final class Reader: UIViewController, WKUIDelegate, WKNavigationDelegate, WKDownloadDelegate {
    private var output: URL?
    private var download: WKDownload?

    override func viewDidLoad() {
        super.viewDidLoad()
        let config = WKWebViewConfiguration()
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []
        let web = WKWebView(frame: view.bounds, configuration: config)
        web.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        web.uiDelegate = self
        web.navigationDelegate = self
        view.addSubview(web)
        guard let file = Bundle.module.url(forResource: "index", withExtension: "html") else {
            fatalError("Run Build-iPhone.command first.")
        }
        web.loadFileURL(file, allowingReadAccessTo: file)
    }

    // Long transfers outlast auto-lock, and locking the phone stops the camera.
    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        UIApplication.shared.isIdleTimerDisabled = true
    }

    override func viewWillDisappear(_ animated: Bool) {
        super.viewWillDisappear(animated)
        UIApplication.shared.isIdleTimerDisabled = false
    }

    func webView(_ webView: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin,
                 initiatedByFrame frame: WKFrameInfo, type: WKMediaCaptureType,
                 decisionHandler: @escaping (WKPermissionDecision) -> Void) {
        guard frame.isMainFrame, webView.url?.isFileURL == true, type == .camera else {
            decisionHandler(.deny)
            return
        }
        AVCaptureDevice.requestAccess(for: .video) { granted in
            DispatchQueue.main.async { decisionHandler(granted ? .grant : .deny) }
        }
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        if action.shouldPerformDownload && action.request.url?.scheme == "blob" && download == nil {
            decisionHandler(.download)
        } else {
            decisionHandler(action.request.url?.isFileURL == true ? .allow : .cancel)
        }
    }

    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction,
                 didBecome download: WKDownload) {
        self.download = download
        download.delegate = self
    }

    func download(_ download: WKDownload, decideDestinationUsing response: URLResponse,
                  suggestedFilename: String, completionHandler: @escaping (URL?) -> Void) {
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        do {
            try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
            let name = (suggestedFilename as NSString).lastPathComponent
            let safe = name.isEmpty || name.hasPrefix(".") || name.contains("/") ? "received.bin" : name
            output = dir.appendingPathComponent(safe)
            completionHandler(output)
        } catch { completionHandler(nil); self.download = nil }
    }

    func downloadDidFinish(_ download: WKDownload) {
        self.download = nil
        guard let file = output else { return }
        let share = UIActivityViewController(activityItems: [file], applicationActivities: nil)
        share.popoverPresentationController?.sourceView = view
        share.popoverPresentationController?.sourceRect = CGRect(x: view.bounds.midX, y: view.bounds.midY, width: 1, height: 1)
        share.completionWithItemsHandler = { _,_,_,_ in
            try? FileManager.default.removeItem(at: file.deletingLastPathComponent())
        }
        present(share, animated: true)
    }

    func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
        self.download = nil
        let alert = UIAlertController(title: "Save failed", message: error.localizedDescription, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "OK", style: .default))
        present(alert, animated: true)
    }
}
