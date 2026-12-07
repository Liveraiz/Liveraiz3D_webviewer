// utils/FullscreenManager.js
//
// 브라우저 Fullscreen API와 Electron 네이티브 전체화면을 하나의 인터페이스로 감싸는 유틸리티.
// - 웹 브라우저(Chrome/Edge 등): document.documentElement.requestFullscreen() 사용 (벤더 프리픽스 포함)
// - Electron 앱: electron/preload.js가 노출하는 window.desktop 브리지를 통해 BrowserWindow.setFullScreen() 호출
// - iOS Safari처럼 임의 엘리먼트의 Fullscreen API를 지원하지 않는 환경에서는 enter()가 reject되며,
//   호출 측(TopBar 등)에서 안내 메시지를 띄우는 방식으로 폴백 처리한다.

const FULLSCREEN_CHANGE_EVENTS = [
    "fullscreenchange",
    "webkitfullscreenchange",
    "mozfullscreenchange",
    "MSFullscreenChange",
];

function getDesktopBridge() {
    return typeof window !== "undefined" && window.desktop && window.desktop.isElectron
        ? window.desktop
        : null;
}

function getFullscreenElement() {
    return (
        document.fullscreenElement ||
        document.webkitFullscreenElement ||
        document.mozFullScreenElement ||
        document.msFullscreenElement ||
        null
    );
}

function callVendorMethod(target, methodNames) {
    const method = methodNames
        .map((name) => target[name])
        .find((fn) => typeof fn === "function");

    if (!method) {
        return Promise.reject(new Error("Fullscreen API not available"));
    }

    const result = method.call(target);
    return result instanceof Promise ? result : Promise.resolve(result);
}

export default class FullscreenManager {
    /**
     * @param {HTMLElement} [targetElement] - 전체화면으로 전환할 엘리먼트 (기본: document.documentElement)
     */
    constructor(targetElement = document.documentElement) {
        this.targetElement = targetElement;
        this.desktopBridge = getDesktopBridge();
        this.listeners = new Set();
        this.handleBrowserChange = this.handleBrowserChange.bind(this);

        if (this.desktopBridge && typeof this.desktopBridge.onFullscreenChange === "function") {
            this.desktopBridge.onFullscreenChange((isFullscreen) => this.notify(isFullscreen));
        } else {
            FULLSCREEN_CHANGE_EVENTS.forEach((eventName) => {
                document.addEventListener(eventName, this.handleBrowserChange);
            });
        }
    }

    handleBrowserChange() {
        this.notify(!!getFullscreenElement());
    }

    notify(isFullscreen) {
        this.listeners.forEach((callback) => {
            try {
                callback(isFullscreen);
            } catch (error) {
                console.warn("[FullscreenManager] 리스너 처리 중 오류:", error);
            }
        });
    }

    /**
     * 전체화면 상태 변경 콜백을 등록한다.
     * @param {(isFullscreen: boolean) => void} callback
     * @returns {() => void} 구독 해제 함수
     */
    onChange(callback) {
        this.listeners.add(callback);
        return () => this.listeners.delete(callback);
    }

    /** 현재 전체화면 여부를 비동기로 조회한다 (Electron은 IPC 왕복이 필요하므로 항상 Promise). */
    async queryFullscreen() {
        if (this.desktopBridge && typeof this.desktopBridge.isFullscreen === "function") {
            return !!(await this.desktopBridge.isFullscreen());
        }
        return !!getFullscreenElement();
    }

    async enter() {
        if (this.desktopBridge && typeof this.desktopBridge.setFullscreen === "function") {
            return !!(await this.desktopBridge.setFullscreen(true));
        }

        await callVendorMethod(this.targetElement, [
            "requestFullscreen",
            "webkitRequestFullscreen",
            "mozRequestFullScreen",
            "msRequestFullscreen",
        ]);
        this.lockLandscape();
        return true;
    }

    async exit() {
        if (this.desktopBridge && typeof this.desktopBridge.setFullscreen === "function") {
            return !!(await this.desktopBridge.setFullscreen(false));
        }

        await callVendorMethod(document, [
            "exitFullscreen",
            "webkitExitFullscreen",
            "mozCancelFullScreen",
            "msExitFullscreen",
        ]);
        this.unlockOrientation();
        return false;
    }

    /** 현재 상태의 반대로 전환한다. 실패 시 reject되므로 호출 측에서 폴백 UI를 노출해야 한다. */
    async toggle() {
        const isCurrentlyFullscreen = await this.queryFullscreen();
        return isCurrentlyFullscreen ? this.exit() : this.enter();
    }

    /** 태블릿 등 터치 환경에서 전체화면 진입 시 가로모드로 고정을 시도한다 (지원 브라우저 한정, 실패 시 조용히 무시). */
    lockLandscape() {
        try {
            if (screen.orientation && typeof screen.orientation.lock === "function") {
                screen.orientation.lock("landscape").catch(() => {});
            }
        } catch (error) {
            // 가로모드 고정을 지원하지 않는 환경은 무시
        }
    }

    unlockOrientation() {
        try {
            if (screen.orientation && typeof screen.orientation.unlock === "function") {
                screen.orientation.unlock();
            }
        } catch (error) {
            // 지원하지 않는 환경은 무시
        }
    }

    destroy() {
        this.listeners.clear();
        if (!this.desktopBridge) {
            FULLSCREEN_CHANGE_EVENTS.forEach((eventName) => {
                document.removeEventListener(eventName, this.handleBrowserChange);
            });
        }
    }
}
