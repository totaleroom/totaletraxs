import { afterEach, describe, expect, it } from 'vitest';
import {
  compareProjectsRoundTrip,
  getDocumentEngineStatus,
  getValidatedSidecarUrl,
  inspectMppBinaryBuffer,
  parseMspdiXmlToCanonical,
  serializeProjectToMspdiXml,
  validateProjectForExport,
} from '../server/documentEngine';
import { DEFAULT_PROJECT_CALENDAR } from '../src/lib/scheduler';
import type { Project, Task } from '../src/types/project';

const ORIGINAL_SIDECAR_URL = process.env.MPP_SIDECAR_URL;

afterEach(() => {
  if (ORIGINAL_SIDECAR_URL === undefined) {
    delete process.env.MPP_SIDECAR_URL;
  } else {
    process.env.MPP_SIDECAR_URL = ORIGINAL_SIDECAR_URL;
  }
});

describe('sidecar URL validation and status', () => {
  it('returns null and unconfigured status when MPP_SIDECAR_URL is unset', () => {
    delete process.env.MPP_SIDECAR_URL;
    expect(getValidatedSidecarUrl()).toBeNull();
    expect(getDocumentEngineStatus().mppSidecarConfigured).toBe(false);
  });

  it('blocks SSRF metadata and non-local plain HTTP URLs', () => {
    process.env.MPP_SIDECAR_URL = 'http://169.254.169.254/latest';
    expect(getValidatedSidecarUrl()).toBeNull();

    process.env.MPP_SIDECAR_URL = 'http://metadata.google.internal/';
    expect(getValidatedSidecarUrl()).toBeNull();

    process.env.MPP_SIDECAR_URL = 'http://example.com/mpp';
    expect(getValidatedSidecarUrl()).toBeNull();
  });

  it('allows HTTPS URLs and local loopback HTTP endpoints', () => {
    process.env.MPP_SIDECAR_URL = 'https://sidecar.example.com/mpp/';
    expect(getValidatedSidecarUrl()).toBe('https://sidecar.example.com/mpp');
    expect(getDocumentEngineStatus().mppSidecarConfigured).toBe(true);

    process.env.MPP_SIDECAR_URL = 'http://127.0.0.1:8090';
    expect(getValidatedSidecarUrl()).toBe('http://127.0.0.1:8090');
  });
});

describe('inspectMppBinaryBuffer', () => {
  it('rejects truncated buffers smaller than 512 bytes', () => {
    const result = inspectMppBinaryBuffer(Buffer.from('too-small'));
    expect(result.isValidOle2).toBe(false);
    expect(result.nativeExtracted).toBe(false);
  });

  it('rejects non-OLE2 buffers cleanly', () => {
    const result = inspectMppBinaryBuffer(Buffer.alloc(1024, 0x41));
    expect(result.isValidOle2).toBe(false);
    expect(result.streamsDetected).toEqual([]);
  });
});

describe('parseMspdiXmlToCanonical and round-trip fidelity', () => {
  it('reports MISSING_PROJECT_ROOT on non-MSPDI XML', () => {
    const parsed = parseMspdiXmlToCanonical('<InvalidRoot><Item /></InvalidRoot>', 'p_x', 'u_1');
    expect(parsed.tasks).toEqual([]);
    expect(parsed.issues.some((issue) => issue.code === 'MISSING_PROJECT_ROOT')).toBe(true);
  });

  it('round-trips canonical project through MSPDI XML with zero missing tasks and zero diffs', () => {
    const project: Project = {
      id: 'proj_xml_rt',
      ownerId: 'owner_rt',
      workspaceName: 'RoundTrip Studio',
      category: 'Operations',
      name: 'MSPDI Round Trip',
      description: 'Lossless XML export/import check',
      coverUrl: '',
      ownerName: 'Lead Planner',
      teamMembers: ['Alice', 'Bob'],
      status: 'active',
      priority: 'high',
      startDate: '2026-01-05',
      targetEndDate: '2026-01-13',
      baselineEndDate: '2026-01-13',
      statusDate: '2026-01-05',
      progressRollupMode: 'weighted',
      manualProgress: 0,
      notes: '',
      attachments: [],
      calendar: DEFAULT_PROJECT_CALENDAR,
    };

    const tasks: Task[] = [
      {
        id: 't_phase',
        uid: 1,
        projectId: project.id,
        ownerId: project.ownerId,
        parentId: '',
        wbsCode: '1',
        outlineLevel: 1,
        orderIndex: 0,
        level: 'phase',
        name: 'Execution Phase',
        description: 'Top summary phase',
        schedulingMode: 'auto',
        startDate: '2026-01-05',
        endDate: '2026-01-13',
        baselineStartDate: '2026-01-05',
        baselineEndDate: '2026-01-13',
        durationDays: 7,
        constraintType: 'ASAP',
        assigneeName: 'Alice',
        status: 'in_progress',
        priority: 'high',
        progress: 40,
        isMilestone: false,
        dependencies: [],
        estimatedHours: 56,
        actualHours: 22,
        checklist: [],
        comments: [],
        attachments: [],
      },
      {
        id: 't_design',
        uid: 2,
        projectId: project.id,
        ownerId: project.ownerId,
        parentId: 't_phase',
        wbsCode: '1.1',
        outlineLevel: 2,
        orderIndex: 1,
        level: 'activity',
        name: 'Architecture Design',
        description: 'Draft blueprint',
        schedulingMode: 'auto',
        startDate: '2026-01-05',
        endDate: '2026-01-07',
        baselineStartDate: '2026-01-05',
        baselineEndDate: '2026-01-07',
        durationDays: 3,
        constraintType: 'ASAP',
        assigneeName: 'Alice',
        status: 'completed',
        priority: 'high',
        progress: 100,
        isMilestone: false,
        dependencies: [],
        estimatedHours: 24,
        actualHours: 24,
        checklist: [],
        comments: [],
        attachments: [],
      },
      {
        id: 't_build',
        uid: 3,
        projectId: project.id,
        ownerId: project.ownerId,
        parentId: 't_phase',
        wbsCode: '1.2',
        outlineLevel: 2,
        orderIndex: 2,
        level: 'activity',
        name: 'Core Build',
        description: 'Implement module',
        schedulingMode: 'auto',
        startDate: '2026-01-08',
        endDate: '2026-01-12',
        baselineStartDate: '2026-01-08',
        baselineEndDate: '2026-01-12',
        durationDays: 3,
        constraintType: 'ASAP',
        assigneeName: 'Bob',
        status: 'in_progress',
        priority: 'medium',
        progress: 50,
        isMilestone: false,
        dependencies: [{ predecessorId: 't_design', type: 'FS', lagDays: 0 }],
        estimatedHours: 24,
        actualHours: 12,
        checklist: [],
        comments: [],
        attachments: [],
      },
      {
        id: 't_gate',
        uid: 4,
        projectId: project.id,
        ownerId: project.ownerId,
        parentId: 't_phase',
        wbsCode: '1.3',
        outlineLevel: 2,
        orderIndex: 3,
        level: 'activity',
        name: 'Release Signoff',
        description: 'Final milestone',
        schedulingMode: 'auto',
        startDate: '2026-01-13',
        endDate: '2026-01-13',
        baselineStartDate: '2026-01-13',
        baselineEndDate: '2026-01-13',
        durationDays: 0,
        constraintType: 'ASAP',
        assigneeName: 'Alice',
        status: 'not_started',
        priority: 'critical',
        progress: 0,
        isMilestone: true,
        dependencies: [{ predecessorId: 't_build', type: 'FS', lagDays: 0 }],
        estimatedHours: 0,
        actualHours: 0,
        checklist: [],
        comments: [],
        attachments: [],
      },
    ];

    const validation = validateProjectForExport(project, tasks, 'mspdi-xml');
    expect(validation.valid).toBe(true);

    const xml = serializeProjectToMspdiXml(project, tasks);
    const reimported = parseMspdiXmlToCanonical(xml, 'proj_reimp', project.ownerId);
    expect(reimported.issues.filter((i) => i.severity === 'error')).toEqual([]);

    const comparison = compareProjectsRoundTrip(tasks, reimported.tasks, 'canonical', 'mspdi-xml');
    expect(comparison.missingInTarget).toEqual([]);
    expect(comparison.extraInTarget).toEqual([]);
    expect(comparison.fieldDiffs).toEqual([]);
    expect(comparison.dependencyMismatchCount).toBe(0);
    expect(comparison.milestoneMatchCount).toBe(1);
    expect(comparison.overallStatus).toBe('exact_match');
  });
});
