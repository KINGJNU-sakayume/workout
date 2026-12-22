import Foundation
import HealthKit

struct CardioRow: Identifiable, Sendable {
    let id: UUID
    let kind: String
    let minutes: Int
    let kilometers: Double?
    let averageHeartRate: Int?
}

struct HealthReader {
    private static let kinds: [(type: HKWorkoutActivityType, name: String)] = [
        (.running, "달리기"), (.walking, "걷기"), (.cycling, "자전거"), (.rowing, "로잉"),
        (.stairClimbing, "계단 오르기"), (.stairs, "계단 오르기"),
    ]
    private static let distances: [HKQuantityTypeIdentifier] = [.distanceWalkingRunning, .distanceCycling, .distanceRowing]

    private let store = HKHealthStore()

    /// 최신순. 위 종류만 읽으므로 이 앱이 저장한 근력운동은 들어오지 않는다.
    func recentCardio(limit: Int) async throws -> [CardioRow] {
        var types: Set<HKObjectType> = [HKQuantityType.workoutType(), HKQuantityType(.heartRate)]
        Self.distances.forEach { types.insert(HKQuantityType($0)) }
        try await store.requestAuthorization(toShare: [], read: types)

        let anyKind = NSCompoundPredicate(orPredicateWithSubpredicates: Self.kinds.map {
            HKQuery.predicateForWorkouts(with: $0.type)
        })
        let workouts = try await HKSampleQueryDescriptor(
            predicates: [.workout(anyKind)], sortDescriptors: [SortDescriptor(\.startDate, order: .reverse)], limit: limit
        ).result(for: store)
        return workouts.map(row)
    }

    private func row(_ workout: HKWorkout) -> CardioRow {
        let meters = Self.distances.lazy
            .compactMap { workout.statistics(for: HKQuantityType($0))?.sumQuantity()?.doubleValue(for: .meter()) }
            .first
        let heartRate = workout.statistics(for: HKQuantityType(.heartRate))?.averageQuantity()?
            .doubleValue(for: .count().unitDivided(by: .minute()))
        return CardioRow(
            id: workout.uuid,
            kind: Self.kinds.first { $0.type == workout.workoutActivityType }?.name ?? "",
            minutes: Int((workout.duration / 60).rounded()),
            kilometers: meters.map { $0 / 1000 },
            averageHeartRate: heartRate.map { Int($0.rounded()) }
        )
    }
}
