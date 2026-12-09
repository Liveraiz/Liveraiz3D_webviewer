import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import MaterialManager from '../src/materials/MaterialManager.js';
import { MyomectomyFocus, isMyomectomyFocusMesh, supportsMyomectomyFocus } from '../src/utils/myomectomyFocus.js';

function mesh(name, material = new THREE.MeshStandardMaterial()) {
    const result = new THREE.Mesh(new THREE.BoxGeometry(), material);
    result.name = name;
    return result;
}

test('fibroid shader output survives repeated focus toggles, including multiple material slots', () => {
    const original = MaterialManager.prototype.createFibrosisShader();
    const compile = material => {
        const shader = { uniforms: {}, vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader };
        material.onBeforeCompile(shader);
        return shader;
    };
    const expected = compile(original);
    assert.equal(expected.uniforms.fibrosisScale.value, 0.1);
    assert.match(expected.fragmentShader, /diffuseColor.rgb = rampColor/);
    const fibroid = mesh('fibroid1', [original, original]);
    const focus = new MyomectomyFocus();
    for (let i = 0; i < 3; i++) {
        focus.enable([fibroid]);
        for (const material of fibroid.material) {
            assert.notEqual(material, original);
            assert.deepEqual(compile(material), expected);
            assert.equal(material.customProgramCacheKey(), original.customProgramCacheKey());
        }
        focus.restore();
        assert.equal(fibroid.material[0], original);
        assert.deepEqual(compile(fibroid.material[0]), expected);
    }
});

test('focus recognizes uterus, ovaries and masses while excluding adjacent anatomy and annotations', () => {
    for (const name of ['T_uterus', 'myometrium', 'endometrium', 'Left_Ovary', 'Ovaries', 'mass1', 'tumor_2', 'fibroid.001', 'leiomyoma', '난소', '자궁', '근종']) {
        assert.equal(isMyomectomyFocusMesh({ name }), true, name);
    }
    for (const name of ['pelvis', 'uterine_artery', 'ovarian_vein', 'uterus_vol', 'mass1_label', 'bladder', 'ureter', 'fallopian_tube']) {
        assert.equal(isMyomectomyFocusMesh({ name }), false, name);
    }
    assert.equal(isMyomectomyFocusMesh({ name: 'part', parent: { name: 'Uterus' } }), true);
    assert.equal(isMyomectomyFocusMesh({ name: 'uterine_artery', parent: { name: 'Uterus' } }), false);
    assert.equal(supportsMyomectomyFocus('patient_MYOMECTOMY.glb'), true);
    assert.equal(supportsMyomectomyFocus('sample.glb', [{ name: 'uterus' }, { name: 'mass1' }]), true);
    assert.equal(supportsMyomectomyFocus('LUNG.glb', [{ name: 'RUL' }, { name: 'tumor1' }]), false);
});

test('one click isolates targets and a second restores visibility and exact original materials', () => {
    const focus = new MyomectomyFocus();
    const shared = new THREE.MeshStandardMaterial({ opacity: 0, transparent: true });
    const uterus = mesh('uterus', shared);
    const pelvis = mesh('pelvis', shared);
    const ovary = mesh('ovary');
    const mass = mesh('mass1', [new THREE.MeshStandardMaterial({ opacity: 0.6 }), new THREE.MeshStandardMaterial()]);
    ovary.visible = false;
    const originalMass = mass.material;
    const meshes = [uterus, pelvis, ovary, mass];
    for (let i = 0; i < 2; i++) {
        focus.enable(meshes);
        assert.equal(focus.active, true);
        assert.deepEqual(meshes.map(m => m.visible), [true, false, true, true]);
        assert.equal(uterus.material.opacity, 1);
        assert.equal(shared.opacity, 0);
        assert.equal(mass.material[0].opacity, 0.6);
        let disposed = false;
        uterus.material.addEventListener('dispose', () => { disposed = true; });
        focus.restore();
        assert.equal(disposed, true);
        assert.equal(focus.active, false);
        assert.deepEqual(meshes.map(m => m.visible), [true, true, false, true]);
        assert.equal(uterus.material, shared);
        assert.equal(pelvis.material, shared);
        assert.equal(mass.material, originalMass);
    }
});

test('numbered masses remain visible together and retain their shaders in focus mode', () => {
    const names = ['mass1', 'mass2', 'mass10', 'mass_3', 'MASS4', 'T_mass5', 'mass.001'];
    const masses = names.map(name => mesh(name, MaterialManager.prototype.createFibrosisShader()));
    const others = [mesh('pelvis'), mesh('uterine_artery'), mesh('mass1_label')];
    const meshes = [mesh('uterus'), mesh('ovary'), ...masses, ...others];
    assert.equal(supportsMyomectomyFocus('sample.glb', meshes), true);
    const originals = masses.map(m => m.material);
    masses[1].visible = false;
    const focus = new MyomectomyFocus();
    focus.enable(meshes);
    masses.forEach((mass, index) => {
        assert.equal(mass.visible, true, mass.name);
        assert.equal(mass.material.onBeforeCompile, originals[index].onBeforeCompile);
    });
    others.forEach(other => assert.equal(other.visible, false, other.name));
    focus.restore();
    assert.equal(masses[1].visible, false);
    masses.forEach((mass, index) => assert.equal(mass.material, originals[index]));
});

test('hidden ancestors are traversable but non-target parent geometry stays hidden', () => {
    const scene = new THREE.Scene();
    const parent = mesh('pelvis');
    const uterus = mesh('uterus');
    scene.add(parent);
    parent.add(uterus);
    parent.visible = false;
    const focus = new MyomectomyFocus();
    focus.enable([parent, uterus]);
    assert.equal(parent.visible, true);
    assert.equal(parent.material.visible, false);
    assert.equal(uterus.visible, true);
    focus.restore();
    assert.equal(parent.visible, false);
    assert.equal(parent.material.visible, true);
    focus.enable([mesh('pelvis')]);
    assert.equal(focus.active, false);
});
