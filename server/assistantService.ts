import { GoogleGenAI, Type } from '@google/genai';
import type { AssistantProposedCommand, Project, Task } from '../src/types/project.ts';

/**
 * Server-side Intelligent Project Assistant powered by @google/genai (gemini-4-hydrogen).
 * Translates natural language project commands into structured, reviewable schedule mutations.
 * Never mutates user data directly — returns proposed changes for UI before/after preview & approval.
 */
export async function interpretNaturalLanguageCommand(
  commandText: string,
  project: Project,
  tasks: Task[]
): Promise<AssistantProposedCommand> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error(
      'GEMINI_API_KEY is not configured on the server. Add your Gemini API key in the AI Studio Secrets panel to enable natural language commands.'
    );
  }

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });

  const compactTasks = tasks
    .filter((t) => t.status !== 'archived')
    .slice(0, 120)
    .map((t) => ({
      id: t.id,
      wbs: t.wbsCode,
      name: t.name,
      start: t.startDate,
      end: t.endDate,
      dur: t.durationDays,
      status: t.status,
      progress: t.progress,
      assignee: t.assigneeName,
      milestone: t.isMilestone,
      preds: t.dependencies.map((d) => `${d.predecessorId}:${d.type}:${d.lagDays}`),
    }));

  const prompt = `You are a Microsoft Project scheduling assistant inside Totale Traxs.
Analyze the user's natural language request against the project schedule below and return ONLY valid JSON matching the schema.

Rules:
- Always match existing tasks by their exact "id" from the task list when modifying, shifting, or linking them.
- If the user asks to "move X back 5 days" or "delay X by 3 days", use mutation type "shift_task" with positive deltaDays (e.g. 5 or 3). "Move earlier / pull forward 3 days" uses negative deltaDays (-3).
- If the user asks to add a new phase or task, use mutation type "add_task" with taskName, durationDays, optional assigneeName, optional isMilestone, optional predecessorId.
- If the user asks to link two tasks, use mutation type "add_dependency" with taskId (successor), predecessorId, depType ("FS"|"SS"|"FF"|"SF"), lagDays.
- If the user asks a read-only question ("Show me all tasks blocking Launch", "Which tasks are delayed?"), set requiresApproval=false, include matching task IDs in filterResponseTaskIds, and give a crisp plainLanguageExplanation grounded strictly in the provided task data.
- Never invent task IDs that do not exist.

Project: ${project.name} (Start: ${project.startDate}, Target Finish: ${project.targetEndDate})
Tasks JSON:
${JSON.stringify(compactTasks)}

User Request:
"${commandText.slice(0, 800)}"`;

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: prompt,
    config: {
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          intent: { type: Type.STRING },
          plainLanguageExplanation: { type: Type.STRING },
          requiresApproval: { type: Type.BOOLEAN },
          filterResponseTaskIds: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
          mutations: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                type: {
                  type: Type.STRING,
                  description:
                    'One of: shift_task, update_task, add_task, add_dependency, filter_view',
                },
                taskId: { type: Type.STRING },
                taskName: { type: Type.STRING },
                deltaDays: { type: Type.NUMBER },
                durationDays: { type: Type.NUMBER },
                progress: { type: Type.NUMBER },
                status: { type: Type.STRING },
                assigneeName: { type: Type.STRING },
                predecessorId: { type: Type.STRING },
                depType: { type: Type.STRING },
                lagDays: { type: Type.NUMBER },
                parentId: { type: Type.STRING },
                isMilestone: { type: Type.BOOLEAN },
                filter: { type: Type.STRING },
              },
              required: ['type'],
            },
          },
        },
        required: ['intent', 'plainLanguageExplanation', 'requiresApproval', 'mutations'],
      },
    },
  });

  const text = response.text;
  if (!text) {
    throw new Error('Assistant returned an empty response.');
  }

  const parsed = JSON.parse(text) as AssistantProposedCommand;
  return {
    intent: parsed.intent || 'schedule_action',
    plainLanguageExplanation:
      parsed.plainLanguageExplanation || 'Proposed schedule update ready for review.',
    requiresApproval: Boolean(parsed.requiresApproval),
    mutations: Array.isArray(parsed.mutations) ? parsed.mutations : [],
    filterResponseTaskIds: Array.isArray(parsed.filterResponseTaskIds)
      ? parsed.filterResponseTaskIds
      : [],
  };
}
