import { CircleAlert, Info } from "lucide-react";

import { Button } from "@/components/common/controls";
import { Modal } from "@/components/common/Modal";

import type { LoadedSetupFile } from "./setupFileLoad";

/**
 * What a setup file would put on the rig, shown before anything is applied
 * (`TASKS.md#loading-a-setup-file`): each box's animal, task and how many
 * values differ from its usual start, the file's own change lines, and
 * everything that was left out. Apply replaces the round's draft and nothing
 * more: the boxes are still confirmed and flashed from the step itself.
 */
export function SetupFileReview({
  loaded,
  onApply,
  onClose,
}: {
  loaded: LoadedSetupFile | null;
  onApply: () => void;
  onClose: () => void;
}) {
  const plan = loaded?.plan;
  const fileName = loaded?.path.split(/[\\/]/).pop() ?? "";
  return (
    <Modal open={loaded !== null} onClose={onClose} title="Load setup file" size="lg">
      {plan && (
        <div className="space-y-4 text-[12px]">
          <p className="text-static">
            <span className="font-mono text-starlight">{fileName}</span>
            {plan.round !== null && ` — round ${plan.round} of the file`}
          </p>

          {plan.messages.length > 0 && (
            <ul className="space-y-1.5">
              {plan.messages.map((message, index) => (
                <li
                  key={`${index}-${message.text}`}
                  className="flex items-start gap-2"
                  style={message.level === "problem" ? { color: "var(--color-status-error)" } : undefined}
                >
                  {message.level === "problem" ? (
                    <CircleAlert size={13} strokeWidth={1.75} className="mt-px shrink-0" />
                  ) : (
                    <Info size={13} strokeWidth={1.75} className="mt-px shrink-0 text-static" />
                  )}
                  <span className={message.level === "note" ? "text-static" : undefined}>{message.text}</span>
                </li>
              ))}
            </ul>
          )}

          {plan.rows.length > 0 && (
            <ul className="divide-y divide-halo rounded-sm border border-halo">
              {plan.rows.map((row) => (
                <li key={row.mapping.box} className="px-3 py-2">
                  <div className="flex items-baseline gap-3">
                    <span className="w-12 shrink-0 font-mono text-pulsar">Box {row.mapping.box}</span>
                    <span className="w-24 shrink-0 truncate text-starlight">{row.animal}</span>
                    <span className="min-w-0 flex-1 truncate text-static">{row.task}</span>
                    <span className="shrink-0 font-mono text-[11px] text-static">
                      {row.overrideCount === 0
                        ? "defaults"
                        : `${row.overrideCount} ${row.overrideCount === 1 ? "override" : "overrides"}`}
                    </span>
                  </div>
                  {row.changes.map((line, index) => (
                    <p key={`${index}-${line}`} className="mt-1 pl-[60px] text-[11px] text-static">
                      {line}
                    </p>
                  ))}
                </li>
              ))}
            </ul>
          )}

          <div className="flex items-center justify-end gap-2">
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button variant="primary" disabled={plan.rows.length === 0} onClick={onApply}>
              Replace this round&rsquo;s boxes
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
}
