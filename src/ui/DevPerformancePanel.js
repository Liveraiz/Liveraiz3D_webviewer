// ui/DevPerformancePanel.js
// 개발 모드 전용 성능 진단 패널.
// - stats.js 기반 FPS/MS/MB 패널 (좌클릭으로 패널 순환)
// - renderer.info 기반 draw call / triangle / geometry / texture 통계 오버레이
//   (draw call·triangle 수치가 높을수록 instancing/batching 등 WebGPU 최적화 후보)
// - 우하단 토글 칩(FPS / Info)과 단축키(` : 둘 다, Shift+` : 칩까지 숨김)로 표시/숨김.
//   상태는 localStorage에 기억 (첫 실행 시 터치 기기는 숨김으로 시작).
//
// 프로덕션 번들에는 포함되지 않도록 항상 `import.meta.env.DEV` 가드 뒤에서만 생성할 것.
const STORAGE_KEY = 'liveraiz.devPerfPanel';
const TOGGLE_BAR_HEIGHT = 26;

export class DevPerformancePanel {
    /**
     * @param {THREE.WebGLRenderer} threeRenderer - renderer.info를 읽어올 실제 Three.js 렌더러
     */
    constructor(threeRenderer) {
        this.threeRenderer = threeRenderer;
        this.statsPanel = null;
        this.infoEl = null;
        this.lastInfoUpdate = 0;
        this.infoUpdateIntervalMs = 500;

        this.state = this.loadState();
        this.onKeyDown = this.onKeyDown.bind(this);

        this.createToggleBar();
        this.createRenderInfoOverlay();
        this.loadStatsPanel();
        this.applyState();
        window.addEventListener('keydown', this.onKeyDown);
    }

    // ------------------------------------------------------------------ 상태

    loadState() {
        const isTouch = window.matchMedia?.('(pointer: coarse)').matches;
        const defaults = { fps: !isTouch, info: !isTouch, bar: true };
        try {
            const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
            return saved ? { ...defaults, ...saved } : defaults;
        } catch {
            return defaults;
        }
    }

    saveState() {
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state));
        } catch {
            // 사생활 보호 모드 등: 기억만 안 될 뿐 동작에는 문제 없음
        }
    }

    setState(patch) {
        Object.assign(this.state, patch);
        this.saveState();
        this.applyState();
    }

    applyState() {
        const { fps, info, bar } = this.state;
        if (this.statsPanel) this.statsPanel.dom.style.display = fps ? 'block' : 'none';
        if (this.infoEl) {
            this.infoEl.style.display = info ? 'block' : 'none';
            // FPS 그래프(48px)가 숨겨지면 그 자리로 내려옴
            this.infoEl.style.bottom = `${TOGGLE_BAR_HEIGHT + (fps ? 50 : 2)}px`;
        }
        if (this.bar) {
            this.bar.style.display = bar ? 'flex' : 'none';
            this.styleChip(this.fpsChip, fps);
            this.styleChip(this.infoChip, info);
        }
        if (info) this.lastInfoUpdate = 0; // 다시 켜면 즉시 갱신
    }

    onKeyDown(event) {
        if (event.code !== 'Backquote' || event.ctrlKey || event.metaKey || event.altKey) return;
        const t = event.target;
        if (t?.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t?.tagName)) return;
        event.preventDefault();

        if (event.shiftKey) {
            // 스크린샷/녹화용: 칩 포함 전부 숨김 ↔ 복원
            const hideAll = this.state.bar;
            this.setState(hideAll ? { bar: false, fps: false, info: false } : { bar: true, fps: true, info: true });
            return;
        }
        const anyOn = this.state.fps || this.state.info;
        this.setState({ fps: !anyOn, info: !anyOn, bar: true });
    }

    // ------------------------------------------------------------------ UI

    createToggleBar() {
        this.bar = document.createElement('div');
        this.bar.id = 'dev-perf-toggle';
        Object.assign(this.bar.style, {
            position: 'fixed',
            right: '0px',
            bottom: '0px',
            zIndex: '801',
            display: 'flex',
            gap: '2px',
            padding: '2px',
            background: 'rgba(0, 0, 0, 0.6)',
            borderTopLeftRadius: '6px',
            font: '11px/1 monospace',
            userSelect: 'none',
        });
        this.bar.title = 'Dev 성능 패널 표시/숨김  ( ` : 둘 다, Shift+` : 전부 숨김 )';
        // 캔버스/컨트롤로 이벤트가 새지 않도록
        this.bar.addEventListener('pointerdown', (e) => e.stopPropagation());

        this.fpsChip = this.makeChip('FPS', () => this.setState({ fps: !this.state.fps }));
        this.infoChip = this.makeChip('Info', () => this.setState({ info: !this.state.info }));
        this.bar.append(this.fpsChip, this.infoChip);
        document.body.appendChild(this.bar);
    }

    makeChip(label, onClick) {
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = label;
        Object.assign(b.style, {
            height: `${TOGGLE_BAR_HEIGHT - 4}px`,
            minWidth: '36px',
            padding: '0 8px',
            border: 'none',
            borderRadius: '4px',
            font: 'inherit',
            cursor: 'pointer',
        });
        b.onclick = onClick;
        return b;
    }

    styleChip(chip, on) {
        chip.setAttribute('aria-pressed', String(on));
        Object.assign(chip.style, {
            background: on ? '#4dffb8' : 'rgba(255, 255, 255, 0.12)',
            color: on ? '#002a1a' : 'rgba(255, 255, 255, 0.7)',
        });
    }

    async loadStatsPanel() {
        try {
            const { default: Stats } = await import('three/examples/jsm/libs/stats.module.js');
            this.statsPanel = new Stats();
            this.statsPanel.showPanel(0); // 0: fps, 1: ms, 2: mb

            Object.assign(this.statsPanel.dom.style, {
                position: 'fixed',
                right: '0px',
                left: 'auto',
                bottom: `${TOGGLE_BAR_HEIGHT}px`,
                top: 'auto',
                zIndex: '800'
            });

            document.body.appendChild(this.statsPanel.dom);
            this.applyState();
        } catch (error) {
            console.warn('[DevPerformancePanel] stats.module.js 로드 실패:', error);
        }
    }

    createRenderInfoOverlay() {
        this.infoEl = document.createElement('div');
        this.infoEl.id = 'dev-render-info-panel';
        Object.assign(this.infoEl.style, {
            position: 'fixed',
            right: '0px',
            bottom: `${TOGGLE_BAR_HEIGHT + 50}px`,
            zIndex: '800',
            background: 'rgba(0, 0, 0, 0.75)',
            color: '#4dffb8',
            font: '11px/1.4 monospace',
            padding: '6px 8px',
            whiteSpace: 'pre',
            pointerEvents: 'none',
            borderRadius: '2px'
        });
        this.infoEl.textContent = 'Render Info: --';
        document.body.appendChild(this.infoEl);
    }

    /** tick() 시작 시 호출 (stats.js FPS 측정 시작) */
    begin() {
        if (this.state.fps) this.statsPanel?.begin();
    }

    /** tick() 종료 시 호출 (stats.js FPS 측정 종료 + 렌더 통계 갱신) */
    end() {
        if (this.state.fps) this.statsPanel?.end();
        if (this.state.info) this.updateRenderInfo();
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
        window.removeEventListener('keydown', this.onKeyDown);

        if (this.statsPanel?.dom?.parentNode) {
            this.statsPanel.dom.parentNode.removeChild(this.statsPanel.dom);
        }
        this.statsPanel = null;

        if (this.infoEl?.parentNode) {
            this.infoEl.parentNode.removeChild(this.infoEl);
        }
        this.infoEl = null;

        this.bar?.remove();
        this.bar = null;
    }
}

export default DevPerformancePanel;
