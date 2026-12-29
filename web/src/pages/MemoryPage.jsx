import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { apiRequest, CONVERSATIONS_API } from "../auth/api.js";

import Skeleton from "../components/Skeleton.jsx";
import { toast, deferDelete } from "../lib/toast.js";

const MEMORY_API = CONVERSATIONS_API.replace(/conversations$/, "memory");
const FIELDS = [["profession", "Profession"], ["education", "Education"], ["skills", "Skills"], ["interests", "Interests"],
  ["goals", "Current goals"], ["style", "Preferred explanation style"], ["projects", "Active projects"]];

export default function MemoryPage() {
  const [data, setData] = useState(null);
  const [profile, setProfile] = useState({});
  const [text, setText] = useState("");
  const [edit, setEdit] = useState(null);
  const [note, setNote] = useState("");

  const call = async (options, query = "", done = "") => {
    try {
      const next = await apiRequest(`${MEMORY_API}${query}`, options);
      setData(next);
      if (!options || options.body?.profile || query === "?all=1") setProfile(next.profile);
      setNote("");
      if (done) toast(done);
      return true;
    } catch (error) { setNote(error.message); return false; }
  };
  useEffect(() => { call(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <main className="account-page account-page-wide">
      <div className="bento-page memory-page">
      <Link className="account-back" to="/profile">← Back to profile</Link>
      <div className="bento-page-head">
        <p className="account-eyebrow">AI stored data</p>
        <h1>Memory &amp; profile</h1>
      </div>
      {note && <p role="status">{note}</p>}
      {!data ? (note ? <button className="btn ghost" onClick={() => call()}>Try again</button> : <Skeleton rows={6} />) : <>
        <section className="tile">
        <label className="check">
          <input type="checkbox" checked={data.enabled} onChange={(e) => call({ method: "PATCH", body: { enabled: e.target.checked } })} />
          Memory {data.enabled ? "ON" : "OFF (nothing new is saved or used)"}
        </label>

        </section>
        <section className="tile">
        <h2>Your profile</h2>
        {FIELDS.map(([key, label]) => (
          <label key={key}>{label}
            <input maxLength={300} value={profile[key] || ""} onChange={(e) => setProfile({ ...profile, [key]: e.target.value })} />
          </label>
        ))}
        <button className="btn primary" onClick={() => call({ method: "PATCH", body: { profile } }, "", "Profile saved.")}>Save profile</button>

        </section>
        <section className="tile">
        <h2>Saved memories ({data.memories.length})</h2>
        <div className="tool-row">
          <input maxLength={300} aria-label="New memory" placeholder="Add something to remember" value={text} onChange={(e) => setText(e.target.value)} />
          <button className="btn ghost" disabled={!text.trim()} onClick={async () => { if (await call({ method: "POST", body: { text } })) setText(""); }}>Add</button>
        </div>
        {data.memories.map((item) => (
          <div className="tool-row" key={item.id}>
            {edit?.id === item.id ? <>
              <input aria-label="Edit memory" maxLength={300} value={edit.text} onChange={(e) => setEdit({ ...edit, text: e.target.value })} />
              <button className="btn primary" onClick={async () => { if (await call({ method: "PATCH", body: edit })) setEdit(null); }}>Save</button>
            </> : <>
              <span style={{ flex: 1 }}>{item.text}</span>
              <button className="btn ghost" onClick={() => setEdit({ id: item.id, text: item.text })}>Edit</button>
            </>}
            <button className="btn ghost" onClick={() => {
              const before = data.memories;
              setData((d) => ({ ...d, memories: d.memories.filter((m) => m.id !== item.id) }));
              deferDelete("Memory deleted", () => call({ method: "DELETE", body: {} }, `?id=${encodeURIComponent(item.id)}`), () => setData((d) => ({ ...d, memories: before })));
            }}>Delete</button>
          </div>
        ))}
        <button className="btn ghost" onClick={() => window.confirm("Delete all memories and profile details?") && call({ method: "DELETE", body: {} }, "?all=1", "All personal memory cleared.")}>Clear all personal memory</button>
        </section>
      </>}
      </div>
    </main>
  );
}
