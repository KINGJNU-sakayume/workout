import Foundation

/// 이름 붙은 JSON 파일 모음. 쓰다가 실패하거나 앱이 꺼져도 전에 쓴 내용은 남는다.
public struct DocumentStore: Sendable {
    public struct InvalidName: Error { public let name: String }

    private let directory: URL

    public init(directory: URL) throws {
        self.directory = directory
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    }

    /// 돌아오면 파일에 다 쓴 것이다.
    public func write(_ json: Data, to name: String) throws {
        let file = try url(name)
        try FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
        // 잠긴 화면에서도 쓸 수 있어야 한다. 폰을 켠 뒤 한 번 풀었으면 된다.
        #if os(macOS)
        try json.write(to: file, options: .atomic)
        #else
        try json.write(to: file, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
        #endif
    }

    /// 깨진 파일은 지우지 않고 옆에 남긴 뒤 뺀다.
    public func readAll() throws -> [String: Data] {
        var documents: [String: Data] = [:]
        for path in try FileManager.default.subpathsOfDirectory(atPath: directory.path) where path.hasSuffix(".json") {
            let file = directory.appending(path: path)
            let data = try Data(contentsOf: file)
            if (try? JSONSerialization.jsonObject(with: data)) != nil {
                documents[String(path.dropLast(5))] = data
            } else {
                try setAside(file)
            }
        }
        return documents
    }

    public func remove(_ name: String) throws {
        let file = try url(name)
        guard FileManager.default.fileExists(atPath: file.path) else { return }
        try FileManager.default.removeItem(at: file)
    }

    /// 내용을 쓸 수 없는 파일을 지우지 않고 옆으로 옮긴다.
    public func setAside(_ name: String) throws {
        let file = try url(name)
        guard FileManager.default.fileExists(atPath: file.path) else { return }
        try setAside(file)
    }

    private func setAside(_ file: URL) throws {
        let base = file.deletingPathExtension()
        var target = base.appendingPathExtension("broken")
        var number = 2
        while FileManager.default.fileExists(atPath: target.path) {
            target = base.appendingPathExtension("broken-\(number)")
            number += 1
        }
        try FileManager.default.moveItem(at: file, to: target)
    }

    private func url(_ name: String) throws -> URL {
        guard name.wholeMatch(of: /[a-z0-9-]+(\/[a-z0-9-]+)*/) != nil else { throw InvalidName(name: name) }
        return directory.appending(path: name + ".json")
    }
}
