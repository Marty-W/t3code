import { Atom, type AtomRegistry } from "effect/reactivity";
import {
  EMPTY_SKILL_REVIEW_QUEUE,
  removeSkillQueuedNote,
  upsertSkillQueuedNote,
  type SkillReviewQueueState,
  type SkillTriggerDraft,
} from "./skillTweak.ts";
import type { SkillQueuedNote } from "./skillTypes.ts";

const queuesAtom = Atom.make<Readonly<Record<string, SkillReviewQueueState>>>({}).pipe(
  Atom.keepAlive,
);

export const skillReviewQueueAtom = Atom.family((key: string) =>
  Atom.make((get) => get(queuesAtom)[key] ?? EMPTY_SKILL_REVIEW_QUEUE),
);

function updateQueue(
  registry: AtomRegistry.AtomRegistry,
  key: string,
  update: (queue: SkillReviewQueueState) => SkillReviewQueueState,
) {
  registry.update(queuesAtom, (queues) => {
    const next = update(queues[key] ?? EMPTY_SKILL_REVIEW_QUEUE);
    if (next.triggerDraft || next.notes.length) return { ...queues, [key]: next };
    const { [key]: _removed, ...rest } = queues;
    return rest;
  });
}

export function setSkillTriggerDraft(
  registry: AtomRegistry.AtomRegistry,
  key: string,
  draft: SkillTriggerDraft | null,
) {
  updateQueue(registry, key, (queue) => ({ ...queue, triggerDraft: draft }));
}

export function upsertSkillReviewNote(
  registry: AtomRegistry.AtomRegistry,
  key: string,
  note: SkillQueuedNote,
) {
  updateQueue(registry, key, (queue) => ({
    ...queue,
    notes: upsertSkillQueuedNote(queue.notes, note),
  }));
}

export function setSkillFulltextDraft(
  registry: AtomRegistry.AtomRegistry,
  key: string,
  file: string,
  note: SkillQueuedNote | null,
  clearTrigger = false,
) {
  updateQueue(registry, key, (queue) => {
    const remaining = queue.notes.filter(
      (item) =>
        !(
          item.file === file &&
          (item.source === "section-tweak" || item.source === "fulltext-edit")
        ),
    );
    return {
      triggerDraft: clearTrigger ? null : queue.triggerDraft,
      notes: note ? upsertSkillQueuedNote(remaining, note) : remaining,
    };
  });
}

export function removeSkillReviewNote(
  registry: AtomRegistry.AtomRegistry,
  key: string,
  noteId: string,
) {
  updateQueue(registry, key, (queue) => ({
    ...queue,
    notes: removeSkillQueuedNote(queue.notes, noteId),
  }));
}

export function clearSkillReviewQueue(registry: AtomRegistry.AtomRegistry, key: string) {
  updateQueue(registry, key, () => EMPTY_SKILL_REVIEW_QUEUE);
}
