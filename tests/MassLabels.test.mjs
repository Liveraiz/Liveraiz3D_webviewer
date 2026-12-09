import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { getMassLabelNumber, isMassMeshName } from '../src/utils/massNames.js';
import { MeshLabelManager } from '../src/ui/MeshLabelManager.js';
import { ObjectListPanel } from '../src/ui/ObjectListPanel.js';

const names = ['mass1_Ant_7.5cm (T5)', 'mass2_Lt_3.3cm (T5)', 'mass3_CxPost_3.0cm (T5)',
    'mass4_Post_2.6cm (T5)', 'mass5_Fundus_2.2cm', 'mass6_Post_0.9cm (T4)', 'mass7_Post_0.9cm'];
const mesh = name => Object.assign(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial()), { name });

test('mass labels use lesion IDs before anatomical and size suffixes, including GLTF-sanitized names', () => {
    for (const [index, name] of names.entries()) {
        for (const spelling of [name, THREE.PropertyBinding.sanitizeNodeName(name)]) {
            assert.equal(getMassLabelNumber(spelling), String(index + 1));
            assert.equal(isMassMeshName(spelling), true);
        }
    }
    for (const name of ['mass_12', 'mass-12', 'tumor12', 'cancer_12', 'cyst12', 'tumor_left_12']) {
        assert.equal(getMassLabelNumber(name), '12');
    }
    for (const name of ['myometrium', 'mass', 'mass_hat_2', 'pelvis2']) assert.equal(getMassLabelNumber(name), null);
    for (const name of ['masseter', 'myometrium', 'tumor2']) assert.equal(isMassMeshName(name), false);
});

test('scene initialization creates all seven numbered labels and tracks individual visibility', t => {
    t.mock.method(console, 'log', () => {});
    const oldDocument = globalThis.document;
    globalThis.document = { createElement: () => ({ style: {}, setAttribute() {} }) };
    t.after(() => { globalThis.document = oldDocument; });
    const scene = new THREE.Scene();
    const meshes = names.map(mesh);
    scene.add(...meshes, mesh('myometrium'));
    const manager = new MeshLabelManager(scene, new THREE.PerspectiveCamera());
    manager.initializeLabelsFromScene();
    assert.equal(manager.getLabelCount(), 7);
    meshes.forEach((object, index) => assert.equal(manager.getLabelData(object.uuid).number, String(index + 1)));
    meshes[2].visible = false;
    manager.updateAllLabelsPosition();
    assert.equal(manager.labels.get(meshes[2].uuid).visible, false);
    meshes[2].visible = true;
    manager.updateAllLabelsPosition();
    assert.equal(manager.labels.get(meshes[2].uuid).visible, true);
});

test('mass drawer preserves members when collapsed and expands in numeric order', t => {
    t.mock.method(console, 'log', () => {});
    const panel = Object.assign(Object.create(ObjectListPanel.prototype), {
        objects: new Map(), _meshMaterialInitialStateMap: new Map(), activeCategoryTab: 'all',
        panel: { classList: { toggle() {} } }, liverViewer: {},
        contentContainer: { style: {}, children: [], appendChild(row) { this.children.push(row); } },
        clearObjectList() { this.objects.clear(); this.contentContainer.children = []; },
        _applyNoduleMarginDefaults() {}, addToggleAllButton() {}, addMyomectomyFocusButton() {},
        createCategoryTabBar() { return {}; }, createControlRow(options) { return options; },
        createMeshControlRow(object, level, parent) { return { name: object.name, level, parent }; },
        isSectionExpanded(_id, defaultValue) { return this.expanded ?? defaultValue; },
        toggleSectionAndReveal() { this.expanded = !this.expanded; this.updateObjectList(this._lastMeshListForTabs); },
    });
    const meshes = ['mass10_Post', ...names.slice().reverse(), 'myometrium'].map(mesh);
    panel.updateObjectList(meshes);
    const drawer = panel.contentContainer.children.find(row => row.name === 'Masses');
    assert.equal(drawer.expanded, false);
    assert.equal(drawer.groupMeshes.length, 8);
    assert.equal(panel.objects.size, 9);
    assert.equal(panel.contentContainer.children.filter(row => row.parent === 'Masses').length, 0);
    drawer.onToggleExpand();
    assert.deepEqual(panel.contentContainer.children.filter(row => row.parent === 'Masses').map(row => row.name), [...names, 'mass10_Post']);
    panel.contentContainer.children.find(row => row.name === 'Masses').onToggleExpand();
    assert.equal(panel.contentContainer.children.filter(row => row.parent === 'Masses').length, 0);
    assert.ok(meshes.every(object => object.visible));
});

test('group visibility and individual controls remain synchronized after repeated toggles', t => {
    class Element {
        constructor(tag) {
            this.tag = tag; this.children = []; this.dataset = {}; this.attributes = {}; this.events = {};
            this.style = { setProperty() {} }; this.classList = { add() {} };
        }
        appendChild(child) {
            this.children = this.children.filter(item => item !== child);
            this.children.push(child);
        }
        setAttribute(key, value) { this.attributes[key] = value; }
        addEventListener(type, callback) { this.events[type] = callback; }
        querySelectorAll(selector) {
            const matches = child => selector.startsWith('[data-mesh-id=')
                ? child.attributes['data-mesh-id'] === selector.match(/"([^"]+)"/)[1] : child.tag === selector;
            return this.children.flatMap(child => [...(matches(child) ? [child] : []), ...child.querySelectorAll(selector)]);
        }
        querySelector(selector) {
            if ((selector === 'svg' || selector.startsWith('.')) && this.innerHTML?.includes(selector.replace('.', ''))) return { classList: { add() {} } };
            return this.querySelectorAll(selector)[0] || null;
        }
        click() { this.events.click({ stopPropagation() {} }); }
    }
    const oldDocument = globalThis.document;
    globalThis.document = { createElement: tag => new Element(tag) };
    t.after(() => { globalThis.document = oldDocument; });
    const originalNames = [names[0], names[5]];
    const meshes = originalNames.map(name => {
        const object = mesh(THREE.PropertyBinding.sanitizeNodeName(name));
        object.userData.name = name;
        return object;
    });
    const panel = Object.assign(Object.create(ObjectListPanel.prototype), {
        objects: new Map(meshes.map(object => [object.name, object])), contentContainer: new Element('div'),
        addRowHoverEffects() {}, onToggleObject(name, visible) { this.objects.get(name).visible = visible; },
    });
    const group = panel.createControlRow({ name: 'Masses', isCustomGroup: true, groupMeshes: meshes, material: null });
    panel.contentContainer.appendChild(group);
    const children = meshes.map(object => {
        const row = panel.createMeshControlRow(object, 1, 'Masses');
        panel.contentContainer.appendChild(row);
        return row;
    });
    const toggle = row => row.querySelectorAll('button').find(button => button.querySelector('.visibility-toggle-icon'));
    assert.equal(children[0].querySelector('span').textContent, '1 Ant 7.5cm (T5)');
    assert.equal(children[1].querySelector('span').textContent, '6 Post 0.9cm (T4)');
    assert.equal(children[1].querySelector('span').title, 'mass6 Post 0.9cm (T4)');
    assert.equal(children[1].attributes['data-mesh-id'], meshes[1].name);
    toggle(group).click();
    assert.ok(meshes.every(object => !object.visible));
    toggle(children[0]).click();
    assert.equal(meshes[0].visible, true);
    assert.equal(meshes[1].visible, false);
    assert.equal(toggle(group).title, 'Hide all masses');
    toggle(group).click();
    assert.ok(meshes.every(object => !object.visible));
    toggle(group).click();
    assert.ok(meshes.every(object => object.visible));
    toggle(children[1]).click();
    assert.equal(meshes[1].visible, false);
    toggle(children[0]).click();
    assert.equal(toggle(group).title, 'Show all masses');
});
