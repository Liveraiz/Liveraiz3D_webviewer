// Explicit non-target anatomy wins over a target word (e.g. uterine_artery).
const OTHER = /arter|vein|vessel|nerve|ligament|ureter|bladder|pelvis|bone|rectum|colon|bowel|muscle|tube|fallopian|label|line|margin|\bvol(?:ume)?\d*\b|혈관|요관|방광|골반|인대|난관/i;
const TARGET = /ovar(?:y|ies)|uterus|uterine|myometrium|endometrium|fibroid|myoma|leiomyoma|mass|tumou?r|cyst|cancer|난소|자궁|근종|종양|낭종/i;

export function isMyomectomyFocusMesh(mesh) {
    for (let object = mesh; object && !object.isScene; object = object.parent) {
        const name = String(object.name || '').replace(/[_-]+/g, ' ');
        if (OTHER.test(name)) return false;
        if (TARGET.test(name)) return true;
    }
    return false;
}

export function supportsMyomectomyFocus(modelName = '', meshes = []) {
    if (/myomectomy|자궁근종/i.test(modelName)) return true;
    // Unnamed/local cases can be recognized from the actual anatomical structures.
    const names = meshes.map(mesh => mesh.name || '').join(' ');
    return /uterus|myometrium|자궁/i.test(names)
        && /fibroid|myoma|mass|tumou?r|근종|종양/i.test(names);
}

export class MyomectomyFocus {
    constructor() {
        this.snapshot = null;
    }

    get active() { return this.snapshot !== null; }

    enable(meshes) {
        if (this.active) return;
        const eligible = meshes.filter(mesh => mesh.isMesh && mesh.material);
        const targets = new Set(eligible.filter(isMyomectomyFocusMesh));
        if (!targets.size) return;
        const ancestors = new Set();
        targets.forEach(mesh => {
            for (let parent = mesh.parent; parent && !parent.isScene; parent = parent.parent) ancestors.add(parent);
        });
        this.snapshot = new Map();
        new Set([...eligible, ...ancestors]).forEach(object => {
            this.snapshot.set(object, { visible: object.visible, material: object.material });
            object.visible = targets.has(object) || ancestors.has(object);
            if (!object.isMesh || !object.material) return;
            // Isolate temporary opacity changes, including meshes sharing a material.
            const materials = (Array.isArray(object.material) ? object.material : [object.material]).map(material => {
                const copy = material.clone();
                // Three.js clone() omits per-instance shader hooks (including fibroid styling).
                copy.onBeforeCompile = material.onBeforeCompile;
                copy.customProgramCacheKey = material.customProgramCacheKey;
                if (targets.has(object)) {
                    copy.visible = true;
                    if (copy.opacity <= 0) copy.opacity = material.userData?.originalOpacity > 0 ? material.userData.originalOpacity : 1;
                } else if (ancestors.has(object)) {
                    // A non-target parent must remain traversable without drawing its geometry.
                    copy.visible = false;
                }
                return copy;
            });
            object.material = Array.isArray(object.material) ? materials : materials[0];
        });
    }

    restore() {
        if (!this.snapshot) return;
        this.snapshot.forEach((state, object) => {
            if (object.material && object.material !== state.material) {
                const materials = Array.isArray(object.material) ? object.material : [object.material];
                materials.forEach(material => material.dispose());
                object.material = state.material;
            }
            object.visible = state.visible;
        });
        this.snapshot = null;
    }
}
