// Skills view: list, create/edit form, delete, and starter examples.
import { t } from "@/lib/i18n";
import { icon } from "@/lib/icons";
import {
  deleteSkill, listSkills, saveSkill, SKILL_EXAMPLES, SKILL_INSTRUCTIONS_MAX, type Skill, type SkillError
} from "@/lib/skills";

const $ = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T;

export interface SkillsViewOptions {
  /** Whether there's text to run a skill on right now. */
  canRun: () => boolean;
  run: (skill: Skill) => void;
}

let editingId: string | undefined;

function updateCount(): void {
  $("skill-count").textContent = t("skillCount", [$<HTMLTextAreaElement>("skill-instructions").value.length, SKILL_INSTRUCTIONS_MAX]);
}

function openForm(skill?: Pick<Skill, "name" | "instructions"> & { id?: string }): void {
  editingId = skill?.id;
  $<HTMLInputElement>("skill-name").value = skill?.name ?? "";
  $<HTMLTextAreaElement>("skill-instructions").value = skill?.instructions ?? "";
  $("skill-error").textContent = "";
  $("skill-form").hidden = false;
  updateCount();
  $("skill-name").focus();
}

function closeForm(): void {
  editingId = undefined;
  $("skill-form").hidden = true;
  $("skill-new").focus();
}

const ERRORS: Record<SkillError, string> = {
  nameRequired: "skillErrorName",
  instructionsRequired: "skillErrorInstructions",
  tooMany: "skillErrorTooMany",
  duplicateName: "skillErrorDuplicate"
};

export async function renderSkills(options: SkillsViewOptions): Promise<void> {
  const skills = await listSkills();
  const list = $("skills-list");
  list.replaceChildren(...skills.map((skill) => {
    const li = document.createElement("li");
    li.className = "history-item";

    const main = document.createElement("button");
    main.type = "button";
    main.className = "history-open";
    const name = document.createElement("strong");
    name.textContent = skill.name;
    const preview = document.createElement("span");
    preview.className = "sub";
    preview.textContent = skill.instructions;
    main.append(name, preview);
    const canRun = options.canRun();
    main.title = canRun ? t("skillRunOnText", skill.name) : t("skillRunOnPage", skill.name);
    main.setAttribute("aria-label", main.title);
    main.addEventListener("click", () => options.run(skill));

    const actions = document.createElement("div");
    actions.className = "skill-actions";
    const edit = document.createElement("button");
    edit.type = "button";
    edit.className = "history-delete";
    edit.append(icon("editor", 16));
    edit.title = t("skillEdit", skill.name);
    edit.setAttribute("aria-label", edit.title);
    edit.addEventListener("click", () => openForm(skill));
    const del = document.createElement("button");
    del.type = "button";
    del.className = "history-delete";
    del.append(icon("trash", 16));
    del.title = t("skillDelete", skill.name);
    del.setAttribute("aria-label", del.title);
    del.addEventListener("click", async () => {
      if (!confirm(t("skillDeleteConfirm", skill.name))) return;
      await deleteSkill(skill.id);
      await renderSkills(options);
    });
    actions.append(edit, del);

    li.append(main, actions);
    return li;
  }));

  $("skill-examples").hidden = skills.length > 0;
  $("skill-example-buttons").replaceChildren(...SKILL_EXAMPLES.map((example) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "chip";
    b.textContent = `+ ${example.name}`;
    b.addEventListener("click", () => openForm(example));
    return b;
  }));
}

export function wireSkillsView(options: SkillsViewOptions): void {
  $("skill-new").addEventListener("click", () => openForm());
  $("skill-cancel").addEventListener("click", closeForm);
  $("skill-instructions").addEventListener("input", updateCount);
  $("skill-form").addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeForm();
  });
  $("skill-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const result = await saveSkill({
      id: editingId,
      name: $<HTMLInputElement>("skill-name").value,
      instructions: $<HTMLTextAreaElement>("skill-instructions").value
    });
    if (typeof result === "string") {
      $("skill-error").textContent = t(ERRORS[result]);
      return;
    }
    closeForm();
    await renderSkills(options);
  });
}
