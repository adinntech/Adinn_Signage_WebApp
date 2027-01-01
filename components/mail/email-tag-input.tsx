"use client";

import { useState, type ComponentProps } from "react";
import { TagInput } from "@/components/ui/tag-input";
import { useDebounced } from "@/hooks/use-debounced";
import { useContactSuggest } from "@/lib/api/mailContacts";

/** The recipient box used by every email screen: TagInput with the address-book suggestions (type "re" and see reactder@...). */
export function EmailTagInput({ onDraftChange, ...props }: Omit<ComponentProps<typeof TagInput>, "options">) {
  const [draft, setDraft] = useState("");
  // The text after the last comma is the address being typed.
  const typed = draft.split(",").pop()!.trim();
  const term = useDebounced(typed, 200);
  const q = useContactSuggest(props.disabled ? "" : term);
  // "No matching contacts" only once the search for the current text has come back empty (not while typing / loading).
  const settled = !!term && term === typed && q.isSuccess && !q.isFetching && !q.isPlaceholderData;
  return (
    <TagInput
      {...props}
      onDraftChange={(d) => {
        setDraft(d);
        onDraftChange?.(d);
      }}
      options={(q.data ?? []).map((c) => ({ value: c.email, label: c.name, hint: c.group }))}
      emptyText={settled ? "No matching contacts" : undefined}
    />
  );
}
