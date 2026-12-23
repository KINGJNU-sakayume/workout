import Foundation
import Testing
@testable import WorkoutCore

private var seoul: Calendar {
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = TimeZone(identifier: "Asia/Seoul")!
    return calendar
}
private func at(_ day: Int, _ hour: Int, _ minute: Int = 0) -> Date {
    seoul.date(from: DateComponents(year: 2027, month: 3, day: day, hour: hour, minute: minute))!
}

@Test func 만료_전날_저녁과_당일_아침에_알린다() {
    let reminders = renewalReminders(expires: at(10, 19, 8), now: at(3, 19), calendar: seoul)
    #expect(reminders == [
        .init(at: at(9, 20), body: "workout 앱이 내일 19:08에 만료돼요. 맥에서 다시 설치하세요."),
        .init(at: at(10, 9), body: "workout 앱이 오늘 19:08에 만료돼요. 맥에서 다시 설치하세요."),
    ])
}

@Test func 이미_지난_알림과_만료된_뒤의_알림은_건너뛴다() {
    #expect(renewalReminders(expires: at(10, 19), now: at(9, 21), calendar: seoul).map(\.at) == [at(10, 9)])
    #expect(renewalReminders(expires: at(10, 8, 30), now: at(3, 8), calendar: seoul).map(\.at) == [at(9, 20)])
    #expect(renewalReminders(expires: at(10, 19), now: at(11, 0), calendar: seoul).isEmpty)
}

@Test func 서명된_자료_속의_만료_시각을_읽는다() {
    let plist = """
    <?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict>
    <key>ExpirationDate</key><date>2027-03-10T10:08:00Z</date></dict></plist>
    """
    let data = Data([0x30, 0x82, 0xFF, 0x00]) + Data(plist.utf8) + Data([0x00, 0xFE])
    #expect(profileExpiration(data) == at(10, 19, 8))
}

@Test func 만료_시각을_읽을_수_없으면_없다고_한다() {
    #expect(profileExpiration(Data()) == nil)
    #expect(profileExpiration(Data("<?xml 깨진 것 </plist>".utf8)) == nil)
    #expect(profileExpiration(Data("<?xml version=\"1.0\"?><plist version=\"1.0\"><dict/></plist>".utf8)) == nil)
}
