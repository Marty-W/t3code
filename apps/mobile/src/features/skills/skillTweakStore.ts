import { Atom } from "effect/reactivity";
import { appAtomRegistry } from "../../state/atom-registry";
import {
  EMPTY_SKILL_REVIEW_QUEUE,
  removeSkillQueuedNote,
  upsertSkillQueuedNote,
  type SkillReviewQueueState,
  type SkillTriggerDraft,
} from "./skillTweak";
import type { SkillQueuedNote } from "./skillTypes";

const queuesAtom = Atom.make<Readonly<Record<string, SkillReviewQueueState>>>({}).pipe(
  Atom.keepAlive,
);

export const skillReviewQueueAtom = Atom.family((key: string) =>
  Atom.make((get) => get(queuesAtom)[key] ?? EMPTY_SKILL_REVIEW_QUEUE),
);

function updateQueue(key: string, update: (queue: SkillReviewQueueState) => SkillReviewQueueState) {
  appAtomRegistry.update(queuesAtom, (queues) => {
    const next = update(queues[key] ?? EMPTY_SKILL_REVIEW_QUEUE);
    if (next.triggerDraft || next.notes.length) return { ...queues, [key]: next };
    const { [key]: _removed, ...rest } = queues;
    return rest;
  });
}

export function setSkillTriggerDraft(key: string, draft: SkillTriggerDraft | null) {
  updateQueue(key, (queue) => ({ ...queue, triggerDraft: draft }));
}

export function upsertSkillReviewNote(key: string, note: SkillQueuedNote) {
  updateQueue(key, (queue) => ({ ...queue, notes: upsertSkillQueuedNote(queue.notes, note) }));
}

export function setSkillFulltextDraft(
  key: string,
  file: string,
  note: SkillQueuedNote | null,
  clearTrigger = false,
) {
  updateQueue(key, (queue) => {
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

export function removeSkillReviewNote(key: string, noteId: string) {
  updateQueue(key, (queue) => ({ ...queue, notes: removeSkillQueuedNote(queue.notes, noteId) }));
}

export function clearSkillReviewQueue(key: string) {
  updateQueue(key, () => EMPTY_SKILL_REVIEW_QUEUE);
}
