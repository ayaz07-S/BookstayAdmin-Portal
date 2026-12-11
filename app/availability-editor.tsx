"use client";

import { useState } from "react";
import type { CalendarNight, Room } from "../lib/portal-model";

const modes = { block: "Block nights", open: "Reopen nights", rate: "Set a nightly rate", default: "Restore the default rate" };

export function AvailabilityEditor({ room, selected, current }: { room: Room; selected: string; current?: CalendarNight }) {
  const [mode, setMode] = useState<keyof typeof modes>("block");
  const [from, setFrom] = useState(selected);
  const [through, setThrough] = useState(selected);
  return <>
    <input type="hidden" name="room" value={room.id} />
    <label>First night<input type="date" name="start" value={from} required onChange={event => {
      const value = event.target.value;
      setFrom(value);
      if (!through || value > through) setThrough(value);
    }} /></label>
    <label>Last night<input type="date" name="end" min={from} value={through} required onChange={event => setThrough(event.target.value)} /></label>
    <label>Change<select name="mode" value={mode} onChange={event => setMode(event.target.value as keyof typeof modes)}>
      {Object.entries(modes).map(([key,label]) => <option key={key} value={key}>{label}</option>)}
    </select></label>
    {mode === "rate" && <label>Nightly rate (₹)<input name="rate" type="number" min="0" required defaultValue={current?.rate ?? room.nightly_rate} /></label>}
    <button className="primary">Save date changes</button>
  </>;
}
