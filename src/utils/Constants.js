/**
 * Define viewer-related constants
 * Define default values used in the viewer such as colors, sizes, and modes
 */
// Class that manages each constant value
export const Constants = {
    /**
     * Color constants
     * Define background colors and UI element colors for dark/light modes
     */
    COLORS: {
        // Main brand color
        PRIMARY_ACCENT: '#3A98B9',
        SECONDARY_ACCENT: '#9333EA',  // Purple
        
        DARK_BACKGROUND: '#1a1a1a',
        LIGHT_BACKGROUND: '#ffffff',
        DARK_TEXT: '#ffffff',
        LIGHT_TEXT: '#000000',
        DARK_BORDER: '#333333',
        LIGHT_BORDER: '#dddddd',
        DARK_PANEL: '#242424',
        LIGHT_PANEL: '#ffffff',
        DARK_HOVER: '#2a2a2a',
        LIGHT_HOVER: '#f0f0f0',
      
    },

    /**
     * Size constants
     * UI 요소의 크기와 여백 정의
     */
    SIZES: {
        PANEL_WIDTH: 300,
        PANEL_PADDING: 10,
        BUTTON_HEIGHT: 30,
        BORDER_RADIUS: 4,
    },

    /**
     * 모드 상수
     * 뷰어의 다양한 동작 모드 정의
     */
    MODES: {
        VIEW: 'view',
        TRANSLATE: 'translate',
        ROTATE: 'rotate',
        SCALE: 'scale',
    },

    /**
     * 테이블 타입 매핑
     * 파일명의 키워드에 따라 적용할 테이블 타입과 메서드
     * 더 구체적인 것(CCC, LDKT)을 먼저 배치
     */
    TABLE_TYPES: {
        LUNG: {
            keywords: ['LUNG', 'R_LUNG', 'L_LUNG', 'R Lung', 'L Lung', 'ROI_LUNG'],
            method: 'createLungTable',
            displayName: 'Lung Resection Plan'
        },
        OTHER: {
            keywords: ['_OTHER', '_Other', ' OTHER', ' Other'],
            method: 'createOtherTable',
            displayName: 'Other'
        },
        LT_OTHER: {
            keywords: ['LT_OTHER', 'LT_Other', 'LDLT_OTHER', 'LDLT_Other', 'LDLT Other'],
            method: 'createOtherTable',
            displayName: 'LT Other'
        },
        CCC: {
            keywords: ['CCC'],
            method: 'createCCCTable',
            displayName: 'CCC Surgery'
        },
        HCC: {
            keywords: ['HCC'],
            method: 'createHCCTable',
            displayName: 'HCC Surgery'
        },
        LDKT: {
            keywords: ['LDKT'],
            method: 'createKTTable',
            displayName: 'LDKT Surgery'
        },
        RCC: {
            keywords: ['RCC'],
            method: 'createKTTable',
            displayName: 'RCC Surgery'
        },
        KT: {
            keywords: ['KT'],
            method: 'createKTTable',
            displayName: 'KT Surgery'
        },
        LDLT: {
            keywords: ['LDLT', '5-SECTION', 'RL'],
            method: 'createLDLTTable',
            displayName: 'LDLT Surgery'
        },
        HVT: {
            keywords: ['HVT'],
            method: 'createHVTTable',
            displayName: 'HVT Surgery'
        },
        LEFT: {
            keywords: ['LEFT', 'left'],
            method: 'createLeftTable',
            displayName: 'LEFT Surgery'
        },
        FUSION: {
            keywords: ['FUSION'],
            method: null,  // 표 필요 없음 - 기본 텍스트로 표시
            displayName: 'FUSION Surgery'
        }
    },

    /**
     * 성능 관련 상수
     * FPS 및 렌더링 관련 설정 정의
     */
    PERFORMANCE: {
        TARGET_FPS: 30,
        MIN_FPS: 15,
        MAX_FPS: 60,
    },

    /**
     * 애니메이션 상수
     * 애니메이션 지속 시간과 타이밍 정의
     */
    ANIMATION: {
        DURATION: 300,
        EASING: 'ease-in-out',
    },

    /**
     * 이벤트 상수
     * 커스텀 이벤트 이름 정의
     */
    EVENTS: {
        MODEL_LOADED: 'modelLoaded',
        RENDER_NEEDED: 'renderNeeded',
        STATE_CHANGED: 'stateChanged',
    },

    /**
     * 메시지 상수
     * 사용자에게 표시되는 메시지 정의
     */
    MESSAGES: {
        LOAD_ERROR: '모델을 불러오는 중 오류가 발생했습니다.',
        RENDER_ERROR: '렌더링 중 오류가 발생했습니다.',
        UNSUPPORTED_BROWSER: '지원되지 않는 브라우저입니다.',
    },

    CAMERA: {
        FOV: {
            MOBILE: 60,
            DESKTOP: 45
        },
        NEAR: 0.1,
        FAR: 1000,
        MIN_DISTANCE: 0.1,
        DEFAULT_POSITION: {
            x: 0,
            y: 0,
            z: 5
        }
    },
    
    MATERIAL: {
        HEALTHY: {
            METALNESS: 0.0,
            ROUGHNESS: 0.1,
            TRANSMISSION: 0.5,
            IOR: 1,
            OPACITY: 0.5
        },
        VESSEL: {
            METALNESS: 0.3,
            ROUGHNESS: 0.2,
            CLEARCOAT: 0.5,
            CLEARCOAT_ROUGHNESS: 0.1,
            ENV_MAP_INTENSITY: 1.5
        },
        FIBROSIS: {
            METALNESS: 0.0,
            ROUGHNESS: 0.1,
            TRANSMISSION: 0.5,
            IOR: 1,
            OPACITY: 0.5,
            NORMAL_SCALE: 0.5
        }
    },
    
    /**
     * UI 관련 상수
     * 폰트, 패널, 툴바 등 UI 요소의 스타일 정의
     */
    UI: {
        FONT: {
            FAMILY: "'Pretendard', -apple-system, BlinkMacSystemFont, system-ui, sans-serif",
            SIZES: {
                SMALL: '12px',
                NORMAL: '14px',
                MEDIUM: '16px',
                LARGE: '18px',
                XLARGE: '22px'
            },
            WEIGHTS: {
                LIGHT: 300,
                REGULAR: 400,
                MEDIUM: 500,
                BOLD: 700
            }
        },
        PANEL: {
            WIDTH: 250,
            BACKGROUND_OPACITY: 0.9,
            DARK: {
                BACKGROUND: "rgba(0, 0, 0, 0.9)",
                TEXT: "white",
                HOVER: "rgba(255, 255, 255, 0.2)",
                ROW: "rgba(255, 255, 255, 0.1)"
            },
            LIGHT: {
                BACKGROUND: "rgba(245, 245, 245, 0.95)",
                TEXT: "black",
                HOVER: "rgba(220, 220, 220, 0.95)",
                ROW: "rgba(230, 230, 230, 0.95)"
            },
            TOP_BAR_HEIGHT: "60px",
            MOBILE_TOP_BAR_HEIGHT: "50px"
        },
        TOOLBAR: {
            BUTTON: {
                SIZE: 32,
                ICON_SIZE: 20
            }
        },
        SAFE_AREA: {
            TOP: 'env(safe-area-inset-top, 0px)',
            BOTTOM: 'env(safe-area-inset-bottom, 0px)'
        }
    },
    
    RENDER: {
        TONE_MAPPING: {
            EXPOSURE: 0.65
        },
        PIXEL_RATIO: {
            MOBILE_MAX: 1
        }
    },
    
    //기본으로 불러오는 에셋
    ASSETS: {
        MODELS: {
            LIVER: '/models/LDLT_D_fusion.glb'
        },
        TEXTURES: {
            NORMAL_MAP: './textures/13263-normal.jpg',
            ENVIRONMENT: '/studio_small_03_2k.hdr'
        }
    },

    /**
     * Floating Button 관련 상수
     */
    FLOATING_BUTTONS: {
        CONTAINER: {
            BOTTOM: '20px',
            RIGHT: '20px',
            GAP: '8px',
            Z_INDEX: 900,
            SAFE_AREA_BOTTOM: 'env(safe-area-inset-bottom, 20px)'
        },
        BUTTON: {
            SIZE: 48,
            BORDER_RADIUS: 24,
            PADDING: 0,
            FONT_SIZE: '11px',
            ICON_SIZE: 20
        },
        DARK_MODE: {
            BACKGROUND: 'rgba(50, 50, 50, 0.95)',
            TEXT: '#ffffff',
            BORDER: '#666666',
            HOVER: 'rgba(70, 70, 70, 0.95)',
            SHADOW: '0 4px 12px rgba(0, 0, 0, 0.5)'
        },
        LIGHT_MODE: {
            BACKGROUND: 'rgba(240, 240, 240, 0.95)',
            TEXT: '#000000',
            BORDER: '#cccccc',
            HOVER: 'rgba(220, 220, 220, 0.95)',
            SHADOW: '0 4px 12px rgba(0, 0, 0, 0.15)'
        }
    },

    /**
     * XR 모드 관련 상수
     */
    XR_MODE: {
        SESSION_TYPE: 'immersive-ar',
        FEATURES: ['local-floor'],
        REFERENCE_SPACE: 'local-floor'
    },

    /**
     * Stereoscopic 렌더링 관련 상수
     */
    STEREOSCOPIC: {
        ENABLED: false,
        DEFAULT_MODE: 'side-by-side',
        MODES: {
            SIDE_BY_SIDE: 'side-by-side',
            TOP_BOTTOM: 'top-bottom',
            ANAGLYPH: 'anaglyph',
            INTERLACED: 'interlaced'
        },
        INTERLACED_LEFT_EYE_ON_ODD: true,
        EYE_SEPARATION: 65,
        CONVERGENCE_DISTANCE: 2000,
        IOD_ADJUSTMENT_RANGE: [30, 100]
    }
    
};
  
//투명도 컨트롤을 위한 liver keywords
export const LIVER_KEYWORDS = [
    "liver",
    "lobe","Rtlobe","Ltlobe","Rt_lobe","Lt_lobe",
    "LLS", "LMS", "Spigelian",  "Spigel",  "RAS",  "RPS",
    "RHVt", "RSHVt", "RIHVt", "RIHVat", "RIHVpt",
    "MHVt", "V5t", "V58t", "V8t",
    "V4t", "V4at", "V4bt", "LHVt", "Remnant", "Resection",
    "Seg1", "Seg2", "Seg3","Seg4","Seg5","Seg6","Seg7","Seg8",
    "P6", "P6v","P6d", "P67", "P7", "P7v", "P7d", "P7d","P5","P5v","P5d",
    "P58", "P8","P8v","P8d","P4","P4v","P4d","P3","P23", "P2","P1","S1","S2","S3",
    "S4","S5","S6","S7","S8", "seg1","seg2","seg3","seg4","seg5","seg6","seg7","seg8",
    "s1","s2","s3","s4","s5","s6","s7","s8", "Seg1","Seg2","Seg3","Seg4","Seg5","Seg6","Seg7","Seg8",
    "front", "back"
];

// Fibroid 관련 메시를 위한 키워드들
export const FIBROID_KEYWORDS = [
    "fibroid",
    "fibroids",
];

// Mass 관련 메시를 위한 키워드들 (종양/암 등)
export const MASS_KEYWORDS = [
    "tumor",
    "cancer",
    "mass",
    "cyst"
];

// 폐절제술 관련 메시 키워드 (폐엽 부분)
export const LUNG_RESECTION_KEYWORDS = [
    "LLL",           // Left Lower Lobe
    "LUL",           // Left Upper Lobe
    "RLL",           // Right Lower Lobe
    "RML",           // Right Middle Lobe
    "RUL",           // Right Upper Lobe
    "LUL_Preserved", // Left Upper Lobe - Preserved
    "LUL_Target",    // Left Upper Lobe - Target
    "S1b", "S1c", "S1a", // Left Upper Lobe segments
    "S2b", "S2a",          // Left Upper Lobe segments
    "S3a", "S3b",          // Left Upper Lobe segments
    "S4a", "S4b",          // Left Lower Lobe segments
    "S5a", "S5b",          // Left Lower Lobe segments
    "S6a", "S6b",           // Left Lower Lobe segments
    "S1", "S2", "S3", "S4", "S5", "S6", "S7", "S8", "S9", "S10", // Right Lung segments
    "seg1", "seg2", "seg3", "seg4", "seg5", "seg6", "seg7", "seg8","seg9", "seg10",
    "Target", "margin"

];

// PCD 관련 메시 키워드
export const PCD_KEYWORDS = [
    "subcutaneous_Fat", "fluid_collection", "colon_ROI"
];

// 오브젝트 리스트 패널 그룹핑용 키워드 (폐엽/동맥/정맥/기관지)
export const LOBE_GROUP_KEYWORDS = ["LUL", "LLL", "RUL", "RML", "RLL", "lobe", "Remnant", "Accessory"];
// 폐구역(segment) 번호 표기 - 단어 단위(토큰) 매칭 전용, S1~S10 및 a/b/c 하위구역 포함
export const LOBE_SEGMENT_TOKENS = [
    "s1", "s2", "s3", "s4", "s5", "s6", "s7", "s8", "s9", "s10",
    "s1a", "s1b", "s1c", "s2a", "s2b", "s3a", "s3b", "s4a", "s4b", "s5a", "s5b", "s6a", "s6b",
    // 간구역(segment) 번호 표기 - seg1~seg8 (Seg2, seg3 등 대소문자 변형 포함, 소문자 비교로 매칭)
    "seg1", "seg2", "seg3", "seg4", "seg5", "seg6", "seg7", "seg8"
];
// 위 토큰 목록에 없는 seg2A/seg2P처럼 뒤에 알파벳 접미사(a/p/s 등)가 붙는 간구역 표기까지 포괄하는 패턴
export const LOBE_SEGMENT_TOKEN_PATTERN = /^(s(10|[1-9])+[a-c]?|seg[1-8][a-z]*)$/;
export const ARTERY_GROUP_KEYWORDS = ["pulmonary_artery", "artery", "arteries"];
export const VEIN_GROUP_KEYWORDS = ["pulmonary_vein", "vein", "veins"];
export const BRONCHUS_GROUP_KEYWORDS = ["bronchus", "airway", "airways"];
export const CANCER_GROUP_KEYWORDS = ["nodule margins", "nodule margin", "nodules", "nodule"];

// DIEP 관련 메시 키워드 (PCD와 동일한 렌더링 설정)
export const DIEP_KEYWORDS = [
    "muscle", "T_muscle", "body"
];

// 투명도 조절 가능한 mesh 이름 키워드 (통합 관리)
export const OPACITY_CONTROLLABLE_KEYWORDS = [
    ...LIVER_KEYWORDS,
    ...LUNG_RESECTION_KEYWORDS,
    ...PCD_KEYWORDS,
    ...DIEP_KEYWORDS,
    ...ARTERY_GROUP_KEYWORDS,
    ...VEIN_GROUP_KEYWORDS,
    ...BRONCHUS_GROUP_KEYWORDS,
    "vessel", "capillary", "airways wall",
    "myometrium","uterus", "recipient_cavity", "pancreas", "Pancreas",
    "bladder", "tumor", "cancer", "glissonean_pedicle", "fibroid", "body",
    "stomach wall", "ggo", "ggn", "spicule",
    "Fibrotic tissue", "perirenal fat", "cortex"
];

// 정확히 일치할 때만 투명도 조절 허용할 mesh 이름 (폐 절제술 - 정맥) - 사용 중단
// export const EXACT_OPACITY_CONTROLLABLE_MESH_NAMES = [
//     "Pul veins",
//     "Pul_veins"
// ];

// 문자열 비교 시 구분자(공백/언더스코어/하이픈 등) 차이를 제거해 매칭 안정성 향상
const normalizeForMeshKeywordMatch = (value = "") =>
    String(value).toLowerCase().replace(/[^a-z0-9]/g, "");

export const isMeshNameMatchingKeyword = (meshName, keyword) => {
    if (!meshName || !keyword) return false;

    const rawMeshName = String(meshName).toLowerCase();
    const rawKeyword = String(keyword).toLowerCase();
    if (rawMeshName.includes(rawKeyword)) {
        return true;
    }

    const normalizedMeshName = normalizeForMeshKeywordMatch(meshName);
    const normalizedKeyword = normalizeForMeshKeywordMatch(keyword);
    return !!normalizedKeyword && normalizedMeshName.includes(normalizedKeyword);
};

export const isOpacityControllableMeshName = (meshName) => {
    // T_ 접두사가 있으면 투명도 적용 가능
    if (String(meshName).startsWith('T_')) {
        return true;
    }
    
    return OPACITY_CONTROLLABLE_KEYWORDS.some((keyword) =>
        isMeshNameMatchingKeyword(meshName, keyword)
    );
};

export const VESSEL_KEYWORDS = [
    "ha",     // hepatic artery
    "pv",     // portal vein
    "bd",     // bile duct
    "hv",     // hepatic vein
];

// 투명 간 실질 내부에서도 비쳐 보여야 하는 메시 판별
// - T_BD(담관): "T_" 접두사 + 토큰 중 "bd"가 정확히 존재 (예: "T_BD", "T_BD_1" / "T_abdomen" 제외)
// - cancer: 토큰 중 "cancer"가 정확히 존재 (대소문자 무관, 예: "Cancer", "T_cancer", "cancer_1")
// - fibrosis: 토큰 중 "fibrosis"가 정확히 존재 (대소문자 무관, 예: "Fibrosis", "T_fibrosis", "fibrosis_1")
export const isBileDuctDepthThroughMeshName = (meshName) => {
    if (!meshName) return false;
    const name = String(meshName).toLowerCase();
    const tokens = name.split(/[^a-z0-9]+/).filter(Boolean);
    if (tokens.includes("cancer") || tokens.includes("fibrosis")) return true;
    return name.startsWith("t_") && tokens.includes("bd");
};
// 오브젝트 리스트에서 우선 체크할 제외 키워드
export const PRIMARY_EXCLUDE_KEYWORDS = [
    'vol',
    'wireframe'
];

// 오브젝트 리스트에서 일반 제외 키워드
export const EXCLUDE_KEYWORDS = [
    'XY', 
    'YZ', 
    'XZ', 
    'START', 
    'END', 
    'EMPTY', 
    'Plane', 
    'Camera', 
    'Light', 
    'Empty', 
    'Cube'
];

// 메시 관련 상수
export const MESH_CONSTANTS = {
    // 혈관 관련 키워드
    VESSEL_KEYWORDS: ['vein', 'artery', 'vessel'],
    
    // 신장 구조의 계층 (큰 구조부터 작은 구조 순)
    KIDNEY_HIERARCHY: ['kidney', 'cortex', 'column', 'medulla'],
    
    // 기관별 우선순위 (추후 다른 기관도 추가 가능)
    ORGAN_PRIORITIES: {
        KIDNEY: {
            hierarchy: ['kidney', 'cortex', 'column', 'medulla'],
            sides: ['left', 'right']
        }
        // 다른 기관들도 추가 가능
        // LIVER: { ... },
        // HEART: { ... }
    }
};

// 폰트 스타일을 적용하는 함수
function applyGlobalFontStyle() {
    const style = document.createElement('style');
    style.textContent = `
        @import url('https://cdn.jsdelivr.net/gh/orioncactus/pretendard/dist/web/static/pretendard.css');
        
        *, *::before, *::after {
            font-family: 'Pretendard', -apple-system, BlinkMacSystemFont, system-ui, sans-serif;
        }
    `;
    document.head.appendChild(style);
}

// 폰트 스타일 적용 함수 export
export const initializeGlobalStyles = () => {
    applyGlobalFontStyle();
};
