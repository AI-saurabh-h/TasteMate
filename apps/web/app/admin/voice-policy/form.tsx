"use client";

import { useActionState } from "react";
import { updateVoicePolicy } from "./actions";
import type { VoicePolicy } from "./request";

function clock(value: number | null) {
  if (value === null) return "";
  return [Math.floor(value / 60), value % 60]
    .map((part) => String(part).padStart(2, "0"))
    .join(":");
}

export function VoicePolicyForm({ policy }: { policy: VoicePolicy }) {
  const [message, save, pending] = useActionState(
    updateVoicePolicy.bind(null, policy.revision),
    "",
  );
  return (
    <form action={save}>
      <fieldset key={policy.revision} disabled={pending}>
        <legend>Guest voice settings</legend>
        <p>
          <label>
            <input
              type="checkbox"
              name="paused"
              value="true"
              defaultChecked={policy.paused}
            />{" "}
            Pause guest voice
          </label>
        </p>
        <p>
          <label>
            Voice opens (IST){" "}
            <input
              name="from"
              type="time"
              defaultValue={clock(policy.opensMinute)}
            />
          </label>
        </p>
        <p>
          <label>
            Voice closes (IST){" "}
            <input
              name="to"
              type="time"
              defaultValue={clock(policy.closesMinute)}
            />
          </label>
        </p>
        <p>Leave both times blank for all-day hours.</p>
        <p>
          <label>
            Hourly voice starts{" "}
            <input
              name="hourlyStarts"
              type="number"
              min="1"
              max={policy.planHourlyStarts}
              defaultValue={policy.hourlyStarts}
              required
            />
          </label>
        </p>
        <button type="submit">
          {pending ? "Saving…" : "Save voice settings"}
        </button>
      </fieldset>
      <p role="status">{message}</p>
    </form>
  );
}
