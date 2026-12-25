#if canImport(HealthKit)
import HealthKit

/// 건강 앱의 운동 종류와 잇는다.
public extension Measure {
    init(_ activity: HKWorkoutActivityType) {
        self = switch activity {
        case .running: .run
        case .walking: .walk
        case .cycling: .cycle
        default: .strength
        }
    }

    var activity: HKWorkoutActivityType {
        switch self {
        case .strength: .traditionalStrengthTraining
        case .run: .running
        case .walk: .walking
        case .cycle: .cycling
        }
    }

    /// 지금은 모두 실내다. 야외로 재려면 여기에 장소를 넘긴다.
    func configuration(_ place: HKWorkoutSessionLocationType = .indoor) -> HKWorkoutConfiguration {
        let configuration = HKWorkoutConfiguration()
        configuration.activityType = activity
        configuration.locationType = place
        return configuration
    }
}
#endif
