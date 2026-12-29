import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { apiRequest, CONVERSATIONS_API } from "../auth/api.js";
import Skeleton from "../components/Skeleton.jsx";

const size = (bytes) => (bytes < 1048576 ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / 1048576).toFixed(1)} MB`);

export default function UsagePage() {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const load = () => { setError(""); apiRequest(`${CONVERSATIONS_API}?usage=1`).then(setData).catch((e) => setError(e.message)); };
  useEffect(load, []);
  return (
    <main className="account-page account-page-wide">
      <div className="bento-page">
        <Link className="account-back" to="/profile">← Back to profile</Link>
        <div className="bento-page-head"><h1>Usage</h1></div>
        {error ? <p role="alert">{error} <button type="button" className="btn" onClick={load}>Try again</button></p> : !data ? <Skeleton /> : (
          <div className="bento">
            {[["Messages sent", data.sent], ["Chats", data.chats], ["Files stored", data.files], ["Storage used", size(data.bytes)]].map(([label, value]) => (
              <section className="tile" key={label}><p className="tile-label">{label}</p><p className="tile-title">{value}</p></section>
            ))}
            <section className="tile tile-full">
              <h2>Models used</h2>
              {data.models.length ? data.models.map((m) => <p key={m.name}>{m.name}: {m.replies} {m.replies === 1 ? "reply" : "replies"}</p>) : <p>Send a message and your models will show here.</p>}
            </section>
          </div>
        )}
      </div>
    </main>
  );
}
