import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { apiRequest, AUTH_API } from "../auth/api.js";
import { useAuth } from "../auth/AuthContext.jsx";
import Skeleton from "../components/Skeleton.jsx";
import { friendlyDate } from "../lib/dates.js";
import { toast } from "../lib/toast.js";

function deviceName(agent) {
  if (!agent) return "Unknown device";
  const system = /Android/.test(agent) ? "Android" : /iPhone|iPad/.test(agent) ? "iPhone or iPad" : /Windows/.test(agent) ? "Windows" : /Mac OS/.test(agent) ? "Mac" : /Linux/.test(agent) ? "Linux" : "Unknown device";
  const app = /; wv\)/.test(agent) ? "App" : /Edg/.test(agent) ? "Edge" : /Firefox/.test(agent) ? "Firefox" : /Chrome|CriOS/.test(agent) ? "Chrome" : /Safari/.test(agent) ? "Safari" : "Browser";
  return `${app} on ${system}`;
}

export default function DevicesPage() {
  const { logout } = useAuth();
  const [list, setList] = useState(null);
  const [error, setError] = useState("");
  const send = (body) => apiRequest(AUTH_API, { method: "POST", body });
  const load = () => { setError(""); send({ action: "sessions" }).then((data) => setList(data.sessions)).catch((e) => setError(e.message)); };
  useEffect(load, []); // eslint-disable-line react-hooks/exhaustive-deps
  const revoke = async (id) => {
    try { await send({ action: "revoke-session", id }); toast("Device signed out"); load(); } catch (e) { toast(e.message); }
  };
  const logoutAll = async () => {
    if (!window.confirm("Log out of all devices, including this one?")) return;
    try { await send({ action: "logout-all" }); await logout(); } catch (e) { toast(e.message); }
  };
  return (
    <main className="account-page account-page-wide">
      <div className="bento-page">
        <Link className="account-back" to="/profile">← Back to profile</Link>
        <div className="bento-page-head"><h1>Active devices</h1></div>
        {error ? <p role="alert">{error} <button type="button" className="btn" onClick={load}>Try again</button></p> : !list ? <Skeleton /> : (
          <div className="bento">
            {list.map((item) => (
              <section className="tile tile-full" key={item.id}>
                <h2>{deviceName(item.userAgent)}{item.current ? " (this device)" : ""}</h2>
                <p>Last active: {friendlyDate(item.lastSeenAt, true)}. Signed in: {friendlyDate(item.createdAt, true)}.</p>
                {!item.current && <button type="button" className="btn" onClick={() => revoke(item.id)}>Log out this device</button>}
              </section>
            ))}
            <button type="button" className="btn primary" onClick={logoutAll}>Log out of all devices</button>
          </div>
        )}
      </div>
    </main>
  );
}
