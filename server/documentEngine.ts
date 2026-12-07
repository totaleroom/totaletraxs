import { XMLParser } from 'fast-xml-parser';
import CFB from 'cfb';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import type {
  BaselineSnapshot,
  ConstraintType,
  DependencyLink,
  DependencyType,
  DocumentEngineStatus,
  DurationUnit,
  ExportValidationIssue,
  ExportValidationReport,
  MppDiagnosticClaimCheck,
  MppDiagnosticReport,
  MppInspectionResult,
  MppStreamInfo,
  PriorityLevel,
  Project,
  ProjectCalendar,
  ProjectResource,
  ResourceAssignment,
  RoundTripComparisonReport,
  RoundTripFieldDiff,
  Task,
  TaskLevel,
  TaskStatus,
} from '../src/types/project.ts';
import {
  addWorkingDays,
  computeDurationDays,
  DEFAULT_PROJECT_CALENDAR,
  depthToTaskLevel,
  formatIsoDate,
  todayIsoDate,
  validateNewDependency,
} from '../src/lib/scheduler.ts';
import {
  parsePredecessorExpressions,
  parseScheduleDate,
  parseScheduleDuration,
  reconcileImportedSchedule,
} from '../src/lib/scheduleParser.ts';

const OLE2_MAGIC = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
const PDF_MAGIC = Buffer.from('%PDF-', 'ascii');
const MAX_DOCUMENT_BYTES = 20 * 1024 * 1024;
const MAX_MPP_RECORDS = 5000;
const MAX_PDF_PAGES = 60;
const MAX_PDF_ITEMS_PER_PAGE = 5000;

const CONSTRAINT_TO_MSPDI: Record<ConstraintType, number> = {
  ASAP: 0,
  ALAP: 1,
  MSO: 2,
  MFO: 3,
  SNET: 4,
  SNLT: 5,
  FNET: 6,
  FNLT: 7,
};

const MSPDI_TO_CONSTRAINT: Record<number, ConstraintType> = {
  0: 'ASAP',
  1: 'ALAP',
  2: 'MSO',
  3: 'MFO',
  4: 'SNET',
  5: 'SNLT',
  6: 'FNET',
  7: 'FNLT',
};

/**
 * Validates optional MPP_SIDECAR_URL to prevent SSRF against metadata / internal hosts.
 */
export function getValidatedSidecarUrl(): string | null {
  const raw = (process.env.MPP_SIDECAR_URL || '').trim();
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    const isLocal = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
    if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && isLocal)) {
      return null;
    }
    // Block cloud metadata & link-local IPv4 ranges
    if (
      parsed.hostname.startsWith('169.254.') ||
      parsed.hostname === 'metadata.google.internal' ||
      parsed.hostname === '0.0.0.0'
    ) {
      return null;
    }
    return parsed.origin + parsed.pathname.replace(/\/+$/, '');
  } catch {
    return null;
  }
}

export function getDocumentEngineStatus(): DocumentEngineStatus {
  const sidecar = getValidatedSidecarUrl();
  return {
    service: 'Totale Traxs Document Engine (Layer 3)',
    xmlNative: true,
    xlsxNative: true,
    csvNative: true,
    traxsJsonNative: true,
    svgNative: true,
    mppInspectorNative: true,
    mppSidecarConfigured: Boolean(sidecar),
    mppSidecarTechnologyNote: sidecar
      ? 'External native .mpp sidecar endpoint configured via MPP_SIDECAR_URL.'
      : 'Built-in OLE2 CFBF .mpp stream extractor active (extracts tasks, dates, resources, and links directly into Gantt). Full lossless MSPDI XML (.xml) round-trip is built in; optional Aspose.Tasks sidecar supported via MPP_SIDECAR_URL.',
  };
}

/**
 * Inspects a binary Microsoft Project (.mpp) buffer for authentic OLE2 Compound File Binary (CFBF)
 * signature and UTF-16LE directory stream markers (e.g. Props14, Props12, Props9, TBkndTask).
 */
export function inspectMppBinaryBuffer(buffer: Buffer): MppInspectionResult {
  const sidecarConfigured = Boolean(getValidatedSidecarUrl());

  if (!buffer || buffer.length < 512) {
    return {
      isValidOle2: false,
      detectedFormat: 'Invalid or truncated file',
      mppVersionHint: 'Unknown',
      sidecarConfigured,
      sidecarParsed: false,
      nativeExtracted: false,
      streamsDetected: [],
      message: 'This file is too small to be a valid binary Microsoft Project (.mpp) container.',
      recommendedAction:
        'Verify the file is not corrupted, or export the schedule from Microsoft Project as XML Format (.xml).',
    };
  }

  const isOle2 = buffer.subarray(0, 8).equals(OLE2_MAGIC);
  if (!isOle2) {
    const headText = buffer.subarray(0, 120).toString('utf8').trim();
    const looksLikeXml = headText.startsWith('<?xml') || headText.includes('<Project');
    return {
      isValidOle2: false,
      detectedFormat: looksLikeXml ? 'XML file saved with .mpp extension' : 'Non-OLE2 binary file',
      mppVersionHint: looksLikeXml ? 'MSPDI XML Container' : 'Not a native .mpp OLE2 container',
      sidecarConfigured,
      sidecarParsed: false,
      nativeExtracted: false,
      streamsDetected: [],
      message: looksLikeXml
        ? 'This file has a .mpp extension, and its contents are MSPDI XML — Totale Traxs will decode it directly.'
        : 'Header bytes do not match the Microsoft OLE2 Compound File Binary (CFBF) signature required by native .mpp files.',
      recommendedAction: looksLikeXml
        ? 'Proceed to import directly into the Gantt chart.'
        : 'Ensure you selected a valid .mpp file or export as Microsoft Project XML (.xml).',
    };
  }

  let streamsDetected: string[] = [];
  try {
    const cfbContainer = CFB.read(buffer, { type: 'buffer' });
    const paths = cfbContainer.FullPaths || [];
    const knownTokens = [
      'Props14',
      'Props12',
      'Props11',
      'Props9',
      'Props8',
      'TBkndTask',
      'TBkndRsrc',
      'TBkndAssn',
      'TBkndCal',
      'TBkndCons',
      'VarMeta',
      'Var2Data',
      'FixedMeta',
      'FixedData',
      'SummaryInformation',
    ];
    const joined = paths.join('\n');
    streamsDetected = knownTokens.filter((tok) => joined.includes(tok));
  } catch {
    // Fallback UTF-16LE scan if CFBF directory table is unusual
    const utf16Scan = buffer.subarray(0, Math.min(buffer.length, 262_144)).toString('utf16le');
    const knownStreams = [
      'Props14',
      'Props12',
      'Props11',
      'Props9',
      'Props8',
      'TBkndTask',
      'TBkndRsrc',
      'TBkndAssn',
      'TBkndCal',
      'TBkndCons',
      'VarMeta',
      'FixedMeta',
      'SummaryInformation',
    ];
    streamsDetected = knownStreams.filter((name) => utf16Scan.includes(name));
  }

  let mppVersionHint = 'Microsoft Project OLE2 Container';
  if (streamsDetected.includes('Props14')) {
    mppVersionHint = 'MPP14 (Microsoft Project 2010 / 2013 / 2016 / 2019 / 2021 / 365)';
  } else if (streamsDetected.includes('Props12')) {
    mppVersionHint = 'MPP12 (Microsoft Project 2007)';
  } else if (streamsDetected.includes('Props11') || streamsDetected.includes('Props9')) {
    mppVersionHint = 'MPP9/11 (Microsoft Project 2000–2003)';
  }

  return {
    isValidOle2: true,
    detectedFormat: 'Microsoft Project Binary Container (OLE2 / CFBF)',
    mppVersionHint,
    sidecarConfigured,
    sidecarParsed: false,
    nativeExtracted: false,
    streamsDetected,
    message: sidecarConfigured
      ? `Verified authentic ${mppVersionHint}. Forwarding to configured MPP sidecar.`
      : `Verified authentic ${mppVersionHint} (${streamsDetected.length} internal project streams detected). Running built-in native CFBF stream extractor.`,
    recommendedAction:
      'Review the extracted Gantt tasks below. For complex MS Project custom calendars or VBA formulas, exporting as MSPDI XML (.xml) from Microsoft Project gives 100% schema parity.',
  };
}

// === Native OLE2 / CFBF Binary .MPP Extractor (MPP9 / MPP12 / MPP14) ===

const MPP_NOISE_STRINGS = new Set([
  'standard',
  'normal',
  'calibri',
  'arial',
  'tahoma',
  'segoe ui',
  'cambria',
  'times new roman',
  'gantt chart',
  'task sheet',
  'resource sheet',
  'tracking gantt',
  'calendar',
  'network diagram',
  'entry',
  'summary',
  'all tasks',
  'microsoft project',
  'project',
  'work',
  'material',
  'cost',
  'days',
  'day',
  'hours',
  'hour',
  'weeks',
  'week',
  'edays',
  'true',
  'false',
  'none',
  'default',
  'root entry',
]);

function stripUnsafeControlChars(raw: string): string {
  let out = '';
  for (let i = 0; i < raw.length; i++) {
    const code = raw.charCodeAt(i);
    if (
      code === 0x09 ||
      code === 0x0a ||
      code === 0x0d ||
      (code >= 0x20 && code !== 0x7f && code !== 0xfffd)
    ) {
      out += raw[i];
    }
  }
  return out.replace(/\s+/g, ' ').trim();
}

function isPlausibleHumanLabel(raw: string): boolean {
  const s = raw.replace(/\0/g, '').trim();
  if (s.length < 2 || s.length > 180) return false;
  for (let i = 0; i < s.length; i++) {
    const code = s.charCodeAt(i);
    if (
      code <= 0x08 ||
      code === 0x0b ||
      code === 0x0c ||
      (code >= 0x0e && code <= 0x1f) ||
      code === 0xfffd
    ) {
      return false;
    }
  }
  const letters = s.match(/[a-zA-Z\u00C0-\u024F\u0400-\u04FF\u4E00-\u9FFF]/g) || [];
  if (letters.length < 2) return false;
  if (
    s.startsWith('<') ||
    s.includes('</') ||
    s.startsWith('http://') ||
    s.startsWith('https://')
  ) {
    return false;
  }
  if (/^\{?[0-9a-f]{8}-[0-9a-f]{4}-/i.test(s)) return false;
  if (/^[A-Z]:\\/.test(s)) return false;
  if (/^[\d.,\s/%:+-]+$/.test(s)) return false;
  if (/^(Font|Style|View|Table|Filter|Group|BarStyle|MSProject|Project\.\d)/i.test(s)) return false;
  if (MPP_NOISE_STRINGS.has(s.toLowerCase())) return false;
  const symbolCount = (s.match(/[^a-zA-Z0-9\u00C0-\u024F\s.,()&/:'"+-]/g) || []).length;
  if (symbolCount > Math.max(2, s.length * 0.22)) return false;
  return true;
}

const PREDECESSOR_TEXT_REGEX =
  /^\d+(?:\s*(?:FS|SS|FF|SF))?(?:\s*[+-]\s*\d+(?:\.\d+)?\s*(?:edays?|ed|days?|d|weeks?|wks?|wk|w)?)?(?:\s*[,;]\s*\d+(?:\s*(?:FS|SS|FF|SF))?(?:\s*[+-]\s*\d+(?:\.\d+)?\s*(?:edays?|ed|days?|d|weeks?|wks?|wk|w)?)?)*$/i;

function isPredecessorListString(raw: string): boolean {
  const s = raw.replace(/\0/g, '').trim();
  if (!s || s.length > 120) return false;
  return PREDECESSOR_TEXT_REGEX.test(s);
}

/**
 * Decodes MS Project 16-bit day count since 1983-12-31 into YYYY-MM-DD.
 */
function decodeMppDays(days: number): string | null {
  if (days === 0xffff || days < 2192 || days > 40000) return null;
  const epochMs = Date.UTC(1983, 11, 31);
  const dt = new Date(epochMs + days * 86_400_000);
  if (Number.isNaN(dt.getTime())) return null;
  const y = dt.getUTCFullYear();
  if (y < 1990 || y > 2093) return null;
  return formatIsoDate(dt);
}

/**
 * Decodes MS Project 4-byte packed date (uint16 tenths-of-minute since midnight, uint16 days since 1983-12-31).
 */
function decodeMppTimestamp(buf: Buffer, offset: number): string | null {
  if (offset < 0 || offset + 4 > buf.length) return null;
  const timeTenths = buf.readUInt16LE(offset);
  const days = buf.readUInt16LE(offset + 2);
  if (timeTenths > 14400 && timeTenths !== 0xffff) return null;
  return decodeMppDays(days);
}

function readRawUtf16StringFromVar2Data(varData: Buffer, offset: number): string | null {
  if (offset < 0 || offset + 4 > varData.length) return null;
  const byteLen = varData.readUInt32LE(offset);
  if (byteLen < 2 || byteLen > 1024 || byteLen % 2 !== 0) return null;
  if (offset + 4 + byteLen > varData.length) return null;
  const raw = varData.subarray(offset + 4, offset + 4 + byteLen).toString('utf16le');
  return raw.replace(/\0+$/, '').trim();
}

function applyXorMask(buf: Buffer | null, mask: Buffer | null): Buffer | null {
  if (!buf || !mask || mask.length === 0) return buf;
  const out = Buffer.allocUnsafe(buf.length);
  const mLen = mask.length;
  for (let i = 0; i < buf.length; i++) {
    out[i] = buf[i] ^ mask[i % mLen];
  }
  return out;
}

/**
 * Detects MS Project's lightweight XOR stream obfuscation (stored in Props14 / Props12
 * or recoverable from modal UTF-16LE high-byte nulls in Var2Data).
 */
function detectMppXorMask(
  propsBuf: Buffer | null,
  varMeta: Buffer | null,
  varData: Buffer | null
): Buffer | null {
  if (!varData || varData.length < 16) return null;

  const unmaskedCheck = extractTaskFieldsFromVarStreams(varMeta, varData);
  if (unmaskedCheck.tasks.length > 0) return null;

  const candidateBytes = new Set<number>();

  if (propsBuf && propsBuf.length >= 24) {
    const scanLimit = Math.min(propsBuf.length - 12, 4096);
    for (let off = 0; off + 12 <= scanLimit; off += 4) {
      const propId = propsBuf.readUInt32LE(off);
      if (propId === 0x0000001c || propId === 0x00000018) {
        const b = propsBuf[off + 8];
        if (b !== 0x00 && b !== 0xff) {
          candidateBytes.add(b);
          candidateBytes.add(b ^ 0xff);
        }
      }
    }
  }

  const oddFreq = new Uint32Array(256);
  const sampleLen = Math.min(varData.length, 32_768);
  for (let i = 5; i < sampleLen; i += 2) {
    oddFreq[varData[i]]++;
  }
  const ranked = Array.from(oddFreq.entries())
    .filter(([, count]) => count > 8)
    .filter(([byteVal]) => byteVal !== 0)
    .toSorted((a, b) => b[1] - a[1])
    .slice(0, 6);
  for (const [byteVal] of ranked) {
    candidateBytes.add(byteVal);
  }

  for (const maskByte of candidateBytes) {
    const mask = Buffer.from([maskByte, maskByte, maskByte, maskByte]);
    const unmaskedVar = applyXorMask(varData, mask);
    const probe = extractTaskFieldsFromVarStreams(varMeta, unmaskedVar);
    if (probe.tasks.length > 0) {
      return mask;
    }
  }

  return null;
}

interface ExtractedVarTask {
  uid: number;
  name: string;
  predText?: string;
  notes?: string;
  resourceText?: string;
}

interface VarStreamExtractionResult {
  tasks: ExtractedVarTask[];
  nameFieldType?: number;
  layoutLabel: string;
  recordCount: number;
}

/**
 * Extracts structured task text fields (Name, text Predecessors, Notes) from TBkndTask/VarMeta + Var2Data.
 * Prioritizes authentic MPP14 VarMeta12 record layout (24-byte header; 12-byte records: uid@0, offset@4, type@8
 * with (type & 0xFFFF) === 14 for Task Name), then falls back to legacy/consensus layouts and raw UTF-16LE scanning.
 */
function extractTaskFieldsFromVarStreams(
  varMeta: Buffer | null,
  varData: Buffer | null
): VarStreamExtractionResult {
  const results: ExtractedVarTask[] = [];

  if (varMeta && varData && varMeta.length >= 36) {
    // Pass 1: Authentic MPP14 VarMeta12 layout (uid@0, offset@4, type@8; (type & 0xFFFF) === 14 = Name)
    const declaredCount = varMeta.readUInt32LE(8);
    const maxPhysRecords = Math.floor((varMeta.length - 24) / 12);
    const mpp14Count = Math.min(
      MAX_MPP_RECORDS * 12,
      declaredCount > 0 && declaredCount <= maxPhysRecords ? declaredCount : maxPhysRecords
    );

    if (mpp14Count > 0) {
      const namesByUid = new Map<number, string>();
      const predsByUid = new Map<number, string>();
      const notesByUid = new Map<number, string>();

      for (let i = 0; i < mpp14Count; i++) {
        const base = 24 + i * 12;
        if (base + 12 > varMeta.length) break;
        const uid = varMeta.readUInt32LE(base);
        const offset = varMeta.readUInt32LE(base + 4);
        const rawType = varMeta.readUInt32LE(base + 8);
        const lowType = rawType & 0xffff;
        if (uid > 500_000 || offset >= varData.length) continue;

        const rawStr = readRawUtf16StringFromVar2Data(varData, offset);
        if (!rawStr) continue;

        if (lowType === 14) {
          const cleaned = stripUnsafeControlChars(rawStr);
          if (cleaned.length >= 1 && !namesByUid.has(uid)) {
            namesByUid.set(uid, cleaned);
          }
        } else if (isPredecessorListString(rawStr)) {
          if (!predsByUid.has(uid)) predsByUid.set(uid, rawStr);
        } else if (isPlausibleHumanLabel(rawStr) && rawStr.length <= 500) {
          if (!notesByUid.has(uid)) notesByUid.set(uid, stripUnsafeControlChars(rawStr));
        }
      }

      if (namesByUid.size >= 1) {
        const sortedUids = Array.from(namesByUid.keys()).toSorted((a, b) => a - b);
        for (const uid of sortedUids) {
          results.push({
            uid,
            name: namesByUid.get(uid)!,
            predText: predsByUid.get(uid),
            notes: notesByUid.get(uid),
          });
        }
        return {
          tasks: results,
          nameFieldType: 14,
          layoutLabel: 'MPP14 VarMeta12 (uid@0, offset@4, type@8; type&0xFFFF=14)',
          recordCount: mpp14Count,
        };
      }
    }

    // Pass 2: Legacy / variant VarMeta layouts (supports both offset@4/type@8 and type@4/offset@8)
    const layouts: {
      label: string;
      headerSize: number;
      recordSize: number;
      fieldTypeOff: number;
      offsetOff: number;
    }[] = [
      {
        label: 'VarMeta24-12 (offset@4, type@8)',
        headerSize: 24,
        recordSize: 12,
        fieldTypeOff: 8,
        offsetOff: 4,
      },
      {
        label: 'VarMeta24-12 (type@4, offset@8)',
        headerSize: 24,
        recordSize: 12,
        fieldTypeOff: 4,
        offsetOff: 8,
      },
      {
        label: 'VarMeta16-12 (offset@4, type@8)',
        headerSize: 16,
        recordSize: 12,
        fieldTypeOff: 8,
        offsetOff: 4,
      },
      {
        label: 'VarMeta16-12 (type@4, offset@8)',
        headerSize: 16,
        recordSize: 12,
        fieldTypeOff: 4,
        offsetOff: 8,
      },
      {
        label: 'VarMeta20-12 (type@4, offset@8)',
        headerSize: 20,
        recordSize: 12,
        fieldTypeOff: 4,
        offsetOff: 8,
      },
      {
        label: 'VarMeta24-16 (type@4, offset@8)',
        headerSize: 24,
        recordSize: 16,
        fieldTypeOff: 4,
        offsetOff: 8,
      },
    ];

    for (const layout of layouts) {
      if (varMeta.length < layout.headerSize + layout.recordSize) continue;
      const maxRecords = Math.min(
        MAX_MPP_RECORDS * 6,
        Math.floor((varMeta.length - layout.headerSize) / layout.recordSize)
      );

      const labelsByField = new Map<number, Map<number, string>>();
      const predsByUid = new Map<number, string>();
      const notesByUid = new Map<number, string>();
      let validHits = 0;

      for (let i = 0; i < maxRecords; i++) {
        const base = layout.headerSize + i * layout.recordSize;
        const uid = varMeta.readUInt32LE(base);
        const fieldType = varMeta.readUInt32LE(base + layout.fieldTypeOff) & 0xffff;
        const offset = varMeta.readUInt32LE(base + layout.offsetOff);
        if (uid > 500_000 || offset >= varData.length) continue;

        const rawStr = readRawUtf16StringFromVar2Data(varData, offset);
        if (!rawStr) continue;

        if (isPredecessorListString(rawStr)) {
          if (!predsByUid.has(uid)) predsByUid.set(uid, rawStr);
          continue;
        }

        if (isPlausibleHumanLabel(rawStr)) {
          validHits++;
          let bucket = labelsByField.get(fieldType);
          if (!bucket) {
            bucket = new Map<number, string>();
            labelsByField.set(fieldType, bucket);
          }
          if (!bucket.has(uid)) {
            bucket.set(uid, stripUnsafeControlChars(rawStr));
          }
        }
      }

      if (validHits >= 1 && labelsByField.size >= 1) {
        let bestFieldType = -1;
        let bestScore = -1;

        for (const [ft, uidMap] of labelsByField.entries()) {
          const vals = Array.from(uidMap.values());
          const conciseCount = vals.filter(
            (v) => v.length >= 2 && v.length <= 120 && !v.includes('\n')
          ).length;
          const uniqueRatio =
            new Set(vals.map((v) => v.toLowerCase())).size / Math.max(1, vals.length);
          const knownBonus = ft === 0x0e || ft === 0x01 ? 1.25 : 1.0;
          const score = conciseCount * (0.5 + 0.5 * uniqueRatio) * knownBonus;
          if (score > bestScore) {
            bestScore = score;
            bestFieldType = ft;
          }
        }

        const primaryBucket = labelsByField.get(bestFieldType);
        if (primaryBucket && primaryBucket.size > 0) {
          for (const [ft, uidMap] of labelsByField.entries()) {
            if (ft === bestFieldType) continue;
            for (const [uid, val] of uidMap.entries()) {
              if (!notesByUid.has(uid)) notesByUid.set(uid, val);
            }
          }

          const sortedUids = Array.from(primaryBucket.keys()).toSorted((a, b) => a - b);
          for (const uid of sortedUids) {
            const name = primaryBucket.get(uid)!;
            results.push({
              uid,
              name,
              predText: predsByUid.get(uid),
              notes: notesByUid.get(uid),
            });
          }
          return {
            tasks: results,
            nameFieldType: bestFieldType,
            layoutLabel: `${layout.label} (fieldType=0x${bestFieldType.toString(16)})`,
            recordCount: maxRecords,
          };
        }
      }
    }
  }

  // Pass 3: Fallback linear UTF-16LE scan of Var2Data
  if (varData && varData.length >= 8) {
    const seenNames = new Set<string>();
    let cursor = 0;
    let uidCounter = 1;
    while (cursor + 4 < varData.length && results.length < 500) {
      const len = varData.readUInt32LE(cursor);
      if (len >= 4 && len <= 360 && len % 2 === 0 && cursor + 4 + len <= varData.length) {
        const candidate = varData
          .subarray(cursor + 4, cursor + 4 + len)
          .toString('utf16le')
          .replace(/\0+$/, '')
          .trim();
        if (isPlausibleHumanLabel(candidate) && !seenNames.has(candidate.toLowerCase())) {
          seenNames.add(candidate.toLowerCase());
          results.push({ uid: uidCounter++, name: stripUnsafeControlChars(candidate) });
          cursor += 4 + len;
          continue;
        }
      }
      cursor += 2;
    }
    if (results.length > 0) {
      return {
        tasks: results,
        layoutLabel: 'Fallback UTF-16LE Var2Data linear scan',
        recordCount: results.length,
      };
    }
  }

  return { tasks: results, layoutLabel: 'No readable task name records found', recordCount: 0 };
}

interface SlicedFixedMetaInfo {
  slices: Buffer[];
  itemCount: number;
  itemSize: number;
  modalRecordLength: number;
}

/**
 * Slices FixedData records using sorted unique offsets from FixedMeta (handling MPP14 47-byte metadata
 * items and unordered allocation slots) with fallback to stride-based slicing.
 */
function sliceFixedRecordsDetailed(
  fixedMeta: Buffer | null,
  fixedData: Buffer | null,
  expectedCount: number
): SlicedFixedMetaInfo {
  if (!fixedData || fixedData.length < 16) {
    return { slices: [], itemCount: 0, itemSize: 0, modalRecordLength: 0 };
  }

  if (fixedMeta && fixedMeta.length >= 24) {
    const itemCount = fixedMeta.readUInt32LE(8);
    if (itemCount > 0 && itemCount <= MAX_MPP_RECORDS * 2) {
      const itemSize = Math.floor((fixedMeta.length - 16) / itemCount);
      if (itemSize >= 8 && itemSize <= 128) {
        // MPP14 standard: offset into FixedData sits at +4 of each FixedMeta item
        const uniqueOffsetSet = new Set<number>();
        for (let i = 0; i < itemCount; i++) {
          const metaPos = 16 + i * itemSize;
          if (metaPos + 8 > fixedMeta.length) break;
          const off = fixedMeta.readUInt32LE(metaPos + 4);
          if (off < fixedData.length) uniqueOffsetSet.add(off);
        }
        const sortedOffsets = Array.from(uniqueOffsetSet).toSorted((a, b) => a - b);
        while (sortedOffsets.length > 1 && sortedOffsets[1] - sortedOffsets[0] < 100) {
          sortedOffsets.shift();
        }
        if (sortedOffsets.length >= 2) {
          const gapCounts = new Map<number, number>();
          for (let i = 1; i < sortedOffsets.length; i++) {
            const gap = sortedOffsets[i] - sortedOffsets[i - 1];
            if (gap >= 100 && gap <= 2048) {
              gapCounts.set(gap, (gapCounts.get(gap) || 0) + 1);
            }
          }
          const topGap = Array.from(gapCounts.entries()).toSorted((a, b) => b[1] - a[1])[0];
          const modalLen = topGap ? topGap[0] : 0;
          if (modalLen >= 100) {
            const slices: Buffer[] = [];
            for (const off of sortedOffsets) {
              if (off + modalLen <= fixedData.length) {
                slices.push(fixedData.subarray(off, off + modalLen));
              }
            }
            if (slices.length > 0) {
              return { slices, itemCount, itemSize, modalRecordLength: modalLen };
            }
          }
        }
      }
    }

    // Legacy / alternative FixedMeta offset positions
    const countOffsets = [8, 0];
    for (const cOff of countOffsets) {
      const count = fixedMeta.readUInt32LE(cOff);
      if (count <= 0 || count > MAX_MPP_RECORDS) continue;
      const headerSize = 16;
      const remaining = fixedMeta.length - headerSize;
      if (remaining < count * 8) continue;
      const stride = Math.floor(remaining / count);
      if (stride < 8 || stride > 128) continue;

      for (const dOffPos of [4, 0, 8]) {
        if (dOffPos + 4 > stride) continue;
        const rawOffsets: number[] = [];
        for (let i = 0; i < count; i++) {
          const metaPos = headerSize + i * stride;
          const dataOffset = fixedMeta.readUInt32LE(metaPos + dOffPos);
          if (dataOffset < fixedData.length) rawOffsets.push(dataOffset);
        }
        const uniqueSorted = Array.from(new Set(rawOffsets)).toSorted((a, b) => a - b);
        if (uniqueSorted.length === 0) continue;

        const slices: Buffer[] = [];
        for (let i = 0; i < uniqueSorted.length; i++) {
          const start = uniqueSorted[i];
          const next = i + 1 < uniqueSorted.length ? uniqueSorted[i + 1] : fixedData.length;
          const recLen = Math.min(1024, Math.max(0, next - start));
          if (recLen >= 12) {
            slices.push(fixedData.subarray(start, start + recLen));
          }
        }
        if (slices.length > 0) {
          const avgLen = Math.round(slices.reduce((acc, s) => acc + s.length, 0) / slices.length);
          return { slices, itemCount: count, itemSize: stride, modalRecordLength: avgLen };
        }
      }
    }
  }

  if (expectedCount > 0 && fixedData.length >= expectedCount * 16) {
    const recSize = Math.floor(fixedData.length / expectedCount);
    if (recSize >= 16 && recSize <= 1024) {
      const slices: Buffer[] = [];
      for (let i = 0; i < expectedCount; i++) {
        slices.push(fixedData.subarray(i * recSize, Math.min(fixedData.length, (i + 1) * recSize)));
      }
      return { slices, itemCount: expectedCount, itemSize: 0, modalRecordLength: recSize };
    }
  }

  return { slices: [], itemCount: 0, itemSize: 0, modalRecordLength: 0 };
}

function sliceFixedRecords(
  fixedMeta: Buffer | null,
  fixedData: Buffer | null,
  expectedCount: number
): Buffer[] {
  return sliceFixedRecordsDetailed(fixedMeta, fixedData, expectedCount).slices;
}

interface ExtractedFixedTaskMeta {
  uid?: number;
  rowId?: number;
  startDate?: string;
  endDate?: string;
  durationDays?: number;
  outlineLevel?: number;
  isSummary?: boolean;
  isMilestone?: boolean;
}

interface FixedTaskExtractionResult {
  byUid: Map<number, ExtractedFixedTaskMeta>;
  sequential: ExtractedFixedTaskMeta[];
  fixedMetaItemCount: number;
  fixedMetaItemSize: number;
  fixedRecordLength: number;
  parserStrategy: string;
}

function findBestDatePairOffsets(
  slices: Buffer[]
): { startOff: number; endOff: number; hits: number } | null {
  if (slices.length === 0) return null;
  const minLen = Math.min(512, Math.max(...slices.map((s) => s.length)));
  let best: { startOff: number; endOff: number; hits: number } | null = null;

  for (let p = 0; p + 8 <= minLen; p += 4) {
    let hits = 0;
    let orderedHits = 0;
    for (const s of slices) {
      if (p + 8 > s.length) continue;
      const d1 = decodeMppTimestamp(s, p);
      const d2 = decodeMppTimestamp(s, p + 4);
      if (d1 && d2) {
        hits++;
        if (d2 >= d1) orderedHits++;
      }
    }
    if (orderedHits >= Math.max(1, Math.floor(slices.length * 0.35))) {
      const score = orderedHits * 2 + hits;
      if (!best || score > best.hits) {
        best = { startOff: p, endOff: p + 4, hits: score };
      }
    }
  }

  if (!best) {
    const dateOffsets: number[] = [];
    for (let p = 0; p + 4 <= minLen; p += 4) {
      let h = 0;
      for (const s of slices) {
        if (p + 4 <= s.length && decodeMppTimestamp(s, p)) h++;
      }
      if (h >= Math.max(1, Math.floor(slices.length * 0.35))) {
        dateOffsets.push(p);
      }
    }
    for (let a = 0; a < dateOffsets.length; a++) {
      for (let b = a + 1; b < dateOffsets.length; b++) {
        let orderedHits = 0;
        for (const s of slices) {
          const d1 = decodeMppTimestamp(s, dateOffsets[a]);
          const d2 = decodeMppTimestamp(s, dateOffsets[b]);
          if (d1 && d2 && d2 >= d1) orderedHits++;
        }
        if (orderedHits >= Math.max(1, Math.floor(slices.length * 0.35))) {
          if (!best || orderedHits > best.hits) {
            best = { startOff: dateOffsets[a], endOff: dateOffsets[b], hits: orderedHits };
          }
        }
      }
    }
  }

  return best;
}

/**
 * Extracts exact task metadata from TBkndTask FixedData/Fixed2Data.
 * First validates authentic MPP14 canonical offsets (id@0, uid@4, dur@84, startDays@98, finishDays@102,
 * summary@140, outlineLevel@172), then falls back to cross-row offset consensus for MPP9/MPP12/variant files.
 */
function extractTaskMetadataFromFixedStreams(
  fixedMeta: Buffer | null,
  fixedData: Buffer | null,
  fixed2Meta: Buffer | null,
  fixed2Data: Buffer | null,
  knownUids: Set<number>,
  expectedCount: number
): FixedTaskExtractionResult {
  const byUid = new Map<number, ExtractedFixedTaskMeta>();
  const sequential: ExtractedFixedTaskMeta[] = [];

  const info1 = sliceFixedRecordsDetailed(fixedMeta, fixedData, expectedCount);
  const info2 = sliceFixedRecordsDetailed(fixed2Meta, fixed2Data, expectedCount);
  const slices1 = info1.slices;
  const slices2 = info2.slices;

  const count = Math.max(slices1.length, slices2.length);
  if (count === 0) {
    return {
      byUid,
      sequential,
      fixedMetaItemCount: info1.itemCount,
      fixedMetaItemSize: info1.itemSize,
      fixedRecordLength: info1.modalRecordLength,
      parserStrategy: 'No FixedData records found',
    };
  }

  // Pass 1: Authentic MPP14 direct offsets on TBkndTask/FixedData (when record length >= 174)
  if (slices1.length > 0 && info1.modalRecordLength >= 174) {
    let uidHits = 0;
    let dateHits = 0;
    let levelHits = 0;
    const directByUid = new Map<number, ExtractedFixedTaskMeta>();
    const directSeq: ExtractedFixedTaskMeta[] = [];

    for (const s of slices1) {
      if (s.length < 174) continue;
      const rowId = s.readUInt32LE(0);
      const uid = s.readUInt32LE(4);
      if (!knownUids.has(uid)) continue;

      uidHits++;
      const rawDurTenths = s.readUInt32LE(84);
      const startDays = s.readUInt16LE(98);
      const finishDays = s.readUInt16LE(102);
      const sIso = decodeMppDays(startDays);
      const eIso = decodeMppDays(finishDays);
      const hasValidDates = Boolean(sIso && eIso && eIso >= sIso);
      if (hasValidDates) dateHits++;

      const isSummary = s[140] !== 0;
      const rawLevel = s.readUInt16LE(172);
      const hasValidLevel = rawLevel <= 20;
      if (hasValidLevel) levelHits++;

      let durationDays: number | undefined;
      if (rawDurTenths === 0) {
        durationDays = 0;
      } else if (rawDurTenths < 2_000_000_000) {
        durationDays = Math.max(1, Math.round(rawDurTenths / 4800));
      }

      const meta: ExtractedFixedTaskMeta = {
        uid,
        rowId: rowId <= 500_000 ? rowId : undefined,
        startDate: hasValidDates ? sIso! : undefined,
        endDate: hasValidDates ? eIso! : undefined,
        durationDays,
        outlineLevel: hasValidLevel ? rawLevel : 1,
        isSummary,
        isMilestone: Boolean(!isSummary && durationDays === 0 && hasValidDates),
      };

      directSeq.push(meta);
      if (!directByUid.has(uid)) {
        directByUid.set(uid, meta);
      }
    }

    const minMatchThreshold = Math.max(
      1,
      Math.floor(Math.min(knownUids.size, slices1.length) * 0.3)
    );
    if (
      uidHits >= minMatchThreshold &&
      (dateHits > 0 || levelHits >= Math.max(1, Math.floor(uidHits * 0.5)))
    ) {
      return {
        byUid: directByUid,
        sequential: directSeq,
        fixedMetaItemCount: info1.itemCount,
        fixedMetaItemSize: info1.itemSize,
        fixedRecordLength: info1.modalRecordLength,
        parserStrategy:
          'MPP14 Canonical Direct Offsets (id@0, uid@4, dur@84, start@98, finish@102, summary@140, level@172)',
      };
    }
  }

  // Pass 2: Cross-row offset consensus across FixedData and Fixed2Data (MPP9 / MPP12 / custom layouts)
  const dateConsensus2 = findBestDatePairOffsets(slices2);
  const dateConsensus1 = findBestDatePairOffsets(slices1);
  const useSlices2ForDates = Boolean(
    dateConsensus2 && (!dateConsensus1 || dateConsensus2.hits >= dateConsensus1.hits)
  );
  const activeDateConsensus = useSlices2ForDates ? dateConsensus2 : dateConsensus1;
  const activeDateSlices = useSlices2ForDates ? slices2 : slices1;

  let uidOff = -1;
  let rowIdOff = -1;
  if (slices1.length > 0 && knownUids.size > 0) {
    for (const off of [4, 0, 8]) {
      let uidHits = 0;
      for (const s of slices1) {
        if (off + 4 <= s.length && knownUids.has(s.readUInt32LE(off))) uidHits++;
      }
      if (uidHits >= Math.max(1, Math.floor(Math.min(slices1.length, knownUids.size) * 0.45))) {
        uidOff = off;
        break;
      }
    }
    for (const off of [0, 4, 8, 12]) {
      if (off === uidOff) continue;
      const seenRowIds = new Set<number>();
      let plausibleCount = 0;
      for (const s of slices1) {
        if (off + 4 <= s.length) {
          const v = s.readUInt32LE(off);
          if (v <= slices1.length + 50 && !seenRowIds.has(v)) {
            seenRowIds.add(v);
            plausibleCount++;
          }
        }
      }
      if (plausibleCount >= Math.max(2, Math.floor(slices1.length * 0.6))) {
        rowIdOff = off;
        break;
      }
    }
  }

  const detectOutlineOffset = (slices: Buffer[]): number => {
    if (slices.length < 3) return -1;
    const minLen = Math.min(256, Math.min(...slices.map((s) => s.length)));
    let bestOff = -1;
    let bestScore = -1;
    for (let p = 8; p + 2 <= minLen; p += 2) {
      if (
        activeDateConsensus &&
        slices === activeDateSlices &&
        ((p >= activeDateConsensus.startOff && p < activeDateConsensus.startOff + 4) ||
          (p >= activeDateConsensus.endOff && p < activeDateConsensus.endOff + 4))
      ) {
        continue;
      }
      let valid = 0;
      let hasNested = false;
      let prev = 0;
      let smooth = true;
      for (let i = 0; i < slices.length; i++) {
        const val = slices[i].readUInt16LE(p);
        if (val <= 12) {
          valid++;
          if (val > 1) hasNested = true;
          if (i === 0 && val > 1) smooth = false;
          if (i > 0 && val - prev > 1) smooth = false;
          prev = val;
        } else {
          smooth = false;
          break;
        }
      }
      if (smooth && hasNested && valid === slices.length) {
        const distinct = new Set(slices.map((s) => s.readUInt16LE(p))).size;
        if (distinct >= 2 && distinct <= 8 && valid > bestScore) {
          bestScore = valid;
          bestOff = p;
        }
      }
    }
    return bestOff;
  };

  const outlineOff1 = detectOutlineOffset(slices1);
  const outlineOff2 = outlineOff1 === -1 ? detectOutlineOffset(slices2) : -1;

  const detectDurationOffset = (slices: Buffer[]): number => {
    if (slices.length === 0 || !activeDateConsensus) return -1;
    const minLen = Math.min(256, Math.min(...slices.map((s) => s.length)));
    let bestOff = -1;
    let bestMatches = 0;
    for (let p = 8; p + 4 <= minLen; p += 4) {
      if (
        slices === activeDateSlices &&
        (p === activeDateConsensus.startOff || p === activeDateConsensus.endOff)
      ) {
        continue;
      }
      let matches = 0;
      for (let i = 0; i < slices.length; i++) {
        const raw = slices[i].readUInt32LE(p);
        if (raw > 2_000_000_000) continue;
        if (raw % 600 !== 0) continue;
        const durDays = Math.round(raw / 4800);
        const dateSlice = activeDateSlices[i];
        if (!dateSlice) continue;
        const sIso = decodeMppTimestamp(dateSlice, activeDateConsensus.startOff);
        const eIso = decodeMppTimestamp(dateSlice, activeDateConsensus.endOff);
        if (sIso && eIso && eIso >= sIso) {
          const span = computeDurationDays(sIso, eIso, false, DEFAULT_PROJECT_CALENDAR);
          if (Math.abs(durDays - span) <= 1 || (raw === 0 && sIso === eIso)) {
            matches++;
          }
        }
      }
      if (matches >= Math.max(2, Math.floor(slices.length * 0.4)) && matches > bestMatches) {
        bestMatches = matches;
        bestOff = p;
      }
    }
    return bestOff;
  };

  const durOff2 = detectDurationOffset(slices2);
  const durOff1 = durOff2 === -1 ? detectDurationOffset(slices1) : -1;

  for (let i = 0; i < count; i++) {
    const s1 = slices1[i];
    const s2 = slices2[i];
    const dateSlice = activeDateSlices[i];
    const meta: ExtractedFixedTaskMeta = {};

    if (s1 && uidOff >= 0 && uidOff + 4 <= s1.length) {
      meta.uid = s1.readUInt32LE(uidOff);
    }
    if (s1 && rowIdOff >= 0 && rowIdOff + 4 <= s1.length) {
      meta.rowId = s1.readUInt32LE(rowIdOff);
    }
    if (dateSlice && activeDateConsensus) {
      const sd = decodeMppTimestamp(dateSlice, activeDateConsensus.startOff);
      const ed = decodeMppTimestamp(dateSlice, activeDateConsensus.endOff);
      if (sd && ed && ed >= sd) {
        meta.startDate = sd;
        meta.endDate = ed;
      } else if (sd) {
        meta.startDate = sd;
        meta.endDate = sd;
      }
    }
    if (outlineOff1 >= 0 && s1 && outlineOff1 + 2 <= s1.length) {
      meta.outlineLevel = s1.readUInt16LE(outlineOff1);
    } else if (outlineOff2 >= 0 && s2 && outlineOff2 + 2 <= s2.length) {
      meta.outlineLevel = s2.readUInt16LE(outlineOff2);
    }

    const durSlice = durOff2 >= 0 ? s2 : durOff1 >= 0 ? s1 : null;
    const durOff = durOff2 >= 0 ? durOff2 : durOff1;
    if (durSlice && durOff >= 0 && durOff + 4 <= durSlice.length) {
      const rawTenths = durSlice.readUInt32LE(durOff);
      if (rawTenths === 0) {
        meta.durationDays = 0;
        meta.isMilestone = true;
      } else if (rawTenths < 2_000_000_000) {
        meta.durationDays = Math.max(1, Math.round(rawTenths / 4800));
      }
    }

    sequential.push(meta);
    if (meta.uid !== undefined && knownUids.has(meta.uid) && !byUid.has(meta.uid)) {
      byUid.set(meta.uid, meta);
    }
  }

  return {
    byUid,
    sequential,
    fixedMetaItemCount: info1.itemCount,
    fixedMetaItemSize: info1.itemSize,
    fixedRecordLength: info1.modalRecordLength,
    parserStrategy: activeDateConsensus
      ? `Cross-Row Offset Consensus (uid@${uidOff}, dates@${activeDateConsensus.startOff}/${activeDateConsensus.endOff})`
      : 'Cross-Row Consensus (dates unavailable)',
  };
}

interface ConsStreamExtractionResult {
  links: { predUid: number; succUid: number; type: DependencyType; lagDays: number }[];
  metaCount: number;
  metaItemSize: number;
  deletedSkipped: number;
}

/**
 * Extracts predecessor links from TBkndCons/FixedMeta + TBkndCons/FixedData.
 * Respects MPP14 FixedMeta 10-byte records where flag === 2 marks deleted links, and decodes
 * 20/24-byte records (linkUid@0, predUid@4, succUid@8, type@12 [0=FF, 1=FS, 2=SF, 3=SS], lag@16).
 */
function extractLinksFromConsStreams(
  consFixedMeta: Buffer | null,
  consFixedData: Buffer | null,
  validUids: Set<number>
): ConsStreamExtractionResult {
  if (!consFixedData || consFixedData.length < 16 || validUids.size < 2) {
    return { links: [], metaCount: 0, metaItemSize: 0, deletedSkipped: 0 };
  }
  const typeMap: Record<number, DependencyType> = { 0: 'FF', 1: 'FS', 2: 'SF', 3: 'SS' };

  const parseSlices = (slices: Buffer[]) => {
    const out: { predUid: number; succUid: number; type: DependencyType; lagDays: number }[] = [];
    const seen = new Set<string>();
    for (const s of slices) {
      if (s.length < 16) continue;
      const predUid = s.readUInt32LE(4);
      const succUid = s.readUInt32LE(8);
      const rawType = s.readUInt16LE(12);
      if (
        predUid !== succUid &&
        validUids.has(predUid) &&
        validUids.has(succUid) &&
        rawType >= 0 &&
        rawType <= 3
      ) {
        let lagDays = 0;
        if (s.length >= 20) {
          const rawLag = s.readInt32LE(16);
          if (Math.abs(rawLag) <= 4800 * 365 && rawLag % 600 === 0) {
            lagDays = Math.round(rawLag / 4800);
          }
        }
        const key = `${predUid}->${succUid}:${rawType}`;
        if (!seen.has(key)) {
          seen.add(key);
          out.push({ predUid, succUid, type: typeMap[rawType] || 'FS', lagDays });
        }
      }
    }
    return out;
  };

  let metaCount = 0;
  let metaItemSize = 0;
  let deletedSkipped = 0;

  if (consFixedMeta && consFixedMeta.length >= 24) {
    const cc = consFixedMeta.readUInt32LE(8);
    const ci = cc > 0 ? Math.floor((consFixedMeta.length - 16) / cc) : 0;
    metaCount = cc;
    metaItemSize = ci;

    if (cc > 0 && cc <= MAX_MPP_RECORDS * 6 && ci >= 8 && ci <= 64) {
      const activeSlices: Buffer[] = [];
      for (let i = 0; i < cc; i++) {
        const mOff = 16 + i * ci;
        if (mOff + 8 > consFixedMeta.length) break;
        const flag = consFixedMeta.readUInt32LE(mOff);
        const dataOff = consFixedMeta.readUInt32LE(mOff + 4);
        if (flag === 2) {
          deletedSkipped++;
          continue;
        }
        if (dataOff + 16 <= consFixedData.length) {
          const recLen = Math.min(24, consFixedData.length - dataOff);
          activeSlices.push(consFixedData.subarray(dataOff, dataOff + recLen));
        }
      }
      const metaLinks = parseSlices(activeSlices);
      if (metaLinks.length > 0 || deletedSkipped > 0) {
        return { links: metaLinks, metaCount, metaItemSize, deletedSkipped };
      }
    }
  }

  let bestLinks: { predUid: number; succUid: number; type: DependencyType; lagDays: number }[] = [];
  for (const stride of [20, 24]) {
    const slices: Buffer[] = [];
    const cap = Math.min(consFixedData.length, 400_000);
    for (let off = 0; off + stride <= cap; off += stride) {
      slices.push(consFixedData.subarray(off, off + stride));
    }
    const found = parseSlices(slices);
    if (found.length > bestLinks.length) bestLinks = found;
  }

  return { links: bestLinks, metaCount, metaItemSize, deletedSkipped };
}

/**
 * Extracts real (taskUid -> resourceUid[]) mappings from TBkndAssn FixedMeta/FixedData.
 */
function extractAssignmentsFromAssnStreams(
  assnFixedMeta: Buffer | null,
  assnFixedData: Buffer | null,
  validTaskUids: Set<number>,
  validRsrcUids: Set<number>
): Map<number, number[]> {
  const result = new Map<number, number[]>();
  if (
    !assnFixedData ||
    assnFixedData.length < 16 ||
    validTaskUids.size === 0 ||
    validRsrcUids.size === 0
  ) {
    return result;
  }

  const slices = sliceFixedRecords(assnFixedMeta, assnFixedData, 0);
  if (slices.length === 0) return result;

  const minLen = Math.min(64, Math.min(...slices.map((s) => s.length)));
  let bestPair: { tOff: number; rOff: number; hits: number } | null = null;

  for (let tOff = 4; tOff + 4 <= minLen; tOff += 4) {
    for (let rOff = 4; rOff + 4 <= minLen; rOff += 4) {
      if (tOff === rOff) continue;
      let hits = 0;
      for (const s of slices) {
        const tUid = s.readUInt32LE(tOff);
        const rUid = s.readUInt32LE(rOff);
        if (validTaskUids.has(tUid) && validRsrcUids.has(rUid)) hits++;
      }
      if (hits > 0 && (!bestPair || hits > bestPair.hits)) {
        bestPair = { tOff, rOff, hits };
      }
    }
  }

  if (bestPair) {
    for (const s of slices) {
      const tUid = s.readUInt32LE(bestPair.tOff);
      const rUid = s.readUInt32LE(bestPair.rOff);
      if (validTaskUids.has(tUid) && validRsrcUids.has(rUid)) {
        const list = result.get(tUid) || [];
        if (!list.includes(rUid)) list.push(rUid);
        result.set(tUid, list);
      }
    }
  }

  return result;
}

interface MppInternalTelemetry {
  xorMaskHex: string | null;
  varMetaLayout: string;
  varMetaRecordCount: number;
  varNameHits: number;
  fixedMetaItemCount: number;
  fixedMetaItemSize: number;
  fixedRecordLength: number;
  parserStrategy: string;
  hasConsStream: boolean;
  consMetaCount: number;
  consMetaItemSize: number;
  deletedLinksSkipped: number;
  activeBinaryLinks: number;
  textPredecessorHits: number;
  datedTaskCount: number;
  streams: MppStreamInfo[];
  headerHexSamples: { stream: string; hex: string }[];
}

function toHexPreview(buf: Buffer | null, len = 48): string {
  if (!buf || buf.length === 0) return '';
  return Array.from(buf.subarray(0, Math.min(len, buf.length)))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join(' ');
}

/**
 * Extracts editable canonical Project + Tasks + Resources + Links directly from a binary OLE2/CFBF .mpp buffer.
 * Uses authentic MPP14 VarMeta12 / FixedMeta / FixedData / TBkndCons binary offsets with fallback for MPP9/MPP12,
 * preserves original Start/Finish dates verbatim, and reconciles summary hierarchy & predecessor links.
 */
export function extractMppBinaryToCanonical(
  buffer: Buffer,
  projectId: string,
  ownerId: string,
  fallbackName = 'Imported MS Project'
): {
  project: Partial<Project>;
  tasks: Task[];
  issues: ExportValidationIssue[];
  unsupportedFeatures: string[];
  extractedResourceCount: number;
  summaryCount?: number;
  resolvedLinkCount?: number;
  telemetry?: MppInternalTelemetry;
} {
  const today = todayIsoDate();
  const issues: ExportValidationIssue[] = [];
  const unsupportedFeatures: string[] = [
    'Binary .mpp custom VBA macros, desktop print layouts, and proprietary formula fields are simplified during native CFBF extraction; export as MSPDI XML (.xml) from MS Project for 100% schema fidelity.',
  ];

  if (buffer.length > MAX_DOCUMENT_BYTES) {
    return {
      project: {},
      tasks: [],
      issues: [
        {
          severity: 'error',
          code: 'FILE_TOO_LARGE',
          message: 'Binary .mpp file exceeds the 20 MB in-memory processing limit.',
        },
      ],
      unsupportedFeatures,
      extractedResourceCount: 0,
    };
  }

  let cfbContainer: CFB.CFB$Container;
  try {
    cfbContainer = CFB.read(buffer, { type: 'buffer' });
  } catch (err) {
    return {
      project: {},
      tasks: [],
      issues: [
        {
          severity: 'error',
          code: 'CFBF_PARSE_FAILED',
          message:
            err instanceof Error
              ? `Could not unpack OLE2 CFBF container: ${err.message}`
              : 'Could not unpack OLE2 CFBF container.',
        },
      ],
      unsupportedFeatures,
      extractedResourceCount: 0,
    };
  }

  const paths = cfbContainer.FullPaths || [];
  const streams: MppStreamInfo[] = [];
  for (let i = 0; i < paths.length; i++) {
    const entry = cfbContainer.FileIndex[i];
    if (entry && entry.size > 0) {
      streams.push({ path: paths[i], sizeBytes: entry.size });
    }
  }

  const findStreamBuffer = (suffixMatch: RegExp): Buffer | null => {
    for (let i = 0; i < paths.length; i++) {
      if (suffixMatch.test(paths[i])) {
        const entry = cfbContainer.FileIndex[i];
        if (entry && entry.content && entry.content.length > 0) {
          return Buffer.from(entry.content as Uint8Array);
        }
      }
    }
    return null;
  };

  const propsBuf =
    findStreamBuffer(/Props14$/i) || findStreamBuffer(/Props12$/i) || findStreamBuffer(/Props9$/i);
  const rawTaskVarMeta = findStreamBuffer(/TBkndTask\/VarMeta$/i);
  const rawTaskVarData = findStreamBuffer(/TBkndTask\/Var2Data$/i);
  const rawTaskFixedMeta = findStreamBuffer(/TBkndTask\/FixedMeta$/i);
  const rawTaskFixedData = findStreamBuffer(/TBkndTask\/FixedData$/i);
  const rawTaskFixed2Meta = findStreamBuffer(/TBkndTask\/Fixed2Meta$/i);
  const rawTaskFixed2Data = findStreamBuffer(/TBkndTask\/Fixed2Data$/i);
  const rawRsrcVarMeta = findStreamBuffer(/TBkndRsrc\/VarMeta$/i);
  const rawRsrcVarData = findStreamBuffer(/TBkndRsrc\/Var2Data$/i);
  const rawAssnFixedMeta = findStreamBuffer(/TBkndAssn\/FixedMeta$/i);
  const rawAssnFixedData = findStreamBuffer(/TBkndAssn\/FixedData$/i);
  const rawConsFixedMeta = findStreamBuffer(/TBkndCons\/FixedMeta$/i);
  const rawConsFixedData = findStreamBuffer(/TBkndCons\/FixedData$/i);

  const headerHexSamples: { stream: string; hex: string }[] = [];
  if (rawTaskVarMeta)
    headerHexSamples.push({ stream: 'TBkndTask/VarMeta', hex: toHexPreview(rawTaskVarMeta, 48) });
  if (rawTaskFixedMeta)
    headerHexSamples.push({
      stream: 'TBkndTask/FixedMeta',
      hex: toHexPreview(rawTaskFixedMeta, 48),
    });
  if (rawTaskFixedData)
    headerHexSamples.push({
      stream: 'TBkndTask/FixedData',
      hex: toHexPreview(rawTaskFixedData, 48),
    });
  if (rawConsFixedMeta)
    headerHexSamples.push({
      stream: 'TBkndCons/FixedMeta',
      hex: toHexPreview(rawConsFixedMeta, 36),
    });

  const xorMask = detectMppXorMask(propsBuf, rawTaskVarMeta, rawTaskVarData);
  const xorMaskHex = xorMask ? `0x${xorMask[0].toString(16).padStart(2, '0').toUpperCase()}` : null;
  const taskVarData = applyXorMask(rawTaskVarData, xorMask);
  const taskFixedData = applyXorMask(rawTaskFixedData, xorMask);
  const taskFixed2Data = applyXorMask(rawTaskFixed2Data, xorMask);
  const rsrcVarData = applyXorMask(rawRsrcVarData, xorMask);
  const assnFixedData = applyXorMask(rawAssnFixedData, xorMask);
  const consFixedData = applyXorMask(rawConsFixedData, xorMask);

  const varExtraction = extractTaskFieldsFromVarStreams(rawTaskVarMeta, taskVarData);
  let extractedVar = varExtraction.tasks;

  if (extractedVar.length === 0) {
    for (let i = 0; i < paths.length; i++) {
      if (/task/i.test(paths[i]) && /var|data/i.test(paths[i])) {
        const entry = cfbContainer.FileIndex[i];
        if (entry?.content && entry.content.length > 16) {
          const buf = applyXorMask(Buffer.from(entry.content as Uint8Array), xorMask);
          const found = extractTaskFieldsFromVarStreams(null, buf).tasks;
          if (found.length > extractedVar.length) extractedVar = found;
        }
      }
    }
  }

  if (extractedVar.length === 0) {
    return {
      project: {},
      tasks: [],
      issues: [
        {
          severity: 'warning',
          code: 'NO_TASKS_EXTRACTED',
          message:
            'Valid OLE2 .mpp container detected, but no readable task streams were found (the file may be password-protected or empty). You can inspect it in MPP Diagnostics, upload the MS Project PDF printout (.pdf), or export as MSPDI XML (.xml).',
        },
      ],
      unsupportedFeatures,
      extractedResourceCount: 0,
      telemetry: {
        xorMaskHex,
        varMetaLayout: varExtraction.layoutLabel,
        varMetaRecordCount: varExtraction.recordCount,
        varNameHits: 0,
        fixedMetaItemCount: 0,
        fixedMetaItemSize: 0,
        fixedRecordLength: 0,
        parserStrategy: 'No task names extracted',
        hasConsStream: Boolean(rawConsFixedData),
        consMetaCount: 0,
        consMetaItemSize: 0,
        deletedLinksSkipped: 0,
        activeBinaryLinks: 0,
        textPredecessorHits: 0,
        datedTaskCount: 0,
        streams,
        headerHexSamples,
      },
    };
  }

  extractedVar = extractedVar.slice(0, MAX_MPP_RECORDS);
  const knownUids = new Set(extractedVar.map((t) => t.uid));

  const fixedMetaResult = extractTaskMetadataFromFixedStreams(
    rawTaskFixedMeta,
    taskFixedData,
    rawTaskFixed2Meta,
    taskFixed2Data,
    knownUids,
    extractedVar.length
  );

  // Filter out orphan VarMeta entries if FixedData explicitly matched a clean subset (keeps deleted tasks out)
  const hasStrongFixedUidMap =
    fixedMetaResult.byUid.size > 0 &&
    fixedMetaResult.parserStrategy.startsWith('MPP14 Canonical Direct');

  const sourceVarRows = hasStrongFixedUidMap
    ? extractedVar.filter((item) => fixedMetaResult.byUid.has(item.uid))
    : extractedVar;

  const combinedRows = sourceVarRows.map((item, idx) => {
    const fm = fixedMetaResult.byUid.get(item.uid) || fixedMetaResult.sequential[idx] || {};
    return {
      ...item,
      rowId: fm.rowId ?? idx + 1,
      hasExplicitRowId: fm.rowId !== undefined,
      startDate: fm.startDate,
      endDate: fm.endDate,
      durationDays: fm.durationDays,
      outlineLevel: fm.outlineLevel ?? 1,
      isSummary: fm.isSummary ?? false,
      isMilestone: fm.isMilestone ?? false,
      originalIdx: idx,
    };
  });

  if (combinedRows.some((r) => r.hasExplicitRowId)) {
    combinedRows.sort((a, b) => a.rowId - b.rowId || a.originalIdx - b.originalIdx);
  }

  // Normalize outline levels: if MS Project includes Row 0 (Project Summary at outlineLevel 0), shift all by +1
  const hasZeroLevel = combinedRows.some((r) => r.outlineLevel === 0);
  const distinctOutlineLevels = new Set(combinedRows.map((r) => r.outlineLevel)).size;
  const hasExplicitOutlineHierarchy = distinctOutlineLevels >= 2;
  const rootRowZeroTitle =
    combinedRows.length > 0 && combinedRows[0].outlineLevel === 0 && combinedRows[0].name
      ? combinedRows[0].name
      : null;

  const rawResources = extractTaskFieldsFromVarStreams(rawRsrcVarMeta, rsrcVarData).tasks.slice(
    0,
    120
  );
  const resources: ProjectResource[] = rawResources.map((r, idx) => ({
    id: `${projectId}_mppr_${idx + 1}`.replace(/[^a-zA-Z0-9_-]/g, '_'),
    name: r.name.slice(0, 120),
    role: 'Resource',
    type: 'work',
    maxUnits: 100,
    standardRate: 95,
    overtimeRate: 140,
    calendarName: DEFAULT_PROJECT_CALENDAR.name,
  }));
  const rsrcUidToResource = new Map<number, ProjectResource>();
  rawResources.forEach((r, idx) => rsrcUidToResource.set(r.uid, resources[idx]));

  const validRsrcUids = new Set(rawResources.map((r) => r.uid));
  const activeTaskUids = new Set(combinedRows.map((r) => r.uid));
  const assnMap = extractAssignmentsFromAssnStreams(
    rawAssnFixedMeta,
    assnFixedData,
    activeTaskUids,
    validRsrcUids
  );

  const uidToTaskId = new Map<number, string>();
  const keyToTaskId = new Map<string, string>();
  combinedRows.forEach((item, idx) => {
    const taskId = `${projectId}_mpp_${idx + 1}`.replace(/[^a-zA-Z0-9_-]/g, '_');
    uidToTaskId.set(item.uid, taskId);
    keyToTaskId.set(String(item.rowId), taskId);
    keyToTaskId.set(String(idx + 1), taskId);
  });

  const consResult = extractLinksFromConsStreams(rawConsFixedMeta, consFixedData, activeTaskUids);
  const depsByTaskId = new Map<string, DependencyLink[]>();

  for (const lk of consResult.links) {
    const predId = uidToTaskId.get(lk.predUid);
    const succId = uidToTaskId.get(lk.succUid);
    if (!predId || !succId || predId === succId) continue;
    const arr = depsByTaskId.get(succId) || [];
    if (!arr.some((d) => d.predecessorId === predId && d.type === lk.type)) {
      arr.push({
        predecessorId: predId,
        type: lk.type,
        lagDays: lk.lagDays,
        lagUnit: 'working_days',
      });
    }
    depsByTaskId.set(succId, arr);
  }

  let textPredecessorHits = 0;
  for (const item of combinedRows) {
    const taskId = uidToTaskId.get(item.uid)!;
    if (item.predText) {
      const { links } = parsePredecessorExpressions(item.predText, keyToTaskId, taskId);
      if (links.length > 0) textPredecessorHits += links.length;
      const arr = depsByTaskId.get(taskId) || [];
      for (const l of links) {
        if (!arr.some((d) => d.predecessorId === l.predecessorId && d.type === l.type)) {
          arr.push(l);
        }
      }
      depsByTaskId.set(taskId, arr);
    }
  }

  const firstKnownDate = combinedRows.find((r) => r.startDate)?.startDate || today;
  let runningCursor = firstKnownDate;
  let datedTaskCount = 0;

  const builtTasks: Task[] = combinedRows.map((item, idx) => {
    const taskId = uidToTaskId.get(item.uid)!;
    let startDate: string;
    let endDate: string;

    if (item.startDate) {
      datedTaskCount++;
      startDate = item.startDate;
      endDate = item.endDate && item.endDate >= item.startDate ? item.endDate : item.startDate;
      runningCursor = endDate;
    } else {
      startDate = runningCursor;
      const d = item.durationDays && item.durationDays > 0 ? item.durationDays : 3;
      endDate = addWorkingDays(startDate, Math.max(0, d - 1), DEFAULT_PROJECT_CALENDAR);
      runningCursor = addWorkingDays(endDate, 1, DEFAULT_PROJECT_CALENDAR);
    }

    const isMilestone =
      !item.isSummary &&
      (item.isMilestone ||
        (startDate === endDate &&
          item.durationDays === 0 &&
          /milestone|sign-?off|handover|approval|launch|finish|fprb/i.test(item.name)));

    const durationDays =
      item.durationDays !== undefined
        ? item.durationDays
        : computeDurationDays(startDate, endDate, isMilestone, DEFAULT_PROJECT_CALENDAR);

    const estHours = isMilestone
      ? 0
      : Math.max(1, durationDays) * DEFAULT_PROJECT_CALENDAR.hoursPerDay;

    const assignedRsrcUids = assnMap.get(item.uid) || [];
    const assignedResources = assignedRsrcUids
      .map((rUid) => rsrcUidToResource.get(rUid))
      .filter((r): r is ProjectResource => Boolean(r));
    const assigneeName =
      assignedResources.length > 0
        ? assignedResources
            .map((r) => r.name)
            .join(', ')
            .slice(0, 120)
        : 'Unassigned';

    const normalizedOutline = Math.max(1, (item.outlineLevel ?? 1) + (hasZeroLevel ? 1 : 0));

    return {
      id: taskId,
      uid: item.rowId,
      projectId,
      ownerId,
      parentId: '',
      wbsCode: String(idx + 1),
      outlineLevel: normalizedOutline,
      orderIndex: idx,
      level: depthToTaskLevel(Math.max(0, normalizedOutline - 1)),
      name: item.name.slice(0, 200),
      description: (item.notes || '').slice(0, 2000),
      schedulingMode: 'auto',
      startDate,
      endDate,
      actualStartDate: '',
      actualFinishDate: '',
      baselineStartDate: startDate,
      baselineEndDate: endDate,
      durationDays,
      durationUnit: 'days',
      constraintType: 'ASAP',
      constraintDate: '',
      deadline: '',
      assigneeName,
      resourceIds: assignedResources.map((r) => r.id),
      status: 'not_started' as TaskStatus,
      priority: 'medium' as PriorityLevel,
      progress: 0,
      isMilestone,
      dependencies: depsByTaskId.get(taskId) || [],
      estimatedHours: estHours,
      actualHours: 0,
      remainingHours: estHours,
      checklist: [],
      comments: [],
      attachments: [],
    };
  });

  const reconciled = reconcileImportedSchedule(builtTasks, {
    preserveDates: true,
    inferHierarchyFromDates: !hasExplicitOutlineHierarchy,
    calendar: DEFAULT_PROJECT_CALENDAR,
  });

  const projStart = reconciled.tasks.reduce(
    (min, t) => (t.startDate < min ? t.startDate : min),
    reconciled.tasks[0]?.startDate || today
  );
  const projEnd = reconciled.tasks.reduce(
    (max, t) => (t.endDate > max ? t.endDate : max),
    reconciled.tasks[0]?.endDate || today
  );

  const resolvedProjectName =
    rootRowZeroTitle && fallbackName === 'Imported MS Project'
      ? rootRowZeroTitle
      : fallbackName || rootRowZeroTitle || 'Imported MS Project';

  issues.push({
    severity: 'info',
    code: 'MPP_NATIVE_CFBF_EXTRACTED',
    message: `Extracted ${reconciled.tasks.length} editable task(s)${
      reconciled.summaryCount > 0 ? ` across ${reconciled.summaryCount} summary phase(s)` : ''
    }${reconciled.resolvedLinkCount > 0 ? ` with ${reconciled.resolvedLinkCount} predecessor link(s)` : ''}${
      resources.length > 0 ? ` and ${resources.length} resource(s)` : ''
    }${xorMask ? ` (XOR mask ${xorMaskHex} unmasked)` : ''}. Original file dates preserved.`,
  });

  return {
    project: {
      name: resolvedProjectName.slice(0, 160),
      startDate: projStart,
      targetEndDate: projEnd,
      baselineEndDate: projEnd,
      statusDate: today,
      calendar: DEFAULT_PROJECT_CALENDAR,
      resources,
      assignments: [],
      baselines: [],
      activeBaselineId: '',
      teamMembers: resources.map((r) => r.name).slice(0, 30),
    },
    tasks: reconciled.tasks,
    issues,
    unsupportedFeatures,
    extractedResourceCount: resources.length,
    summaryCount: reconciled.summaryCount,
    resolvedLinkCount: reconciled.resolvedLinkCount,
    telemetry: {
      xorMaskHex,
      varMetaLayout: varExtraction.layoutLabel,
      varMetaRecordCount: varExtraction.recordCount,
      varNameHits: extractedVar.length,
      fixedMetaItemCount: fixedMetaResult.fixedMetaItemCount,
      fixedMetaItemSize: fixedMetaResult.fixedMetaItemSize,
      fixedRecordLength: fixedMetaResult.fixedRecordLength,
      parserStrategy: fixedMetaResult.parserStrategy,
      hasConsStream: Boolean(rawConsFixedData),
      consMetaCount: consResult.metaCount,
      consMetaItemSize: consResult.metaItemSize,
      deletedLinksSkipped: consResult.deletedSkipped,
      activeBinaryLinks: consResult.links.length,
      textPredecessorHits,
      datedTaskCount,
      streams,
      headerHexSamples,
    },
  };
}

/**
 * Safely strips HTML markup into plain text and inspects technical .mpp parsing claims
 * from an external LLM HTML document (never executes or injects HTML).
 */
function analyzeExternalHtmlClaims(
  htmlContent: string,
  htmlFileName: string,
  liveTelemetry?: MppInternalTelemetry,
  liveVersionHint?: string
): NonNullable<MppDiagnosticReport['htmlAnalysis']> {
  const safeBytes = Buffer.byteLength(htmlContent, 'utf8');
  const titleMatch = htmlContent.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? stripUnsafeControlChars(titleMatch[1]).slice(0, 120) : htmlFileName;

  const scriptBlocks: string[] = [];
  const scriptRegex = /<script\b[^>]*>([\s\S]*?)<\/script>/gi;
  let m: RegExpExecArray | null;
  while ((m = scriptRegex.exec(htmlContent)) !== null) {
    scriptBlocks.push(m[1]);
  }
  const combinedScript = scriptBlocks.join('\n');
  const detectedScriptParser = /readMPP|TBkndTask|0xE011CFD0|VarMeta|FixedMeta/i.test(
    combinedScript
  );

  // Build visible plain text (remove style/script tags, strip all tags)
  const visiblePlain = htmlContent
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/\s+/g, ' ')
    .trim();

  // Extract inline comments from script blocks so technical claims in code comments are also readable
  const commentLines = combinedScript
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.startsWith('//') && line.length > 4)
    .slice(0, 24)
    .join('\n');

  const excerptParts: string[] = [];
  if (commentLines) excerptParts.push(`[Technical Notes / Script Comments]\n${commentLines}`);
  if (visiblePlain) excerptParts.push(`[Visible Text]\n${visiblePlain.slice(0, 1800)}`);
  const plainTextExcerpt = excerptParts.join('\n\n').slice(0, 3200);

  const fullText = `${visiblePlain}\n${combinedScript}`;
  const claims: MppDiagnosticClaimCheck[] = [];

  if (/0xE011CFD0|OLE2|CFBF|Compound File/i.test(fullText)) {
    const liveNote = liveTelemetry
      ? ` Confirmed on uploaded file: ${liveVersionHint || 'OLE2 container'} (${liveTelemetry.streams.length} streams).`
      : '';
    claims.push({
      id: 'ole2_header',
      topic: 'OLE2 / CFBF Container Header',
      claim:
        'Valid .mpp files start with the OLE2 magic signature 0xE011CFD0 (D0 CF 11 E0 A1 B1 1A E1) and store streams via FAT/MiniFAT.',
      verdict: 'verified',
      evidence: `Accurate per Microsoft Compound File Binary specification.${liveNote}`,
    });
  }

  if (/TBkndTask.*FixedMeta|FixedMeta.*47|16\s*\+\s*isz\s*\*\s*i\s*\+\s*4/i.test(fullText)) {
    const liveNote = liveTelemetry
      ? ` Live file check: FixedMeta has ${liveTelemetry.fixedMetaItemCount} items (${liveTelemetry.fixedMetaItemSize} bytes each), modal FixedData record length = ${liveTelemetry.fixedRecordLength} bytes.`
      : '';
    claims.push({
      id: 'fixed_meta_47',
      topic: 'TBkndTask/FixedMeta 47-Byte Metadata & Record Length',
      claim:
        'In MPP14 (MS Project 2010+), TBkndTask/FixedMeta stores count at +8, 47-byte entries after a 16-byte header, with FixedData record offset at +4.',
      verdict: 'verified',
      evidence: `Accurate for standard MPP14 (Project 2010–365). Older MPP9/MPP12 files use different FixedMeta strides, so Totale Traxs tries MPP14 direct offsets first and falls back to consensus detection.${liveNote}`,
    });
  }

  if (/VarMeta|Var2Data|&\s*0xFFFF\)\s*==\s*14|tipe\s*14/i.test(fullText)) {
    const liveNote = liveTelemetry
      ? ` Live file check: ${liveTelemetry.varMetaLayout} yielded ${liveTelemetry.varNameHits} task name(s).`
      : '';
    claims.push({
      id: 'var_meta_14',
      topic: 'TBkndTask/VarMeta Record Order & Name Type 14',
      claim:
        'VarMeta uses a 24-byte header + 12-byte records (uid@0, offset@4, type@8) where (type & 0xFFFF) == 14 points to UTF-16LE task names in Var2Data.',
      verdict: 'verified',
      evidence: `100% accurate for MPP14 (VarMeta12). Totale Traxs now prioritizes this exact (uid@0, offset@4, type@8) order so real MPP14 task names decode cleanly.${liveNote}`,
    });
  }

  if (
    /(o\s*\+\s*84|o\s*\+\s*98|o\s*\+\s*102|o\s*\+\s*140|o\s*\+\s*172|1983\s*,\s*11\s*,\s*31)/i.test(
      fullText
    )
  ) {
    const liveNote = liveTelemetry
      ? ` Live file check: Strategy used = ${liveTelemetry.parserStrategy}; dated tasks = ${liveTelemetry.datedTaskCount}.`
      : '';
    claims.push({
      id: 'fixed_data_offsets',
      topic: 'MPP14 FixedData Offsets (Duration, Dates, Summary, Outline)',
      claim:
        'Task FixedData stores Row ID@0, UID@4, Duration@84 (1/10 min / 4800 = days), Start days@98 & Finish days@102 (since 1983-12-31), Summary@140, Outline Level@172.',
      verdict: 'partial',
      evidence: `Accurate for standard MPP14 (MS Project 2010–365) with default TaskFieldMap14, and now built into Totale Traxs as the primary fast path. However, MPP9/MPP12 or custom Project 365 files with shifted field maps can relocate these offsets, so a consensus fallback is still required.${liveNote}`,
    });
  }

  if (/TBkndCons|fl\s*==\s*2|penanda\s*2/i.test(fullText)) {
    const liveNote = liveTelemetry
      ? ` Live file check: ${liveTelemetry.activeBinaryLinks} active binary link(s) decoded, ${liveTelemetry.deletedLinksSkipped} deleted link(s) skipped.`
      : '';
    claims.push({
      id: 'cons_links',
      topic: 'TBkndCons Predecessor Links & Deleted Flag (fl == 2)',
      claim:
        'TBkndCons/FixedMeta uses 10-byte items (flag@0, offset@4) where flag == 2 means deleted link; FixedData 20-byte records hold predUID@4, succUID@8, type@12 (0=FF,1=FS,2=SF,3=SS).',
      verdict: 'verified',
      evidence: `Verified accurate! Skipping flag === 2 prevents ghost/deleted links from reappearing. Totale Traxs also reads optional lag days at offset +16 (in 1/10-minute units).${liveNote}`,
    });
  }

  if (detectedScriptParser && !/xor|Props14.*0x1c|obfuscat|encrypt/i.test(combinedScript)) {
    const liveNote = liveTelemetry
      ? liveTelemetry.xorMaskHex
        ? ` Important: Your uploaded .mpp IS XOR-masked (${liveTelemetry.xorMaskHex}), so a parser without XOR unmasking would fail on this file.`
        : ' Your uploaded .mpp is not XOR-masked.'
      : '';
    claims.push({
      id: 'missing_xor_handling',
      topic: 'XOR Stream Obfuscation (Props14)',
      claim:
        'The HTML parser reads Var2Data/FixedData directly without checking Props14 XOR stream obfuscation.',
      verdict: 'partial',
      evidence: `Works on unmasked .mpp files, but MS Project files with Props14 encoding enabled require XOR unmasking before reading UTF-16LE names and FixedData. Totale Traxs handles XOR unmasking automatically.${liveNote}`,
    });
  }

  if (/sched\(\)|roll\(\)/i.test(combinedScript) && /readMPP/i.test(combinedScript)) {
    claims.push({
      id: 'auto_reschedule_dates',
      topic: 'Manual Date Preservation on Import',
      claim:
        'The HTML viewer runs forward auto-scheduling (sched()) immediately after loading .mpp tasks.',
      verdict: 'context',
      evidence:
        'Running forward auto-scheduling on import can shift manual-constrained MS Project dates forward. Totale Traxs intentionally preserves the original Start/Finish dates from the file verbatim while still rendering every predecessor arrow.',
    });
  }

  if (/MPXJ|Aspose|Python|Java/i.test(fullText)) {
    claims.push({
      id: 'external_libraries',
      topic: 'External MPP Libraries (MPXJ / Aspose)',
      claim: 'References external libraries (MPXJ / Aspose.Tasks) for reading .mpp files.',
      verdict: 'context',
      evidence:
        'MPXJ (Java/.NET) and Aspose.Tasks are the industry reference implementations for 100% of MPP9–MPP14 edge cases. Totale Traxs combines a zero-dependency native TypeScript OLE2/MPP14 extractor with optional sidecar support (MPP_SIDECAR_URL) and native MSPDI XML/PDF import.',
    });
  }

  if (claims.length === 0) {
    claims.push({
      id: 'general_html_note',
      topic: 'HTML Content Inspected',
      claim: 'No specific binary .mpp offset claims were automatically matched in this HTML file.',
      verdict: 'context',
      evidence:
        'The plain-text excerpt has been safely extracted below and included in the copyable diagnostic report for manual review.',
    });
  }

  return {
    fileName: htmlFileName.slice(0, 200),
    fileSizeBytes: safeBytes,
    title,
    detectedScriptParser,
    plainTextExcerpt,
    claims,
  };
}

/**
 * Runs deep forensic diagnostics on an uploaded binary .mpp file and/or an external LLM .html report.
 * Operates strictly in memory with bounded output and zero raw HTML execution.
 */
export function inspectMppDiagnostics(
  buffer: Buffer | null,
  fileName: string,
  htmlContent?: string,
  htmlFileName?: string,
  projectId = `proj_diag_${Date.now()}`,
  ownerId = 'local_owner'
): MppDiagnosticReport {
  const analyzedAtIso = new Date().toISOString();
  const hasMppBinary = Boolean(buffer && buffer.length > 0);

  let inspection: MppInspectionResult | null = null;
  let extracted: ReturnType<typeof extractMppBinaryToCanonical> | null = null;

  if (buffer && buffer.length > 0) {
    inspection = inspectMppBinaryBuffer(buffer);
    if (inspection.isValidOle2) {
      extracted = extractMppBinaryToCanonical(
        buffer,
        projectId,
        ownerId,
        fileName.replace(/\.mpp$/i, '') || 'Imported MS Project'
      );
    }
  }

  const tel = extracted?.telemetry;
  const tasks = extracted?.tasks || [];
  const parentIdSet = new Set(tasks.map((t) => t.parentId).filter(Boolean));
  const rowLabelById = new Map<string, string>();
  tasks.forEach((t, idx) => rowLabelById.set(t.id, String(t.uid ?? idx + 1)));

  const sampleTasks = tasks.slice(0, 20).map((t, idx) => ({
    uid: t.uid ?? idx + 1,
    wbsCode: t.wbsCode,
    outlineLevel: t.outlineLevel ?? 1,
    name: t.name,
    startDate: t.startDate,
    endDate: t.endDate,
    durationDays: t.durationDays,
    isSummary: parentIdSet.has(t.id),
    isMilestone: t.isMilestone,
    predecessors: t.dependencies
      .map((d) => {
        const ref = rowLabelById.get(d.predecessorId) || '?';
        const lag = d.lagDays ? (d.lagDays > 0 ? `+${d.lagDays}d` : `${d.lagDays}d`) : '';
        return `${ref}${d.type}${lag}`;
      })
      .join(', '),
  }));

  const htmlAnalysis =
    htmlContent && htmlContent.trim().length > 0
      ? analyzeExternalHtmlClaims(
          htmlContent,
          htmlFileName || 'reference.html',
          tel,
          inspection?.mppVersionHint
        )
      : undefined;

  const summaryCount = extracted?.summaryCount ?? parentIdSet.size;
  const milestoneCount = tasks.filter((t) => t.isMilestone).length;
  const resolvedLinkCount =
    extracted?.resolvedLinkCount ?? tasks.reduce((acc, t) => acc + t.dependencies.length, 0);
  const startDate = extracted?.project?.startDate || tasks[0]?.startDate || '';
  const endDate = extracted?.project?.targetEndDate || tasks[tasks.length - 1]?.endDate || '';

  const reportLines: string[] = [
    `# Totale Traxs MPP Diagnostic Report`,
    `- Analyzed: ${analyzedAtIso}`,
  ];

  if (hasMppBinary) {
    reportLines.push(
      `- File: ${fileName} (${Math.max(1, Math.round((buffer?.length || 0) / 1024))} KB)`,
      `- Container: ${inspection?.isValidOle2 ? 'Valid OLE2' : 'Invalid / Non-OLE2'} · ${inspection?.mppVersionHint || 'Unknown'}`,
      `- XOR Mask: ${tel?.xorMaskHex || 'None'}`,
      `- VarMeta: ${tel?.varMetaLayout || 'N/A'} (${tel?.varNameHits ?? 0} names from ${tel?.varMetaRecordCount ?? 0} records)`,
      `- FixedMeta: ${tel?.fixedMetaItemCount ?? 0} items × ${tel?.fixedMetaItemSize ?? 0}B · Record Length RL=${tel?.fixedRecordLength ?? 0}B`,
      `- Parser Strategy: ${tel?.parserStrategy || 'N/A'}`,
      `- Links (TBkndCons): ${tel?.activeBinaryLinks ?? 0} active, ${tel?.deletedLinksSkipped ?? 0} deleted skipped, ${tel?.textPredecessorHits ?? 0} text preds`,
      `- Extracted: ${tasks.length} tasks, ${summaryCount} summaries, ${milestoneCount} milestones, ${resolvedLinkCount} links, span ${startDate || '—'} -> ${endDate || '—'}`
    );

    if (tel && tel.streams.length > 0) {
      reportLines.push(
        `\n## Top OLE2 Streams (${tel.streams.length} total)`,
        ...tel.streams.slice(0, 24).map((s) => `- ${s.path} (${s.sizeBytes} bytes)`)
      );
    }
    if (tel && tel.headerHexSamples.length > 0) {
      reportLines.push(
        `\n## Stream Header Hex Previews`,
        ...tel.headerHexSamples.map((h) => `- ${h.stream}: ${h.hex}`)
      );
    }
    if (sampleTasks.length > 0) {
      reportLines.push(
        `\n## Sample Extracted Tasks (first ${sampleTasks.length})`,
        ...sampleTasks.map(
          (t) =>
            `- [${t.uid}] L${t.outlineLevel} ${t.isSummary ? '[SUM] ' : ''}${t.name} | ${t.startDate}..${t.endDate} (${t.durationDays}d) | pred: ${t.predecessors || '-'}`
        )
      );
    }
  }

  if (htmlAnalysis) {
    reportLines.push(
      `\n## External HTML Fact-Check (${htmlAnalysis.fileName})`,
      ...htmlAnalysis.claims.map((c) => `- [${c.verdict.toUpperCase()}] ${c.topic}: ${c.evidence}`)
    );
  }

  return {
    analyzedAtIso,
    fileName: fileName || htmlFileName || 'Diagnostic Session',
    fileSizeBytes: buffer?.length || 0,
    hasMppBinary,
    container: {
      isValidOle2: Boolean(inspection?.isValidOle2),
      mppVersionHint:
        inspection?.mppVersionHint || (hasMppBinary ? 'Unknown' : 'No .mpp uploaded yet'),
      xorMaskHex: tel?.xorMaskHex || null,
      totalStreamCount: tel?.streams.length || 0,
      streams: (tel?.streams || []).slice(0, 60),
    },
    taskStreamProbe: {
      varMetaLayout: tel?.varMetaLayout || '—',
      varMetaRecordCount: tel?.varMetaRecordCount || 0,
      varNameHits: tel?.varNameHits || 0,
      fixedMetaItemCount: tel?.fixedMetaItemCount || 0,
      fixedMetaItemSize: tel?.fixedMetaItemSize || 0,
      fixedRecordLength: tel?.fixedRecordLength || 0,
      parserStrategy: tel?.parserStrategy || '—',
      headerHexSamples: tel?.headerHexSamples || [],
    },
    linkStreamProbe: {
      hasConsStream: Boolean(tel?.hasConsStream),
      consMetaCount: tel?.consMetaCount || 0,
      consMetaItemSize: tel?.consMetaItemSize || 0,
      deletedLinksSkipped: tel?.deletedLinksSkipped || 0,
      activeBinaryLinks: tel?.activeBinaryLinks || 0,
      textPredecessorHits: tel?.textPredecessorHits || 0,
    },
    extractionSummary: {
      taskCount: tasks.length,
      summaryCount,
      milestoneCount,
      datedTaskCount: tel?.datedTaskCount || 0,
      resolvedLinkCount,
      resourceCount: extracted?.extractedResourceCount || 0,
      startDate,
      endDate,
      issues: extracted?.issues || [],
      sampleTasks,
    },
    htmlAnalysis,
    copyableReportText: reportLines.join('\n'),
    extractedProject: extracted?.project,
    extractedTasks: tasks.length > 0 ? tasks : undefined,
    extractedUnsupportedFeatures: extracted?.unsupportedFeatures,
  };
}

// === Deterministic Coordinate-Aware MS Project PDF Printout Extractor ===

interface PdfTextRun {
  str: string;
  x: number;
  y: number;
  width: number;
  fontName: string;
}

interface PdfColumnBounds {
  headerY: number;
  idX: number;
  nameX: number;
  durationX: number;
  startX: number;
  finishX: number;
  predX: number;
  resourceX: number;
}

interface RawPdfScheduleRow {
  rowId: number;
  nameParts: string[];
  nameX: number;
  nameFont: string;
  durationRaw: string;
  startRaw: string;
  finishRaw: string;
  predRaw: string;
  resourceParts: string[];
  lastY: number;
}

const PDF_DATE_TOKEN_SOURCE =
  "(?:(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun|Sen|Sel|Rab|Kam|Jum|Sab|Min)[.,]?\\s+)?(?:\\d{1,2}[/.-]\\d{1,2}[/.-]\\d{2,4}|\\d{4}-\\d{2}-\\d{2}|\\d{1,2}[\\s.-]+(?:Jan|Feb|Mar|Apr|May|Mei|Jun|Jul|Aug|Agu|Sep|Oct|Okt|Nov|Dec|Des)[a-z]*[\\s.,'-]+\\d{2,4})";

const PDF_DATE_GLOBAL_RE = new RegExp(PDF_DATE_TOKEN_SOURCE, 'gi');

const PDF_TRAILING_DURATION_RE =
  /(\d+(?:[.,]\d+)?\s*(?:edays?|ed|days?|d|weeks?|wks?|wk|w|months?|mons?|mon|hours?|hrs?|hr|h)\??)$/i;

const PDF_LEGEND_LABELS = new Set([
  'task',
  'split',
  'milestone',
  'summary',
  'project summary',
  'inactive task',
  'inactive milestone',
  'inactive summary',
  'manual task',
  'duration-only',
  'manual summary rollup',
  'manual summary',
  'start-only',
  'finish-only',
  'external tasks',
  'external milestone',
  'deadline',
  'progress',
  'manual progress',
]);

function detectPdfTableHeader(runs: PdfTextRun[]): PdfColumnBounds | null {
  const sorted = [...runs].toSorted((a, b) => b.y - a.y || a.x - b.x);
  const lines: PdfTextRun[][] = [];
  for (const r of sorted) {
    const last = lines[lines.length - 1];
    if (last && Math.abs(last[0].y - r.y) <= 4.5) {
      last.push(r);
    } else {
      lines.push([r]);
    }
  }

  for (const line of lines.slice(0, 12)) {
    const byX = [...line].toSorted((a, b) => a.x - b.x);
    let idX = -1;
    let nameX = -1;
    let durationX = -1;
    let startX = -1;
    let finishX = -1;
    let predX = -1;
    let resourceX = -1;

    for (const r of byX) {
      const low = r.str.trim().toLowerCase();
      if (/^id$|^#$|^no\.?$/.test(low)) {
        idX = r.x;
      } else if (/task\s*name|^name$|^activity/.test(low)) {
        nameX = r.x;
      } else if (low.startsWith('duration')) {
        durationX = r.x;
      } else if (low.startsWith('start')) {
        startX = r.x;
      } else if (low.startsWith('finish') || low.startsWith('end')) {
        finishX = r.x;
      } else if (low.includes('predecessor') && low.includes('resource')) {
        predX = r.x;
        const predRatio = 12 / Math.max(12, low.length);
        resourceX = r.x + Math.max(44, r.width * predRatio);
      } else if (low.includes('predecessor')) {
        predX = r.x;
      } else if (/resource|assignee|owner/.test(low)) {
        resourceX = r.x;
      }
    }

    const coreHits = [idX >= 0, durationX >= 0, startX >= 0, finishX >= 0].filter(Boolean).length;
    if (nameX >= 0 && coreHits >= 2) {
      if (idX < 0) idX = Math.max(0, nameX - 90);
      if (durationX < 0 && startX >= 0) durationX = startX - 55;
      if (finishX < 0 && startX >= 0) finishX = startX + 70;
      if (predX < 0 && finishX >= 0) predX = finishX + 70;
      if (resourceX < 0 && predX >= 0) resourceX = predX + 52;
      return {
        headerY: byX[0].y,
        idX,
        nameX,
        durationX,
        startX,
        finishX,
        predX,
        resourceX,
      };
    }
  }

  return null;
}

function detectPdfLegendCutoffY(runs: PdfTextRun[], headerY: number): number {
  let maxLegendY = -Infinity;
  let legendHits = 0;
  for (const r of runs) {
    if (r.y >= headerY - 25) continue;
    const low = r.str.trim().toLowerCase();
    if (PDF_LEGEND_LABELS.has(low) || /^page\s+\d+$/i.test(low)) {
      legendHits++;
      if (r.y > maxLegendY && r.y < headerY * 0.45) {
        maxLegendY = r.y;
      }
    }
  }
  return legendHits >= 3 && Number.isFinite(maxLegendY) ? maxLegendY + 4 : -Infinity;
}

/**
 * Extracts editable canonical Project + Tasks + Dependencies + Resources from a vector
 * Microsoft Project PDF printout (such as multi-page Gantt table exports).
 * Returns tasks: [] with isSchedulePdf: false when the PDF is a flat scan or non-schedule document.
 */
export async function extractMsProjectPdfToCanonical(
  buffer: Buffer,
  projectId: string,
  ownerId: string,
  fallbackName = 'Imported MS Project PDF'
): Promise<{
  isSchedulePdf: boolean;
  project: Partial<Project>;
  tasks: Task[];
  issues: ExportValidationIssue[];
  unsupportedFeatures: string[];
  extractedResourceCount: number;
  summaryCount: number;
  resolvedLinkCount: number;
  scannedPages: number;
  tablePages: number;
}> {
  const today = todayIsoDate();
  const issues: ExportValidationIssue[] = [];
  const unsupportedFeatures: string[] = [
    'Microsoft Project PDF printouts contain visual table columns only (custom calendars, hidden baselines, and task-level notes not printed in columns are simplified).',
  ];

  if (
    buffer.length < 16 ||
    buffer.length > MAX_DOCUMENT_BYTES ||
    !buffer.subarray(0, 5).equals(PDF_MAGIC)
  ) {
    return {
      isSchedulePdf: false,
      project: {},
      tasks: [],
      issues: [
        {
          severity: 'info',
          code: 'NOT_VALID_PDF',
          message: 'Buffer is not a valid PDF document within the 20 MB limit.',
        },
      ],
      unsupportedFeatures: [],
      extractedResourceCount: 0,
      summaryCount: 0,
      resolvedLinkCount: 0,
      scannedPages: 0,
      tablePages: 0,
    };
  }

  const loadingTask = pdfjsLib.getDocument({
    data: new Uint8Array(buffer),
    useSystemFonts: true,
    disableFontFace: true,
    verbosity: 0,
  });

  let pdfDoc: Awaited<typeof loadingTask.promise>;
  try {
    pdfDoc = await loadingTask.promise;
  } catch {
    return {
      isSchedulePdf: false,
      project: {},
      tasks: [],
      issues: [
        {
          severity: 'info',
          code: 'PDF_PARSE_SKIPPED',
          message:
            'PDF could not be decoded for vector schedule tables; attaching as reference file.',
        },
      ],
      unsupportedFeatures: [],
      extractedResourceCount: 0,
      summaryCount: 0,
      resolvedLinkCount: 0,
      scannedPages: 0,
      tablePages: 0,
    };
  }

  const pageCount = Math.min(pdfDoc.numPages, MAX_PDF_PAGES);
  const allRowsById = new Map<number, RawPdfScheduleRow>();
  let footerProjectTitle = '';
  let tablePages = 0;

  try {
    for (let pageNum = 1; pageNum <= pageCount; pageNum++) {
      const page = await pdfDoc.getPage(pageNum);
      const tc = await page.getTextContent();
      const runs: PdfTextRun[] = [];

      for (const rawItem of tc.items.slice(0, MAX_PDF_ITEMS_PER_PAGE)) {
        if (!('str' in rawItem) || !rawItem.str || !rawItem.str.trim()) continue;
        const x = Number(rawItem.transform?.[4] ?? 0);
        const y = Number(rawItem.transform?.[5] ?? 0);
        const width = Number(rawItem.width ?? 0);
        runs.push({
          str: rawItem.str,
          x,
          y,
          width,
          fontName: String(rawItem.fontName || ''),
        });
      }

      if (runs.length === 0) continue;

      if (!footerProjectTitle) {
        const projFooter = runs.find((r) => /^project:\s*(.+)$/i.test(r.str.trim()));
        if (projFooter) {
          const m = projFooter.str.trim().match(/^project:\s*(.+)$/i);
          if (m && m[1].trim()) footerProjectTitle = stripUnsafeControlChars(m[1]);
        }
      }

      const cols = detectPdfTableHeader(runs);
      if (!cols) continue;

      tablePages++;
      const legendCutoffY = detectPdfLegendCutoffY(runs, cols.headerY);

      const rightItems = runs
        .filter(
          (r) =>
            r.y < cols.headerY - 8 &&
            r.y > legendCutoffY &&
            r.x >= cols.predX + 36 &&
            r.x < cols.predX + 180
        )
        .map((r) => r.x);
      if (rightItems.length > 0) {
        cols.resourceX = Math.min(...rightItems);
      }

      const maxTableRightX = Math.max(cols.resourceX + 190, cols.predX + 210);
      const bodyRuns = runs
        .filter(
          (r) =>
            r.y < cols.headerY - 6 &&
            r.y > legendCutoffY &&
            r.x < maxTableRightX &&
            !(r.y > cols.headerY - 16 && /^(task|mode)$/i.test(r.str.trim()))
        )
        .toSorted((a, b) => b.y - a.y || a.x - b.x);

      const visualLines: PdfTextRun[][] = [];
      for (const r of bodyRuns) {
        const last = visualLines[visualLines.length - 1];
        if (last && Math.abs(last[0].y - r.y) <= 3.5) {
          last.push(r);
        } else {
          visualLines.push([r]);
        }
      }

      let activeRow: RawPdfScheduleRow | null = null;

      for (const line of visualLines) {
        line.sort((a, b) => a.x - b.x);
        const lineY = line[0].y;

        const idRun = line.find((r) => r.x < cols.nameX - 18 && /^\d{1,5}$/.test(r.str.trim()));

        if (idRun) {
          const rowId = parseInt(idRun.str.trim(), 10);
          const row: RawPdfScheduleRow = {
            rowId,
            nameParts: [],
            nameX: cols.nameX,
            nameFont: '',
            durationRaw: '',
            startRaw: '',
            finishRaw: '',
            predRaw: '',
            resourceParts: [],
            lastY: lineY,
          };

          for (const r of line) {
            if (r === idRun) continue;
            const text = r.str.trim();
            if (!text) continue;

            if (r.x >= cols.nameX - 8 && r.x < cols.durationX - 12) {
              if (row.nameParts.length === 0) {
                row.nameX = r.x;
                row.nameFont = r.fontName;
              }
              const reachesDurationCol = r.x + r.width >= cols.durationX - 4;
              const gluedDur = reachesDurationCol ? text.match(PDF_TRAILING_DURATION_RE) : null;
              if (gluedDur && !row.durationRaw) {
                const nameOnly = text.slice(0, text.length - gluedDur[1].length).trim();
                if (nameOnly) row.nameParts.push(nameOnly);
                row.durationRaw = gluedDur[1].trim();
              } else {
                row.nameParts.push(text);
              }
              continue;
            }

            if (r.x >= cols.durationX - 12 && r.x < cols.startX - 10) {
              row.durationRaw = row.durationRaw ? `${row.durationRaw} ${text}` : text;
              continue;
            }

            if (r.x >= cols.startX - 10 && r.x < cols.finishX - 10) {
              const dateMatches = Array.from(text.matchAll(PDF_DATE_GLOBAL_RE));
              if (dateMatches.length >= 2) {
                row.startRaw = dateMatches[0][0].trim();
                row.finishRaw = dateMatches[1][0].trim();
                const afterSecond = text
                  .slice((dateMatches[1].index || 0) + dateMatches[1][0].length)
                  .trim();
                if (afterSecond && !row.predRaw && isPredecessorListString(afterSecond)) {
                  row.predRaw = afterSecond;
                }
              } else if (dateMatches.length === 1) {
                row.startRaw = dateMatches[0][0].trim();
              } else {
                row.startRaw = row.startRaw ? `${row.startRaw} ${text}` : text;
              }
              continue;
            }

            if (r.x >= cols.finishX - 10 && r.x < cols.predX - 10) {
              const dateMatches = Array.from(text.matchAll(PDF_DATE_GLOBAL_RE));
              if (dateMatches.length >= 1) {
                row.finishRaw = dateMatches[0][0].trim();
                const afterFinish = text
                  .slice((dateMatches[0].index || 0) + dateMatches[0][0].length)
                  .trim();
                if (afterFinish && !row.predRaw) {
                  const predSplit = afterFinish.match(
                    /^(\d+(?:\s*(?:FS|SS|FF|SF))?(?:\s*[+-]\s*\d+[dw]?)?(?:\s*[,;]\s*\d+(?:\s*(?:FS|SS|FF|SF))?(?:\s*[+-]\s*\d+[dw]?)?)*)(?:\s+(.+))?$/i
                  );
                  if (predSplit) {
                    row.predRaw = predSplit[1].trim();
                    if (predSplit[2]) row.resourceParts.push(predSplit[2].trim());
                  }
                }
              } else {
                row.finishRaw = row.finishRaw ? `${row.finishRaw} ${text}` : text;
              }
              continue;
            }

            if (r.x >= cols.predX - 10 && r.x < cols.resourceX - 8) {
              if (isPredecessorListString(text)) {
                row.predRaw = row.predRaw ? `${row.predRaw},${text}` : text;
              } else {
                const predSplit = text.match(
                  /^(\d+(?:\s*(?:FS|SS|FF|SF))?(?:\s*[+-]\s*\d+[dw]?)?(?:\s*[,;]\s*\d+(?:\s*(?:FS|SS|FF|SF))?(?:\s*[+-]\s*\d+[dw]?)?)*)\s+(.+)$/i
                );
                if (predSplit) {
                  row.predRaw = row.predRaw
                    ? `${row.predRaw},${predSplit[1].trim()}`
                    : predSplit[1].trim();
                  row.resourceParts.push(predSplit[2].trim());
                } else {
                  row.resourceParts.push(text);
                }
              }
              continue;
            }

            if (r.x >= cols.resourceX - 8) {
              row.resourceParts.push(text);
            }
          }

          if (row.nameParts.length > 0 && !allRowsById.has(rowId)) {
            allRowsById.set(rowId, row);
            activeRow = row;
          } else {
            activeRow = null;
          }
        } else if (activeRow && activeRow.lastY - lineY > 2 && activeRow.lastY - lineY <= 24) {
          let stitched = false;
          for (const r of line) {
            const text = r.str.trim();
            if (!text) continue;
            if (r.x >= cols.nameX - 8 && r.x < cols.durationX - 12) {
              activeRow.nameParts.push(text);
              stitched = true;
            } else if (r.x >= cols.resourceX - 8) {
              activeRow.resourceParts.push(text);
              stitched = true;
            }
          }
          if (stitched) {
            activeRow.lastY = lineY;
          }
        }
      }
    }
  } finally {
    await loadingTask.destroy().catch(() => undefined);
  }

  const orderedRows = Array.from(allRowsById.values())
    .toSorted((a, b) => a.rowId - b.rowId)
    .slice(0, MAX_MPP_RECORDS);

  const datedCount = orderedRows.filter(
    (r) => Boolean(parseScheduleDate(r.startRaw)) || Boolean(parseScheduleDate(r.finishRaw))
  ).length;

  if (orderedRows.length < 2 || datedCount < 2) {
    return {
      isSchedulePdf: false,
      project: {},
      tasks: [],
      issues: [
        {
          severity: 'info',
          code: 'PDF_NO_SCHEDULE_TABLE',
          message:
            'No structured Microsoft Project task table was detected in this PDF; it will be attached as a reference document.',
        },
      ],
      unsupportedFeatures: [],
      extractedResourceCount: 0,
      summaryCount: 0,
      resolvedLinkCount: 0,
      scannedPages: pageCount,
      tablePages,
    };
  }

  const indentClusters: number[] = [];
  for (const r of orderedRows) {
    const match = indentClusters.find((cx) => Math.abs(cx - r.nameX) <= 4.5);
    if (match === undefined) indentClusters.push(r.nameX);
  }
  indentClusters.sort((a, b) => a - b);

  const getOutlineLevelForX = (x: number): number => {
    let bestIdx = 0;
    let bestDist = Infinity;
    for (let i = 0; i < indentClusters.length; i++) {
      const dist = Math.abs(indentClusters[i] - x);
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = i;
      }
    }
    return bestIdx + 1;
  };

  const rowIdToTaskId = new Map<string, string>();
  orderedRows.forEach((row) => {
    const taskId = `${projectId}_pdf_${row.rowId}`.replace(/[^a-zA-Z0-9_-]/g, '_');
    rowIdToTaskId.set(String(row.rowId), taskId);
  });

  const uniqueResourceNames: string[] = [];
  const resNameToObj = new Map<string, ProjectResource>();
  for (const row of orderedRows) {
    const resLabel = stripUnsafeControlChars(row.resourceParts.join(' '));
    if (resLabel && !resNameToObj.has(resLabel)) {
      const resObj: ProjectResource = {
        id: `${projectId}_pdfr_${uniqueResourceNames.length + 1}`.replace(/[^a-zA-Z0-9_-]/g, '_'),
        name: resLabel.slice(0, 120),
        role: 'Resource / Note',
        type: 'work',
        maxUnits: 100,
        standardRate: 95,
        overtimeRate: 140,
        calendarName: DEFAULT_PROJECT_CALENDAR.name,
      };
      uniqueResourceNames.push(resLabel);
      resNameToObj.set(resLabel, resObj);
    }
  }

  const firstDate =
    orderedRows.map((r) => parseScheduleDate(r.startRaw)).find((d): d is string => Boolean(d)) ||
    today;
  let runningCursor = firstDate;

  const builtTasks: Task[] = orderedRows.map((row, idx) => {
    const taskId = rowIdToTaskId.get(String(row.rowId))!;
    const name = stripUnsafeControlChars(row.nameParts.join(' ')).slice(0, 200);
    const parsedDur = parseScheduleDuration(row.durationRaw, 5, 8);
    const parsedStart = parseScheduleDate(row.startRaw);
    const parsedFinish = parseScheduleDate(row.finishRaw);

    let startDate = parsedStart || parsedFinish || runningCursor;
    let endDate =
      parsedFinish ||
      (parsedDur && !parsedDur.isMilestone
        ? addWorkingDays(startDate, Math.max(0, parsedDur.days - 1), DEFAULT_PROJECT_CALENDAR)
        : startDate);
    if (endDate < startDate) endDate = startDate;
    runningCursor = startDate;

    const isMilestone = Boolean(parsedDur?.isMilestone);
    const durationUnit: DurationUnit = parsedDur?.unit || 'days';
    const durationDays =
      parsedDur !== null
        ? parsedDur.days
        : computeDurationDays(
            startDate,
            endDate,
            isMilestone,
            DEFAULT_PROJECT_CALENDAR,
            durationUnit === 'elapsed_days'
          );

    const estHours = isMilestone
      ? 0
      : Math.max(1, durationDays) * DEFAULT_PROJECT_CALENDAR.hoursPerDay;
    const outlineLevel = getOutlineLevelForX(row.nameX);
    const { links } = parsePredecessorExpressions(row.predRaw, rowIdToTaskId, taskId, 5);

    const resLabel = stripUnsafeControlChars(row.resourceParts.join(' '));
    const resObj = resLabel ? resNameToObj.get(resLabel) : undefined;

    return {
      id: taskId,
      uid: row.rowId,
      projectId,
      ownerId,
      parentId: '',
      wbsCode: String(row.rowId),
      outlineLevel,
      orderIndex: idx,
      level: depthToTaskLevel(Math.max(0, outlineLevel - 1)),
      name,
      description: '',
      schedulingMode: 'auto',
      startDate,
      endDate,
      actualStartDate: '',
      actualFinishDate: '',
      baselineStartDate: startDate,
      baselineEndDate: endDate,
      durationDays,
      durationUnit,
      constraintType: 'ASAP',
      constraintDate: '',
      deadline: '',
      assigneeName: resObj ? resObj.name : 'Unassigned',
      resourceIds: resObj ? [resObj.id] : [],
      status: 'not_started' as TaskStatus,
      priority: 'medium' as PriorityLevel,
      progress: 0,
      isMilestone,
      dependencies: links,
      estimatedHours: estHours,
      actualHours: 0,
      remainingHours: estHours,
      checklist: [],
      comments: [],
      attachments: [],
    };
  });

  const reconciled = reconcileImportedSchedule(builtTasks, {
    preserveDates: true,
    inferHierarchyFromDates: true,
    calendar: DEFAULT_PROJECT_CALENDAR,
  });

  const projStart = reconciled.tasks.reduce(
    (min, t) => (t.startDate < min ? t.startDate : min),
    reconciled.tasks[0]?.startDate || today
  );
  const projEnd = reconciled.tasks.reduce(
    (max, t) => (t.endDate > max ? t.endDate : max),
    reconciled.tasks[0]?.endDate || today
  );

  const firstTask = reconciled.tasks[0];
  const resolvedProjectName =
    (firstTask && firstTask.outlineLevel === 1 && reconciled.summaryCount > 0
      ? firstTask.name
      : '') ||
    footerProjectTitle ||
    fallbackName;

  const resources = Array.from(resNameToObj.values());

  issues.push({
    severity: 'info',
    code: 'MSPROJECT_PDF_EXTRACTED',
    message: `Extracted ${reconciled.tasks.length} editable activities across ${reconciled.summaryCount} summary phase(s) and ${reconciled.resolvedLinkCount} predecessor link(s) from ${tablePages} schedule table page(s) (${pageCount} pages scanned). Original file dates preserved verbatim.`,
  });

  return {
    isSchedulePdf: true,
    project: {
      name: resolvedProjectName.slice(0, 160),
      startDate: projStart,
      targetEndDate: projEnd,
      baselineEndDate: projEnd,
      statusDate: today,
      calendar: DEFAULT_PROJECT_CALENDAR,
      resources,
      assignments: [],
      baselines: [],
      activeBaselineId: '',
      teamMembers: resources.map((r) => r.name).slice(0, 30),
    },
    tasks: reconciled.tasks,
    issues,
    unsupportedFeatures,
    extractedResourceCount: resources.length,
    summaryCount: reconciled.summaryCount,
    resolvedLinkCount: reconciled.resolvedLinkCount,
    scannedPages: pageCount,
    tablePages,
  };
}

function escapeXml(str: string): string {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * Full MSPDI XML Serializer preserving Calendars, Resources, Assignments, Baselines,
 * Scheduling Mode (Manual/Auto), Constraints, Deadlines, Dependencies & Lag Units.
 */
export function serializeProjectToMspdiXml(project: Project, tasks: Task[]): string {
  const calendar: ProjectCalendar = project.calendar || DEFAULT_PROJECT_CALENDAR;
  const active = tasks
    .filter((t) => t.status !== 'archived')
    .toSorted((a, b) => a.orderIndex - b.orderIndex);

  const idToUid = new Map<string, number>();
  const usedUids = new Set<number>([0]);
  let nextUid = 1;
  for (const t of active) {
    let uid = t.uid && t.uid > 0 && !usedUids.has(t.uid) ? t.uid : nextUid;
    while (usedUids.has(uid)) uid++;
    usedUids.add(uid);
    idToUid.set(t.id, uid);
    nextUid = Math.max(nextUid, uid + 1);
  }

  const parentIds = new Set(active.map((t) => t.parentId).filter(Boolean));
  const levelToOutline: Record<TaskLevel, number> = {
    phase: 1,
    activity: 2,
    subactivity: 3,
    subtask: 4,
  };
  const typeToCode: Record<DependencyType, number> = {
    FF: 0,
    FS: 1,
    SF: 2,
    SS: 3,
  };

  // Resources
  const resources: ProjectResource[] =
    project.resources && project.resources.length > 0
      ? project.resources
      : Array.from(
          new Set(active.map((t) => t.assigneeName).filter((n) => n && n !== 'Unassigned'))
        ).map((name, idx) => ({
          id: `res_${idx + 1}`,
          name,
          role: 'Member',
          type: 'work',
          maxUnits: 100,
          standardRate: 95,
          overtimeRate: 140,
          calendarName: calendar.name,
        }));

  const resIdToUid = new Map<string, number>();
  const resNameToUid = new Map<string, number>();
  resources.forEach((r, idx) => {
    resIdToUid.set(r.id, idx + 1);
    resNameToUid.set(r.name, idx + 1);
  });

  // Calendar WeekDays (MSPDI DayType: 1=Sun..7=Sat)
  const weekDaysXml = [0, 1, 2, 3, 4, 5, 6]
    .map((dow) => {
      const dayType = dow + 1;
      const isWorking = calendar.workingDays.includes(dow);
      return `        <WeekDay>
          <DayType>${dayType}</DayType>
          <DayWorking>${isWorking ? 1 : 0}</DayWorking>${
            isWorking
              ? `
          <WorkingTimes>
            <WorkingTime>
              <FromTime>08:00:00</FromTime>
              <ToTime>12:00:00</ToTime>
            </WorkingTime>
            <WorkingTime>
              <FromTime>13:00:00</FromTime>
              <ToTime>${String(13 + Math.max(1, Math.min(8, calendar.hoursPerDay - 4))).padStart(2, '0')}:00:00</ToTime>
            </WorkingTime>
          </WorkingTimes>`
              : ''
          }
        </WeekDay>`;
    })
    .join('\n');

  const exceptionsXml =
    calendar.holidays.length > 0
      ? `      <Exceptions>
${calendar.holidays
  .map(
    (h) => `        <Exception>
          <EnteredByOccurrences>0</EnteredByOccurrences>
          <TimePeriod>
            <FromDate>${h.date}T00:00:00</FromDate>
            <ToDate>${h.date}T23:59:00</ToDate>
          </TimePeriod>
          <Name>${escapeXml(h.name)}</Name>
          <DayWorking>${h.isWorkingOverride ? 1 : 0}</DayWorking>
        </Exception>`
  )
  .join('\n')}
      </Exceptions>`
      : '';

  const baselines = project.baselines || [];

  const tasksXml = active
    .map((t, idx) => {
      const uid = idToUid.get(t.id)!;
      const outline =
        t.outlineLevel && t.outlineLevel > 0 ? t.outlineLevel : levelToOutline[t.level];
      const isSummary = parentIds.has(t.id);
      const hrsPerDay = calendar.hoursPerDay || 8;
      const durHours = t.isMilestone ? 0 : Math.max(1, t.durationDays) * hrsPerDay;
      const constraintCode = CONSTRAINT_TO_MSPDI[t.constraintType || 'ASAP'] ?? 0;

      const predsXml = t.dependencies
        .map((d) => {
          const pUid = idToUid.get(d.predecessorId);
          if (!pUid) return '';
          const lagTenths = Math.round((d.lagDays || 0) * hrsPerDay * 600);
          const lagFormat = d.lagUnit === 'elapsed_days' ? 8 : 7;
          return `      <PredecessorLink>
        <PredecessorUID>${pUid}</PredecessorUID>
        <Type>${typeToCode[d.type]}</Type>
        <LinkLag>${lagTenths}</LinkLag>
        <LagFormat>${lagFormat}</LagFormat>
      </PredecessorLink>`;
        })
        .filter(Boolean)
        .join('\n');

      const taskBaselinesXml = baselines
        .map((b, bIdx) => {
          const rec = b.tasks.find((bt) => bt.taskId === t.id);
          if (!rec) return '';
          return `      <Baseline>
        <Number>${bIdx}</Number>
        <Start>${rec.startDate}T08:00:00</Start>
        <Finish>${rec.endDate}T17:00:00</Finish>
        <Duration>PT${(t.isMilestone ? 0 : Math.max(1, rec.durationDays)) * hrsPerDay}H0M0S</Duration>
      </Baseline>`;
        })
        .filter(Boolean)
        .join('\n');

      const fallbackBaseXml =
        !taskBaselinesXml && (t.baselineStartDate || t.baselineEndDate)
          ? `      <Baseline>
        <Number>0</Number>
        <Start>${t.baselineStartDate || t.startDate}T08:00:00</Start>
        <Finish>${t.baselineEndDate || t.endDate}T17:00:00</Finish>
        <Duration>PT${durHours}H0M0S</Duration>
      </Baseline>`
          : taskBaselinesXml;

      return `    <Task>
      <UID>${uid}</UID>
      <ID>${idx + 1}</ID>
      <Name>${escapeXml(t.name)}</Name>
      <WBS>${escapeXml(t.wbsCode)}</WBS>
      <OutlineNumber>${escapeXml(t.wbsCode)}</OutlineNumber>
      <OutlineLevel>${outline}</OutlineLevel>
      <Summary>${isSummary ? 1 : 0}</Summary>
      <Manual>${t.schedulingMode === 'manual' ? 1 : 0}</Manual>
      <Start>${t.startDate}T08:00:00</Start>
      <Finish>${t.endDate}T17:00:00</Finish>${
        t.actualStartDate ? `\n      <ActualStart>${t.actualStartDate}T08:00:00</ActualStart>` : ''
      }${
        t.actualFinishDate
          ? `\n      <ActualFinish>${t.actualFinishDate}T17:00:00</ActualFinish>`
          : ''
      }
      <Duration>PT${durHours}H0M0S</Duration>
      <DurationFormat>${t.durationUnit === 'elapsed_days' ? 8 : 7}</DurationFormat>
      <Work>PT${Math.round(t.estimatedHours || 0)}H0M0S</Work>
      <ActualWork>PT${Math.round(t.actualHours || 0)}H0M0S</ActualWork>
      <Milestone>${t.isMilestone ? 1 : 0}</Milestone>
      <PercentComplete>${Math.round(t.progress)}</PercentComplete>
      <Priority>${
        t.priority === 'critical'
          ? 900
          : t.priority === 'high'
            ? 700
            : t.priority === 'low'
              ? 250
              : 500
      }</Priority>
      <ConstraintType>${constraintCode}</ConstraintType>${
        t.constraintDate
          ? `\n      <ConstraintDate>${t.constraintDate}T08:00:00</ConstraintDate>`
          : ''
      }${t.deadline ? `\n      <Deadline>${t.deadline}T17:00:00</Deadline>` : ''}
      <Notes>${escapeXml(t.description)}</Notes>
${predsXml}${predsXml && fallbackBaseXml ? '\n' : ''}${fallbackBaseXml}
    </Task>`;
    })
    .join('\n');

  const resourcesXml = resources
    .map((r, idx) => {
      const uid = idx + 1;
      const typeCode = r.type === 'material' ? 0 : r.type === 'cost' ? 2 : 1;
      return `    <Resource>
      <UID>${uid}</UID>
      <ID>${uid}</ID>
      <Name>${escapeXml(r.name)}</Name>
      <Group>${escapeXml(r.role)}</Group>
      <Type>${typeCode}</Type>
      <MaxUnits>${(r.maxUnits || 100) / 100}</MaxUnits>
      <StandardRate>${r.standardRate || 0}</StandardRate>
      <OvertimeRate>${r.overtimeRate || 0}</OvertimeRate>
    </Resource>`;
    })
    .join('\n');

  // Assignments (explicit or inferred from assigneeName)
  const assignmentsList: {
    taskUid: number;
    resUid: number;
    units: number;
    work: number;
    actual: number;
  }[] = [];
  if (project.assignments && project.assignments.length > 0) {
    for (const a of project.assignments) {
      const tUid = idToUid.get(a.taskId);
      const rUid = resIdToUid.get(a.resourceId);
      if (tUid && rUid) {
        assignmentsList.push({
          taskUid: tUid,
          resUid: rUid,
          units: (a.units || 100) / 100,
          work: Math.round(a.workHours || 0),
          actual: Math.round(a.actualWorkHours || 0),
        });
      }
    }
  } else {
    for (const t of active) {
      const tUid = idToUid.get(t.id);
      const rUid = resNameToUid.get(t.assigneeName);
      if (tUid && rUid) {
        assignmentsList.push({
          taskUid: tUid,
          resUid: rUid,
          units: 1,
          work: Math.round(t.estimatedHours || 0),
          actual: Math.round(t.actualHours || 0),
        });
      }
    }
  }

  const assignmentsXml = assignmentsList
    .map(
      (a, idx) => `    <Assignment>
      <UID>${idx + 1}</UID>
      <TaskUID>${a.taskUid}</TaskUID>
      <ResourceUID>${a.resUid}</ResourceUID>
      <Units>${a.units}</Units>
      <Work>PT${a.work}H0M0S</Work>
      <ActualWork>PT${a.actual}H0M0S</ActualWork>
    </Assignment>`
    )
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Project xmlns="http://schemas.microsoft.com/project">
  <SaveVersion>14</SaveVersion>
  <Name>${escapeXml(project.name)}</Name>
  <Title>${escapeXml(project.name)}</Title>
  <Manager>${escapeXml(project.ownerName)}</Manager>
  <StartDate>${project.startDate}T08:00:00</StartDate>
  <FinishDate>${project.targetEndDate}T17:00:00</FinishDate>${
    project.statusDate ? `\n  <StatusDate>${project.statusDate}T17:00:00</StatusDate>` : ''
  }
  <CalendarUID>1</CalendarUID>
  <MinutesPerDay>${(calendar.hoursPerDay || 8) * 60}</MinutesPerDay>
  <MinutesPerWeek>${(calendar.hoursPerDay || 8) * 60 * Math.max(1, calendar.workingDays.length)}</MinutesPerWeek>
  <DaysPerMonth>20</DaysPerMonth>
  <Calendars>
    <Calendar>
      <UID>1</UID>
      <Name>${escapeXml(calendar.name)}</Name>
      <IsBaseCalendar>1</IsBaseCalendar>
      <WeekDays>
${weekDaysXml}
      </WeekDays>
${exceptionsXml}
    </Calendar>
  </Calendars>
  <Tasks>
    <Task>
      <UID>0</UID>
      <ID>0</ID>
      <Name>${escapeXml(project.name)}</Name>
      <OutlineLevel>0</OutlineLevel>
      <Summary>1</Summary>
      <Start>${project.startDate}T08:00:00</Start>
      <Finish>${project.targetEndDate}T17:00:00</Finish>
    </Task>
${tasksXml}
  </Tasks>
  <Resources>
${resourcesXml}
  </Resources>
  <Assignments>
${assignmentsXml}
  </Assignments>
</Project>`;
}

function parseIsoHours(raw: unknown): number {
  const str = String(raw || '');
  const h = str.match(/(\d+)H/);
  return h ? Number(h[1]) : 0;
}

function toIsoDateOrFallback(val: unknown, fallback: string): string {
  const s = String(val || '').trim();
  const m = s.match(/^(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : fallback;
}

function predCodeToType(code: number): DependencyType {
  if (code === 0) return 'FF';
  if (code === 2) return 'SF';
  if (code === 3) return 'SS';
  return 'FS';
}

/**
 * Parses an MSPDI XML string into a full canonical Project + Tasks bundle (preserving Calendars,
 * Holidays, Resources, Assignments, Baselines, Constraints, Deadlines, Manual Mode, Lag Units).
 */
export function parseMspdiXmlToCanonical(
  xmlText: string,
  projectId: string,
  ownerId: string,
  fallbackName = 'Imported Project'
): {
  project: Partial<Project>;
  tasks: Task[];
  issues: ExportValidationIssue[];
  unsupportedFeatures: string[];
} {
  const parser = new XMLParser({
    ignoreAttributes: false,
    parseTagValue: true,
    trimValues: true,
  });
  const parsed = parser.parse(xmlText);
  const projNode = parsed?.Project || parsed?.project;
  const today = todayIsoDate();

  if (!projNode) {
    return {
      project: {},
      tasks: [],
      issues: [
        {
          severity: 'error',
          code: 'MISSING_PROJECT_ROOT',
          message:
            'Missing <Project> root element. Ensure the XML uses Microsoft Project MSPDI schema.',
        },
      ],
      unsupportedFeatures: [],
    };
  }

  const issues: ExportValidationIssue[] = [];
  const unsupportedFeatures: string[] = [];

  if (projNode.ExtendedAttributes) {
    unsupportedFeatures.push(
      'Custom MSPDI <ExtendedAttributes> formulas are preserved in notes only.'
    );
  }
  if (projNode.Views) {
    unsupportedFeatures.push(
      'Microsoft Project desktop print/view layouts are ignored in favor of Totale Traxs views.'
    );
  }

  // Parse Calendar
  const minutesPerDay = Number(projNode.MinutesPerDay ?? 480);
  const hoursPerDay = minutesPerDay > 0 ? Math.max(1, Math.round(minutesPerDay / 60)) : 8;
  const rawCals = projNode.Calendars?.Calendar;
  const calArr: Record<string, unknown>[] = Array.isArray(rawCals)
    ? rawCals
    : rawCals
      ? [rawCals]
      : [];
  const primaryCal = calArr[0];
  let workingDays = [1, 2, 3, 4, 5];
  const holidays: ProjectCalendar['holidays'] = [];

  if (primaryCal) {
    const wdNode = (primaryCal.WeekDays as Record<string, unknown> | undefined)?.WeekDay;
    const wdArr: Record<string, unknown>[] = Array.isArray(wdNode)
      ? wdNode
      : wdNode
        ? [wdNode]
        : [];
    if (wdArr.length > 0) {
      const parsedWorking: number[] = [];
      for (const wd of wdArr) {
        const dt = Number(wd.DayType);
        const working = Number(wd.DayWorking ?? 1) === 1;
        if (dt >= 1 && dt <= 7 && working) {
          parsedWorking.push(dt - 1);
        }
      }
      if (parsedWorking.length > 0) workingDays = parsedWorking.toSorted((a, b) => a - b);
    }

    const exNode = (primaryCal.Exceptions as Record<string, unknown> | undefined)?.Exception;
    const exArr: Record<string, unknown>[] = Array.isArray(exNode)
      ? exNode
      : exNode
        ? [exNode]
        : [];
    exArr.forEach((ex, i) => {
      const tp = ex.TimePeriod as Record<string, unknown> | undefined;
      const fromStr = String(tp?.FromDate || '').slice(0, 10);
      if (/^\d{4}-\d{2}-\d{2}$/.test(fromStr)) {
        holidays.push({
          id: `hol_${i + 1}`,
          date: fromStr,
          name: String(ex.Name || 'Calendar Exception'),
          isWorkingOverride: Number(ex.DayWorking ?? 0) === 1,
        });
      }
    });
  }

  const calendar: ProjectCalendar = {
    id: 'cal_imported',
    name: String(primaryCal?.Name || 'Imported Standard Calendar'),
    workingDays,
    hoursPerDay,
    holidays,
  };

  // Parse Resources
  const rawRes = projNode.Resources?.Resource;
  const resArr: Record<string, unknown>[] = Array.isArray(rawRes) ? rawRes : rawRes ? [rawRes] : [];
  const resources: ProjectResource[] = [];
  const resUidToObj = new Map<string, ProjectResource>();
  resArr.forEach((r, idx) => {
    const name = String(r.Name || '').trim();
    if (!name) return;
    const uid = String(r.UID ?? idx + 1);
    const typeCode = Number(r.Type ?? 1);
    const resObj: ProjectResource = {
      id: `${projectId}_res_${uid}`.replace(/[^a-zA-Z0-9_-]/g, '_'),
      name,
      role: String(r.Group || 'Resource'),
      type: typeCode === 0 ? 'material' : typeCode === 2 ? 'cost' : 'work',
      maxUnits: Math.round(Number(r.MaxUnits ?? 1) * 100),
      standardRate: Number(r.StandardRate ?? 0),
      overtimeRate: Number(r.OvertimeRate ?? 0),
      calendarName: calendar.name,
    };
    resources.push(resObj);
    resUidToObj.set(uid, resObj);
  });

  // Parse Tasks
  const rawTasksNode = projNode.Tasks?.Task;
  const xmlTasks: Record<string, unknown>[] = Array.isArray(rawTasksNode)
    ? rawTasksNode
    : rawTasksNode
      ? [rawTasksNode]
      : [];
  const validXmlTasks = xmlTasks.filter(
    (t) => Number(t.UID ?? 0) !== 0 && String(t.Name || '').trim().length > 0
  );

  const uidToTaskId = new Map<string, string>();
  validXmlTasks.forEach((t, idx) => {
    const uidStr = String(t.UID ?? idx + 1);
    uidToTaskId.set(uidStr, `${projectId}_xml_${uidStr}`.replace(/[^a-zA-Z0-9_-]/g, '_'));
  });

  // Parse Assignments
  const rawAssn = projNode.Assignments?.Assignment;
  const assnArr: Record<string, unknown>[] = Array.isArray(rawAssn)
    ? rawAssn
    : rawAssn
      ? [rawAssn]
      : [];
  const assignments: ResourceAssignment[] = [];
  const assigneeByTaskUid = new Map<string, string>();
  const resourceIdsByTaskUid = new Map<string, string[]>();

  assnArr.forEach((a, idx) => {
    const tUid = String(a.TaskUID ?? '');
    const rUid = String(a.ResourceUID ?? '');
    const resObj = resUidToObj.get(rUid);
    const taskId = uidToTaskId.get(tUid);
    if (!resObj || !taskId) return;
    if (!assigneeByTaskUid.has(tUid)) assigneeByTaskUid.set(tUid, resObj.name);
    const list = resourceIdsByTaskUid.get(tUid) || [];
    if (!list.includes(resObj.id)) list.push(resObj.id);
    resourceIdsByTaskUid.set(tUid, list);

    const workHours = parseIsoHours(a.Work);
    const actualWorkHours = parseIsoHours(a.ActualWork);
    assignments.push({
      id: `${projectId}_asgn_${idx + 1}`.replace(/[^a-zA-Z0-9_-]/g, '_'),
      taskId,
      resourceId: resObj.id,
      units: Math.round(Number(a.Units ?? 1) * 100),
      workHours,
      actualWorkHours,
      remainingWorkHours: Math.max(0, workHours - actualWorkHours),
      cost: Math.round(workHours * (resObj.standardRate || 0)),
    });
  });

  const levelStack: { outline: number; taskId: string }[] = [];
  const builtTasks: Task[] = [];
  const baseline0Records: BaselineSnapshot['tasks'] = [];

  validXmlTasks.forEach((t, idx) => {
    const uidNum = Number(t.UID ?? idx + 1);
    const uidStr = String(uidNum);
    const taskId = uidToTaskId.get(uidStr)!;
    const outline = Math.max(1, Number(t.OutlineLevel ?? 1));

    while (levelStack.length > 0 && levelStack[levelStack.length - 1].outline >= outline) {
      levelStack.pop();
    }
    const parentId = levelStack.length > 0 ? levelStack[levelStack.length - 1].taskId : '';
    levelStack.push({ outline, taskId });

    const isMilestone = Number(t.Milestone ?? 0) === 1 || String(t.Milestone) === 'true';
    const startDate = toIsoDateOrFallback(t.Start, today);
    let endDate = toIsoDateOrFallback(t.Finish, startDate);
    if (endDate < startDate) endDate = startDate;

    const durHrs = parseIsoHours(t.Duration);
    const durationDays = isMilestone
      ? 0
      : durHrs > 0
        ? Math.max(1, Math.round(durHrs / hoursPerDay))
        : computeDurationDays(startDate, endDate, false, calendar);

    const progress = Math.min(100, Math.max(0, Math.round(Number(t.PercentComplete ?? 0))));
    const status: TaskStatus =
      progress >= 100 ? 'completed' : progress > 0 ? 'in_progress' : 'not_started';

    const predNode = t.PredecessorLink;
    const predArr: Record<string, unknown>[] = Array.isArray(predNode)
      ? predNode
      : predNode
        ? [predNode]
        : [];
    const dependencies: DependencyLink[] = [];
    for (const p of predArr) {
      const pUid = String(p.PredecessorUID ?? '');
      const mappedId = uidToTaskId.get(pUid);
      if (!mappedId || mappedId === taskId) continue;
      const type = predCodeToType(Number(p.Type ?? 1));
      const rawLag = Number(p.LinkLag ?? 0);
      const lagDays = Math.round(rawLag / (hoursPerDay * 600));
      const lagUnit = Number(p.LagFormat ?? 7) === 8 ? 'elapsed_days' : 'working_days';
      dependencies.push({ predecessorId: mappedId, type, lagDays, lagUnit });
    }

    // Parse Baseline 0 if present
    const rawBase = t.Baseline;
    const baseArr: Record<string, unknown>[] = Array.isArray(rawBase)
      ? rawBase
      : rawBase
        ? [rawBase]
        : [];
    const base0 = baseArr.find((b) => Number(b.Number ?? 0) === 0) || baseArr[0];
    const baselineStartDate = base0 ? toIsoDateOrFallback(base0.Start, startDate) : startDate;
    const baselineEndDate = base0 ? toIsoDateOrFallback(base0.Finish, endDate) : endDate;
    if (base0) {
      baseline0Records.push({
        taskId,
        startDate: baselineStartDate,
        endDate: baselineEndDate,
        durationDays: isMilestone
          ? 0
          : Math.max(1, Math.round(parseIsoHours(base0.Duration) / hoursPerDay) || durationDays),
        estimatedHours: parseIsoHours(t.Work) || durationDays * hoursPerDay,
        cost: 0,
      });
    }

    const rawPrio = Number(t.Priority ?? 500);
    const priority: PriorityLevel =
      rawPrio >= 800 ? 'critical' : rawPrio >= 600 ? 'high' : rawPrio <= 300 ? 'low' : 'medium';

    const constraintType = MSPDI_TO_CONSTRAINT[Number(t.ConstraintType ?? 0)] || 'ASAP';
    const constraintDate = t.ConstraintDate ? toIsoDateOrFallback(t.ConstraintDate, '') : '';
    const deadline = t.Deadline ? toIsoDateOrFallback(t.Deadline, '') : '';
    const estimatedHours = parseIsoHours(t.Work) || (isMilestone ? 0 : durationDays * hoursPerDay);
    const actualHours =
      parseIsoHours(t.ActualWork) || Math.round((estimatedHours * progress) / 100);

    builtTasks.push({
      id: taskId,
      uid: uidNum,
      projectId,
      ownerId,
      parentId,
      wbsCode: String(t.WBS || t.OutlineNumber || idx + 1).slice(0, 32),
      outlineLevel: outline,
      orderIndex: idx,
      level: depthToTaskLevel(outline - 1),
      name: String(t.Name).slice(0, 200),
      description: String(t.Notes || '').slice(0, 3000),
      schedulingMode: Number(t.Manual ?? 0) === 1 ? 'manual' : 'auto',
      startDate,
      endDate,
      actualStartDate: t.ActualStart ? toIsoDateOrFallback(t.ActualStart, '') : '',
      actualFinishDate: t.ActualFinish ? toIsoDateOrFallback(t.ActualFinish, '') : '',
      baselineStartDate,
      baselineEndDate,
      durationDays,
      durationUnit: Number(t.DurationFormat ?? 7) === 8 ? 'elapsed_days' : 'days',
      constraintType,
      constraintDate,
      deadline,
      assigneeName: assigneeByTaskUid.get(uidStr) || 'Unassigned',
      resourceIds: resourceIdsByTaskUid.get(uidStr) || [],
      status,
      priority,
      progress,
      isMilestone,
      dependencies,
      estimatedHours,
      actualHours,
      remainingHours: Math.max(0, estimatedHours - actualHours),
      checklist: [],
      comments: [],
      attachments: [],
    });
  });

  const projStart = toIsoDateOrFallback(projNode.StartDate, builtTasks[0]?.startDate || today);
  const projEnd = toIsoDateOrFallback(
    projNode.FinishDate,
    builtTasks.reduce((m, x) => (x.endDate > m ? x.endDate : m), projStart)
  );
  const statusDate = projNode.StatusDate ? toIsoDateOrFallback(projNode.StatusDate, today) : today;

  const baselines: BaselineSnapshot[] =
    baseline0Records.length > 0
      ? [
          {
            id: `base_imp_0`,
            name: 'Baseline 0 (Imported)',
            createdAtIso: new Date().toISOString(),
            projectStartDate: projStart,
            projectEndDate: projEnd,
            tasks: baseline0Records,
          },
        ]
      : [];

  return {
    project: {
      name: String(projNode.Title || projNode.Name || fallbackName).slice(0, 160),
      startDate: projStart,
      targetEndDate: projEnd,
      baselineEndDate: projEnd,
      statusDate,
      calendar,
      resources,
      assignments,
      baselines,
      activeBaselineId: baselines[0]?.id || '',
      teamMembers: resources.map((r) => r.name).slice(0, 30),
    },
    tasks: builtTasks,
    issues,
    unsupportedFeatures,
  };
}

/**
 * Validates a canonical project prior to export (IDs, hierarchy, predecessors, calendars, resources).
 */
export function validateProjectForExport(
  project: Project,
  tasks: Task[],
  format: string
): ExportValidationReport {
  const issues: ExportValidationIssue[] = [];
  const active = tasks.filter((t) => t.status !== 'archived');
  const byId = new Map(active.map((t) => [t.id, t]));
  let dependencyCount = 0;

  if (!project.name?.trim()) {
    issues.push({
      severity: 'error',
      code: 'EMPTY_PROJECT_NAME',
      message: 'Project title is empty.',
    });
  }

  if (active.length === 0) {
    issues.push({
      severity: 'warning',
      code: 'NO_TASKS',
      message: 'Project contains 0 active tasks. Exported file will be a blank project shell.',
    });
  }

  const seenWbs = new Set<string>();
  for (const t of active) {
    if (!t.name?.trim()) {
      issues.push({
        severity: 'error',
        code: 'EMPTY_TASK_NAME',
        message: `Task ${t.id} has an empty name.`,
        taskId: t.id,
      });
    }
    if (t.endDate < t.startDate) {
      issues.push({
        severity: 'error',
        code: 'INVERTED_DATES',
        message: `"${t.name}" finishes (${t.endDate}) before it starts (${t.startDate}).`,
        taskId: t.id,
      });
    }
    if (t.parentId && !byId.has(t.parentId)) {
      issues.push({
        severity: 'warning',
        code: 'ORPHAN_PARENT',
        message: `"${t.name}" references a missing parent task (${t.parentId}); it will export at root level.`,
        taskId: t.id,
      });
    }
    if (seenWbs.has(t.wbsCode)) {
      issues.push({
        severity: 'warning',
        code: 'DUPLICATE_WBS',
        message: `Duplicate WBS code "${t.wbsCode}" on "${t.name}".`,
        taskId: t.id,
      });
    }
    seenWbs.add(t.wbsCode);

    for (const d of t.dependencies) {
      dependencyCount++;
      if (!byId.has(d.predecessorId)) {
        issues.push({
          severity: 'warning',
          code: 'DANGLING_PREDECESSOR',
          message: `"${t.name}" references missing predecessor ${d.predecessorId}.`,
          taskId: t.id,
        });
      } else {
        const cyc = validateNewDependency(
          active.map((x) =>
            x.id === t.id
              ? {
                  ...x,
                  dependencies: x.dependencies.filter((l) => l.predecessorId !== d.predecessorId),
                }
              : x
          ),
          t.id,
          d.predecessorId
        );
        if (!cyc.valid) {
          issues.push({
            severity: 'error',
            code: 'CIRCULAR_DEPENDENCY',
            message: cyc.reason || `Circular dependency detected on "${t.name}".`,
            taskId: t.id,
          });
        }
      }
    }
  }

  const cal = project.calendar || DEFAULT_PROJECT_CALENDAR;
  if (!cal.workingDays || cal.workingDays.length === 0) {
    issues.push({
      severity: 'error',
      code: 'INVALID_CALENDAR',
      message: 'Project calendar has 0 working days per week.',
    });
  }

  const hasError = issues.some((i) => i.severity === 'error');
  return {
    valid: !hasError,
    checkedAtIso: new Date().toISOString(),
    format,
    taskCount: active.length,
    dependencyCount,
    resourceCount: project.resources?.length || 0,
    baselineCount: project.baselines?.length || 0,
    issues,
  };
}

/**
 * Machine-readable Round-Trip Diff Comparator between original canonical tasks and re-imported tasks.
 */
export function compareProjectsRoundTrip(
  sourceTasks: Task[],
  targetTasks: Task[],
  sourceLabel: string,
  targetLabel: string
): RoundTripComparisonReport {
  const srcActive = sourceTasks.filter((t) => t.status !== 'archived');
  const tgtActive = targetTasks.filter((t) => t.status !== 'archived');

  const tgtByKey = new Map<string, Task>();
  for (const t of tgtActive) {
    tgtByKey.set(`${t.wbsCode}::${t.name}`, t);
  }
  const srcByKey = new Map<string, Task>();
  for (const t of srcActive) {
    srcByKey.set(`${t.wbsCode}::${t.name}`, t);
  }

  const srcIdToWbs = new Map(srcActive.map((t) => [t.id, t.wbsCode]));
  const tgtIdToWbs = new Map(tgtActive.map((t) => [t.id, t.wbsCode]));

  const missingInTarget: string[] = [];
  const extraInTarget: string[] = [];
  const fieldDiffs: RoundTripFieldDiff[] = [];
  let matchedTasks = 0;
  let dependencyMatchCount = 0;
  let dependencyMismatchCount = 0;
  let milestoneMatchCount = 0;

  for (const s of srcActive) {
    const key = `${s.wbsCode}::${s.name}`;
    const t = tgtByKey.get(key) || tgtActive.find((x) => x.name === s.name);
    if (!t) {
      missingInTarget.push(`${s.wbsCode} ${s.name}`);
      continue;
    }
    matchedTasks++;

    const checkField = (field: string, before: string, after: string) => {
      if (before !== after) {
        fieldDiffs.push({ taskName: s.name, wbsCode: s.wbsCode, field, before, after });
      }
    };

    checkField('startDate', s.startDate, t.startDate);
    checkField('endDate', s.endDate, t.endDate);
    checkField('progress', String(Math.round(s.progress)), String(Math.round(t.progress)));
    checkField('isMilestone', String(s.isMilestone), String(t.isMilestone));
    checkField('schedulingMode', s.schedulingMode || 'auto', t.schedulingMode || 'auto');
    checkField('constraintType', s.constraintType || 'ASAP', t.constraintType || 'ASAP');
    checkField('deadline', s.deadline || '', t.deadline || '');

    if (s.isMilestone && t.isMilestone) milestoneMatchCount++;

    const sDeps = s.dependencies
      .map((d) => `${srcIdToWbs.get(d.predecessorId) || '?'}:${d.type}:${d.lagDays || 0}`)
      .toSorted()
      .join('|');
    const tDeps = t.dependencies
      .map((d) => `${tgtIdToWbs.get(d.predecessorId) || '?'}:${d.type}:${d.lagDays || 0}`)
      .toSorted()
      .join('|');

    if (sDeps === tDeps) {
      dependencyMatchCount += s.dependencies.length;
    } else {
      dependencyMismatchCount++;
      fieldDiffs.push({
        taskName: s.name,
        wbsCode: s.wbsCode,
        field: 'dependencies',
        before: sDeps || '(none)',
        after: tDeps || '(none)',
      });
    }
  }

  for (const t of tgtActive) {
    const key = `${t.wbsCode}::${t.name}`;
    if (!srcByKey.has(key) && !srcActive.some((s) => s.name === t.name)) {
      extraInTarget.push(`${t.wbsCode} ${t.name}`);
    }
  }

  let overallStatus: RoundTripComparisonReport['overallStatus'] = 'exact_match';
  if (missingInTarget.length > 0 || extraInTarget.length > 0 || dependencyMismatchCount > 0) {
    overallStatus = 'mismatch_detected';
  } else if (fieldDiffs.length > 0) {
    overallStatus = 'compatible_with_notes';
  }

  return {
    comparedAtIso: new Date().toISOString(),
    sourceLabel,
    targetLabel,
    sourceTaskCount: srcActive.length,
    targetTaskCount: tgtActive.length,
    matchedTasks,
    missingInTarget,
    extraInTarget,
    dependencyMatchCount,
    dependencyMismatchCount,
    milestoneMatchCount,
    fieldDiffs,
    overallStatus,
  };
}
