// utils/ResizeHandler.js
export class ResizeHandler {
  /**
   * 리사이즈 핸들러 생성자
   * 카메라, 렌더러, 모바일 여부를 초기화하고 방향 감지 이벤트 설정
   * @param {Object} params - 초기화 매개변수
   * @param {THREE.Camera} params.camera - Three.js 카메라
   * @param {Renderer} params.renderer - Renderer 클래스 인스턴스
   * @param {boolean} params.isMobile - 모바일 기기 여부
   */
  constructor({ camera, renderer, isMobile }) {
      this.camera = camera;
      this.renderer = renderer.renderer; // THREE.WebGLRenderer 인스턴스 참조
      this.labelRenderer = renderer.labelRenderer; // CSS2DRenderer 인스턴스 참조
      this.isMobile = isMobile;
      
      // Resize throttling
      this.resizeTimeout = null;
      this.lastWidth = window.innerWidth;
      this.lastHeight = window.innerHeight;
      this.resizeDelay = 100; // ms
      
      // 모바일인 경우 방향 변경 이벤트 리스너 추가
      if (this.isMobile) {
          this.setupOrientationListener();
      }
  }

  /**
   * 방향 변경 이벤트 리스너 설정
   * 모바일 기기의 가로/세로 전환 감지 (갤럭시 폴드 포함)
   */
  setupOrientationListener() {
      window.addEventListener('orientationchange', () => {
          // 방향 전환 애니메이션이 완료될 때까지 약간의 지연
          setTimeout(() => {
              this.handleResize(window.innerWidth, window.innerHeight);
          }, 100);
      });
  }

  /**
   * 리사이즈 처리 (Throttled)
   * 화면 크기 변경 시 카메라와 렌더러 크기 조정
   * 갤럭시 폴드에서 여러 번 발생하는 resize 이벤트를 throttle
   * @param {number} width - 새로운 화면 너비
   * @param {number} height - 새로운 화면 높이
   */
  handleResize(width, height) {
      // 크기가 실제로 변경되지 않았으면 무시
      if (width === this.lastWidth && height === this.lastHeight) {
          return;
      }

      // 기존 timeout 취소
      if (this.resizeTimeout) {
          clearTimeout(this.resizeTimeout);
      }

      // 새로운 timeout 설정 (최종 resize 이벤트만 처리)
      this.resizeTimeout = setTimeout(() => {
          this.lastWidth = width;
          this.lastHeight = height;
          this.applyResize(width, height);
      }, this.resizeDelay);
  }

  /**
   * 실제 리사이즈 적용
   * @param {number} width - 화면 너비
   * @param {number} height - 화면 높이
   */
  applyResize(width, height) {
      // 카메라의 aspect ratio만 업데이트 (position 변경 없음)
      this.camera.updateAspect(width, height);

      // WebGL 렌더러 크기 업데이트
      if (this.renderer) {
          this.renderer.setSize(width, height);
          this.renderer.setPixelRatio(window.devicePixelRatio);
      }

      // CSS2D 렌더러 크기 업데이트
      if (this.labelRenderer) {
          this.labelRenderer.setSize(width, height);
      }
  }

  /**
   * 리소스 정리
   * 등록된 이벤트 리스너 제거
   */
  dispose() {
      if (this.resizeTimeout) {
          clearTimeout(this.resizeTimeout);
          this.resizeTimeout = null;
      }
  }
}