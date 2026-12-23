import Photos
import UIKit

@MainActor
enum Sharing {
    static func share(_ png: Data, from view: UIView) {
        guard let image = UIImage(data: png), let screen = view.window?.rootViewController, screen.presentedViewController == nil else { return }
        screen.present(UIActivityViewController(activityItems: [image], applicationActivities: nil), animated: true)
    }

    /// 사진 권한이 꺼져 있으면 거짓이다.
    static func saveToPhotos(_ png: Data) async throws -> Bool {
        let status = await PHPhotoLibrary.requestAuthorization(for: .addOnly)
        guard status == .authorized || status == .limited else { return false }
        try await add(png)
        return true
    }

    nonisolated private static func add(_ png: Data) async throws {
        try await PHPhotoLibrary.shared().performChanges {
            PHAssetCreationRequest.forAsset().addResource(with: .photo, data: png, options: nil)
        }
    }
}
