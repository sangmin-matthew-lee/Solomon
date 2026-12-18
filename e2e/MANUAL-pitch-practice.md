# Manual checks: Pitch Practice (음정 연습)

The automated tests use a generated tone as the mic. These need a real voice and real devices.

## Setup
- Open the team page (`/t/<slug>`) → **🎵 음정 연습**. Also check the small link in a shared song player.
- Use headphones/earphones unless the step says otherwise.

## Mic
- [ ] First tap on **마이크 켜기** asks for permission; the privacy and headphone lines are visible before it.
- [ ] Deny permission → a clear error, the page keeps working (reference notes still play).
- [ ] No mic (desktop without one) → "no mic" error.
- [ ] Mic off → the live panel disappears; on again works without reloading.

## Single note (단음)
- [ ] S/A/T/B start on C5 / G4 / C4 / G3; the staff shows treble, treble with 8 (tenor), bass.
- [ ] ◀ ▶ and keyboard keys change the target; keys outside the range are not offered.
- [ ] **기준음 듣기** plays the choir "aah" (first tap may take a second to load).
- [ ] Sing the note: "지금" shows the right name and octave, the needle sits near the centre, 아주 정확/좋음.
- [ ] Slide flat/sharp: the needle moves the right way; levels change at about 25 / 50 / 100 cents.
- [ ] Hold ~1 s → "통과! 평균 ±N센트". A breath (short dip) doesn't reset; a long break does.
- [ ] Sing an octave below (men on a soprano note) → "지금" shows the target's octave, no octave message, and it passes; with **옥타브까지 정확히** on, "지금" shows the real octave, "1옥타브 다름", and it does not pass.
- [ ] The reference tone itself does not pass the note (speaker, no headphones).

## 5-note scale (5음 스케일)
- [ ] 4 count-in clicks, then 도레미파솔파미레도 with the guide; the current card is lit.
- [ ] Round result: cents per note, most-off line ("미가 계속 낮아요" when 미 is sung flat on purpose).
- [ ] 반음씩 올리기: each round starts a semitone higher, stops at the top of the range with "음역 끝까지".
- [ ] 먼저 듣고 따라하기: the round plays once, then only clicks while you sing.
- [ ] 멈춤 mid-round → sound stops at once; session summary shows per-degree averages.
- [ ] **지연 측정** with Bluetooth headphones: sing "ta" with the 4 beeps; afterwards the scale judging lines up (a clean scale no longer reads every note late/flat).

## Vocal range (음역 측정)
- [ ] Mic permission denied → the error shows; 측정 시작 does not crash (allow the mic and start again).
- [ ] The chest-voice notice is visible before and during measuring; the octave toggle is hidden on this tab.
- [ ] Start note per part: S G3 · A E3 · T B2 · B E2; ◀ ▶ and the keyboard change it.
- [ ] An easy first note → "더 낮은 음도 확인하는 중" and the target goes down until a miss/skip, then rises from start + 1.
- [ ] Each note: the reference plays (toggle on), the target key is highlighted, a 0.7 s hold passes it and marks the key ✓.
- [ ] Singing the right name in the wrong octave does not pass (strict octave).
- [ ] 8 s without a pass → next note; 3 misses in a row at the top → result. 더 이상 못 올라가요 → result at once.
- [ ] Result: "당신의 음역은 X ~ Y 입니다", semitones/octaves, one-octave keyboard with stacked numbered layers + legend, full-keyboard toggle, treble/bass staves clamped ("아래쪽은 표시되지 않음"), comfortable range labelled as an estimate.
- [ ] 편했음/힘들었음 changes the comfortable range at once and survives a reload.
- [ ] 가성 포함 측정: starts above the chest high; "가성 포함 최고음" shows separately; the comfortable range does not change.
- [ ] 결과 삭제 (confirm) → gone after a reload. Private browsing: the result still shows, just not kept.
- [ ] Bluetooth headphones: the reference tone does not pass the note by itself; a late reference does not break the hold.
- [ ] Phone (iPhone Safari, Android Chrome): keyboard scrolls to the target, the table scrolls sideways, staves fit 390 px.

## Devices
- [ ] iPhone Safari: sound in silent mode, mic works, keyboard scrolls sideways, layout fits 390 px.
- [ ] Android Chrome: same.
- [ ] Without headphones: expect worse scale results (guide leaks into the mic); the notice says so.
