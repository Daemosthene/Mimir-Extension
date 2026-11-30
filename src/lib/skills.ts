// Skills: the user's own reusable instructions ("Turn this into a tweet thread",
// "Explain like a lawyer"…), run on any text from the side panel, the command
// palette or the right-click menu. Stored locally in this browser.
import { browser } from "wxt/browser";

export interface Skill {
  id: string;
  name: string;
  instructions: string;
  createdAt: number;
}

export const SKILLS_KEY = "skills";
export const SKILL_ACTION = "Custom"; // server action name
export const SKILLS_MAX = 30;
export const SKILL_NAME_MAX = 60;
export const SKILL_INSTRUCTIONS_MAX = 2000; // must match CUSTOM_INSTRUCTIONS_MAX on the server

export async function listSkills(): Promise<Skill[]> {
  const { [SKILLS_KEY]: skills } = await browser.storage.local.get(SKILLS_KEY);
  return Array.isArray(skills) ? (skills as Skill[]) : [];
}

export async function getSkill(id: string): Promise<Skill | undefined> {
  return (await listSkills()).find((s) => s.id === id);
}

export type SkillError = "nameRequired" | "instructionsRequired" | "tooMany" | "duplicateName";

/** Creates or updates a skill. Returns the saved skill, or the reason it can't be saved. */
export async function saveSkill(input: { id?: string; name: string; instructions: string }): Promise<Skill | SkillError> {
  const name = input.name.trim().slice(0, SKILL_NAME_MAX);
  const instructions = input.instructions.trim().slice(0, SKILL_INSTRUCTIONS_MAX);
  if (!name) return "nameRequired";
  if (!instructions) return "instructionsRequired";
  const skills = await listSkills();
  if (skills.some((s) => s.id !== input.id && s.name.toLowerCase() === name.toLowerCase())) return "duplicateName";
  const existing = input.id ? skills.find((s) => s.id === input.id) : undefined;
  if (!existing && skills.length >= SKILLS_MAX) return "tooMany";
  const skill: Skill = existing
    ? { ...existing, name, instructions }
    : { id: crypto.randomUUID(), name, instructions, createdAt: Date.now() };
  const next = existing ? skills.map((s) => (s.id === skill.id ? skill : s)) : [...skills, skill];
  await browser.storage.local.set({ [SKILLS_KEY]: next });
  return skill;
}

export async function deleteSkill(id: string): Promise<void> {
  await browser.storage.local.set({ [SKILLS_KEY]: (await listSkills()).filter((s) => s.id !== id) });
}

/** A few ready-made examples offered when the list is empty. */
export const SKILL_EXAMPLES: ReadonlyArray<{ name: string; instructions: string }> = [
  { name: "Study notes", instructions: "Turn this into concise study notes: key ideas as bullet points, important terms in bold with one-line definitions, and three self-test questions at the end." },
  { name: "Plain English", instructions: "Rewrite this in plain English for a general reader. Keep every important point, use short sentences, and explain any jargon." },
  { name: "Counter-arguments", instructions: "List the strongest counter-arguments to the main claim in this text, each with a one-sentence explanation." }
];
