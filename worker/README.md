# MyPolarBase verification worker

이 콘텐츠는 생성형 AI의 보조로 제작되었습니다

PayPal 결제·구독을 서버에서 확인하고 서명된 자격 토큰을 발급합니다.
설계: ../server-verification-design.md

## 배포 순서 (주인님 + Muse)

1. Cloudflare 대시보드에서 KV 네임스페이스 생성 → id를 wrangler.toml에 기입
2. PayPal 개발자 대시보드에서 앱 확인 → Client ID/Secret 준비
   (구독 버튼 client_id와 같은 앱이면 Secret만 추가)
3. 시크릿 등록 (값은 채팅/슬랙에 붙여넣지 않음):
   - `wrangler secret put PAYPAL_CLIENT_ID`
   - `wrangler secret put PAYPAL_CLIENT_SECRET`
   - `wrangler secret put TOKEN_SIGNING_KEY` (임의의 긴 랜덤 문자열)
   - `wrangler secret put PAYPAL_WEBHOOK_ID` (웹훅 등록 후)
4. `wrangler deploy` → Worker 주소 확인
5. PayPal 웹훅 등록: `<worker>/api/paypal/webhook`,
   이벤트 BILLING.SUBSCRIPTION.CANCELLED/SUSPENDED/EXPIRED
6. 페이지 CONFIG.verifyApi에 Worker 주소를 넣으면 새 결제 흐름 활성화
   (비어 있으면 기존 결제 링크 흐름 유지)
7. 샌드박스(PAYPAL_ENV=sandbox)로 결제→장면, 해지→자격 소멸 확인 후 라이브
