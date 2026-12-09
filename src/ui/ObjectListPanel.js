
// ui/ObjectListPanel.js
import {
    LIVER_KEYWORDS,
    VESSEL_KEYWORDS,
    PRIMARY_EXCLUDE_KEYWORDS,
    EXCLUDE_KEYWORDS,
    LOBE_GROUP_KEYWORDS,
    LOBE_SEGMENT_TOKEN_PATTERN,
    ARTERY_GROUP_KEYWORDS,
    VEIN_GROUP_KEYWORDS,
    BRONCHUS_GROUP_KEYWORDS,
    CANCER_GROUP_KEYWORDS,
    isOpacityControllableMeshName,
    Constants,
} from "../utils/Constants.js";
import { compareLungMeshes, getLungCategory, isGgoMeshName, isLungModel, isNoduleMarginMeshName, getNoduleMarginValue, LUNG_CATEGORY_ORDER } from '../utils/lungStructures.js';
import { isHccMaterialMesh } from '../materials/HccMaterial.js';
import { MyomectomyFocus, supportsMyomectomyFocus } from '../utils/myomectomyFocus.js';
import { isMassMeshName } from '../utils/massNames.js';

function getOpacityState(opacity) {
    if (opacity >= 0.9) return 0;
    if (opacity >= 0.5) return 1;
    return opacity > 0 ? 2 : 3;
}

function getFirstMaterialOpacity(material) {
    return (Array.isArray(material) ? material[0] : material)?.opacity ?? 1;
}

export class ObjectListPanel {
    constructor({ liverViewer, panelManager, isDarkMode }) {
        // 전체 토글 시 직전 상태 저장용 Map
        // key: meshId + '_' + materialIndex, value: { opacity, transparent, side, visible }
        this._meshMaterialPrevStateMap = new Map();
        // 개별 메쉬 opacity 저장용 Map (개별 토글에서 사용)
        this._meshOpacityMap = new Map();
        // 모든 mesh에 대해 material clone 및 opacity/visible 상태 저장
        if (liverViewer && liverViewer.scene) {
            liverViewer.scene.traverse(obj => {
                if (obj.isMesh) {
                    const materials = Array.isArray(obj.material)
                        ? obj.material.map((mat) => mat.clone())
                        : [obj.material.clone()];
                    obj.material = Array.isArray(obj.material) ? materials : materials[0];

                    materials.forEach((mat) => {
                        this._ensureMaterialRenderBase(mat);
                    });

                    obj.userData.originalOpacity = materials[0]?.opacity ?? 1;
                    obj.userData.wasVisible = obj.visible;
                }
            });
        }
        // 기존 패널 제거
        const existingPanels = document.querySelectorAll(".object-list-panel");
        existingPanels.forEach((panel) => panel.remove());

        const existingToggles = document.querySelectorAll(
            ".object-list-toggle"
        );
        existingToggles.forEach((toggle) => toggle.remove());

        this.liverViewer = liverViewer;
        this.panelManager = panelManager;
        this.isDarkMode = isDarkMode;
        this.isOpen = false;
        this.position = "left";
        this.objects = new Map();

        // 패널 생성 시 클래스 추가
        this.panel = this.createPanel();
        this.panel.classList.add("object-list-panel");
        this.contentContainer = null;

        // 토글 버튼 생성 시 클래스 추가
        this.toggleContainer = this.createToggleContainer();
        this.toggleContainer.classList.add("object-list-toggle");

        this.setupPanel();
        this.setupToggleEvents();

        // DOM에 추가
        document.body.appendChild(this.panel);
        document.body.appendChild(this.toggleContainer);

        // panelManager 등록
        if (this.panelManager) {
            this.panelManager.registerPanel(this, "left");
        }

        this.onToggleObject = null;
        this.allObjectsVisible = true; // 모든 메쉬의 현재 상태를 저장하는 변수

        // 계층 구조 정보를 저장할 Map 추가
        this.meshHierarchyMap = new Map();

        this.meshTooltip = null; // MeshTooltip 참조 추가

        // MeshLabelManager 참조 추가
        this.labelManager = liverViewer?.labelManager;

        // 드래그 스크롤 이벤트 리스너 참조 저장
        this.dragScrollHandlers = null;

        // mesh별 material별 초기 렌더링 상태 저장용 Map
        // key: meshId + '_' + materialIndex, value: { opacity, transparent, side, visible }
        this._meshMaterialInitialStateMap = new Map();

        // 서랍형(접기/펼치기) 섹션(카테고리/그룹)의 펼침 상태 저장용 Map
        // key: 섹션 id (예: "category:lobes", "group:Volumes"), value: boolean
        this.sectionExpandedState = new Map();
        this.myomectomyFocus = new MyomectomyFocus();
    }

    _ensureMaterialRenderBase(material) {
        if (!material) return;
        material.userData = material.userData || {};
        if (material.userData._baseTransparent === undefined) {
            material.userData._baseTransparent = material.transparent;
        }
        if (material.userData._baseDepthWrite === undefined) {
            material.userData._baseDepthWrite = material.depthWrite;
        }
        if (material.userData.originalOpacity === undefined) {
            material.userData.originalOpacity = material.opacity;
        }
    }

    _applyOpacityPreservingRenderMode(material, opacity) {
        if (!material) return;
        this._ensureMaterialRenderBase(material);

        material.opacity = opacity;
        if (material.userData.isGgoMaterial) {
            material.transparent = true;
            material.depthWrite = false;
            material.needsUpdate = true;
            return;
        }

        if (opacity < 1) {
            material.transparent = true;
            if (material.userData._baseTransparent === false) {
                material.depthWrite = false;
            }
        } else {
            material.transparent = material.userData._baseTransparent;
            material.depthWrite = material.userData._baseDepthWrite;
        }

        material.needsUpdate = true;
    }

    initialize() {
        console.log("Initializing ObjectListPanel");
        this.clearObjectList();
    }

    clearObjectList() {
        console.log("Clearing object list");
        if (this.contentContainer) {
            while (this.contentContainer.firstChild) {
                this.contentContainer.removeChild(
                    this.contentContainer.firstChild
                );
            }
        }
        this.objects.clear(); // objects Map도 초기화
    }

    // nodule margin 메시가 여러 개 있을 때 기본으로 하나만(이름에 "20"이 붙은 메시 우선) 보이도록 설정.
    // mesh.userData 플래그로 모델(메시 인스턴스)당 한 번만 적용되며, 이후 사용자가 수동으로 전환한 상태는 유지됨.
    _applyNoduleMarginDefaults(meshes) {
        const marginMeshes = (meshes || []).filter(
            (mesh) => mesh && mesh.name && isNoduleMarginMeshName(mesh.name)
        );
        if (marginMeshes.length < 2) return;
        if (marginMeshes.every((mesh) => mesh.userData?._noduleMarginExclusiveApplied)) return;

        let selected = marginMeshes.find((mesh) => getNoduleMarginValue(mesh.name) === 20);
        if (!selected) {
            selected = marginMeshes.find((mesh) => mesh.visible) || marginMeshes[0];
        }
        marginMeshes.forEach((mesh) => {
            mesh.visible = mesh === selected;
            mesh.userData = mesh.userData || {};
            mesh.userData._noduleMarginExclusiveApplied = true;
        });
    }

    // nodule margin 메시 중 하나를 켰을 때 나머지 margin 메시들을 자동으로 꺼서 서로 배타적으로 동작하게 함
    _applyNoduleMarginExclusivity(selectedName) {
        const rowByMeshId = new Map();
        this.contentContainer.querySelectorAll('[data-mesh-id]').forEach((row) => {
            rowByMeshId.set(row.getAttribute('data-mesh-id'), row);
        });
        this.objects.forEach((mesh, meshId) => {
            if (meshId === selectedName || !mesh || !mesh.visible) return;
            if (!isNoduleMarginMeshName(meshId)) return;
            const row = rowByMeshId.get(meshId);
            if (row && typeof row.setVisibility === 'function') {
                row.setVisibility(false);
            } else {
                mesh.visible = false;
                if (this.onToggleObject) this.onToggleObject(meshId, false);
            }
        });
    }

    // 오브젝트 정렬 순서 정의
    getObjectSortOrder(name) {
                // 그룹들을 맨 위에 배치
                if (name === "Right Group") return -3;
                if (name === "Left Group") return -2;
                if (name === "Superior Rectal") return -1;
                
                // colectomy 수술 케이스 우선순위
                const colectomyOrder = [
                    "colon",
                    "Mesorectum",
                    "TME plane_L",
                    "TME plane_R",
                    "Urinary_Bladder",
                    "Ureter",
                    "Prostate",
                    "Vas_Deferens",
                    "Common_Iliiac_Artery",
                    "Common_Illiac_Vein",
                    "Superior Rectal",
                    "Levator_ani",
                    "Obturator_Internus Muscle"
                ];
                // 언더바 제거 후 비교
                const normalized = name.replace(/_/g, " ");
                const idx = colectomyOrder.findIndex(
                    (item) => normalized.toLowerCase() === item.replace(/_/g, " ").toLowerCase()
                );
                if (idx !== -1) return idx;
        const lowerName = name.toLowerCase();

        // vol이 포함된 메시는 가장 마지막으로
        if (lowerName.includes("vol")) return 1000;

        // 간 관련 키워드 체크
        if (
            LIVER_KEYWORDS.some((keyword) =>
                lowerName.includes(keyword.toLowerCase())
            )
        )
            return 0;

        // 혈관 순서 체크
        if (VESSEL_KEYWORDS.some((keyword) => lowerName.includes(keyword))) {
            if (lowerName.includes("hv")) return 1;
            if (lowerName.includes("pv")) return 2;
            if (lowerName.includes("ha")) return 3;
            if (lowerName.includes("bd")) return 4;
        }

        // 기타 구조물 체크
        if (lowerName.includes("cancer")) return 5;
        if (lowerName.includes("cyst")) return 6;

        return 7;
    }

    // "Line 1314mm" / "Label 1314mm"처럼 export 과정에서 소수점이 유실된 계측 이름을
    // 화면 표시용으로만 복원 ("Line 13.14mm"). mesh.name 자체는 건드리지 않음
    static restoreMissingDecimalInMm(text) {
        return text.replace(/^(Line|Label)(\s+)(\d{3,})mm\b/i, (match, prefix, space, digits) => {
            const whole = digits.slice(0, -2);
            const decimals = digits.slice(-2);
            return `${prefix}${space}${whole}.${decimals}mm`;
        });
    }

    // 이름을 기반으로 탭 필터용 카테고리 결정 (Lobes/Arteries/Veins/Bronchus/Cancer)
    getMeshCategory(name) {
        if (this.isLungList) {
            return getLungCategory(this.objects.get(name) || { name });
        }
        const lowerName = name.toLowerCase();
        // nodule/nodule margin 계열은 Cancer 카테고리로 우선 분류
        if (CANCER_GROUP_KEYWORDS.some((keyword) => lowerName.includes(keyword.toLowerCase()))) {
            return "cancer";
        }
        // label/line 메시(주석용)는 Cancer 카테고리로 분류
        if (lowerName.includes("label") || lowerName.includes("line")) {
            return "cancer";
        }
        // arteries/veins/bronchus가 이름에 포함되면 해당 카테고리 우선 (예: S8_arteries)
        if (BRONCHUS_GROUP_KEYWORDS.some((keyword) => lowerName.includes(keyword.toLowerCase()))) {
            return "bronchus";
        }
        if (ARTERY_GROUP_KEYWORDS.some((keyword) => lowerName.includes(keyword.toLowerCase()))) {
            return "arteries";
        }
        if (VEIN_GROUP_KEYWORDS.some((keyword) => lowerName.includes(keyword.toLowerCase()))) {
            return "veins";
        }
        if (LOBE_GROUP_KEYWORDS.some((keyword) => lowerName.includes(keyword.toLowerCase()))) {
            return "lobes";
        }
        // S1~S10(a/b/c) 등 폐구역 번호는 단어 단위로 정확히 일치할 때만 Lobes로 분류
        // (mass1처럼 이름에 "s1" 문자열이 우연히 포함되는 오탐 방지)
        const tokens = lowerName.split(/[^a-z0-9]+/i).filter(Boolean);
        if (tokens.some((token) => LOBE_SEGMENT_TOKEN_PATTERN.test(token))) {
            return "lobes";
        }
        // 위 카테고리 어디에도 속하지 않는 메시(예: 신장 kidney/cortex 등)는
        // 이름에 "right"/"left"가 포함되면 Right/Left 탭으로 분류
        if (lowerName.includes("right")) {
            return "right";
        }
        if (lowerName.includes("left")) {
            return "left";
        }
        return null;
    }

    // 탭 카테고리 표시 이름 (getMeshCategory 반환값 기준)
    static CATEGORY_LABELS = {
        lobes: "Lobes",
        arteries: "Arteries",
        veins: "Veins",
        bronchus: "Bronchus",
        cancer: "Cancer",
        right: "Right",
        left: "Left",
        other: "Other",
    };

    // 탭 정렬 순서 (All 다음 Right/Left가 가장 먼저 오도록 고정)
    static CATEGORY_ORDER = ["right", "left", "lobes", "arteries", "veins", "bronchus", "cancer"];

    getCategoryLabel(category) {
        if (this.isLungList && category === 'cancer') return 'Lesion Target';
        return ObjectListPanel.CATEGORY_LABELS[category] || category;
    }

    // 카테고리 탭 바 생성 (전체 목록은 그대로 두고 탭으로 필터링만 함)
    createCategoryTabBar(presentCategories) {
        const tabs = ["all", ...presentCategories];

        const tabBar = document.createElement("div");
        tabBar.classList.add("category-tab-bar");
        Object.assign(tabBar.style, {
            display: "flex",
            gap: "6px",
            flexWrap: "wrap",
            marginBottom: "15px",
        });

        tabs.forEach((key) => {
            const isActive = this.activeCategoryTab === key;
            const button = document.createElement("button");
            button.classList.add("category-tab-button");
            button.dataset.tabActive = isActive ? "1" : "0";
            button.type = 'button';
            button.setAttribute('aria-pressed', String(isActive));
            button.textContent = key === "all" ? "All" : this.getCategoryLabel(key);
            Object.assign(button.style, {
                padding: "5px 12px",
                fontSize: "12px",
                fontWeight: isActive ? "bold" : "normal",
                borderRadius: "12px",
                border: "none",
                cursor: "pointer",
                backgroundColor: isActive
                    ? Constants.COLORS.PRIMARY_ACCENT
                    : this.isDarkMode
                        ? "rgba(255, 255, 255, 0.12)"
                        : "rgba(0, 0, 0, 0.08)",
                color: isActive ? "#ffffff" : this.isDarkMode ? "white" : "black",
            });
            button.addEventListener("click", () => {
                this.activeCategoryTab = key;
                this.updateObjectList(this._lastMeshListForTabs || []);
                this.contentContainer.querySelector(`[data-category-filter="${key}"]`)?.focus();
            });
            button.dataset.categoryFilter = key;
            tabBar.appendChild(button);
        });

        return tabBar;
    }

    // 현재 카테고리에 속하는 mesh 목록 조회 (이름이 직접 매칭되지 않아도, 카테고리에 매칭되는
    // 부모 메쉬의 하위(자식) 메쉬라면 함께 포함)
    getCategoryMeshes(category) {
        const meshes = [];
        this.objects.forEach((mesh, id) => {
            if (this.meshBelongsToCategory(mesh, id, category)) {
                meshes.push(mesh);
            }
        });
        return meshes;
    }

    // 메쉬 자신 또는 조상(부모) 중 하나라도 카테고리에 매칭되면 true
    meshBelongsToCategory(mesh, name, category) {
        if (this.isLungList) return getLungCategory(mesh) === category;
        if (this.getMeshCategory(name) === category) return true;

        const scene = this.liverViewer?.scene;
        let parent = mesh.parent;
        while (parent && parent !== scene) {
            if (parent.name && this.getMeshCategory(parent.name) === category) {
                return true;
            }
            parent = parent.parent;
        }
        return false;
    }

    // 활성 탭(카테고리)에 속한 모든 mesh의 visibility를 한번에 토글
    toggleCategoryVisibility(category) {
        const meshes = this.getCategoryMeshes(category);
        if (meshes.length === 0) return;

        const allVisible = meshes.every((mesh) => mesh.visible);
        const newVisibility = !allVisible;

        meshes.forEach((mesh) => {
            mesh.visible = newVisibility;
            if (isHccMaterialMesh(mesh)) {
                this.onToggleObject?.(mesh.name, newVisibility);
                return;
            }

            const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
            if (!mesh.userData._originalOpacitySaved) {
                // opacity가 이미 0인 상태에서 캐프처되면 복원값이 영원히 0으로 고정되므로 방지
                const currentOpacity = mats[0]?.opacity ?? 1;
                mesh.userData._originalOpacity = currentOpacity > 0 ? currentOpacity : 1;
                mesh.userData._originalOpacitySaved = true;
            }
            const restoredOpacity = mesh.userData._originalOpacity !== undefined ? mesh.userData._originalOpacity : 1.0;
            mats.forEach((mat) => this._applyOpacityPreservingRenderMode(mat, newVisibility ? restoredOpacity : 0));

            if (this.onToggleObject) {
                this.onToggleObject(mesh.name, newVisibility, newVisibility ? restoredOpacity : 0);
            }
        });

        // 각 row의 visibility/opacity 아이콘을 정확히 반영하기 위해 리스트를 다시 그림
        this.updateObjectList(this._lastMeshListForTabs || []);
        this.contentContainer.querySelector(`[data-category="${category}"] button`)?.focus();
    }

    // 서랍형 섹션(카테고리/그룹)의 펼침 상태 조회. 최초 1회만 기본값을 사용하고,
    // 이후에는 사용자가 직접 토글한 상태를 재렌더링 후에도 그대로 유지함
    isSectionExpanded(sectionId, defaultExpanded) {
        if (!this.sectionExpandedState.has(sectionId)) {
            this.sectionExpandedState.set(sectionId, defaultExpanded);
        }
        return this.sectionExpandedState.get(sectionId);
    }

    // 서랍형 섹션 펼침/접기 토글
    // - 모바일: 화면 공간이 좁으므로 하나를 펼치면 같은 그룹의 나머지 섹션은 자동으로 닫힘(배타적 아코디언)
    // - 데스크탑: 여러 섹션을 동시에 펼쳐둘 수 있음
    toggleSection(sectionId, siblingSectionIds = []) {
        const wasExpanded = this.sectionExpandedState.get(sectionId) ?? false;
        const nextExpanded = !wasExpanded;
        const isMobile = Boolean(this.liverViewer?.toolbar?.isMobile);
        if (isMobile && nextExpanded) {
            siblingSectionIds.forEach((id) => {
                if (id !== sectionId) this.sectionExpandedState.set(id, false);
            });
        }
        this.sectionExpandedState.set(sectionId, nextExpanded);
    }

    // 서랍형 섹션을 토글하고 목록을 다시 그린 뒤, 방금 펼쳐진 섹션이 화면에 보이도록 스크롤 이동한다.
    // 모바일처럼 세로 공간이 좁아 펼쳐진 내용이 화면 밖으로 밀려나는 경우를 보완하기 위함
    // (헤더를 스크롤 영역 상단으로 당겨와 그 아래로 펼쳐지는 내용을 최대한 볼 수 있게 함)
    toggleSectionAndReveal(sectionId, siblingSectionIds = []) {
        this.toggleSection(sectionId, siblingSectionIds);
        this.updateObjectList(this._lastMeshListForTabs || []);
        if (this.sectionExpandedState.get(sectionId)) {
            requestAnimationFrame(() => {
                const el = this.contentContainer?.querySelector(`[data-section-id="${sectionId}"]`);
                el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            });
        }
    }

    // 서랍형 섹션 펼침/접기 화살표 아이콘 (펼침 상태에 따라 회전)
    getExpandIcon(expanded) {
        const iconColor = this.isDarkMode ? "white" : "black";
        return `<svg class="group-expand-icon" viewBox="0 0 24 24" width="18" height="18" fill="${iconColor}" style="transition: transform 0.2s ease; transform: rotate(${expanded ? 90 : 0}deg);">
                <path d="M8.59 16.59 13.17 12 8.59 7.41 10 6l6 6-6 6z"/>
            </svg>`;
    }

    // 활성 탭 전용 "전체 보이기/숨기기" 행 생성
    // options.expandable이 true면 접기/펼치기 화살표가 추가되고, 행(토글 버튼 제외) 클릭 시 onToggleExpand가 호출됨
    createCategoryToggleRow(category, options = {}) {
        const { expandable = false, expanded = false, onToggleExpand = null, countLabel = null, sectionId = null } = options;
        const meshes = this.getCategoryMeshes(category);
        const label = this.getCategoryLabel(category);
        const allVisible = meshes.length > 0 && meshes.every((mesh) => mesh.visible);

        const row = document.createElement("div");
        row.classList.add("category-toggle-row");
        row.dataset.category = category;
        if (sectionId) row.dataset.sectionId = sectionId;
        Object.assign(row.style, {
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            padding: "8px 8px",
            backgroundColor: this.isDarkMode
                ? "rgba(255, 255, 255, 0.08)"
                : "rgba(70, 70, 70, 0.08)",
            borderRadius: "5px",
            marginBottom: expandable && expanded ? "6px" : "15px",
            cursor: expandable ? "pointer" : "default",
        });

        const rowLeft = document.createElement("div");
        Object.assign(rowLeft.style, {
            display: "flex",
            alignItems: "center",
            gap: "4px",
            minWidth: "0",
        });

        if (expandable) {
            const chevron = document.createElement("span");
            chevron.classList.add("category-expand-chevron");
            chevron.style.display = "flex";
            chevron.innerHTML = this.getExpandIcon(expanded);
            rowLeft.appendChild(chevron);
        }

        const rowLabel = document.createElement("span");
        rowLabel.classList.add("category-toggle-label");
        rowLabel.textContent = countLabel ? `${label} · ${countLabel}` : `Toggle all ${label}`;
        Object.assign(rowLabel.style, {
            fontSize: "13px",
            fontWeight: "600",
            color: this.isDarkMode ? "white" : "black",
        });
        rowLeft.appendChild(rowLabel);

        const toggleButton = document.createElement("button");
        toggleButton.classList.add("category-toggle-visibility-btn");
        toggleButton.type = 'button';
        toggleButton.setAttribute('aria-label', `${allVisible ? 'Hide' : 'Show'} all ${label}`);
        toggleButton.setAttribute('aria-pressed', String(allVisible));
        toggleButton.innerHTML = this.getVisibilityIcon(allVisible);
        Object.assign(toggleButton.style, {
            background: "none",
            border: "none",
            cursor: "pointer",
            padding: "4px",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
        });
        toggleButton.addEventListener("click", (e) => {
            e.stopPropagation();
            this.toggleCategoryVisibility(category);
        });

        if (expandable) {
            row.setAttribute('role', 'button');
            row.tabIndex = 0;
            row.setAttribute('aria-expanded', String(expanded));
            row.addEventListener('click', () => onToggleExpand?.());
            row.addEventListener('keydown', (e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onToggleExpand?.();
                }
            });
        }

        row.appendChild(rowLeft);
        row.appendChild(toggleButton);
        return row;
    }

    setPlanningMode(active, options = {}) {
        this.isPlanningMode = Boolean(active);
        this.contentContainer.style.paddingBottom = active && this.liverViewer?.toolbar?.isMobile ? '100px' : '20px';
        this.activeCategoryTab = 'all';
        this.updateObjectList(this._lastMeshListForTabs || []);
        // 모델 로드 시 자동으로 Planning 모드가 활성화된 경우(options.autoActivated)에는
        // Mesh 목록(좌측) 패널을 자동으로 열지 않음 — 모바일에서 우측 패널만 열리는 게 자연스러움
        // (사용자가 직접 Planning 버튼을 눌러 활성화한 경우는 기존처럼 편의상 자동으로 열어줌)
        if (options.autoActivated) return;
        // 모바일에서 다른 패널(오른쪽 Volume 패널 등)이 이미 열려 있다면, 그 뒤에 이어서
        // Mesh 패널까지 자동으로 열 필요는 없음 (두 패널이 연달아 열리는 것을 방지)
        const isMobile = Boolean(this.liverViewer?.toolbar?.isMobile);
        const anotherPanelAlreadyOpen = isMobile && this.panelManager?.activePanel && this.panelManager.activePanel !== this;
        if (active && !this.isOpen && !anotherPanelAlreadyOpen) this.togglePanel?.();
    }

    renderLungList(meshes) {
        const eligible = meshes.filter(mesh => mesh.isMesh && mesh.material && mesh.name
            && !/^(XY|YZ|XZ|START|END|EMPTY|Camera|Light|Cube)$/i.test(mesh.name));
        const volumes = eligible.filter(mesh => /vol/i.test(mesh.name));
        const sorted = eligible.filter(mesh => !/vol/i.test(mesh.name)).sort(compareLungMeshes);
        eligible.forEach(mesh => this.objects.set(mesh.name, mesh));
        this.addToggleAllButton();
        const categories = [...LUNG_CATEGORY_ORDER, 'other'].filter(category =>
            sorted.some(mesh => getLungCategory(mesh) === category));
        if (this.activeCategoryTab !== 'all' && !categories.includes(this.activeCategoryTab)) this.activeCategoryTab = 'all';
        if (this.isPlanningMode) {
            const title = document.createElement('p');
            title.className = 'lung-planning-title';
            title.textContent = 'Planning · ROI vessel';
            Object.assign(title.style, { fontSize: '13px', fontWeight: '600', margin: '0 0 12px', color: this.isDarkMode ? '#ffffff' : '#222222' });
            this.contentContainer.appendChild(title);
        }
        if (categories.length) this.contentContainer.appendChild(this.createCategoryTabBar(categories));
        const selected = this.activeCategoryTab === 'all' ? categories : [this.activeCategoryTab];
        // "All" 탭에서는 카테고리별로 서랍형(접기/펼치기) 섹션을 렌더링 (모바일 화면 공간 절약용)
        const isAllTab = this.activeCategoryTab === 'all';
        const allSectionIds = categories.map(category => `category:${category}`);
        const isMobile = Boolean(this.liverViewer?.toolbar?.isMobile);
        selected.forEach(category => {
            const members = sorted.filter(mesh => getLungCategory(mesh) === category);
            let membersContainer = this.contentContainer;

            if (isAllTab) {
                const sectionId = `category:${category}`;
                const expanded = this.isSectionExpanded(sectionId, !isMobile);
                const heading = this.createCategoryToggleRow(category, {
                    expandable: true,
                    expanded,
                    countLabel: String(members.length),
                    sectionId,
                    onToggleExpand: () => this.toggleSectionAndReveal(sectionId, allSectionIds),
                });
                this.contentContainer.appendChild(heading);

                if (!expanded) return; // 접힌 섹션은 내부 mesh row 렌더링 생략

                const content = document.createElement('div');
                content.classList.add('category-section-content');
                Object.assign(content.style, { display: 'flex', flexDirection: 'column', marginBottom: '15px' });
                this.contentContainer.appendChild(content);
                membersContainer = content;
            } else {
                const heading = this.createCategoryToggleRow(category);
                heading.querySelector('.category-toggle-label').textContent = `${this.getCategoryLabel(category)} · ${members.length}`;
                this.contentContainer.appendChild(heading);
            }

            members.forEach(mesh => {
                const material = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
                const row = this.createControlRow({
                    name: mesh.name, id: mesh.name,
                    color: `#${material.color?.getHexString() || 'ffffff'}`,
                    visible: mesh.visible, opacity: material.opacity,
                    material: mesh.material, level: 0, parent: null,
                });
                row.dataset.lungCategory = category;
                row.querySelectorAll('button').forEach(button => {
                    const action = button.querySelector('.opacity-control-icon') ? 'Change opacity' : 'Toggle visibility';
                    button.setAttribute('aria-label', `${action}: ${mesh.name}`);
                });
                if (isGgoMeshName(mesh.name)) row.title = `${mesh.name} · GGO`;
                membersContainer.appendChild(row);
            });
        });
        if (volumes.length && this.activeCategoryTab === 'all') {
            const sectionId = 'group:Volumes';
            const expanded = this.isSectionExpanded(sectionId, !isMobile);
            this.contentContainer.appendChild(this.createControlRow({
                name: 'Volumes', id: 'Volumes', color: '#888888',
                visible: volumes.some(mesh => mesh.visible),
                opacity: volumes.reduce((sum, mesh) => sum + (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material).opacity, 0) / volumes.length,
                material: null, isVolumeGroup: true, volumeMeshes: volumes,
                expandable: true,
                expanded,
                sectionId,
                onToggleExpand: () => this.toggleSectionAndReveal(sectionId, [sectionId]),
            }));
            if (expanded) {
                volumes
                    .slice()
                    .sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true, sensitivity: 'base' }))
                    .forEach((mesh) => {
                        this.contentContainer.appendChild(this.createMeshControlRow(mesh, 1, "Volumes"));
                    });
            }
        }
    }

    updateObjectList(meshes) {
        console.log("Updating object list");
        this.clearObjectList();

        // nodule margin 메시들의 기본 가시성(20이 붙은 메시만 on)을 모델 로드당 1회 적용
        this._applyNoduleMarginDefaults(meshes);

        // 탭 필터용: 마지막으로 받은 mesh 목록 저장, 활성 탭은 최초 1회만 기본값 지정
        this._lastMeshListForTabs = meshes;
        this.isMyomectomyList = supportsMyomectomyFocus(this.liverViewer?.toolbar?.currentLoadedModel || '', meshes);
        if (this.activeCategoryTab === undefined) {
            this.activeCategoryTab = "all";
        }
        this.isLungList = isLungModel(this.liverViewer?.toolbar?.currentLoadedModel || '', meshes);
        this.panel.classList.toggle('lung-list', this.isLungList);
        this.contentContainer.style.scrollbarWidth = this.isLungList ? 'thin' : 'none';
        if (this.isLungList) {
            this.renderLungList(meshes);
            return;
        }

        // 필터링할 키워드 목록
        const excludeKeywords = [
            "XY",
            "YZ",
            "XZ",
            "START",
            "END",
            "EMPTY",
            "Camera",
            "Light",
            "Empty",
            "Cube",
        ];

        // 메쉬들을 필터링하고 계층 구조 맵 생성
        const hierarchyMap = new Map();
        const volMeshes = [];
        const rightMeshes = [];
        const leftMeshes = [];
        const superiorRectalMeshes = [];
        const massMeshes = [];
        const otherMeshes = [];

        meshes
            .filter(
                (mesh) =>
                    mesh.name &&
                    mesh.name.trim() !== "" &&
                    !excludeKeywords.some((keyword) =>
                        mesh.name.toUpperCase().includes(keyword.toUpperCase())
                    )
            )
            .forEach((mesh) => {
                const lowerName = mesh.name.toLowerCase();
                // 초기 렌더링 상태 저장 (최초 1회만)
                const id = mesh.name;
                const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
                materials.forEach((mat, idx) => {
                    const key = id + '_' + idx;
                    if (!this._meshMaterialInitialStateMap.has(key)) {
                        this._meshMaterialInitialStateMap.set(key, {
                            opacity: mat.opacity,
                            transparent: mat.transparent,
                            side: mat.side,
                            visible: mesh.visible
                        });
                    }
                });
                // vol이 포함된 메시는 별도로 저장
                if (isMassMeshName(mesh.name)) {
                    massMeshes.push(mesh);
                } else if (lowerName.includes("vol")) {
                    volMeshes.push(mesh);
                    console.log(`[Vol] ${mesh.name}`);
                } else if (mesh.name === "TME_plane_L" || mesh.name === "TME_plane_R") {
                    // TME plane_L과 TME plane_R은 그룹 분류에서 제외
                    otherMeshes.push(mesh);
                    console.log(`[TME Plane] ${mesh.name}`);
                } else if (lowerName.replace(/_/g, " ").includes("superior rectal")) {
                    // Superior Rectal Artery와 Superior Rectal Vein을 그룹으로
                    superiorRectalMeshes.push(mesh);
                    console.log(`[Superior Rectal] ${mesh.name}`);
                } else if (/_r\b/i.test(mesh.name)) {
                    rightMeshes.push(mesh);
                    console.log(`[Right Group] ${mesh.name}`);
                } else if (/_l\b/i.test(mesh.name)) {
                    leftMeshes.push(mesh);
                    console.log(`[Left Group] ${mesh.name}`);
                } else {
                    otherMeshes.push(mesh);
                    console.log(`[Other] ${mesh.name}`);
                }
            });

        if (massMeshes.length > 0) {
            hierarchyMap.set('Masses', {
                mesh: null, parent: null, children: [], level: 0,
                isCustomGroup: true, groupMeshes: massMeshes, groupType: 'mass',
            });
            massMeshes.forEach(mesh => this.objects.set(mesh.name, mesh));
        }
        // _R 그룹 추가
        if (rightMeshes.length > 0) {
            hierarchyMap.set("Right Group", {
                mesh: null,
                parent: null,
                children: [],
                level: 0,
                isCustomGroup: true,
                groupMeshes: rightMeshes,
                groupType: "right",
            });
            rightMeshes.forEach((mesh) => {
                this.objects.set(mesh.name, mesh);
            });
        }
        // _L 그룹 추가
        if (leftMeshes.length > 0) {
            hierarchyMap.set("Left Group", {
                mesh: null,
                parent: null,
                children: [],
                level: 0,
                isCustomGroup: true,
                groupMeshes: leftMeshes,
                groupType: "left",
            });
            leftMeshes.forEach((mesh) => {
                this.objects.set(mesh.name, mesh);
            });
        }
        // Superior Rectal 그룹 추가
        if (superiorRectalMeshes.length > 0) {
            hierarchyMap.set("Superior Rectal", {
                mesh: null,
                parent: null,
                children: [],
                level: 0,
                isCustomGroup: true,
                groupMeshes: superiorRectalMeshes,
                groupType: "superiorRectal",
            });
            superiorRectalMeshes.forEach((mesh) => {
                this.objects.set(mesh.name, mesh);
            });
        }
        // 기타 메쉬들 추가 (lobes/arteries/veins/bronchus 카테고리는 탭 필터링용으로만 태그, 개별 row는 그대로 유지)
        otherMeshes.forEach((mesh) => {
            hierarchyMap.set(mesh.name, {
                mesh: mesh,
                parent: mesh.parent?.name,
                children: [],
                level: 0,
                category: this.getMeshCategory(mesh.name),
            });
            this.objects.set(mesh.name, mesh);
        });

        // vol 메시들이 있으면 "Volumes" 그룹 생성 (하위 볼륨들은 리스트에 표시하지 않음)
        if (volMeshes.length > 0) {
            // Volumes 그룹을 가상 부모로 생성 (실제 메시는 없지만 UI에서 그룹으로 표시)
            hierarchyMap.set("Volumes", {
                mesh: null, // 가상 그룹이므로 실제 메시는 없음
                parent: null,
                children: [], // 하위 볼륨들은 표시하지 않으므로 children 비움
                level: 0,
                isVolumeGroup: true, // Volumes 그룹임을 표시
                volumeMeshes: volMeshes, // vol 메시들 저장 (제어용)
            });

            // vol 메시들은 hierarchyMap에 추가하지 않음 (리스트에 표시하지 않음)
            // 하지만 objects Map에는 추가하여 제어 가능하도록 함
            volMeshes.forEach((mesh) => {
                this.objects.set(mesh.name, mesh);
            });
        }

        // 부모-자식 관계 설정
        hierarchyMap.forEach((info, name) => {
            if (info.parent && hierarchyMap.has(info.parent)) {
                hierarchyMap.get(info.parent).children.push(name);
            }
        });

        // 별도의 깊이 계산 함수 추가
        const calculateDepth = (nodeName, visited = new Set()) => {
            if (visited.has(nodeName)) return 0;
            visited.add(nodeName);

            const info = hierarchyMap.get(nodeName);
            if (!info.parent || !hierarchyMap.has(info.parent)) return 0;

            return 1 + calculateDepth(info.parent, visited);
        };

        // 각 노드의 level을 올바르게 계산
        hierarchyMap.forEach((info, name) => {
            info.level = calculateDepth(name);
        });

        // 전체 토글 버튼 추가
        this.addToggleAllButton();
        if (this.isMyomectomyList) this.addMyomectomyFocusButton();

        // 카테고리 탭 바 추가 (Lobes/Arteries/Veins/Bronchus/Right/Left 중 실제로 존재하는 것만)
        const presentCategories = [];
        hierarchyMap.forEach((info) => {
            if (info.category && !presentCategories.includes(info.category)) {
                presentCategories.push(info.category);
            }
        });
        presentCategories.sort((a, b) => {
            const orderA = ObjectListPanel.CATEGORY_ORDER.indexOf(a);
            const orderB = ObjectListPanel.CATEGORY_ORDER.indexOf(b);
            return (orderA === -1 ? Infinity : orderA) - (orderB === -1 ? Infinity : orderB);
        });
        if (presentCategories.length > 0) {
            if (this.activeCategoryTab !== "all" && !presentCategories.includes(this.activeCategoryTab)) {
                this.activeCategoryTab = "all";
            }
            this.contentContainer.appendChild(this.createCategoryTabBar(presentCategories));
            if (this.activeCategoryTab !== "all") {
                this.contentContainer.appendChild(this.createCategoryToggleRow(this.activeCategoryTab));
            }
        } else {
            this.activeCategoryTab = "all";
        }

        // 최상위 메쉬들을 정렬 순서에 따라 정렬
        const sortedRootMeshes = Array.from(hierarchyMap.values())
            .filter((info) => !info.parent || !hierarchyMap.has(info.parent))
            .filter((info) => this.activeCategoryTab === "all" || info.category === this.activeCategoryTab)
            .sort((a, b) => {
                // Volumes 그룹은 항상 마지막에 배치
                if (a.isVolumeGroup) return 1;
                if (b.isVolumeGroup) return -1;
                
                // 커스텀 그룹들의 이름 결정
                const getDisplayName = (info) => {
                    if (info.groupType === "right") return "Right Group";
                    if (info.groupType === "left") return "Left Group";
                    if (info.groupType === "superiorRectal") return "Superior Rectal";
                    if (info.groupType === "mass") return "Masses";
                    if (info.mesh) return info.mesh.name;
                    if (info.isVolumeGroup) return "Volumes";
                    return "";
                };
                
                const nameA = getDisplayName(a);
                const nameB = getDisplayName(b);
                
                // 불투명도 조정 가능 여부로 먼저 정렬 (가능한 것이 상단)
                const isOpacityA = isOpacityControllableMeshName(nameA);
                const isOpacityB = isOpacityControllableMeshName(nameB);
                if (isOpacityA !== isOpacityB) {
                    return isOpacityB - isOpacityA; // true(1) > false(0)
                }
                
                const orderA = this.getObjectSortOrder(nameA);
                const orderB = this.getObjectSortOrder(nameB);
                
                // 우선순위가 같으면 알파벳순으로 정렬
                if (orderA === orderB) {
                    return nameA.localeCompare(nameB, 'en', { numeric: true, sensitivity: 'base' });
                }
                return orderA - orderB;
            });

        // 서랍형 그룹(Volumes/Right Group/Left Group/Superior Rectal) 펼침 상태 관리용
        const isMobileView = Boolean(this.liverViewer?.toolbar?.isMobile);
        const groupSectionIds = ['group:Volumes', 'group:Right Group', 'group:Left Group', 'group:Superior Rectal', 'group:Masses'];

        // 계층 구조에 따라 렌더링
        const renderHierarchy = (info, level = 0) => {
            // Volumes 그룹인 경우 특별 처리
            if (info.isVolumeGroup) {
                const volumeMeshes = info.volumeMeshes || [];
                if (volumeMeshes.length === 0) return;
                const allVisible = volumeMeshes.every(m => m.visible);
                const allHidden = volumeMeshes.every(m => !m.visible);
                const groupVisible = !allHidden;
                const avgOpacity = volumeMeshes.reduce((sum, m) => {
                    return sum + (m.material ? m.material.opacity : 1.0);
                }, 0) / volumeMeshes.length;
                const sectionId = 'group:Volumes';
                const expanded = this.isSectionExpanded(sectionId, !isMobileView);
                const groupRow = this.createControlRow({
                    name: "Volumes",
                    id: "Volumes",
                    color: "#888888",
                    visible: groupVisible,
                    opacity: avgOpacity,
                    material: null,
                    level: level,
                    parent: null,
                    isVolumeGroup: true,
                    volumeMeshes: volumeMeshes,
                    expandable: true,
                    expanded,
                    sectionId,
                    onToggleExpand: () => this.toggleSectionAndReveal(sectionId, groupSectionIds),
                });
                this.contentContainer.appendChild(groupRow);
                if (expanded) {
                    volumeMeshes
                        .slice()
                        .sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true, sensitivity: 'base' }))
                        .forEach((mesh) => {
                            this.contentContainer.appendChild(this.createMeshControlRow(mesh, level + 1, "Volumes"));
                        });
                }
                return;
            }
            // _R/_L 그룹인 경우 특별 처리
            if (info.isCustomGroup) {
                const groupMeshes = info.groupMeshes || [];
                if (groupMeshes.length === 0) return;
                const allVisible = groupMeshes.every(m => m.visible);
                const allHidden = groupMeshes.every(m => !m.visible);
                const groupVisible = !allHidden;
                const avgOpacity = groupMeshes.reduce((sum, m) => {
                    return sum + (m.material ? m.material.opacity : 1.0);
                }, 0) / groupMeshes.length;
                // 그룹 이름과 색상 결정
                let groupName = "Custom Group";
                let groupColor = "#FFFFFF";
                if (info.groupType === "right") {
                    groupName = "Right Group";
                    groupColor = "#6682ffff";
                } else if (info.groupType === "left") {
                    groupName = "Left Group";
                    groupColor = "#ff6b66ff";
                } else if (info.groupType === "superiorRectal") {
                    groupName = "Superior Rectal";
                    groupColor = "#c766ffff";
                } else if (info.groupType === "mass") {
                    groupName = "Masses";
                    groupColor = "#E58D9F";
                }

                const sectionId = `group:${groupName}`;
                const expanded = this.isSectionExpanded(sectionId, info.groupType === 'mass' ? false : !isMobileView);
                const groupRow = this.createControlRow({
                    name: groupName,
                    id: groupName,
                    color: groupColor,
                    visible: groupVisible,
                    opacity: avgOpacity,
                    material: null,
                    level: level,
                    parent: null,
                    isCustomGroup: true,
                    groupMeshes: groupMeshes,
                    expandable: true,
                    expanded,
                    sectionId,
                    onToggleExpand: () => this.toggleSectionAndReveal(sectionId, groupSectionIds),
                });
                this.contentContainer.appendChild(groupRow);
                if (expanded) {
                    groupMeshes
                        .slice()
                        .sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true, sensitivity: 'base' }))
                        .forEach((mesh) => {
                            this.contentContainer.appendChild(this.createMeshControlRow(mesh, level + 1, groupName));
                        });
                }
                return;
            }
            // 일반 메시 처리
            const mesh = info.mesh;
            if (!mesh) return;
            let color = "#FFFFFF";
            let firstMaterial = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
            if (firstMaterial && firstMaterial.color) {
                color = "#" + firstMaterial.color.getHexString();
            }
            let opacity = 1.0;
            if (Array.isArray(mesh.material)) {
                opacity = mesh.material[0]?.opacity ?? 1.0;
            } else if (mesh.material) {
                opacity = mesh.material.opacity;
            }
            const controlRow = this.createControlRow({
                name: mesh.name,
                id: mesh.name,
                color: color,
                visible: mesh.visible,
                opacity: opacity,
                material: mesh.material,
                level: level,
                parent: info.parent,
            });
            this.contentContainer.appendChild(controlRow);
            info.children
                .map((childName) => hierarchyMap.get(childName))
                .sort((a, b) => {
                    // 불투명도 조정 가능 여부로 먼저 정렬 (가능한 것이 상단)
                    const isOpacityA = isOpacityControllableMeshName(a.mesh.name);
                    const isOpacityB = isOpacityControllableMeshName(b.mesh.name);
                    if (isOpacityA !== isOpacityB) {
                        return isOpacityB - isOpacityA; // true(1) > false(0)
                    }
                    
                    const orderA = this.getObjectSortOrder(a.mesh.name);
                    const orderB = this.getObjectSortOrder(b.mesh.name);
                    if (orderA === orderB) {
                        return a.mesh.name.localeCompare(b.mesh.name, 'en', { numeric: true, sensitivity: 'base' });
                    }
                    return orderA - orderB;
                })
                .forEach((childInfo) => {
                    renderHierarchy(childInfo, level + 1);
                });
        };

        // 최상위 메쉬들부터 시작하여 렌더링
        sortedRootMeshes.forEach((info) => renderHierarchy(info));
    }

    // hasObject 메서드 추가
    hasObject(objectId) {
        return this.objects.has(objectId);
    }

    // getObject 메서드 추가
    getObject(objectId) {
        return this.objects.get(objectId);
    }

    isLiverRelatedObject(name) {
        const liverKeywords = [
            "liver",
            "lobe",
            "LLS",
            "LMS",
            "Spigelian",
            "RAS",
            "RPS",
            "RHVt",
        ];
        return liverKeywords.some((keyword) =>
            name.toLowerCase().includes(keyword.toLowerCase())
        );
    }

    setupPanel() {
        const topBarHeight = "60px"; // TopBar 높이와 동일하게 설정

        // 패널을 flexbox로 설정하여 하단 고정 토글 버튼을 위한 구조 생성
        Object.assign(this.panel.style, {
            display: "flex",
            flexDirection: "column",
        });

        this.contentContainer = document.createElement("div");
        Object.assign(this.contentContainer.style, {
            flex: "1 1 auto",
            boxSizing: "border-box",
            overflowY: "auto",
            display: "flex",
            flexDirection: "column",
            padding: "20px",
            minHeight: "0", // flex item이 overflow를 처리할 수 있도록
            maxHeight: "100%", // 부모 높이를 넘지 않도록
            // 스크롤바 숨기기
            scrollbarWidth: "none",
            msOverflowStyle: "none",
        });

        this.panel.appendChild(this.contentContainer);

        // 측정값 섹션 추가
        const measurementTitle = document.createElement("h3");
        measurementTitle.textContent = "Measurements";
        Object.assign(measurementTitle.style, {
            margin: "20px 0 10px 0",
            fontSize: "18px",
            borderBottom: "1px solid rgba(255, 255, 255, 0.3)",
            paddingBottom: "10px",
        });

        this.measurementContainer = document.createElement("div");
        Object.assign(this.measurementContainer.style, {
            display: "flex",
            flexDirection: "column",
            gap: "10px",
        });

        this.contentContainer.appendChild(measurementTitle);
        this.contentContainer.appendChild(this.measurementContainer);

        // 메시 이름 표시 토글 버튼 추가 (하단 고정, 모바일에서는 사용하지 않으므로 숨김)
        if (!this.liverViewer?.isMobile) {
            this.createMeshTooltipToggle();
        }
        const styleSheet = document.createElement("style");
        styleSheet.textContent = `
            .object-list-panel div::-webkit-scrollbar {
                display: none;
            }
            .object-list-panel.lung-list div::-webkit-scrollbar {
                display: block;
                width: 6px;
            }
            .object-list-panel.lung-list div::-webkit-scrollbar-thumb {
                background: #888;
                border-radius: 3px;
            }
            .object-list-panel.lung-list button:focus-visible {
                outline: 2px solid ${Constants.COLORS.PRIMARY_ACCENT};
                outline-offset: 2px;
            }
        `;
        document.head.appendChild(styleSheet);

        // 드래그 스크롤 기능 추가
        this.setupDragScroll();
    }

    createPanel() {
        const panel = document.createElement("div");
        panel.className = "object-list-panel";
        const topBarHeight = Constants.UI.PANEL.TOP_BAR_HEIGHT;

        Object.assign(panel.style, {
            position: "fixed",
            left: `-${Constants.UI.PANEL.WIDTH}px`,
            top: "0",
            width: `${Constants.UI.PANEL.WIDTH}px`,
            height: `calc(100vh - ${topBarHeight})`,
            marginTop: topBarHeight,
            backgroundColor: this.isDarkMode
                ? "rgba(0, 0, 0, 0.4)"
                : "rgba(255, 255, 255, 0.4)",
            backdropFilter: "blur(20px) saturate(120%)",
            color: this.isDarkMode
                ? Constants.UI.PANEL.DARK.TEXT
                : Constants.UI.PANEL.LIGHT.TEXT,
            fontFamily: "Arial, sans-serif",
            zIndex: "950",
            transition: "left 0.3s ease-in-out",
            overflowY: "hidden", // 패널 자체는 스크롤 없음 (contentContainer가 스크롤)
            overflowX: "hidden",
            border: this.isDarkMode
                ? "1px solid rgba(255, 255, 255, 0.08)"
                : "1px solid rgba(255, 255, 255, 0.15)",
            boxShadow: this.isDarkMode
                ? "2px 0 8px rgba(0, 0, 0, 0.2), inset 0 1px 0 rgba(255, 255, 255, 0.1)"
                : "2px 0 8px rgba(0, 0, 0, 0.1), inset 0 1px 0 rgba(255, 255, 255, 0.2)",
            display: "none",
            boxSizing: "border-box",
            // 스크롤바 숨기기
            scrollbarWidth: "none", // Firefox
            msOverflowStyle: "none", // IE and Edge
        });

        // Webkit 브라우저용 스크롤바 숨기기
        const styleSheet = document.createElement("style");
        styleSheet.textContent = `
            .object-list-panel {
                -ms-overflow-style: none !important;  /* IE and Edge */
                scrollbar-width: none !important;     /* Firefox */
            }
            .object-list-panel::-webkit-scrollbar {
                display: none !important;             /* Chrome, Safari, Opera */
            }
        `;
        document.head.appendChild(styleSheet);

        return panel;
    }

    createToggleContainer() {
        const container = document.createElement("div");
        const topBarHeight = this.isMobile ? "50px" : "60px";

        Object.assign(container.style, {
            position: "fixed",
            left: "0",
            top: `calc(50% + ${topBarHeight}/2)`,
            transform: "translateY(-50%)",
            zIndex: "951",
            cursor: "pointer",
            padding: "8px",
            backgroundColor: this.isDarkMode
                ? "rgba(0, 0, 0, 0.1)"
                : "rgba(255, 255, 255, 0.08)",
            backdropFilter: "blur(15px) saturate(120%)",
            borderRadius: "0 5px 5px 0",
            transition: "left 0.3s ease-in-out",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            border: this.isDarkMode
                ? "1px solid rgba(255, 255, 255, 0.05)"
                : "1px solid rgba(255, 255, 255, 0.08)",
            boxShadow: this.isDarkMode
                ? "2px 0 8px rgba(0, 0, 0, 0.15), inset 0 1px 0 rgba(255, 255, 255, 0.1)"
                : "2px 0 8px rgba(0, 0, 0, 0.06), inset 0 1px 0 rgba(255, 255, 255, 0.2)",
        });

        // R.svg 아이콘 생성
        const toggleIcon = document.createElementNS(
            "http://www.w3.org/2000/svg",
            "svg"
        );
        toggleIcon.setAttribute("width", "24");
        toggleIcon.setAttribute("height", "24");
        toggleIcon.setAttribute("viewBox", "0 0 24 24");
        toggleIcon.setAttribute("fill", this.isDarkMode ? "white" : "black");

        const path = document.createElementNS(
            "http://www.w3.org/2000/svg",
            "path"
        );
        path.setAttribute(
            "d",
            "M6.31,22.62c-.14,0-.28-.06-.38-.17-.18-.21-.16-.52.05-.71l11.19-9.69L5.99,2.26c-.21-.18-.23-.5-.05-.71.18-.21.5-.23.71-.05l11.18,9.7c.23.2.37.49.37.8s-.13.6-.37.8l-11.19,9.69c-.09.08-.21.12-.33.12Z"
        );

        toggleIcon.appendChild(path);
        Object.assign(toggleIcon.style, {
            transition: "transform 0.3s",
            transform: "rotate(0deg)",
        });

        container.appendChild(toggleIcon);
        return container;
    }

    // 서랍형 그룹(Volumes/Right Group/Left Group/Superior Rectal)을 펼쳤을 때,
    // 그룹에 속한 개별 mesh에 대해 단일 control row를 생성 (일반 메시 row와 동일한 UI/동작)
    createMeshControlRow(mesh, level = 0, parentName = null) {
        let color = "#FFFFFF";
        const firstMaterial = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
        if (firstMaterial && firstMaterial.color) {
            color = "#" + firstMaterial.color.getHexString();
        }
        let opacity = 1.0;
        if (Array.isArray(mesh.material)) {
            opacity = mesh.material[0]?.opacity ?? 1.0;
        } else if (mesh.material) {
            opacity = mesh.material.opacity;
        }
        return this.createControlRow({
            name: mesh.name,
            id: mesh.name,
            color,
            visible: mesh.visible,
            opacity,
            material: mesh.material,
            level,
            parent: parentName,
            sourceName: mesh.userData?.name,
        });
    }

    createControlRow({
        name,
        sourceName,
        id,
        color,
        visible,
        opacity = 0.6,
        material,
        level = 0,
        parent = null,
        isVolumeGroup = false,
        volumeMeshes = null,
        expandable = false,
        expanded = false,
        onToggleExpand = null,
        sectionId = null,
    }) {
        const row = document.createElement("div");
        row.classList.add("control-row");

        // Add hierarchy-specific class
        if (level > 0) {
            row.classList.add("child-row");
            row.style.setProperty("--level", level);
        }

        // Base styles
        Object.assign(row.style, {
            display: "flex",
            alignItems: "center",
            padding: "8px",
            backgroundColor: this.isDarkMode
                ? "rgba(255, 255, 255, 0.1)"
                : "rgba(230, 230, 230, 0.95)",
            borderRadius: "5px",
            marginBottom: "15px",
            position: "relative",
            // Add indentation for child items with consistent sizing
            marginLeft: level > 0 ? `${level * 16}px` : "0",
            width: "calc(100% - 8px)",
            boxSizing: "border-box",
            minWidth: "0", // 추가: flex item이 너무 작아지는 것 방지
        });

        // Add visual hierarchy indicators for child items
        if (level > 0) {
            // Vertical line
            const verticalLine = document.createElement("div");
            verticalLine.classList.add("hierarchy-line");
            Object.assign(verticalLine.style, {
                position: "absolute",
                left: "-17px",
                top: "-8px",
                width: "2px",
                height: "calc(50% + 8px)",
                backgroundColor: this.isDarkMode
                    ? "rgba(255,255,255,0.4)"
                    : "rgba(70,70,70,0.4)",
                transition: "background-color 0.3s ease",
            });
            row.appendChild(verticalLine);

            // Horizontal line
            const horizontalLine = document.createElement("div");
            horizontalLine.classList.add("hierarchy-line");
            Object.assign(horizontalLine.style, {
                position: "absolute",
                left: "-17px",
                top: "50%",
                width: "12px",
                height: "2px",
                backgroundColor: this.isDarkMode
                    ? "rgba(255,255,255,0.4)"
                    : "rgba(70,70,70,0.4)",
                transition: "background-color 0.3s ease",
            });
            row.appendChild(horizontalLine);
        }

        // Color indicator
        const colorIndicator = document.createElement("div");
        Object.assign(colorIndicator.style, {
            width: "12px",
            height: "12px",
            backgroundColor: color,
            borderRadius: "50%",
            marginRight: "10px",
            border: "1px solid rgba(255, 255, 255, 0.3)",
            flexShrink: "0", // 추가: 크기 고정
        });
        row.appendChild(colorIndicator);

        // Label container 추가 (새로운 요소)
        const labelContainer = document.createElement("div");
        Object.assign(labelContainer.style, {
            flexGrow: "1",
            minWidth: "0", // 추가: 텍스트 오버플로우 처리를 위해 필요
            marginRight: "10px", // 버튼과의 간격
        });

        // Label 스타일 수정
        const label = document.createElement("span");
        // Superior → Sup 약어 처리
        // GLTFLoader strips periods from mesh.name but keeps the original node name in userData.name.
        const originalDisplayName = parent === 'Masses' && typeof sourceName === 'string' && sourceName.trim()
            ? sourceName : name;
        let displayName = originalDisplayName.replace(/_/g, " ");
        if (parent === 'Masses') displayName = displayName.replace(/^mass[\s_-]*(?=\d)/i, '');
        displayName = displayName.replace(/Superior/gi, "Sup");
        displayName = ObjectListPanel.restoreMissingDecimalInMm(displayName);
        // nodule margin 메시는 이름이 길어 패널에서 잘려 수치를 구분하기 어려우므로 "Margin 20"처럼 축약 표시
        const noduleMarginValue = getNoduleMarginValue(name);
        if (noduleMarginValue !== null) {
            displayName = `Margin ${noduleMarginValue}`;
        }
        label.textContent = name === 'Masses' && arguments[0]?.isCustomGroup
            ? `${displayName} · ${arguments[0].groupMeshes.length}` : displayName;
        // 툴팁 추가 - 전체 이름 표시
        // 툴팁도 동일하게 약어 처리
        let displayTitle = originalDisplayName.replace(/_/g, " ");
        displayTitle = displayTitle.replace(/Superior/gi, "Sup");
        displayTitle = ObjectListPanel.restoreMissingDecimalInMm(displayTitle);
        label.title = displayTitle;
        Object.assign(label.style, {
            fontSize: "13px",
            whiteSpace: "nowrap", // 한 줄로 표시
            overflow: "hidden", // 넘치는 텍스트 숨김
            textOverflow: "ellipsis", // 말줄임표 표시
            display: "block", // 블록 레벨 요소로 변경
            paddingLeft: level > 0 ? "8px" : "0",
        });
        row.appendChild(label);

        // 버튼 컨테이너 스타일 수정
        const buttonContainer = document.createElement("div");
        Object.assign(buttonContainer.style, {
            display: "flex",
            gap: "5px",
            flexShrink: "0", // 추가: 버튼 영역 크기 고정
            alignItems: "center",
        });

        // 버튼들의 기본 스타일 수정
        const buttonStyle = {
            padding: "4px",
            backgroundColor: "transparent",
            border: "none",
            borderRadius: "50%",
            cursor: "pointer",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            width: "28px",
            height: "28px",
            minWidth: "28px", // 추가: 최소 너비 설정
            flexShrink: "0", // 추가: 크기 고정
        };

        // 서랍형 그룹(Volumes/Right Group/Left Group 등) 접기·펼치기 버튼
        // (expandable=true인 그룹 row에만 추가됨; 눌러서 그룹 내 개별 mesh row를 펼쳐 볼 수 있음)
        if (expandable) {
            const expandButton = document.createElement("button");
            expandButton.classList.add("group-expand-button");
            expandButton.type = 'button';
            Object.assign(expandButton.style, buttonStyle);
            expandButton.setAttribute('aria-label', `${expanded ? 'Collapse' : 'Expand'} ${name}`);
            expandButton.setAttribute('aria-expanded', String(expanded));
            expandButton.innerHTML = this.getExpandIcon(expanded);
            expandButton.addEventListener("click", (e) => {
                e.stopPropagation();
                onToggleExpand?.();
            });
            buttonContainer.appendChild(expandButton);
        }

        // Toggle visibility 버튼
        const toggleButton = document.createElement("button");
        Object.assign(toggleButton.style, buttonStyle);
        toggleButton.innerHTML = this.getVisibilityIcon(visible);
        const usesHccMaterial = isHccMaterialMesh(this.objects.get(name));

        // 단일 메시(비그룹) row의 visibility 상태를 일괄 반영하는 헬퍼.
        // 사용자의 클릭뿐 아니라 nodule margin 배타 처리처럼 외부에서 강제로
        // 상태를 바꿔야 할 때도 동일한 로직(아이콘/라벨/콜백 갱신)을 재사용하기 위해 분리함
        const applySingleVisibility = (newVisible) => {
            visible = newVisible;

            // 버튼 아이콘 업데이트
            toggleButton.innerHTML = this.getVisibilityIcon(visible);
            toggleButton.style.opacity = visible ? "1" : "0.5";

            // opacity 버튼 업데이트
            const opacityButton = Array.from(buttonContainer.children).find(
                (button) => button.querySelector(".opacity-control-icon")
            );
            if (opacityButton) {
                if (!visible) {
                    row.opacityState = 3;
                    opacityButton.innerHTML = this.getOpacityIcon(this.isDarkMode).none;
                } else {
                    row.opacityState = usesHccMaterial ? getOpacityState(getFirstMaterialOpacity(material)) : 1;
                    opacityButton.innerHTML = this.getOpacityIcon(this.isDarkMode)[["full", "medium", "low", "none"][row.opacityState]];
                }
            }

            // label opacity 업데이트
            const labelEl = row.querySelector("span");
            if (labelEl) {
                labelEl.style.opacity = visible ? "1" : "0.5";
            }

            // 콜백 호출 (실제 메시 visibility는 콜백에서 처리)
            if (this.onToggleObject) {
                this.onToggleObject(name, visible);
            }

            this.updateObjectVisibility(name, visible);
        };
        // 외부(예: nodule margin 배타 처리)에서 이 row의 visibility를 닫힌 클로저 상태까지
        // 일관되게 갱신할 수 있도록 row에 노출
        row.setVisibility = applySingleVisibility;
        row.syncVisibility = next => { visible = next; };
        if (name === 'Masses' && arguments[0]?.isCustomGroup) {
            const members = arguments[0].groupMeshes;
            row.syncGroupVisibility = () => {
                visible = members.some(mesh => mesh.visible);
                toggleButton.innerHTML = this.getVisibilityIcon(visible);
                toggleButton.style.opacity = visible ? '1' : '0.5';
                label.style.opacity = visible ? '1' : '0.5';
                toggleButton.title = visible ? 'Hide all masses' : 'Show all masses';
                toggleButton.setAttribute('aria-label', toggleButton.title);
            };
            row.syncGroupVisibility();
        }

        toggleButton.addEventListener("click", (e) => {
            e.stopPropagation();
            // 그룹 컨트롤: Volumes, Right Group, Left Group, Superior Rectal
            let currentVisibility = visible;
            let isGroup = false;
            let groupMeshes = null;
            if (isVolumeGroup && volumeMeshes) {
                isGroup = true;
                groupMeshes = volumeMeshes;
            } else if (arguments[0]?.isCustomGroup && Array.isArray(arguments[0]?.groupMeshes)) {
                isGroup = true;
                groupMeshes = arguments[0].groupMeshes;
            }
            if (isGroup && Array.isArray(groupMeshes)) {
                // 실제 메시들의 visible 상태를 확인하여 현재 상태 결정
                const allVisible = groupMeshes.every(m => m.visible);
                const allHidden = groupMeshes.every(m => !m.visible);
                currentVisibility = !allHidden;
                const newVisibility = !currentVisibility;
                groupMeshes.forEach((mesh) => {
                    mesh.visible = newVisibility;
                    if (isHccMaterialMesh(mesh)) {
                        this.onToggleObject?.(mesh.name, newVisibility);
                        this.updateObjectVisibility(mesh.name, newVisibility);
                        return;
                    }

                    if (mesh.material) {
                        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
                        if (!mesh.userData._originalOpacitySaved) {
                            // opacity가 이미 0인 상태에서 캐프처되면 복원값이 영원히 0으로 고정되므로 방지
                            const currentOpacity = mats[0]?.opacity ?? 1;
                            mesh.userData._originalOpacity = currentOpacity > 0 ? currentOpacity : 1;
                            mesh.userData._originalOpacitySaved = true;
                        }
                        if (!newVisibility) {
                            mats.forEach((mat) => this._applyOpacityPreservingRenderMode(mat, 0));
                        } else {
                            const restoredOpacity = mesh.userData._originalOpacity !== undefined ? mesh.userData._originalOpacity : 1.0;
                            mats.forEach((mat) => this._applyOpacityPreservingRenderMode(mat, restoredOpacity));
                        }
                    }
                    if (this.onToggleObject) {
                        const restoreOpacity = mesh.userData._originalOpacity !== undefined ? mesh.userData._originalOpacity : 1.0;
                        this.onToggleObject(mesh.name, newVisibility, newVisibility ? restoreOpacity : 0);
                    }
                    this.updateObjectVisibility(mesh.name, newVisibility);
                });
                // 그룹의 visibility 아이콘 업데이트
                toggleButton.innerHTML = this.getVisibilityIcon(newVisibility);
                toggleButton.style.opacity = newVisibility ? "1" : "0.5";
                // opacity 버튼 업데이트
                const opacityButton = Array.from(buttonContainer.children).find(
                    (button) => button.querySelector(".opacity-control-icon")
                );
                if (opacityButton) {
                    if (!newVisibility) {
                        row.opacityState = 3;
                        opacityButton.innerHTML = this.getOpacityIcon(this.isDarkMode).none;
                    } else {
                        row.opacityState = groupMeshes.some(isHccMaterialMesh)
                            ? getOpacityState(groupMeshes.reduce((sum, mesh) => sum + getFirstMaterialOpacity(mesh.material), 0) / groupMeshes.length)
                            : 1;
                        opacityButton.innerHTML = this.getOpacityIcon(this.isDarkMode)[["full", "medium", "low", "none"][row.opacityState]];
                    }
                }
                // label opacity 업데이트
                const label = row.querySelector("span");
                if (label) {
                    label.style.opacity = newVisibility ? "1" : "0.5";
                }
                visible = newVisibility;
                return;
            }
            
            // 일반 메시 처리
            const newVisibility = !visible;
            applySingleVisibility(newVisibility);

            // nodule margin 메시는 서로 배타적으로 동작: 켤 때 다른 margin 메시들은 자동으로 끔
            if (newVisibility && isNoduleMarginMeshName(name)) {
                this._applyNoduleMarginExclusivity(name);
            }
        });

        // visibility 버튼에 클래스 추가
        toggleButton
            .querySelector("svg")
            .classList.add("visibility-toggle-icon");

        // 우선 제외 키워드 먼저 체크
        const isPrimaryExcluded = PRIMARY_EXCLUDE_KEYWORDS.some((keyword) =>
            name.toLowerCase().includes(keyword.toLowerCase())
        );

        // 우선 제외되지 않은 경우에만 나머지 체크
        const isExcluded =
            isPrimaryExcluded ||
            EXCLUDE_KEYWORDS.some((keyword) =>
                name.toLowerCase().includes(keyword.toLowerCase())
            );

        // 투명도 조절 가능한 객체인지 확인
        const isOpacityControllable = isOpacityControllableMeshName(name);

        // Right/Left 그룹은 제외 (isCustomGroup이고 groupMeshes가 있는 경우)
        const isRightLeftGroup = arguments[0]?.isCustomGroup && Array.isArray(arguments[0]?.groupMeshes);

        // Volumes 그룹이거나 투명도 조절 가능한 객체이면서 제외되지 않은 경우 투명도 버튼 추가
        if ((isVolumeGroup && volumeMeshes) || (isOpacityControllable && material && !isExcluded && !isRightLeftGroup)) {
            // 투명도 버튼 생성
            const opacityButton = document.createElement("button");
            Object.assign(opacityButton.style, buttonStyle);
            const opacityValues = [1.0, 0.6, 0.3, 0]; // 4단계 투명도 값
            // 실제 mesh의 현재 opacity에 맞춰 초기 아이콘/상태 결정 (하드코딩된 medium 대신)
            row.opacityState = usesHccMaterial && !visible ? 3 : getOpacityState(opacity);
            opacityButton.innerHTML = this.getOpacityIcon(this.isDarkMode)[
                ["full", "medium", "low", "none"][row.opacityState]
            ];
            
            opacityButton.addEventListener("click", (e) => {
                e.stopPropagation();
                row.opacityState = (row.opacityState + 1) % opacityValues.length;
                const newOpacity = opacityValues[row.opacityState];

                // 그룹 컨트롤
                if (isVolumeGroup && volumeMeshes) {
                    volumeMeshes.forEach((mesh) => {
                        if (mesh.material) {
                            const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
                            mats.forEach((mat) => this._applyOpacityPreservingRenderMode(mat, newOpacity));
                        }
                        if (this.onToggleObject) {
                            this.onToggleObject(mesh.name, mesh.visible, newOpacity);
                        }
                    });
                } else {
                    // 단일 메시 처리
                    if (material) {
                        if (Array.isArray(material)) {
                            material.forEach((mat) => {
                                this._applyOpacityPreservingRenderMode(mat, newOpacity);
                            });
                        } else {
                            this._applyOpacityPreservingRenderMode(material, newOpacity);
                        }
                    }
                    if (this.onToggleObject) {
                        this.onToggleObject(name, visible, newOpacity);
                    }

                    // 자식 메시들도 동일한 투명도 적용 (투명도 조절 불가 자식 포함)
                    if (this.liverViewer && this.liverViewer.scene) {
                        const parentMesh = this.liverViewer.scene.getObjectByName(name);
                        if (parentMesh) {
                            parentMesh.traverse((child) => {
                                if (child === parentMesh || !child.isMesh || !child.material) return;
                                const mats = Array.isArray(child.material) ? child.material : [child.material];
                                mats.forEach((mat) => {
                                    this._applyOpacityPreservingRenderMode(mat, newOpacity);
                                });
                                if (this.onToggleObject) {
                                    this.onToggleObject(child.name, child.visible, newOpacity);
                                }
                            });
                        }
                    }
                }

                // 투명도 아이콘 업데이트
                opacityButton.innerHTML = this.getOpacityIcon(this.isDarkMode)[
                    ["full", "medium", "low", "none"][row.opacityState]
                ];
            });

            buttonContainer.appendChild(toggleButton);
            buttonContainer.appendChild(opacityButton);
        } else {
            buttonContainer.appendChild(toggleButton);
        }

        // 요소들을 순서대로 추가
        labelContainer.appendChild(label);
        row.appendChild(colorIndicator);
        row.appendChild(labelContainer);
        row.appendChild(buttonContainer);
        buttonContainer.appendChild(toggleButton);

        // hover 효과 추가
        this.addRowHoverEffects(row);

        // 각 row에 mesh id 데이터 속성 추가
        row.setAttribute("data-mesh-id", name);
        if (sectionId) row.dataset.sectionId = sectionId;

        // 서랍형 그룹 row는 배경 클릭으로도 펼침/접기 가능 (버튼 클릭은 각 버튼에서 stopPropagation 처리됨)
        if (expandable) {
            row.style.cursor = "pointer";
            row.setAttribute('role', 'button');
            row.tabIndex = 0;
            row.setAttribute('aria-expanded', String(expanded));
            row.addEventListener('click', () => onToggleExpand?.());
            row.addEventListener('keydown', (e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onToggleExpand?.();
                }
            });
        }

        return row;
    }

    /**
     * 부모 메쉬의 visibility 변경으로 인해 영향을 받는 자식 메쉬들의 UI를 업데이트합니다
     * @param {string} parentName - 부모 메쉬 이름
     * @param {boolean} parentVisibility - 부모 메쉬의 새로운 visibility 상태
     */
    updateChildVisibilityUI(parentName, parentVisibility) {
        // 모든 컨트롤 로우를 순회하며 자식 메쉬들을 찾아 UI 업데이트
        const controlRows = this.contentContainer.querySelectorAll('.control-row');
        
        controlRows.forEach(row => {
            const meshId = row.getAttribute('data-mesh-id');
            if (!meshId) return;
            
            const mesh = this.objects.get(meshId);
            if (!mesh) return;
            
            // 해당 메쉬가 부모의 자식인지 확인
            let isChild = false;
            let currentParent = mesh.parent;
            while (currentParent && currentParent !== this.scene) {
                if (currentParent.name === parentName) {
                    isChild = true;
                    break;
                }
                currentParent = currentParent.parent;
            }
            
            if (isChild) {
                // 자식 메쉬의 실제 visibility는 부모와 동일하게 설정
                const effectiveVisibility = parentVisibility;
                
                // UI 요소들 업데이트
                const label = row.querySelector('span');
                if (label) {
                    label.style.opacity = effectiveVisibility ? "1" : "0.5";
                }
                
                // visibility 버튼 업데이트
                const visibilityButton = Array.from(row.children)
                    .find(button => button.querySelector('.visibility-toggle-icon'));
                
                if (visibilityButton) {
                    visibilityButton.innerHTML = this.getVisibilityIcon(effectiveVisibility);
                    visibilityButton.style.opacity = effectiveVisibility ? "1" : "0.5";
                }
                
                // opacity 버튼 업데이트
                const opacityButton = Array.from(row.children)
                    .find(button => button.querySelector('.opacity-control-icon'));
                
                if (opacityButton) {
                    if (!effectiveVisibility) {
                        // 부모가 숨겨지면 자식도 투명도 0으로 설정
                        row.opacityState = 3; // none 상태
                        opacityButton.innerHTML = this.getOpacityIcon(this.isDarkMode).none;
                    } else {
                        // 부모가 보이면 자식의 원래 투명도 상태로 복원
                        const originalOpacity = mesh.material.userData.originalOpacity || 0.6;
                        if (originalOpacity >= 0.9) {
                            row.opacityState = 0; // full 상태
                            opacityButton.innerHTML = this.getOpacityIcon(this.isDarkMode).full;
                        } else if (originalOpacity >= 0.5) {
                            row.opacityState = 1; // medium 상태
                            opacityButton.innerHTML = this.getOpacityIcon(this.isDarkMode).medium;
                        } else if (originalOpacity > 0) {
                            row.opacityState = 2; // low 상태
                            opacityButton.innerHTML = this.getOpacityIcon(this.isDarkMode).low;
                        } else {
                            row.opacityState = 3; // none 상태
                            opacityButton.innerHTML = this.getOpacityIcon(this.isDarkMode).none;
                        }
                    }
                }
                
                // 실제 메쉬 visibility와 opacity 업데이트
                if (mesh.material) {
                    mesh.visible = effectiveVisibility;
                    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
                    if (!effectiveVisibility) {
                        mats.forEach((mat) => this._applyOpacityPreservingRenderMode(mat, 0));
                    } else {
                        // 부모가 보이면 자식의 원래 투명도로 복원
                        const originalOpacity = mats[0]?.userData?.originalOpacity ?? 0.6;
                        mats.forEach((mat) => this._applyOpacityPreservingRenderMode(mat, originalOpacity));
                    }
                }

                // onToggleObject 콜백 호출 (자식 메쉬도 함께 처리)
                if (this.onToggleObject) {
                    const childOpacity = effectiveVisibility ? (mesh.material.userData.originalOpacity || 0.6) : 0;
                    this.onToggleObject(meshId, effectiveVisibility, childOpacity);
                }
                
                console.log(`[Parenting Visibility] ${meshId}: parent=${parentName}, parentVisible=${parentVisibility}, childVisible=${effectiveVisibility}`);
            }
        });
    }

    /**
     * 부모 메쉬의 투명도 변경으로 인해 영향을 받는 자식 메쉬들의 투명도와 visibility를 업데이트합니다
     * @param {string} parentName - 부모 메쉬 이름
     * @param {number} parentOpacity - 부모 메쉬의 새로운 투명도
     */
    updateChildOpacityAndVisibility(parentName, parentOpacity) {
        // 모든 컨트롤 로우를 순회하며 자식 메쉬들을 찾아 UI 업데이트
        const controlRows = this.contentContainer.querySelectorAll('.control-row');
        
        controlRows.forEach(row => {
            const meshId = row.getAttribute('data-mesh-id');
            if (!meshId) return;
            
            const mesh = this.objects.get(meshId);
            if (!mesh) return;
            
            // 해당 메쉬가 부모의 자식인지 확인
            let isChild = false;
            let currentParent = mesh.parent;
            while (currentParent && currentParent !== this.scene) {
                if (currentParent.name === parentName) {
                    isChild = true;
                    break;
                }
                currentParent = currentParent.parent;
            }
            
            if (isChild) {
                // 자식 메쉬의 실제 투명도는 부모와 자식 중 더 큰 값으로 계산 (최대값 방식)
                const originalOpacity = mesh.material.userData.originalOpacity || 0.6;
                const effectiveOpacity = Math.max(originalOpacity, parentOpacity);
                const isEffectivelyHidden = effectiveOpacity === 0;
                
                // UI 요소들 업데이트
                const label = row.querySelector('span');
                if (label) {
                    label.style.opacity = isEffectivelyHidden ? "0.5" : "1";
                }
                
                // visibility 버튼 업데이트
                const visibilityButton = Array.from(row.children)
                    .find(button => button.querySelector('.visibility-toggle-icon'));
                
                if (visibilityButton) {
                    visibilityButton.innerHTML = this.getVisibilityIcon(!isEffectivelyHidden);
                    visibilityButton.style.opacity = isEffectivelyHidden ? "0.5" : "1";
                }
                
                // opacity 버튼 업데이트
                const opacityButton = Array.from(row.children)
                    .find(button => button.querySelector('.opacity-control-icon'));
                
                if (opacityButton) {
                    if (isEffectivelyHidden) {
                        // 부모가 완전히 투명하면 자식도 투명도 0으로 설정
                        row.opacityState = 3; // none 상태
                        opacityButton.innerHTML = this.getOpacityIcon(this.isDarkMode).none;
                    } else {
                        // 부모가 보이면 자식의 원래 투명도 상태로 복원
                        if (effectiveOpacity >= 0.9) {
                            row.opacityState = 0; // full 상태
                            opacityButton.innerHTML = this.getOpacityIcon(this.isDarkMode).full;
                        } else if (effectiveOpacity >= 0.5) {
                            row.opacityState = 1; // medium 상태
                            opacityButton.innerHTML = this.getOpacityIcon(this.isDarkMode).medium;
                        } else if (effectiveOpacity > 0) {
                            row.opacityState = 2; // low 상태
                            opacityButton.innerHTML = this.getOpacityIcon(this.isDarkMode).low;
                        } else {
                            row.opacityState = 3; // none 상태 (완전히 숨김)
                            opacityButton.innerHTML = this.getOpacityIcon(this.isDarkMode).none;
                        }
                    }
                }
                
                // 실제 메쉬 visibility와 opacity 업데이트
                if (mesh.material) {
                    mesh.visible = !isEffectivelyHidden;
                    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
                    mats.forEach((mat) => this._applyOpacityPreservingRenderMode(mat, effectiveOpacity));
                }

                // onToggleObject 콜백 호출 (자식 메쉬도 함께 처리)
                if (this.onToggleObject) {
                    this.onToggleObject(meshId, !isEffectivelyHidden, effectiveOpacity);
                }
                
                console.log(`[Parenting Opacity] ${meshId}: parent=${parentName}, parentOpacity=${parentOpacity}, originalOpacity=${originalOpacity}, effectiveOpacity=${effectiveOpacity}, hidden=${isEffectivelyHidden}`);
            }
        });
    }

    addMyomectomyFocusButton() {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'myomectomy-focus-button';
        const active = this.myomectomyFocus.active;
        button.textContent = active ? 'Restore Previous View' : 'Myomectomy Focus';
        button.title = active ? 'Restore previous visibility and opacity' : 'Show only ovaries, uterus and masses';
        button.setAttribute('aria-pressed', String(active));
        Object.assign(button.style, {
            width: '100%', padding: '10px 8px', marginBottom: '15px',
            border: 'none', borderRadius: '5px', cursor: 'pointer',
            backgroundColor: active ? '#F3C6D3' : '#FCE4EC', color: '#3C1053',
            fontSize: '13px', fontWeight: '600',
        });
        button.addEventListener('click', () => {
            const meshes = this._lastMeshListForTabs || [];
            if (this.myomectomyFocus.active) this.myomectomyFocus.restore();
            else {
                const sceneMeshes = [];
                this.liverViewer?.scene?.traverse(object => {
                    if (object.isMesh) sceneMeshes.push(object);
                });
                this.myomectomyFocus.enable(sceneMeshes.length ? sceneMeshes : meshes);
            }
            this.updateObjectList(meshes);
            this.liverViewer?.requestRender?.();
            this.contentContainer.querySelector('.myomectomy-focus-button')?.focus();
        });
        this.contentContainer.appendChild(button);
    }

    // 전체 메쉬 토글 버튼 추가 메서드
    addToggleAllButton() {
        const toggleAllContainer = document.createElement("div");
        Object.assign(toggleAllContainer.style, {
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            padding: "10px 8px",
            backgroundColor: this.isDarkMode
                ? "rgba(255, 255, 255, 0.15)"
                : "rgba(70, 70, 70, 0.15)",
            borderRadius: "5px",
            marginBottom: "20px",
            position: "relative",
        });

        // 라벨 생성
        const label = document.createElement("span");
        label.textContent = "All Meshes";
        Object.assign(label.style, {
            fontSize: "14px",
            fontWeight: "bold",
            color: this.isDarkMode ? "white" : "black",
        });

        // 토글 버튼 생성
        const toggleButton = document.createElement("button");
        toggleButton.innerHTML = this.getVisibilityIcon(this.allObjectsVisible);
        toggleButton.setAttribute('aria-label', 'Toggle all meshes');
        Object.assign(toggleButton.style, {
            background: "none",
            border: "none",
            cursor: "pointer",
            padding: "4px",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
        });

        // 토글 버튼 클릭 이벤트
        toggleButton.addEventListener("click", () => {
            console.log("[ObjectListPanel] 전체 메쉬 토글 버튼 클릭됨");
            this.toggleAllObjects();
            toggleButton.innerHTML = this.getVisibilityIcon(
                this.allObjectsVisible
            );
        });

        toggleAllContainer.appendChild(label);
        toggleAllContainer.appendChild(toggleButton);

        // 컨테이너의 첫 번째 자식으로 추가
        if (this.contentContainer && this.contentContainer.firstChild) {
            this.contentContainer.insertBefore(
                toggleAllContainer,
                this.contentContainer.firstChild
            );
        } else if (this.contentContainer) {
            this.contentContainer.appendChild(toggleAllContainer);
        }
    }

    // 모든 메쉬 토글 기능 구현
    toggleAllObjects() {
        // 계층 구조 전체에서 mesh 수집
        const meshes = [];
        if (this.liverViewer && this.liverViewer.scene) {
            this.liverViewer.scene.traverse(obj => {
                if (obj.isMesh) meshes.push(obj);
            });
        }
        console.log(`[ObjectListPanel] toggleAllObjects 호출: scene 내 mesh 개수 = ${meshes.length}, objects Map 개수 = ${this.objects.size}`);
        const toHide = this.allObjectsVisible;
        // objects Map을 최신 mesh 참조로 갱신
        this.objects.clear();
        meshes.forEach(mesh => {
            this.objects.set(mesh.name, mesh);
            if (isHccMaterialMesh(mesh)) {
                mesh.visible = !toHide;
                return;
            }

            const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
            if (toHide) {
                mesh.userData.originalOpacity = mats[0]?.opacity ?? 1;
                mats.forEach((mat) => this._applyOpacityPreservingRenderMode(mat, 0));
                mesh.visible = false;
                mesh.userData.wasVisible = false;
            } else {
                const prevOpacity = mesh.userData.originalOpacity ?? 1;
                mats.forEach((mat) => this._applyOpacityPreservingRenderMode(mat, prevOpacity));
                mesh.visible = true;
                mesh.userData.wasVisible = true;
            }
        });
        this.allObjectsVisible = !toHide;
        // UI 갱신: 실제 mesh 리스트 기준으로
        meshes.forEach(mesh => {
            const id = mesh.name;
            if (this.onToggleObject) {
                this.onToggleObject(
                    id,
                    !toHide,
                    isHccMaterialMesh(mesh) ? undefined : !toHide ? (mesh.userData.originalOpacity ?? 1) : 0
                );
            }
            this.updateObjectVisibility(id, !toHide);
            const row = this.contentContainer.querySelector(
                `[data-mesh-id="${id}"]`
            );
            if (row) {
                const buttons = row.querySelectorAll("button");
                const visibilityButton = Array.from(buttons).find((button) =>
                    button.querySelector(".visibility-toggle-icon")
                );
                if (visibilityButton) {
                    visibilityButton.innerHTML = this.getVisibilityIcon(!toHide);
                    visibilityButton.style.opacity = !toHide ? "1" : "0.5";
                }
                const label = row.querySelector("span");
                if (label) {
                    label.style.opacity = !toHide ? "1" : "0.5";
                }
                const opacityButton = Array.from(buttons).find((button) =>
                    button.querySelector(".opacity-control-icon")
                );
                if (opacityButton) {
                    if (toHide) {
                        row.opacityState = 3;
                        opacityButton.innerHTML = this.getOpacityIcon(this.isDarkMode).none;
                    } else {
                        row.opacityState = isHccMaterialMesh(mesh)
                            ? getOpacityState(getFirstMaterialOpacity(mesh.material))
                            : 1;
                        opacityButton.innerHTML = this.getOpacityIcon(this.isDarkMode)[["full", "medium", "low", "none"][row.opacityState]];
                    }
                }
            }
        });
    }

    // 전체 메쉬 표시 상태 설정 메서드 추가 (외부에서 호출할 수 있는 API)
    setAllMeshesVisibility(visible) {
        this.allObjectsVisible = visible;

        // 전체 표시 버튼 업데이트 (있을 경우)
        const toggleAllButton = this.contentContainer?.querySelector(
            "div:first-child button"
        );
        if (toggleAllButton) {
            toggleAllButton.innerHTML = this.getVisibilityIcon(visible);
        }

        // 각 메쉬 상태 업데이트
        this.objects.forEach((mesh, id) => {
            this.updateObjectVisibility(id, visible);

            if (this.onToggleObject) {
                this.onToggleObject(id, visible, visible ? 1.0 : 0);
            }
        });
    }

    setupToggleEvents() {
        let isTransitioning = false; // 트랜지션 상태 추적

        const togglePanel = (e) => {
            if (e) e.stopPropagation();

            // 트랜지션 중이면 무시
            if (isTransitioning) return;

            isTransitioning = true;
            this.isOpen = !this.isOpen;

            // PanelManager에 상태 업데이트
            if (this.panelManager) {
                this.panelManager.updatePanelState(this, this.isOpen);
            }

            // 모바일에서 다른 패널이 닫힐 때 시각적 피드백 (실시간 상태 확인)
            const currentIsMobile = window.innerWidth < 768;
            if (this.panelManager && currentIsMobile && this.isOpen) {
                console.log("모바일: Mesh Panel 열림 - Volume Panel이 자동으로 닫힙니다.");
            }

            const panelWidth = "250px";

            if (this.isOpen) {
                this.panel.style.display = "block";
                this.panel.style.transition = "left 0.3s ease-in-out";
                this.toggleContainer.style.transition = "left 0.3s ease-in-out";

                // 약간의 지연 후 위치 변경
                setTimeout(() => {
                    this.panel.style.left = "0";
                    this.toggleContainer.style.left = panelWidth;
                }, 0);
            } else {
                this.panel.style.left = `-${panelWidth}`;
                this.toggleContainer.style.left = "0";

                // 트랜지션이 끝난 후 display none
                setTimeout(() => {
                    this.panel.style.display = "none";
                }, 300);
            }

            this.toggleContainer.firstChild.style.transform = this.isOpen
                ? "rotate(180deg)"
                : "rotate(0deg)";

            // 트랜지션 완료 후 상태 초기화
            setTimeout(() => {
                isTransitioning = false;
            }, 300);
        };

        this.toggleContainer.addEventListener("click", togglePanel);

        // 토글 메서드 저장
        this.togglePanel = togglePanel;
        
        // close 메서드 추가
        this.close = () => {
            if (this.isOpen) {
                this.isOpen = false;
                
                if (this.panelManager) {
                    this.panelManager.updatePanelState(this, false);
                }
                
                const panelWidth = "250px";
                this.panel.style.left = `-${panelWidth}`;
                this.toggleContainer.style.left = "0";
                this.toggleContainer.firstChild.style.transform = "rotate(0deg)";
                
                setTimeout(() => {
                    this.panel.style.display = "none";
                }, 300);
            }
        };
    }

    setupMobileEvents(togglePanel) {
        let touchStartX = 0;
        let touchMoveX = 0;
        let isPanelOpen = false;

        this.panel.addEventListener(
            "touchstart",
            (e) => {
                touchStartX = e.touches[0].clientX;
            },
            { passive: true }
        );

        this.panel.addEventListener(
            "touchmove",
            (e) => {
                touchMoveX = e.touches[0].clientX;
                const diff = touchMoveX - touchStartX;

                if (diff < -50 && isPanelOpen) {
                    togglePanel();
                }
            },
            { passive: true }
        );

        this.toggleContainer.addEventListener("touchstart", (e) => {
            e.preventDefault();
            togglePanel();
        });
    }

    adjustForMobile(contentContainer) {
        const topBarHeight = "50px";
        Object.assign(this.panel.style, {
            top: topBarHeight,
            height: `calc(100% - ${topBarHeight})`,
        });

        const safeAreaInsets = {
            top: "env(safe-area-inset-top, 0px)",
            bottom: "env(safe-area-inset-bottom, 0px)",
        };

        contentContainer.style.paddingTop = `20px`; // TopBar 아래 여백
        contentContainer.style.paddingBottom = `calc(20px + ${safeAreaInsets.bottom})`;
    }

    addRowHoverEffects(row) {
        const backgroundColor = this.isDarkMode
            ? "rgba(255, 255, 255, 0.1)"
            : "rgba(230, 230, 230, 0.95)";

        const hoverColor = this.isDarkMode
            ? "rgba(255, 255, 255, 0.2)"
            : "rgba(220, 220, 220, 0.95)";

        row.onmouseenter = () => {
            row.style.backgroundColor = hoverColor;
        };

        row.onmouseleave = () => {
            row.style.backgroundColor = backgroundColor;
        };
    }

    clearList() {
        this.myomectomyFocus.restore();
        this.isMyomectomyList = false;
        this.contentContainer.style.paddingBottom = '20px';
        this._lastMeshListForTabs = [];
        this.activeCategoryTab = 'all';
        this.isPlanningMode = false;
        this.isLungList = false;
        this._meshOpacityMap.clear();
        this._meshMaterialPrevStateMap.clear();
        this._meshMaterialInitialStateMap.clear();
        this.clearObjectList();
        console.log("Clearing object list");
        // 패널 의 모든 객체 목록을 제거
        const panel = document.getElementById("objectListPanel");
        if (panel) {
            while (panel.firstChild) {
                panel.removeChild(panel.firstChild);
            }
        }

        // 선택된 객체 초기화
        this.selectedObject = null;
        this.selectedMeshName = null;
    }

    // close 메서드 추가
    close() {
        if (this.isOpen) {
            // 패널 UI 업데이트
            const panelWidth = "250px";
            this.panel.style.left = `-${panelWidth}`;
            this.toggleContainer.style.left = "0";
            this.toggleContainer.firstChild.style.transform = "rotate(0)";

            setTimeout(() => {
                this.panel.style.display = "none";
            }, 300);

            this.isOpen = false;
        }

        // 드래그 스크롤 이벤트 리스너 정리
        if (this.dragScrollHandlers) {
            document.removeEventListener("mousemove", this.dragScrollHandlers.mouseMove);
            document.removeEventListener("mouseup", this.dragScrollHandlers.mouseUp);
            if (this.dragScrollHandlers.keyDown) {
                document.removeEventListener("keydown", this.dragScrollHandlers.keyDown);
            }
            if (this.dragScrollHandlers.container) {
                this.dragScrollHandlers.container.removeEventListener("touchstart", this.dragScrollHandlers.touchStart);
                this.dragScrollHandlers.container.removeEventListener("touchmove", this.dragScrollHandlers.touchMove);
                this.dragScrollHandlers.container.removeEventListener("touchend", this.dragScrollHandlers.touchEnd);
            }
            this.dragScrollHandlers = null;
        }
    }

    // meshes를 설정하는 새로운 메서드
    setMeshes(meshes) {
        console.log("Setting meshes:", meshes);
        this.meshes = meshes;
    }

    setToggleCallback(callback) {
        this.onToggleObject = callback;
    }

    updateTheme(isDarkMode) {
        console.log("ObjectListPanel updateTheme called with isDarkMode:", isDarkMode);
        this.isDarkMode = isDarkMode;
        console.log("ObjectListPanel isDarkMode updated to:", this.isDarkMode);

        // 모드 전환 시 transition 일시 제거
        const originalPanelTransition = this.panel.style.transition;
        const originalToggleTransition = this.toggleContainer.style.transition;
        
        this.panel.style.transition = "none";
        this.toggleContainer.style.transition = "none";

        // 토널 배경색 업데이트
        this.panel.style.backgroundColor = isDarkMode
            ? Constants.UI.PANEL.DARK.BACKGROUND
            : Constants.UI.PANEL.LIGHT.BACKGROUND;

        this.panel.style.color = isDarkMode
            ? Constants.UI.PANEL.DARK.TEXT
            : Constants.UI.PANEL.LIGHT.TEXT;

        // 클래스로 지시선 요소들 선택
        const hierarchyLines = this.panel.querySelectorAll(".hierarchy-line");
        hierarchyLines.forEach((line) => {
            line.style.backgroundColor = isDarkMode
                ? "rgba(255,255,255,0.4)"
                : "rgba(70,70,70,0.4)";
        });

        // 전체 토글 버튼 업데이트
        const toggleAllContainer =
            this.contentContainer?.querySelector("div:first-child");
        if (toggleAllContainer) {
            toggleAllContainer.style.backgroundColor = isDarkMode
                ? "rgba(255, 255, 255, 0.15)"
                : "rgba(70, 70, 70, 0.15)";

            const label = toggleAllContainer.querySelector("span");
            if (label) {
                label.style.color = isDarkMode ? "white" : "black";
            }

            const toggleButton = toggleAllContainer.querySelector("button");
            if (toggleButton && toggleButton.querySelector("svg")) {
                toggleButton
                    .querySelector("svg")
                    .setAttribute("fill", isDarkMode ? "white" : "black");
            }
        }

        // 토널 스타일 업데이트 (Glassmorphism)
        Object.assign(this.panel.style, {
            backgroundColor: isDarkMode
                ? "rgba(0, 0, 0, 0.4)"
                : "rgba(255, 255, 255, 0.4)",
            backdropFilter: "blur(20px) saturate(120%)",
            color: isDarkMode ? "white" : "black",
            border: isDarkMode
                ? "1px solid rgba(255, 255, 255, 0.08)"
                : "1px solid rgba(255, 255, 255, 0.15)",
            boxShadow: isDarkMode
                ? "2px 0 8px rgba(0, 0, 0, 0.2), inset 0 1px 0 rgba(255, 255, 255, 0.1)"
                : "2px 0 8px rgba(0, 0, 0, 0.1), inset 0 1px 0 rgba(255, 255, 255, 0.2)",
        });

        // 토글 버튼 스타일 업데이트 (Glassmorphism)
        Object.assign(this.toggleContainer.style, {
            backgroundColor: isDarkMode
                ? "rgba(0, 0, 0, 0.1)"
                : "rgba(255, 255, 255, 0.08)",
            backdropFilter: "blur(15px) saturate(120%)",
            border: isDarkMode
                ? "1px solid rgba(255, 255, 255, 0.05)"
                : "1px solid rgba(255, 255, 255, 0.08)",
            boxShadow: isDarkMode
                ? "2px 0 8px rgba(0, 0, 0, 0.15), inset 0 1px 0 rgba(255, 255, 255, 0.1)"
                : "2px 0 8px rgba(0, 0, 0, 0.06), inset 0 1px 0 rgba(255, 255, 255, 0.2)",
        });

        // 토글 아이콘 색상 업데이트
        const toggleIcon = this.toggleContainer.querySelector("svg");
        if (toggleIcon) {
            toggleIcon.setAttribute("fill", isDarkMode ? "white" : "black");
        }

        // 모든 리스트 아이템 업데이트
        const listItems = this.panel.querySelectorAll(".control-row");
        listItems.forEach((item) => {
            // 배경색 업데이트
            item.style.backgroundColor = isDarkMode
                ? "rgba(255, 255, 255, 0.1)"
                : "rgba(230, 230, 230, 0.95)";

            // 텍스트 색상 업데이트
            const label = item.querySelector("span");
            if (label) {
                label.style.color = isDarkMode ? "white" : "black";
            }

            // visibility 아이콘 업데이트
            const visibilityIcon = item.querySelector(
                ".visibility-toggle-icon"
            );
            if (visibilityIcon) {
                visibilityIcon.setAttribute(
                    "fill",
                    isDarkMode ? "white" : "black"
                );
            }

            // opacity 아이콘 업데이트
            const opacityIcon = item.querySelector(".opacity-control-icon");
            if (opacityIcon) {
                opacityIcon.setAttribute(
                    "fill",
                    isDarkMode ? "white" : "black"
                );
            }

            // delete 아이콘 업데이트
            const deleteIcon = item.querySelector(".delete-icon");
            if (deleteIcon) {
                deleteIcon.setAttribute("fill", isDarkMode ? "white" : "black");
            }
        });

        // hover 효과 업데이트를 위해 모든 행에 대해 이벤트 리스너 재설정
        listItems.forEach((row) => {
            this.addRowHoverEffects(row);
        });

        // 카테고리 탭 바 배경/텍스트 색상 즉시 업데이트
        const tabButtons = this.panel.querySelectorAll(".category-tab-button");
        tabButtons.forEach((btn) => {
            const isActive = btn.dataset.tabActive === "1";
            btn.style.backgroundColor = isActive
                ? Constants.COLORS.PRIMARY_ACCENT
                : isDarkMode
                    ? "rgba(255, 255, 255, 0.12)"
                    : "rgba(0, 0, 0, 0.08)";
            btn.style.color = isActive ? "#ffffff" : isDarkMode ? "white" : "black";
        });

        // 카테고리 전체 토글 행(라벨/배경/아이콘) 즉시 업데이트
        const planningTitle = this.panel.querySelector('.lung-planning-title');
        if (planningTitle) planningTitle.style.color = isDarkMode ? '#ffffff' : '#222222';
        this.panel.querySelectorAll(".category-toggle-row").forEach(categoryToggleRow => {
            categoryToggleRow.style.backgroundColor = isDarkMode
                ? "rgba(255, 255, 255, 0.08)"
                : "rgba(70, 70, 70, 0.08)";

            const toggleLabel = categoryToggleRow.querySelector(".category-toggle-label");
            if (toggleLabel) {
                toggleLabel.style.color = isDarkMode ? "white" : "black";
            }

            const toggleVisibilityBtn = categoryToggleRow.querySelector(
                ".category-toggle-visibility-btn"
            );
            if (toggleVisibilityBtn) {
                const category = categoryToggleRow.dataset.category;
                const meshes = category ? this.getCategoryMeshes(category) : [];
                const allVisible = meshes.length > 0 && meshes.every((mesh) => mesh.visible);
                toggleVisibilityBtn.innerHTML = this.getVisibilityIcon(allVisible);
            }
        });

        // 계층 구조 아이콘 색상 업데이트
        const hierarchyIcons = this.panel.querySelectorAll(
            '.control-row svg[viewBox="0 0 24 24"]'
        );
        hierarchyIcons.forEach((icon) => {
            icon.style.fill = isDarkMode
                ? Constants.UI.PANEL.DARK.TEXT
                : Constants.UI.PANEL.LIGHT.TEXT;
        });

        // 모든 SVG 아이콘 색상 업데이트
        const allSvgIcons = this.panel.querySelectorAll("svg");
        allSvgIcons.forEach((svg) => {
            const iconColor = isDarkMode ? "white" : "black";

            // visibility, opacity, delete 아이콘 모두 포함
            if (
                svg.classList.contains("visibility-toggle-icon") ||
                svg.classList.contains("opacity-control-icon") ||
                svg.classList.contains("delete-icon")
            ) {
                // fill 속성이 있는 경우만 업데이트
                if (svg.getAttribute("fill")) {
                    svg.setAttribute("fill", iconColor);
                }

                // path 요소들의 fill과 stroke 업데이트
                svg.querySelectorAll("path").forEach((path) => {
                    if (
                        path.getAttribute("fill") &&
                        path.getAttribute("fill") !== "none"
                    ) {
                        path.setAttribute("fill", iconColor);
                    }
                    if (path.getAttribute("stroke")) {
                        path.setAttribute("stroke", iconColor);
                    }
                });
            }
        });

        // transition 복원
        requestAnimationFrame(() => {
            this.panel.style.transition = originalPanelTransition;
            this.toggleContainer.style.transition = originalToggleTransition;
        });

        // 메시 이름 표시 토글 버튼 테마 업데이트
        if (this.meshTooltipToggle) {
            this.updateMeshTooltipToggleState();
            // 토글 컨테이너 배경색 업데이트
            if (this.meshTooltipToggleContainer) {
                this.meshTooltipToggleContainer.style.backgroundColor = isDarkMode
                    ? "rgba(255, 255, 255, 0.15)"
                    : "rgba(70, 70, 70, 0.15)";
                this.meshTooltipToggleContainer.style.borderTop = isDarkMode
                    ? "1px solid rgba(255, 255, 255, 0.1)"
                    : "1px solid rgba(0, 0, 0, 0.1)";
                
                // 라벨 색상 업데이트
                const label = this.meshTooltipToggleContainer.querySelector("span");
                if (label) {
                    label.style.color = isDarkMode ? "white" : "black";
                }
            }
        }
    }

    // 삭제 아이콘 SVG 함수 추가
    getDeleteIcon() {
        const iconColor = this.isDarkMode ? "white" : "black";
        return `
            <svg class="delete-icon" xmlns="http://www.w3.org/2000/svg" height="24" viewBox="0 -960 960 960" width="24" fill="${iconColor}">
                <path d="m256-200-56-56 224-224-224-224 56-56 224 224 224-224 56 56-224 224 224 224-56 56-224-224-224 224Z"/>
            </svg>
        `;
    }

    addMeasurement(measurement) {
        console.log(
            "Adding measurement to panel, measurement data:",
            measurement
        );

        if (!measurement || !measurement.value) {
            console.error("Invalid measurement data:", measurement);
            return;
        }

        // 현재 테마에 맞는 색상 설정
        const textColor = this.isDarkMode ? "white" : "black";
        const bgColor = this.isDarkMode
            ? "rgba(255, 255, 255, 0.1)"
            : "rgb(240, 240, 240)";

        const itemDiv = document.createElement("div");
        itemDiv.className = "control-row";
        Object.assign(itemDiv.style, {
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            padding: "10px", // control-row와 동일한 패딩
            margin: "0 0 15px", // control-row와 동일한 마진
            height: "48px",
            backgroundColor: bgColor, // 현재 테마에 맞는 배경색
            borderRadius: "4px",
            cursor: "pointer",
            boxSizing: "border-box",
            transition: "all 0.3s ease",
        });

        // 측정값 텍스트
        const nameSpan = document.createElement("span");
        nameSpan.textContent = `${
            measurement.type === "distance"
                ? `D : ${measurement.value} mm`
                : `A : ${measurement.value} °`
        }`;
        Object.assign(nameSpan.style, {
            opacity: "1",
            color: this.isDarkMode ? "white" : "black",
            transition: "all 0.3s ease",
            fontSize: "13px", // mesh 이름과 동일한 크기로 설정
        });

        // 컨트롤 버튼 컨테이너
        const buttonContainer = document.createElement("div");
        Object.assign(buttonContainer.style, {
            display: "flex",
            gap: "8px",
            alignItems: "center",
        });

        // Visibility 토글 버튼
        const visibilityBtn = document.createElement("button");
        visibilityBtn.innerHTML = this.getVisibilityIcon(true); // 이미 isDarkMode를 고려하는 함수
        Object.assign(visibilityBtn.style, {
            background: "none",
            border: "none",
            cursor: "pointer",
            padding: "4px",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            color: textColor, // 현재 테마에 맞는 버튼 색상
        });

        // Delete 버튼
        const deleteBtn = document.createElement("button");
        deleteBtn.innerHTML = this.getDeleteIcon(); // 이미 isDarkMode를 고려하는 함수
        Object.assign(deleteBtn.style, {
            background: "none",
            border: "none",
            cursor: "pointer",
            padding: "4px",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            color: textColor, // 현재 테마에 맞는 버튼 색상
        });

        // Visibility 토글 버튼 이벤트
        visibilityBtn.onclick = (e) => {
            e.stopPropagation();
            const isVisible = measurement.markers[0]?.visible ?? true;
            const newVisibility = !isVisible;

            // 마커, 라인, 라벨 visibility 토글
            measurement.markers?.forEach(
                (marker) => (marker.visible = newVisibility)
            );
            measurement.lines?.forEach(
                (line) => (line.visible = newVisibility)
            );
            if (measurement.label) {
                measurement.label.visible = newVisibility;
            }

            // 버튼 아이콘과 텍스트 투명도 업데이트
            visibilityBtn.innerHTML = this.getVisibilityIcon(newVisibility);
            nameSpan.style.opacity = newVisibility ? "1" : "0.5";
            visibilityBtn.style.opacity = newVisibility ? "1" : "0.5";

            // 씬 업데이트 요청
            if (this.liverViewer) {
                this.liverViewer.requestRender();
            }
        };

        // Delete 버튼 이벤트
        deleteBtn.onclick = (e) => {
            e.stopPropagation();

            // 마커 제거
            measurement.markers?.forEach((marker) => {
                if (marker) {
                    marker.removeFromParent();
                    marker.geometry?.dispose();
                    marker.material?.dispose();
                }
            });

            // 라인 제거
            measurement.lines?.forEach((line) => {
                if (line) {
                    line.removeFromParent();
                    line.geometry?.dispose();
                    line.material?.dispose();
                }
            });

            // 라벨 제거
            if (measurement.label) {
                measurement.label.removeFromParent();
                measurement.label.element?.remove();
            }

            // UI에서 항목 제거
            itemDiv.remove();

            // 씬 업데이트 요청
            if (this.liverViewer) {
                this.liverViewer.requestRender();
            }
        };

        buttonContainer.appendChild(visibilityBtn);
        buttonContainer.appendChild(deleteBtn);
        itemDiv.appendChild(nameSpan);
        itemDiv.appendChild(buttonContainer);

        if (this.contentContainer) {
            this.contentContainer.appendChild(itemDiv);
        } else {
            console.error("Content container not found");
        }

        // 패널이 닫혀있으면 열기
        if (!this.isOpen) {
            this.togglePanel();
        }
    }

    // visibility 아이콘 SVG 함수도 클래스 내부에 있어야 함
    getVisibilityIcon(isVisible) {
        const iconColor = this.isDarkMode ? "white" : "black";
        return isVisible
            ? `<svg class="visibility-toggle-icon" viewBox="0 0 24 24" width="20" height="20" fill="${iconColor}">
                <path d="M12 4.5C7 4.5 2.73 7.61 1 12c1.73 4.39 6 7.5 11 7.5s9.27-3.11 11-7.5c-1.73-4.39-6-7.5-11-7.5zM12 17c-2.76 0-5-2.24-5-5s2.24-5 5-5 5 2.24 5 5-2.24 5-5 5zm0-8c-1.66 0-3 1.34-3 3s1.34 3 3 3 3-1.34 3-3-3-3-3-3z"/>
            </svg>`
            : `<svg class="visibility-toggle-icon" viewBox="0 0 24 24" width="20" height="20" fill="${iconColor}">
                <path d="M12 7c2.76 0 5 2.24 5 5 0 .65-.13 1.26-.36 1.83l2.92 2.92c1.51-1.26 2.7-2.89 3.43-4.75-1.73-4.39-6-7.5-11-7.5-1.4 0-2.74.25-3.98.7l2.16 2.16C10.74 7.13 11.35 7 12 7zM2 4.27l2.28 2.28.46.46C3.08 8.3 1.78 10.02 1 12c1.73 4.39 6 7.5 11 7.5 1.55 0 3.03-.3 4.38-.84l.42.42L19.73 22 21 20.73 3.27 3 2 4.27zM7.53 9.8l1.55 1.55c-.05.21-.08.43-.08.65 0 1.66 1.34 3 3 3 .22 0 .44-.03.65-.08l1.55 1.55c-.67.33-1.41.53-2.2.53-2.76 0-5-2.24-5-5 0-.79.2-1.53.53-2.2zm4.31-.78l3.15 3.15.02-.16c0-1.66-1.34-3-3-3l-.17.01z"/>
            </svg>`;
    }

    // 투명도 아이콘 SVG 함수 추가
    getOpacityIcon(isDarkMode) {
        const iconColor = isDarkMode ? "white" : "black";
        return {
            full: `<svg class="opacity-control-icon" xmlns="http://www.w3.org/2000/svg" height="24" viewBox="0 -960 960 960" width="24" fill="${iconColor}">
                <path d="M480-144q-125 0-212.5-86.5T180-440q0-60 22.5-112.5T264-645l216-219 217 220q38 40 60.5 92T780-440q0 123-87.5 209.5T480-144Z"/>
            </svg>`,
            medium: `<svg class="opacity-control-icon" xmlns="http://www.w3.org/2000/svg" height="24" viewBox="0 -960 960 960" width="24">
                <path d="M480-144q-125 0-212.5-86.5T180-440q0-60 22.5-112.5T264-645l216-219 217 220q38 40 60.5 92T780-440q0 123-87.5 209.5T480-144Z" fill="none" stroke="${iconColor}" stroke-width="50"/>
                <path d="M480-144q-125 0-212.5-86.5T180-440q0-60 22.5-112.5T264-645l216-219 217 220q38 40 60.5 92T780-440q0 123-87.5 209.5T480-144Z" fill="${iconColor}" clip-path="url(#clip60)"/>
                <defs>
                    <clipPath id="clip60">
                        <rect x="0" y="-640" width="960" height="576" />
                    </clipPath>
                </defs>
            </svg>`,
            low: `<svg class="opacity-control-icon" xmlns="http://www.w3.org/2000/svg" height="24" viewBox="0 -960 960 960" width="24">
                <path d="M480-144q-125 0-212.5-86.5T180-440q0-60 22.5-112.5T264-645l216-219 217 220q38 40 60.5 92T780-440q0 123-87.5 209.5T480-144Z" fill="none" stroke="${iconColor}" stroke-width="50"/>
                <path d="M480-144q-125 0-212.5-86.5T180-440q0-60 22.5-112.5T264-645l216-219 217 220q38 40 60.5 92T780-440q0 123-87.5 209.5T480-144Z" fill="${iconColor}" clip-path="url(#clip30)"/>
                <defs>
                    <clipPath id="clip30">
                        <rect x="0" y="-320" width="960" height="228" />
                    </clipPath>
                </defs>
            </svg>`,
            none: `<svg class="opacity-control-icon" xmlns="http://www.w3.org/2000/svg" height="24" viewBox="0 -960 960 960" width="24">
                <path d="M480-144q-125 0-212.5-86.5T180-440q0-60 22.5-112.5T264-645l216-219 217 220q38 40 60.5 92T780-440q0 123-87.5 209.5T480-144Z" fill="none" stroke="${iconColor}" stroke-width="50"/>
                <path d="M480-144q-125 0-212.5-86.5T180-440q0-60 22.5-112.5T264-645l216-219 217 220q38 40 60.5 92T780-440q0 123-87.5 209.5T480-144Z" fill="${iconColor}" clip-path="url(#clip0)"/>
                <defs>
                    <clipPath id="clip0">
                        <rect x="0" y="0" width="0" height="0" />
                    </clipPath>
                </defs>
            </svg>`,
        };
    }

    updateObjectVisibility(meshId, visible) {
        const row = this.contentContainer.querySelector(
            `[data-mesh-id="${meshId}"]`
        );
        if (row) {
            row.syncVisibility?.(visible);
            // visibility 버튼 찾기
            const buttons = row.querySelectorAll("button");
            const visibilityButton = Array.from(buttons).find((button) =>
                button.querySelector(".visibility-toggle-icon")
            );

            if (visibilityButton) {
                // visibility 아이콘 업데이트
                visibilityButton.innerHTML = this.getVisibilityIcon(visible);
            }

            // 이름 레이블 찾기
            const label = row.querySelector("span");
            if (label) {
                // 기존 이름 유지하면서 visible 상태만 업데이트
                label.style.opacity = visible ? "1" : "0.5";
            }
        }
        this.contentContainer.querySelector('[data-mesh-id="Masses"]')?.syncGroupVisibility?.();
    }

    // MeshTooltip 설정 메서드 추가
    setMeshTooltip(meshTooltip) {
        // 이전 MeshTooltip의 userDisabled 상태 저장
        const wasUserDisabled = this.meshTooltip ? this.meshTooltip.userDisabled : false;
        
        this.meshTooltip = meshTooltip;
        
        // 이전에 사용자가 비활성화한 상태였다면 새 인스턴스에도 적용
        if (wasUserDisabled && this.meshTooltip) {
            this.meshTooltip.userDisabled = true;
            this.meshTooltip.isEnabled = false;
        }
        
        // 토글이 이미 생성되어 있다면 상태 업데이트
        if (this.meshTooltipToggle) {
            this.updateMeshTooltipToggleState();
        }
    }

    /**
     * LabelManager 설정 메서드
     * @param {MeshLabelManager} labelManager
     */
    setLabelManager(labelManager) {
        this.labelManager = labelManager;
        console.log('[ObjectListPanel] LabelManager set, creating toggle', labelManager);
        // labelManager가 설정되고 라벨이 있을 때만 토글 생성
        if (this.labelManager && this.panel && !this.meshLabelToggleContainer && this.labelManager.getLabelCount() > 0) {
            this.createMeshLabelToggle();
        }
    }

    /**
     * 라벨 토글 갱신 메서드 (모델 로드 후 호출)
     */
    updateLabelToggle() {
        if (!this.labelManager) return;
        
        const hasLabels = this.labelManager.getLabelCount() > 0;
        
        if (hasLabels && !this.meshLabelToggleContainer) {
            // 라벨이 있는데 토글이 없으면 생성
            this.createMeshLabelToggle();
            console.log('[ObjectListPanel] Label toggle created after model load');
        } else if (!hasLabels && this.meshLabelToggleContainer) {
            // 라벨이 없는데 토글이 있으면 제거
            this.meshLabelToggleContainer.remove();
            this.meshLabelToggleContainer = null;
            console.log('[ObjectListPanel] Label toggle removed');
        }
    }

    /**
     * 2D 라벨 표시 토글 버튼 생성
     */
    createMeshLabelToggle() {
        // labelManager가 없거나 라벨이 없으면 토글 생성 안함
        if (!this.labelManager || this.labelManager.getLabelCount() === 0) {
            console.warn("[ObjectListPanel] 라벨이 없어서 토글을 생성하지 않습니다");
            return;
        }

        console.log(`[ObjectListPanel] Creating label toggle. Existing labels: ${this.labelManager.getLabelCount()}`);

        const toggleContainer = document.createElement("div");
        Object.assign(toggleContainer.style, {
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            padding: "12px 20px",
            backgroundColor: this.isDarkMode
                ? "rgba(255, 255, 255, 0.15)"
                : "rgba(70, 70, 70, 0.15)",
            borderRadius: "0",
            borderTop: this.isDarkMode
                ? "1px solid rgba(255, 255, 255, 0.1)"
                : "1px solid rgba(0, 0, 0, 0.1)",
            flexShrink: "0",
        });

        // 라벨 생성
        const label = document.createElement("span");
        label.textContent = "2D Label Display";
        Object.assign(label.style, {
            fontSize: "14px",
            fontWeight: "500",
            color: this.isDarkMode ? "white" : "black",
        });

        // 토글 버튼 생성
        const toggleButton = document.createElement("button");
        this.meshLabelToggle = toggleButton;
        Object.assign(toggleButton.style, {
            background: "none",
            border: "none",
            cursor: "pointer",
            padding: "4px",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            borderRadius: "4px",
            transition: "background-color 0.2s",
        });

        // 초기 상태 설정 - labelManager의 실제 상태를 기반으로
        this.labelManagerEnabled = this.labelManager.areAllLabelsVisible ? this.labelManager.areAllLabelsVisible() : true;
        this.updateMeshLabelToggleState();

        // 토글 버튼 클릭 이벤트
        toggleButton.addEventListener("click", () => {
            if (this.labelManager) {
                this.labelManagerEnabled = !this.labelManagerEnabled;
                console.log(`[ObjectListPanel] Label toggle clicked: ${this.labelManagerEnabled}`);
                this.labelManager.setAllLabelsVisible(this.labelManagerEnabled);
                this.updateMeshLabelToggleState();
                console.log(`[ObjectListPanel] 2D 라벨 표시 ${this.labelManagerEnabled ? '활성화' : '비활성화'}`);
            } else {
                console.warn("[ObjectListPanel] LabelManager가 설정되지 않았습니다");
            }
        });

        toggleContainer.appendChild(label);
        toggleContainer.appendChild(toggleButton);
        this.panel.appendChild(toggleContainer);
        this.meshLabelToggleContainer = toggleContainer;
    }

    /**
     * 2D 라벨 표시 토글 버튼 상태 업데이트
     */
    updateMeshLabelToggleState() {
        if (!this.meshLabelToggle) return;

        const isEnabled = this.labelManagerEnabled;
        const iconColor = this.isDarkMode ? "white" : "black";

        if (isEnabled) {
            // 체크된 상태
            this.meshLabelToggle.innerHTML = `
                <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="${iconColor}">
                    <path d="M19 3H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2zm0 16H5V5h14v14zM17.99 9l-1.41-1.42-6.59 6.59-2.58-2.57-1.42 1.41 4 3.99z"/>
                </svg>
            `;
            this.meshLabelToggle.style.backgroundColor = this.isDarkMode
                ? "rgba(255, 255, 255, 0.2)"
                : "rgba(70, 70, 70, 0.2)";
        } else {
            // 체크 해제된 상태
            this.meshLabelToggle.innerHTML = `
                <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="${iconColor}">
                    <path d="M19 5v14H5V5h14m0-2H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2z"/>
                </svg>
            `;
            this.meshLabelToggle.style.backgroundColor = "transparent";
        }
    }

    /**
     * 메시 이름 표시 토글 버튼 생성
     */
    createMeshTooltipToggle() {
        const toggleContainer = document.createElement("div");
        Object.assign(toggleContainer.style, {
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            padding: "12px 20px",
            backgroundColor: this.isDarkMode
                ? "rgba(255, 255, 255, 0.15)"
                : "rgba(70, 70, 70, 0.15)",
            borderRadius: "0",
            borderTop: this.isDarkMode
                ? "1px solid rgba(255, 255, 255, 0.1)"
                : "1px solid rgba(0, 0, 0, 0.1)",
            flexShrink: "0", // flex item이 축소되지 않도록
        });

        // 라벨 생성
        const label = document.createElement("span");
        label.textContent = "Mesh Name Display";
        Object.assign(label.style, {
            fontSize: "14px",
            fontWeight: "500",
            color: this.isDarkMode ? "white" : "black",
        });

        // 토글 버튼 생성
        const toggleButton = document.createElement("button");
        this.meshTooltipToggle = toggleButton;
        Object.assign(toggleButton.style, {
            background: "none",
            border: "none",
            cursor: "pointer",
            padding: "4px",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            borderRadius: "4px",
            transition: "background-color 0.2s",
        });

        // 초기 상태 설정 (기본값: 비활성화)
        const isEnabled = this.meshTooltip ? this.meshTooltip.isEnabled : false;
        this.updateMeshTooltipToggleState();

        // 토글 버튼 클릭 이벤트
        toggleButton.addEventListener("click", () => {
            if (this.meshTooltip) {
                // 현재 실제 활성화 상태 확인 (userDisabled 고려)
                const currentState = this.meshTooltip.isEnabled && !this.meshTooltip.userDisabled;
                const newState = !currentState;
                // 사용자 액션임을 명시하여 설정, scene 전달하여 기존 메시들에 tooltip 생성
                const scene = this.liverViewer ? this.liverViewer.scene : null;
                this.meshTooltip.setEnabled(newState, true, scene);
                this.updateMeshTooltipToggleState();
                console.log(`[ObjectListPanel] 메시 이름 표시 ${newState ? '활성화' : '비활성화'}`);
            } else {
                console.warn("[ObjectListPanel] MeshTooltip이 설정되지 않았습니다");
            }
        });

        toggleContainer.appendChild(label);
        toggleContainer.appendChild(toggleButton);
        // 패널의 직접 자식으로 추가 (contentContainer가 아닌)
        this.panel.appendChild(toggleContainer);
        this.meshTooltipToggleContainer = toggleContainer;
    }

    /**
     * 메시 이름 표시 토글 버튼 상태 업데이트
     */
    updateMeshTooltipToggleState() {
        if (!this.meshTooltipToggle) return;

        // userDisabled 상태를 확인하여 실제 활성화 상태 결정
        const isEnabled = this.meshTooltip ? 
            (this.meshTooltip.isEnabled && !this.meshTooltip.userDisabled) : false;
        const iconColor = this.isDarkMode ? "white" : "black";

        // 체크박스 스타일 토글 아이콘
        if (isEnabled) {
            // 체크된 상태
            this.meshTooltipToggle.innerHTML = `
                <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="${iconColor}">
                    <path d="M19 3H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2zm0 16H5V5h14v14zM17.99 9l-1.41-1.42-6.59 6.59-2.58-2.57-1.42 1.41 4 3.99z"/>
                </svg>
            `;
            this.meshTooltipToggle.style.backgroundColor = this.isDarkMode
                ? "rgba(255, 255, 255, 0.2)"
                : "rgba(70, 70, 70, 0.2)";
        } else {
            // 체크 해제된 상태
            this.meshTooltipToggle.innerHTML = `
                <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="${iconColor}">
                    <path d="M19 5v14H5V5h14m0-2H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2z"/>
                </svg>
            `;
            this.meshTooltipToggle.style.backgroundColor = "transparent";
        }
    }

    /**
     * 드래그 스크롤 기능 설정
     * 마우스 클릭 후 드래그하여 패널을 스크롤할 수 있게 함
     */
    setupDragScroll() {
        if (!this.contentContainer) {
            return;
        }

        let isDragging = false;
        let startY = 0;
        let startScrollTop = 0;

        // 버튼/입력 요소 및 서랍형 섹션 헤더(role="button")는 드래그 스크롤 대상에서 제외
        // (제외하지 않으면 모바일에서 touchstart의 preventDefault가 탭의 click 합성 자체를 막아
        //  서랍 펼침/접기 토글이 동작하지 않게 됨)
        const isDragScrollExcludedTarget = (target) =>
            target.tagName === "BUTTON" ||
            target.tagName === "INPUT" ||
            !!target.closest("button") ||
            !!target.closest("input") ||
            !!target.closest('[role="button"]');

        // 마우스 다운 이벤트
        this.contentContainer.addEventListener("mousedown", (e) => {
            // 버튼이나 링크 등 인터랙티브 요소는 제외
            if (isDragScrollExcludedTarget(e.target)) {
                return;
            }

            isDragging = true;
            startY = e.clientY;
            startScrollTop = this.contentContainer.scrollTop;
            
            // 드래그 중 커서 변경
            this.contentContainer.style.cursor = "grabbing";
            this.contentContainer.style.userSelect = "none";
            
            e.preventDefault();
        });

        // 마우스 이동 이벤트
        const handleMouseMove = (e) => {
            if (!isDragging) {
                return;
            }

            const deltaY = e.clientY - startY;
            const newScrollTop = startScrollTop - deltaY;
            
            // 스크롤 범위 체크
            const maxScroll = this.contentContainer.scrollHeight - this.contentContainer.clientHeight;
            const clampedScrollTop = Math.max(0, Math.min(maxScroll, newScrollTop));
            
            this.contentContainer.scrollTop = clampedScrollTop;
            
            e.preventDefault();
        };

        // 마우스 업 이벤트
        const handleMouseUp = () => {
            if (isDragging) {
                isDragging = false;
                this.contentContainer.style.cursor = "";
                this.contentContainer.style.userSelect = "";
            }
        };

        // 전역 이벤트 리스너 (드래그가 패널 밖으로 나가도 계속 추적)
        document.addEventListener("mousemove", handleMouseMove);
        document.addEventListener("mouseup", handleMouseUp);

        // 터치 이벤트 지원 (모바일/리모컨 터치패드)
        let touchStartY = 0;
        let touchStartScrollTop = 0;
        let isTouchDragging = false;

        const handleTouchStart = (e) => {
            if (isDragScrollExcludedTarget(e.target)) {
                return;
            }

            if (e.touches.length === 1) {
                isTouchDragging = true;
                touchStartY = e.touches[0].clientY;
                touchStartScrollTop = this.contentContainer.scrollTop;
                e.preventDefault();
            }
        };

        const handleTouchMove = (e) => {
            if (!isTouchDragging || e.touches.length !== 1) {
                return;
            }

            const deltaY = e.touches[0].clientY - touchStartY;
            const newScrollTop = touchStartScrollTop - deltaY;
            
            // 스크롤 범위 체크
            const maxScroll = this.contentContainer.scrollHeight - this.contentContainer.clientHeight;
            const clampedScrollTop = Math.max(0, Math.min(maxScroll, newScrollTop));
            
            this.contentContainer.scrollTop = clampedScrollTop;
            e.preventDefault();
        };

        const handleTouchEnd = () => {
            isTouchDragging = false;
        };

        this.contentContainer.addEventListener("touchstart", handleTouchStart, { passive: false });
        this.contentContainer.addEventListener("touchmove", handleTouchMove, { passive: false });
        this.contentContainer.addEventListener("touchend", handleTouchEnd);

        // 리모컨 방향키로 스크롤 기능 추가
        const handleKeyDown = (e) => {
            // 패널이 열려있지 않으면 무시
            if (!this.isOpen) {
                return;
            }

            // 입력 필드에 포커스가 있으면 무시
            const target = e.target;
            if (target.tagName === "INPUT" || 
                target.tagName === "TEXTAREA" || 
                target.isContentEditable ||
                target.closest("input") ||
                target.closest("textarea")) {
                return;
            }

            const key = e.key || e.code || "";
            const keyCode = e.keyCode;
            let scrollAmount = 0;
            let isScrollKey = false;

            // 상하 방향키 감지
            if (key === "ArrowUp" || keyCode === 38 || 
                key.toUpperCase() === "UP" || 
                key.toUpperCase() === "VK_UP" ||
                key.toUpperCase() === "NAV_UP") {
                scrollAmount = -80; // 위로 스크롤
                isScrollKey = true;
            } else if (key === "ArrowDown" || keyCode === 40 || 
                       key.toUpperCase() === "DOWN" || 
                       key.toUpperCase() === "VK_DOWN" ||
                       key.toUpperCase() === "NAV_DOWN") {
                scrollAmount = 80; // 아래로 스크롤
                isScrollKey = true;
            } else {
                return; // 다른 키는 무시
            }

            if (!isScrollKey) {
                return;
            }

            // 스크롤 실행
            const currentScroll = this.contentContainer.scrollTop;
            const newScrollTop = currentScroll + scrollAmount;
            const maxScroll = this.contentContainer.scrollHeight - this.contentContainer.clientHeight;
            const clampedScrollTop = Math.max(0, Math.min(maxScroll, newScrollTop));
            
            // 개발 모드에서 디버깅 로그 (선택적)
            if (process.env.NODE_ENV === "development") {
                console.log("[ObjectListPanel] 방향키 스크롤:", {
                    key,
                    keyCode,
                    currentScroll,
                    newScrollTop,
                    clampedScrollTop,
                    maxScroll,
                    scrollHeight: this.contentContainer.scrollHeight,
                    clientHeight: this.contentContainer.clientHeight
                });
            }
            
            this.contentContainer.scrollTop = clampedScrollTop;
            
            e.preventDefault();
        };

        document.addEventListener("keydown", handleKeyDown, { passive: false });

        // 이벤트 핸들러 참조 저장 (나중에 정리하기 위해)
        this.dragScrollHandlers = {
            mouseMove: handleMouseMove,
            mouseUp: handleMouseUp,
            touchStart: handleTouchStart,
            touchMove: handleTouchMove,
            touchEnd: handleTouchEnd,
            keyDown: handleKeyDown,
            container: this.contentContainer
        };
    }
}

