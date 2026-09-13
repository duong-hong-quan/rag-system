"use client";

import { useState } from "react";
import { Button } from "@/modules/shared/components/ui/Button";
import { Textarea } from "@/modules/shared/components/ui/Textarea";
import { submitFeedback } from "@/modules/chat/api/queryApi";

interface FeedbackControlsProps {
  queryId: string;
}

export function FeedbackControls({ queryId }: FeedbackControlsProps) {
  const [verdict, setVerdict] = useState<"accept" | "reject" | null>(null);
  const [comment, setComment] = useState("");
  const [submitted, setSubmitted] = useState(false);

  const submit = async (chosenVerdict: "accept" | "reject") => {
    setVerdict(chosenVerdict);
    await submitFeedback({ query_id: queryId, verdict: chosenVerdict, comment: comment || undefined });
    setSubmitted(true);
  };

  if (submitted) {
    return <p className="text-xs text-fg-muted">Thanks for the feedback.</p>;
  }

  return (
    <div className="space-y-2">
      <div className="flex gap-2">
        <Button
          variant={verdict === "accept" ? "primary" : "secondary"}
          onClick={() => submit("accept")}
        >
          Accept
        </Button>
        <Button
          variant={verdict === "reject" ? "primary" : "secondary"}
          onClick={() => submit("reject")}
        >
          Reject
        </Button>
      </div>
      <Textarea
        value={comment}
        onChange={(event) => setComment(event.target.value)}
        placeholder="Optional comment…"
        rows={1}
      />
    </div>
  );
}
