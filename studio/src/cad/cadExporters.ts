import * as THREE from 'three';
import { buildWokwiZipArchive } from '../engine/wokwiInterop';
import {
  analyzeStlTelemetry,
  cacheStlTelemetry,
  parseStlIndexedMesh,
  type IndexedTriangleMesh,
  type StlMeshTelemetry,
} from './stlTelemetry';

export {
  analyzeStlTelemetry,
  cacheStlTelemetry,
  parseStlIndexedMesh,
  type IndexedTriangleMesh,
  type StlMeshTelemetry,
};

export interface ColoredMeshInput {
  name: string;
  stl: ArrayBuffer | Uint8Array;
  color?: string;
  position?: [number, number, number];
  rotationDeg?: [number, number, number];
}

function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function fmtCoord(n: number): string {
  if (!Number.isFinite(n) || Math.abs(n) < 1e-7) return '0';
  return Number(n.toFixed(5)).toString();
}

function safeIdentifier(name: string, fallback = 'openscad_model'): string {
  return (
    name
      .trim()
      .replace(/[^a-zA-Z0-9_\-\u4e00-\u9fa5]+/g, '_')
      .replace(/^_+|_+$/g, '') || fallback
  );
}

/**
 * Builds a Three.js BufferGeometry in glTF Y-up convention from an OpenSCAD Z-up STL buffer.
 */
function buildGltfBufferGeometry(stl: ArrayBuffer | Uint8Array): THREE.BufferGeometry {
  const { vertices, triangles } = parseStlIndexedMesh(stl);
  // Non-indexed for crisp CAD flat shading in Blender / Windows 3D Viewer / Three.js
  const pos = new Float32Array(triangles.length * 9);
  const norm = new Float32Array(triangles.length * 9);
  let ptr = 0;

  for (const [ia, ib, ic] of triangles) {
    // Convert OpenSCAD Z-up (x, y, z) -> glTF Y-up (x, z, -y) (right-handed -90 deg X rotation)
    const a = vertices[ia];
    const b = vertices[ib];
    const c = vertices[ic];
    const ax = a[0], ay = a[2], az = -a[1];
    const bx = b[0], by = b[2], bz = -b[1];
    const cx = c[0], cy = c[2], cz = -c[1];

    const ux = bx - ax, uy = by - ay, uz = bz - az;
    const vx = cx - ax, vy = cy - ay, vz = cz - az;
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len; ny /= len; nz /= len;

    pos[ptr] = ax; pos[ptr + 1] = ay; pos[ptr + 2] = az;
    pos[ptr + 3] = bx; pos[ptr + 4] = by; pos[ptr + 5] = bz;
    pos[ptr + 6] = cx; pos[ptr + 7] = cy; pos[ptr + 8] = cz;

    norm[ptr] = nx; norm[ptr + 1] = ny; norm[ptr + 2] = nz;
    norm[ptr + 3] = nx; norm[ptr + 4] = ny; norm[ptr + 5] = nz;
    norm[ptr + 6] = nx; norm[ptr + 7] = ny; norm[ptr + 8] = nz;
    ptr += 9;
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
  return geometry;
}

function buildExportScene(
  stlOrParts: ArrayBuffer | Uint8Array | ColoredMeshInput[],
  modelName = 'OpenSCAD_Model',
  defaultColor = '#f2c94c'
): THREE.Scene {
  const scene = new THREE.Scene();
  scene.name = safeIdentifier(modelName);

  const items: ColoredMeshInput[] = Array.isArray(stlOrParts)
    ? stlOrParts
    : [{ name: modelName, stl: stlOrParts, color: defaultColor }];

  for (const item of items) {
    const geometry = buildGltfBufferGeometry(item.stl);
    const material = new THREE.MeshStandardMaterial({
      name: `${safeIdentifier(item.name)}_mat`,
      color: new THREE.Color(item.color || defaultColor),
      roughness: 0.42,
      metalness: 0.08,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = safeIdentifier(item.name);
    if (item.position) {
      mesh.position.set(item.position[0], item.position[2], -item.position[1]);
    }
    if (item.rotationDeg) {
      const deg = Math.PI / 180;
      const rx = item.rotationDeg[0] * deg;
      const ry = item.rotationDeg[1] * deg;
      const rz = item.rotationDeg[2] * deg;
      const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz, 'ZYX'));
      const swap = new THREE.Matrix4().makeRotationX(-Math.PI / 2);
      const swapInv = new THREE.Matrix4().makeRotationX(Math.PI / 2);
      mesh.quaternion.setFromRotationMatrix(swap.multiply(m).multiply(swapInv));
    }
    scene.add(mesh);
  }
  return scene;
}

function disposeExportScene(scene: THREE.Scene): void {
  scene.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.geometry.dispose();
      if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
      else obj.material.dispose();
    }
  });
}

/**
 * Exports STL mesh (or colored multi-part assembly) to Binary glTF 2.0 (`.glb`).
 */
export async function exportToGlb(
  stlOrParts: ArrayBuffer | Uint8Array | ColoredMeshInput[],
  modelName = 'OpenSCAD_Model',
  defaultColor = '#f2c94c'
): Promise<Uint8Array> {
  const scene = buildExportScene(stlOrParts, modelName, defaultColor);
  try {
    const { GLTFExporter } = await import('three/examples/jsm/exporters/GLTFExporter.js');
    const exporter = new GLTFExporter();
    const buffer = await new Promise<ArrayBuffer>((resolve, reject) => {
      exporter.parse(
        scene,
        (result) => {
          if (result instanceof ArrayBuffer) resolve(result);
          else reject(new Error('GLB 导出未返回二进制数据'));
        },
        (err) => reject(err instanceof Error ? err : new Error(String(err))),
        { binary: true, onlyVisible: true }
      );
    });
    return new Uint8Array(buffer);
  } finally {
    disposeExportScene(scene);
  }
}

/**
 * Exports STL mesh (or colored multi-part assembly) to readable JSON glTF 2.0 (`.gltf`).
 */
export async function exportToGltfText(
  stlOrParts: ArrayBuffer | Uint8Array | ColoredMeshInput[],
  modelName = 'OpenSCAD_Model',
  defaultColor = '#f2c94c'
): Promise<string> {
  const scene = buildExportScene(stlOrParts, modelName, defaultColor);
  try {
    const { GLTFExporter } = await import('three/examples/jsm/exporters/GLTFExporter.js');
    const exporter = new GLTFExporter();
    const json = await new Promise<Record<string, unknown>>((resolve, reject) => {
      exporter.parse(
        scene,
        (result) => {
          if (!(result instanceof ArrayBuffer)) resolve(result);
          else reject(new Error('glTF 导出未返回 JSON 对象'));
        },
        (err) => reject(err instanceof Error ? err : new Error(String(err))),
        { binary: false, onlyVisible: true }
      );
    });
    return `${JSON.stringify(json, null, 2)}\n`;
  } finally {
    disposeExportScene(scene);
  }
}

/**
 * Exports STL mesh (or colored multi-part assembly) to Apple USDZ (`.usdz`).
 */
export async function exportToUsdz(
  stlOrParts: ArrayBuffer | Uint8Array | ColoredMeshInput[],
  modelName = 'OpenSCAD_Model',
  defaultColor = '#f2c94c'
): Promise<Uint8Array> {
  const scene = buildExportScene(stlOrParts, modelName, defaultColor);
  try {
    const { USDZExporter } = await import('three/examples/jsm/exporters/USDZExporter.js');
    const exporter = new USDZExporter();
    return await exporter.parseAsync(scene);
  } finally {
    disposeExportScene(scene);
  }
}

/**
 * Converts STL mesh bytes into clean ASCII STL text.
 */
export function stlToAsciiText(stl: ArrayBuffer | Uint8Array, solidName = 'OpenSCAD_Model'): string {
  const { vertices, triangles } = parseStlIndexedMesh(stl);
  const name = safeIdentifier(solidName);
  const lines: string[] = [`solid ${name}`];
  for (const [ia, ib, ic] of triangles) {
    const a = vertices[ia];
    const b = vertices[ib];
    const c = vertices[ic];
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len; ny /= len; nz /= len;
    lines.push(`  facet normal ${fmtCoord(nx)} ${fmtCoord(ny)} ${fmtCoord(nz)}`);
    lines.push('    outer loop');
    lines.push(`      vertex ${fmtCoord(a[0])} ${fmtCoord(a[1])} ${fmtCoord(a[2])}`);
    lines.push(`      vertex ${fmtCoord(b[0])} ${fmtCoord(b[1])} ${fmtCoord(b[2])}`);
    lines.push(`      vertex ${fmtCoord(c[0])} ${fmtCoord(c[1])} ${fmtCoord(c[2])}`);
    lines.push('    endloop');
    lines.push('  endfacet');
  }
  lines.push(`endsolid ${name}`);
  return `${lines.join('\n')}\n`;
}

/**
 * Converts STL mesh bytes into clean Wavefront `.obj` ASCII text with deduplicated vertices.
 */
export function stlToObjText(stl: ArrayBuffer | Uint8Array, objectName = 'openscad_model'): string {
  const { vertices, triangles } = parseStlIndexedMesh(stl);
  const safeObj = safeIdentifier(objectName, 'openscad_model');

  const lines: string[] = [
    '# Exported by OpenSCAD Green Studio',
    '# Units: millimeters (mm)',
    `o ${safeObj}`,
  ];
  for (const [x, y, z] of vertices) {
    lines.push(`v ${fmtCoord(x)} ${fmtCoord(y)} ${fmtCoord(z)}`);
  }
  for (const [a, b, c] of triangles) {
    lines.push(`f ${a + 1} ${b + 1} ${c + 1}`);
  }
  return `${lines.join('\n')}\n`;
}

/**
 * Converts STL mesh bytes into standard Polygon File Format (`.ply`, ASCII).
 */
export function stlToPlyText(stl: ArrayBuffer | Uint8Array): string {
  const { vertices, triangles } = parseStlIndexedMesh(stl);
  const lines: string[] = [
    'ply',
    'format ascii 1.0',
    'comment Exported by OpenSCAD Green Studio (units: mm)',
    `element vertex ${vertices.length}`,
    'property float x',
    'property float y',
    'property float z',
    `element face ${triangles.length}`,
    'property list uchar int vertex_indices',
    'end_header',
  ];
  for (const [x, y, z] of vertices) {
    lines.push(`${fmtCoord(x)} ${fmtCoord(y)} ${fmtCoord(z)}`);
  }
  for (const [a, b, c] of triangles) {
    lines.push(`3 ${a} ${b} ${c}`);
  }
  return `${lines.join('\n')}\n`;
}

/**
 * Converts STL mesh bytes into Object File Format (`.off`, classic OpenSCAD/CGAL format).
 */
export function stlToOffText(stl: ArrayBuffer | Uint8Array): string {
  const { vertices, triangles } = parseStlIndexedMesh(stl);
  const lines: string[] = [
    'OFF',
    '# Exported by OpenSCAD Green Studio (units: mm)',
    `${vertices.length} ${triangles.length} 0`,
  ];
  for (const [x, y, z] of vertices) {
    lines.push(`${fmtCoord(x)} ${fmtCoord(y)} ${fmtCoord(z)}`);
  }
  for (const [a, b, c] of triangles) {
    lines.push(`3 ${a} ${b} ${c}`);
  }
  return `${lines.join('\n')}\n`;
}

/**
 * Converts STL mesh bytes into Additive Manufacturing File Format (`.amf` XML).
 */
export function stlToAmfText(stl: ArrayBuffer | Uint8Array, title = 'OpenSCAD Model'): string {
  const { vertices, triangles } = parseStlIndexedMesh(stl);
  const lines: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<amf unit="millimeter" version="1.1">',
    `  <metadata type="name">${escapeXml(title || 'OpenSCAD Model')}</metadata>`,
    '  <metadata type="producer">OpenSCAD Green Studio</metadata>',
    '  <object id="0">',
    '    <mesh>',
    '      <vertices>',
  ];
  for (const [x, y, z] of vertices) {
    lines.push(
      `        <vertex><coordinates><x>${fmtCoord(x)}</x><y>${fmtCoord(y)}</y><z>${fmtCoord(z)}</z></coordinates></vertex>`
    );
  }
  lines.push('      </vertices>');
  lines.push('      <volume>');
  for (const [v1, v2, v3] of triangles) {
    lines.push(`        <triangle><v1>${v1}</v1><v2>${v2}</v2><v3>${v3}</v3></triangle>`);
  }
  lines.push('      </volume>');
  lines.push('    </mesh>');
  lines.push('  </object>');
  lines.push('</amf>');
  return `${lines.join('\n')}\n`;
}

/**
 * Converts STL mesh bytes into VRML 2.0 (`.wrl`, OpenSCAD standard web 3D format).
 */
export function stlToWrlText(stl: ArrayBuffer | Uint8Array): string {
  const { vertices, triangles } = parseStlIndexedMesh(stl);
  const points = vertices.map(([x, y, z]) => `          ${fmtCoord(x)} ${fmtCoord(y)} ${fmtCoord(z)},`);
  const indices = triangles.map(([a, b, c]) => `          ${a}, ${b}, ${c}, -1,`);
  return [
    '#VRML V2.0 utf8',
    '# Exported by OpenSCAD Green Studio',
    'Shape {',
    '  appearance Appearance {',
    '    material Material {',
    '      diffuseColor 0.95 0.79 0.30',
    '      specularColor 0.25 0.25 0.25',
    '      shininess 0.35',
    '    }',
    '  }',
    '  geometry IndexedFaceSet {',
    '    coord Coordinate {',
    '      point [',
    ...points,
    '      ]',
    '    }',
    '    coordIndex [',
    ...indices,
    '    ]',
    '  }',
    '}',
    '',
  ].join('\n');
}

/**
 * Projects a 3D STL mesh onto the XY plane (Z-projection) to export a 2D SVG silhouette/wireframe.
 */
export function stlToProjectedSvgText(stl: ArrayBuffer | Uint8Array, title = 'OpenSCAD Projection'): string {
  const { vertices, triangles } = parseStlIndexedMesh(stl);
  if (vertices.length === 0 || triangles.length === 0) {
    return '<svg xmlns="http://www.w3.org/2000/svg" width="10mm" height="10mm" viewBox="0 0 10 10"></svg>\n';
  }
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const [x, y] of vertices) {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  const pad = 2;
  const w = Math.max(1, maxX - minX + pad * 2);
  const h = Math.max(1, maxY - minY + pad * 2);

  // Extract boundary / sharp silhouette edges projected to XY
  const edgeMap = new Map<string, { x1: number; y1: number; x2: number; y2: number; count: number }>();
  for (const [ia, ib, ic] of triangles) {
    const a = vertices[ia], b = vertices[ib], c = vertices[ic];
    // Skip vertical triangles (zero XY area)
    const crossZ = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    if (Math.abs(crossZ) < 1e-5) continue;
    const pairs: Array<[[number, number, number], [number, number, number]]> = [
      [a, b],
      [b, c],
      [c, a],
    ];
    for (const [p, q] of pairs) {
      const k1 = `${Math.round(p[0] * 100)},${Math.round(p[1] * 100)}`;
      const k2 = `${Math.round(q[0] * 100)},${Math.round(q[1] * 100)}`;
      if (k1 === k2) continue;
      const key = k1 < k2 ? `${k1}|${k2}` : `${k2}|${k1}`;
      const existing = edgeMap.get(key);
      if (existing) existing.count++;
      else edgeMap.set(key, { x1: p[0], y1: p[1], x2: q[0], y2: q[1], count: 1 });
    }
  }

  const lines: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<svg xmlns="http://www.w3.org/2000/svg" width="${fmtCoord(w)}mm" height="${fmtCoord(h)}mm" viewBox="${fmtCoord(minX - pad)} ${fmtCoord(-maxY - pad)} ${fmtCoord(w)} ${fmtCoord(h)}">`,
    `  <title>${escapeXml(title)}</title>`,
    '  <g fill="none" stroke="#111111" stroke-width="0.2" stroke-linecap="round">',
  ];
  for (const e of edgeMap.values()) {
    if (e.count === 1 || edgeMap.size <= 600) {
      lines.push(
        `    <line x1="${fmtCoord(e.x1)}" y1="${fmtCoord(-e.y1)}" x2="${fmtCoord(e.x2)}" y2="${fmtCoord(-e.y2)}" />`
      );
    }
  }
  lines.push('  </g>');
  lines.push('</svg>');
  return `${lines.join('\n')}\n`;
}

/**
 * Projects a 3D STL mesh onto the XY plane as a clean AutoCAD R12 `.dxf` 2D drawing.
 */
export function stlToProjectedDxfText(stl: ArrayBuffer | Uint8Array): string {
  const { vertices, triangles } = parseStlIndexedMesh(stl);
  const edgeMap = new Map<string, { x1: number; y1: number; x2: number; y2: number; count: number }>();
  for (const [ia, ib, ic] of triangles) {
    const a = vertices[ia], b = vertices[ib], c = vertices[ic];
    const crossZ = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    if (Math.abs(crossZ) < 1e-5) continue;
    const pairs: Array<[[number, number, number], [number, number, number]]> = [
      [a, b],
      [b, c],
      [c, a],
    ];
    for (const [p, q] of pairs) {
      const k1 = `${Math.round(p[0] * 100)},${Math.round(p[1] * 100)}`;
      const k2 = `${Math.round(q[0] * 100)},${Math.round(q[1] * 100)}`;
      if (k1 === k2) continue;
      const key = k1 < k2 ? `${k1}|${k2}` : `${k2}|${k1}`;
      const existing = edgeMap.get(key);
      if (existing) existing.count++;
      else edgeMap.set(key, { x1: p[0], y1: p[1], x2: q[0], y2: q[1], count: 1 });
    }
  }

  const lines: string[] = [
    '0', 'SECTION', '2', 'HEADER', '9', '$INSUNITS', '70', '4', '0', 'ENDSEC',
    '0', 'SECTION', '2', 'ENTITIES',
  ];
  for (const e of edgeMap.values()) {
    if (e.count === 1 || edgeMap.size <= 600) {
      lines.push(
        '0', 'LINE', '8', '0',
        '10', fmtCoord(e.x1), '20', fmtCoord(e.y1), '30', '0',
        '11', fmtCoord(e.x2), '21', fmtCoord(e.y2), '31', '0'
      );
    }
  }
  lines.push('0', 'ENDSEC', '0', 'EOF');
  return `${lines.join('\n')}\n`;
}

/**
 * Converts STL mesh bytes into a standard 3MF Core Specification v1.2.3 archive (`.3mf` PKZIP)
 * ready for Bambu Studio, OrcaSlicer, PrusaSlicer, UltiMaker Cura, and Windows 3D Viewer.
 */
export function stlTo3mfArchive(
  stl: ArrayBuffer | Uint8Array,
  title = 'OpenSCAD Model'
): Uint8Array {
  const { vertices, triangles } = parseStlIndexedMesh(stl);

  const contentTypesXml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">',
    '  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml" />',
    '  <Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml" />',
    '</Types>',
  ].join('\n');

  const relsXml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">',
    '  <Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel" />',
    '</Relationships>',
  ].join('\n');

  const vertexLines = vertices.map(
    ([x, y, z]) => `          <vertex x="${fmtCoord(x)}" y="${fmtCoord(y)}" z="${fmtCoord(z)}" />`
  );
  const triangleLines = triangles.map(
    ([v1, v2, v3]) => `          <triangle v1="${v1}" v2="${v2}" v3="${v3}" />`
  );

  const modelXml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<model unit="millimeter" xml:lang="zh-CN" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">',
    `  <metadata name="Title">${escapeXml(title || 'OpenSCAD Model')}</metadata>`,
    '  <metadata name="Application">OpenSCAD Green Studio</metadata>',
    '  <resources>',
    '    <object id="1" name="part_assembly" type="model">',
    '      <mesh>',
    '        <vertices>',
    ...vertexLines,
    '        </vertices>',
    '        <triangles>',
    ...triangleLines,
    '        </triangles>',
    '      </mesh>',
    '    </object>',
    '  </resources>',
    '  <build>',
    '    <item objectid="1" />',
    '  </build>',
    '</model>',
  ].join('\n');

  return buildWokwiZipArchive([
    { name: '[Content_Types].xml', data: contentTypesXml },
    { name: '_rels/.rels', data: relsXml },
    { name: '3D/3dmodel.model', data: modelXml },
  ]);
}
