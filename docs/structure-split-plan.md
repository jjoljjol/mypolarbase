# MyPolarBase `index.html` 구조 분리 설계안 (검토 리포트)

- **상태**: 설계·검토만 수행 — **이번 PR에서는 코드 분리를 하지 않음** (`index.html` 1개 파일 그대로 유지, 변경은 자판기 패널 CSS + 음성 blob 수명주기 + `sw.js` 캐시 v46 뿐).
- **측정 기준**: `jjoljjol/mypolarbase` `origin/main` `eda8afc`(SW v45)에서 분기한 `fix/vending-blob-review` 브랜치의 `index.html` **9,949줄 / 602,697 bytes**
  (`eda8afc` 시점 9,867줄 → 이번 PR에서 자판기 CSS +22줄, 음성 blob 수명주기 +60줄).
- 아래 줄 번호는 모두 **이 브랜치의 `index.html` 기준**이며, `eda8afc`와의 차이는 부록에 적었다.

---

## 1. 한눈에

| 구획 | 줄 범위 | 줄 수 | 비중 |
|---|---:|---:|---:|
| `<head>` (meta·CSP·JSON-LD·OG) | 1–50 | 50 | 0.5% |
| `<style>` — 전체 CSS | 51–968 | 918 | 9.2% |
| ├ base (모든 스킨 공용) | 51–555 | 505 | — |
| ├ `html[data-skin="pixel"]` | 556–665 | 110 | — |
| ├ `html[data-skin="watercolor"]` | 666–824 | 159 | — |
| └ `html[data-skin="fjord_cozy"]` | 825–967 | 143 | — |
| `<body>` HTML (SVG 스프라이트 + 패널 + 팝업) | 970–1262 | 293 | 2.9% |
| `<script>` — 전체 JS | 1263–9947 | 8,685 | 87.3% |
| ├ CONFIG·상수·I18N·helpers·state | 1267–1541 | 279 | — |
| ├ SKINS 레지스트리 + 미리보기 + 팝오버 | 1542–1989 | 448 | — |
| ├ AUDIO (Web Audio 합성) | 1990–2218 | 229 | — |
| ├ SCENE 코어 + classic 렌더러 | 2219–3591 | 1,373 | — |
| ├ PIXEL SKIN 베이스 모자이크 | 3592–4110 | 519 | — |
| ├ PIXEL FINE SUB-TILE 레이어 | 4111–5304 | 1,194 | — |
| ├ WATERCOLOR SKIN | 5305–6639 | 1,335 | — |
| ├ FJORD_COZY SKIN | 6640–8174 | 1,535 | — |
| ├ draw()/frame()/init()/SCENE 공개 API·`_test` | 8175–8321 | 147 | — |
| ├ UI 렌더 (배지·일지·타이머·사운드) | 8322–8650 | 329 | — |
| ├ 자판기·컵 팝오버·3분 타이머·먹는 장면 | 8651–9146 | 496 | — |
| ├ Events (패널 열기/닫기, 전역 클릭·키) | 9147–9398 | 252 | — |
| └ Init (무전기·오늘의 남극·딥링크·인트로·방문 카운터·SW 등록) | 9399–9947 | 549 | — |

**스킨 4종이 차지하는 양**
- CSS: 스킨 전용 3블록 412줄 = 전체 CSS의 **44.9%** (`classic`은 base 안에 직접 구현).
- JS: 피엑셀 1,713 + 수채화 1,335 + 피오르드 1,535 = **4,583줄 = 전체 JS의 52.8%**, 여기에 `drawSkinPreview()`(1611–1900, 290줄)의 스킨별 미리보기 그림이 별도로 있음.
- 즉 "스킨 하나 추가할 때마다 `index.html`에 CSS 110~160줄 + JS 500~1,535줄 + 미리보기 40~80줄이 한 파일에 섞여 들어가는" 구조다.

---

## 2. 실측 구조

### 2.1 `<head>` + `<style>` (1–968)

- 1–31: charset, **CSP `<meta>`(3행)**, referrer policy(4행), viewport, title/description, manifest/icon, OG/Twitter.
- 32–50: `<script type="application/ld+json">` (WebApplication·FAQ 구조화 데이터).
- 51–968: `<style>` 하나에 전부.
  - 51–176: 리셋·`:root` 토큰·레이아웃·topbar·rail·dock.
  - 177–389: 시트(패널) 공통 — `.panel`, `.sheet-head`, `.panel-body`, `.scroll-hint`, `.seg`, `.btn*`, `.ch`, `.timer`, `.journal`, **자판기(`#panel-menu`, `.menu-*`, `.rent-*`)** ← 이번 PR의 데스크톱 자판기 규칙(381–387)이 여기.
  - 390–529: `.pop`(컵 팝오버·스킨 팝오버), `.taste`, 모바일 미디어쿼리(`@media (max-width:760px)`, 430–520), `@media (max-width:370px)`, `prefers-reduced-motion`.
  - 531–555: **SKIN SWITCHER (base)** `.rail button[aria-expanded]`, `.skin-pop`, `.skin-opt…`.
  - 556–665: **pixel** — `html[data-skin="pixel"]` 토큰·panel·pop·skin-opt 등 90개 셀렉터.
  - 666–824: **watercolor** — 111개 셀렉터.
  - 825–967: **fjord_cozy** — 109개 셀렉터.

> 관찰: 스킨 CSS는 세 블록(556–967) 안에 **모두 들어 있지 않고**, base 영역에도 `html[data-skin="pixel"] .sheet-close` 같은 스킨 셀렉터가 섞여 있다(예: 601–602, 729–731, 874–876). 실제로 base `51–555` 안에 'SKIN SWITCHER (base)' 531–555가 있고, 각 스킨 블록은 데이터-속성 선택자만으로 자기 완결적이다(3스킨 모두 첫 등장/마지막 등장 줄이 각 블록 안에 있음: pixel 557–664, watercolor 667–823, fjord_cozy 826–964).

### 2.2 `<body>` HTML (970–1262)

| 요소 | 줄 | 비고 |
|---|---|---|
| SVG `<symbol>` 스프라이트 20개 (i-play…i-skin) | 971–991 | `<use href="#i-...">`로 참조 |
| `#app` → `.view#view` (canvas#scene, `.frame`, topbar, `#cupHotspot`) | 993–1020 | |
| `main.console#console` 안의 **패널 6개** | 1022–1155 | |
| ├ `#panel-menu` (자판기) | 1024–1030 | `#menuList`·`#rentCard`·`#orderNote` (내용은 JS가 채움) |
| ├ `#radioPanel` (무전기 CH 8) | 1033–1049 | `#radioLog`, `#lastVoiceBtn`, `#voiceBtn` … |
| ├ `#panel-env` | 1051–1075 | |
| ├ `#panel-sound` | 1077–1102 | |
| ├ `#timerPanel` | 1104–1133 | |
| └ `#panel-journal` | 1136–1154 | |
| `nav.rail#rail` (스킨·자판기(모바일)·날씨·사운드·타이머·일지) | 1156–1163 | |
| `nav.dock#dock` (자판기·남극라면·핫바·핫초코·무전기·랜트) | 1164–1179 | |
| `#srLive` | 1181 | |
| `#cupPop`, `#skinPop`, `#taste`, `#intro`, `#orderConfirm` | 1183–1262 | 컵 팝오버·스킨 선택·먹는 장면·첫 방문 카드·주문 확인 모달 |

참고: 패널 6개의 **첫 자식 `<h2>`/내용은 JS(9150–9166)가 런타임에 `.sheet-head`·`.panel-body`·`.scroll-hint`를 끼워 재구성**한다. HTML에는 시트 헤더가 없다(구조 분리 시 이 런타임 래핑 동작을 기억).

### 2.3 `<script>` (1263–9947) — 단일 IIFE

1263 `<script>` → 1264 `(function () {` → 1265 `'use strict';` → … → 9946 `})();` → 9947 `</script>`.
**전체 JS가 하나의 클로저 스코프**다. 최상위(들여쓰기 2) 함수 86개, 전체 함수 선언(중첩 포함) 300+. 섹션 배너(`/* ==== */`) 12개가 사실상의 모듈 경계다.

| # | 배너(시작 줄) | 범위 | 함수 수 | 역할 |
|---|---|---:|---:|---|
| 1 | CONFIG (1267) | 1267–1541 | 2 | `CONFIG`(1267–1292: PayPal·가격·`verifyApi`·`rentEnabled`), `K`·`J_PREFIX`·`CHANNEL_NAMES`·`PRESETS`·`WEATHER_CFG`·`MOOD_TEMP`·`MOOD_LIST`·`SOUND_*`(1294–1325), `I18N`(1327–1478, ko/en), `$`·`store`·`dayKey`·`clamp`·`initialLang`·`doneRec`·`state`(1480–1541) |
| 2 | SKINS (1542) | 1542–1989 | 17 | `SKIN_LIST`(1551), `skinById`·`applySkin`(1577), **`drawSkinPreview`(1611–1900)**, `renderSkinList`(1901), 팝오버 open/close/position(1937–1975), `T()`(1980) |
| 3 | AUDIO (1990) | 1990–2218 | 20 | Web Audio 합성 IIFE(바람·난로·라디오·크래클·비콘·먹는 소리), 공개 API `setChannel`·`ensure`·`tasteSet`·`supported`·`ctxState` |
| 4 | SCENE (2219) | 2219–8321 | — | 아래 2.4 |
| 5 | UI (8322) | 8322–8650 | 26 | `bumpLive`, `antarcticTime`, `renderEnvButtons`, `renderBadges`, `applyLiveWeather`·`fetchLiveWeather`, `renderMoods`, 일지 렌더/저장, `updateSoundUI`, 타이머 렌더/틱, `fmtPrice`·`orderUrlFor`·`isTenant`·`becomeTenant` |
| 6 | VENDING (8651) | 8651–9146 | 41 | `renderRentButton`·`showRentFallback`·`initRentButton`, `renderMenu`(8748), `renderOrderNote`, `openPayPalPopup`, `handleOrderClick`, `renderPop`/`openPop`/`closePop`/`positionHotspot`, 3분 타이머(`bowl*`), `setCup`, `?bowl=` 딥링크 파라미터(`bowlParamValue`…), `renderTaste`/`setTaste`/`openTaste`/`closeTaste`, `applyI18n`(9115) |
| 7 | Events (9147) | 9147–9398 | 3 | 패널 래핑(9150–9166), `updateScrollHint`(9168), `closePanels`/`openPanel`(9173/9177), 각 컨트롤 리스너, `resize`·`orientationchange`, `#orderConfirmYes`(주문 의도 `orderIntent` 기록 + `CONFIG.verifyApi` 분기), `data-*` 위임 클릭, Esc |
| 8 | Init (9399) | 9399–9947 | 23 | `window.__mpbTest`·`__mpbAudio`·`__mpbApp`(9403–9420), **`initRadio` IIFE(9428–9750)**, `initDailyFactAndAurora`(9753–9810: NOAA Kp fetch), `SCENE_LINKS`·캔버스 클릭·포인터(9792–9810), `initVerifiedReturn`(9812–9855), `initDeepLink`(9857–9874), `initIntro`(9876–9896), `countVisit`(9898–9922), `emperorClock`(9924–9940), `serviceWorker.register('./sw.js', { updateViaCache: 'none' })`(9941–9946) |

### 2.4 `SCENE` IIFE (2219–8321, 6,103줄) 내부

| 블록 | 범위 | 함수 수 | 메모 |
|---|---|---:|---|
| 코어 상태·지오메트리·날씨·펭귄 시뮬레이션 + **classic 렌더러** | 2219–3591 | 58 | `CFG`(2246, 무드별 팔레트), `resize`(2326), `drawStars/drawAurora/drawDawn/drawSun/drawRidge/drawSea/drawShelf/drawOutpost/drawPenguin/drawRamenCup/drawMug/drawHotbar/drawSillAndCup`…, 시뮬 변수(`penguins`, `fish`, `ripples`, `mood`, `weather`, `cupType`, `tasteItem`…) |
| PIXEL SKIN (그리드 모자이크) | 3592–4110 | 13 | `SKIN_PAL`(3601), `pxBuildGrout`·`pxBuildCaches`(3784), `pxAurora`, `pxStars`, `pxSea`, `pxOutpost`, `pxShelfFx`, `pxWeather`, `pxBlizzardVeil`, `pxLabels` … |
| PIXEL FINE SUB-TILE (1/2 타일 레이어) | 4111–5304 | 28 | `fRect`(4122), `fxFloes`·`fxVessel`·`fxFloe`·`fxPenguin`·`fxSwimPenguin`·`fxFlyingPenguin`·`fxCupScene`·`fxSnow`·`fxBlizzard`…, `drawPixel`(5231) |
| WATERCOLOR SKIN | 5305–6639 | 35 | `WC_MOOD`(5324), `wcSprite`(5403), `wcBuildBg`(5480), `wcBuildPaper`(5652), `wcAurora`·`wcSeaShimmer`·`wcVessel`·`wcPenguin`·`wcRamenCup`·`wcSill`…, `drawWatercolor`(6598) |
| FJORD_COZY SKIN | 6640–8174 | 51 | `FJ_MOOD`(6665), `FJ` 상태, `fjBuildLayout`(6760), `fjEnsure`(6822), `fjInitPenguins`(6883), `fjUpdate`(7081), `fjDrawSky/Aurora/Ridges/Sea/Bergs/Vessel2/Station/…`, `fjDraw`(8149) — **모든 식별자가 `fj`/`FJ` 접두사**로 자기 영역화되어 있음 |
| 디스패처 + 프레임 + 공개 API | 8175–8321 | 3 | `draw()`(8175: `skinMode` 3분기 후 classic 폴백), `frame()`(8208), `init()`(8226), `return { init, resize, setSkin(8237), getSkin, pixelInfo, wcInfo, fjordInfo, setWeather, setAuroraKp, setMood, setCup, setTaste, setServe, setParty, setPet, setBoil, linkAt, cupBox, _test(8276) }` |

`SCENE`는 이미 **공개 API 경계가 깨끗하다**(UI·이벤트·테스트 훅은 모두 `SCENE.xxx()`만 호출). 반면 스킨 렌더러 3종은 SCENE 클로저의 변수(`ctx`, `W`, `H`, `DPR`, `mood`, `weather`, `penguins`, `fish`, `ripples`, `t`, 각종 캔버스 버퍼 등)를 **직접 참조**한다 — 파일만 쪼개면 이 참조가 깨지므로 이게 분리의 핵심 난점이다.

---

## 3. 분리 후보 파일 맵 (목표 구조)

```
index.html              # head(meta/CSP/JSON-LD) + <link> + body 마크업 + <script src> 목록만 (~1,000줄 이하)
css/base.css            # 51–555  (505줄)
css/skin-pixel.css      # 556–665 (110줄)
css/skin-watercolor.css # 666–824 (159줄)
css/skin-fjord-cozy.css # 825–967 (143줄)
js/config.js            # CONFIG·K·I18N·상수·helpers·state   (1267–1541, 279줄)
js/audio.js             # AUDIO                                (1990–2218, 229줄)
js/skins.js             # SKIN_LIST·applySkin·drawSkinPreview·renderSkinList·팝오버 (1542–1989, 448줄)
js/scene-core.js        # SCENE 코어 + classic 렌더러 + draw/frame/init/API (2219–3591 + 8175–8321, 1,520줄)
js/scene/pixel.js       # 3592–5304 (1,713줄)
js/scene/watercolor.js  # 5305–6639 (1,335줄)
js/scene/fjord-cozy.js  # 6640–8174 (1,535줄)
js/ui.js                # 8322–8650 (329줄)
js/vending.js           # 8651–9146 (496줄)
js/events.js            # 9147–9398 (252줄)
js/radio.js             # initRadio 9428–9750 (~320줄)
js/boot.js              # 9753–9947 (딥링크·인트로·카운터·SW 등록, ~195줄)
```

---

## 4. 단계별 분리 계획 (최소 위험 순, 한 단계 = 별도 PR)

### Stage 0 — 이번 PR (완료, 코드 분리 없음)
- `docs/structure-split-plan.md`(이 문서)만 추가. `index.html` 구조·스킨 렌더러·CSP·mqtt·도배 방어 무변경.
- `sw.js` `CACHE`만 `mypolarbase-v46`으로 올림(자판기 CSS·blob 수정이 들어갔으므로). `SHELL` 목록은 그대로.

### Stage 1 — CSS 스킨 3종만 파일로 분리 (권장 첫 단계, 위험 낮음)
- 작업: `<style>`에서 556–665 / 666–824 / 825–967 세 블록을 그대로 잘라 `css/skin-pixel.css`·`css/skin-watercolor.css`·`css/skin-fjord-cozy.css`로 저장. `<head>`의 `<style>` **뒤에** 아래 3줄 추가(순서 중요: base가 먼저, 스킨이 나중 → 현재 cascade 순서와 동일).
  ```html
  <link rel="stylesheet" href="./css/skin-pixel.css">
  <link rel="stylesheet" href="./css/skin-watercolor.css">
  <link rel="stylesheet" href="./css/skin-fjord-cozy.css">
  ```
  (`<link>`는 렌더 블로킹이라 FOUC 없음. JS·HTML 무변경.)
- `sw.js`: `SHELL`에 `'./css/skin-pixel.css'`, `'./css/skin-watercolor.css'`, `'./css/skin-fjord-cozy.css'` 추가 + `CACHE` → `mypolarbase-v47`.
- CSP: `style-src 'self' 'unsafe-inline'` 이므로 **CSP 변경 불필요**(same-origin CSS 허용됨).
- 위험: 낮음. 셀렉터 오타·잘림 실수만 조심(분리 전/후 CSS 파일을 이어붙이면 원문과 바이트 동일해야 함).
- 검증: 4스킨 × 무드 5종 × 날씨 2종 스크린샷 픽셀 비교(차이 0), `caches.keys()` == `['mypolarbase-v47']`, SHELL 10개 전부 HTTP 200.
- (선택) 같은 PR에서 `css/base.css`까지 빼면 `index.html`에서 `<style>` 918줄이 사라짐 — 이건 Stage 1b로 따로 하는 게 안전(위 diff 검증이 더 쉬움).

### Stage 2 — 스킨 미리보기(`drawSkinPreview`) + 레지스트리 분리 (위험 낮음~중간)
- `drawSkinPreview(cv2, id)`(1611–1900, 290줄)는 인자(`cv2`, `id`)만으로 동작하는 순수 캔버스 그리기라 클로저 결합이 거의 없다. `SKIN_LIST`·`skinById`·`skinLabel/Desc/Badge`(1551–1610)도 `state.lang`과 `T()`만 의존.
- 제안: `js/skins.js`로 `SKIN_LIST`·`drawSkinPreview`·`renderSkinList`·팝오버를 옮기고 `window.MPB.skins = { list, byId, drawPreview, renderList, openPop, closePop }` 노출. index.html의 `applySkin`(1577–1590)은 `SCENE.setSkin`·`documentElement.dataset.skin`·`localStorage`를 다루므로 남기거나 함께 옮기되 `MPB.state`·`MPB.store`를 명시적으로 받게 함.
- 주의: `applySkin`은 `skinState`, `state.lang`, `store`, `SCENE`, `syncSkinBtn`, `renderSkinList`를 호출 → 호출 방향을 정리(누가 누구를 호출하는지)하고 옮겨야 한다.
- 새 스킨 추가 시 손대는 곳(현재): `SKIN_LIST` 항목(1551–1558), `css` 스킨 블록, `SCENE` 렌더러, `drawSkinPreview` 분기, `SCENE.setSkin`의 `next` 허용 목록(8238), `draw()` 분기(8176–8178), `frame()` 분기(8213), `imageSmoothingEnabled` 목록(8242), `linkAt`(8265), `SCENE_LINKS`(9792) — 이 목록을 **스킨 매니페스트 1개 객체**로 모으는 것이 Stage 2의 목표.

### Stage 3 — 스킨 렌더러 3종 분리 (위험 높음, 스킨 추가 필요해질 때)
- 4,583줄(JS의 53%)이 SCENE 클로저 변수를 직접 쓴다. 파일로 쪼개려면 둘 중 하나:
  - **(A) 팩토리 주입(권장)**: 각 파일이 `window.MPB.sceneRenderers = window.MPB.sceneRenderers || {}; MPB.sceneRenderers.fjord_cozy = function (env) { …ctx/W/H/mood/weather/penguins/FJ…를 env 경유로… return { draw, update? }; }` 형태로 **팩토리**를 등록하고, `index.html`의 SCENE IIFE가 `SCENE.setSkin` 시점에 팩토리를 호출해 렌더러 인스턴스를 만든다. 공유 상태(펭귄 배열·물고기·리플·날씨·무드 등)는 `env`의 getter/setter로 넘긴다.
    - `fjord_cozy`(6640–8174)가 가장 자기 완결적(식별자 대부분 `fj*`/`FJ`, 자체 `FJ` 상태 객체 사용, `fjUpdate`·`fjDraw`·`fjLinkAt`만 외부와 연결)이라 **가장 먼저 옮길 후보**. `pixel`은 `skinMode`·`pixW/pixH/pbuf/pctx/fbuf…` 캐시 버퍼가 코어 `resize()`와 얽혀 있어 마지막.
  - **(B) `MPB` 네임스페이스 + 스코프 없는 변환**: 각 파일을 `(function(MPB){ var ctx = MPB.scene.ctx, W = ...; … })(window.MPB)`로 감싸고 코어 변수를 전부 `MPB.scene`에 노출 → 변경 범위가 크고 누락 위험이 높음(핸들러 안에서만 쓰이는 변수는 정적 검사로 안 잡힘).
- 공통 주의: `drawPixel`/`drawWatercolor`/`fjDraw`는 `draw()`(8175)에서 `return`으로 빠져나가므로 classic 경로의 변수(`hy`, `ridgeFar` 등)와 섞이지 않는다 — 팩토리 경계로 자르기 좋은 지점. 반면 `frame()`(8208)가 `fjord_cozy`만 `fjUpdate`를, 나머지는 `updatePenguins/updateFish/updateDroplets`를 돌리는 분기(8213–8221)는 렌더러 인터페이스에 `update(t, dt)`를 두는 형태로 흡수해야 한다.
- 어떻게 하든 **픽셀 회귀 하네스**(4스킨 × 무드 5 × 날씨 2 × lang 2, 모바일/데스크톱)를 먼저 만들고 한 스킨씩 옮긴다.

### Stage 4 — UI·자판기·이벤트·무전기·부트 모듈 분리 (위험 중간)
- `js/ui.js`(329줄)·`js/vending.js`(496줄)·`js/events.js`(252줄)·`js/radio.js`(initRadio 9428–9750)·`js/boot.js`(9753–9947)는 canvas 클로저와 거의 무관(DOM + `state` + `SCENE` API 호출). 파일을 나눌 때만 `window.MPB`로 공유 심볼(`state`, `store`, `$`, `T`, `CONFIG`, `I18N`, `AUDIO`, `SCENE`)을 노출하면 된다.
- 모듈 기계 선택지:
  - **클래식 `<script defer src>` + `window.MPB`** — 현재 코드 스타일(`var`/`function`, IIFE)과 가장 가깝고 CSP 변경 없음(권장).
  - ES modules(`<script type="module">`) — 의존 그래프가 명시적이지만 모든 최상위 심볼을 export/import로 바꾸는 큰 수술. 이득 대비 위험이 커서 당장은 비권장.
- `initRadio`는 `mqtt.min.js`를 동적으로 `<script src="./mqtt.min.js">` 로드(9473)하므로 분리해도 그 부분은 그대로 둔다(보안 수정: 자체 서빙 유지).

### 분리하지 말 것 (범위 밖)
- `worker/` (Buffy 담당 Worker: `worker/src/index.js`, `worker/wrangler.toml`, `worker/README.md`).
- `mqtt.min.js` (자체 서빙 벤더 파일), CSP `<meta>` 태그, referrer policy, 무전 도배 방어 로직(`cf143db`/`59a000e`/`eda8afc`).
- `sw.js`의 network-first + `cache:'no-store'` 분기.

---

## 5. `sw.js` / CSP 와의 충돌 체크리스트

1. **CSP** (3행): `default-src 'self'; script-src 'self' 'unsafe-inline' https://www.paypal.com; style-src 'self' 'unsafe-inline'; …`
   - same-origin의 `css/*.css`, `js/*.js`, `type="module"` 모두 **허용** → 분리해도 CSP를 고칠 필요 없음.
   - 인라인 `<script>`/`<style>`을 남겨도 `'unsafe-inline'` 덕분에 문제 없음. (CSP 강화로 `'unsafe-inline'`을 빼는 건 이 계획의 범위가 **아님** — 인라인 스크립트와 인라인 `style="…"` 속성이 다수라 별도 과제.)
   - `worker/`는 other origin(workers.dev)이고 클라이언트에서는 `CONFIG.verifyApi`(현재 `''`)로만 fetch → 분리와 무관.
2. **sw.js `SHELL`**: 현재 7개 —
   `./`, `./index.html`, `./manifest.webmanifest`, `./icon.svg`, `./icon-192.png`, `./icon-512.png`, `./icon-maskable-512.png`.
   - `mqtt.min.js`는 ** 현재 SHELL에 없다**(자체 서빙 보안 커밋 `eda8afc`에서도 SHELL은 안 바뀜). 무전기 연결 시 `script.src='./mqtt.min.js'`(9473)로 지연 로드되고, SW의 SWR 분기에서 첫 요청 후 캐시된다. 오프라인 첫 로드에서는 무전기만 실패(`radioFailedNet`)하고 나머지는 동작. → 가드레일대로 **SHELL 목록은 손대지 않고 그대로 유지**했다.
   - 분리 파일을 추가할 때: 반드시 `SHELL`에 `./css/…`, `./js/…` 경로를 추가(설치 시 `cache.add(new Request(url,{cache:'reload'}))` 프리캐시). 추가를 빼먹으면 오프라인 첫 방문에서 파일이 없어 페이지가 깨진다.
   - `cache.add(...).catch(() => null)`이 실패를 삼키므로 **SHELL 오타는 조용히 넘어간다** → 분리 PR마다 SHELL 각 항목 HTTP 200 확인 + `caches.open(CACHE).keys()`에 전부 있는지 테스트할 것.
3. **캐시 버전**: `CACHE` 상수만 바꾸면 `activate`에서 이전 캐시 전부 삭제. 분리 PR마다 v47, v48 … 로 올릴 것. (이번 PR v45→**v46**.)
4. **network-first 유지**: 문서 요청(`navigate` 또는 `/`·`/index.html`)은 `fetch(req, {cache:'no-store'})` 후 캐시 덮어쓰기, 오프라인만 `caches.match('./index.html')`. 분리 후에도 이 분기를 건드리지 말 것. 정적 자산은 SWR.
5. **GitHub Pages 경로**: 모두 상대경로(`./…`). `docs/` 폴더는 Pages 사이트에 영향 없음(정적 파일일 뿐) — 필요하면 `index.html` 링크 없이 문서로만 둠.
6. **캐시 키 매칭**: SWR은 요청 URL로 `cache.put(req)`/`caches.match(req)` → `<link href="./css/x.css">`와 SHELL `'./css/x.css'`가 **정확히 같은 문자열**이어야 한다(쿼리 스트링·해시 금지).

---

## 6. 단계별 검증 매트릭스 (분리를 진행할 때 공통)

| 항목 | 방법 |
|---|---|
| 기능 회귀 | Playwright 1440×900 · 1280×800 · 390×844@2x, `pageerror 0` / 코드발 console error 0 / CSP 위반 0 |
| 스킨 회귀 | 4스킨(`classic`,`pixel`,`watercolor`,`fjord_cozy`) × 무드(`night`,`dawn`,`day`,`festival`,`rose`) × 날씨(`snow`,`blizzard`) 스크린샷 픽셀 diff 0 (기준 이미지 대비) |
| 자판기 | 이 PR의 `vending_check.py` 패턴: 패널 열고 `overflowPx=0`·하단 잘림 0px |
| 무전기 | 이 PR의 `voice_blob_test.py` 패턴: 가짜 mqtt로 voice 수신→재생→재청취→카드 축출→교체→pagehide revoke (created==revoked) |
| UI | 각 패널 열기/닫기, 일지 저장·삭제, 타이머 시작/정지, 사운드 토글, 스킨 전환·새로고침 유지, lang 전환, `
?bowl=` 딥링크 차단(주문 의도 없으면 무시) |
| SW/오프라인 | `sw.js` CACHE 값, `caches.keys()` == `[CACHE]`, `caches.open(CACHE).keys()` ⊇ SHELL, 오프라인 재로드(`context.set_offline(True)`) 동작 |
| 정적 검사 | 분리 전 파일을 이어붙여 원문과 동일(`cat css/*.css` 등), `node --check`로 각 JS 구문 검사, 미정의 식별자 grep |

---

## 7. 권고

1. **이번 PR은 분리 없이 종료** — 자판기 CSS + 음성 blob + sw v46 + 이 문서.
2. 다음 스킨 작업 전에 **Stage 1(CSS 스킨 파일 분리)** 만 먼저 하는 작은 PR을 권장: `index.html`에서 412줄이 빠지고, 스킨 추가 시 `css/skin-<id>.css` 한 파일만 만들면 되는 규칙이 생긴다. 위험이 가장 낮다.
3. Stage 2(미리보기·레지스트리)로 "새 스킨 추가 시 만지는 곳"을 매니페스트 1개로 모은다.
4. Stage 3(렌더러 3종)은 **5번째 스킨이 실제로 필요해질 때** 착수. `fjord_cozy` → `watercolor` → `pixel` 순으로, 픽셀 diff 하네스를 갖춘 상태에서 한 스킨씩.
5. Stage 4(UI/무전기/부트)는 이득(줄 수 이동) 대비 검증 비용이 커서 후순위. 지금은 "새 코드는 가능하면 §3 파일 맵의 경계에 맞춰 쓰고, 섹션 배너를 유지"하는 규율만 지켜도 충분하다.

---

## 부록 — 이번 PR이 `index.html`에 넣은 변경 위치 (향후 분리 참고)

| 위치 (이 브랜치 줄) | 내용 | 분리 시 소속 |
|---|---|---|
| 381–387 | `#panel-menu` 데스크톱(≥761px) 컴팩트 규칙 6줄 + 주석 | `css/base.css` (자판기 CSS) |
| 493–506 | `@media (max-width:760px)` 안 `#panel-menu` 모바일 컴팩트 규칙 12줄 + 주석 | `css/base.css` |
| 9437–9486 | `initRadio` 안 voice blob 수명주기(`voiceClips`, `lastVoiceClip`, `releaseClip`, `sweepClips`, `trimLog`, `playClip`, `releaseAllClips`, pagehide/beforeunload) | `js/radio.js` |
| 9501–9505 | `line()`의 도배 방어 로그 캡 → `trimLog()` 호출로 위임(60줄 캡 동일) | `js/radio.js` |
| 9589–9634 | `receiveVoice()`: blob URL 추적(`{au,url,card,revoked}`), `lastVoiceBtn`·카드 버튼 → `playClip()`, 카드 축출·교체·pagehide에서만 revoke, `ended`에서는 유지, 교체 시 이전 클립과 겹쳐 재생 안 되게 pause | `js/radio.js` |

> 참고: `eda8afc`(9,867줄) 대비 이 브랜치(9,949줄)의 줄 번호 이동은 위 +82줄(주석 포함)이며, 그 외 구역의 상대 순서·경계는 동일하다. `sw.js`는 14행 `CACHE` 값만 `mypolarbase-v45` → `mypolarbase-v46`으로 바뀌었고 `SHELL`·fetch 전략은 무변경이다.
