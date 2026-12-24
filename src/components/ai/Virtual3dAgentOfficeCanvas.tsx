import React, { useRef, useEffect, useState, useMemo, useCallback } from 'react';
import {
  RotateCcw,
  ZoomIn,
  ZoomOut,
  Play,
  Compass,
  Lock,
  ArrowLeft,
  CheckCircle2,
  Database,
  Send,
} from 'lucide-react';
import type {
  SpecialistAgentDescriptor,
  MultiAgentExecutionTrace,
  MultiAgentId,
} from '../../services/multiAgentOrchestratorService';

interface Virtual3dAgentOfficeCanvasProps {
  companyName: string;
  isKasScope: boolean;
  registry: readonly SpecialistAgentDescriptor[];
  latestTrace: MultiAgentExecutionTrace | null;
  isRunning: boolean;
  activeMemoriesCount: number;
  onDispatchPromptToAgent: (agent: SpecialistAgentDescriptor, prompt: string) => void;
  onNavigateTab: (tabKey: string, label: string) => void;
  onOpenMemoryVault: () => void;
  onOpenSecretaryDeliverables: () => void;
}

interface DeskNode3D {
  id: string;
  agent?: SpecialistAgentDescriptor;
  isManagerPodium?: boolean;
  isMemoryVault?: boolean;
  shortTitleAr: string;
  roleBadgeAr: string;
  x: number;
  y: number;
  z: number;
  width: number;
  depth: number;
  height: number;
  defaultPromptAr: string;
  targetTab?: { key: string; label: string };
}

interface ProjectedHitBox {
  id: string;
  cx: number;
  cy: number;
  radius: number;
}

interface Point3D {
  x: number;
  y: number;
  z: number;
}

interface Point2D {
  x: number;
  y: number;
  depth: number;
  scale: number;
}

const AGENT_SHORT_LABELS: Record<
  MultiAgentId,
  { shortAr: string; badgeAr: string; promptAr: string; kasPromptAr?: string; tabKey: string; tabLabel: string }
> = {
  'supervisor-orchestrator': {
    shortAr: 'أنت المدير | غرفة القيادة',
    badgeAr: 'COMMAND',
    promptAr:
      'نفذ تدقيقاً متقاطعاً شاملاً للسيولة البنكية والضريبة والرواتب وعقود مساند وحركة الوصول مع نقد المخاطر',
    kasPromptAr:
      'نفذ تدقيقاً متقاطعاً شاملاً للسيولة البنكية والضريبة والرواتب ومنافسات اعتماد لشركة كاس مع نقد المخاطر',
    tabKey: 'multi-agent-orchestrator',
    tabLabel: 'مركز تنسيق الوكلاء',
  },
  'agent-finance-zatca': {
    shortAr: 'وكيل المحاسب وZATCA',
    badgeAr: 'FINANCE',
    promptAr: 'استعرض السيولة البنكية وتوازن الميزانية IFRS وفواتير ZATCA المرحلة الثانية وصافي الضريبة',
    tabKey: 'smacc-accounting',
    tabLabel: 'المركز المالي والمحاسبي',
  },
  'agent-hr-wps': {
    shortAr: 'وكيل الموارد البشرية WPS',
    badgeAr: 'HR & WPS',
    promptAr: 'استعرض مسير رواتب حماية الأجور WPS ونسبة التوطين ومخصصات نهاية الخدمة IAS 19',
    tabKey: 'hr-home',
    tabLabel: 'الموارد البشرية ومسير WPS',
  },
  'agent-recruitment-musaned': {
    shortAr: 'وكيل الاستقدام ومساند',
    badgeAr: 'MUSANED',
    promptAr: 'استعرض تقرير مراحل مساند وتأشيرات إنجاز والدول والوكالات الخارجية وغرامات التأخير SLA',
    tabKey: 'transactions-followup',
    tabLabel: 'متابعة معاملات مساند',
  },
  'agent-logistics-fleet': {
    shortAr: 'وكيل الحركة واللوجستيات',
    badgeAr: 'LOGISTICS',
    promptAr: 'استعرض جدول مواعيد الوصول بالمطارات وحركة السائقين وتذاكر النقل البري وجاهزية أسطول المركبات',
    tabKey: 'fleet-management',
    tabLabel: 'الحركة واللوجستيات والأسطول',
  },
  'agent-rental-ewaa': {
    shortAr: 'وكيل التأجير وإيواء',
    badgeAr: 'EWAA',
    promptAr: 'استعرض عقود التأجير المرن وإشغال مركز الإيواء ونقل الخدمات والشكاوى المفتوحة',
    tabKey: 'rent-contracts',
    tabLabel: 'عقود التأجير والإيواء',
  },
  'agent-marketing-research': {
    shortAr: 'وكيل التسويق وباحث السوق',
    badgeAr: 'MARKETING',
    promptAr: 'استعرض أداء الحملات الإعلانية وباحث السوق ومضاعف العائد ROAS وتكلفة الاستحواذ CAC',
    tabKey: 'marketing',
    tabLabel: 'منظومة التسويق والاستحواذ',
  },
  'agent-whatsapp-secretary': {
    shortAr: 'السكرتير الفوري (واتساب)',
    badgeAr: 'SECRETARY',
    promptAr: 'يا سكرتير جهز ملخص فوري لآخر فاتورة ضريبية وتقرير العقود السارية وجاهزية ملفات الواتساب',
    kasPromptAr: 'يا سكرتير جهز ملخص فوري لآخر فاتورة ضريبية وسجل منافسات اعتماد لشركة كاس',
    tabKey: 'zatca',
    tabLabel: 'إصدار الفواتير والتقارير',
  },
  'agent-kas-tenders': {
    shortAr: 'وكيل منافسات اعتماد (كاس)',
    badgeAr: 'KAS ETIMAD',
    promptAr: 'استعرض منافسات منصة اعتماد وجداول الكميات BOQ وأوامر الشراء وخطابات الضمان والمستودعات لشركة كاس',
    tabKey: 'tenders-boq',
    tabLabel: 'منافسات اعتماد كاس',
  },
  'agent-compliance-critic': {
    shortAr: 'المدير الفني والمدقق المعارض',
    badgeAr: 'CRITIC',
    promptAr: 'نفذ فحص شامل وتدقيق متقاطع للتوازن المحاسبي ومخاطر الامتثال والحوكمة',
    tabKey: 'multi-agent-orchestrator',
    tabLabel: 'تدقيق الحوكمة والنقد المعارض',
  },
};

function projectPoint3D(
  pt: Point3D,
  yaw: number,
  pitch: number,
  zoom: number,
  centerX: number,
  centerY: number
): Point2D {
  const cosY = Math.cos(yaw);
  const sinY = Math.sin(yaw);
  const rx = pt.x * cosY - pt.z * sinY;
  const rz = pt.x * sinY + pt.z * cosY;

  const cosP = Math.cos(pitch);
  const sinP = Math.sin(pitch);
  const ry = pt.y * cosP - rz * sinP;
  const depth = pt.y * sinP + rz * cosP;

  const cameraDist = 920;
  const perspective = cameraDist / Math.max(220, cameraDist + depth);
  const finalScale = perspective * zoom;

  return {
    x: centerX + rx * finalScale,
    y: centerY - ry * finalScale,
    depth,
    scale: finalScale,
  };
}

function draw3DBox(
  ctx: CanvasRenderingContext2D,
  center: Point3D,
  w: number,
  h: number,
  d: number,
  yaw: number,
  pitch: number,
  zoom: number,
  cx: number,
  cy: number,
  colors: { top: string; sideA: string; sideB: string; stroke: string; lineWidth?: number }
) {
  const hw = w / 2;
  const hd = d / 2;
  const y0 = center.y;
  const y1 = center.y + h;

  const corners3D: Point3D[] = [
    { x: center.x - hw, y: y0, z: center.z - hd }, // 0 bottom-back-left
    { x: center.x + hw, y: y0, z: center.z - hd }, // 1 bottom-back-right
    { x: center.x + hw, y: y0, z: center.z + hd }, // 2 bottom-front-right
    { x: center.x - hw, y: y0, z: center.z + hd }, // 3 bottom-front-left
    { x: center.x - hw, y: y1, z: center.z - hd }, // 4 top-back-left
    { x: center.x + hw, y: y1, z: center.z - hd }, // 5 top-back-right
    { x: center.x + hw, y: y1, z: center.z + hd }, // 6 top-front-right
    { x: center.x - hw, y: y1, z: center.z + hd }, // 7 top-front-left
  ];

  const p = corners3D.map((c) => projectPoint3D(c, yaw, pitch, zoom, cx, cy));

  const faces: Array<{ idx: [number, number, number, number]; fill: string; avgDepth: number }> = [
    {
      idx: [0, 1, 5, 4],
      fill: colors.sideA,
      avgDepth: (p[0].depth + p[1].depth + p[5].depth + p[4].depth) / 4,
    },
    {
      idx: [1, 2, 6, 5],
      fill: colors.sideB,
      avgDepth: (p[1].depth + p[2].depth + p[6].depth + p[5].depth) / 4,
    },
    {
      idx: [2, 3, 7, 6],
      fill: colors.sideA,
      avgDepth: (p[2].depth + p[3].depth + p[7].depth + p[6].depth) / 4,
    },
    {
      idx: [3, 0, 4, 7],
      fill: colors.sideB,
      avgDepth: (p[3].depth + p[0].depth + p[4].depth + p[7].depth) / 4,
    },
    {
      idx: [4, 5, 6, 7],
      fill: colors.top,
      avgDepth: (p[4].depth + p[5].depth + p[6].depth + p[7].depth) / 4 - 6,
    },
  ];

  faces.sort((a, b) => b.avgDepth - a.avgDepth);

  ctx.lineWidth = colors.lineWidth ?? 1;
  ctx.strokeStyle = colors.stroke;

  for (const face of faces) {
    const [i0, i1, i2, i3] = face.idx;
    ctx.beginPath();
    ctx.moveTo(p[i0].x, p[i0].y);
    ctx.lineTo(p[i1].x, p[i1].y);
    ctx.lineTo(p[i2].x, p[i2].y);
    ctx.lineTo(p[i3].x, p[i3].y);
    ctx.closePath();
    ctx.fillStyle = face.fill;
    ctx.fill();
    ctx.stroke();
  }
}

function drawRoundedPill(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  fill: string,
  stroke: string,
  lineWidth = 1
) {
  const radius = Math.min(r, h / 2, w / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.lineWidth = lineWidth;
  ctx.strokeStyle = stroke;
  ctx.stroke();
}

export const Virtual3dAgentOfficeCanvas: React.FC<Virtual3dAgentOfficeCanvasProps> = ({
  companyName,
  isKasScope,
  registry,
  latestTrace,
  isRunning,
  activeMemoriesCount,
  onDispatchPromptToAgent,
  onNavigateTab,
  onOpenMemoryVault,
  onOpenSecretaryDeliverables,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const hitBoxesRef = useRef<ProjectedHitBox[]>([]);

  const [yaw, setYaw] = useState<number>(0.42);
  const [pitch, setPitch] = useState<number>(0.62);
  const [zoom, setZoom] = useState<number>(1.0);
  const [autoRotate, setAutoRotate] = useState<boolean>(false);
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);
  const [selectedNodeId, setSelectedNodeId] = useState<string>('supervisor-orchestrator');
  const [customDeskCommand, setCustomDeskCommand] = useState<string>('');

  const dragRef = useRef<{
    dragging: boolean;
    moved: boolean;
    startX: number;
    startY: number;
    startYaw: number;
    startPitch: number;
  }>({
    dragging: false,
    moved: false,
    startX: 0,
    startY: 0,
    startYaw: 0.42,
    startPitch: 0.62,
  });

  // Build 3D office layout dynamically from authorized company registry + MemPalace Vault
  const officeNodes = useMemo<DeskNode3D[]>(() => {
    const supervisor = registry.find((a) => a.id === 'supervisor-orchestrator');
    const critic = registry.find((a) => a.id === 'agent-compliance-critic');
    const specialists = registry.filter(
      (a) => a.id !== 'supervisor-orchestrator' && a.id !== 'agent-compliance-critic'
    );

    const nodes: DeskNode3D[] = [];

    if (supervisor) {
      const meta = AGENT_SHORT_LABELS['supervisor-orchestrator'];
      nodes.push({
        id: supervisor.id,
        agent: supervisor,
        isManagerPodium: true,
        shortTitleAr: meta.shortAr,
        roleBadgeAr: meta.badgeAr,
        x: 0,
        y: 12,
        z: 0,
        width: 84,
        depth: 64,
        height: 28,
        defaultPromptAr: isKasScope && meta.kasPromptAr ? meta.kasPromptAr : meta.promptAr,
        targetTab: { key: meta.tabKey, label: meta.tabLabel },
      });
    }

    // Persistent Memory Palace Monolith behind/beside Manager Podium
    nodes.push({
      id: 'mempalace-vault',
      isMemoryVault: true,
      shortTitleAr: `خزنة الذاكرة (MemPalace: ${activeMemoriesCount})`,
      roleBadgeAr: 'MEMORY',
      x: -155,
      y: 8,
      z: -150,
      width: 56,
      depth: 56,
      height: 54,
      defaultPromptAr: '',
    });

    if (critic) {
      const meta = AGENT_SHORT_LABELS['agent-compliance-critic'];
      nodes.push({
        id: critic.id,
        agent: critic,
        shortTitleAr: meta.shortAr,
        roleBadgeAr: meta.badgeAr,
        x: 155,
        y: 8,
        z: -150,
        width: 68,
        depth: 52,
        height: 24,
        defaultPromptAr: meta.promptAr,
        targetTab: { key: meta.tabKey, label: meta.tabLabel },
      });
    }

    // Arrange domain specialists in a spacious semi-elliptical 3D command arc around the manager
    const count = specialists.length;
    const radiusX = 255;
    const radiusZ = 215;
    specialists.forEach((spec, idx) => {
      const t = count <= 1 ? 0.5 : idx / (count - 1);
      // Angle sweeps across front & sides (-0.22*PI to 1.22*PI)
      const angle = -0.18 * Math.PI + t * 1.36 * Math.PI;
      const sx = Math.cos(angle) * radiusX;
      const sz = Math.sin(angle) * radiusZ + 32;
      const meta = AGENT_SHORT_LABELS[spec.id];
      nodes.push({
        id: spec.id,
        agent: spec,
        shortTitleAr: meta.shortAr,
        roleBadgeAr: meta.badgeAr,
        x: Math.round(sx),
        y: 6,
        z: Math.round(sz),
        width: 68,
        depth: 50,
        height: 22,
        defaultPromptAr: isKasScope && meta.kasPromptAr ? meta.kasPromptAr : meta.promptAr,
        targetTab: { key: meta.tabKey, label: meta.tabLabel },
      });
    });

    return nodes;
  }, [activeMemoriesCount, isKasScope, registry]);

  useEffect(() => {
    if (!officeNodes.some((n) => n.id === selectedNodeId)) {
      setSelectedNodeId('supervisor-orchestrator');
    }
  }, [officeNodes, selectedNodeId]);

  const selectedNode = useMemo(
    () => officeNodes.find((n) => n.id === selectedNodeId) || officeNodes[0],
    [officeNodes, selectedNodeId]
  );

  useEffect(() => {
    if (selectedNode?.defaultPromptAr) {
      setCustomDeskCommand(selectedNode.defaultPromptAr);
    }
  }, [selectedNode]);

  const participatingSet = useMemo(() => {
    const s = new Set<string>(latestTrace?.participatingAgents || []);
    return s;
  }, [latestTrace]);

  const selectedSpecialistOutput = useMemo(() => {
    if (!latestTrace || !selectedNode?.agent) return null;
    return (
      latestTrace.specialistOutputs.find((o) => o.agentId === selectedNode.agent!.id) || null
    );
  }, [latestTrace, selectedNode]);

  // Continuous 60fps 3D Canvas Render Loop
  useEffect(() => {
    let rafId = 0;
    const render = (timeMs: number) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const targetW = Math.max(320, Math.floor(rect.width * dpr));
      const targetH = Math.max(320, Math.floor(rect.height * dpr));
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      ctx.save();
      ctx.scale(dpr, dpr);
      const w = rect.width;
      const h = rect.height;
      const cx = w / 2;
      const cy = h * 0.52;

      const currentYaw = autoRotate ? yaw + Math.sin(timeMs * 0.0004) * 0.25 : yaw;

      // 1. Clean Mobbin Gallery-White Architectural Canvas Background
      ctx.fillStyle = '#f3f3f3';
      ctx.fillRect(0, 0, w, h);

      // 2. 3D Architectural Office Floor Slab & Grid
      draw3DBox(
        ctx,
        { x: 0, y: -14, z: 18 },
        680,
        14,
        560,
        currentYaw,
        pitch,
        zoom,
        cx,
        cy,
        {
          top: '#ffffff',
          sideA: '#e0e0e0',
          sideB: '#d4d4d4',
          stroke: '#cfcfcf',
          lineWidth: 1,
        }
      );

      // Subtle Isometric Architectural Floor Grid Lines
      ctx.strokeStyle = '#efefef';
      ctx.lineWidth = 1;
      for (let gx = -300; gx <= 300; gx += 60) {
        const a = projectPoint3D({ x: gx, y: 0.5, z: -240 }, currentYaw, pitch, zoom, cx, cy);
        const b = projectPoint3D({ x: gx, y: 0.5, z: 275 }, currentYaw, pitch, zoom, cx, cy);
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
      for (let gz = -240; gz <= 275; gz += 60) {
        const a = projectPoint3D({ x: -320, y: 0.5, z: gz }, currentYaw, pitch, zoom, cx, cy);
        const b = projectPoint3D({ x: 320, y: 0.5, z: gz }, currentYaw, pitch, zoom, cx, cy);
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }

      // Elevated Manager Command Platform Base
      draw3DBox(
        ctx,
        { x: 0, y: 0, z: 0 },
        150,
        12,
        120,
        currentYaw,
        pitch,
        zoom,
        cx,
        cy,
        {
          top: '#f3f3f3',
          sideA: '#141414',
          sideB: '#262626',
          stroke: '#141414',
          lineWidth: 1,
        }
      );

      // 3. Draw 3D Neural Signal Conduits & Animated Data Packets on the Office Floor
      const managerNode = officeNodes.find((n) => n.isManagerPodium);
      const pulsePhase = (timeMs * (isRunning ? 0.0018 : 0.0007)) % 1;

      if (managerNode) {
        const pMgr = projectPoint3D(
          { x: managerNode.x, y: 14, z: managerNode.z },
          currentYaw,
          pitch,
          zoom,
          cx,
          cy
        );

        for (const node of officeNodes) {
          if (node.id === managerNode.id) continue;
          const isNodeActive =
            isRunning ||
            node.isMemoryVault ||
            participatingSet.has(node.id) ||
            selectedNodeId === node.id;

          const pDest = projectPoint3D(
            { x: node.x, y: 10, z: node.z },
            currentYaw,
            pitch,
            zoom,
            cx,
            cy
          );

          ctx.beginPath();
          ctx.moveTo(pMgr.x, pMgr.y);
          ctx.lineTo(pDest.x, pDest.y);
          ctx.strokeStyle = isNodeActive ? '#141414' : '#d8d8d8';
          ctx.lineWidth = selectedNodeId === node.id ? 2.2 : isNodeActive ? 1.5 : 1;
          if (!isNodeActive) {
            ctx.setLineDash([4, 4]);
          } else {
            ctx.setLineDash([]);
          }
          ctx.stroke();
          ctx.setLineDash([]);

          // Animated travelling data packet along active conduits
          if (isNodeActive) {
            const t = node.isMemoryVault ? 1 - pulsePhase : pulsePhase;
            const px = pMgr.x + (pDest.x - pMgr.x) * t;
            const py = pMgr.y + (pDest.y - pMgr.y) * t;
            ctx.beginPath();
            ctx.arc(px, py, isRunning ? 4.2 : 3.2, 0, Math.PI * 2);
            ctx.fillStyle = isRunning || selectedNodeId === node.id ? '#0066ff' : '#141414';
            ctx.fill();
          }
        }
      }

      // Also draw explicit Handoff arcs between specialist desks (e.g. HR/Musaned/Logistics -> Finance)
      if (latestTrace && latestTrace.handoffs.length > 0) {
        for (const ho of latestTrace.handoffs) {
          const fromDesk = officeNodes.find((n) => n.id === ho.fromAgent);
          const toDesk = officeNodes.find((n) => n.id === ho.toAgent);
          if (!fromDesk || !toDesk) continue;
          const pA = projectPoint3D(
            { x: fromDesk.x, y: 28, z: fromDesk.z },
            currentYaw,
            pitch,
            zoom,
            cx,
            cy
          );
          const pB = projectPoint3D(
            { x: toDesk.x, y: 28, z: toDesk.z },
            currentYaw,
            pitch,
            zoom,
            cx,
            cy
          );
          const midX = (pA.x + pB.x) / 2;
          const midY = Math.min(pA.y, pB.y) - 28 * zoom;

          ctx.beginPath();
          ctx.moveTo(pA.x, pA.y);
          ctx.quadraticCurveTo(midX, midY, pB.x, pB.y);
          ctx.strokeStyle = '#0066ff';
          ctx.lineWidth = 1.6;
          ctx.setLineDash([5, 3]);
          ctx.stroke();
          ctx.setLineDash([]);

          // Quadratic bezier packet
          const t = pulsePhase;
          const qx = (1 - t) * (1 - t) * pA.x + 2 * (1 - t) * t * midX + t * t * pB.x;
          const qy = (1 - t) * (1 - t) * pA.y + 2 * (1 - t) * t * midY + t * t * pB.y;
          ctx.beginPath();
          ctx.arc(qx, qy, 3.6, 0, Math.PI * 2);
          ctx.fillStyle = '#0066ff';
          ctx.fill();
        }
      }

      // 4. Depth-sort 3D Workstations (Painter's Algorithm back-to-front)
      const sortedDesks = officeNodes
        .map((node) => ({
          node,
          proj: projectPoint3D(
            { x: node.x, y: node.y + node.height / 2, z: node.z },
            currentYaw,
            pitch,
            zoom,
            cx,
            cy
          ),
        }))
        .sort((a, b) => b.proj.depth - a.proj.depth);

      const newHitBoxes: ProjectedHitBox[] = [];

      for (const { node } of sortedDesks) {
        const isSelected = selectedNodeId === node.id;
        const isHovered = hoveredNodeId === node.id;
        const isParticipating =
          node.isManagerPodium || node.isMemoryVault || participatingSet.has(node.id);

        if (node.isMemoryVault) {
          // 3D MemPalace Server Tower
          draw3DBox(
            ctx,
            { x: node.x, y: 0, z: node.z },
            node.width,
            node.height,
            node.depth,
            currentYaw,
            pitch,
            zoom,
            cx,
            cy,
            {
              top: isSelected ? '#0066ff' : '#262626',
              sideA: '#141414',
              sideB: '#262626',
              stroke: isSelected || isHovered ? '#0066ff' : '#525252',
              lineWidth: isSelected ? 2 : 1,
            }
          );
          // Server rack light strips
          for (const rackY of [16, 28, 40]) {
            draw3DBox(
              ctx,
              { x: node.x, y: rackY, z: node.z },
              node.width + 2,
              3,
              node.depth + 2,
              currentYaw,
              pitch,
              zoom,
              cx,
              cy,
              {
                top: '#f3f3f3',
                sideA: '#0066ff',
                sideB: '#ffffff',
                stroke: '#141414',
                lineWidth: 0.6,
              }
            );
          }
        } else {
          // 3D Workstation Desk Base
          const deskColors = node.isManagerPodium
            ? {
                top: '#141414',
                sideA: '#262626',
                sideB: '#141414',
                stroke: isSelected || isHovered ? '#0066ff' : '#525252',
                lineWidth: isSelected ? 2.2 : 1.2,
              }
            : isSelected
            ? {
                top: '#141414',
                sideA: '#262626',
                sideB: '#3a3a3a',
                stroke: '#0066ff',
                lineWidth: 2,
              }
            : {
                top: '#ffffff',
                sideA: '#f0f0f0',
                sideB: '#e0e0e0',
                stroke: isHovered || isParticipating ? '#141414' : '#c8c8c8',
                lineWidth: isHovered || isParticipating ? 1.5 : 1,
              };

          draw3DBox(
            ctx,
            { x: node.x, y: node.y, z: node.z },
            node.width,
            node.height,
            node.depth,
            currentYaw,
            pitch,
            zoom,
            cx,
            cy,
            deskColors
          );

          // 3D Dual Monitor Screen on top of Desk
          draw3DBox(
            ctx,
            { x: node.x, y: node.y + node.height, z: node.z - 8 },
            node.width * 0.56,
            18,
            5,
            currentYaw,
            pitch,
            zoom,
            cx,
            cy,
            {
              top: '#262626',
              sideA: isRunning && isParticipating ? '#0066ff' : '#141414',
              sideB: '#262626',
              stroke: '#ffffff',
              lineWidth: 0.9,
            }
          );

          // 3D Agent Avatar Pillar / Executive Chair Silhouette behind Desk
          const bobOffset =
            isRunning && isParticipating ? Math.sin(timeMs * 0.008 + node.x) * 3 : 0;
          draw3DBox(
            ctx,
            { x: node.x, y: node.y + node.height + 4 + bobOffset, z: node.z + 12 },
            16,
            20,
            16,
            currentYaw,
            pitch,
            zoom,
            cx,
            cy,
            {
              top: node.isManagerPodium ? '#0066ff' : '#141414',
              sideA: node.isManagerPodium ? '#141414' : '#262626',
              sideB: '#3f3f3f',
              stroke: '#ffffff',
              lineWidth: 1,
            }
          );
        }

        // Floating Crisp Mobbin Pill Label Above Each 3D Workstation
        const labelAnchor = projectPoint3D(
          {
            x: node.x,
            y: node.y + node.height + (node.isMemoryVault ? 18 : 38),
            z: node.z,
          },
          currentYaw,
          pitch,
          zoom,
          cx,
          cy
        );

        ctx.font = '700 11px "Readex Pro", "Inter", system-ui, sans-serif';
        const textWidth = ctx.measureText(node.shortTitleAr).width;
        const statusDotSpace = 16;
        const pillW = Math.max(108, textWidth + 24 + statusDotSpace);
        const pillH = 26;
        const pillX = labelAnchor.x - pillW / 2;
        const pillY = labelAnchor.y - pillH / 2;

        const pillFill =
          node.isManagerPodium || isSelected
            ? '#141414'
            : isHovered
            ? '#262626'
            : '#ffffff';
        const pillText =
          node.isManagerPodium || isSelected || isHovered ? '#ffffff' : '#141414';
        const pillStroke = isSelected
          ? '#0066ff'
          : node.isManagerPodium
          ? '#141414'
          : isParticipating
          ? '#141414'
          : '#d4d4d4';

        drawRoundedPill(ctx, pillX, pillY, pillW, pillH, 13, pillFill, pillStroke, isSelected ? 1.8 : 1);

        // Live Status Indicator Dot inside Pill
        ctx.beginPath();
        ctx.arc(pillX + 12, pillY + pillH / 2, 3.8, 0, Math.PI * 2);
        ctx.fillStyle =
          isRunning && isParticipating
            ? '#0066ff'
            : isParticipating
            ? node.isManagerPodium || isSelected || isHovered
              ? '#0066ff'
              : '#141414'
            : '#adadad';
        ctx.fill();

        ctx.fillStyle = pillText;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(node.shortTitleAr, pillX + (pillW + 8) / 2, pillY + pillH / 2 + 0.5);

        // Store HitBox covering both the 3D desk and floating nameplate pill
        const deskScreen = projectPoint3D(
          { x: node.x, y: node.y + node.height / 2, z: node.z },
          currentYaw,
          pitch,
          zoom,
          cx,
          cy
        );
        newHitBoxes.push({
          id: node.id,
          cx: (deskScreen.x + labelAnchor.x) / 2,
          cy: (deskScreen.y + labelAnchor.y) / 2,
          radius: Math.max(44, 48 * zoom),
        });
      }

      hitBoxesRef.current = newHitBoxes;
      ctx.restore();
      rafId = window.requestAnimationFrame(render);
    };

    rafId = window.requestAnimationFrame(render);
    return () => window.cancelAnimationFrame(rafId);
  }, [
    autoRotate,
    hoveredNodeId,
    isRunning,
    latestTrace,
    officeNodes,
    participatingSet,
    pitch,
    selectedNodeId,
    yaw,
    zoom,
  ]);

  const findHitNodeAt = useCallback((clientX: number, clientY: number): string | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;

    let closestId: string | null = null;
    let closestDist = Infinity;
    // Iterate front-to-back (end of sorted hitboxes is frontmost)
    for (let i = hitBoxesRef.current.length - 1; i >= 0; i -= 1) {
      const hb = hitBoxesRef.current[i];
      const dx = x - hb.cx;
      const dy = y - hb.cy;
      const dist = Math.hypot(dx, dy);
      if (dist <= hb.radius && dist < closestDist) {
        closestDist = dist;
        closestId = hb.id;
      }
    }
    return closestId;
  }, []);

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    dragRef.current = {
      dragging: true,
      moved: false,
      startX: e.clientX,
      startY: e.clientY,
      startYaw: yaw,
      startPitch: pitch,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (dragRef.current.dragging) {
      const dx = e.clientX - dragRef.current.startX;
      const dy = e.clientY - dragRef.current.startY;
      if (Math.abs(dx) > 4 || Math.abs(dy) > 4) {
        dragRef.current.moved = true;
        setAutoRotate(false);
        setYaw(dragRef.current.startYaw - dx * 0.0065);
        setPitch(Math.max(0.36, Math.min(1.04, dragRef.current.startPitch + dy * 0.0045)));
      }
      return;
    }
    const hitId = findHitNodeAt(e.clientX, e.clientY);
    setHoveredNodeId(hitId);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const wasClick = dragRef.current.dragging && !dragRef.current.moved;
    dragRef.current.dragging = false;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    if (wasClick) {
      const hitId = findHitNodeAt(e.clientX, e.clientY);
      if (hitId) {
        setSelectedNodeId(hitId);
      }
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      {/* 3D Interactive AI Office Viewport (8 columns) */}
      <div className="lg:col-span-8 bg-[#ffffff] border border-[#e0e0e0] rounded-[24px] p-4 sm:p-5 flex flex-col gap-3">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-base font-bold text-[#141414] m-0">
                المكتب التفاعلي ثلاثي الأبعاد للوكلاء — أنت المدير تربط وتراجع.
              </h2>
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold bg-[#141414] text-[#ffffff]">
                3D COMMAND FLOOR
              </span>
            </div>
            <p className="text-xs text-[#707070] m-0 mt-0.5">
              اسحب لتدوير غرفة القيادة 360 درجة، أو اضغط على مكتب أي وكيل لتكليفه بمهمة فورية ومراجعة مخرجاته المعزولة لنطاق ({companyName}).
            </p>
          </div>

          {/* 3D Camera Controls */}
          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              onClick={() => setAutoRotate((v) => !v)}
              className={`px-3 py-1.5 rounded-full text-xs font-bold border transition-colors cursor-pointer flex items-center gap-1 ${
                autoRotate
                  ? 'bg-[#141414] text-[#ffffff] border-[#141414]'
                  : 'bg-[#f3f3f3] text-[#141414] border-[#e0e0e0] hover:bg-[#e0e0e0]'
              }`}
            >
              <Compass className="w-3.5 h-3.5" />
              <span>دوران تلقائي</span>
            </button>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(1.4, Math.round((z + 0.12) * 100) / 100))}
              className="p-2 rounded-full bg-[#f3f3f3] hover:bg-[#e0e0e0] text-[#141414] border border-[#e0e0e0] cursor-pointer"
              title="تكبير"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.74, Math.round((z - 0.12) * 100) / 100))}
              className="p-2 rounded-full bg-[#f3f3f3] hover:bg-[#e0e0e0] text-[#141414] border border-[#e0e0e0] cursor-pointer"
              title="تصغير"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                setYaw(0.42);
                setPitch(0.62);
                setZoom(1.0);
                setAutoRotate(false);
              }}
              className="p-2 rounded-full bg-[#f3f3f3] hover:bg-[#e0e0e0] text-[#141414] border border-[#e0e0e0] cursor-pointer"
              title="إعادة ضبط زاوية الكاميرا"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* 3D Canvas Stage */}
        <div className="relative w-full h-[430px] sm:h-[490px] rounded-[20px] overflow-hidden border border-[#e0e0e0] bg-[#f3f3f3]">
          <canvas
            ref={canvasRef}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            className={`w-full h-full block touch-none select-none ${
              hoveredNodeId ? 'cursor-pointer' : 'cursor-grab active:cursor-grabbing'
            }`}
          />

          {/* Top-Right Floating Legend Pill */}
          <div className="absolute top-3 right-3 flex items-center gap-2 flex-wrap px-3 py-1.5 rounded-full bg-[#ffffff]/95 border border-[#e0e0e0] text-[11px] font-semibold text-[#141414]">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-[#0066ff]" />
              <span>خط اتصال نشط / تسليم Handoff</span>
            </span>
            <span className="text-[#e0e0e0]">|</span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-[#141414]" />
              <span>وكيل مشارك بالجولة</span>
            </span>
          </div>

          {/* Bottom Quick Agent Roster Pills for 1-Tap Desk Selection on Mobile/Desktop */}
          <div className="absolute bottom-3 left-3 right-3 flex items-center gap-1.5 overflow-x-auto pb-0.5">
            {officeNodes.map((node) => {
              const active = selectedNodeId === node.id;
              return (
                <button
                  key={node.id}
                  type="button"
                  onClick={() => setSelectedNodeId(node.id)}
                  className={`px-3 py-1 rounded-full text-[11px] font-bold whitespace-nowrap border transition-all cursor-pointer shrink-0 ${
                    active
                      ? 'bg-[#141414] text-[#ffffff] border-[#141414]'
                      : 'bg-[#ffffff]/95 text-[#141414] border-[#e0e0e0] hover:border-[#141414]'
                  }`}
                >
                  {node.shortTitleAr}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Right Column (4 columns): Selected 3D Desk Live Inspector & Direct Manager Dispatch */}
      <div className="lg:col-span-4 bg-[#ffffff] border border-[#e0e0e0] rounded-[24px] p-5 flex flex-col justify-between gap-4">
        {selectedNode?.isMemoryVault ? (
          <div className="space-y-4">
            <div className="space-y-1.5">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold bg-[#141414] text-[#ffffff]">
                <Database className="w-3 h-3" />
                <span>MEMPALACE LOCAL VAULT</span>
              </span>
              <h3 className="text-base font-bold text-[#141414] m-0">
                خزنة الذاكرة المؤسسية الدائمة (MemPalace)
              </h3>
              <p className="text-xs text-[#707070] leading-relaxed m-0">
                تحفظ توجيهاتك وقواعدك الإدارية بالحرف الواحد داخل ذاكرة المؤسسة المحمية، وتحقنها تلقائياً في كل جولة تنسيق وفي تقارير السكرتير الفوري دون ضياع السياق.
              </p>
            </div>

            <div className="p-4 rounded-[18px] bg-[#f3f3f3] border border-[#e0e0e0] space-y-1">
              <div className="text-xs text-[#707070]">القواعد الإدارية المفعّلة حالياً</div>
              <div className="text-2xl font-bold font-mono text-[#141414]">
                {activeMemoriesCount} توجيهات نشطة
              </div>
              <div className="text-[11px] text-[#707070]">معزولة ومخصصة لنطاق ({companyName})</div>
            </div>

            <button
              type="button"
              onClick={onOpenMemoryVault}
              className="w-full px-4 py-3 rounded-full bg-[#141414] hover:bg-[#262626] text-[#ffffff] text-xs font-bold flex items-center justify-center gap-2 cursor-pointer"
            >
              <span>إدارة وإضافة قواعد الذاكرة الدائمة</span>
              <ArrowLeft className="w-3.5 h-3.5" />
            </button>
          </div>
        ) : (
          <>
            <div className="space-y-3.5">
              <div className="flex items-center justify-between gap-2">
                <span className="px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold bg-[#141414] text-[#ffffff]">
                  {selectedNode?.roleBadgeAr}
                </span>
                <span className="px-2.5 py-0.5 rounded-full text-[10.5px] font-bold bg-[#f3f3f3] text-[#141414] border border-[#e0e0e0]">
                  {isRunning && participatingSet.has(selectedNode?.id || '')
                    ? '[يعمل الآن...]'
                    : participatingSet.has(selectedNode?.id || '')
                    ? '[شارك في آخر جولة]'
                    : '[جاهز للتكليف]'}
                </span>
              </div>

              <div>
                <h3 className="text-base font-bold text-[#141414] m-0">
                  {selectedNode?.agent?.nameAr || selectedNode?.shortTitleAr}
                </h3>
                <p className="text-xs text-[#707070] m-0 mt-1 leading-relaxed">
                  {selectedNode?.agent?.descriptionAr}
                </p>
              </div>

              {/* Live Metrics from Latest Trace for This Desk */}
              {selectedSpecialistOutput ? (
                <div className="space-y-2 pt-1">
                  <div className="flex items-center justify-between text-[11px] font-bold text-[#141414]">
                    <span className="flex items-center gap-1">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>آخر مخرجات هذا المكتب الموثقة:</span>
                    </span>
                    <span className="font-mono text-[#707070]">
                      ثقة {Math.round(selectedSpecialistOutput.confidence * 100)}%
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {selectedSpecialistOutput.metrics.slice(0, 4).map((m) => (
                      <div
                        key={m.key}
                        className="p-2.5 rounded-[14px] bg-[#f3f3f3] border border-[#e0e0e0]"
                      >
                        <div className="text-[10px] text-[#707070] truncate">{m.labelAr}</div>
                        <div className="text-xs font-bold font-mono text-[#141414] mt-0.5">
                          {typeof m.value === 'number'
                            ? m.value.toLocaleString('en-US')
                            : m.value}{' '}
                          {m.unit || ''}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                selectedNode?.agent && (
                  <div className="p-3.5 rounded-[16px] bg-[#f3f3f3] border border-[#e0e0e0] space-y-2">
                    <div className="flex items-center gap-1.5 text-[11px] font-bold text-[#141414]">
                      <Lock className="w-3.5 h-3.5" />
                      <span>نطاق الجداول المعزولة لهذا المكتب:</span>
                    </div>
                    <div className="flex items-center gap-1 flex-wrap">
                      {selectedNode.agent.isolatedTables.map((tbl) => (
                        <span
                          key={tbl}
                          className="px-2 py-0.5 rounded-full text-[10px] font-mono bg-[#ffffff] text-[#141414] border border-[#e0e0e0]"
                        >
                          {tbl}
                        </span>
                      ))}
                    </div>
                  </div>
                )
              )}

              {/* Direct Manager Command Box to Selected Desk */}
              {selectedNode?.agent && (
                <div className="space-y-2 pt-2 border-t border-[#f0f0f0]">
                  <label className="block text-xs font-bold text-[#141414]">
                    أمر مباشر من المدير إلى هذا المكتب:
                  </label>
                  <textarea
                    rows={2}
                    value={customDeskCommand}
                    onChange={(e) => setCustomDeskCommand(e.target.value)}
                    placeholder="اكتب توجيهك المباشر لهذا الوكيل..."
                    className="w-full px-3.5 py-2.5 rounded-[16px] bg-[#f0f0f0] focus:bg-[#ffffff] border border-transparent focus:border-[#141414] text-xs text-[#141414] outline-none resize-none"
                  />
                  <button
                    type="button"
                    disabled={isRunning || !customDeskCommand.trim()}
                    onClick={() =>
                      selectedNode.agent &&
                      onDispatchPromptToAgent(selectedNode.agent, customDeskCommand.trim())
                    }
                    className="w-full px-4 py-2.5 rounded-full bg-[#141414] hover:bg-[#262626] text-[#ffffff] text-xs font-bold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                  >
                    <Play className="w-3.5 h-3.5" />
                    <span>تنفيذ التكليف الآن في المكتب</span>
                  </button>
                </div>
              )}
            </div>

            <div className="flex flex-col gap-2 pt-2 border-t border-[#f0f0f0]">
              {selectedNode?.id === 'agent-whatsapp-secretary' ? (
                <button
                  type="button"
                  onClick={onOpenSecretaryDeliverables}
                  className="w-full px-4 py-2.5 rounded-full bg-[#f3f3f3] hover:bg-[#e0e0e0] text-[#141414] border border-[#e0e0e0] text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>فتح السكرتير الفوري وإصدار ملفات Excel / PDF</span>
                </button>
              ) : (
                selectedNode?.targetTab &&
                selectedNode.targetTab.key !== 'multi-agent-orchestrator' && (
                  <button
                    type="button"
                    onClick={() =>
                      onNavigateTab(selectedNode.targetTab!.key, selectedNode.targetTab!.label)
                    }
                    className="w-full px-4 py-2.5 rounded-full bg-[#f3f3f3] hover:bg-[#e0e0e0] text-[#141414] border border-[#e0e0e0] text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <span>فتح شاشة القسم ({selectedNode.targetTab.label})</span>
                    <ArrowLeft className="w-3.5 h-3.5" />
                  </button>
                )
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
};

export default Virtual3dAgentOfficeCanvas;
