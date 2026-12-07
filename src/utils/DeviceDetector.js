// utils/DeviceDetector.js
export class DeviceDetector {
  /**
   * 디바이스 감지 클래스 생성자
   * 사용자 에이전트 문자열을 초기화하여 디바이스 타입 감지에 사용
   */
  constructor() {
      this.userAgent = navigator.userAgent || navigator.vendor || window.opera;
  }

  getForceDesktop() {
      const params = new URLSearchParams(window.location.search);
      if (params.has("forceDesktop")) {
          const value = params.get("forceDesktop");
          const normalized = value === "1" || value === "true";

          try {
              localStorage.setItem("forceDesktop", normalized ? "1" : "0");
          } catch (error) {
              console.warn("Failed to persist forceDesktop setting", error);
          }

          return normalized;
      }

      try {
          return localStorage.getItem("forceDesktop") === "1";
      } catch (error) {
          return false;
      }
  }

  /**
   * 디버그용: 태블릿 레이아웃(전체화면 버튼 등)을 일반 데스크톱 브라우저에서도
   * 강제로 미리보기할 수 있도록 ?forceTablet=1 쿼리 파라미터/localStorage를 지원한다.
   */
  getForceTablet() {
      const params = new URLSearchParams(window.location.search);
      if (params.has("forceTablet")) {
          const value = params.get("forceTablet");
          const normalized = value === "1" || value === "true";

          try {
              localStorage.setItem("forceTablet", normalized ? "1" : "0");
          } catch (error) {
              console.warn("Failed to persist forceTablet setting", error);
          }

          return normalized;
      }

      try {
          return localStorage.getItem("forceTablet") === "1";
      } catch (error) {
          return false;
      }
  }

  getPointerContext() {
      const hasTouch = navigator.maxTouchPoints > 0 || "ontouchstart" in window;
      const coarsePointer =
          window.matchMedia && window.matchMedia("(pointer: coarse)").matches;
      const anyCoarsePointer =
          window.matchMedia && window.matchMedia("(any-pointer: coarse)").matches;

      return {
          hasTouch,
          coarsePointer,
          anyCoarsePointer,
      };
  }

  /**
   * 모바일 기기 감지
   * 최신 모바일 기기 및 폴더블 디바이스 포함
   * @returns {boolean} 모바일 기기 여부
   */
  isMobile() {
      if (this.getForceDesktop()) {
          return false;
      }

      // 태블릿 레이아웃 강제 미리보기 중에는 모바일이 아닌 것으로 취급 (실제 태블릿과 동일한 분류)
      if (this.getForceTablet()) {
          return false;
      }

      const userAgent = this.userAgent.toLowerCase();
      const { hasTouch, coarsePointer } = this.getPointerContext();

      // 휴대폰 UA (태블릿 제외)
      const mobileRegex =
          /android.*mobile|webos|iphone|ipod|blackberry|iemobile|opera mini|windows phone/i;

      // 폴더블/플립 디바이스 감지
      const foldableRegex = /galaxy z|galaxy fold|galaxy flip|mate x|mix fold|find n|razr/i;

      // 화면 크기 기반 보조 감지 (좁은 폭일 때만)
      const isMobileViewport = window.innerWidth < 600;

      return (
          mobileRegex.test(userAgent) ||
          (foldableRegex.test(userAgent) && hasTouch) ||
          (coarsePointer && hasTouch && isMobileViewport)
      );
  }

  /**
   * 태블릿 기기 감지
   * 최신 태블릿 및 폴더블 태블릿 포함
   * @returns {boolean} 태블릿 기기 여부
   */
  isTablet() {
      if (this.getForceDesktop()) {
          return false;
      }

      if (this.getForceTablet()) {
          return true;
      }

      return this.isTabletDevice();
  }

  // 전체화면 버튼은 데스크톱 레이아웃 강제 설정과 별개로 태블릿에서 제공한다.
  shouldShowFullscreenButton() {
      return this.getForceTablet() || this.isTabletDevice();
  }

  isTabletDevice() {
      const userAgent = this.userAgent.toLowerCase();
      const { hasTouch, coarsePointer, anyCoarsePointer } = this.getPointerContext();

      // 기존 태블릿 기기
      const tabletRegex =
          /(ipad|tablet|(android(?!.*mobile))|(windows(?!.*phone)(.*touch))|kindle|playbook|silk|(puffin(?!.*(ip|ap|wp))))/i;

      // 최신 태블릿 모델
      const modernTabletRegex = /ipad pro|galaxy tab|matepad|mi pad|surface|ipad air|ipad mini|galaxy z fold/i;

      // 데스크톱 UA에서도 큰 터치 화면을 감지한다. 창 너비 상한을 두지 않고,
      // 화면의 짧은 변을 사용해 가로 모드 휴대폰과 태블릿 분할 화면을 구분한다.
      const screenWidth = window.screen?.width || window.innerWidth;
      const screenHeight = window.screen?.height || window.innerHeight;
      const isTabletScreen = Math.min(screenWidth, screenHeight) >= 600;

      return (
          tabletRegex.test(userAgent) ||
          modernTabletRegex.test(userAgent) ||
          (hasTouch && (coarsePointer || anyCoarsePointer) && isTabletScreen)
      );
  }

  /**
   * 데스크톱 기기 감지
   * 모바일이나 태블릿이 아닌 데스크톱 기기인지 확인
   * @returns {boolean} 데스크톱 기기 여부
   */
  isDesktop() {
      return !this.isMobile() && !this.isTablet();
  }
}
