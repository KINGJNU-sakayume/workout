# workout

클로드가 짠 운동 계획을 아이폰과 애플워치에서 실행하는 개인용 앱.

## 만들기 전에 읽을 것

- 동작: `docs/superpowers/specs/2026-12-22-workout-design.md`
- Life Hub 연동(기록 올리기, 계획 받기, 로그인): `docs/superpowers/specs/2026-12-23-life-hub-design.md`. 이 부분은 이 문서가 최신이다
- 따로 하는 유산소, 구간 러닝과 목표, 멈춤, 워치 측정, 야외 러닝 대비: `docs/design/DESIGN-ADDED-5.md`. 다른 문서와 다르면 이 문서가 최신이다
- 세트 추가와 빼기, 바로 시작과 3초, 일요일 시작 달력, 워치 대기 화면, 두 기기에 함께 설치: `docs/design/DESIGN-ADDED-4.md`. 그다음으로 최신이다
- 색, 세트 숫자 이어 바꾸기, 쉬는 중에 고치기, 버티는 운동, 결과 이미지: `docs/design/DESIGN-ADDED-3.md`. 그다음으로 최신이다
- 유산소, 러닝 날, 앱 갱신 알림: `docs/design/DESIGN-CARDIO.md`. 그다음으로 최신이다
- 순서에 추가, 짧은 글 쓰기, 새 운동, 무게가 빈 운동, 러닝을 마친 날: `docs/design/DESIGN-ADDED-2.md`. 그다음으로 최신이다
- 오늘, 달력, 루틴, 설정, 순서 규칙, 데이터: `docs/design/DESIGN-ROUTINES.md`
- 운동 중 추가 화면, 설정, 워치: `docs/design/DESIGN-ADDED.md`
- 화면 기준: `docs/design/DESIGN.md`와 `docs/design/screens/`의 그림
- 할 일: `docs/superpowers/plans/`에서 지금 단계의 계획

## 화면 규칙

- 화면은 원진이 승인한 디자인이다. 색, 크기, 배치, 문구를 새로 정하지 않는다.
- 화면을 만들거나 고치면 실행 화면을 캡처해 `docs/design/screens/`의 그림과 나란히 놓고 비교한다. 다른 점을 고친 뒤 끝났다고 말한다.
- 디자인에 없는 화면이나 상태가 필요하면 만들기 전에 원진에게 묻는다.
- `docs/design/mockups/*.dc.html`은 정확한 값을 확인하는 원본이다. 앱 코드로 복사하지 않는다.
- 어긋나면 `DESIGN-ADDED-5.md`, `DESIGN-ADDED-4.md`, `DESIGN-ADDED-3.md`, `DESIGN-CARDIO.md`, `DESIGN-ADDED-2.md`, `DESIGN-ROUTINES.md`, `DESIGN-ADDED.md`, 나머지 순서로 따른다. 나머지끼리는 동작은 설계 문서가, 모양은 `DESIGN.md`가 기준이고, 그래도 어긋나면 묻는다.
- 알약, 칩, 상자를 새로 더하지 않는다.

## 지킬 것

- 나누는 방식과 운동 구성은 앱의 데이터로만 바꾼다. 앱 안에서 고치거나, 원진이 승인한 클로드의 계획으로 바뀐다. 루틴 이름을 코드에 고정값, 열거형, 조건문으로 쓰지 않고 `id`로 연결한다.
- 공개 저장소다. 실제 운동 기록, 심박수, 로그인 정보, 토큰을 커밋하지 않는다. 테스트에는 지어낸 숫자만 쓴다.
- 체크한 세트와 저장한 메모는 어떤 경우에도 사라지지 않아야 한다.
- 메모는 공유 이미지에 넣지 않는다.
- 원진에게 보고할 때는 한국어로, 약어는 처음 한 번 풀어서 쓴다.
