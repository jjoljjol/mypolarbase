# MyPolarBase 서버 검증 구조 설계

이 콘텐츠는 생성형 AI의 보조로 제작되었습니다

- 작성: 2026-12-24, Muse (주인님 지시)
- 목적: 결제 없이 유료 기능을 쓰는 경로를 서버에서 차단한다.
- 현재 상태: 정적 페이지(GitHub Pages) + PayPal 결제 링크 + 구독 버튼.
  유료 판정은 브라우저 localStorage와 복귀 파라미터(?bowl=)에 의존한다.

## 1. 현재 구멍 (2026-12-24 점검)

| # | 구멍 | 상태 |
|---|------|------|
| 1 | ?bowl=1 링크만으로 유료 장면 + 배경 영구 해금 | **차단 완료** (주문 의도 기록 + 2시간 + 1회 사용, 영구 해금 제거) |
| 2 | 주문 시작 후 결제 없이 ?bowl=1 흉내 | 미차단 — 서버 필요 |
| 3 | localStorage tenant=1 위조로 세입자 혜택 | 미차단 — 서버 필요 |
| 4 | 구독 해지 후에도 세입자 자격 유지 | 미차단 — 서버 필요 |
| 5 | 무전기 공개 MQTT 채널 도배/사칭 | 개방 중(의도적 체험), 잠글 때 서버 토큰 필요 |

핵심 원리: **브라우저가 말하는 것은 믿지 않는다. PayPal 서버가 말하는 것만 믿는다.**

## 2. 목표 구조

```
방문자 브라우저 (GitHub Pages, 정적)
   │  ① 주문 생성 요청          ④ 자격 토큰 제시
   ▼                              ▼
Cloudflare Worker (무료 티어) ── KV/D1 (주문·구독 기록)
   │  ② Orders API 생성/캡처      ⑤ 토큰 서명 검증
   ▼
PayPal API (api-m.paypal.com)
   ▲  ③ 결제 승인(방문자) · 웹훅(구독 해지/갱신)
```

- 서버: **Cloudflare Workers 무료 티어** (일 10만 요청, 이 규모에선 0원).
  levelup이 이미 Workers+D1로 돌고 있어 같은 계정·같은 패턴 재사용.
- 저장: Workers KV(주문 1회성 기록) 또는 D1(구독 상태). 둘 다 무료 범위.
- 비밀값: PayPal Client Secret, 토큰 서명 키는 Worker Secret에만. 레포·페이지에 없음.

## 3. 단품 결제 (라면 $3 / 핫바 $2 / 핫초코 $2)

현재 PayPal 결제 링크(NCP)는 서버 확인이 불가능하므로 **Orders API로 교체**한다.

1. 방문자가 주문 확인 창에서 "네, PayPal로 결제하기" 클릭
2. 브라우저 → Worker `POST /api/orders {item}` 
3. Worker가 PayPal Orders API로 주문 생성 (금액은 Worker가 고정값으로 박음 —
   브라우저가 보낸 금액은 무시), orderId 반환
4. 브라우저가 PayPal JS SDK 버튼/팝업으로 승인
5. 브라우저 → Worker `POST /api/orders/:id/capture`
6. Worker가 PayPal에 캡처 요청, 응답 `status=COMPLETED` + 금액/통화 일치 확인
7. Worker가 **자격 토큰** 발급: HMAC 서명, {item, exp: +24h, jti} 
8. 브라우저는 토큰을 들고 유료 장면 오픈. 새로고침 시 Worker `GET /api/entitlement`
   로 토큰 검증 후에만 유료 장면 유지
9. 같은 orderId 재캡처/재사용 차단 (KV에 캡처 완료 기록, 멱등 처리)

이러면 ?bowl= 파라미터 자체가 사라진다. 결제 완료 증거는 PayPal 캡처 응답뿐이다.

## 4. 월 구독 랜트 ($8)

1. 구독 버튼 승인 시 subscriptionID를 Worker `POST /api/subscriptions/verify`로 전송
2. Worker가 PayPal Subscriptions API로 조회: `status=ACTIVE`, plan_id 일치 확인
3. 자격 토큰 발급: {tenant:true, sub:subscriptionID, exp: +7일}
4. 브라우저는 토큰 만료 전 Worker에 재검증 요청 → 구독이 살아 있으면 토큰 갱신
5. **웹훅**: PayPal → Worker `POST /api/paypal/webhook`
   - `BILLING.SUBSCRIPTION.CANCELLED / SUSPENDED / EXPIRED` → D1 상태 갱신, 재검증 거부
   - `PAYMENT.SALE.COMPLETED` → 갱신 결제 기록
   - 웹훅 서명은 PayPal 검증 API로 확인 (위조 웹훅 차단)
6. 해지하면 최대 토큰 잔여 기간(7일) 안에 세입자 자격이 자동으로 꺼진다.
   더 빨리 끄려면 토큰 수명을 24시간으로 줄이고 매일 재검증.

## 5. 자격 토큰

- 형식: `base64url(payload).base64url(HMAC-SHA256(payload, Worker Secret))`
- payload: {kind: 'bowl'|'tenant', item?, sub?, exp, jti}
- 브라우저 localStorage에 저장해도 위조 불가 (서명 키가 서버에만 있음)
- 검증은 Worker가 수행. 정적 페이지는 토큰을 "제시"만 한다.

## 6. 무전기 (잠글 때)

- 지금은 체험 개방 유지. 세입자 전용으로 잠그는 시점에:
  - Worker가 세입자 토큰 확인 후 MQTT 접속용 단기 자격증명 발급
  - 공개 브로커(emqx) 대신 인증 가능한 브로커로 이전 (예: HiveMQ Cloud 무료 티어)
- 그 전까지는 도배 제한(수신 길이/빈도 제한)이 현재 방어선.

## 7. 주인님이 해야 할 일 (계정 쪽)

1. PayPal 개발자 대시보드에서 앱 생성 → Client ID / Secret 발급
   (구독 버튼에 쓰는 client_id와 같은 앱이면 재사용 가능, Secret만 추가)
2. Secret을 Cloudflare Worker Secret에 등록 (채팅/슬랙에 붙여넣지 않음)
3. PayPal 웹훅 등록: Worker 주소 + 구독 이벤트 4종
4. 샌드박스 테스트 계정으로 결제→장면 오픈, 해지→자격 소멸 확인 후 라이브 전환

## 8. 단계별 이행

| 단계 | 작업 | 담당 |
|------|------|------|
| 1 | Worker 골격 + Orders 생성/캡처 + 토큰 발급/검증 | Muse (버피 빌드 가능) |
| 2 | 페이지 결제 흐름 교체 (결제 링크 → SDK + Worker), ?bowl= 제거 | Muse |
| 3 | 구독 검증 + 웹훅 + 재검증 갱신 | Muse |
| 4 | PayPal 앱 Secret 등록, 웹훅 등록 | 주인님 (안내문 제공) |
| 5 | 샌드박스 검증 → 라이브 전환, 옛 결제 링크 비활성화 | Muse + 주인님 확인 |

비용: Cloudflare 무료 티어 내 0원 예상. PayPal 수수료는 기존과 동일
(수취 4.40% + $0.30, 환전 3%).

## 9. 남는 한계 (정직하게)

- 유료 장면 자체는 정적 페이지 코드라, 작정한 사람은 개발자도구로 화면을
  흉내 낼 수 있다. 서버 검증이 막는 것은 "정상 경로로 공짜 사용"과
  "링크 공유로 퍼지는 것"이다. 이 규모($2~8 힐링 체험)에선 그게 맞는 선이다.
- 토큰을 다른 사람과 공유하면 만료까지는 쓸 수 있다. 기기 바인딩은
  과잉이라 넣지 않는다 (필요해지면 jti 1회성/기기 지문 추가 가능).
