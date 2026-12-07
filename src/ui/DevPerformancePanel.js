// ui/DevPerformancePanel.js
// 개발 모드 전용 성능 진단 패널.
// - stats.js 기반 FPS/MS/MB 패널 (좌클릭으로 패널 순환)
// - renderer.info 기반 draw call / triangle / geometry / texture 통계 오버레이
//   (draw call·triangle 수치가 높을수록 instancing/batching 등 WebGPU 최적화 후보)
//
// 프로덕션 번들에는 포함되지 않도록 항상 `import.meta.env.DEV` 가드 뒤에서만 생성할 것.
export class DevPerformancePanel {
    /**
     * @param {THREE.WebGLRenderer} threeRenderer - renderer.info를 읽어올 실제 Three.js 렌더러
     */
    constructor(threeRenderer) {
        this.threeRenderer = threeRenderer;
        this.statsPanel = null;
        this.infoEl = null;
        this.isVisible = true;
        this.disposed = false;
        this.lastInfoUpdate = 0;
        this.infoUpdateIntervalMs = 500;

        this.createContainer();
        this.createRenderInfoOverlay();
        this.loadStatsPanel();
    }

    createContainer() {
        this.container = document.createElement('div');
        this.container.id = 'dev-performance-panel';
        Object.assign(this.container.style, {
            position: 'fixed',
            left: 'calc(env(safe-area-inset-left, 0px) + 8px)',
            bottom: 'calc(env(safe-area-inset-bottom, 0px) + 8px)',
            zIndex: '800',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'flex-start',
            gap: '4px'
        });

        this.content = document.createElement('div');
        this.content.id = 'dev-performance-content';

        this.toggleButton = document.createElement('button');
        this.toggleButton.type = 'button';
        this.toggleButton.setAttribute('aria-controls', this.content.id);
        Object.assign(this.toggleButton.style, {
            background: 'rgba(0, 0, 0, 0.8)',
            color: '#4dffb8',
            border: '1px solid rgba(77, 255, 184, 0.35)',
            borderRadius: '4px',
            font: '11px/1.4 monospace',
            padding: '6px 8px',
            minHeight: '32px',
            cursor: 'pointer'
        });
        this.handleToggle = () => this.setVisible(!this.isVisible);
        this.toggleButton.addEventListener('click', this.handleToggle);
        this.container.append(this.content, this.toggleButton);
        document.body.appendChild(this.container);
        this.setVisible(this.isVisible);
    }

    setVisible(visible) {
        this.isVisible = visible;
        this.content.hidden = !visible;
        this.toggleButton.textContent = visible ? 'Hide performance' : 'Show performance';
        this.toggleButton.setAttribute('aria-expanded', String(visible));
    }

    async loadStatsPanel() {
        try {
            const { default: Stats } = await import('three/examples/jsm/libs/stats.module.js');
            if (this.disposed) return;
            this.statsPanel = new Stats();
            this.statsPanel.showPanel(0); // 0: fps, 1: ms, 2: mb

            Object.assign(this.statsPanel.dom.style, {
                position: 'static',
                right: 'auto',
                left: 'auto',
                bottom: 'auto',
                top: 'auto'
            });

            this.content.appendChild(this.statsPanel.dom);
        } catch (error) {
            console.warn('[DevPerformancePanel] stats.module.js 로드 실패:', error);
        }
    }

    createRenderInfoOverlay() {
        this.infoEl = document.createElement('div');
        this.infoEl.id = 'dev-render-info-panel';
        Object.assign(this.infoEl.style, {
            background: 'rgba(0, 0, 0, 0.75)',
            color: '#4dffb8',
            font: '11px/1.4 monospace',
            padding: '6px 8px',
            whiteSpace: 'pre',
            pointerEvents: 'none',
            borderRadius: '2px'
        });
        this.infoEl.textContent = 'Render Info: --';
        this.content.appendChild(this.infoEl);
    }

    /** tick() 시작 시 호출 (stats.js FPS 측정 시작) */
    begin() {
        this.statsPanel?.begin();
    }

    /** tick() 종료 시 호출 (stats.js FPS 측정 종료 + 렌더 통계 갱신) */
    end() {
        this.statsPanel?.end();
        this.updateRenderInfo();
    }

    updateRenderInfo() {
        if (!this.infoEl || !this.threeRenderer?.info) return;

        const now = performance.now();
        if (now - this.lastInfoUpdate < this.infoUpdateIntervalMs) return;
        this.lastInfoUpdate = now;

        const info = this.threeRenderer.info;
        const backend = this.threeRenderer.isWebGPURenderer ? 'WebGPU' : 'WebGL';

        this.infoEl.textContent =
            `Backend : ${backend}\n` +
            `Calls   : ${info.render.calls}\n` +
            `Tris    : ${info.render.triangles.toLocaleString()}\n` +
            `Points  : ${info.render.points}\n` +
            `Lines   : ${info.render.lines}\n` +
            `Geoms   : ${info.memory.geometries}\n` +
            `Textures: ${info.memory.textures}\n` +
            `Programs: ${info.programs ? info.programs.length : '-'}`;
    }

    dispose() {
        this.disposed = true;
        this.toggleButton?.removeEventListener('click', this.handleToggle);
        this.container?.remove();
        this.statsPanel = null;
        this.infoEl = null;
        this.content = null;
        this.toggleButton = null;
        this.container = null;
    }
}

export default DevPerformancePanel;
