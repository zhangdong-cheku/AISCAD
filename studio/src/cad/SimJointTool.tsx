import React, { useEffect } from 'react';
import * as THREE from 'three';
import {
  CircleDot,
  Cog,
  Link2,
  MoveHorizontal,
  RotateCw,
  Trash2,
  X,
} from 'lucide-react';
import type { ScadPlacement } from './model';
import { selectMateFace, type CadPose } from './faceMate';
import { pickCadSurface } from './cadInspection';
import {
  extractActuatorAnchors,
  isDualRoleActuatorPlacement,
} from './simActuatorParts';
import type { SimAssemblyGraph } from './simGraphBuilder';
import type {
  SimJointDef,
  SimTransmissionDef,
} from './simCase';
import type { SimActuatorTelemetry } from './simProtocol';

export type SimConnectorToolKind =
  | 'hinge'
  | 'slider'
  | 'weld'
  | 'ball'
  | 'gear'
  | 'lead_screw';

export interface SimConnectorFeaturePick {
  partId: string;
  center: THREE.Vector3;
  normal: THREE.Vector3;
}

export interface SimJointDraft {
  toolKind: SimConnectorToolKind;
  picks: SimConnectorFeaturePick[];
  pinToGround: boolean;
  limitsEnabled: boolean;
  limitMin: string;
  limitMax: string;
  ratioText: string;
  message?: string;
}

export function createInitialSimJointDraft(
  toolKind: SimConnectorToolKind = 'hinge'
): SimJointDraft {
  return {
    toolKind,
    picks: [],
    pinToGround: false,
    limitsEnabled: false,
    limitMin: toolKind === 'slider' ? '-30' : '-90',
    limitMax: toolKind === 'slider' ? '30' : '90',
    ratioText: '-1',
  };
}

/** Processes a 1-click 3D viewport surface pick while `SimJointDraft` is active. */
export function pickSimConnectorFeature(
  draft: SimJointDraft,
  hit: THREE.Intersection | undefined
): SimJointDraft {
  if (!hit || !(hit.object instanceof THREE.Mesh)) {
    return { ...draft, message: '请点击场景中的实体零件表面。' };
  }
  const mesh = hit.object;
  const partId = mesh.userData.id as string | undefined;
  if (!partId) {
    return { ...draft, message: '请点击独立可编辑的零件对象。' };
  }

  const isTransmission = draft.toolKind === 'gear' || draft.toolKind === 'lead_screw';
  const requiredPicks = !isTransmission && draft.pinToGround ? 1 : 2;
  const currentPicks = draft.picks.length >= requiredPicks ? [] : draft.picks;

  if (currentPicks.length === 1 && currentPicks[0].partId === partId) {
    return { ...draft, message: '请选择另一个不同的零件。' };
  }

  const face =
    mesh.userData.faceMateReady && hit.faceIndex != null
      ? selectMateFace(mesh, hit.faceIndex)
      : null;
  if (face) {
    return {
      ...draft,
      picks: [
        ...currentPicks,
        {
          partId,
          center: face.center,
          normal: face.normal.clone().normalize(),
        },
      ],
      message: undefined,
    };
  }

  const surf = pickCadSurface(hit, false);
  if (!surf) {
    return { ...draft, message: '未能拾取有效表面，请换一个面点击。' };
  }
  return {
    ...draft,
    picks: [
      ...currentPicks,
      {
        partId,
        center: surf.point,
        normal: surf.normal.clone().normalize(),
      },
    ],
    message: undefined,
  };
}

const TOOL_SPECS: ReadonlyArray<{
  id: SimConnectorToolKind;
  short: string;
  hint: string;
}> = [
  { id: 'hinge', short: '旋转副', hint: '绕拾取面法线旋转（连杆、摆臂、销轴）' },
  { id: 'slider', short: '滑轨副', hint: '沿拾取面法线直线平移（滑块、导轨）' },
  { id: 'weld', short: '刚性固连', hint: '将两个零件焊接为一个整体刚体' },
  { id: 'ball', short: '球铰副', hint: '锚点重合、允许三维摆动的万向球铰' },
  { id: 'gear', short: '齿轮/带比', hint: '负值为外啮合反向齿轮，正值为同向带/链传动' },
  { id: 'lead_screw', short: '丝杠/齿条', hint: '将主动件旋转转换为从动件直线进给（自动附加导轨）' },
];

export interface SimJointToolProps {
  draft: SimJointDraft;
  placements: readonly ScadPlacement[];
  existingJoints: readonly SimJointDef[];
  existingTransmissions: readonly SimTransmissionDef[];
  onChangeDraft: (next: SimJointDraft) => void;
  onAddJoint: (joint: SimJointDef, optionalSnapPose?: { partId: string; pose: CadPose }) => void;
  onAddTransmission: (tr: SimTransmissionDef, extraGuideJoint?: SimJointDef) => void;
  onRemoveJoint: (id: string) => void;
  onRemoveTransmission: (id: string) => void;
  onClose: () => void;
}

export const SimJointTool: React.FC<SimJointToolProps> = ({
  draft,
  placements,
  existingJoints,
  existingTransmissions,
  onChangeDraft,
  onAddJoint,
  onAddTransmission,
  onRemoveJoint,
  onRemoveTransmission,
  onClose,
}) => {
  const isTransmissionTool = draft.toolKind === 'gear' || draft.toolKind === 'lead_screw';
  const requiredPicks = !isTransmissionTool && draft.pinToGround ? 1 : 2;
  const pickA = draft.picks[0];
  const pickB = draft.picks[1];

  useEffect(() => {
    if (!isTransmissionTool || !pickA || !pickB) return;
    const pA = placements.find((p) => p.id === pickA.partId);
    const pB = placements.find((p) => p.id === pickB.partId);
    if (!pA || !pB) return;

    let cancelled = false;
    void import('./simGraphBuilder').then(({ inferPartTransmissionMetrics }) => {
      if (cancelled) return;
      const mA = inferPartTransmissionMetrics(pA, undefined, pickA.normal);
      const mB = inferPartTransmissionMetrics(pB, undefined, pickB.normal);
      const suggested =
        draft.toolKind === 'gear'
          ? mA.teeth && mB.teeth
            ? -(mA.teeth / mB.teeth)
            : -(mA.pitchRadiusMm / Math.max(2, mB.pitchRadiusMm))
          : (mA.leadMm ?? mB.leadMm ?? 8.0) / (2 * Math.PI);

      onChangeDraft({
        ...draft,
        ratioText: Number(suggested.toFixed(4)).toString(),
      });
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft.toolKind, pickA?.partId, pickB?.partId]);

  const partLabel = (id: string) =>
    id === '__ground__' ? '地面机架' : (placements.find((p) => p.id === id)?.label ?? id);

  const canCommit =
    draft.picks.length >= requiredPicks &&
    (!isTransmissionTool ||
      (Number.isFinite(Number(draft.ratioText)) && Math.abs(Number(draft.ratioText)) > 1e-5));

  const handleCommit = () => {
    if (!canCommit) return;
    const uid = `sj_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    const activeShort = TOOL_SPECS.find((t) => t.id === draft.toolKind)?.short ?? draft.toolKind;

    if (isTransmissionTool) {
      if (!pickA || !pickB) return;
      const pA = placements.find((p) => p.id === pickA.partId);
      const pB = placements.find((p) => p.id === pickB.partId);
      const actA = pA ? extractActuatorAnchors(pA) : null;
      const actB = pB ? extractActuatorAnchors(pB) : null;
      const axisA = (actA ? actA.axisWorld : pickA.normal).clone().normalize();
      const axisB = (actB ? actB.axisWorld : pickB.normal).clone().normalize();
      const ratio = Number(draft.ratioText);
      const kind: SimTransmissionDef['kind'] =
        draft.toolKind === 'gear' ? (ratio > 0 ? 'belt' : 'gear') : 'lead_screw';

      const tr: SimTransmissionDef = {
        id: uid,
        kind,
        label: `${activeShort}: ${partLabel(pickA.partId)} → ${partLabel(pickB.partId)}`,
        partA: pickA.partId,
        roleA: pA && isDualRoleActuatorPlacement(pA) ? 'rotor' : 'body',
        partB: pickB.partId,
        roleB: pB && isDualRoleActuatorPlacement(pB) ? 'rotor' : 'body',
        ratio,
        axisAWorld: [axisA.x, axisA.y, axisA.z],
        axisBWorld: [axisB.x, axisB.y, axisB.z],
        disablePairCollision: true,
      };

      let extraSlider: SimJointDef | undefined;
      if (draft.toolKind === 'lead_screw') {
        const alreadyHasSlider = existingJoints.some(
          (j) => j.kind === 'slider' && (j.partA === pickB.partId || j.partB === pickB.partId)
        );
        if (!alreadyHasSlider) {
          extraSlider = {
            id: `${uid}_rail`,
            kind: 'slider',
            label: `自动导轨 (${partLabel(pickB.partId)})`,
            partA: '__ground__',
            partB: pickB.partId,
            roleB: 'body',
            anchorWorld: [pickB.center.x, pickB.center.y, pickB.center.z],
            axisWorld: [axisB.x, axisB.y, axisB.z],
          };
        }
      }

      onAddTransmission(tr, extraSlider);
      onChangeDraft({ ...draft, picks: [], message: '已添加传动连接。' });
      return;
    }

    const featA = draft.pinToGround ? null : pickA;
    const featB = draft.pinToGround ? pickA : pickB;
    if (!featB) return;

    const anchor = featA ? featA.center.clone().lerp(featB.center, 0.5) : featB.center.clone();
    const rawAxis = (featA ? featA.normal : featB.normal).clone().normalize();
    const pObjA = featA ? placements.find((p) => p.id === featA.partId) : undefined;
    const pObjB = placements.find((p) => p.id === featB.partId);

    const joint: SimJointDef = {
      id: uid,
      kind: draft.toolKind as SimJointDef['kind'],
      label: `${activeShort}: ${draft.pinToGround ? '地面机架' : partLabel(featA!.partId)} ↔ ${partLabel(featB.partId)}`,
      partA: draft.pinToGround ? '__ground__' : featA!.partId,
      ...(pObjA && isDualRoleActuatorPlacement(pObjA) ? { roleA: 'rotor' } : {}),
      partB: featB.partId,
      ...(pObjB && isDualRoleActuatorPlacement(pObjB) ? { roleB: 'stator' } : {}),
      anchorWorld: [
        Number(anchor.x.toFixed(4)),
        Number(anchor.y.toFixed(4)),
        Number(anchor.z.toFixed(4)),
      ],
      axisWorld: [
        Number(rawAxis.x.toFixed(6)),
        Number(rawAxis.y.toFixed(6)),
        Number(rawAxis.z.toFixed(6)),
      ],
      ...(draft.limitsEnabled && (draft.toolKind === 'hinge' || draft.toolKind === 'slider')
        ? {
            limitsEnabled: true,
            limitMin: Number(draft.limitMin) || 0,
            limitMax: Number(draft.limitMax) || 0,
          }
        : {}),
    };

    onAddJoint(joint);
    onChangeDraft({ ...draft, picks: [], message: '已添加运动副。' });
  };

  const activeSpec = TOOL_SPECS.find((t) => t.id === draft.toolKind) ?? TOOL_SPECS[0];

  return (
    <section
      aria-label="添加机械运动副与传动连接"
      data-testid="sim-joint-tool"
      className="mb-3 rounded border border-indigo-400 bg-white p-2.5 space-y-2 text-xs text-[#1f2428] shadow-sm"
    >
      <div className="flex items-center justify-between gap-1">
        <span className="font-bold text-indigo-900 inline-flex items-center gap-1.5">
          <Link2 className="w-3.5 h-3.5 text-indigo-600" />
          运动副连接器
        </span>
        <button
          type="button"
          onClick={onClose}
          className="p-0.5 rounded hover:bg-[#e8e7df] text-[#5a626a]"
          title="关闭运动副连接器"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="grid grid-cols-3 gap-1">
        {TOOL_SPECS.map((spec) => (
          <button
            key={spec.id}
            type="button"
            onClick={() => onChangeDraft(createInitialSimJointDraft(spec.id))}
            className={`px-1.5 py-1 rounded border text-[11px] font-semibold truncate ${
              draft.toolKind === spec.id
                ? 'bg-indigo-600 border-indigo-700 text-white'
                : 'bg-[#fafaf6] border-[#d4d2c5] text-[#374151] hover:bg-[#fff8dc]'
            }`}
          >
            {spec.short}
          </button>
        ))}
      </div>

      <p className="text-[11px] text-[#5a626a] bg-[#f7f6f0] rounded px-2 py-1 border border-[#e6e5dc]">
        {activeSpec.hint}
      </p>

      {!isTransmissionTool && (
        <label className="inline-flex items-center gap-1.5 cursor-pointer text-[11px] text-[#374151]">
          <input
            type="checkbox"
            checked={draft.pinToGround}
            onChange={(e) =>
              onChangeDraft({ ...draft, pinToGround: e.target.checked, picks: [] })
            }
          />
          直接连接到地面机架
        </label>
      )}

      <ol className="space-y-1 rounded border border-[#e0ded2] bg-[#fafaf6] p-2 text-[11px]">
        {!draft.pinToGround && (
          <li className="truncate">
            <span className="font-bold text-sky-600">① 零件 A：</span>
            {pickA ? partLabel(pickA.partId) : '在 3D 视口点击基准表面'}
          </li>
        )}
        <li className="truncate">
          <span className="font-bold text-orange-600">
            {draft.pinToGround ? '① 目标零件：' : '② 零件 B：'}
          </span>
          {(draft.pinToGround ? pickA : pickB)
            ? partLabel((draft.pinToGround ? pickA : pickB)!.partId)
            : '在 3D 视口点击连接表面'}
        </li>
      </ol>

      {isTransmissionTool ? (
        <label className="flex items-center justify-between gap-2 pt-1 border-t border-[#e6e5dc] text-[11px]">
          <span>{draft.toolKind === 'gear' ? '传动比 (ω₂ / ω₁)' : '进给 (mm/rad)'}</span>
          <input
            type="number"
            step="any"
            value={draft.ratioText}
            onChange={(e) => onChangeDraft({ ...draft, ratioText: e.target.value })}
            className="w-24 rounded border border-[#c5c3b6] bg-[#fafaf6] px-2 py-0.5 font-mono text-xs"
          />
        </label>
      ) : (
        (draft.toolKind === 'hinge' || draft.toolKind === 'slider') && (
          <div className="space-y-1.5 pt-1 border-t border-[#e6e5dc] text-[11px]">
            <label className="inline-flex items-center gap-1 cursor-pointer">
              <input
                type="checkbox"
                checked={draft.limitsEnabled}
                onChange={(e) => onChangeDraft({ ...draft, limitsEnabled: e.target.checked })}
              />
              启用行程限位
            </label>
            {draft.limitsEnabled && (
              <div className="grid grid-cols-2 gap-1.5">
                <label className="block">
                  下限 ({draft.toolKind === 'hinge' ? '°' : 'mm'})
                  <input
                    type="number"
                    step="any"
                    value={draft.limitMin}
                    onChange={(e) => onChangeDraft({ ...draft, limitMin: e.target.value })}
                    className="mt-0.5 w-full rounded border border-[#c5c3b6] bg-[#fafaf6] px-1.5 py-0.5 font-mono"
                  />
                </label>
                <label className="block">
                  上限 ({draft.toolKind === 'hinge' ? '°' : 'mm'})
                  <input
                    type="number"
                    step="any"
                    value={draft.limitMax}
                    onChange={(e) => onChangeDraft({ ...draft, limitMax: e.target.value })}
                    className="mt-0.5 w-full rounded border border-[#c5c3b6] bg-[#fafaf6] px-1.5 py-0.5 font-mono"
                  />
                </label>
              </div>
            )}
          </div>
        )
      )}

      {draft.message && (
        <p role="status" className="text-[11px] font-medium text-amber-700">
          {draft.message}
        </p>
      )}

      <div className="flex items-center gap-1.5">
        <button
          type="button"
          disabled={!canCommit}
          onClick={handleCommit}
          className="flex-1 py-1.5 rounded bg-indigo-600 hover:bg-indigo-700 text-white font-semibold disabled:opacity-40"
        >
          创建{activeSpec.short}
        </button>
        <button
          type="button"
          disabled={!draft.picks.length}
          onClick={() => onChangeDraft({ ...draft, picks: [], message: undefined })}
          className="px-2.5 py-1.5 rounded border border-[#c5c3b6] bg-white hover:bg-[#faf8ee] disabled:opacity-40"
        >
          重选
        </button>
      </div>

      {(existingJoints.length > 0 || existingTransmissions.length > 0) && (
        <div className="pt-2 border-t border-[#e0ded2] space-y-1">
          <div className="text-[10px] font-bold text-[#7a786b]">
            已连接 ({existingJoints.length + existingTransmissions.length})
          </div>
          <div className="max-h-36 overflow-y-auto space-y-1 pr-0.5">
            {existingJoints.map((j) => (
              <div
                key={j.id}
                className="flex items-center justify-between gap-1 rounded bg-[#fafaf6] border border-[#dedcd0] px-2 py-1 text-[11px]"
              >
                <span className="inline-flex items-center gap-1 truncate">
                  {j.kind === 'hinge' ? (
                    <RotateCw className="w-3 h-3 text-sky-600 shrink-0" />
                  ) : j.kind === 'slider' ? (
                    <MoveHorizontal className="w-3 h-3 text-emerald-600 shrink-0" />
                  ) : (
                    <CircleDot className="w-3 h-3 text-indigo-600 shrink-0" />
                  )}
                  <span className="truncate">
                    {j.label || `${j.kind}: ${partLabel(j.partA)} ↔ ${partLabel(j.partB)}`}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => onRemoveJoint(j.id)}
                  className="p-0.5 rounded hover:bg-rose-100 text-rose-600 shrink-0"
                  title="删除此运动副"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
            ))}
            {existingTransmissions.map((tr) => (
              <div
                key={tr.id}
                className="flex items-center justify-between gap-1 rounded bg-[#f5f3ff] border border-violet-200 px-2 py-1 text-[11px]"
              >
                <span className="inline-flex items-center gap-1 truncate">
                  <Cog className="w-3 h-3 text-violet-600 shrink-0" />
                  <span className="truncate">{tr.label || `${tr.kind} (比=${tr.ratio})`}</span>
                </span>
                <button
                  type="button"
                  onClick={() => onRemoveTransmission(tr.id)}
                  className="p-0.5 rounded hover:bg-rose-100 text-rose-600 shrink-0"
                  title="删除此传动耦合"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
};

/** Builds the 3D Three.js gizmo overlay showing active picks, joint axes, and stall rings. */
export function buildSimJointOverlayGroup(options: {
  graph: SimAssemblyGraph | null;
  draft: SimJointDraft | null;
  telemetry: readonly SimActuatorTelemetry[];
}): THREE.Group {
  const group = new THREE.Group();
  group.name = '__oscad_sim_gizmos';

  const stalledIds = new Set(
    options.telemetry.filter((t) => t.stalled).map((t) => t.actuatorId)
  );

  const addLine = (pts: THREE.Vector3[], color: number, dashed = false) => {
    const geom = new THREE.BufferGeometry().setFromPoints(pts);
    const mat = dashed
      ? new THREE.LineDashedMaterial({
          color,
          dashSize: 3.5,
          gapSize: 2,
          depthTest: false,
          depthWrite: false,
        })
      : new THREE.LineBasicMaterial({
          color,
          depthTest: false,
          depthWrite: false,
        });
    const l = new THREE.Line(geom, mat);
    if (dashed) l.computeLineDistances();
    l.renderOrder = 12;
    group.add(l);
  };

  const addCircleRing = (
    center: THREE.Vector3,
    axis: THREE.Vector3,
    radius: number,
    color: number
  ) => {
    const n = axis.clone().normalize();
    const ref =
      Math.abs(n.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
    const u = new THREE.Vector3().crossVectors(n, ref).normalize();
    const v = new THREE.Vector3().crossVectors(n, u).normalize();
    const pts: THREE.Vector3[] = [];
    const segs = 36;
    for (let i = 0; i <= segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      pts.push(
        center
          .clone()
          .addScaledVector(u, Math.cos(a) * radius)
          .addScaledVector(v, Math.sin(a) * radius)
      );
    }
    addLine(pts, color);
  };

  if (options.draft) {
    options.draft.picks.forEach((p, idx) => {
      const col = idx === 0 ? 0x0284c7 : 0xea580c;
      addCircleRing(p.center, p.normal, 6.5, col);
      addLine(
        [
          p.center.clone().addScaledVector(p.normal, -14),
          p.center.clone().addScaledVector(p.normal, 14),
        ],
        col
      );
    });
  }

  if (options.graph) {
    for (const j of options.graph.joints) {
      const c = new THREE.Vector3(...j.anchorWorldMm);
      const ax = new THREE.Vector3(...j.axisWorld).normalize();
      const isStalled = Boolean(j.actuatorId && stalledIds.has(j.actuatorId));
      const color = isStalled
        ? 0xef4444
        : j.kind === 'actuator_revolute'
          ? 0x10b981
          : j.kind === 'hinge'
            ? 0x0ea5e9
            : j.kind === 'slider'
              ? 0xf59e0b
              : 0x8b5cf6;

      addLine([c.clone().addScaledVector(ax, -15), c.clone().addScaledVector(ax, 15)], color);

      if (j.kind === 'actuator_revolute' || j.kind === 'hinge') {
        addCircleRing(c, ax, isStalled ? 11 : 7.5, color);
        if (isStalled) addCircleRing(c, ax, 14, 0xdc2626);
      }
    }

    const nodeMap = new Map(options.graph.nodes.map((n) => [n.nodeId, n]));
    for (const tr of options.graph.transmissions) {
      const nA = nodeMap.get(tr.nodeA);
      const nB = nodeMap.get(tr.nodeB);
      if (nA && nB) {
        addLine(
          [new THREE.Vector3(...nA.worldPosMm), new THREE.Vector3(...nB.worldPosMm)],
          0x7c3aed,
          true
        );
      }
    }
  }

  return group;
}
