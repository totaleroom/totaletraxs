import React, { useMemo, useState } from 'react';
import { Columns3, Plus, Tag, Trash2, Users, X } from 'lucide-react';
import {
  CustomResourceColumn,
  Project,
  ProjectResource,
  ResourceType,
  Task,
} from '../../types/project';
import { analyzeResourceWorkloads, getEffectiveProjectResources } from '../../lib/scheduler';
import { translate } from '../../lib/i18n';
import { useWorkspace } from '../../context/WorkspaceContext';
import { Tooltip } from '../ui/Tooltip';

interface ResourceSheetViewProps {
  project: Project;
  tasks: Task[];
}

export const BUILTIN_RESOURCE_COLUMNS = [
  { id: 'role', label: 'Role / Group' },
  { id: 'type', label: 'Type' },
  { id: 'maxUnits', label: 'Max Units (%)' },
  { id: 'standardRate', label: 'Std Rate ($/h)' },
  { id: 'overtimeRate', label: 'OT Rate ($/h)' },
  { id: 'assignedHours', label: 'Assigned Hrs' },
  { id: 'peakLoad', label: 'Peak Load (%)' },
  { id: 'estCost', label: 'Est Cost' },
] as const;

const BUILTIN_RESOURCE_TYPES = ['work', 'material', 'cost'] as const;

export const ResourceSheetView: React.FC<ResourceSheetViewProps> = ({ project, tasks }) => {
  const { preferences, updateProject, pushToast } = useWorkspace();
  const lang = preferences.language || 'en';
  const t = (key: string) => translate(lang, key);

  const [name, setName] = useState('');
  const [role, setRole] = useState('');
  const [type, setType] = useState<ResourceType>('work');
  const [maxUnits, setMaxUnits] = useState(100);
  const [stdRate, setStdRate] = useState(110);
  const [otRate, setOtRate] = useState(160);
  const [newCustomFieldValues, setNewCustomFieldValues] = useState<Record<string, string>>({});

  // Customization drawers/panels
  const [showColumnPanel, setShowColumnPanel] = useState(false);
  const [showTypePanel, setShowTypePanel] = useState(false);
  const [newColLabel, setNewColLabel] = useState('');
  const [newColType, setNewColType] = useState<'text' | 'number' | 'currency'>('text');
  const [newTypeName, setNewTypeName] = useState('');

  const hiddenColumns = useMemo(
    () => new Set(project.hiddenResourceColumns || []),
    [project.hiddenResourceColumns]
  );

  const customColumns: CustomResourceColumn[] = useMemo(
    () => project.customResourceColumns || [],
    [project.customResourceColumns]
  );

  const customTypes = useMemo(() => {
    const merged = new Set<string>([
      ...(preferences.defaultCustomResourceTypes || []),
      ...(project.customResourceTypes || []),
    ]);
    return Array.from(merged);
  }, [preferences.defaultCustomResourceTypes, project.customResourceTypes]);

  const allResourceTypes = useMemo(
    () => [...BUILTIN_RESOURCE_TYPES, ...customTypes],
    [customTypes]
  );

  const resources = useMemo(() => getEffectiveProjectResources(project, tasks), [project, tasks]);
  const workloads = useMemo(() => analyzeResourceWorkloads(project, tasks), [project, tasks]);
  const workloadById = useMemo(
    () => new Map(workloads.map((w) => [w.resource.id, w])),
    [workloads]
  );

  const isColVisible = (colId: string) => !hiddenColumns.has(colId);

  const toggleBuiltinColumn = async (colId: string) => {
    const next = new Set(hiddenColumns);
    if (next.has(colId)) next.delete(colId);
    else next.add(colId);
    await updateProject(project.id, { hiddenResourceColumns: Array.from(next) });
  };

  const handleAddCustomColumn = async (e: React.FormEvent) => {
    e.preventDefault();
    const label = newColLabel.trim();
    if (!label) return;
    const id = `cf_${label
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .slice(0, 20)}_${Date.now().toString(36).slice(-3)}`;
    const nextCols: CustomResourceColumn[] = [
      ...customColumns,
      { id, label: label.slice(0, 40), type: newColType },
    ];
    await updateProject(project.id, { customResourceColumns: nextCols });
    setNewColLabel('');
    pushToast('Parameter added', `Column "${label}" added to Resource Sheet.`, 'accent');
  };

  const handleRemoveCustomColumn = async (colId: string) => {
    await updateProject(project.id, {
      customResourceColumns: customColumns.filter((c) => c.id !== colId),
    });
    pushToast('Parameter removed', 'Custom resource column removed.');
  };

  const handleAddCustomType = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newTypeName.trim();
    if (!cleaned) return;
    const exists = allResourceTypes.some((rt) => rt.toLowerCase() === cleaned.toLowerCase());
    if (exists) {
      pushToast('Type already exists', `"${cleaned}" is already in the list.`, 'warning');
      return;
    }
    const next = [...(project.customResourceTypes || []), cleaned.slice(0, 40)];
    await updateProject(project.id, { customResourceTypes: next });
    setType(cleaned);
    setNewTypeName('');
    pushToast('Resource type added', `"${cleaned}" is now available in Type selector.`, 'accent');
  };

  const handleRemoveCustomType = async (typeName: string) => {
    await updateProject(project.id, {
      customResourceTypes: (project.customResourceTypes || []).filter((rt) => rt !== typeName),
    });
    if (type === typeName) setType('work');
  };

  const saveResources = async (next: ProjectResource[]) => {
    await updateProject(project.id, {
      resources: next,
      teamMembers: Array.from(new Set(next.map((r) => r.name))).slice(0, 30),
    });
  };

  const handleAddResource = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    const customFields: Record<string, string | number> = {};
    for (const col of customColumns) {
      const raw = newCustomFieldValues[col.id] ?? '';
      customFields[col.id] = col.type === 'text' ? raw : Number(raw) || 0;
    }
    const item: ProjectResource = {
      id: `res_${Date.now()}`,
      name: name.trim(),
      role: role.trim() || 'Specialist',
      type,
      maxUnits: Math.max(10, maxUnits),
      standardRate: Math.max(0, stdRate),
      overtimeRate: Math.max(0, otRate),
      calendarName: project.calendar?.name || 'Standard',
      customFields,
    };
    await saveResources([...resources, item]);
    setName('');
    setRole('');
    setNewCustomFieldValues({});
    pushToast('Resource added', `${item.name} added to Resource Sheet.`);
  };

  const handleUpdateField = (resId: string, patch: Partial<ProjectResource>) => {
    saveResources(resources.map((r) => (r.id === resId ? { ...r, ...patch } : r)));
  };

  const handleUpdateCustomField = (resId: string, colId: string, val: string | number) => {
    saveResources(
      resources.map((r) =>
        r.id === resId ? { ...r, customFields: { ...r.customFields, [colId]: val } } : r
      )
    );
  };

  const handleDelete = (resId: string) => {
    saveResources(resources.filter((r) => r.id !== resId));
  };

  return (
    <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] overflow-visible">
      {/* Header + Customization Controls */}
      <div className="px-5 py-3.5 border-b border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Users className="w-4 h-4 text-[var(--accent-primary)]" />
          <div>
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">Resource Sheet</h3>
            <p className="text-xs text-[var(--text-secondary)]">
              Show or hide any parameter column, add custom fields, or define custom resource types
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-xs text-[var(--text-secondary)] mr-1">
            {resources.length} resources
          </span>

          <Tooltip
            content="Hide/show built-in fields (Std Rate, Peak Load, etc.) or add custom columns"
            side="bottom"
          >
            <button
              type="button"
              onClick={() => {
                setShowColumnPanel((v) => !v);
                setShowTypePanel(false);
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] text-xs font-medium border transition-colors ${
                showColumnPanel
                  ? 'border-[var(--accent-primary)] bg-[var(--accent-tint)] text-[var(--accent-primary)]'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]'
              }`}
            >
              <Columns3 className="w-3.5 h-3.5" />
              <span>{t('resources.customize_columns')}</span>
            </button>
          </Tooltip>

          <Tooltip content="Add custom types beyond Work, Material, and Cost" side="bottom">
            <button
              type="button"
              onClick={() => {
                setShowTypePanel((v) => !v);
                setShowColumnPanel(false);
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] text-xs font-medium border transition-colors ${
                showTypePanel
                  ? 'border-[var(--accent-primary)] bg-[var(--accent-tint)] text-[var(--accent-primary)]'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]'
              }`}
            >
              <Tag className="w-3.5 h-3.5" />
              <span>{t('resources.manage_types')}</span>
            </button>
          </Tooltip>
        </div>
      </div>

      {/* Customize Columns & Custom Parameters Panel */}
      {showColumnPanel && (
        <div className="px-5 py-4 border-b border-[var(--border-subtle)] bg-[#FAFBFD] grid grid-cols-1 lg:grid-cols-2 gap-6 text-xs">
          <div>
            <div className="flex items-center justify-between mb-2">
              <p className="font-semibold text-[var(--text-primary)]">
                Visible Built-in Parameters
              </p>
              {hiddenColumns.size > 0 && (
                <button
                  type="button"
                  onClick={() => updateProject(project.id, { hiddenResourceColumns: [] })}
                  className="text-[11px] text-[var(--accent-primary)] hover:underline"
                >
                  Show all
                </button>
              )}
            </div>
            <div className="grid grid-cols-2 gap-2">
              {BUILTIN_RESOURCE_COLUMNS.map((col) => (
                <label
                  key={col.id}
                  className="flex items-center gap-2 p-2 bg-[var(--bg-surface)] border border-[var(--border-subtle)] cursor-pointer hover:bg-[var(--bg-surface-hover)]"
                >
                  <input
                    type="checkbox"
                    checked={isColVisible(col.id)}
                    onChange={() => toggleBuiltinColumn(col.id)}
                    className="accent-[var(--accent-primary)]"
                  />
                  <span className="text-[var(--text-primary)]">{col.label}</span>
                </label>
              ))}
            </div>
          </div>

          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <p className="font-semibold text-[var(--text-primary)]">Custom Parameter Columns</p>
              <button
                type="button"
                onClick={() => setShowColumnPanel(false)}
                className="text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleAddCustomColumn} className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={newColLabel}
                onChange={(e) => setNewColLabel(e.target.value)}
                placeholder="e.g. Vendor, Location, Daily Fee…"
                className="tactile-well flex-1 min-w-[150px] px-2.5 py-1.5"
              />
              <select
                value={newColType}
                onChange={(e) => setNewColType(e.target.value as 'text' | 'number' | 'currency')}
                className="tactile-well px-2 py-1.5"
              >
                <option value="text">Text</option>
                <option value="number">Number</option>
                <option value="currency">Currency ($)</option>
              </select>
              <button
                type="submit"
                className="tactile-btn-primary inline-flex items-center gap-1 px-3 py-1.5"
              >
                <Plus className="w-3.5 h-3.5" /> Add
              </button>
            </form>

            {customColumns.length === 0 ? (
              <p className="text-[11px] text-[var(--text-secondary)]">
                No custom parameter columns yet. Add any metric or attribute above.
              </p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {customColumns.map((col) => (
                  <div
                    key={col.id}
                    className="inline-flex items-center gap-2 px-2.5 py-1 bg-[var(--bg-surface)] border border-[var(--border-subtle)]"
                  >
                    <span className="font-medium text-[var(--text-primary)]">{col.label}</span>
                    <span className="font-mono text-[10px] text-[var(--text-secondary)] uppercase">
                      {col.type}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleRemoveCustomColumn(col.id)}
                      className="text-[var(--text-tertiary)] hover:text-red-600 dark:hover:text-red-400"
                      aria-label={`Remove ${col.label}`}
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Custom Resource Types Panel */}
      {showTypePanel && (
        <div className="px-5 py-4 border-b border-[var(--border-subtle)] bg-[#FAFBFD] space-y-3 text-xs">
          <div className="flex items-center justify-between">
            <p className="font-semibold text-[var(--text-primary)]">
              Resource Types (Built-in + Manual Custom Types)
            </p>
            <button
              type="button"
              onClick={() => setShowTypePanel(false)}
              className="text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <form
            onSubmit={handleAddCustomType}
            className="flex flex-wrap items-center gap-2 max-w-md"
          >
            <input
              type="text"
              value={newTypeName}
              onChange={(e) => setNewTypeName(e.target.value)}
              placeholder="Add custom type (e.g. Equipment, Subcontractor, Facility)…"
              className="tactile-well flex-1 min-w-[200px] px-3 py-1.5"
            />
            <button
              type="submit"
              className="tactile-btn-primary inline-flex items-center gap-1 px-3.5 py-1.5"
            >
              <Plus className="w-3.5 h-3.5" /> Add Type
            </button>
          </form>

          <div className="flex flex-wrap gap-2">
            {BUILTIN_RESOURCE_TYPES.map((bt) => (
              <span
                key={bt}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-[var(--bg-surface-hover)] border border-[var(--border-subtle)] text-[var(--text-secondary)] capitalize"
              >
                {bt} <span className="text-[10px] font-mono">(default)</span>
              </span>
            ))}
            {customTypes.map((ct) => (
              <span
                key={ct}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-[var(--bg-surface)] border border-[var(--accent-primary)]/40 text-[var(--text-primary)]"
              >
                <span>{ct}</span>
                {(project.customResourceTypes || []).includes(ct) && (
                  <button
                    type="button"
                    onClick={() => handleRemoveCustomType(ct)}
                    className="text-[var(--text-tertiary)] hover:text-red-600 dark:hover:text-red-400"
                    aria-label={`Remove ${ct}`}
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Customizable Resource Table */}
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse min-w-[680px] text-xs">
          <thead>
            <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] text-[11px] font-medium text-[var(--text-secondary)]">
              <th className="py-2.5 pl-5 pr-3">Resource Name</th>
              {isColVisible('role') && <th className="py-2.5 px-3">Role / Group</th>}
              {isColVisible('type') && <th className="py-2.5 px-3">Type</th>}
              {isColVisible('maxUnits') && (
                <th className="py-2.5 px-3 font-mono text-right">Max Units</th>
              )}
              {isColVisible('standardRate') && (
                <th className="py-2.5 px-3 font-mono text-right">Std Rate ($/h)</th>
              )}
              {isColVisible('overtimeRate') && (
                <th className="py-2.5 px-3 font-mono text-right">OT Rate ($/h)</th>
              )}
              {isColVisible('assignedHours') && (
                <th className="py-2.5 px-3 font-mono text-right">Assigned Hrs</th>
              )}
              {isColVisible('peakLoad') && (
                <th className="py-2.5 px-3 font-mono text-right">Peak Load</th>
              )}
              {isColVisible('estCost') && (
                <th className="py-2.5 px-3 font-mono text-right">Est Cost</th>
              )}
              {customColumns.map((col) => (
                <th
                  key={col.id}
                  className={`py-2.5 px-3 ${col.type !== 'text' ? 'font-mono text-right' : ''}`}
                >
                  {col.label}
                </th>
              ))}
              <th className="py-2.5 pl-2 pr-5 text-right">Act</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border-subtle)]">
            {resources.map((res) => {
              const wl = workloadById.get(res.id);
              const isOver = (wl?.overallocatedDates.length || 0) > 0;
              const estCost = Math.round((wl?.totalHours || 0) * res.standardRate);
              const typeOptions = allResourceTypes.includes(res.type)
                ? allResourceTypes
                : [...allResourceTypes, res.type];

              return (
                <tr key={res.id} className="hover:bg-[var(--bg-surface-hover)]">
                  <td className="py-2.5 pl-5 pr-3 font-medium text-[var(--text-primary)]">
                    {res.name}
                  </td>

                  {isColVisible('role') && (
                    <td className="py-2.5 px-3">
                      <input
                        type="text"
                        value={res.role}
                        onChange={(e) => handleUpdateField(res.id, { role: e.target.value })}
                        className="w-full bg-transparent border border-transparent hover:border-[var(--border-subtle)] focus:border-[var(--accent-primary)] px-1.5 py-0.5 text-[var(--text-secondary)]"
                      />
                    </td>
                  )}

                  {isColVisible('type') && (
                    <td className="py-2.5 px-3">
                      <select
                        value={res.type}
                        onChange={(e) => {
                          if (e.target.value === '__add_custom__') {
                            setShowTypePanel(true);
                            return;
                          }
                          handleUpdateField(res.id, { type: e.target.value });
                        }}
                        className="bg-transparent border border-transparent hover:border-[var(--border-subtle)] capitalize px-1 py-0.5"
                      >
                        {typeOptions.map((opt) => (
                          <option key={opt} value={opt}>
                            {opt}
                          </option>
                        ))}
                        <option value="__add_custom__">+ Add custom type…</option>
                      </select>
                    </td>
                  )}

                  {isColVisible('maxUnits') && (
                    <td className="py-2.5 px-3 font-mono text-right whitespace-nowrap">
                      <input
                        type="number"
                        min={10}
                        max={1000}
                        step={25}
                        value={res.maxUnits}
                        onChange={(e) =>
                          handleUpdateField(res.id, {
                            maxUnits: Math.max(10, Number(e.target.value) || 100),
                          })
                        }
                        className="w-16 text-right bg-transparent border border-transparent hover:border-[var(--border-subtle)] px-1 py-0.5"
                      />
                      %
                    </td>
                  )}

                  {isColVisible('standardRate') && (
                    <td className="py-2.5 px-3 font-mono text-right whitespace-nowrap">
                      $
                      <input
                        type="number"
                        min={0}
                        value={res.standardRate}
                        onChange={(e) =>
                          handleUpdateField(res.id, {
                            standardRate: Math.max(0, Number(e.target.value) || 0),
                          })
                        }
                        className="w-16 text-right bg-transparent border border-transparent hover:border-[var(--border-subtle)] px-1 py-0.5"
                      />
                    </td>
                  )}

                  {isColVisible('overtimeRate') && (
                    <td className="py-2.5 px-3 font-mono text-right whitespace-nowrap">
                      $
                      <input
                        type="number"
                        min={0}
                        value={res.overtimeRate}
                        onChange={(e) =>
                          handleUpdateField(res.id, {
                            overtimeRate: Math.max(0, Number(e.target.value) || 0),
                          })
                        }
                        className="w-16 text-right bg-transparent border border-transparent hover:border-[var(--border-subtle)] px-1 py-0.5"
                      />
                    </td>
                  )}

                  {isColVisible('assignedHours') && (
                    <td className="py-2.5 px-3 font-mono text-right tabular-nums text-[var(--text-secondary)]">
                      {wl?.totalHours ?? 0}h
                    </td>
                  )}

                  {isColVisible('peakLoad') && (
                    <td className="py-2.5 px-3 font-mono text-right tabular-nums">
                      <span
                        className={
                          isOver
                            ? 'text-red-600 dark:text-red-400 font-semibold'
                            : 'text-[var(--text-primary)]'
                        }
                      >
                        {wl?.peakUnits ?? 0}%
                      </span>
                    </td>
                  )}

                  {isColVisible('estCost') && (
                    <td className="py-2.5 px-3 font-mono text-right tabular-nums text-[var(--text-primary)]">
                      ${estCost.toLocaleString()}
                    </td>
                  )}

                  {customColumns.map((col) => {
                    const currentVal = res.customFields?.[col.id] ?? '';
                    return (
                      <td
                        key={col.id}
                        className={`py-2.5 px-3 ${col.type !== 'text' ? 'font-mono text-right whitespace-nowrap' : ''}`}
                      >
                        {col.type === 'currency' && <span className="mr-0.5">$</span>}
                        <input
                          type={col.type === 'text' ? 'text' : 'number'}
                          value={currentVal}
                          placeholder="—"
                          onChange={(e) =>
                            handleUpdateCustomField(
                              res.id,
                              col.id,
                              col.type === 'text' ? e.target.value : Number(e.target.value) || 0
                            )
                          }
                          className={`${
                            col.type === 'text' ? 'w-28' : 'w-20 text-right'
                          } bg-transparent border border-transparent hover:border-[var(--border-subtle)] focus:border-[var(--accent-primary)] px-1 py-0.5 text-[var(--text-primary)]`}
                        />
                      </td>
                    );
                  })}

                  <td className="py-2.5 pl-2 pr-5 text-right">
                    <button
                      type="button"
                      onClick={() => handleDelete(res.id)}
                      className="p-1 text-[var(--text-tertiary)] hover:text-red-600 dark:hover:text-red-400"
                      title="Remove resource"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Add Resource Form (adapts to visible built-in + custom columns) */}
      <form
        onSubmit={handleAddResource}
        className="px-5 py-3.5 border-t border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] flex flex-wrap items-center gap-2 text-xs"
      >
        <input
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="New resource name…"
          className="px-3 py-1.5 bg-[var(--bg-surface)] border border-[var(--border-subtle)] min-w-[160px]"
        />
        {isColVisible('role') && (
          <input
            type="text"
            value={role}
            onChange={(e) => setRole(e.target.value)}
            placeholder="Role / Department"
            className="px-3 py-1.5 bg-[var(--bg-surface)] border border-[var(--border-subtle)] min-w-[140px]"
          />
        )}
        {isColVisible('type') && (
          <select
            value={type}
            onChange={(e) => {
              if (e.target.value === '__add_custom__') {
                setShowTypePanel(true);
                return;
              }
              setType(e.target.value);
            }}
            className="px-2.5 py-1.5 bg-[var(--bg-surface)] border border-[var(--border-subtle)] capitalize"
          >
            {allResourceTypes.map((opt) => (
              <option key={opt} value={opt}>
                {opt}
              </option>
            ))}
            <option value="__add_custom__">+ Add custom type…</option>
          </select>
        )}
        {isColVisible('maxUnits') && (
          <input
            type="number"
            min={25}
            max={1000}
            step={25}
            value={maxUnits}
            onChange={(e) => setMaxUnits(Number(e.target.value))}
            className="w-20 px-2 py-1.5 font-mono bg-[var(--bg-surface)] border border-[var(--border-subtle)]"
            title="Max capacity %"
          />
        )}
        {isColVisible('standardRate') && (
          <input
            type="number"
            min={0}
            value={stdRate}
            onChange={(e) => setStdRate(Number(e.target.value))}
            className="w-20 px-2 py-1.5 font-mono bg-[var(--bg-surface)] border border-[var(--border-subtle)]"
            title="Standard rate $/hr"
          />
        )}
        {isColVisible('overtimeRate') && (
          <input
            type="number"
            min={0}
            value={otRate}
            onChange={(e) => setOtRate(Number(e.target.value))}
            className="w-20 px-2 py-1.5 font-mono bg-[var(--bg-surface)] border border-[var(--border-subtle)]"
            title="Overtime rate $/hr"
          />
        )}
        {customColumns.map((col) => (
          <input
            key={col.id}
            type={col.type === 'text' ? 'text' : 'number'}
            value={newCustomFieldValues[col.id] ?? ''}
            onChange={(e) =>
              setNewCustomFieldValues((prev) => ({ ...prev, [col.id]: e.target.value }))
            }
            placeholder={col.label}
            className="w-28 px-2 py-1.5 bg-[var(--bg-surface)] border border-[var(--border-subtle)]"
          />
        ))}
        <button
          type="submit"
          className="tactile-btn-primary inline-flex items-center gap-1.5 px-3.5 py-1.5"
        >
          <Plus className="w-3.5 h-3.5" /> Add Resource
        </button>
      </form>
    </div>
  );
};
