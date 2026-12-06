import * as THREE from "three";
import { Line2 } from "three/examples/jsm/lines/Line2.js";
import { LineMaterial } from "three/examples/jsm/lines/LineMaterial.js";
import { LineGeometry } from "three/examples/jsm/lines/LineGeometry.js";
import { LIVER_KEYWORDS } from "../utils/Constants.js";

// 팔레트 프리셋 (어두운/밝은 장기 표면 모두에서 잘 보이는 고채도 색 위주)
const PEN_PALETTE = [
    "#ff3b30", "#ff9500", "#ffd60a", "#34c759",
    "#00e5ff", "#007aff", "#af52de", "#ff2d92",
    "#ffffff", "#8e8e93", "#3a3a3c", "#000000",
];
const MIN_WIDTH = 1;
const MAX_WIDTH = 12;

/**
 * 메시 표면 위에 펜으로 선을 그리는 도구 (예: 간 절제선 표시).
 *
 * - 펜 모드에서 메시 위에서 드래그를 시작하면 그리기, 빈 공간에서 시작하면 기존처럼 회전.
 * - 각 선은 시작 지점의 메시(anchor) 로컬 좌표로 저장되어 메시 이동/회전을 따라감.
 * - 선 굵기는 화면 픽셀 기준(Line2), 표면 법선 방향으로 살짝 띄워 z-fighting 방지.
 * - 저장 기능 없음: 모델을 새로 불러오면 선은 초기화됨.
 */
export default class SurfacePenTool {
    constructor({ scene, camera, renderer, isMobile = false }) {
        this.scene = scene;
        this.camera = camera;
        this.renderer = renderer;
        this.isMobile = isMobile;

        this.enabled = false;
        this.liverOnly = true;
        this.color = PEN_PALETTE[0];
        this.lineWidth = isMobile ? 4 : 3; // px (슬라이더로 조절, 새로 긋는 선에 적용)

        this.strokes = [];
        this.current = null;
        this.nextId = 1;

        this.raycaster = new THREE.Raycaster();
        this.ndc = new THREE.Vector2();
        this.resolution = new THREE.Vector2();
        this.lastScreen = new THREE.Vector2();

        this.group = new THREE.Group();
        this.group.name = ""; // 다른 도구들의 이름 기반 메시 탐색에서 제외
        this.group.userData.isSurfacePenGroup = true;
        this.scene.add(this.group);

        this.onPointerDown = this.onPointerDown.bind(this);
        this.onPointerMove = this.onPointerMove.bind(this);
        this.onPointerUp = this.onPointerUp.bind(this);
        this.onKeyDown = this.onKeyDown.bind(this);
        this.swallowClick = this.swallowClick.bind(this);
        this.onDocPointerDown = this.onDocPointerDown.bind(this);
        this.positionPanel = this.positionPanel.bind(this);

        this.panel = this.createPanel();
    }

    // ------------------------------------------------------------------ 모드

    enable() {
        if (this.enabled) return;
        this.enabled = true;
        window.addEventListener("pointerdown", this.onPointerDown, true);
        window.addEventListener("keydown", this.onKeyDown);
        window.addEventListener("resize", this.positionPanel);
        this.renderer.domElement.style.cursor = "crosshair";
        this.panel.style.display = "flex";
        this.positionPanel();
        this.updatePanel();
    }

    disable() {
        if (!this.enabled) return;
        this.finishStroke();
        this.enabled = false;
        window.removeEventListener("pointerdown", this.onPointerDown, true);
        window.removeEventListener("keydown", this.onKeyDown);
        window.removeEventListener("resize", this.positionPanel);
        this.renderer.domElement.style.cursor = "";
        this.panel.style.display = "none";
        this.togglePalette(false);
    }

    // ------------------------------------------------------------------ 입력

    onPointerDown(event) {
        if (event.target !== this.renderer.domElement) return;

        // 그리는 중 두 번째 손가락 등 추가 포인터는 무시 (컨트롤로 넘기지 않음)
        if (this.current) {
            event.stopImmediatePropagation();
            event.preventDefault();
            return;
        }
        if (event.button !== 0) return; // 우클릭/휠 클릭은 팬 등 기존 동작 유지
        this.togglePalette(false);

        const hit = this.raycastAt(event.clientX, event.clientY);
        if (!hit) return; // 빈 공간 → 회전 컨트롤로 전달

        event.stopImmediatePropagation();
        event.preventDefault();

        this.beginStroke(hit, event);
    }

    onPointerMove(event) {
        if (!this.current || event.pointerId !== this.current.pointerId) return;
        event.stopImmediatePropagation();
        event.preventDefault();

        // 빠르게 움직여 샘플 간격이 벌어지면 화면 공간에서 보간하여 레이캐스트
        // → 선이 표면을 관통하는 직선 구간이 생기지 않도록 함
        const x = event.clientX;
        const y = event.clientY;
        const dist = Math.hypot(x - this.lastScreen.x, y - this.lastScreen.y);
        const steps = Math.max(1, Math.ceil(dist / 4));
        for (let i = 1; i <= steps; i++) {
            const t = i / steps;
            const sx = this.lastScreen.x + (x - this.lastScreen.x) * t;
            const sy = this.lastScreen.y + (y - this.lastScreen.y) * t;
            const hit = this.raycastAt(sx, sy);
            if (hit) this.addSample(hit);
        }
        this.lastScreen.set(x, y);
        this.refreshLine(this.current);
    }

    onPointerUp(event) {
        if (!this.current || event.pointerId !== this.current.pointerId) return;
        event.stopImmediatePropagation();
        this.finishStroke();
        // 드래그 직후 발생하는 click이 툴팁/선택 동작을 일으키지 않도록 한 번 차단
        window.addEventListener("click", this.swallowClick, true);
        setTimeout(() => window.removeEventListener("click", this.swallowClick, true), 0);
    }

    swallowClick(event) {
        event.stopImmediatePropagation();
        event.preventDefault();
        window.removeEventListener("click", this.swallowClick, true);
    }

    onKeyDown(event) {
        const tag = event.target?.tagName;
        if (tag === "INPUT" || tag === "TEXTAREA") return;
        if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z") {
            event.preventDefault();
            this.undo();
        }
    }

    // ------------------------------------------------------------------ 레이캐스트

    getTargetMeshes() {
        const all = [];
        this.scene.traverse((obj) => {
            if (
                obj.isMesh &&
                !(obj instanceof Line2) &&
                obj.name &&
                obj.type !== "TransformControlsPlane" &&
                this.isEffectivelyVisible(obj)
            ) {
                all.push(obj);
            }
        });
        if (!this.liverOnly) return all;
        const liver = all.filter((m) => SurfacePenTool.isLiverName(m.name));
        return liver.length > 0 ? liver : all; // 간 메시가 없는 모델이면 전체 허용
    }

    static isLiverName(name) {
        const lower = name.toLowerCase();
        if (lower.includes("vol")) return false;
        return LIVER_KEYWORDS.some((k) => lower.includes(k.toLowerCase()));
    }

    isEffectivelyVisible(obj) {
        for (let o = obj; o; o = o.parent) {
            if (!o.visible) return false;
        }
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        return mats.some((m) => m && m.visible !== false && (m.opacity ?? 1) > 0.02);
    }

    raycastAt(clientX, clientY, targets = null) {
        const rect = this.renderer.domElement.getBoundingClientRect();
        this.ndc.set(
            ((clientX - rect.left) / rect.width) * 2 - 1,
            -((clientY - rect.top) / rect.height) * 2 + 1
        );
        this.raycaster.setFromCamera(this.ndc, this.camera);
        const hits = this.raycaster.intersectObjects(targets || this.getTargetMeshes(), false);
        return hits.find((h) => h.face) || null;
    }

    /** 교차 결과에서 카메라를 향하는 월드 법선을 구함 */
    worldNormalOf(hit, rayDir) {
        const n = hit.face.normal.clone();
        const normalMatrix = new THREE.Matrix3().getNormalMatrix(hit.object.matrixWorld);
        n.applyMatrix3(normalMatrix).normalize();
        if (n.dot(rayDir) > 0) n.negate(); // 양면 메시 대응
        return n;
    }

    // ------------------------------------------------------------------ 스트로크

    beginStroke(hit, event) {
        const anchor = hit.object;
        const scale = this.computeSceneScale();
        this.current = {
            id: this.nextId++,
            anchor,
            anchorName: anchor.name,
            color: this.color,
            width: this.lineWidth,
            points: [], // anchor 로컬 좌표
            normals: [], // anchor 로컬 법선 (그리는 동안만 사용)
            pointerId: event.pointerId,
            minSpacing: scale * 0.002,
            offset: scale * 0.0015,
            line: null,
        };
        this.lastScreen.set(event.clientX, event.clientY);

        window.addEventListener("pointermove", this.onPointerMove, true);
        window.addEventListener("pointerup", this.onPointerUp, true);
        window.addEventListener("pointercancel", this.onPointerUp, true);

        this.addSample(hit);
        this.current.line = this.createLine(this.current);
        this.refreshLine(this.current);
    }

    addSample(hit) {
        const s = this.current;
        const nWorld = this.worldNormalOf(hit, this.raycaster.ray.direction);
        const pWorld = hit.point.clone().addScaledVector(nWorld, s.offset);

        const pLocal = s.anchor.worldToLocal(pWorld.clone());
        const last = s.points[s.points.length - 1];
        if (last) {
            const lastWorld = s.anchor.localToWorld(last.clone());
            if (lastWorld.distanceTo(pWorld) < s.minSpacing) return;
        }
        const inv = new THREE.Matrix3().getNormalMatrix(s.anchor.matrixWorld).invert();
        s.points.push(pLocal);
        s.normals.push(nWorld.clone().applyMatrix3(inv).normalize());
    }

    finishStroke() {
        const s = this.current;
        if (!s) return;
        this.current = null;
        window.removeEventListener("pointermove", this.onPointerMove, true);
        window.removeEventListener("pointerup", this.onPointerUp, true);
        window.removeEventListener("pointercancel", this.onPointerUp, true);

        if (s.points.length < 2) {
            this.disposeLine(s);
            return;
        }
        this.smoothAndReproject(s);
        delete s.normals;
        delete s.pointerId;
        this.refreshLine(s);
        this.strokes.push(s);
        this.updatePanel();
    }

    /**
     * 손떨림 보정: 라플라시안 스무딩 후 각 점을 다시 표면으로 투영.
     * 양 끝점은 고정.
     */
    smoothAndReproject(s) {
        const pts = s.points;
        if (pts.length < 3) return;
        for (let iter = 0; iter < 3; iter++) {
            const prev = pts.map((p) => p.clone());
            for (let i = 1; i < pts.length - 1; i++) {
                pts[i].copy(prev[i])
                    .multiplyScalar(0.5)
                    .addScaledVector(prev[i - 1], 0.25)
                    .addScaledVector(prev[i + 1], 0.25);
            }
        }

        const targets = this.getTargetMeshes();
        const normalMatrix = new THREE.Matrix3().getNormalMatrix(s.anchor.matrixWorld);
        const reach = s.offset * 20;
        for (let i = 0; i < pts.length; i++) {
            const pWorld = s.anchor.localToWorld(pts[i].clone());
            const nWorld = s.normals[i].clone().applyMatrix3(normalMatrix).normalize();
            const origin = pWorld.clone().addScaledVector(nWorld, reach * 0.5);
            this.raycaster.set(origin, nWorld.clone().negate());
            this.raycaster.far = reach;
            const hit = this.raycaster.intersectObjects(targets, false).find((h) => h.face);
            this.raycaster.far = Infinity;
            if (!hit) continue;
            const nHit = this.worldNormalOf(hit, this.raycaster.ray.direction);
            const snapped = hit.point.addScaledVector(nHit, s.offset);
            pts[i].copy(s.anchor.worldToLocal(snapped));
        }
    }

    computeSceneScale() {
        const box = new THREE.Box3();
        this.getTargetMeshes().forEach((m) => box.expandByObject(m));
        if (box.isEmpty()) return 100;
        return box.getSize(new THREE.Vector3()).length();
    }

    // ------------------------------------------------------------------ 렌더링

    createLine(stroke) {
        const material = new LineMaterial({
            color: new THREE.Color(stroke.color),
            linewidth: stroke.width,
            worldUnits: false,
            depthTest: true,
            transparent: false,
        });
        material.userData.isSurfacePenMaterial = true;
        this.ensureGroupInScene();

        const line = new Line2(new LineGeometry(), material);
        line.name = "";
        line.userData.isSurfacePenStroke = true;
        line.frustumCulled = false;
        line.raycast = () => {}; // 다른 도구의 레이캐스트에 걸리지 않도록
        line.matrixAutoUpdate = false;
        line.matrixWorldAutoUpdate = false;
        line.onBeforeRender = (renderer) => {
            // anchor 메시를 따라 이동 + 화면 해상도에 맞춰 선 굵기 유지
            if (stroke.anchor) line.matrixWorld.copy(stroke.anchor.matrixWorld);
            renderer.getSize(this.resolution);
            material.resolution.copy(this.resolution);
        };
        this.group.add(line);
        return line;
    }

    /** ModelLoader.clearScene()가 씬 자식을 비우므로 그릴 때마다 그룹이 씬에 있는지 확인 */
    ensureGroupInScene() {
        if (this.group.parent !== this.scene) this.scene.add(this.group);
    }

    refreshLine(stroke) {
        if (!stroke.line) return;
        const pts = stroke.points.length === 1
            ? [stroke.points[0], stroke.points[0]]
            : stroke.points;
        const flat = new Float32Array(pts.length * 3);
        pts.forEach((p, i) => p.toArray(flat, i * 3));
        const geometry = new LineGeometry();
        geometry.setPositions(flat);
        stroke.line.geometry.dispose();
        stroke.line.geometry = geometry;
    }

    disposeLine(stroke) {
        if (!stroke.line) return;
        this.group.remove(stroke.line);
        stroke.line.geometry.dispose();
        stroke.line.material.dispose();
        stroke.line = null;
    }

    // ------------------------------------------------------------------ 편집

    undo() {
        const s = this.strokes.pop();
        if (!s) return;
        this.disposeLine(s);
        this.updatePanel();
    }

    clearAll() {
        this.finishStroke();
        this.strokes.forEach((s) => this.disposeLine(s));
        this.strokes = [];
        this.updatePanel();
    }

    /** 모델 로드 직후 호출: 이전 모델에 그린 선 정리 */
    onModelLoaded() {
        this.clearAll();
        this.ensureGroupInScene();
    }

    // ------------------------------------------------------------------ UI

    createPanel() {
        const panel = document.createElement("div");
        panel.id = "surface-pen-panel";
        Object.assign(panel.style, {
            display: "none",
            position: "fixed",
            left: "50%",
            bottom: "96px",
            transform: "translateX(-50%)",
            zIndex: "950",
            alignItems: "center",
            gap: "10px",
            padding: "8px 12px",
            borderRadius: "0.75rem",
            backgroundColor: "rgba(0, 0, 0, 0.6)",
            backdropFilter: "blur(6px)",
            WebkitBackdropFilter: "blur(6px)",
            color: "#fff",
            fontSize: "13px",
            userSelect: "none",
            flexWrap: "wrap",
            justifyContent: "center",
            maxWidth: "calc(100vw - 32px)",
            boxSizing: "border-box",
        });
        // 패널 위 입력이 3D 캔버스/컨트롤로 전달되지 않도록
        panel.addEventListener("pointerdown", (e) => e.stopPropagation());

        // --- 색상: 현재 색 버튼 → 팔레트 팝오버
        const colorWrap = document.createElement("div");
        colorWrap.style.position = "relative";

        this.colorButton = document.createElement("button");
        this.colorButton.type = "button";
        this.colorButton.title = "펜 색상";
        this.colorButton.setAttribute("aria-label", "Pen color");
        this.colorButton.setAttribute("aria-haspopup", "true");
        Object.assign(this.colorButton.style, {
            width: "28px",
            height: "28px",
            borderRadius: "50%",
            border: "2px solid #fff",
            cursor: "pointer",
            padding: "0",
            boxShadow: "0 0 0 1px rgba(0,0,0,0.4)",
        });
        this.colorButton.onclick = () => this.togglePalette();
        colorWrap.appendChild(this.colorButton);

        this.palette = this.createPalette();
        colorWrap.appendChild(this.palette);
        panel.appendChild(colorWrap);

        panel.appendChild(this.makeDivider());

        // --- 브러시 크기 슬라이더
        const sizeWrap = document.createElement("label");
        Object.assign(sizeWrap.style, { display: "flex", alignItems: "center", gap: "8px" });
        sizeWrap.title = "브러시 크기 (새로 긋는 선에 적용)";

        this.sizePreview = document.createElement("span");
        Object.assign(this.sizePreview.style, {
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            width: `${MAX_WIDTH + 4}px`,
            height: `${MAX_WIDTH + 4}px`,
        });
        this.sizeDot = document.createElement("span");
        this.sizeDot.style.borderRadius = "50%";
        this.sizePreview.appendChild(this.sizeDot);

        this.sizeInput = document.createElement("input");
        this.sizeInput.type = "range";
        this.sizeInput.min = String(MIN_WIDTH);
        this.sizeInput.max = String(MAX_WIDTH);
        this.sizeInput.step = "1";
        this.sizeInput.value = String(this.lineWidth);
        this.sizeInput.setAttribute("aria-label", "Brush size");
        Object.assign(this.sizeInput.style, { width: "96px", cursor: "pointer", accentColor: "#fff" });
        this.sizeInput.oninput = () => {
            this.lineWidth = Number(this.sizeInput.value);
            this.updatePanel();
        };

        this.sizeLabel = document.createElement("span");
        Object.assign(this.sizeLabel.style, { minWidth: "30px", fontVariantNumeric: "tabular-nums" });

        sizeWrap.append(this.sizePreview, this.sizeInput, this.sizeLabel);
        panel.appendChild(sizeWrap);

        panel.appendChild(this.makeDivider());

        // --- 간만 그리기
        const liverLabel = document.createElement("label");
        Object.assign(liverLabel.style, { display: "flex", alignItems: "center", gap: "4px", cursor: "pointer" });
        this.liverOnlyInput = document.createElement("input");
        this.liverOnlyInput.type = "checkbox";
        this.liverOnlyInput.checked = this.liverOnly;
        this.liverOnlyInput.onchange = () => {
            this.liverOnly = this.liverOnlyInput.checked;
        };
        liverLabel.append(this.liverOnlyInput, document.createTextNode("Liver only"));
        liverLabel.title = "간 실질 메시에만 그리기 (앞의 혈관/종양 무시)";
        panel.appendChild(liverLabel);

        panel.appendChild(this.makeDivider());

        this.undoBtn = this.makeTextButton("Undo", () => this.undo(), "마지막 선 지우기 (Ctrl+Z)");
        this.clearBtn = this.makeTextButton("Clear", () => {
            if (this.strokes.length && confirm("그린 선을 모두 지울까요?")) this.clearAll();
        }, "모든 선 지우기");
        panel.append(this.undoBtn, this.clearBtn);

        document.body.appendChild(panel);
        return panel;
    }

    createPalette() {
        const pop = document.createElement("div");
        Object.assign(pop.style, {
            display: "none",
            position: "absolute",
            bottom: "calc(100% + 12px)",
            left: "50%",
            transform: "translateX(-50%)",
            padding: "10px",
            borderRadius: "0.75rem",
            backgroundColor: "rgba(20, 20, 22, 0.92)",
            backdropFilter: "blur(6px)",
            WebkitBackdropFilter: "blur(6px)",
            boxShadow: "0 6px 20px rgba(0,0,0,0.35)",
            gridTemplateColumns: "repeat(4, 26px)",
            gap: "8px",
        });
        pop.setAttribute("role", "listbox");

        this.swatches = PEN_PALETTE.map((color) => {
            const b = document.createElement("button");
            b.type = "button";
            b.title = color;
            b.setAttribute("role", "option");
            b.setAttribute("aria-label", `Pen color ${color}`);
            Object.assign(b.style, {
                width: "26px",
                height: "26px",
                borderRadius: "50%",
                border: "2px solid transparent",
                background: color,
                cursor: "pointer",
                padding: "0",
                boxShadow: "inset 0 0 0 1px rgba(255,255,255,0.25)",
            });
            b.onclick = () => this.setColor(color, true);
            pop.appendChild(b);
            return b;
        });

        // 사용자 지정 색 (브라우저 기본 색 선택기)
        const custom = document.createElement("label");
        custom.title = "사용자 지정 색";
        Object.assign(custom.style, {
            gridColumn: "1 / -1",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "8px",
            marginTop: "2px",
            fontSize: "12px",
            color: "rgba(255,255,255,0.85)",
            cursor: "pointer",
        });
        this.customColorInput = document.createElement("input");
        this.customColorInput.type = "color";
        this.customColorInput.value = this.color;
        Object.assign(this.customColorInput.style, {
            width: "40px",
            height: "24px",
            padding: "0",
            border: "none",
            background: "transparent",
            cursor: "pointer",
        });
        this.customColorInput.oninput = () => this.setColor(this.customColorInput.value, false);
        custom.append(document.createTextNode("Custom"), this.customColorInput);
        pop.appendChild(custom);

        return pop;
    }

    setColor(color, closePalette) {
        this.color = color;
        if (closePalette) this.togglePalette(false);
        this.updatePanel();
    }

    togglePalette(force) {
        if (!this.palette) return;
        const open = force ?? this.palette.style.display === "none";
        this.palette.style.display = open ? "grid" : "none";
        this.colorButton?.setAttribute("aria-expanded", String(open));
        if (open) document.addEventListener("pointerdown", this.onDocPointerDown, true);
        else document.removeEventListener("pointerdown", this.onDocPointerDown, true);
    }

    onDocPointerDown(event) {
        if (!this.palette.parentElement.contains(event.target)) this.togglePalette(false);
    }

    /** 하단 툴바를 가리지 않도록 툴바 바로 위에 패널 배치 */
    positionPanel() {
        const anchor = document.getElementById("surface-pen");
        const top = anchor?.getBoundingClientRect().top;
        const bottom = top && top > 0 ? window.innerHeight - top + 12 : 96;
        this.panel.style.bottom = `${Math.round(bottom)}px`;
    }

    makeDivider() {
        const d = document.createElement("span");
        Object.assign(d.style, { width: "1px", height: "18px", background: "rgba(255,255,255,0.3)" });
        return d;
    }

    makeTextButton(label, onClick, title) {
        const b = document.createElement("button");
        b.type = "button";
        b.textContent = label;
        b.title = title;
        Object.assign(b.style, {
            background: "rgba(255,255,255,0.12)",
            color: "#fff",
            border: "none",
            borderRadius: "6px",
            padding: "4px 10px",
            fontSize: "13px",
            cursor: "pointer",
        });
        b.onclick = onClick;
        return b;
    }

    updatePanel() {
        if (!this.swatches) return;
        const current = this.color.toLowerCase();
        this.colorButton.style.background = this.color;
        this.swatches.forEach((b, i) => {
            const selected = PEN_PALETTE[i] === current;
            b.style.borderColor = selected ? "#fff" : "transparent";
            b.setAttribute("aria-selected", String(selected));
        });
        this.customColorInput.value = /^#[0-9a-f]{6}$/i.test(this.color) ? this.color : "#ff3b30";

        this.sizeInput.value = String(this.lineWidth);
        this.sizeLabel.textContent = `${this.lineWidth}px`;
        Object.assign(this.sizeDot.style, {
            width: `${this.lineWidth}px`,
            height: `${this.lineWidth}px`,
            background: this.color,
            boxShadow: "0 0 0 1px rgba(255,255,255,0.5)",
        });

        const empty = this.strokes.length === 0;
        [this.undoBtn, this.clearBtn].forEach((b) => {
            b.disabled = empty;
            b.style.opacity = empty ? "0.4" : "1";
            b.style.cursor = empty ? "default" : "pointer";
        });
    }

    dispose() {
        this.disable();
        this.clearAll();
        this.scene.remove(this.group);
        this.togglePalette(false);
        this.panel.remove();
    }
}
